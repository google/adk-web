// Copyright 2026 Google LLC
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     https://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

/**
 * An extension as ACC holds it (`AccExtensionSpec`): one manifest file (`manifest.ts`, read by `loader.ts`) plus
 * where agents-cli installed it (its install records) and trust (`trust.ts`). Installed means active: an extension
 * is in effect for an agent when the user-scope record or the agent's own project record lists it, the project's
 * beating the user's (`installFor`), the way agents-cli's `load_extension_set` reads them.
 */
import type { ModuleGroup, ModuleId } from '../navigation/moduleTypes.ts';
import type { TabGroup, TabLink, TabView, CommandEntry, ExtensionManifest, InstallRecordEntry } from './manifest.ts';
import type { ExtensionTier } from './trust.ts';
import { CORE_TARGETS } from '../core/extensionRowsModel.ts';

export type { ExtensionTier } from './trust.ts';

type ExtensionRenderMode = 'a2ui' | 'iframe' | 'link';
export type ExtensionScope = 'user' | 'project';
type ExtTabKind = 'bundle' | 'link';
export type ExtHostMode = 'local' | 'remote';

interface ExtensionNavSlot {
  id: ModuleId;
  group: Exclude<ModuleGroup, 'global' | 'overview'>;
  label: string;
  description: string;
  icon: string;
  route: string;
}

/** One `acc.tabs` entry of a manifest, as the nav and the tab page read it. */
export interface ExtensionTabSpec {
  id: string;
  title: string;
  description: string;
  group: TabGroup;
  icon: string;
  /** `/ext/<extension>/<tab>` (`routes.ts`). */
  route: string;
  view?: TabView;
  link?: TabLink;
  /** Optional native tab id this entry asks to replace (`playground` only, guarded by `replacesGuard.ts`). */
  replaces?: string;
}

/** One install record entry: the user's (`~/.config/agents-cli/`), or a project's, which names its agent. */
export interface ExtensionInstall extends InstallRecordEntry {
  /** The agent whose project record lists it; set exactly when `scope` is `project`. */
  project?: string;
}

export interface ExtensionSpec {
  id: string;
  name: string;
  displayName: string;
  /** The install record's (or catalog's) `ref`, without a leading `v`. */
  version: string;
  /** From the install source and the allowlist (`trust.ts`). */
  tier: ExtensionTier;
  /** The manifest file as parsed (agents-cli v1alpha1 plus the `acc:` block). */
  manifest: ExtensionManifest;
  packageSource: string;
  description: string;
  icon: string;
  /** Some install record lists it (else the catalog only offers it). */
  installed: boolean;
  /** ACC's own switch in the Hub: a disabled extension is in effect nowhere. */
  enabled: boolean;
  /** Projects where this extension has been explicitly toggled off in ACC without removing its install record. */
  disabledProjects?: readonly string[];
  renderMode: ExtensionRenderMode;
  /** The scope it installs at: its first install's, else the catalog's. Per agent, read `installFor`. */
  scope?: ExtensionScope;
  /** Filesystem root of the extension directory. */
  extensionRoot?: string;
  /** `acc.tabs[].id` slug. */
  tabId?: string;
  /** `'bundle'` (`ui/` + `acc.run`) or `'link'` (opens hosted app in a new tab). */
  tabKind: ExtTabKind;
  /** Static asset directory served into the sandboxed tab for `'bundle'` tabs. */
  uiDir?: string;
  /** Read commands the primary tab may run. */
  readCommands: string[];
  /** Write commands the primary tab's actions run: prompt before running locally; disabled when deployed. */
  writeCommands: string[];
  /** For `'link'` tabs: static `https://` URL or `{ command }` returning `{"url": ...}` (`acc.tabs.<id>.link`). */
  linkSpec?: string | { command: string };
  /** The commands the manifest adds (`commands.add`), with their `effects` and `inputs`: what a tab's actions may run. */
  commands?: Readonly<Record<string, CommandEntry>>;
  /** Per-tab command timeout in seconds (default 60s). */
  timeoutSeconds?: number;
  /** The primary (first) tab's nav entry. */
  navSlot?: ExtensionNavSlot;
  /** Every `acc.tabs` entry, in manifest order. */
  tabs: ExtensionTabSpec[];
  cliCommands: string[];
  /** The built-in commands the manifest replaces (`commands.override`), e.g. `deploy` with its declared `inputs`. */
  overrides: Readonly<Record<string, CommandEntry>>;
  /** `acc.fleet.facts`: the command (and subcommand argv) printing one agent's fleet facts. */
  fleetFacts?: string;
  /** Every install record entry that lists it: the user's, then each project's. */
  installs: readonly ExtensionInstall[];
  /** The manifest file's contents (what "Inspect YAML" shows). */
  manifestYaml: string;
}

/**
 * The install that puts `ext` in effect for `app`: its project's record entry, else the user's (project beats
 * user). With no agent, its user-scope install, else its first. Undefined when neither lists it or it's disabled.
 */
export function installFor(
  ext: Pick<ExtensionSpec, 'enabled' | 'installs' | 'disabledProjects'>,
  app?: string,
): ExtensionInstall | undefined {
  if (!ext.enabled) return undefined;
  if (app && ext.disabledProjects?.includes(app)) return undefined;
  const user = ext.installs.find((i) => i.scope === 'user');
  if (!app) return user ?? ext.installs[0];
  return ext.installs.find((i) => i.scope === 'project' && i.project === app) ?? user;
}

/** Whether `ext` is in effect for `app` (installed for it and enabled); with no agent, whether it's installed anywhere. */
export const inEffectFor = (
  ext: Pick<ExtensionSpec, 'enabled' | 'installs' | 'disabledProjects'>,
  app?: string,
): boolean => !!installFor(ext, app);

/** The extensions in effect for `app`, in store order. */
export const extensionsFor = <T extends Pick<ExtensionSpec, 'enabled' | 'installs' | 'disabledProjects'>>(
  specs: readonly T[],
  app?: string,
): T[] => specs.filter((ext) => inEffectFor(ext, app));

type OwnerSpec = Pick<ExtensionSpec, 'id' | 'name' | 'manifest'>;

/** The catalog targets an extension serves: its name and its manifest's `acc.serves.targets`, never a core target. */
export const servedTargetsOf = (spec: Pick<ExtensionSpec, 'name' | 'manifest'>): string[] =>
  [spec.name, ...(spec.manifest.acc?.serves?.targets ?? [])].filter((t) => !CORE_TARGETS.has(t));

const ownsRow = (spec: OwnerSpec, row: { target: string; extension?: string }) =>
  (!!row.extension && (spec.name === row.extension || spec.id === row.extension)) || servedTargetsOf(spec).includes(row.target);

/**
 * Whether the fleet views drop a row: ACC knows the extension it came from (the row's `extension`, else a manifest that
 * serves its `target`) and none of those is installed and enabled. A hub build bundles no extension manifests, so there
 * the hub's rows decide.
 */
export function isRowExtensionOff(
  specs: readonly (OwnerSpec & Pick<ExtensionSpec, 'installed' | 'enabled'>)[],
  row: { target: string; extension?: string },
): boolean {
  const owners = specs.filter((s) => ownsRow(s, row));
  return owners.length > 0 && !owners.some((s) => s.installed && s.enabled);
}

/** The catalog targets of the extensions installed and enabled at the Fleet level, each with the extension's label. */
export const enabledExtensionTargets = (
  specs: readonly Pick<ExtensionSpec, 'installed' | 'enabled' | 'displayName' | 'manifest'>[],
): { target: string; label: string }[] =>
  specs
    .filter((s) => s.installed && s.enabled)
    .flatMap((s) => (s.manifest.acc?.serves?.targets ?? []).filter((t) => !CORE_TARGETS.has(t)).map((target) => ({ target, label: s.displayName })));


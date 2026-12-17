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
 * The one loader for extensions: reads manifest files (`agents-cli-extension.yaml`), agents-cli's
 * install records, and builds the store's `ExtensionSpec`s from them. What the Hub shows about install
 * and trust (version, tier, scope, source) comes from the records or the catalog and the source allowlist
 * (`trust.ts`), never from the manifest. Which agents an extension is in effect for comes from the records
 * alone (installed means active, `spec.ts` `installFor`).
 */
import { extensionTabRoute } from './routes.ts';
import { tierForSource } from './trust.ts';
import { parseYaml, type YamlValue } from './yaml.ts';
import { commandLine, effectsOf, fleetFactsCommandOf, traceCommandsOf, type Tab, type ExtensionManifest, type InstallRecordEntry } from './manifest.ts';
import type { ExtensionSpec, ExtensionTabSpec, ExtensionInstall } from './spec.ts';
import { OPTIONAL_EXTENSION_MANIFESTS, OPTIONAL_EXTENSION_PROJECT_RECORDS } from '../optionalAssets.ts';

const PUBLIC_MANIFEST_FILES = !__ACC_DEMO__
  ? {}
  : import.meta.glob<string>('./catalog/*/agents-cli-extension.yaml', {
      query: '?raw',
      import: 'default',
      eager: true,
    });

const MANIFEST_FILES: Readonly<Record<string, string>> = !__ACC_DEMO__
  ? {}
  : {
      ...PUBLIC_MANIFEST_FILES,
      ...OPTIONAL_EXTENSION_MANIFESTS,
    };

/** Each sample project's own install record, by `projects/<app>/`. */
const PROJECT_RECORDS = OPTIONAL_EXTENSION_PROJECT_RECORDS;

const EXTENSIONS_DIR = 'extensions';

/** A manifest file as read: its repo path, its text (what "Inspect YAML" shows) and the parsed manifest. */
interface LoadedManifest {
  path: string;
  yaml: string;
  manifest: ExtensionManifest;
}

/** A catalog entry: where an extension not installed yet would come from, and the scope it installs at. */
type CatalogEntry = Omit<InstallRecordEntry, 'sha'>;

export interface ExtensionSources {
  manifests: LoadedManifest[];
  /** The user-scope record's entries, then each project record's (projects in name order), each in file order. */
  installed: ExtensionInstall[];
  catalog: CatalogEntry[];
}

const isObject = (v: YamlValue | undefined): v is Record<string, YamlValue> => !!v && typeof v === 'object' && !Array.isArray(v);

/** A manifest file's text as a manifest; throws on the shape the loader relies on (the schema test checks the rest). */
export function parseManifest(yaml: string, path: string): ExtensionManifest {
  const doc = parseYaml(yaml);
  if (!isObject(doc)) throw new Error(`${path}: a manifest is a mapping`);
  if (doc.schema !== 'agents-cli-extension/v1alpha1') throw new Error(`${path}: schema must be agents-cli-extension/v1alpha1`);
  if (typeof doc.name !== 'string' || !doc.name) throw new Error(`${path}: name is required`);
  return doc as unknown as ExtensionManifest;
}

/** The `extensions:` list of the install record or the catalog. */
export function parseExtensionList(yaml: string, path: string): Record<string, string>[] {
  const doc = parseYaml(yaml);
  const items = isObject(doc) ? doc.extensions : undefined;
  if (!Array.isArray(items)) throw new Error(`${path}: expected an extensions: list`);
  return items.map((item, i) => {
    if (!isObject(item) || typeof item.name !== 'string') throw new Error(`${path}: extensions[${i}] needs a name`);
    return Object.fromEntries(Object.entries(item).map(([k, v]) => [k, String(v ?? '')]));
  });
}

const asScope = (s: string | undefined): InstallRecordEntry['scope'] => (s === 'project' ? 'project' : 'user');

export function loadExtensionSources(): ExtensionSources {
  const manifests = Object.entries(MANIFEST_FILES)
    .map(([key, yaml]) => {
      const path = `${EXTENSIONS_DIR}/${key.split('/').slice(-2).join('/')}`;
      return { path, yaml, manifest: parseManifest(yaml, path) };
    })
    .sort((a, b) => a.path.localeCompare(b.path));
  const entry = (e: Record<string, string>, project?: string): ExtensionInstall => ({
    name: e.name,
    source: e.source ?? '',
    ref: e.ref ?? '',
    sha: e.sha ?? '',
    scope: project ? 'project' : asScope(e.scope),
    ...(project ? { project } : {}),
  });
  const user: ExtensionInstall[] = [];
  const projects = Object.entries(PROJECT_RECORDS)
    .map(([key, yaml]) => ({ app: key.split('/').slice(-2)[0], yaml }))
    .sort((a, b) => a.app.localeCompare(b.app))
    .flatMap(({ app, yaml }) =>
      parseExtensionList(yaml, `${EXTENSIONS_DIR}/projects/${app}/agents-cli-extensions.yaml`).map((e) => entry(e, app)),
    );
  const installed = [...user, ...projects];
  const catalog: CatalogEntry[] = [];
  return { manifests, installed, catalog };
}

/** Where a spec's install facts come from: its install record entries (installed), else the catalog (offered). */
interface ExtensionOrigin {
  installs: readonly ExtensionInstall[];
  source: string;
  ref: string;
  scope: InstallRecordEntry['scope'];
}

const tabSpec = (extension: string, id: string, tab: Tab): ExtensionTabSpec => ({
  id,
  title: tab.title,
  description: tab.description ?? '',
  group: tab.group,
  icon: tab.icon ?? (tab.link ? 'open_in_new' : 'extension'),
  route: extensionTabRoute(extension, id),
  ...(tab.view ? { view: tab.view } : {}),
  ...(tab.link ? { link: tab.link } : {}),
});

/** The A2UI authoring the view uses: a surface file or a command is A2UI; any other surface (`ui/`) a sandboxed bundle. */
const renderModeOf = (tab: ExtensionTabSpec | undefined): ExtensionSpec['renderMode'] => {
  if (!tab || tab.link) return 'link';
  const surface = tab.view?.surface;
  return !surface || surface === 'dynamic' || surface.endsWith('.a2ui.json') ? 'a2ui' : 'iframe';
};

/**
 * The store's spec for one manifest. The primary tab (the first) supplies the page-level fields the views read
 * (`tabKind`, `renderMode`, the commands it may run); every tab reaches the nav (`nav.ts` `extensionModulesFor`).
 */
function specFromManifest(file: LoadedManifest, origin: ExtensionOrigin): ExtensionSpec {
  const m = file.manifest;
  const name = m.name;
  const tabs = Object.entries(m.acc?.tabs ?? {}).map(([id, tab]) => tabSpec(name, id, tab));
  const primary = tabs[0];
  const commands = { ...(m.commands?.override ?? {}), ...(m.commands?.add ?? {}) };
  const linkCommand = primary?.link?.command ? commandLine(primary.link.command).command : undefined;
  const factsCommand = fleetFactsCommandOf(m);
  const traceCommands = new Set(traceCommandsOf(m));
  const tabReads = [primary?.view?.data, primary?.view?.command].filter((c): c is string => !!c);
  // What the tab may run besides its view: the other read commands, not the link's, the fleet facts' or Traces'.
  const otherReads = Object.entries(commands)
    .filter(
      ([cmd, entry]) =>
        effectsOf(entry) === 'read' && cmd !== linkCommand && cmd !== factsCommand && !traceCommands.has(cmd) && !tabReads.includes(cmd),
    )
    .map(([cmd]) => cmd);
  const tier = tierForSource(origin.source);
  const version = origin.ref.replace(/^v(?=\d)/, '');
  const scope = origin.installs[0]?.scope ?? origin.scope;
  const navSlot = primary
    ? { id: primary.id, group: primary.group, label: primary.title, description: primary.description, icon: primary.icon, route: primary.route }
    : undefined;
  return {
    id: name,
    name,
    displayName: m.acc?.display_name ?? name,
    version,
    tier,
    manifest: m,
    packageSource: origin.source,
    description: m.description ?? '',
    icon: primary?.icon ?? 'extension',
    installed: origin.installs.length > 0,
    enabled: origin.installs.length > 0,
    renderMode: renderModeOf(primary),
    scope,
    extensionRoot: scope === 'project' ? `./extensions/${name}` : `~/.config/agents-cli/extensions/${name}`,
    tabId: primary?.id,
    tabKind: primary?.link ? 'link' : 'bundle',
    ...(primary?.view ? { uiDir: primary.view.surface?.includes('/') ? primary.view.surface.slice(0, primary.view.surface.lastIndexOf('/') + 1) : 'ui/' } : {}),
    readCommands: [...tabReads, ...otherReads],
    writeCommands: Object.values(primary?.view?.actions ?? {}),
    ...(primary?.link ? { linkSpec: primary.link.url ?? { command: primary.link.command ?? '' } } : {}),
    commands: { ...(m.commands?.add ?? {}) },
    ...(tabReads[0] && commands[tabReads[0]]?.timeout ? { timeoutSeconds: commands[tabReads[0]].timeout } : {}),
    ...(navSlot ? { navSlot } : {}),
    tabs,
    cliCommands: Object.keys(commands).map((cmd) => `agents-cli ${cmd}`),
    overrides: { ...(m.commands?.override ?? {}) },
    ...(m.acc?.fleet ? { fleetFacts: m.acc.fleet.facts } : {}),
    installs: origin.installs,
    manifestYaml: file.yaml,
  };
}

/**
 * Every extension, in order: the installed ones (by first appearance in the user record, then the project records),
 * then the catalog's, then any other manifest (offered, from an unknown source, so `unverified`).
 */
export function extensionSpecs(sources: ExtensionSources): ExtensionSpec[] {
  const byName = new Map(sources.manifests.map((f) => [f.manifest.name, f]));
  const out: ExtensionSpec[] = [];
  const seen = new Set<string>();
  const add = (name: string, origin: ExtensionOrigin) => {
    const file = byName.get(name);
    if (!file || seen.has(name)) return;
    seen.add(name);
    out.push(specFromManifest(file, origin));
  };
  for (const e of sources.installed) {
    const installs = sources.installed.filter((i) => i.name === e.name);
    add(e.name, { installs, source: e.source, ref: e.ref, scope: e.scope });
  }
  for (const e of sources.catalog) add(e.name, { installs: [], source: e.source, ref: e.ref, scope: e.scope });
  for (const f of sources.manifests) add(f.manifest.name, { installs: [], source: '', ref: '', scope: 'user' });
  return out;
}

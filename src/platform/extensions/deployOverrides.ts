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
 * Deploy customization: an extension that changes how an agent deploys
 * declares `commands.override.deploy` with `inputs` in its manifest. Because extension deploy inputs are not yet part
 * of the agreed hub deploy contract, the Deploy dialog renders them as copy-only guidance
 * (`DeployExtensionHooks.tsx`), says which extension provides the override, and offers a copyable CLI command. Nothing
 * here names an extension or a field.
 *
 * agents-cli runs one override per command (extension/_loader.py `load_extension_set`): extensions are read
 * user scope first, then project scope, each in install order; the first to claim a command at a scope keeps it
 * there (a later one at the same scope is a conflict and is ignored), and a project-scope claim replaces a
 * user-scope one. `resolveCommandOverride` follows the same rules, and the dialog lists the ignored ones.
 */
import { inputFlag, type CommandEntry, type CommandInput, type CommandInputType } from './manifest.ts';
import { extensionsFor, installFor, type ExtensionScope, type ExtensionSpec } from './spec.ts';

type DeployInputValue = string | boolean;
/** Override input values, by input name. */
export type DeployInputValues = Readonly<Record<string, DeployInputValue>>;

interface OverrideClaim {
  extension: ExtensionSpec;
  entry: CommandEntry;
}

/** An override agents-cli ignores, the one that wins instead, and why (`scope`: project beats user; `order`: installed later at the same scope). */
export interface ShadowedOverride extends OverrideClaim {
  winner: ExtensionSpec;
  why: 'scope' | 'order';
}

export interface CommandOverride {
  command: string;
  /** The override agents-cli runs; absent when none claims the command (the built-in runs). */
  winner?: OverrideClaim;
  /** The other claims, in the order agents-cli read them. */
  shadowed: ShadowedOverride[];
}

const specScope = (e: ExtensionSpec): ExtensionScope => (e.scope === 'project' ? 'project' : 'user');

/**
 * Which of `extensions` (in install order) agents-cli runs for `command`, and which it ignores; `scopeOf` is the
 * scope each was installed at for the agent (its own `scope` by default).
 */
export function resolveCommandOverride(
  command: string,
  extensions: readonly ExtensionSpec[],
  scopeOf: (e: ExtensionSpec) => ExtensionScope = specScope,
): CommandOverride {
  const claims = extensions.filter((e) => e.overrides[command]);
  const ordered = [...claims.filter((e) => scopeOf(e) === 'user'), ...claims.filter((e) => scopeOf(e) === 'project')];
  const firstAtScope = new Map<string, ExtensionSpec>();
  const shadowed: ShadowedOverride[] = [];
  let winner: OverrideClaim | undefined;
  for (const extension of ordered) {
    const entry = extension.overrides[command];
    const first = firstAtScope.get(scopeOf(extension));
    if (first) {
      shadowed.push({ extension, entry, winner: first, why: 'order' });
      continue;
    }
    firstAtScope.set(scopeOf(extension), extension);
    if (winner) shadowed.push({ ...winner, winner: extension, why: 'scope' });
    winner = { extension, entry };
  }
  return { command, ...(winner ? { winner } : {}), shadowed };
}

/**
 * The deploy override for an agent: of the extensions in effect for it (installed for its project or the user, and
 * enabled), the one agents-cli runs, each at the scope it was installed at for the agent (a project-scope install
 * beats a user-scope one). With no agent, every installed one.
 */
export function deployOverrideFor(extensions: readonly ExtensionSpec[], app?: string): CommandOverride {
  const claims = extensionsFor(extensions, app).filter((e) => e.overrides.deploy);
  return resolveCommandOverride('deploy', claims, (e) => installFor(e, app)?.scope ?? specScope(e));
}

/** Input types the dialog draws; `agent`, `environment` and `dataset` come from the page. */
const FORM_TYPES: readonly CommandInputType[] = ['string', 'number', 'boolean', 'select'];

export interface DeployInputField {
  name: string;
  input: CommandInput;
  /** `--dry-run`. */
  flag: string;
}

/** The override's inputs the dialog renders, in manifest order. */
export const deployInputFields = (entry: CommandEntry | undefined): DeployInputField[] =>
  Object.entries(entry?.inputs ?? {})
    .filter(([, input]) => FORM_TYPES.includes(input.type))
    .map(([name, input]) => ({ name, input, flag: inputFlag(name) }));

/** Each declared input's value: the caller-supplied value, else the manifest's default. */
function deployInputValues(entry: CommandEntry | undefined, values: DeployInputValues = {}): Record<string, DeployInputValue> {
  return Object.fromEntries(
    deployInputFields(entry).map(({ name, input }) => {
      const held = values[name];
      if (input.type === 'boolean') return [name, typeof held === 'boolean' ? held : input.default === true];
      return [name, typeof held === 'string' ? held : input.default === undefined || input.default === null ? '' : String(input.default)];
    }),
  );
}

const quote = (v: string) => (/^[\w./:@%+=,-]+$/.test(v) ? v : `"${v.replace(/(["\\$`])/g, '\\$1')}"`);

/** The flags the inputs add: a true boolean as the bare flag, a non-empty value as `--flag=value`. */
function deployInputArgs(entry: CommandEntry | undefined, values: DeployInputValues = {}): string[] {
  const resolved = deployInputValues(entry, values);
  return deployInputFields(entry).flatMap(({ name, flag }) => {
    const v = resolved[name];
    if (typeof v === 'boolean') return v ? [flag] : [];
    return v.trim() ? [`${flag}=${quote(v.trim())}`] : [];
  });
}

/** Copy-only `agents-cli deploy` command with the override's declared flags: `agents-cli deploy --dry-run --target="prod"`. */
export const deployCliPreview = (entry: CommandEntry | undefined, values: DeployInputValues = {}): string =>
  ['agents-cli', 'deploy', ...deployInputArgs(entry, values)].join(' ');

/** What agents-cli runs for it: the override's `run` vector plus the same flags. */
export const overrideInvocation = (entry: CommandEntry, values: DeployInputValues = {}): string =>
  [...entry.run, ...deployInputArgs(entry, values)].join(' ');

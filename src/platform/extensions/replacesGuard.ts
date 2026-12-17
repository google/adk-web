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
 * Extension tab ids and the `replaces` guard.
 *
 * - ACC publishes its existing agent-view tab ids (`PUBLISHED_AGENT_TAB_IDS`; `eval-runs`, not `eval`).
 * - Native tabs shown for an agent: `traces` always; `eval-runs` when the agent has eval data;
 *   `playground`, `datasets`, `deployments`, `sessions`, `logs`, `monitoring` only when the agent uses the native
 *   `adk` driver.
 * - Only `playground` may be replaced, and only by an extension that serves the agent (owns its `target` or
 *   `driver`). Any other `replaces` value (a protected tab id, an unknown id, or an entry from an extension that
 *   does not serve the agent) is rejected with a diagnostic note and added alongside the native tabs under its own
 *   title.
 * - Precedence (doc 4.4.2): `project` scope beats `user` scope. A tie at the same scope keeps ACC's native tab and
 *   adds both entries alongside it, with one diagnostic note.
 */
import {
  ADK_EXT_REPLACES_NOT_SERVING_NOTE,
  ADK_EXT_REPLACES_PROTECTED_NOTE,
  ADK_EXT_REPLACES_TIE_NOTE,
} from '../../copy.ts';
import type { TabGroup } from './manifest.ts';
import type { ExtensionScope } from './spec.ts';

/** Native agent-view tab ids ACC publishes as part of the extension contract. */
export const PUBLISHED_AGENT_TAB_IDS = [
  'overview',
  'inspector',
  'playground',
  'eval-runs',
  'datasets',
  'deployments',
  'traces',
  'monitoring',
] as const;

export type PublishedAgentTabId = (typeof PUBLISHED_AGENT_TAB_IDS)[number];

/** Only `playground` may be replaced by an extension; every other published tab id is protected. */
export const REPLACEABLE_AGENT_TAB_IDS = ['playground'] as const;
type ReplaceableAgentTabId = (typeof REPLACEABLE_AGENT_TAB_IDS)[number];

const REPLACEABLE_SET: ReadonlySet<string> = new Set(REPLACEABLE_AGENT_TAB_IDS);

/** The native extension id ACC ships (#2). */
export const NATIVE_ADK_EXTENSION = 'adk';

/**
 * Which native tabs ACC shows for an agent: Overview and Traces for every agent. A no-endpoint
 * (`target: 'none'`) entry shows Overview plus Eval runs and/or Traces when the row carries data for them.
 *
 * `hooks` are the hooks the extension that serves the agent declares in its manifest (`declaredHooks.ts`), when the hub
 * reported them: an extension agent then has Traces only if the extension declares `traces`, and Eval runs only if it
 * declares `evals`, whatever eval data exists. Without them the rule above stands. A native agent ignores them.
 */
export function nativeAgentTabs(opts: {
  driver?: string;
  hasEvalData: boolean;
  noEndpoint?: { hasEvals: boolean; hasTraces: boolean };
  hooks?: readonly string[];
}): PublishedAgentTabId[] {
  if (opts.noEndpoint) {
    const tabs: PublishedAgentTabId[] = ['overview'];
    if (opts.noEndpoint.hasEvals) tabs.push('eval-runs');
    if (opts.noEndpoint.hasTraces) tabs.push('traces');
    return tabs;
  }
  const isAdk = (opts.driver ?? NATIVE_ADK_EXTENSION) === NATIVE_ADK_EXTENSION;
  const { hooks } = opts;
  if (hooks && !isAdk) {
    return PUBLISHED_AGENT_TAB_IDS.filter(
      (id) => id === 'overview' || (id === 'traces' && hooks.includes('traces')) || (id === 'eval-runs' && hooks.includes('evals')),
    );
  }
  return PUBLISHED_AGENT_TAB_IDS.filter((id) => {
    if (id === 'overview' || id === 'traces') return true;
    if (id === 'eval-runs') return isAdk || opts.hasEvalData;
    return isAdk;
  });
}

/** One tab entry contributed by an extension (`tabs --json` or `acc.tabs`), tagged with its extension and install scope. */
export interface SourcedExtTabEntry {
  extension: string;
  scope: ExtensionScope;
  id: string;
  title: string;
  group: TabGroup;
  url?: string;
  embed?: boolean;
  replaces?: string;
}

export interface ResolvedExtensionTabs {
  /** Native tab id -> the winning extension tab entry that replaces it. */
  replacements: Partial<Record<ReplaceableAgentTabId, SourcedExtTabEntry>>;
  /** Extension tabs added under their group (including any entry whose `replaces` was rejected by the guard). */
  added: SourcedExtTabEntry[];
  /** Diagnostic notes for rejected or tied `replaces` claims (never throws or hides the view). */
  notes: string[];
}

export function isReplaceableTabId(id: string): id is ReplaceableAgentTabId {
  return REPLACEABLE_SET.has(id);
}

/**
 * Resolves `replaces` claims across the extensions active for an agent:
 * - Only `playground` is replaceable; `traces`, `eval-runs`, `eval` and all other tab ids are protected.
 * - Only an extension that serves the agent (`servingExtensions`: owns the agent's `target` or `driver`) may
 *   replace `playground`.
 * - `project` scope beats `user` scope; a tie at the same scope keeps ACC's native tab and adds both entries.
 */
export function resolveExtensionTabs(
  entries: readonly SourcedExtTabEntry[],
  opts: { servingExtensions: readonly string[] },
): ResolvedExtensionTabs {
  const serving = new Set(opts.servingExtensions);
  const servingLabel = opts.servingExtensions[0] ?? NATIVE_ADK_EXTENSION;
  const candidates = new Map<ReplaceableAgentTabId, SourcedExtTabEntry[]>();
  const added: SourcedExtTabEntry[] = [];
  const notes: string[] = [];

  for (const entry of entries) {
    const target = entry.replaces;
    if (!target) {
      added.push(entry);
      continue;
    }
    if (!isReplaceableTabId(target)) {
      notes.push(
        ADK_EXT_REPLACES_PROTECTED_NOTE.replace('{extension}', entry.extension)
          .replace('{tab}', target)
          .replace('{title}', entry.title),
      );
      added.push({ ...entry, replaces: undefined });
      continue;
    }
    if (!serving.has(entry.extension)) {
      notes.push(
        ADK_EXT_REPLACES_NOT_SERVING_NOTE.replace('{extension}', entry.extension)
          .replace('{tab}', target)
          .replace('{serving}', servingLabel)
          .replace('{title}', entry.title),
      );
      added.push({ ...entry, replaces: undefined });
      continue;
    }
    const list = candidates.get(target) ?? [];
    list.push(entry);
    candidates.set(target, list);
  }

  const replacements: Partial<Record<ReplaceableAgentTabId, SourcedExtTabEntry>> = {};
  for (const [target, list] of candidates.entries()) {
    const projectEntries = list.filter((e) => e.scope === 'project');
    const pool = projectEntries.length > 0 ? projectEntries : list;
    const shadowed = projectEntries.length > 0 ? list.filter((e) => e.scope !== 'project') : [];
    for (const s of shadowed) added.push({ ...s, replaces: undefined });

    if (pool.length === 1) {
      replacements[target] = pool[0];
    } else if (pool.length > 1) {
      notes.push(
        ADK_EXT_REPLACES_TIE_NOTE.replace('{first}', pool[0].extension)
          .replace('{second}', pool[1].extension)
          .replace('{tab}', target)
          .replace('{scope}', pool[0].scope),
      );
      for (const tied of pool) added.push({ ...tied, replaces: undefined });
    }
  }

  return { replacements, added, notes };
}

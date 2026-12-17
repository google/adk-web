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
 * An extension's entries (03-hooks.md 3.1.2): at most one per mode, each named after the extension and opening a page with
 * the extension's pages of that mode as sub-tabs.
 *
 *   - Builder and Manager: declared in the extension's manifest (`acc.entries`) and sent in the session
 *     (`entriesFromSession`), so the mode nav draws them on first paint with no hook read. The entry's pages come from
 *     the panels list of the extension's group row, read when the entry opens. The Manager entry shows to everyone in
 *     Manager; a person whose list has no Manager page is told that admins see them.
 *   - Agent: from an agent row's panels, one tab on the agent (`/panel/<id>`, linked from its Overview), in the group
 *     its first page names.
 *
 * A page's placement is its `mode`; only an `agent` page also names a `group` and `after`, which an entry takes from
 * its first page: the group when the agent nav has it (`ENTRY_GROUPS`), else Extensions. A manifest entry names its
 * group and `after`, a core entry in that group it follows. The hub checked the shape; the UI checks again what it
 * reads (`placementOf`, `entriesFromSession`), since those fields steer the nav.
 */
import { ROUTES } from '../../routes.ts';
import { extensionTabRoute } from './routes.ts';
import { accNavPanelSourceTooltip } from '../../copy/extBindings.ts';
import {
  readUnread,
  type AgentPanelEntry,
  type AgentRow,
  type ExtensionBinding,
  type ExtensionBindingsDoc,
  type HubUnread,
  type PanelPlacement,
} from '../../hub/index.ts';
import { ACC_PANEL_GLYPH } from '../core/glyphs.ts';
import { hasMaterialSymbol } from '../../styles/materialSymbolsSubset.ts';
import type { Module, ModuleGroup } from '../navigation/moduleTypes.ts';
import { CORE_TARGETS, groupExtensionFleets } from '../core/extensionRowsModel.ts';
import { isExtensionAgentRow, isGroupRow, isListedAgentRow } from '../fleet/fleetFacts.ts';
import { fleetGroupKeyOf } from '../fleet/fleetGroupModel.ts';
import { canonicalExtensionId, MARKETPLACE_CATALOG } from './marketplace.ts';

export type EntryMode = PanelPlacement['mode'];
export type TopEntryMode = Exclude<EntryMode, 'agent'>;

/**
 * Each mode's groups in the mode nav (`accModeNavFor`): Builder's `home` is the Home group and Manager's the Fleet
 * health and Fleet group; an agent's are its Overview's lifecycle groups.
 */
const ENTRY_GROUPS: Record<EntryMode, readonly string[]> = {
  builder: ['home', 'build', 'evaluate', 'ship', 'operate'],
  manager: ['home', 'operate', 'quality'],
  agent: ['build', 'evaluate', 'ship', 'operate'],
};
/** Where an entry whose group ACC doesn't know goes. */
export const EXTENSIONS_GROUP = 'extensions';

const MODES: readonly EntryMode[] = ['builder', 'manager', 'agent'];
const ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const isId = (value: unknown): value is string => typeof value === 'string' && value.length <= 40 && ID.test(value);

/**
 * The page's placement when it is one the nav can read, else null (the page is left out). A Builder or Manager page
 * is its mode alone: the group and after an older hook still sends are ignored.
 */
export function placementOf(page: Pick<AgentPanelEntry, 'placement'>): PanelPlacement | null {
  const raw = page.placement as Partial<PanelPlacement> | null | undefined;
  if (!raw || typeof raw !== 'object' || !MODES.includes(raw.mode as EntryMode)) return null;
  if (raw.mode !== 'agent') return { mode: raw.mode as EntryMode };
  if (!isId(raw.group)) return null;
  return { mode: 'agent', group: raw.group, ...(isId(raw.after) ? { after: raw.after } : {}) };
}

/** The extension's pages of `mode`, in the hook's order. */
export const entryPages = (pages: readonly AgentPanelEntry[], mode: EntryMode): AgentPanelEntry[] => pages.filter((p) => placementOf(p)?.mode === mode);

export interface ExtensionEntry {
  extension: string;
  /** What ACC calls the extension (`extensionLabelOf`): the entry's name. */
  label: string;
  mode: EntryMode;
  /** One of the mode's groups, or `EXTENSIONS_GROUP`. */
  group: string;
  /** The core entry in `group` it follows; unset: after the group's core entries. */
  after?: string;
  /** Its sub-tabs, in the hook's order. */
  pages: AgentPanelEntry[];
}

/** The extension's entry of `mode` from its pages, or null when it lists none of that mode for this person. */
export function extensionEntry(pages: readonly AgentPanelEntry[], mode: EntryMode, label: string): ExtensionEntry | null {
  const mine = entryPages(pages, mode);
  const first = mine[0];
  const placement = first && placementOf(first);
  if (!first || !placement) return null;
  const known = !!placement.group && ENTRY_GROUPS[mode].includes(placement.group);
  return {
    extension: first.extension,
    label,
    mode,
    group: known ? (placement.group as string) : EXTENSIONS_GROUP,
    ...(known && placement.after ? { after: placement.after } : {}),
    pages: mine,
  };
}

/**
 * `extras` placed among `core`: each right after the core item its `after` names, else after every core item, in
 * their own order.
 */
export function placeAfter<T extends { id: string }>(core: readonly T[], extras: readonly (T & { after?: string })[]): T[] {
  const out = [...core];
  const tail: T[] = [];
  for (const extra of extras) {
    const at = extra.after ? out.findIndex((i) => i.id === extra.after) : -1;
    if (at < 0) tail.push(extra);
    else {
      // After the core item and any extra already placed after it.
      let end = at + 1;
      while (end < out.length && !core.includes(out[end])) end += 1;
      out.splice(end, 0, extra);
    }
  }
  return [...out, ...tail];
}

/** Where a Builder or Manager entry opens: `/entry/<extension>/<mode>`. */
export const extensionEntryRoute = (extension: string, mode: TopEntryMode): string =>
  `${ROUTES.DEV_TOOLS_ADK_ENTRY}/${encodeURIComponent(extension)}/${mode}`;

/** A Builder or Manager entry as the mode nav lists it: from the session, so it has no pages yet. */
export interface TopEntry extends Omit<ExtensionEntry, 'pages' | 'mode'> {
  mode: TopEntryMode;
}

const TOP_MODES: readonly TopEntryMode[] = ['builder', 'manager'];
const isText = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0;

/**
 * The entries the session lists (`extension_entries`, from each manifest's `acc.entries`), as the nav draws them: one
 * per extension and mode (the first), in the group the mode has or Extensions, after a core entry it can read. An
 * entry it can't read is left out; a hub that sends none gives none.
 */
export function entriesFromSession(raw: unknown): TopEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: TopEntry[] = [];
  for (const item of raw as Partial<Record<string, unknown>>[]) {
    const where = item?.placement as { group?: unknown; after?: unknown } | null | undefined;
    if (!item || !isText(item.extension) || !isText(item.label) || !TOP_MODES.includes(item.mode as TopEntryMode)) continue;
    if (!where || typeof where !== 'object' || !isId(where.group)) continue;
    const mode = item.mode as TopEntryMode;
    if (out.some((e) => e.extension === item.extension && e.mode === mode)) continue;
    const known = ENTRY_GROUPS[mode].includes(where.group);
    out.push({
      extension: item.extension,
      label: item.label,
      mode,
      group: known ? where.group : EXTENSIONS_GROUP,
      ...(known && isId(where.after) ? { after: where.after } : {}),
    });
  }
  return out;
}

/** Each extension's group rows the hub lists for the person, by fleet: the entry page offers them as its fleets. */
export function extensionGroupRows(rows: readonly AgentRow[], extension: string): AgentRow[] {
  return groupExtensionFleets(rows)
    .flatMap((f) => (f.fleetRow && isGroupRow(f.fleetRow) && f.fleetRow.extension === extension ? [{ ...f.fleetRow, extension_label: f.label }] : []))
    .sort((a, b) => fleetGroupKeyOf(a).fleet.localeCompare(fleetGroupKeyOf(b).fleet));
}

/** The group rows the entries read: every extension's, extension by extension, each by fleet. */
export function entryRows(rows: readonly AgentRow[]): AgentRow[] {
  const extensions = [...new Set(rows.filter(isGroupRow).flatMap((r) => (r.extension ? [r.extension] : [])))].sort();
  return extensions.flatMap((ext) => extensionGroupRows(rows, ext));
}

/**
 * The row of `agent` that `extension` serves (the agents list's `extension` field), the fleet and target the URL names
 * first; undefined when it serves none.
 */
export function extensionServes(rows: readonly AgentRow[], extension: string, agent: string, at?: { fleet: string | null; target: string | null }): AgentRow | undefined {
  const mine = rows.filter((r) => r.agent === agent && r.extension === extension && isExtensionAgentRow(r));
  return mine.find((r) => !!at?.fleet && r.fleet === at.fleet && (!at.target || r.target === at.target)) ?? mine[0];
}

export interface AgentExtensionBinding {
  readonly extension: string;
  readonly binding: ExtensionBinding;
}

const isCoreAgentRow = (row: AgentRow): boolean =>
  isListedAgentRow(row) && !row.extension && (CORE_TARGETS.has(row.target) || (row.target as string) === 'sample');

/** Extensions in `session.extension_hooks` that declare the `'bindings'` hook, preserving declared order. */
export function bindingExtensionsFromHooks(hooks: Record<string, readonly string[]> | null | undefined): string[] {
  if (!hooks || typeof hooks !== 'object') return [];
  return Object.entries(hooks)
    .filter(([extension, declared]) => Boolean(extension) && Array.isArray(declared) && declared.includes('bindings'))
    .map(([extension]) => extension);
}

/**
 * The matching core (non-extension) row for an agent: scoped target/fleet first, then `'local'`, then the first core
 * row; null when the agent has no core row.
 */
export function coreAgentRow(rows: readonly AgentRow[], scope?: { fleet: string | null; target: string | null }): AgentRow | null {
  const core = rows.filter(isCoreAgentRow);
  if (!core.length) return null;
  if (scope?.target) {
    const scoped = core.find((r) => r.target === scope.target && (!scope.fleet || r.fleet === scope.fleet));
    if (scoped) return scoped;
  }
  if (scope?.fleet) {
    const fleetScoped = core.find((r) => r.fleet === scope.fleet);
    if (fleetScoped) return fleetScoped;
  }
  return core.find((r) => r.target === 'local') ?? core[0];
}

/** Filters `extension-bindings/v1` docs to bindings that apply to `agent` on its core rows. */
export function agentBindingsFromDocs(
  agent: string,
  docs: readonly (ExtensionBindingsDoc | undefined)[],
  rows: readonly AgentRow[] = [],
): AgentExtensionBinding[] {
  if (!agent) return [];
  const coreTargets = new Set(rows.filter((r) => r.agent === agent && isCoreAgentRow(r)).map((r) => r.target));
  const out: AgentExtensionBinding[] = [];
  for (const doc of docs) {
    if (!doc) continue;
    for (const binding of doc.bindings ?? []) {
      if (binding.agent !== agent) continue;
      if (doc.applies_to === 'owns' && (!binding.target || !coreTargets.has(binding.target))) continue;
      out.push({ extension: doc.extension, binding });
    }
  }
  return out;
}

/** Collects any `unread` extension notices reported across `extension-bindings/v1` docs. */
export function unreadFromBindingDocs(docs: readonly (ExtensionBindingsDoc | undefined)[]): HubUnread[] {
  const seen = new Set<string>();
  const out: HubUnread[] = [];
  for (const doc of docs) {
    for (const item of readUnread(doc)) {
      const key = `${item.source}:${item.reason ?? ''}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(item);
    }
  }
  return out;
}

/** Route + query parameters to open an agent-mode panel on `/agents/<agent>/ext/<extension>/<id>`. */
export function agentPanelPageRoute(
  agent: string,
  extension: string,
  panelId: string,
  opts?: { target?: string | null; fleet?: string | null },
): { route: string; extra: Record<string, string> } {
  const extra: Record<string, string> = { app: agent };
  if (opts?.target) extra.target = opts.target;
  if (opts?.fleet) extra.fleet = opts.fleet;
  return { route: extensionTabRoute(extension, panelId), extra };
}

/** Resolves the display label for `extension` from TopEntry manifests or extension specs, falling back to `extension`. */
export function extensionLabelFor(
  extension: string,
  sources: {
    entries?: readonly TopEntry[];
    specs?: readonly { id: string; name?: string; displayName?: string; label?: string }[];
  } = {},
): string {
  const entryMatch = sources.entries?.find((e) => e.extension === extension);
  if (entryMatch?.label) return entryMatch.label;
  const specMatch = sources.specs?.find((s) => s.id === extension || s.name === extension);
  if (specMatch?.displayName) return specMatch.displayName;
  if (specMatch?.label) return specMatch.label;
  return extension;
}

/**
 * Resolves the icon glyph for `extension`: its catalog mark (the glyph its drawer card and pinned top-bar icon draw),
 * else its spec's, else the panel glyph.
 */
function extensionIconFor(
  extension: string,
  specs?: readonly { id: string; name?: string; icon?: string }[],
): string {
  const catalog = MARKETPLACE_CATALOG.find((c) => c.names.includes(extension));
  if (catalog?.icon) return catalog.icon;
  const specMatch = specs?.find((s) => s.id === extension || s.name === extension);
  return specMatch?.icon || ACC_PANEL_GLYPH;
}

/**
 * The glyph of a panel's nav row: the panel's own `icon` when the self-hosted icon font subset has that glyph, else
 * its extension's (`extensionIconFor`). The icon font renders any name as ligature text, so only names present in the
 * subset are safe to draw.
 */
function panelIconFor(
  panel: Pick<AgentPanelEntry, 'extension' | 'icon'>,
  specs?: readonly { id: string; name?: string; icon?: string }[],
): string {
  return panel.icon && hasMaterialSymbol(panel.icon) ? panel.icon : extensionIconFor(panel.extension, specs);
}

/**
 * Maps an agent's decorated `agent`-mode panels into nav modules, all in the agent panel's Extensions group
 * (extensions appear as rows, the same treatment as the other rows, no tags or pills). Each row
 * carries its extension's canonical id (`extension`), which orders the group in the drawer's order (`modeNavFor`), and
 * its extension's glyph. The extension's name stays in the row's description (the collapsed tooltip), never a pill.
 */
export function agentPanelNavModules(opts: {
  agent: string;
  panels: readonly AgentPanelEntry[];
  entries?: readonly TopEntry[];
  specs?: readonly { id: string; name?: string; displayName?: string; label?: string; icon?: string }[];
  ownerRow?: Pick<AgentRow, 'agent' | 'extension' | 'target' | 'fleet'> | null;
}): Module[] {
  const { agent, entries, specs, ownerRow } = opts;
  if (!agent) return [];
  const agentPanels = entryPages(opts.panels, 'agent');
  if (agentPanels.length === 0) return [];

  const counts = new Map<string, number>();
  for (const p of agentPanels) counts.set(p.id, (counts.get(p.id) ?? 0) + 1);
  const duplicates = new Set([...counts.entries()].filter(([, n]) => n > 1).map(([id]) => id));

  return agentPanels.flatMap((panel) => {
    const placement = placementOf(panel);
    if (!placement) return [];
    const group = EXTENSIONS_GROUP as ModuleGroup;
    const sourceLabel = extensionLabelFor(panel.extension, { entries, specs });
    const isOwnerPanel =
      Boolean(ownerRow) && (ownerRow?.extension === panel.extension || ownerRow?.target === panel.extension);
    const target =
      isOwnerPanel && ownerRow
        ? agentPanelPageRoute(ownerRow.agent, panel.extension, panel.id, { target: ownerRow.target, fleet: ownerRow.fleet })
        : agentPanelPageRoute(agent, panel.extension, panel.id);

    return [
      {
        id: duplicates.has(panel.id) ? `panel:${panel.extension}:${panel.id}` : `panel:${panel.id}`,
        group,
        label: panel.title,
        description: accNavPanelSourceTooltip(sourceLabel),
        icon: panelIconFor(panel, specs),
        route: target.route,
        query: target.extra,
        source: sourceLabel,
        extension: canonicalExtensionId(panel.extension),
      },
    ];
  });
}

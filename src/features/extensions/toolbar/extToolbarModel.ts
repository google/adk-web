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

import { useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  hubKeys,
  staleFor,
  type AgentRow,
  type ExtensionSummary,
  type HubUnread,
  type SignalsDoc,
} from '../../../hub/index.ts';

type Signal = SignalsDoc['signals'][number];
import { useHubClient } from '../../../platform/query/index.ts';
import { useHubAgents } from '../../../platform/fleet/useHubAgents.ts';
import {
  agentsWithIssues,
  isExtensionAgentRow,
  isExtensionRow,
  isGroupRow,
  isTeamRow,
  needsAttention,
  rowAttention,
} from '../../../platform/core/extensionRowsModel.ts';
import { fleetGroupKeyOf } from '../../../platform/fleet/fleetGroupModel.ts';
import { classifyRowState, isFailingRowState, type RowStateKind } from '../../../platform/fleet/rowState.ts';
import { useDeclaredHooks, type DeclaredHooks } from '../../../platform/extensions/declaredHooks.ts';
import { MARKETPLACE_CATALOG, type MarketCatalogEntry } from '../../../platform/extensions/marketplace.ts';
import { isRowExtensionOff, type ExtensionSpec } from '../../../platform/extensions/spec.ts';
import { useExtensions } from '../../../platform/extensions/index.ts';
import { extensionEntryRoute, extensionGroupRows, type TopEntry } from '../../../platform/extensions/extensionEntries.ts';
import { useExtensionEntries } from '../../../platform/extensions/useExtensionEntries.ts';
import { adkFleetAgentsWithIssues } from '../../../copy/fleet.ts';

type ExtensionToolbarScope = 'fleet' | 'agent';

type ToolbarAttentionLevel = 'error' | 'warn' | 'ok' | 'none';

interface ToolbarOwnedAgent {
  agent: string;
  state: string;
  stateKind?: RowStateKind;
  team: boolean;
  attention: string | true | null;
  approvalsWaiting: number;
}

export interface ToolbarExtensionItem {
  /** Wire extension id used for Hub API routes (`status`, `settings`, `entry`). */
  id: string;
  /** Matching drawer item id (`spec.id` when bundled, else `id`) for `openAccExtensions({ ext })`. */
  drawerId: string;
  /** All known alias names for matching pin state and store records. */
  aliases: readonly string[];
  displayName: string;
  icon: string;
  /** Phase 1 scope (`fleet` = has fleet entry or fleet group row; `agent` = lives on agents). */
  scope: ExtensionToolbarScope;
  hasStatusHook: boolean;
  hasSettingsHook: boolean;
  hasBindingsHook: boolean;
  hasEntry: boolean;
  hasGroupRow: boolean;
  groupRows: readonly AgentRow[];
  primaryGroupRow: AgentRow | null;
  /** Owned/installed agent names known without triggering lazy `bindings` calls. */
  knownAgents: readonly string[];
  /** Status-ordered details for `knownAgents` (`needs attention` / `waiting` first, then awake, then alphabetical). */
  knownAgentDetails: readonly ToolbarOwnedAgent[];
  /** True when installed broadly (`user` scope without `bindings` hook) so the menu can say "On every agent". */
  allAgentsHint: boolean;
  entryRoute: string | null;
  badgeCount: number;
  attentionLevel: ToolbarAttentionLevel;
  /**
   * The navigation tooltip's and the drawer status line's reason: "N agents with issues" while any agent reports one
   * (the fleet table's words and count), else the first reason a row or an unread gives.
   */
  attentionReason: string | null;
  /** The extension's agents with issues (`agentsWithIssues`): the one count the drawer, the fleet table and the tooltip read. */
  issueAgents: number;
  cliHint?: string;
}

interface ExtensionsAttentionSummary {
  badgeCount: number;
  attentionLevel: ToolbarAttentionLevel;
  sources: readonly string[];
  attentionReason: string | null;
}

const catalogFor = (name: string): MarketCatalogEntry | undefined =>
  MARKETPLACE_CATALOG.find((c) => c.names.includes(name));

const aliasesFor = (
  id: string,
  cat: MarketCatalogEntry | undefined,
  spec: ExtensionSpec | undefined,
): string[] => {
  const set = new Set<string>([id]);
  if (cat) for (const n of cat.names) set.add(n);
  if (spec) {
    set.add(spec.name);
    set.add(spec.id);
  }
  return [...set];
};

const hasCommandHook = (hub: ExtensionSummary | undefined, extId: string, suffix: string): boolean => {
  if (!hub) return false;
  return hub.commands.some((c) => c.name === `hub.${suffix}` || c.name === `hub.${extId}.${suffix}`);
};

const pickEntryRoute = (
  aliases: readonly string[],
  entries: readonly TopEntry[],
  spec: ExtensionSpec | undefined,
  hasGroupRow: boolean,
  primaryId: string,
  mode: 'builder' | 'manager',
): string | null => {
  const matching = entries.filter((e) => aliases.includes(e.extension));
  const preferred = matching.find((e) => e.mode === mode) ?? matching[0];
  if (preferred) return extensionEntryRoute(preferred.extension, preferred.mode);
  if (hasGroupRow) return extensionEntryRoute(primaryId, mode);
  return spec?.tabs[0]?.route ?? null;
};

const computeSignalBadge = (
  signals: readonly Signal[] | undefined,
  aliases: readonly string[],
): { badgeCount: number; attentionLevel: ToolbarAttentionLevel; attentionReason: string | null; issueAgents: number } | null => {
  if (!signals?.length) return null;
  const open = signals.filter(
    (s) =>
      aliases.includes(s.source) &&
      (s.state === undefined || s.state === 'open') &&
      (s.severity === 'critical' || s.severity === 'high' || s.severity === 'medium'),
  );
  if (open.length === 0) return null;
  const agents = new Set(open.map((s) => s.agent).filter(Boolean));
  const hasError = open.some((s) => s.severity === 'critical' || s.severity === 'high');
  return {
    badgeCount: 0,
    attentionLevel: hasError ? 'error' : 'warn',
    attentionReason: open[0].title || open[0].reason || null,
    issueAgents: agents.size || open.length,
  };
};

const computeFleetBadge = (
  rows: readonly AgentRow[],
  unread: readonly HubUnread[],
  aliases: readonly string[],
  hasGroupRow: boolean,
  hasEntry: boolean,
): { badgeCount: number; attentionLevel: ToolbarAttentionLevel; attentionReason: string | null; issueAgents: number } => {
  const matchingRows = rows.filter(
    (r) => isExtensionRow(r) && !!r.extension && aliases.includes(r.extension),
  );
  const unreadForExt = unread.find((u) => aliases.includes(u.source));

  // Group per fleet (or empty key for fleetless rows) so group + actor approvals are never double counted.
  const byFleet = new Map<string, { groupWaiting: number; actorWaiting: number }>();
  for (const row of matchingRows) {
    const waiting = typeof row.approvals_waiting === 'number' && row.approvals_waiting > 0 ? row.approvals_waiting : 0;
    const fleetKey = row.fleet ? `${row.target}\u0000${row.fleet}` : '';
    const slot = byFleet.get(fleetKey) ?? { groupWaiting: 0, actorWaiting: 0 };
    if (isGroupRow(row)) slot.groupWaiting += waiting;
    else slot.actorWaiting += waiting;
    byFleet.set(fleetKey, slot);
  }
  let badgeCount = 0;
  for (const slot of byFleet.values()) {
    badgeCount += Math.max(slot.groupWaiting, slot.actorWaiting);
  }

  let attentionReason: string | null = null;
  let hasError = false;
  let hasWarn = badgeCount > 0;
  for (const row of matchingRows) {
    const att = rowAttention(row);
    if (att !== null) {
      hasWarn = true;
      if (typeof att === 'string' && !attentionReason) attentionReason = att;
      if (isFailingRowState(row)) hasError = true;
    }
  }
  if (unreadForExt) {
    hasWarn = true;
    if (!attentionReason && unreadForExt.reason) attentionReason = unreadForExt.reason;
  }
  // The agents' own issues win over a fleet row's phrase: the tooltip says the count the drawer and the fleet table say
  // (the fleet row's phrase is the extension's, and may count other rows).
  const issueAgents = agentsWithIssues(matchingRows.filter(isExtensionAgentRow));
  if (issueAgents > 0) attentionReason = adkFleetAgentsWithIssues(issueAgents);

  const attentionLevel: ToolbarAttentionLevel = hasError
    ? 'error'
    : hasWarn
      ? 'warn'
      : hasGroupRow || matchingRows.length > 0 || hasEntry
        ? 'ok'
        : 'none';

  return { badgeCount, attentionLevel, attentionReason, issueAgents };
};

type HubExtensionSummary = ExtensionSummary & { agent?: string };

interface BuildToolbarExtensionsInput {
  declaredHooks: DeclaredHooks | null;
  entries: readonly TopEntry[];
  agentRows: readonly AgentRow[];
  unread: readonly HubUnread[];
  hubExtensions: readonly HubExtensionSummary[];
  storeExtensions: readonly ExtensionSpec[];
  mode?: 'builder' | 'manager';
  signals?: readonly Signal[];
}

/**
 * Combines loaded session/hub/fleet/store signals into toolbar & puzzle menu items.
 * Zero hook calls are ever triggered here: everything reads already-loaded state.
 */
export function buildToolbarExtensions({
  declaredHooks,
  entries,
  agentRows,
  unread,
  hubExtensions,
  storeExtensions,
  mode = 'builder',
  signals,
}: BuildToolbarExtensionsInput): ToolbarExtensionItem[] {
  const hookKeys = Object.keys(declaredHooks ?? {});
  const entryKeys = entries.map((e) => e.extension);
  const hubKeys = hubExtensions.map((e) => e.name);
  const activeAgentRows = agentRows.filter((r) => isExtensionRow(r) && !isRowExtensionOff(storeExtensions, r));
  const rowKeys = [
    ...activeAgentRows.flatMap((r) => (r.extension ? [r.extension] : [])),
    ...unread
      .filter((u) => !isRowExtensionOff(storeExtensions, { target: u.source, extension: u.source }))
      .map((u) => u.source),
  ];

  // When any hub-side list is present, hub signals are authoritative so bundled demo YAML fixtures do not leak in.
  const hasHubRoster = declaredHooks !== null || entryKeys.length > 0 || hubKeys.length > 0;
  const candidateNames = [
    ...hookKeys,
    ...entryKeys,
    ...hubKeys,
    ...rowKeys,
    ...(hasHubRoster ? [] : storeExtensions.filter((s) => s.installed && s.enabled).map((s) => s.name || s.id)),
  ];

  const claimed = new Set<string>();
  const items: ToolbarExtensionItem[] = [];

  for (const rawId of candidateNames) {
    if (!rawId || claimed.has(rawId)) continue;
    const cat = catalogFor(rawId);
    if (cat?.builtin) continue;
    const spec = storeExtensions.find(
      (s) => s.name === rawId || s.id === rawId || (cat?.names.includes(s.name) ?? false) || (cat?.names.includes(s.id) ?? false),
    );
    const aliases = aliasesFor(rawId, cat, spec);
    if (aliases.some((a) => claimed.has(a))) continue;

    // Pick wire id appearing in hub/session data first, falling back to spec/rawId.
    const wireId =
      hookKeys.find((k) => aliases.includes(k)) ??
      entryKeys.find((k) => aliases.includes(k)) ??
      hubKeys.find((k) => aliases.includes(k)) ??
      rowKeys.find((k) => aliases.includes(k)) ??
      rawId;

    const hubMatches = hubExtensions.filter((e) => aliases.includes(e.name));
    const hubMatch = hubMatches[0];
    const storeOff = spec && hasHubRoster ? !spec.enabled && spec.installed : false;
    if (storeOff) continue;

    aliases.forEach((a) => claimed.add(a));

    const hookList = aliases.flatMap((a) => declaredHooks?.[a] ?? []);
    const hasStatusHook = hookList.includes('status') || hasCommandHook(hubMatch, wireId, 'status');
    const hasSettingsHook = hookList.includes('settings') || hasCommandHook(hubMatch, wireId, 'settings');
    const hasBindingsHook = hookList.includes('bindings') || hasCommandHook(hubMatch, wireId, 'bindings');
    const hasEntry = entries.some((e) => aliases.includes(e.extension));
    const groupRows = aliases.flatMap((a) => extensionGroupRows(activeAgentRows, a));
    const uniqueGroups = [
      ...new Map(groupRows.map((r) => [`${r.target}\u0000${fleetGroupKeyOf(r).fleet}`, r])).values(),
    ].sort(
      (a, b) =>
        Number(needsAttention(b)) - Number(needsAttention(a)) ||
        (b.approvals_waiting ?? 0) - (a.approvals_waiting ?? 0),
    );
    const hasGroupRow = uniqueGroups.length > 0;
    const scope: ExtensionToolbarScope = hasEntry || hasGroupRow ? 'fleet' : 'agent';

    const agentMap = new Map<string, ToolbarOwnedAgent>();
    const upsertOwnedAgent = (candidate: ToolbarOwnedAgent) => {
      if (!candidate.agent) return;
      const existing = agentMap.get(candidate.agent);
      if (
        !existing ||
        ownedAgentPriority(candidate) > ownedAgentPriority(existing) ||
        candidate.approvalsWaiting > existing.approvalsWaiting
      ) {
        agentMap.set(candidate.agent, candidate);
      }
    };
    for (const r of activeAgentRows) {
      if (!isExtensionAgentRow(r) || !r.extension || !aliases.includes(r.extension)) continue;
      upsertOwnedAgent({
        agent: r.agent,
        state: r.state ?? '',
        stateKind: classifyRowState(r),
        team: isTeamRow(r),
        attention: rowAttention(r),
        approvalsWaiting: typeof r.approvals_waiting === 'number' && r.approvals_waiting > 0 ? r.approvals_waiting : 0,
      });
    }
    for (const e of hubMatches) {
      if (e.scope === 'project' && e.agent) {
        upsertOwnedAgent({ agent: e.agent, state: '', team: false, attention: null, approvalsWaiting: 0 });
      }
    }
    if (spec?.installed && !hasHubRoster) {
      for (const i of spec.installs) {
        if (i.scope === 'project' && i.project && !(spec.disabledProjects ?? []).includes(i.project)) {
          upsertOwnedAgent({ agent: i.project, state: '', team: false, attention: null, approvalsWaiting: 0 });
        }
      }
    }
    const knownAgentDetails = [...agentMap.values()].sort(
      (a, b) =>
        ownedAgentPriority(b) - ownedAgentPriority(a) ||
        b.approvalsWaiting - a.approvalsWaiting ||
        a.agent.localeCompare(b.agent),
    );
    const knownAgents = knownAgentDetails.map((a) => a.agent);
    const hasUserInstall =
      hubMatches.some((e) => e.scope === 'user') ||
      (!!spec?.installed && !hasHubRoster && spec.installs.some((i) => i.scope === 'user'));
    const allAgentsHint = !hasBindingsHook && hasUserInstall && cat?.fits !== 'none';

    const entryLabel =
      entries.find((e) => aliases.includes(e.extension) && e.mode === mode)?.label ??
      entries.find((e) => aliases.includes(e.extension))?.label;
    const rowLabel = activeAgentRows.find((r) => !!r.extension && aliases.includes(r.extension) && r.extension_label)?.extension_label;
    const displayName = entryLabel ?? rowLabel ?? cat?.displayName ?? spec?.displayName ?? wireId;
    const icon = cat?.icon ?? spec?.icon ?? 'extension';
    const drawerId = spec?.id ?? wireId;
    const cliHint = cat?.command ?? (spec?.packageSource ? `agents-cli extension add ${spec.packageSource}` : undefined);

    const fleetBadge = computeFleetBadge(
      activeAgentRows,
      unread,
      aliases,
      hasGroupRow,
      hasEntry,
    );
    const signalBadge =
      fleetBadge.issueAgents === 0 && fleetBadge.badgeCount === 0
        ? computeSignalBadge(signals, aliases)
        : null;
    const { badgeCount, attentionLevel, attentionReason, issueAgents } = signalBadge ?? fleetBadge;

    const entryRoute = pickEntryRoute(aliases, entries, spec, hasGroupRow, wireId, mode);

    items.push({
      id: wireId,
      drawerId,
      aliases,
      displayName,
      icon,
      scope,
      hasStatusHook,
      hasSettingsHook,
      hasBindingsHook,
      hasEntry,
      hasGroupRow,
      groupRows: uniqueGroups,
      primaryGroupRow: uniqueGroups[0] ?? null,
      knownAgents,
      knownAgentDetails,
      allAgentsHint,
      entryRoute,
      badgeCount,
      attentionLevel,
      attentionReason,
      issueAgents,
      ...(cliHint ? { cliHint } : {}),
    });
  }

  return items.sort(
    (a, b) =>
      Number(b.scope === 'fleet') - Number(a.scope === 'fleet') ||
      Number(b.hasGroupRow) - Number(a.hasGroupRow) ||
      Number(b.hasEntry) - Number(a.hasEntry) ||
      a.displayName.localeCompare(b.displayName),
  );
}

/**
 * Shared read of installed extensions for the top-bar badge and drawer fleet band.
 * Reads session hooks/entries, fleet rows, and `listExtensions` (without forcing `enabled: true`
 * when tests configure `enabled: false`). Never calls per-extension status/settings/action hooks.
 */
export function useToolbarExtensions(): {
  items: ToolbarExtensionItem[];
} {
  const hub = useHubClient();
  const queryClient = useQueryClient();
  const { hooks } = useDeclaredHooks();
  const entries = useExtensionEntries();
  const hubAgents = useHubAgents({ includeUnlisted: false });
  const storeExtensions = useExtensions();

  const extQuery = useQuery({
    queryKey: ['adk', 'hub-extensions'] as const,
    queryFn: ({ signal }) => hub.listExtensions(signal),
    staleTime: staleFor('catalog'),
    refetchOnWindowFocus: false,
    retry: false,
  });

  const hubExtensions = useMemo<HubExtensionSummary[]>(
    () => [
      ...(extQuery.data?.extensions ?? []),
      ...(extQuery.data?.repos ?? []).flatMap((r) => (r.extensions ?? []).map((e) => ({ ...e, agent: r.agent }))),
    ],
    [extQuery.data],
  );

  // Reuse already-cached signals (populated by Home/Attention) with zero extra network calls.
  const cachedSignals = (() => {
    const out: Signal[] = [];
    const seen = new Set<string>();
    for (const [, doc] of queryClient.getQueriesData<SignalsDoc>({ queryKey: hubKeys.signalsAll })) {
      for (const sig of doc?.signals ?? []) {
        if (!seen.has(sig.id)) {
          seen.add(sig.id);
          out.push(sig);
        }
      }
    }
    return out;
  })();

  const items = useMemo(
    () =>
      buildToolbarExtensions({
        declaredHooks: hooks,
        entries,
        agentRows: hubAgents.data?.rows ?? [],
        unread: hubAgents.unread,
        hubExtensions,
        storeExtensions,
        mode: 'builder',
        signals: cachedSignals,
      }),
    [hooks, entries, hubAgents.data, hubAgents.unread, hubExtensions, storeExtensions, cachedSignals],
  );

  return { items };
}

function ownedAgentPriority(entry: ToolbarOwnedAgent): number {
  const waiting = entry.approvalsWaiting > 0;
  const hasAtt = entry.attention !== null;
  const isError = entry.stateKind === 'failed' || entry.stateKind === 'missing';
  const isAwake = entry.stateKind === 'serving' || entry.stateKind === 'updating';
  if ((hasAtt || waiting) && isError) return 4;
  if (hasAtt || waiting) return 3;
  if (isAwake) return 2;
  if (entry.state) return 1;
  return 0;
}

const ATTENTION_RANK: Record<ToolbarAttentionLevel, number> = {
  none: 0,
  ok: 1,
  warn: 2,
  error: 3,
};

/** Aggregates waiting counts and attention severity across installed extensions for the top-bar `widgets` badge. */
export function summarizeExtensionsAttention(
  items: readonly Pick<ToolbarExtensionItem, 'displayName' | 'badgeCount' | 'attentionLevel' | 'attentionReason'>[],
): ExtensionsAttentionSummary {
  let badgeCount = 0;
  let attentionLevel: ToolbarAttentionLevel = 'none';
  const sources: string[] = [];
  let attentionReason: string | null = null;

  for (const item of items) {
    badgeCount += item.badgeCount > 0 ? item.badgeCount : 0;
    if (ATTENTION_RANK[item.attentionLevel] > ATTENTION_RANK[attentionLevel]) {
      attentionLevel = item.attentionLevel;
    }
    if (item.badgeCount > 0 || item.attentionLevel === 'error' || item.attentionLevel === 'warn') {
      if (!sources.includes(item.displayName)) sources.push(item.displayName);
      if (!attentionReason && item.attentionReason) attentionReason = item.attentionReason;
    }
  }

  return { badgeCount, attentionLevel, sources, attentionReason };
}

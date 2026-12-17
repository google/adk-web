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

import { ROUTES } from '../../routes.ts';
import {
  ACC_ASK_BAR_ACTIONS,
  ACC_ASK_BAR_AGENTS,
  ACC_ASK_BAR_GO,
  ACC_ASK_CONFIRMS,
  ACC_ASK_GROUP_SWITCH_AGENT,
  ACC_ASK_GROUP_VIEWS,
  ACC_ASK_STATUS_DEPLOYING,
  ACC_ASK_STATUS_EVALUATING,
  ACC_ASK_STATUS_RUNNING,
  ACC_HOME_SEARCH_GROUP_AGENTS,
  ACC_HOME_SEARCH_GROUP_DESTINATIONS,
  ACC_HV2_RUNTIME_LOCAL,
  ACC_TOP_NAV_FLEET_OVERVIEW,
  accAskBarScope,
  accAskExtNoticeIssues,
  accAskExtNoticeWaiting,
} from '../../copy.ts';
import type { SignalRecord } from '../../hub/types.ts';
import { envLabelOf } from '../../ui/shared/environment.ts';
import { groupKey, type AgentGroup } from '../../platform/fleet/allAgentsModel.ts';
import { extensionVisitKey, viewVisitKey } from '../../platform/navigation/scope.ts';
import { ADK_MANAGER_MODULES, ADK_NAV_MODULES, moduleForPath } from '../../platform/navigation/modules.ts';
import { ADK_INSPECTOR_MODULE } from '../../platform/navigation/inspectorModule.ts';
import { resolveViewIcon, type ViewSpec } from '../../platform/views/index.ts';
import { canonicalExtensionId, type MarketEntry } from '../../platform/extensions/marketplace.ts';
import { statusSummaryOf } from '../fleet/index.ts';
import type { ExtensionNotice } from '../extensions/index.ts';
import { askReadCaveats } from './AskReadAs.tsx';
import {
  askAgentStageResults,
  askAgentSwitchResult,
  resolveAsk,
  type AskContext,
  type AskResolution,
  type AskResult,
} from './askResolver.ts';
import type { ActiveCliContext, AgentCliIntent, CliIntentSummary, RunningWorkKind } from './cliIntent.ts';

const EMPTY_AGENT_CAP = 4;
const SWITCH_AGENT_CAP = 3;
const EMPTY_DEST_CAP = 4;
const IN_AGENT_DEST_CAP = 3;
export const MATCH_AGENT_CAP = 6;

const ALL_ASK_MODULES = [...ADK_NAV_MODULES, ADK_INSPECTOR_MODULE, ...ADK_MANAGER_MODULES];

export interface SearchTrailingStatus {
  readonly text: string;
  readonly tone: 'error' | 'warning' | 'neutral';
}

type UnifiedSearchGroupId = 'in-agent' | 'go' | 'action' | 'agent' | 'destinations' | 'page';

export interface UnifiedSearchItem {
  readonly id: string;
  readonly kind: 'agent' | 'view' | 'extension' | 'go' | 'action' | 'page';
  readonly group: UnifiedSearchGroupId;
  readonly title: string;
  readonly subtitle?: string;
  readonly trailingStatus?: SearchTrailingStatus;
  readonly icon: string;
  readonly agent?: string;
  readonly repo?: string;
  readonly viewId?: string;
  readonly extensionId?: string;
  readonly askResult?: AskResult;
}

interface UnifiedSearchSection {
  readonly id: UnifiedSearchGroupId;
  readonly label: string;
  readonly showLabel: boolean;
  readonly items: readonly UnifiedSearchItem[];
}

export interface UnifiedSearchState {
  readonly sections: readonly UnifiedSearchSection[];
  readonly flatItems: readonly UnifiedSearchItem[];
  readonly totalAgents: number;
  readonly matchedAgents: number;
  readonly zeroQueryAgentCount: number;
  readonly resolution: AskResolution | null;
  readonly scope?: string;
  readonly cliContext: ActiveCliContext;
}

function cliIntentForGroup(group: AgentGroup, cliIntent: CliIntentSummary): AgentCliIntent | undefined {
  if (group.repo) {
    const byRepo = cliIntent.agentsByKey.get(groupKey(group));
    if (byRepo) return byRepo;
  }
  return cliIntent.agents.get(group.agent);
}

function runningLabelOf(kind: RunningWorkKind | null): string {
  switch (kind) {
    case 'eval':
      return ACC_ASK_STATUS_EVALUATING;
    case 'deploy':
      return ACC_ASK_STATUS_DEPLOYING;
    default:
      return ACC_ASK_STATUS_RUNNING;
  }
}

export interface RankZeroQueryAgentsInput {
  readonly groups: readonly AgentGroup[];
  readonly visitTimes: Readonly<Record<string, number>>;
  readonly recentOrder?: readonly string[];
  readonly cliIntent: CliIntentSummary;
  readonly ownedAgents: ReadonlySet<string>;
  readonly excludeAgent?: string;
  readonly limit?: number;
}

/**
 * Ranks zero-query agents strictly by active work and recency (no table pins):
 * 1) actively running CLI work
 * 2) recently touched (max of UI visit and CLI activity, with `recentOrder` breaking same-ms ties)
 * 3) cold-start fill: local workspace repos -> owned -> recently active across fleet -> A-Z.
 */
export function rankZeroQueryAgents({
  groups,
  visitTimes,
  recentOrder,
  cliIntent,
  ownedAgents,
  excludeAgent,
  limit = EMPTY_AGENT_CAP,
}: RankZeroQueryAgentsInput): AgentGroup[] {
  const recentRank = recentOrder?.length
    ? new Map(recentOrder.map((name, idx) => [name, idx]))
    : null;
  const candidates = excludeAgent ? groups.filter((g) => g.agent !== excludeAgent) : [...groups];
  candidates.sort((a, b) => {
    const cliA = cliIntentForGroup(a, cliIntent);
    const cliB = cliIntentForGroup(b, cliIntent);
    const runA = cliA?.running ? 1 : 0;
    const runB = cliB?.running ? 1 : 0;
    if (runA !== runB) return runB - runA;
    if (runA === 1 && runB === 1) {
      const diff = (cliB?.lastAt ?? 0) - (cliA?.lastAt ?? 0);
      if (diff !== 0) return diff;
    }

    const touchA = Math.max(visitTimes[a.agent] ?? 0, cliA?.lastAt ?? 0);
    const touchB = Math.max(visitTimes[b.agent] ?? 0, cliB?.lastAt ?? 0);
    if ((touchA > 0) !== (touchB > 0)) return touchB > 0 ? 1 : -1;
    if (touchA !== touchB) return touchB - touchA;
    if (touchA > 0 && recentRank) {
      const idxA = recentRank.get(a.agent) ?? Number.MAX_SAFE_INTEGER;
      const idxB = recentRank.get(b.agent) ?? Number.MAX_SAFE_INTEGER;
      if (idxA !== idxB) return idxA - idxB;
    }

    const localA = a.rows.some((r) => r.target === 'local') ? 1 : 0;
    const localB = b.rows.some((r) => r.target === 'local') ? 1 : 0;
    if (localA !== localB) return localB - localA;

    const ownedA = ownedAgents.has(a.agent) ? 1 : 0;
    const ownedB = ownedAgents.has(b.agent) ? 1 : 0;
    if (ownedA !== ownedB) return ownedB - ownedA;

    if (a.recentAt !== b.recentAt) return b.recentAt - a.recentAt;
    return a.agent.localeCompare(b.agent);
  });
  const seenAgents = new Set<string>();
  const deduped: AgentGroup[] = [];
  for (const group of candidates) {
    const key = group.agent.trim().toLowerCase();
    if (!key || seenAgents.has(key)) continue;
    seenAgents.add(key);
    deduped.push(group);
    if (deduped.length >= limit) break;
  }
  return deduped;
}

interface AgentPresentationInput {
  readonly group: AgentGroup;
  readonly signalsByAgent?: ReadonlyMap<string, readonly SignalRecord[]>;
  readonly cliIntent: CliIntentSummary;
  readonly query?: string;
}

/**
 * Formats an agent row's subtitle and trailing live status:
 * - Full `envLabelOf()` labels (`Development`, `Staging`, `Production`, `Local`)
 * - Omits `Healthy` (silence = healthy)
 * - Surfaces `statusCauses.ts` error/warning ink or running CLI state on the right
 * - Prepends matched team/owner when a query matched metadata rather than agent name.
 */
export function agentPresentationOf({
  group,
  signalsByAgent,
  cliIntent,
  query = '',
}: AgentPresentationInput): {
  readonly subtitle: string;
  readonly trailingStatus?: SearchTrailingStatus;
  readonly statusWord: string;
} {
  const hasLocal = group.rows.some((r) => r.target === 'local');
  const runtimes = [
    ...(hasLocal ? [ACC_HV2_RUNTIME_LOCAL] : []),
    ...group.runtimes.filter((r) => !hasLocal || r !== ACC_HV2_RUNTIME_LOCAL),
  ];
  const envs = group.envs.map(envLabelOf).join(', ');
  const baseParts = [runtimes.join(', '), envs || null].filter((p): p is string => Boolean(p));

  const needle = query.trim().toLowerCase();
  const matchedMeta: string[] = [];
  if (needle && !group.agent.toLowerCase().includes(needle)) {
    if (group.team && group.team.toLowerCase().includes(needle)) matchedMeta.push(group.team);
    if (group.owner && group.owner.toLowerCase().includes(needle)) matchedMeta.push(group.owner);
  }
  const subtitle = [...matchedMeta, ...baseParts].join(', ');

  const summary = statusSummaryOf(group, undefined, signalsByAgent?.get(group.agent));
  const cli = cliIntentForGroup(group, cliIntent);
  let trailingStatus: SearchTrailingStatus | undefined;
  if (summary.severity === 'error' || summary.severity === 'warning') {
    trailingStatus = { text: summary.word, tone: summary.severity };
  } else if (cli?.running) {
    trailingStatus = { text: runningLabelOf(cli.runningKind), tone: 'neutral' };
  }

  return {
    subtitle,
    trailingStatus,
    statusWord: summary.word,
  };
}

interface RankZeroQueryDestinationsInput {
  readonly customViews: readonly ViewSpec[];
  readonly installedExtensions: readonly MarketEntry[];
  readonly pinnedExtensionIds: ReadonlySet<string>;
  readonly notices: ReadonlyMap<string, ExtensionNotice>;
  readonly visitTimes: Readonly<Record<string, number>>;
  readonly cliIntent: CliIntentSummary;
  readonly limit?: number;
}

interface RankedDestination {
  readonly running: boolean;
  readonly touchedAt: number;
  readonly coldTier: number;
  readonly orderIndex: number;
  readonly item: UnifiedSearchItem;
}

function noticeForExtension(
  entry: MarketEntry,
  notices: ReadonlyMap<string, ExtensionNotice>,
): ExtensionNotice | undefined {
  const candidates = [entry.id, ...(entry.aliases ?? [])].map(canonicalExtensionId);
  for (const id of candidates) {
    const found = notices.get(id);
    if (found) return found;
  }
  return undefined;
}

function extensionNoticeStatus(
  notice: ExtensionNotice | undefined,
  running: boolean,
): SearchTrailingStatus | undefined {
  if (notice) {
    const text =
      notice.waiting > 0 && notice.issueAgents === 0
        ? accAskExtNoticeWaiting(notice.waiting)
        : accAskExtNoticeIssues(notice.count);
    return {
      text,
      tone: notice.level === 'error' ? 'error' : 'warning',
    };
  }
  if (running) {
    return { text: ACC_ASK_STATUS_RUNNING, tone: 'neutral' };
  }
  return undefined;
}

/**
 * Ranks zero-query destinations (Section 2, 1-line compact rows):
 * `Fleet overview` + user custom views + installed extensions (excluding analytical templates).
 */
export function rankZeroQueryDestinations({
  customViews,
  installedExtensions,
  pinnedExtensionIds,
  notices,
  visitTimes,
  cliIntent,
  limit = EMPTY_DEST_CAP,
}: RankZeroQueryDestinationsInput): UnifiedSearchItem[] {
  const ranked: RankedDestination[] = [];

  ranked.push({
    running: false,
    touchedAt: visitTimes['view:fleet'] ?? 0,
    coldTier: 0,
    orderIndex: 0,
    item: {
      id: 'dest:fleet',
      kind: 'view',
      group: 'destinations',
      title: ACC_TOP_NAV_FLEET_OVERVIEW,
      icon: 'hub',
      askResult: {
        id: 'go:/fleet',
        kind: 'go',
        title: ACC_TOP_NAV_FLEET_OVERVIEW,
        icon: 'hub',
        route: ROUTES.DEV_TOOLS_ADK_FLEET,
        query: { app: '' },
        chips: [],
        cli: 'agents-cli deployments list',
        path: ROUTES.DEV_TOOLS_ADK_FLEET,
      },
    },
  });

  customViews.forEach((view, idx) => {
    const path = `${ROUTES.DEV_TOOLS_ADK_HOME}?view=${encodeURIComponent(view.id)}`;
    ranked.push({
      running: false,
      touchedAt: visitTimes[viewVisitKey(view.id)] ?? 0,
      coldTier: 1,
      orderIndex: idx,
      item: {
        id: `view:${view.id}`,
        kind: 'view',
        group: 'destinations',
        title: view.name,
        icon: resolveViewIcon(view.icon),
        viewId: view.id,
        askResult: {
          id: `view:${view.id}`,
          kind: 'page',
          title: view.name,
          icon: resolveViewIcon(view.icon),
          route: ROUTES.DEV_TOOLS_ADK_HOME,
          query: { app: '', view: view.id },
          chips: [],
          cli: '',
          path,
        },
      },
    });
  });

  installedExtensions.forEach((entry, idx) => {
    const canonical = canonicalExtensionId(entry.id);
    const cliExt = cliIntent.extensions.get(canonical);
    const running = Boolean(cliExt?.running);
    const touchedAt = Math.max(visitTimes[extensionVisitKey(canonical)] ?? 0, cliExt?.lastAt ?? 0);
    const notice = noticeForExtension(entry, notices);
    const hasNotice = Boolean(notice);
    const activeExtension = entry.agents.length > 0 || pinnedExtensionIds.has(entry.id);
    const route = `${ROUTES.DEV_TOOLS_ADK_EXTENSIONS}/${encodeURIComponent(canonical)}`;

    ranked.push({
      running,
      touchedAt,
      coldTier: hasNotice ? 2 : activeExtension ? 3 : 4,
      orderIndex: idx,
      item: {
        id: `ext:${entry.id}`,
        kind: 'extension',
        group: 'destinations',
        title: entry.name,
        trailingStatus: extensionNoticeStatus(notice, running),
        icon: entry.icon,
        extensionId: canonical,
        askResult: {
          id: `ext:${canonical}`,
          kind: 'page',
          title: entry.name,
          icon: entry.icon,
          route,
          query: {},
          chips: [],
          cli: entry.command ?? 'agents-cli extension list',
          path: route,
        },
      },
    });
  });

  ranked.sort((a, b) => {
    if (a.running !== b.running) return a.running ? -1 : 1;
    if ((a.touchedAt > 0) !== (b.touchedAt > 0)) return b.touchedAt > 0 ? 1 : -1;
    if (a.touchedAt !== b.touchedAt) return b.touchedAt - a.touchedAt;
    if (a.coldTier !== b.coldTier) return a.coldTier - b.coldTier;
    return a.orderIndex - b.orderIndex;
  });

  return ranked.slice(0, limit).map((entry) => entry.item);
}

function matchRankOf(group: AgentGroup, statusWord: string, needle: string): number | null {
  const name = group.agent.toLowerCase();
  const display = group.displayName?.toLowerCase() ?? '';
  if (name === needle || (display && display === needle)) return 0;
  if (name.startsWith(needle) || (display && display.startsWith(needle))) return 1;
  if (name.includes(needle) || (display && display.includes(needle))) return 2;
  const haystacks = [
    group.runtime,
    ...group.runtimes,
    ...group.envs,
    ...group.envs.map(envLabelOf),
    group.stage,
    statusWord,
    group.owner ?? '',
    group.team ?? '',
  ];
  return haystacks.some((value) => value.toLowerCase().includes(needle)) ? 3 : null;
}

function resultSubtitleOf(result: AskResult, index: number, resolution: AskResolution): string | undefined {
  const modId = moduleForPath(result.route);
  const modDesc = ALL_ASK_MODULES.find((m) => m.route === result.route || m.id === modId)?.description;
  const parts = [
    ...(index === 0 ? askReadCaveats(resolution.read) : []),
    result.detail ?? (result.kind !== 'agent' && !result.agent && !result.chips.length ? modDesc : undefined),
    result.mutates && !result.copyOnly ? ACC_ASK_CONFIRMS : undefined,
  ].filter((p): p is string => Boolean(p));
  return parts.length > 0 ? parts.join(', ') : undefined;
}

function buildAgentItem(
  group: AgentGroup,
  askCtx: AskContext,
  signalsByAgent: ReadonlyMap<string, readonly SignalRecord[]> | undefined,
  cliIntent: CliIntentSummary,
  query = '',
  overrideResult?: AskResult,
): UnifiedSearchItem {
  const { subtitle, trailingStatus } = agentPresentationOf({ group, signalsByAgent, cliIntent, query });
  const askResult = overrideResult ?? askAgentSwitchResult(askCtx, group.agent, 'agent');
  return {
    id: `agent:${group.agent}:${group.repo ?? ''}`,
    kind: 'agent',
    group: 'agent',
    title: group.displayName ?? group.agent,
    subtitle,
    trailingStatus,
    icon: 'robot_2',
    agent: group.agent,
    repo: group.repo,
    askResult,
  };
}

export interface BuildUnifiedSearchStateInput {
  readonly query: string;
  readonly askCtx: AskContext;
  readonly groups: readonly AgentGroup[];
  readonly signalsByAgent?: ReadonlyMap<string, readonly SignalRecord[]>;
  readonly cliIntent: CliIntentSummary;
  readonly visitTimes: Readonly<Record<string, number>>;
  readonly recentOrder?: readonly string[];
  readonly ownedAgents: ReadonlySet<string>;
  readonly customViews: readonly ViewSpec[];
  readonly installedExtensions: readonly MarketEntry[];
  readonly pinnedExtensionIds: ReadonlySet<string>;
  readonly notices: ReadonlyMap<string, ExtensionNotice>;
}

/** Builds the complete unified search result model for both HomeAgentSearch and CommandBar. */
export function buildUnifiedSearchState(input: BuildUnifiedSearchStateInput): UnifiedSearchState {
  const {
    query,
    askCtx,
    groups,
    signalsByAgent,
    cliIntent,
    visitTimes,
    recentOrder,
    ownedAgents,
    customViews,
    installedExtensions,
    pinnedExtensionIds,
    notices,
  } = input;

  const trimmed = query.trim();
  const groupByAgent = new Map<string, AgentGroup>();
  for (const g of groups) {
    if (!groupByAgent.has(g.agent)) groupByAgent.set(g.agent, g);
  }

  // Case A & B: Zero-query state
  if (!trimmed) {
    const scope = askCtx.scope;
    const sections: UnifiedSearchSection[] = [];

    if (scope) {
      const scopedGroup = groupByAgent.get(scope);
      const scopedSummary = scopedGroup
        ? statusSummaryOf(scopedGroup, undefined, signalsByAgent?.get(scope))
        : undefined;
      const inAgentStages = askAgentStageResults(askCtx, scope, askCtx.currentAgentPath).map(
        (res): UnifiedSearchItem => {
          const matchingCause = scopedSummary?.causes.find((c) => c.route === res.route);
          return {
            id: `stage:${res.path}`,
            kind: 'go',
            group: 'in-agent',
            title: res.title,
            trailingStatus: matchingCause
              ? { text: matchingCause.short, tone: matchingCause.severity }
              : undefined,
            icon: res.icon,
            agent: scope,
            askResult: res,
          };
        },
      );
      if (inAgentStages.length > 0) {
        sections.push({
          id: 'in-agent',
          label: accAskBarScope(scope),
          showLabel: true,
          items: inAgentStages,
        });
      }

      const switchAgents = rankZeroQueryAgents({
        groups,
        visitTimes,
        recentOrder,
        cliIntent,
        ownedAgents,
        excludeAgent: scope,
        limit: SWITCH_AGENT_CAP,
      }).map((g) => buildAgentItem(g, askCtx, signalsByAgent, cliIntent));
      if (switchAgents.length > 0) {
        sections.push({
          id: 'agent',
          label: ACC_ASK_GROUP_SWITCH_AGENT,
          showLabel: true,
          items: switchAgents,
        });
      }

      const viewsAndExts = rankZeroQueryDestinations({
        customViews,
        installedExtensions,
        pinnedExtensionIds,
        notices,
        visitTimes,
        cliIntent,
        limit: IN_AGENT_DEST_CAP,
      });
      if (viewsAndExts.length > 0) {
        sections.push({
          id: 'destinations',
          label: ACC_ASK_GROUP_VIEWS,
          showLabel: true,
          items: viewsAndExts,
        });
      }

      const flatItems = sections.flatMap((s) => s.items);
      return {
        sections,
        flatItems,
        totalAgents: groups.length,
        matchedAgents: 0,
        zeroQueryAgentCount: switchAgents.length,
        resolution: null,
        scope,
        cliContext: cliIntent.latestContext,
      };
    }

    const topAgents = rankZeroQueryAgents({
      groups,
      visitTimes,
      recentOrder,
      cliIntent,
      ownedAgents,
      limit: EMPTY_AGENT_CAP,
    }).map((g) => buildAgentItem(g, askCtx, signalsByAgent, cliIntent));
    if (topAgents.length > 0) {
      sections.push({
        id: 'agent',
        label: ACC_HOME_SEARCH_GROUP_AGENTS,
        showLabel: false,
        items: topAgents,
      });
    }

    const topDestinations = rankZeroQueryDestinations({
      customViews,
      installedExtensions,
      pinnedExtensionIds,
      notices,
      visitTimes,
      cliIntent,
      limit: EMPTY_DEST_CAP,
    });
    if (topDestinations.length > 0) {
      sections.push({
        id: 'destinations',
        label: ACC_HOME_SEARCH_GROUP_DESTINATIONS,
        showLabel: false,
        items: topDestinations,
      });
    }

    const flatItems = sections.flatMap((s) => s.items);
    return {
      sections,
      flatItems,
      totalAgents: groups.length,
      matchedAgents: 0,
      zeroQueryAgentCount: topAgents.length,
      resolution: null,
      scope: askCtx.scope,
      cliContext: cliIntent.latestContext,
    };
  }

  // Case C: Active query
  const resolution = resolveAsk(trimmed, askCtx);
  const needle = trimmed.toLowerCase();

  const orderedByRecency = rankZeroQueryAgents({
    groups,
    visitTimes,
    recentOrder,
    cliIntent,
    ownedAgents,
    limit: groups.length,
  });
  const recencyIndex = new Map(orderedByRecency.map((g, idx) => [groupKey(g), idx]));

  const scoredGroups: { rank: number; recency: number; group: AgentGroup }[] = [];
  for (const group of groups) {
    const summary = statusSummaryOf(group, undefined, signalsByAgent?.get(group.agent));
    const rank = matchRankOf(group, summary.word, needle);
    if (rank !== null) {
      scoredGroups.push({
        rank,
        recency: recencyIndex.get(groupKey(group)) ?? Number.MAX_SAFE_INTEGER,
        group,
      });
    }
  }
  scoredGroups.sort((a, b) => a.rank - b.rank || a.recency - b.recency);

  const goItems: UnifiedSearchItem[] = [];
  const actionItems: UnifiedSearchItem[] = [];
  const agentItems: UnifiedSearchItem[] = [];
  const pageItems: UnifiedSearchItem[] = [];
  const seenKeys = new Set<string>();
  const seenAgentNames = new Set<string>();

  const claimKey = (res: AskResult | undefined, fallbackId: string): boolean => {
    const key = res?.path || res?.id || fallbackId;
    if (seenKeys.has(key)) return false;
    seenKeys.add(key);
    return true;
  };

  resolution.results.forEach((res, idx) => {
    if (res.kind === 'action') {
      if (!claimKey(res, res.id)) return;
      actionItems.push({
        id: res.id,
        kind: 'action',
        group: 'action',
        title: res.title,
        subtitle: resultSubtitleOf(res, idx, resolution),
        icon: res.icon,
        agent: res.agent,
        askResult: res,
      });
      return;
    }

    if (res.kind === 'agent' || res.agentSwitch) {
      const targetGroup = res.agent ? groupByAgent.get(res.agent) : undefined;
      if (targetGroup && !seenAgentNames.has(targetGroup.agent)) {
        const item = buildAgentItem(targetGroup, askCtx, signalsByAgent, cliIntent, trimmed, {
          ...res,
          kind: 'agent',
        });
        if (!claimKey(item.askResult, item.id)) return;
        seenAgentNames.add(targetGroup.agent);
        agentItems.push(item);
        return;
      }
      if (!claimKey(res, res.id)) return;
      if (res.agent) seenAgentNames.add(res.agent);
      agentItems.push({
        id: res.id,
        kind: 'agent',
        group: 'agent',
        title: res.title,
        subtitle: resultSubtitleOf(res, idx, resolution),
        icon: res.icon,
        agent: res.agent,
        askResult: { ...res, kind: 'agent' },
      });
      return;
    }

    if (res.kind === 'go') {
      if (!claimKey(res, res.id)) return;
      goItems.push({
        id: res.id,
        kind: 'go',
        group: 'go',
        title: res.title,
        subtitle: resultSubtitleOf(res, idx, resolution),
        icon: res.icon,
        agent: res.agent,
        askResult: res,
      });
      return;
    }

    if (!claimKey(res, res.id)) return;
    pageItems.push({
      id: res.id,
      kind: res.id.startsWith('view:') ? 'view' : res.id.startsWith('ext:') ? 'extension' : 'page',
      group: 'page',
      title: res.title,
      subtitle: resultSubtitleOf(res, idx, resolution),
      icon: res.icon,
      viewId: res.id.startsWith('view:') ? res.id.slice(5) : undefined,
      extensionId: res.id.startsWith('ext:') ? res.id.slice(4) : undefined,
      askResult: res,
    });
  });

  for (const { group } of scoredGroups) {
    if (agentItems.length >= MATCH_AGENT_CAP) break;
    if (seenAgentNames.has(group.agent)) continue;
    const item = buildAgentItem(group, askCtx, signalsByAgent, cliIntent, trimmed);
    if (!claimKey(item.askResult, item.id)) continue;
    seenAgentNames.add(group.agent);
    agentItems.push(item);
  }

  const sections: UnifiedSearchSection[] = [];
  const mergedGo =
    goItems.length > 0 && pageItems.some((p) => p.kind === 'page')
      ? [...goItems, ...pageItems.filter((p) => p.kind === 'page')]
      : goItems;
  const remainingPages =
    goItems.length > 0 ? pageItems.filter((p) => p.kind !== 'page') : pageItems;

  if (mergedGo.length > 0) {
    sections.push({ id: 'go', label: ACC_ASK_BAR_GO, showLabel: true, items: mergedGo });
  }
  if (actionItems.length > 0) {
    sections.push({ id: 'action', label: ACC_ASK_BAR_ACTIONS, showLabel: true, items: actionItems });
  }
  if (agentItems.length > 0) {
    sections.push({ id: 'agent', label: ACC_ASK_BAR_AGENTS, showLabel: true, items: agentItems });
  }
  if (remainingPages.length > 0) {
    const pageLabel = remainingPages.every((p) => p.kind === 'view')
      ? ACC_ASK_GROUP_VIEWS
      : remainingPages.every((p) => p.kind === 'view' || p.kind === 'extension')
        ? ACC_HOME_SEARCH_GROUP_DESTINATIONS
        : ACC_ASK_BAR_GO;
    sections.push({ id: 'page', label: pageLabel, showLabel: true, items: remainingPages });
  }

  return {
    sections,
    flatItems: sections.flatMap((s) => s.items),
    totalAgents: groups.length,
    matchedAgents: scoredGroups.length,
    zeroQueryAgentCount: 0,
    resolution,
    scope: askCtx.scope,
    cliContext: cliIntent.latestContext,
  };
}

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
 * The Home agent search.
 *
 * One search in two places: the hero field (`HomeAgentSearch`, under the Home title) and the compact field in the top
 * bar (`HomeBarSearch`, shown once the hero field scrolls above the fold). Both are a `HomeSearchField` that reads the
 * one query and open state from `platform/ask/homeSearchStore.ts`; only the field at the active anchor (the visible
 * one) expands. When open, the search box itself expands downward into one connected elevated box wrapping both the
 * input row and the suggestion list (Chrome New Tab / Google Search treatment), overlaying the page from a fixed-height
 * layout slot so nothing underneath moves (R6.1c).
 *
 * - A press anywhere on the field (glyph, padding, the input again after Escape) or an arrow key opens it (R6.1b).
 * - Empty query: "Recent searches" (the last 5 agent/view picks and agent-matching typed searches, `askHistory.ts`),
 *   "Suggestions" (pinned and recent agents), and "Views" (up to 3 Home view tabs, deduped against Recent searches).
 *   A query: matching agents, then matching views and pages.
 * - One row anatomy for every row, suggestion or result: one 36px line with
 *   its glyph, its name, then at most one muted fact at the line's end (an agent's status, a page's count). The list
 *   ends on a row boundary, never on a cut row. Once the person types, the footer is a row of the same anatomy and
 *   type: the fleet search for the query with its count. It is the listbox's last option, so the arrows reach it and
 *   Enter runs it (verify N1). No match is one muted line that names the query, outside any group, and the live region
 *   says there are no results.
 * - A pick goes straight to its page: an agent's Overview or a resolver page (R6.1e). Leaving Home or returning to Home
 *   resets the field to empty; while a free-text fleet search (`?ask="…"`) filters Home's agents, the field shows its
 *   text and clearing the field drops the filter, while structured filter chips (`?ask=env:prod`) never fill the field.
 * - On the hero field, the shortcut shows as ghost text at the field's end: "⌘K" on Apple platforms, "Ctrl K"
 *   elsewhere, in muted ink with no keycap, while the field is empty and unfocused; it fades out on focus or text, and the
 *   Clear button then owns that end. The compact top-bar state omits the shortcut ghost text while keeping
 *   `aria-keyshortcuts` on the input. It takes no press and is hidden from assistive tech. It is the one place the
 *   shortcut is named, so the field has no tooltip. The listbox reads the result count out politely (C1). Focus wins
 *   over hover on the field's edge.
 */
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { useSearchParams } from 'react-router-dom';
import { ROUTES } from '../../routes.ts';
import { cn } from '../../lib/utils.ts';
import { smoothCornersFor } from '../../styles/cornerSmoothing.ts';
import { Icon } from '../../styles/Icons.tsx';
import { MenuDivider } from '../../ui/menu/MenuDivider.tsx';
import { MenuItem } from '../../ui/menu/MenuItem.tsx';
import { ACC_FLOAT_SURFACE, ACC_LEVEL } from '../../ui/shared/elevation.ts';
import { ACC_EASE_GLIDE } from '../../ui/shared/motion.ts';
import { envLabelOf } from '../../ui/shared/environment.ts';
import { HeaderIconButton } from '../../ui/shared/HeaderIconButton.tsx';
import { Tooltip } from '../../ui/tooltip/Tooltip.tsx';
import { ACC_ASK_PARAM, decodeAskChips, type AskChip } from '../../platform/ask/askChips.ts';
import { askAgentPredicate } from '../../platform/ask/askFilters.ts';
import {
  ACC_HOME_SEARCH_ATTR,
  closeHomeSearch,
  getHomeSearch,
  registerHomeSearchField,
  setHomeSearchOpen,
  setHomeSearchQuery,
  useHomeSearch,
  useHomeSearchAnchor,
  type HomeSearchAnchor,
} from '../../platform/ask/homeSearchStore.ts';
import { useAppNavigate } from '../../platform/core/state.ts';
import { agentGroupsOf, groupRowsByAgent, type AgentGroup } from '../../platform/fleet/allAgentsModel.ts';
import { useHubAgents } from '../../platform/fleet/useHubAgents.ts';
import { pinsFirst } from '../../platform/navigation/fleetPinView.ts';
import { recordAccVisit, useViewPinList, useVisitTimes } from '../../platform/navigation/pins.ts';
import { recentFirst } from '../../platform/navigation/recent.ts';
import { viewVisitKey } from '../../platform/navigation/scope.ts';
import { resolveViewIcon, useViews, type ViewSpec } from '../../platform/views/index.ts';
import { ACC_SHORTCUTS, ariaKeyshortcuts, isApplePlatform } from '../../sdk/core/platform/shortcuts.ts';
import { scrollIntoList } from '../../sdk/core/lists/listbox.ts';
import { composeRefs } from '../../sdk/react/composeRefs.ts';
import { useLayer } from '../../sdk/react/useLayer.ts';
import { useListbox } from '../../sdk/react/useListbox.ts';
import type { AgentRow } from '../../hub/types.ts';
import {
  ACC_ASK_GROUP_VIEWS,
  ACC_HEALTH_LABEL,
  ACC_HOME_SEARCH_CLEAR,
  ACC_HOME_SEARCH_EMPTY,
  ACC_HOME_SEARCH_GROUP_AGENTS,
  ACC_HOME_SEARCH_GROUP_RECENT_SEARCHES,
  ACC_HOME_SEARCH_GROUP_SUGGESTIONS,
  ACC_HOME_SEARCH_GROUP_DESTINATIONS,
  ACC_HOME_SEARCH_LABEL,
  ACC_HOME_SEARCH_PLACEHOLDER_BUILDER,
  ACC_HV2_STATUS_UNLISTED,
  ACC_O28_STATUS_NONE,
  LABEL_VIEW,
  SDK_LISTBOX_MESSAGES,
  accAskCountAgents,
  accHomeSearchNoMatch,
  accHomeSearchShortcutHint,
} from '../../copy.ts';
import {
  isAgentOverviewPlace,
  isViewPlace,
  rememberAskPlace,
  rememberTypedSearch,
  useAskSearchHistory,
  type AskRecent,
} from './askHistory.ts';
import { askFleetSearch, resolveAsk, type AskResult } from './askResolver.ts';
import { useAskContext, useAskGo } from './useAskGo.ts';

const EMPTY_ROWS: readonly AgentRow[] = [];
const RECENT_SEARCH_CAP = 5;
const SUGGESTED_AGENT_CAP = 5;
const SUGGESTED_VIEW_CAP = 3;
// A query lists few rows: the footer's fleet search carries the full count, and the list fits the dropdown at rest.
const MATCH_AGENT_CAP = 5;
const MATCH_VIEW_CAP = 2;
/** The listbox's bottom padding (`p-2`): the list's end sits this far under the last whole row. */
const LIST_PAD_PX = 8;
/** Shortest text worth keeping as a recent search when the person leaves without a pick. */
const TYPED_SEARCH_MIN = 2;
const SHORTCUT_KEYS = ariaKeyshortcuts(ACC_SHORTCUTS.commandBar);

/** Every field input carries this, so the visible field can take focus over from the one that scrolled away. */
const INPUT_ATTR = 'data-acc-home-search-input';

/** Crisp vertical expand when the search box grows downward to reveal suggestions (180ms UI ease-out). */
const EXPAND_TRANSITION = { duration: 0.18, ease: ACC_EASE_GLIDE } as const;

/**
 * The one field scale per place: the hero is a 48px pill (`24px` radius), Body L, drawing the 20px
 * glyph 16px in and text 48px in to share the suggestion rows' axes (callout C1), with the shortcut hint at its end;
 * the bar is a compact 32px inline pill (`16px` radius), Body M, with a 16px glyph 12px in, 8px before the
 * placeholder, no shortcut hint, and a concentric 24px Clear circle 4px from its end. Both keep their exact pill
 * corner radius when expanded downward into one connected box (Chrome New Tab / Google Search treatment).
 */
const FIELD_SCALE: Record<
  HomeSearchAnchor,
  {
    readonly slot: string;
    readonly trigger: string;
    readonly glyph: number;
    readonly input: string;
    readonly hint: string | null;
    readonly corners: React.CSSProperties;
    readonly panelMaxHeight: string;
    readonly panelFootPad: string;
    readonly dividerInset: string;
    readonly footerPad: string;
  }
> = {
  hero: {
    slot: 'h-12',
    trigger: 'h-12 gap-3 pl-4 pr-4 has-[button]:pr-2',
    glyph: 20,
    input: 'body-large',
    hint: 'body-small',
    corners: smoothCornersFor(24, 48),
    panelMaxHeight: 'max-h-[min(420px,55vh)]',
    panelFootPad: 'pb-1',
    dividerInset: 'mx-4',
    footerPad: 'px-2 pt-2 pb-3',
  },
  bar: {
    slot: 'h-8',
    trigger: 'h-8 gap-2 pl-3 pr-3 has-[button]:pr-1',
    glyph: 16,
    input: 'body-medium',
    hint: null,
    corners: smoothCornersFor(16, 32),
    panelMaxHeight: 'max-h-[min(420px,calc(100vh-84px))]',
    panelFootPad: '',
    dividerInset: 'mx-3',
    footerPad: 'p-2',
  },
};

/**
 * The shortcut's ghost text: at the field's end, as far in by ink as the search glyph's ink is
 * from the start (the glyph's box sits 16px in and its ink 18px, measured; the text's ink fills its box, so
 * the box ends 18px in: `end-4` and a 2px optical margin), in Body S (`body-small`), muted ink with no keycap, border or fill. It shows while the input
 * shows its placeholder and has no focus, and fades out (150ms, opacity only) on focus or text. It takes no press: a press
 * there lands on the field, which focuses the input.
 */
const SHORTCUT_HINT =
  'pointer-events-none absolute inset-y-0 end-4 me-0.5 flex select-none items-center text-ui-on-surface-variant opacity-0 transition-opacity duration-short3 ease-standard peer-placeholder-shown:opacity-100 peer-focus:opacity-0 motion-reduce:transition-none';
/** While the hint shows, the placeholder keeps clear of it (a narrow bar field). */
const INPUT_ROOM_FOR_HINT = '[&:placeholder-shown:not(:focus)]:pe-12';

export interface HomeAgentSearchProps {
  readonly id: string;
  readonly className?: string;
}

/** Every row's parts (one anatomy): its glyph, its name, and at most one muted fact at the line's end. */
interface RowParts {
  readonly id: string;
  readonly title: string;
  readonly icon: string;
  readonly fact?: string;
}

type SearchOptionItem = RowParts &
  (
    | { readonly kind: 'agent'; readonly group: AgentGroup }
    | { readonly kind: 'view'; readonly view: ViewSpec }
    | { readonly kind: 'recent'; readonly recent: AskRecent }
    | { readonly kind: 'ask'; readonly result: AskResult }
  );

/** The footer's option key: fleet search on a typed query. */
const FOOTER_FLEET_SEARCH = 'footer:fleet-search';

/** The footer row: the rows' parts, and its listbox key and kind. */
interface FooterRow extends Omit<RowParts, 'id'> {
  readonly key: typeof FOOTER_FLEET_SEARCH;
  readonly kind: 'fleet-search';
}

interface SearchGroup {
  readonly key: string;
  readonly label: string;
  readonly items: readonly SearchOptionItem[];
}

function statusLabelOf(status: AgentGroup['status']): string {
  switch (status) {
    case 'healthy':
      return ACC_HEALTH_LABEL.healthy;
    case 'failing':
      return ACC_HEALTH_LABEL.error;
    case 'attention':
      return ACC_HEALTH_LABEL.warning;
    case 'not-deployed':
      return ACC_O28_STATUS_NONE;
    case 'unlisted':
      return ACC_HV2_STATUS_UNLISTED;
  }
}

function matchRankOf(group: AgentGroup, needle: string): number | null {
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
    statusLabelOf(group.status),
    group.owner ?? '',
    group.team ?? '',
  ];
  return haystacks.some((value) => value.toLowerCase().includes(needle)) ? 3 : null;
}

/** An agent row: a pinned agent leads with the pin, and the one fact at the line's end is its status word. */
const agentItemOf = (group: AgentGroup, pinned: boolean): SearchOptionItem => ({
  id: `agent:${group.agent}:${group.repo ?? ''}`,
  kind: 'agent',
  title: group.displayName ?? group.agent,
  icon: pinned ? 'push_pin' : 'robot_2',
  fact: statusLabelOf(group.status),
  group,
});

/** The free-text fleet search that filters Home's agents now (`?ask="…"`), or an empty string. */
function askTextOf(raw: string | null): string {
  return decodeAskChips(raw)
    .filter((chip): chip is Extract<AskChip, { kind: 'text' }> => chip.kind === 'text')
    .map((chip) => chip.value)
    .join(' ')
    .trim();
}

/** Whether `query` matches at least one agent in the current fleet (by name or structured agent metadata). */
function matchesAnyAgent(orderedAgents: readonly AgentGroup[], query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return false;
  return orderedAgents.some((group) => matchRankOf(group, needle) !== null);
}

/**
 * Ends the list on a row boundary (C1): when its rows overflow, the list's height stops under the last whole row (plus
 * its padding), so no row shows cut in half at rest. Rows are read relative to the list (`relative`).
 */
export function fitListToRows(list: HTMLElement): void {
  list.style.maxHeight = '';
  if (list.scrollHeight <= list.clientHeight + 1) return;
  const limit = list.clientHeight - LIST_PAD_PX;
  let end = 0;
  for (const option of list.querySelectorAll<HTMLElement>('[role="option"]')) {
    const bottom = option.offsetTop + option.offsetHeight;
    if (bottom <= limit + 0.5) end = Math.max(end, bottom);
  }
  if (end > 0) list.style.maxHeight = `${end + LIST_PAD_PX}px`;
}

/** The agents in pin order, then by last visit: the order suggestions and quick jumps share. */
function useOrderedAgents(): readonly AgentGroup[] {
  const hub = useHubAgents();
  const pinnedList = useViewPinList('home');
  const visitTimes = useVisitTimes();
  return useMemo(() => {
    const groups = agentGroupsOf(groupRowsByAgent(hub.data?.rows ?? EMPTY_ROWS));
    const pinSet = new Set(pinnedList);
    const pinned = pinsFirst(
      groups.filter((g) => pinSet.has(g.agent)),
      pinnedList,
      (g) => g.agent,
    );
    const rest = recentFirst(
      groups.filter((g) => !pinSet.has(g.agent)),
      visitTimes,
    );
    return [...pinned, ...rest];
  }, [hub.data?.rows, pinnedList, visitTimes]);
}

export const HOME_SEARCH_SHORTCUT_KEYS = SHORTCUT_KEYS;
export const HOME_SEARCH_BAR_SCALE = FIELD_SCALE.bar;

export interface UseHomeSearchControllerOptions {
  readonly id: string;
  readonly active: boolean;
  readonly expanded: boolean;
  readonly open: boolean;
  readonly query: string;
  readonly setQuery: (query: string) => void;
  readonly setOpen: (open: boolean) => void;
  readonly onFinish: () => void;
  readonly onDismissOutside: () => void;
  readonly onDismissEscapeEmpty: () => void;
  readonly syncAskParam?: boolean;
  readonly inputRef: React.RefObject<HTMLInputElement | null>;
  readonly containerRef: React.RefObject<HTMLElement | null>;
  readonly triggerRef: React.RefObject<HTMLElement | null>;
  readonly panelRef: React.RefObject<HTMLDivElement | null>;
}

/**
 * Shared unscoped search engine for both Home's search (`HomeSearchField`) and the inline top-bar search on leaf
 * pages (`TopBarInlineSearch`): same recent searches, agent suggestions, views, typed results, fleet footer, listbox
 * keyboard navigation, and dismiss handling, with zero current-agent scope pill.
 */
export function useHomeSearchController({
  id,
  active,
  expanded,
  open,
  query,
  setQuery,
  setOpen,
  onFinish,
  onDismissOutside,
  onDismissEscapeEmpty,
  syncAskParam = false,
  inputRef,
  containerRef,
  triggerRef,
  panelRef,
}: UseHomeSearchControllerOptions) {
  const navigate = useAppNavigate();
  const [params, setParams] = useSearchParams();
  const askFiltered = syncAskParam && params.has(ACC_ASK_PARAM);
  const { go } = useAskGo();
  const ctx = useAskContext(null);
  const views = useViews();
  const homeViews = useMemo(
    () => views.filter((v) => v.category === 'custom' || v.id === 'fleet'),
    [views],
  );
  const viewById = useMemo(() => new Map(homeViews.map((v) => [v.id, v])), [homeViews]);
  const pinnedList = useViewPinList('home');
  const pinnedSet = useMemo(() => new Set(pinnedList), [pinnedList]);
  const orderedAgents = useOrderedAgents();
  const agentByLowerName = useMemo(() => {
    const map = new Map<string, AgentGroup>();
    for (const group of orderedAgents) {
      const key = group.agent.trim().toLowerCase();
      if (key && !map.has(key)) map.set(key, group);
    }
    return map;
  }, [orderedAgents]);
  const history = useAskSearchHistory();
  const [listEl, setListEl] = useState<HTMLElement | null>(null);
  const pickedRef = useRef(false);
  // True while the last highlight move came from a key (not the pointer): that row scrolls into view.
  const revealRef = useRef(false);

  // Clearing the field clears the fleet search it shows when synced with Home's `?ask=` filter (UI 6).
  const clearQuery = useCallback(() => {
    setQuery('');
    if (askFiltered) {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.delete(ACC_ASK_PARAM);
          return next;
        },
        { replace: true },
      );
    }
  }, [askFiltered, setParams, setQuery]);

  const layerRef = useLayer({
    active: expanded,
    trigger: triggerRef,
    modal: false,
    closeOnOutsidePress: true,
    closeOnFocusOut: true,
    closeOnEscape: true,
    contains: (target) => Boolean(containerRef.current?.contains(target) || panelRef.current?.contains(target)),
    onDismiss: (reason) => {
      if (reason === 'escape-key') {
        if (query) clearQuery();
        else onDismissEscapeEmpty();
        return;
      }
      if (!pickedRef.current) {
        const trimmedQuery = query.trim();
        const isAskMirror = askFiltered && trimmedQuery === askTextOf(params.get(ACC_ASK_PARAM));
        if (
          trimmedQuery.length >= TYPED_SEARCH_MIN &&
          !isAskMirror &&
          (orderedAgents.length === 0 || matchesAnyAgent(orderedAgents, trimmedQuery))
        ) {
          rememberTypedSearch(trimmedQuery);
        }
      }
      onDismissOutside();
    },
  });

  const typed = active ? query.trim() : '';
  const trimmed = typed.toLowerCase();

  const groups = useMemo<readonly SearchGroup[]>(() => {
    if (!active) return [];
    if (!trimmed) {
      const recents: SearchOptionItem[] = [];
      const seenRecentKeys = new Set<string>();
      const recentAgentKeys = new Set<string>();
      const recentViewIds = new Set<string>();
      for (const recent of history) {
        if (recents.length >= RECENT_SEARCH_CAP) break;
        if (recent.typedQuery) {
          const typedText = recent.typedQuery.trim();
          const key = typedText.toLowerCase();
          if (!key || seenRecentKeys.has(key)) continue;
          if (orderedAgents.length > 0 && !matchesAnyAgent(orderedAgents, typedText)) continue;
          seenRecentKeys.add(key);
          // A recent typed search that matches an agent name (any case) also suppresses that agent under Suggestions.
          recentAgentKeys.add(key);
          recents.push({
            id: `recent:${recent.path}`,
            kind: 'recent',
            title: typedText,
            icon: 'history',
            recent,
          });
          continue;
        }
        if (isViewPlace(recent)) {
          const rawViewId = (recent.route === ROUTES.DEV_TOOLS_ADK_FLEET ? 'fleet' : recent.query?.view)?.trim();
          const viewId = rawViewId === 'manager' ? 'fleet' : rawViewId === 'builder' ? 'agents' : rawViewId;
          if (!viewId) continue;
          const view = viewById.get(viewId);
          if (!view) continue;
          const recentViewKey = `view:${view.id.toLowerCase()}`;
          if (seenRecentKeys.has(recentViewKey)) continue;
          seenRecentKeys.add(recentViewKey);
          recentViewIds.add(view.id);
          recents.push({
            id: `recent:view:${view.id}`,
            kind: 'recent',
            title: view.name,
            icon: 'history',
            fact: LABEL_VIEW,
            recent,
          });
          continue;
        }
        if (!isAgentOverviewPlace(recent) || !recent.agent) continue;
        const agentKey = recent.agent.trim().toLowerCase();
        if (!agentKey || seenRecentKeys.has(agentKey)) continue;
        const group = agentByLowerName.get(agentKey);
        if (orderedAgents.length > 0 && !group) continue;
        seenRecentKeys.add(agentKey);
        recentAgentKeys.add(agentKey);
        const canonicalName = group?.agent ?? recent.agent;
        recents.push({
          id: `recent:agent:${canonicalName}`,
          kind: 'recent',
          title: group?.displayName ?? canonicalName,
          icon: 'history',
          fact: group ? statusLabelOf(group.status) : undefined,
          recent,
        });
      }
      // Deduplicate Suggestions within themselves and against every agent already listed under Recent searches.
      const seenSuggestedKeys = new Set<string>();
      const suggestedAgents: SearchOptionItem[] = [];
      for (const group of orderedAgents) {
        const agentKey = group.agent.trim().toLowerCase();
        if (!agentKey || recentAgentKeys.has(agentKey) || seenSuggestedKeys.has(agentKey)) continue;
        seenSuggestedKeys.add(agentKey);
        suggestedAgents.push(agentItemOf(group, pinnedSet.has(group.agent)));
        if (suggestedAgents.length >= SUGGESTED_AGENT_CAP) break;
      }
      const suggestedViews: SearchOptionItem[] = [];
      for (const view of homeViews) {
        if (recentViewIds.has(view.id)) continue;
        suggestedViews.push({
          id: `view:${view.id}`,
          kind: 'view',
          title: view.name,
          icon: resolveViewIcon(view.icon),
          fact: LABEL_VIEW,
          view,
        });
        if (suggestedViews.length >= SUGGESTED_VIEW_CAP) break;
      }
      return [
        { key: 'recent', label: ACC_HOME_SEARCH_GROUP_RECENT_SEARCHES, items: recents },
        { key: 'suggested', label: ACC_HOME_SEARCH_GROUP_SUGGESTIONS, items: suggestedAgents },
        { key: 'views', label: ACC_ASK_GROUP_VIEWS, items: suggestedViews },
      ].filter((g) => g.items.length > 0);
    }

    // Agents the fleet search finds by their description too (the footer's count), after the name and fact matches.
    const fleetHits = new Set(ctx.fleet.agents.filter(askAgentPredicate([{ kind: 'text', value: trimmed }])).map((a) => a.name));
    const scored: { rank: number; group: AgentGroup }[] = [];
    for (const group of orderedAgents) {
      const rank = matchRankOf(group, trimmed) ?? (fleetHits.has(group.agent) ? 4 : null);
      if (rank !== null) scored.push({ rank, group });
    }
    scored.sort((a, b) => a.rank - b.rank);
    const seenMatchedKeys = new Set<string>();
    const agents: SearchOptionItem[] = [];
    for (const { group } of scored) {
      const agentKey = group.agent.trim().toLowerCase();
      if (!agentKey || seenMatchedKeys.has(agentKey)) continue;
      seenMatchedKeys.add(agentKey);
      agents.push(agentItemOf(group, pinnedSet.has(group.agent)));
      if (agents.length >= MATCH_AGENT_CAP) break;
    }
    // The fleet search is the footer's action, never a row among the pages.
    const pages: SearchOptionItem[] = resolveAsk(trimmed, ctx)
      .results.filter((r) => r.kind !== 'agent' && !r.id.startsWith('search:'))
      .slice(0, MATCH_VIEW_CAP)
      .map((result) => ({
        id: `ask:${result.id}`,
        kind: 'ask',
        title: result.title,
        fact: result.detail,
        icon: result.icon,
        result,
      }));
    return [
      { key: 'agents', label: ACC_HOME_SEARCH_GROUP_AGENTS, items: agents },
      { key: 'pages', label: ACC_HOME_SEARCH_GROUP_DESTINATIONS, items: pages },
    ].filter((g) => g.items.length > 0);
  }, [active, trimmed, history, orderedAgents, agentByLowerName, homeViews, viewById, pinnedSet, ctx]);

  // The footer: on a typed query, the fleet search for it with the count it leaves; none on an empty query.
  const fleetSearch = useMemo(() => (typed ? askFleetSearch(typed, ctx) : null), [typed, ctx]);

  // The footer row: the rows' anatomy and type (Body S, 36px, glyph, words, one muted fact), under one hairline. It is
  // the last option of the listbox (verify N1): ArrowDown past the last row and ArrowUp from the first reach it, and
  // Enter runs it, so the fleet search is on the keyboard path as on the pointer one.
  const footer = useMemo<FooterRow | null>(() => {
    if (!fleetSearch) return null;
    return {
      key: FOOTER_FLEET_SEARCH,
      kind: 'fleet-search',
      icon: fleetSearch.icon,
      title: fleetSearch.title,
      // No count when it finds none: the no-match line above already says so.
      fact: fleetSearch.detail === accAskCountAgents(0) ? undefined : fleetSearch.detail,
    };
  }, [fleetSearch]);

  const flatItems = useMemo(() => groups.flatMap((g) => g.items), [groups]);
  const listboxItems = useMemo(
    () => [
      ...flatItems.map((item) => ({ value: item.id, label: item.title })),
      ...(footer ? [{ value: footer.key, label: footer.title }] : []),
    ],
    [flatItems, footer],
  );
  const itemById = useMemo(() => new Map(flatItems.map((item) => [item.id, item])), [flatItems]);
  // The count read out names the rows only: the footer is an action, not a result, so no match still says "No results".
  const messages = useMemo(
    () =>
      footer
        ? {
            results: ({ count }: { count: number }) =>
              count > 1 ? SDK_LISTBOX_MESSAGES.results({ count: count - 1 }) : SDK_LISTBOX_MESSAGES.noResults(),
          }
        : undefined,
    [footer],
  );

  const finish = useCallback(() => {
    pickedRef.current = true;
    onFinish();
    queueMicrotask(() => {
      pickedRef.current = false;
    });
  }, [onFinish]);

  const openAgentGroup = useCallback(
    (group: AgentGroup) => {
      finish();
      recordAccVisit(group.agent);
      // Preserve the active agent subpage (Playground, Evaluations, Datasets, Traces, etc.) when switching agents.
      const currentPath = ctx.currentAgentPath;
      const targetRoute =
        currentPath &&
        currentPath !== ROUTES.DEV_TOOLS_ADK_HOME &&
        currentPath !== ROUTES.DEV_TOOLS_ADK_AGENT_OVERVIEW
          ? currentPath
          : ROUTES.DEV_TOOLS_ADK_HOME;
      const routeQuery = { app: group.agent, repo: group.repo ?? '' };
      rememberAskPlace({
        title: group.displayName ?? group.agent,
        path: `/agents/${encodeURIComponent(group.agent)}`,
        route: ROUTES.DEV_TOOLS_ADK_HOME,
        query: routeQuery,
        icon: 'robot_2',
        agent: group.agent,
      });
      navigate(targetRoute, routeQuery);
    },
    [ctx.currentAgentPath, finish, navigate],
  );

  const selectItem = useCallback(
    (item: SearchOptionItem) => {
      switch (item.kind) {
        case 'agent':
          openAgentGroup(item.group);
          return;
        case 'view': {
          const { view } = item;
          const icon = resolveViewIcon(view.icon);
          const route = ROUTES.DEV_TOOLS_ADK_HOME;
          const routeQuery = { app: '', scope: '', view: view.id };
          finish();
          recordAccVisit(viewVisitKey(view.id));
          rememberAskPlace({
            title: view.name,
            path: `/?view=${encodeURIComponent(view.id)}`,
            route,
            query: routeQuery,
            icon,
          });
          navigate(route, routeQuery);
          return;
        }
        case 'recent': {
          const { recent } = item;
          if (recent.typedQuery) {
            // A typed search replays its text in the field; the dropdown stays open on its results.
            setQuery(recent.typedQuery);
            setOpen(true);
            inputRef.current?.focus({ preventScroll: true });
            return;
          }
          const group = recent.agent ? agentByLowerName.get(recent.agent.trim().toLowerCase()) : undefined;
          if (group) {
            openAgentGroup(group);
            return;
          }
          finish();
          if (isViewPlace(recent)) {
            const rawViewId = recent.route === ROUTES.DEV_TOOLS_ADK_FLEET ? 'fleet' : recent.query?.view;
            const viewId = rawViewId === 'manager' ? 'fleet' : rawViewId === 'builder' ? 'agents' : rawViewId;
            if (viewId) recordAccVisit(viewVisitKey(viewId));
          }
          rememberAskPlace(recent);
          if (recent.agent) recordAccVisit(recent.agent);
          const preservedPath =
            isAgentOverviewPlace(recent) &&
            recent.agent &&
            ctx.currentAgentPath &&
            ctx.currentAgentPath !== ROUTES.DEV_TOOLS_ADK_HOME &&
            ctx.currentAgentPath !== ROUTES.DEV_TOOLS_ADK_AGENT_OVERVIEW
              ? ctx.currentAgentPath
              : null;
          navigate(preservedPath ?? recent.route, recent.query);
          return;
        }
        case 'ask':
          finish();
          go(item.result);
      }
    },
    [agentByLowerName, ctx.currentAgentPath, openAgentGroup, finish, navigate, go, setQuery, setOpen, inputRef],
  );

  const runFleetSearch = useCallback(() => {
    if (!fleetSearch) return;
    finish();
    go(fleetSearch);
  }, [fleetSearch, finish, go]);

  const lb = useListbox<string>({
    id: `${id}-list`,
    focus: 'activedescendant',
    owner: 'input',
    items: listboxItems,
    query: trimmed,
    filter: false,
    autoHighlight: true,
    chooseFirstMatch: true,
    // The active field alone reads the count out, politely, as the person types (C1).
    announce: active,
    messages,
    onHighlight: (key, details) => {
      // An arrow key on a closed field opens it (R6.1b).
      if (details.reason === 'list-navigation' && !open) setOpen(true);
      revealRef.current = key !== null && details.reason !== 'pointer';
    },
    onChoose: (key) => {
      if (key === FOOTER_FLEET_SEARCH) runFleetSearch();
      else {
        const picked = itemById.get(key);
        if (picked) selectItem(picked);
      }
    },
  });

  // On a query, a new set of rows starts on its first row, never on the footer: the footer is the only option while the
  // rows load or nothing matches, and the listbox keeps a highlight that is still an option. A footer the person reached
  // with the keys keeps it until the rows change.
  const rowsSeenRef = useRef(flatItems);
  useLayoutEffect(() => {
    // Acts only when the rows changed, after the listbox's own update of the same commit.
    if (rowsSeenRef.current === flatItems) return;
    rowsSeenRef.current = flatItems;
    const current = lb.highlighted;
    if (!typed || current !== FOOTER_FLEET_SEARCH) return;
    const first = flatItems[0];
    if (first) lb.listbox.highlight(first.id, { reason: 'filter', scroll: false });
  });

  // A row the keys reach scrolls into the rows' own scroller (the listbox holds the footer too and does not scroll).
  useLayoutEffect(() => {
    if (!revealRef.current || !listEl) return;
    const option = listEl.querySelector<HTMLElement>('[role="option"][data-highlighted]');
    if (!option) return;
    // The first row of a group brings the group's label with it, so the label never hides above the lit row.
    const group = option.closest<HTMLElement>('[role="group"]');
    const label = group?.querySelector('[role="option"]') === option ? document.getElementById(group.getAttribute('aria-labelledby') ?? '') : null;
    if (label) scrollIntoList(listEl, label);
    scrollIntoList(listEl, option);
  }, [lb.highlighted, listEl]);

  // The list ends on a row boundary at rest; measured again whenever its rows or the dropdown's room change.
  useLayoutEffect(() => {
    const list = listEl;
    if (!expanded || !list) return undefined;
    fitListToRows(list);
    // The dropdown's room changes with the window and with the float's fit; the rows are measured again then.
    if (typeof ResizeObserver === 'undefined') return undefined;
    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => fitListToRows(list));
    });
    observer.observe(list.closest<HTMLElement>('[data-home-search-panel]') ?? list);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [expanded, groups, listEl]);

  return {
    lb,
    layerRef,
    groups,
    flatItems,
    footer,
    typed,
    listEl,
    setListEl,
    clearQuery,
  };
}

export type HomeSearchController = ReturnType<typeof useHomeSearchController>;

interface HomeSearchDropdownPanelProps {
  readonly id: string;
  readonly placement: HomeSearchAnchor;
  readonly controller: HomeSearchController;
  readonly panelRef: React.RefObject<HTMLDivElement | null>;
  readonly skipOpenMotion?: boolean;
  readonly enterDelay?: number;
}

/** Shared connected dropdown panel used by both Home's header search and the leaf top-bar inline search. */
export const HomeSearchDropdownPanel: React.FC<HomeSearchDropdownPanelProps> = ({
  id,
  placement,
  controller,
  panelRef,
  skipOpenMotion = false,
  enterDelay = 0,
}) => {
  const scale = FIELD_SCALE[placement];
  const reduceMotion = !!useReducedMotion();
  const { lb, layerRef, groups, flatItems, footer, typed, listEl, setListEl } = controller;

  const renderOptionRow = (key: string, kind: string, row: Omit<RowParts, 'id'>) => {
    const lit = lb.highlighted === key;
    const optionProps = lb.optionProps(
      key,
      { label: row.title },
      {
        tabIndex: -1,
        onMouseDown: (event: React.MouseEvent) => event.preventDefault(),
        className: cn(lit && '!bg-ui-state-hover'),
      },
    );
    return (
      <MenuItem
        key={key}
        {...(optionProps as Record<string, never>)}
        data-home-search-kind={kind}
        headline={row.title}
        leadingSymbol={row.icon}
        trailingText={row.fact || undefined}
      />
    );
  };

  return (
    <motion.div
      initial={skipOpenMotion || reduceMotion ? false : { height: 0, opacity: 0 }}
      animate={{ height: 'auto', opacity: 1 }}
      transition={reduceMotion ? { duration: 0 } : enterDelay ? { ...EXPAND_TRANSITION, delay: enterDelay } : EXPAND_TRANSITION}
      className="overflow-hidden"
      onAnimationComplete={() => {
        if (listEl) fitListToRows(listEl);
      }}
    >
      <div
        id={`${id}-panel`}
        ref={composeRefs(layerRef, panelRef)}
        data-home-search-panel={placement}
        className={cn('flex w-full flex-col overflow-hidden', scale.panelMaxHeight, !footer && scale.panelFootPad)}
      >
        {/* The listbox holds the scrolling rows and the footer row, so the footer is its last option (N1). It does
            not scroll itself: the rows scroll in their own area and the footer stays in view under them. */}
        <div
          {...lb.listProps({
            'aria-label': ACC_HOME_SEARCH_LABEL,
            className: 'flex min-h-0 flex-1 flex-col',
            onPointerLeave: (event: React.PointerEvent<HTMLDivElement>) =>
              lb.listbox.highlight(null, { reason: 'pointer', event: event.nativeEvent }),
            onMouseLeave: (event: React.MouseEvent<HTMLDivElement>) =>
              lb.listbox.highlight(null, { reason: 'pointer', event: event.nativeEvent }),
          })}
        >
          <div
            ref={setListEl}
            data-home-search-rows=""
            className="relative flex min-h-0 flex-1 flex-col overflow-y-auto scroll-thin px-2 pb-2 pt-0"
          >
            {flatItems.length === 0 ? (
              // No match: one muted line that names the query, outside any group (the live region says "No results").
              <p id={`${id}-empty`} className="px-2 py-2 body-small text-ui-on-surface-variant">
                {typed ? accHomeSearchNoMatch(typed) : ACC_HOME_SEARCH_EMPTY}
              </p>
            ) : (
              groups.map((group, index) => (
                <div key={group.key} role="group" aria-labelledby={`${id}-group-${group.key}`} className="flex flex-col">
                  {index > 0 && <MenuDivider role="none" aria-hidden />}
                  <div
                    id={`${id}-group-${group.key}`}
                    className={cn('px-2 pb-1 body-small text-ui-on-surface-variant', index === 0 ? 'pt-1' : 'pt-2')}
                  >
                    {group.label}
                  </div>
                  {group.items.map((item) => renderOptionRow(item.id, item.kind, item))}
                </div>
              ))
            )}
          </div>
          {footer && (
            <div data-home-search-footer="" className="shrink-0">
              <div aria-hidden className={cn('border-t border-ui-on-surface-low', scale.dividerInset)} />
              <div className={scale.footerPad}>{renderOptionRow(footer.key, footer.kind, footer)}</div>
            </div>
          )}
        </div>
      </div>
    </motion.div>
  );
};

interface HomeSearchFieldProps {
  readonly id: string;
  readonly placement: HomeSearchAnchor;
  readonly className?: string;
  /** False while the field is hidden (the bar field before the hero scrolls away): it takes no focus or input. */
  readonly shown?: boolean;
}

/** One place of the Home search: the trigger, and the dropdown while this place is the visible one. */
export const HomeSearchField: React.FC<HomeSearchFieldProps> = ({ id, placement, className, shown = true }) => {
  const { query, open } = useHomeSearch();
  const anchor = useHomeSearchAnchor();
  const active = anchor === placement && shown;
  const expanded = open && active;
  const scale = FIELD_SCALE[placement];

  // When `open` is already true and this placement just took over (scrolling across the fold), mount settled at rest.
  const [motionState, setMotionState] = useState({ wasOpen: open, wasExpanded: expanded, skipOpen: false });
  if (motionState.wasOpen !== open || motionState.wasExpanded !== expanded) {
    const justExpanded = !motionState.wasExpanded && expanded;
    setMotionState({ wasOpen: open, wasExpanded: expanded, skipOpen: justExpanded ? motionState.wasOpen : false });
  }
  const skipOpenMotion = motionState.skipOpen;

  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // A hidden field (the bar's, before the hero scrolls away) takes no focus, so ⌘K never lands on it.
  useEffect(
    () => (shown ? registerHomeSearchField(placement, () => inputRef.current?.focus({ preventScroll: true })) : undefined),
    [placement, shown],
  );

  // The visible field takes focus over from the field that scrolled away, so typing and the expanded box follow the person.
  useEffect(() => {
    if (!expanded) return;
    const focused = document.activeElement;
    if (focused !== inputRef.current && focused instanceof HTMLElement && focused.hasAttribute(INPUT_ATTR)) {
      inputRef.current?.focus({ preventScroll: true });
    }
  }, [expanded]);

  const closeOnly = useCallback(() => setHomeSearchOpen(false), []);
  const controller = useHomeSearchController({
    id,
    active,
    expanded,
    open,
    query,
    setQuery: setHomeSearchQuery,
    setOpen: setHomeSearchOpen,
    onFinish: closeHomeSearch,
    onDismissOutside: closeOnly,
    onDismissEscapeEmpty: closeOnly,
    syncAskParam: true,
    inputRef,
    containerRef,
    triggerRef,
    panelRef,
  });
  const { lb, clearQuery } = controller;

  const onTriggerMouseDown = (event: React.MouseEvent<HTMLDivElement>) => {
    const target = event.target as Node;
    // The glyph and the padding focus the input; a press on the input or the Clear button keeps its own behavior.
    if (target !== inputRef.current && !(target instanceof Element && target.closest('button'))) {
      event.preventDefault();
      inputRef.current?.focus({ preventScroll: true });
    }
    setHomeSearchOpen(true);
  };

  return (
    <div
      id={id}
      ref={containerRef}
      role={placement === 'hero' ? 'search' : undefined}
      aria-label={placement === 'hero' ? ACC_HOME_SEARCH_LABEL : undefined}
      data-home-search-placement={placement}
      className={cn('relative', scale.slot, className)}
    >
      {/* Absolute overlay wrapper preserves the field's collapsed height in flow so expanding pushes nothing down. */}
      <div className={cn('absolute inset-x-0 top-0', expanded && 'z-[1000]')}>
        <div
          data-home-search-shell={placement}
          data-home-search-expanded={expanded ? 'true' : 'false'}
          style={scale.corners}
          className={cn(
            // One connected box: docked pill at rest (focus winning over hover on the edge); when open, the same box
            // lifts to float elevation and grows taller downward to house the suggestions inside one continuous edge.
            'flex w-full flex-col overflow-hidden transition-shadow duration-short3 ease-standard after:transition-colors after:duration-short3 after:ease-standard motion-reduce:transition-none motion-reduce:after:transition-none',
            expanded
              ? ACC_FLOAT_SURFACE
              : cn(
                  ACC_LEVEL.docked,
                  '[&:hover:not(:focus-within)]:after:border-ui-on-surface-variant focus-within:after:border-ui-on-surface',
                ),
          )}
        >
          <div
            ref={triggerRef}
            {...{ [ACC_HOME_SEARCH_ATTR]: placement }}
            onMouseDown={onTriggerMouseDown}
            className={cn('relative flex w-full shrink-0 cursor-text items-center', scale.trigger)}
          >
            <Icon size={scale.glyph} className="shrink-0 text-ui-on-surface-variant" aria-hidden>
              search
            </Icon>
            <input
              ref={inputRef}
              {...lb.inputProps(
                { expanded },
                {
                  id: `${id}-input`,
                  type: 'search',
                  value: query,
                  placeholder: ACC_HOME_SEARCH_PLACEHOLDER_BUILDER,
                  'aria-label': ACC_HOME_SEARCH_LABEL,
                  'aria-keyshortcuts': SHORTCUT_KEYS,
                  [INPUT_ATTR]: placement,
                  autoComplete: 'off',
                  spellCheck: false,
                  enterKeyHint: 'go',
                  onFocus: () => setHomeSearchOpen(true),
                  onClick: () => setHomeSearchOpen(true),
                  onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
                    setHomeSearchQuery(event.target.value);
                    if (!open) setHomeSearchOpen(true);
                  },
                },
              )}
              className={cn(
                'peer h-full min-w-0 flex-1 bg-transparent text-ui-on-surface outline-none placeholder:text-ui-on-surface-variant [&::-webkit-search-cancel-button]:appearance-none',
                scale.input,
                scale.hint && INPUT_ROOM_FOR_HINT,
              )}
            />
            {scale.hint && (
              <span aria-hidden data-home-search-ghost="" className={cn(SHORTCUT_HINT, scale.hint)}>
                {accHomeSearchShortcutHint(isApplePlatform())}
              </span>
            )}
            {query &&
              (placement === 'hero' ? (
                <HeaderIconButton
                  id={`${id}-clear`}
                  icon="close"
                  label={ACC_HOME_SEARCH_CLEAR}
                  tooltipPlacement="top"
                  onClick={() => {
                    clearQuery();
                    setHomeSearchOpen(true);
                    inputRef.current?.focus({ preventScroll: true });
                  }}
                />
              ) : (
                <Tooltip content={ACC_HOME_SEARCH_CLEAR} placement="bottom">
                  <button
                    id={`${id}-clear`}
                    type="button"
                    aria-label={ACC_HOME_SEARCH_CLEAR}
                    onClick={() => {
                      clearQuery();
                      setHomeSearchOpen(true);
                      inputRef.current?.focus({ preventScroll: true });
                    }}
                    className="ui-state-layer acc-touch-coarse relative flex size-6 shrink-0 items-center justify-center rounded-full text-ui-on-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface"
                  >
                    <Icon size={16} aria-hidden>
                      close
                    </Icon>
                  </button>
                </Tooltip>
              ))}
          </div>

          {expanded && (
            <HomeSearchDropdownPanel
              id={id}
              placement={placement}
              controller={controller}
              panelRef={panelRef}
              skipOpenMotion={skipOpenMotion}
            />
          )}
        </div>
      </div>
    </div>
  );
};

/**
 * The hero field under the Home title (R6.1a). Leaving Home or returning to Home resets the field to empty; while a
 * free-text fleet search (`?ask="…"`) filters Home's agents, the field shows that text and clears when the filter goes
 * (UI 6), while structured filter chips (`?ask=env:prod`) never populate the search input.
 */
export const HomeAgentSearch: React.FC<HomeAgentSearchProps> = ({ id, className }) => {
  const [params] = useSearchParams();
  const askText = askTextOf(params.get(ACC_ASK_PARAM));
  const mountedRef = useRef(false);
  const shownAsk = useRef('');
  useEffect(() => {
    const before = shownAsk.current;
    const first = !mountedRef.current;
    mountedRef.current = true;
    shownAsk.current = askText;
    if (askText) setHomeSearchQuery(askText);
    else if (first) closeHomeSearch();
    else if (before && getHomeSearch().query.trim() === before) setHomeSearchQuery('');
  }, [askText]);
  useEffect(() => () => closeHomeSearch(), []);
  return (
    <div className={cn('mx-auto w-full max-w-[680px]', className)}>
      <HomeSearchField id={id} placement="hero" />
    </div>
  );
};

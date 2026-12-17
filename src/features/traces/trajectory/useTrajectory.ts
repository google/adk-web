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
 * The trajectory view's state: the tree (selection, expansion, focus), the detail tab, the search, the layout bucket and
 * where focus goes after a change. The rules live in `selection.ts` and `tabs.ts`; this wires them to React.
 */
import { useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore } from 'react';
import { withFocusRestore } from '../../../sdk/core/kernel/inputSource.ts';
import { isLeafKind } from './model.ts';
import type { Row, Trajectory } from './model.ts';
import {
  ALL_KINDS,
  OVERVIEW,
  collapseRow,
  hiddenByKind,
  type KindFilters,
  detailSelection,
  expandRow,
  initialTree,
  nextError,
  stepProblem,
  selectLeaf,
  selectRow,
  toggleRow,
  visibleRows,
  type TreeState,
} from './selection.ts';
import type { DetailTab } from './tabs.ts';
import type { ViewMode } from '../../../platform/traces/modes.ts';

/** Steps per second at 1x (Substrate's trajectory viewer), and the speeds Play cycles through. */
const PLAYBACK_RATE = 2;
export const PLAYBACK_SPEEDS = [1, 4, 16, 64] as const;
type PlaybackSpeed = (typeof PLAYBACK_SPEEDS)[number];

/**
 * Container width (px) at which the steps tree and detail card fit side by side: at the 1.35:1 default split
 * (`SPLIT_DEFAULT`) with a 4 px seam, 960 px gives the detail card 407 px (UI kit side panel: 400 px) and the
 * waterfall 549 px (290 px Name + 64 px Time + ~147 px timeline ticks + 48 px padding/gaps). Below this width the
 * view uses drill-in so the detail never covers the waterfall or Context tab (UI kit desktop layout).
 */
export const SPLIT_MIN_WIDTH = 960;

export type Layout = 'split' | 'drill';
export type { ViewMode } from '../../../platform/traces/modes.ts';

/** Split view when the container fits both panes side by side, else drill-in (and always drill-in in the Playground). */
const layoutFor = (width: number, forceDrill = false): Layout => (forceDrill || width < SPLIT_MIN_WIDTH ? 'drill' : 'split');

const subscribe = (cb: () => void) => {
  window.addEventListener('resize', cb);
  return () => window.removeEventListener('resize', cb);
};
/**
 * The layout bucket from the container's own width (`ResizeObserver`), never `window.innerWidth` once measured, so
 * collapsing the left nav unlocks split view immediately. Falls back to `window.innerWidth` until a positive box width
 * is measured (jsdom / SSR). Re-renders only when crossing `SPLIT_MIN_WIDTH`.
 */
export function useLayout(root?: React.RefObject<HTMLElement | null>, forceDrill = false, observeKey?: unknown): Layout {
  const windowLayout = useSyncExternalStore(
    subscribe,
    () => layoutFor(window.innerWidth, forceDrill),
    () => (forceDrill ? 'drill' : 'split'),
  );
  const [containerLayout, setContainerLayout] = useState<Layout | null>(null);
  useLayoutEffect(() => {
    if (forceDrill) return;
    const el = root?.current;
    if (!el) return;
    const read = (w?: number) => {
      const next = typeof w === 'number' && w > 0 ? w : el.getBoundingClientRect().width;
      if (typeof next === 'number' && next > 0) {
        const bucket = layoutFor(next, false);
        setContainerLayout((prev) => (prev === bucket ? prev : bucket));
      }
    };
    read();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([entry]) => read(entry?.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, [root, forceDrill, observeKey]);
  return forceDrill ? 'drill' : (containerLayout ?? windowLayout);
}
/** Phone width (under 640 px), as a boolean snapshot for the same reason. */
export const usePhone = (): boolean => useSyncExternalStore(subscribe, () => window.innerWidth < 640, () => false);

/** What to focus after the next render: a `data-fk` key inside the view. */
export interface FocusRequest {
  key: string;
  seq: number;
}

interface State {
  tree: TreeState;
  tab: DetailTab | null;
  q: string;
  mode: ViewMode;
  /** The turns the Name header's Turn filter keeps; empty keeps every turn. */
  turns: ReadonlySet<string>;
  band: boolean;
  md: 'preview' | 'source';
  /** Which step kinds the band's filters show. */
  kinds: KindFilters;
  playing: boolean;
  speed: PlaybackSpeed;
  /** The band's cumulative line: tokens or cost, or off. */
  cum: 'tokens' | 'cost' | null;
  /** The run overview's own tab. */
  ovTab: 'overview' | 'transcript' | 'state' | 'raw';
  open: Record<string, boolean>;
  /** How the detail was opened, so Esc returns focus to the control that opened it. */
  openedBy: 'row' | 'button';
  focus: FocusRequest | null;
}

type Action =
  | { type: 'tree'; tree: TreeState; focus?: string; openedBy?: 'row' | 'button' }
  | { type: 'patch'; patch: Partial<State>; focus?: string };

function reduce(s: State, a: Action): State {
  const seq = (s.focus?.seq ?? 0) + 1;
  if (a.type === 'tree') return { ...s, tree: a.tree, openedBy: a.openedBy ?? s.openedBy, focus: a.focus ? { key: a.focus, seq } : s.focus };
  return { ...s, ...a.patch, focus: a.focus ? { key: a.focus, seq } : s.focus };
}

export interface UseTrajectory {
  state: State;
  layout: Layout;
  /** What the detail card shows: a row id, `OVERVIEW`, or null (closed). */
  sel: string | null;
  rows: ReturnType<typeof visibleRows>;
  /** The run's top-level turns, in order: the Turn filter's options. */
  turnRoots: readonly Row[];
  select: (id: string, focus?: string) => void;
  selectN: (n: number, focus?: string) => void;
  /** The leaf before or after the selected one (the first or last when none is selected). */
  stepBy: (delta: number, focus?: string) => void;
  jumpToError: () => void;
  /** The next (1) or previous (-1) search match. */
  goToMatch: (dir: 1 | -1) => void;
  toggleKind: (kind: keyof KindFilters) => void;
  togglePlay: () => void;
  setSpeed: (speed: PlaybackSpeed) => void;
  /** Whether a step in that direction is left (the filters skip hidden kinds). */
  canStep: (delta: 1 | -1) => boolean;
  /** The next (1) or previous (-1) problem: an error or a warning. */
  stepProblem: (dir: 1 | -1) => void;
  toggle: (id: string) => void;
  expand: (id: string) => void;
  collapse: (id: string) => void;
  setFocusRow: (id: string) => void;
  openOverview: () => void;
  closeDetail: () => void;
  setTab: (tab: DetailTab, focus?: string) => void;
  setQuery: (q: string) => void;
  setMode: (mode: ViewMode, focus?: string) => void;
  setTurns: (turns: ReadonlySet<string>) => void;
  patch: (patch: Partial<State>) => void;
  requestFocus: (key: string) => void;
}

export function useTrajectoryState(
  t: Trajectory,
  opts: { initial?: string | null; /** The opening step is a default, not the person's pick: narrow layouts keep the list. */ soft?: boolean; collapsed?: Iterable<string>; layout: Layout; band?: boolean; /** The kind filters and cumulative line kept from last time. */ options?: { kinds: KindFilters; cum: 'tokens' | 'cost' | null }; /** The mode the page opens in (`?view=`). */ mode?: ViewMode; onSelect?: (id: string | null) => void },
): UseTrajectory {
  const { layout, onSelect } = opts;
  const [state, dispatch] = useReducer(reduce, undefined, (): State => {
    const initial = opts.initial && t.byId.has(opts.initial) ? opts.initial : OVERVIEW;
    const tree = initialTree(initial, opts.collapsed);
    // A deep link opens its row: the parents expand.
    const open = initial === OVERVIEW ? tree : selectRow(t, tree, initial);
    return { tree: opts.soft ? { ...open, touched: false } : open, tab: null, q: '', mode: opts.mode ?? 'waterfall', turns: new Set(), band: opts.band ?? true, md: 'preview', ovTab: 'overview', kinds: opts.options?.kinds ?? ALL_KINDS, playing: false, speed: 4, cum: opts.options?.cum ?? null, open: {}, openedBy: 'row', focus: null };
  });
  const sel = detailSelection(state.tree, layout);
  // The run's turns, in order: what the Turn filter offers.
  const turnRoots = useMemo(() => t.rows.filter((r) => r.parent === null && r.kind === 'turn'), [t]);
  // Not on the focus: moving the roving tab stop re-lists nothing.
  const { collapsed } = state.tree;
  // The selection only matters to a search (it keeps the selected row listed): without a query, picking a row re-lists nothing.
  const searching = state.q.trim() !== '';
  const keepSel = searching ? state.tree.sel : null;
  const rows = useMemo(() => visibleRows(t, collapsed, keepSel, state.q, state.turns, state.kinds), [t, collapsed, keepSel, state.q, state.turns, state.kinds]);

  const reported = useRef(sel);
  useEffect(() => {
    if (reported.current === sel) return;
    reported.current = sel;
    onSelect?.(sel && sel !== OVERVIEW ? sel : null);
  }, [sel, onSelect]);

  // The callbacks below keep one identity for the life of the run and read the latest state from a ref, so a memoized
  // row does not re-render when another row is picked.
  const live = useRef({ tree: state.tree, state, sel, layout });
  useLayoutEffect(() => {
    live.current = { tree: state.tree, state, sel, layout };
  });
  const api = useMemo(() => {
    const tree = (next: TreeState, focus?: string, openedBy?: 'row' | 'button') => dispatch({ type: 'tree', tree: next, focus, openedBy });
    const select = (id: string, focus?: string) => tree(selectRow(t, live.current.tree, id), focus, 'row');
    // The leaf number a step in `delta`'s direction lands on, skipping the kinds the filters hide; null at either end.
    const nextVisible = (delta: number): number | null => {
      const cur = live.current.tree.sel ? t.byId.get(live.current.tree.sel) : null;
      const at = cur && isLeafKind(cur.kind) ? cur.n : 0;
      let n = at ? at + delta : delta > 0 ? 1 : t.leaves.length;
      while (n >= 1 && n <= t.leaves.length && hiddenByKind(t.leaves[n - 1], live.current.state.kinds)) n += delta > 0 ? 1 : -1;
      return n >= 1 && n <= t.leaves.length && n !== at ? n : null;
    };
    const selectN = (n: number, focus?: string) => tree(selectLeaf(t, live.current.tree, n), focus, 'row');
    return {
      select,
      selectN,
      stepBy: (delta: number, focus?: string) => {
        const to = nextVisible(delta);
        if (to !== null) selectN(to, focus);
      },
      canStep: (delta: 1 | -1) => nextVisible(delta) !== null,
      goToMatch: (dir: 1 | -1) => {
        const ids = visibleRows(t, live.current.tree.collapsed, null, live.current.state.q, live.current.state.turns, live.current.state.kinds).ids;
        if (!ids.length) return;
        const cur = live.current.tree.sel ? t.byId.get(live.current.tree.sel) : null;
        const from = cur?.n ?? (dir > 0 ? 0 : Infinity);
        const hit = dir > 0 ? (ids.find((id) => (t.byId.get(id)?.n ?? 0) > from) ?? ids[0]) : ([...ids].reverse().find((id) => (t.byId.get(id)?.n ?? 0) < from) ?? ids[ids.length - 1]);
        select(hit, live.current.layout === 'split' ? `row:${hit}` : 'dclose');
      },
      toggleKind: (kind: keyof KindFilters) => dispatch({ type: 'patch', patch: { kinds: { ...live.current.state.kinds, [kind]: !live.current.state.kinds[kind] } } }),
      togglePlay: () => {
        const { state: st } = live.current;
        // Play from the start once the run has played to its end.
        const cur = live.current.tree.sel ? t.byId.get(live.current.tree.sel) : null;
        if (!st.playing && cur && isLeafKind(cur.kind) && nextVisible(1) === null) {
          const first = t.leaves.findIndex((l) => !hiddenByKind(l, st.kinds));
          if (first >= 0) selectN(first + 1);
        }
        dispatch({ type: 'patch', patch: { playing: !st.playing } });
      },
      setSpeed: (speed: PlaybackSpeed) => dispatch({ type: 'patch', patch: { speed } }),
      jumpToError: () => {
        const e = nextError(t, live.current.tree);
        // As a row click: in a narrow layout the step replaces the list and focus goes to its Back button.
        if (e) select(e.id, live.current.layout === 'split' ? `row:${e.id}` : 'dclose');
      },
      stepProblem: (dir: 1 | -1) => {
        const e = stepProblem(t, live.current.tree, dir);
        if (e) select(e.id, live.current.layout === 'split' ? `row:${e.id}` : 'dclose');
      },
      toggle: (id: string) => tree(toggleRow(t, live.current.tree, id)),
      expand: (id: string) => tree(expandRow(live.current.tree, id), `row:${id}`),
      collapse: (id: string) => tree(collapseRow(t, live.current.tree, id), `row:${id}`),
      setFocusRow: (id: string) => tree({ ...live.current.tree, focus: id }),
      openOverview: () => tree({ ...live.current.tree, sel: OVERVIEW, touched: true }, 'dclose', 'button'),
      closeDetail: () => {
        const { layout: lay, sel: cur, state: st } = live.current;
        if (lay === 'split' && (cur === null || cur === OVERVIEW)) return;
        const back = lay !== 'split' && st.openedBy === 'button' ? 'ovw' : st.tree.focus ? `row:${st.tree.focus}` : 'ovw';
        tree({ ...st.tree, sel: lay === 'split' ? OVERVIEW : null, touched: true }, back);
      },
      setTab: (tab: DetailTab, focus?: string) => dispatch({ type: 'patch', patch: { tab }, focus }),
      setQuery: (q: string) => dispatch({ type: 'patch', patch: { q } }),
      setMode: (mode: ViewMode, focus?: string) => dispatch({ type: 'patch', patch: { mode }, focus }),
      setTurns: (turns: ReadonlySet<string>) => dispatch({ type: 'patch', patch: { turns } }),
      patch: (patch: Partial<State>) => dispatch({ type: 'patch', patch }),
      requestFocus: (key: string) => dispatch({ type: 'patch', patch: {}, focus: key }),
    };
  }, [t]);
  // Playback: one step per tick through the one selection, so every mode and the detail follow it; it stops on the last step.
  const { playing, speed } = state;
  const at = state.tree.sel;
  useEffect(() => {
    if (!playing) return;
    const h = window.setTimeout(() => {
      if (api.canStep(1)) api.stepBy(1);
      else dispatch({ type: 'patch', patch: { playing: false } });
    }, 1000 / (PLAYBACK_RATE * speed));
    return () => window.clearTimeout(h);
  }, [playing, speed, at, api]);
  return { state, layout, sel, rows, turnRoots, ...api };
}

/** Moves focus to the element with the requested `data-fk` once it renders. */
export function useFocusRequest(root: React.RefObject<HTMLElement | null>, request: FocusRequest | null) {
  useLayoutEffect(() => {
    if (!request) return;
    const el = root.current?.querySelector<HTMLElement>(`[data-fk="${CSS.escape(request.key)}"]`);
    withFocusRestore(() => el?.focus({ preventScroll: true }));
    if (request.key.startsWith('row:')) el?.scrollIntoView?.({ block: 'nearest' });
  }, [request, root]);
}

/**
 * Scrolls the selected row into view inside its list (N4: every way of selecting does), never the page: the page's own
 * scroller would move too under `scrollIntoView`, and an Eval case opening on its failing step would load scrolled
 * past its title. A selection the list opens with puts the row at the top of the list, so a failing step is on screen at once.
 */
export function useScrollSelected(root: React.RefObject<HTMLElement | null>, sel: string | null, rowCount: number) {
  const last = useRef<string | null>(null);
  const mounted = useRef(false);
  useLayoutEffect(() => {
    void rowCount;
    const first = !mounted.current;
    mounted.current = true;
    if (!sel || sel === last.current) return;
    last.current = sel;
    const scroller = root.current;
    const row = scroller?.querySelector('[role="row"][aria-selected="true"]');
    if (!scroller || !row) return;
    const from = scroller.getBoundingClientRect();
    const at = row.getBoundingClientRect();
    if (first) scroller.scrollBy?.({ top: at.top - from.top - 8 });
    else if (at.top < from.top) scroller.scrollBy?.({ top: at.top - from.top });
    else if (at.bottom > from.bottom) scroller.scrollBy?.({ top: at.bottom - from.bottom });
  }, [root, sel, rowCount]);
}

/** Whether the element is at least `min` px wide (a ResizeObserver; false where there is none). */
export function useWide(root: React.RefObject<HTMLElement | null>, min: number): boolean {
  // Measured before paint (jsdom has no observer, so there it stays narrow).
  const [wide, setWide] = useState(false);
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([entry]) => setWide((entry.contentRect.width || el.getBoundingClientRect().width) >= min));
    ro.observe(el);
    return () => ro.disconnect();
  }, [root, min]);
  return wide;
}

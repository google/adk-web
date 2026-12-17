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
 * Fluid inline vertical expansion and collapse choreography for progressive lists, stacks,
 * and tables (`CardStack`, `AllAgentsTable`, and any `Show more` / `Show less` surface).
 *
 * - Animates the container's vertical height smoothly on one organic deceleration curve (`ACC_INLINE_EXPAND`, distance-
 *   scaled between 280–420ms on expand and 240–380ms on collapse) with `overflow-y: clip` only while in flight and
 *   `overflow` restored cleanly at rest so focus rings, hover cards, and sticky headers never clip.
 * - Keeps an optional closing control (`tail`, such as `CardStackShowMoreCard`) pinned to `bottom: 0` of the animated
 *   shell during flight, guaranteeing zero compositor/layout desync at any frame rate while everything below the stack
 *   glides in lockstep.
 * - Newly revealed items fade smoothly in place (`opacity: 0 -> 1`, zero vertical travel)
 *   in a gentle top-to-bottom cascade synchronized with the opening edge.
 * - On collapse, departing items stay visible as inert stripped clones (`aria-hidden`, `inert`, ids and query hooks
 *   removed) that dissolve bottom-to-top ahead of the rising closing edge so text is never sliced.
 * - When collapsing a list whose section top scrolled above the viewport, disables browser CSS scroll anchoring during
 *   flight and glides `scrollTop` smoothly along the exact height animation clock (`yieldToUser` on wheel/touch/press),
 *   preventing the browser scroll-anchor jump and native `scrollIntoView` fight.
 * - Mid-flight reversals and rapid repeated clicks read the live rendered height (`getBoundingClientRect().height`) and
 *   retarget seamlessly with per-element generation tokens.
 * - Honors `prefers-reduced-motion: reduce`: zero height travel or vertical glide, pure 120ms opacity fade on newly
 *   revealed items, and instant scroll anchoring.
 */
import { prefersReducedMotion } from '../kernel/env.ts';
import { ACC_EASE, cubicBezier } from './animate.ts';

/** WAAPI animation id for the container's vertical height glide. */
export const INLINE_EXPAND_HEIGHT_ID = 'acc-inline-expand-height';
/** WAAPI animation id for entering item reveals and departing clone fades. */
export const INLINE_EXPAND_ITEM_ID = 'acc-inline-expand-item';
/** Attribute marking an inert departing visual clone during collapse. */
export const INLINE_EXPAND_GHOST_ATTR = 'data-inline-expand-ghost';
/** Attribute set on the shell while an inline expand or collapse is in flight (`expand` | `collapse`). */
export const INLINE_EXPAND_ACTIVE_ATTR = 'data-inline-expand-active';

const INLINE_EXPAND_CURVE = [0.3, 0, 0.2, 1] as const;

/**
 * Shared timing role for inline vertical expansion and collapse (`Show more` / `Show less`): immediate response with a
 * soft, zero-bounce deceleration tail, matching ACC's organic vertical motion family.
 */
export const ACC_INLINE_EXPAND = {
  /** Cubic-bezier control points for vertical height glide and synchronized collapse scroll. */
  bezier: INLINE_EXPAND_CURVE,
  /** CSS / WAAPI easing string. */
  easing: cubicBezier(INLINE_EXPAND_CURVE),
  /** Smooth ease-out for item opacity reveals and departing fades. */
  fadeEasing: cubicBezier(ACC_EASE.glide),
  /** Distance-scaled duration bounds when expanding (ms). */
  expandMinMs: 280,
  expandMaxMs: 420,
  expandMsPerPx: 0.16,
  /** Distance-scaled duration bounds when collapsing (ms). */
  collapseMinMs: 240,
  collapseMaxMs: 380,
  collapseMsPerPx: 0.14,
  /** Newly revealed item fade bounds and cascade window relative to height duration (ms). */
  enterFadeMinMs: 140,
  enterFadeMaxMs: 200,
  enterCascadeMaxMs: 140,
  /** Departing clone fade-out bounds ahead of the rising closing edge (ms). */
  exitFadeMinMs: 75,
  exitFadeMaxMs: 130,
  /** Reduced motion pure-opacity fade duration on newly revealed items (ms). */
  reducedFadeMs: 120,
  /** Breathing room below the scroller's top edge when anchoring a collapsed section into view (px). */
  collapseAnchorInsetPx: 24,
  /** Max frame clock advance for synchronized scroll glides so a slow frame slows rather than jumps (ms). */
  scrollMaxStepMs: 48,
} as const;

export type InlineExpandDirection = 'expand' | 'collapse';

/** Computes the distance-scaled transition duration (ms) for an inline vertical height change of `px`. */
export function inlineExpandMs(px: number, direction: InlineExpandDirection): number {
  const dist = Math.abs(Number.isFinite(px) ? px : 0);
  if (direction === 'expand') {
    return Math.round(
      Math.min(ACC_INLINE_EXPAND.expandMaxMs, Math.max(ACC_INLINE_EXPAND.expandMinMs, ACC_INLINE_EXPAND.expandMinMs + dist * ACC_INLINE_EXPAND.expandMsPerPx)),
    );
  }
  return Math.round(
    Math.min(
      ACC_INLINE_EXPAND.collapseMaxMs,
      Math.max(ACC_INLINE_EXPAND.collapseMinMs, ACC_INLINE_EXPAND.collapseMinMs + dist * ACC_INLINE_EXPAND.collapseMsPerPx),
    ),
  );
}

/** Evaluates a cubic-bezier easing curve at normalized time `x` in `[0, 1]` (framework-free Newton-Raphson + bisection). */
export function evaluateCubicBezier(x1: number, y1: number, x2: number, y2: number, x: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  const sampleX = (t: number) => ((ax * t + bx) * t + cx) * t;
  const sampleY = (t: number) => ((ay * t + by) * t + cy) * t;
  const sampleDerivX = (t: number) => (3 * ax * t + 2 * bx) * t + cx;

  let t = x;
  for (let i = 0; i < 6; i++) {
    const err = sampleX(t) - x;
    if (Math.abs(err) < 1e-5) return sampleY(t);
    const d = sampleDerivX(t);
    if (Math.abs(d) < 1e-6) break;
    t -= err / d;
  }
  let lo = 0;
  let hi = 1;
  t = x;
  for (let i = 0; i < 12; i++) {
    const cur = sampleX(t);
    if (Math.abs(cur - x) < 1e-5) break;
    if (cur < x) lo = t;
    else hi = t;
    t = 0.5 * (lo + hi);
  }
  return sampleY(t);
}

const easeInline = (t: number) =>
  evaluateCubicBezier(
    ACC_INLINE_EXPAND.bezier[0],
    ACC_INLINE_EXPAND.bezier[1],
    ACC_INLINE_EXPAND.bezier[2],
    ACC_INLINE_EXPAND.bezier[3],
    t,
  );

/** Inverts `easeInline`: returns the normalized time `u` in `[0, 1]` when progress reaches `targetProgress`. */
function inverseEaseInline(targetProgress: number): number {
  if (targetProgress <= 0) return 0;
  if (targetProgress >= 1) return 1;
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 12; i++) {
    const mid = 0.5 * (lo + hi);
    if (easeInline(mid) < targetProgress) lo = mid;
    else hi = mid;
  }
  return 0.5 * (lo + hi);
}

/** One trackable item inside an inline expanding/collapsing list or table. */
export interface InlineExpandItem {
  readonly key: string;
  readonly el: HTMLElement;
}

/**
 * Queries the visible body rows (`<tr>`) inside a table's `<ScrollX>` shell for `InlineExpandMotion`.
 * Reads `data-row-key`, `data-agent-row`, `data-agent`, DOM `id`, or row index as the stable key.
 */
export function queryTableBodyRows(shell: HTMLElement): readonly InlineExpandItem[] {
  const tbody = shell.querySelector('tbody');
  if (!tbody) return [];
  const items: InlineExpandItem[] = [];
  let idx = 0;
  for (const child of tbody.children) {
    if (!(child instanceof HTMLTableRowElement)) continue;
    const key =
      child.getAttribute('data-row-key') ??
      child.getAttribute('data-agent-row') ??
      child.getAttribute('data-agent') ??
      (child.id || `row:${idx}`);
    items.push({ key, el: child });
    idx++;
  }
  return items;
}

interface DepartingBlock {
  readonly clone: HTMLElement;
  readonly relLeft: number;
  readonly relTop: number;
  readonly width: number;
  readonly height: number;
  readonly startOpacity: number;
}

interface DepartingTableRow {
  readonly clone: HTMLTableRowElement;
  readonly relTop: number;
  readonly height: number;
  readonly startOpacity: number;
}

interface DepartingTableGroup {
  readonly table: HTMLTableElement;
  readonly rows: readonly DepartingTableRow[];
  readonly relLeft: number;
  readonly relTop: number;
  readonly width: number;
}

interface CapturedScroll {
  readonly scroller: HTMLElement | null;
  readonly anchor: HTMLElement;
  readonly startScrollTop: number;
  readonly anchorTopRel: number;
  readonly anchorOffset: number;
  readonly preScrollHeight: number;
  readonly clientHeight: number;
  readonly releaseOverflowAnchor: (() => void) | null;
}

/** Pre-commit visual geometry captured synchronously before React mutates the DOM. */
export interface InlineExpandSnapshot {
  readonly fromHeight: number;
  readonly prevCount: number;
  readonly prevKeys: ReadonlySet<string>;
  readonly prevTailHeight: number;
  readonly ghostHost: HTMLElement;
  readonly departingBlocks: readonly DepartingBlock[];
  readonly departingTable: DepartingTableGroup | null;
  readonly scroll: CapturedScroll | null;
}

export interface CaptureInlineExpandOptions {
  /** Keys of items about to leave in the next render (skips all DOM cloning during expansion). */
  readonly removedKeys?: ReadonlySet<string>;
  /** Optional closing element inside `shell` (e.g., `CardStackShowMoreCard` slot). */
  readonly tail?: HTMLElement | null;
  /** Optional host element for inert collapse clones; defaults to `shell` (or `.custom-scrollbar-content` for tables). */
  readonly ghostHost?: HTMLElement | null;
  /** Capture enclosing scroll state so collapse smoothly anchors the section top into view. */
  readonly anchorOnCollapse?: boolean;
}

export interface PlayInlineExpandOptions {
  /** Optional closing element pinned to `bottom: 0` of `shell` while animating. */
  readonly tail?: HTMLElement | null;
  /** Explicit reduced-motion override; falls back to live `prefersReducedMotion()`. */
  readonly reduce?: boolean;
  /** Smoothly anchor the enclosing section top into view when collapsing past the viewport top (default true). */
  readonly anchorOnCollapse?: boolean;
}

const HEIGHT_EPSILON = 2;
/** Cap departing visual clones on massive collapses so main-thread work stays under ~2ms. */
const MAX_DEPARTING_CLONES = 24;
/** Strip DOM ids and product/SDK query hooks from inert clones so queries, tests, and focus never match them. */
const STRIP_ATTR =
  /^data-(sdk-part|sdk-pattern|sdk-corners|sdk-page-size|sdk-initial-count|sdk-total-items|sdk-action|card-stack-open|card-stack-slot-key|row-key|attention-item|attention-agent|attention-kind|attention-actions|attention-title|agent|agent-row|host-item|testid)(-|$)/;

interface ScrollAnchorLock {
  count: number;
  prev: string;
}

const scrollAnchorLocks = new WeakMap<HTMLElement, ScrollAnchorLock>();

/** Ref-counted `overflow-anchor: none` lock so overlapping runs or interruptions restore the original value cleanly. */
function acquireScrollAnchorLock(scroller: HTMLElement): () => void {
  let released = false;
  let lock = scrollAnchorLocks.get(scroller);
  if (!lock) {
    lock = { count: 0, prev: scroller.style.overflowAnchor };
    scrollAnchorLocks.set(scroller, lock);
  }
  lock.count++;
  scroller.style.overflowAnchor = 'none';
  return () => {
    if (released) return;
    released = true;
    const cur = scrollAnchorLocks.get(scroller);
    if (!cur) return;
    cur.count--;
    if (cur.count <= 0) {
      scrollAnchorLocks.delete(scroller);
      scroller.style.overflowAnchor = cur.prev;
    }
  };
}

function isGhostElement(el: Element): boolean {
  return el.hasAttribute(INLINE_EXPAND_GHOST_ATTR) || el.closest(`[${INLINE_EXPAND_GHOST_ATTR}]`) !== null;
}

function liveOpacityOf(el: HTMLElement): number {
  const view = el.ownerDocument?.defaultView;
  if (!view || typeof view.getComputedStyle !== 'function') return 1;
  const parsed = Number.parseFloat(view.getComputedStyle(el).opacity);
  return Number.isFinite(parsed) ? Math.min(1, Math.max(0, parsed)) : 1;
}

interface ActiveRun {
  readonly token: number;
  readonly cleanup: () => void;
}

const activeRuns = new WeakMap<Element, ActiveRun>();
let nextTokenId = 1;

function safeRect(el: Element | null | undefined): DOMRect {
  if (!el || typeof el.getBoundingClientRect !== 'function') {
    return { x: 0, y: 0, width: 0, height: 0, top: 0, right: 0, bottom: 0, left: 0, toJSON: () => ({}) } as DOMRect;
  }
  const r = el.getBoundingClientRect();
  return {
    x: Number.isFinite(r.x) ? r.x : 0,
    y: Number.isFinite(r.y) ? r.y : 0,
    width: Number.isFinite(r.width) ? r.width : 0,
    height: Number.isFinite(r.height) ? r.height : 0,
    top: Number.isFinite(r.top) ? r.top : 0,
    right: Number.isFinite(r.right) ? r.right : 0,
    bottom: Number.isFinite(r.bottom) ? r.bottom : 0,
    left: Number.isFinite(r.left) ? r.left : 0,
    toJSON: () => ({}),
  } as DOMRect;
}

/** Measures the CSS `height` value equivalent to `el`'s live rendered height (handles `border-box` and `content-box`). */
function cssHeightOf(el: HTMLElement): number {
  const h = safeRect(el).height;
  if (h <= 0) return 0;
  const view = el.ownerDocument?.defaultView;
  if (!view || typeof view.getComputedStyle !== 'function') return h;
  const cs = view.getComputedStyle(el);
  if (cs.boxSizing === 'content-box') {
    const pad = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
    const border = (parseFloat(cs.borderTopWidth) || 0) + (parseFloat(cs.borderBottomWidth) || 0);
    return Math.max(0, h - pad - border);
  }
  return h;
}

/** Finds the nearest scrollable vertical ancestor (`PageScroller` `[data-acc-zoom-scroller]` or any `overflow-y: auto|scroll`). */
export function findVerticalScrollContainer(from: HTMLElement | null): HTMLElement | null {
  if (!from) return null;
  const zoom = from.closest<HTMLElement>('[data-acc-zoom-scroller]');
  if (zoom && zoom.scrollHeight > zoom.clientHeight + 1) return zoom;
  const view = from.ownerDocument?.defaultView;
  if (!view || typeof view.getComputedStyle !== 'function') return null;
  let node = from.parentElement;
  while (node && node !== from.ownerDocument.documentElement && node !== from.ownerDocument.body) {
    const oy = view.getComputedStyle(node).overflowY;
    if ((oy === 'auto' || oy === 'scroll' || oy === 'overlay') && node.scrollHeight > node.clientHeight + 1) {
      return node;
    }
    node = node.parentElement;
  }
  return null;
}

function stripCloneTree(root: HTMLElement): void {
  const strip = (node: Element) => {
    if (node.id && !node.closest('svg')) node.removeAttribute('id');
    for (const attr of [...node.attributes]) {
      if (STRIP_ATTR.test(attr.name)) node.removeAttribute(attr.name);
    }
    if (node instanceof HTMLElement && node.tabIndex >= 0) node.tabIndex = -1;
  };
  strip(root);
  root.querySelectorAll('*').forEach(strip);
  root.setAttribute('aria-hidden', 'true');
  root.inert = true;
}

function makeBlockClone(el: HTMLElement, rect: DOMRect): HTMLElement {
  const clone = el.cloneNode(true) as HTMLElement;
  stripCloneTree(clone);
  clone.setAttribute(INLINE_EXPAND_GHOST_ATTR, '');
  Object.assign(clone.style, {
    margin: '0',
    width: `${rect.width}px`,
    height: `${rect.height}px`,
    flex: 'none',
    transform: 'none',
    pointerEvents: 'none',
    listStyle: 'none',
  });
  return clone;
}

function makeTableGhost(
  rows: readonly { el: HTMLTableRowElement; rect: DOMRect; startOpacity: number }[],
  ghostHost: HTMLElement,
  ghostHostRect: DOMRect,
): DepartingTableGroup | null {
  if (rows.length === 0) return null;
  const firstRow = rows[0].el;
  const sourceTable = firstRow.closest('table');
  if (!sourceTable) return null;
  const tableRect = safeRect(sourceTable);
  const firstRect = rows[0].rect;
  const cellWidths = [...firstRow.cells].map((cell) => safeRect(cell).width);
  const scrollLeftOffset = (ghostHost.scrollLeft || 0) - (ghostHost.clientLeft || 0);
  const scrollTopOffset = (ghostHost.scrollTop || 0) - (ghostHost.clientTop || 0);

  const table = sourceTable.cloneNode(false) as HTMLTableElement;
  stripCloneTree(table);
  table.setAttribute(INLINE_EXPAND_GHOST_ATTR, '');
  Object.assign(table.style, {
    margin: '0',
    width: `${tableRect.width}px`,
    minWidth: `${tableRect.width}px`,
    tableLayout: 'fixed',
    borderCollapse: 'collapse',
    pointerEvents: 'none',
  });

  if (cellWidths.length > 0) {
    const colgroup = firstRow.ownerDocument.createElement('colgroup');
    for (const w of cellWidths) {
      const col = firstRow.ownerDocument.createElement('col');
      col.style.width = `${w}px`;
      colgroup.appendChild(col);
    }
    table.appendChild(colgroup);
  }

  const tbody = (firstRow.parentElement?.cloneNode(false) ?? firstRow.ownerDocument.createElement('tbody')) as HTMLTableSectionElement;
  stripCloneTree(tbody);
  const clonedRows: DepartingTableRow[] = [];
  for (const { el, rect, startOpacity } of rows) {
    const tr = el.cloneNode(true) as HTMLTableRowElement;
    stripCloneTree(tr);
    tr.style.height = `${rect.height}px`;
    tbody.appendChild(tr);
    clonedRows.push({
      clone: tr,
      relTop: rect.top - ghostHostRect.top + scrollTopOffset,
      height: rect.height,
      startOpacity,
    });
  }
  table.appendChild(tbody);

  return {
    table,
    rows: clonedRows,
    relLeft: tableRect.left - ghostHostRect.left + scrollLeftOffset,
    relTop: firstRect.top - ghostHostRect.top + scrollTopOffset,
    width: tableRect.width,
  };
}

function cancelInlineAnims(el: Element | null | undefined): void {
  if (!el || typeof el.getAnimations !== 'function') return;
  for (const anim of el.getAnimations()) {
    if (anim.id === INLINE_EXPAND_HEIGHT_ID || anim.id === INLINE_EXPAND_ITEM_ID) anim.cancel();
  }
}

function clearGhosts(host: HTMLElement | null | undefined): void {
  if (!host) return;
  for (const ghost of host.querySelectorAll<HTMLElement>(`:scope > [${INLINE_EXPAND_GHOST_ATTR}]`)) {
    cancelInlineAnims(ghost);
    for (const child of ghost.querySelectorAll('tr')) cancelInlineAnims(child);
    ghost.remove();
  }
}

function stopActiveRun(shell: HTMLElement | null | undefined): void {
  if (!shell) return;
  const active = activeRuns.get(shell);
  if (active) {
    activeRuns.delete(shell);
    active.cleanup();
  }
}

function resolveGhostHost(shell: HTMLElement, explicit?: HTMLElement | null, isTable?: boolean): HTMLElement {
  if (explicit) return explicit;
  if (isTable) {
    const scrollContent = shell.querySelector<HTMLElement>(':scope > .custom-scrollbar-content');
    if (scrollContent) return scrollContent;
  }
  return shell;
}

/** Glides `scroller.scrollTop` from `from` to `to` synchronized to `follow`'s animation clock, yielding on user input. */
function glideScrollFollow(
  scroller: HTMLElement,
  from: number,
  to: number,
  follow: Animation,
  durationMs: number,
): () => void {
  const distance = to - from;
  if (Math.abs(distance) < 1 || typeof requestAnimationFrame !== 'function') return () => {};
  let stopped = false;
  let frame = 0;
  let elapsed = 0;
  let last: number | null = null;
  // PageScroller renders its overlay scrollbar track as a sibling of `[data-acc-zoom-scroller]` inside its pattern root.
  const pointerTarget =
    scroller.parentElement?.getAttribute('data-sdk-pattern') === 'page-scroller' ? scroller.parentElement : scroller;

  const stop = () => {
    if (stopped) return;
    stopped = true;
    if (frame) cancelAnimationFrame(frame);
    scroller.removeEventListener('wheel', stop);
    scroller.removeEventListener('touchstart', stop);
    pointerTarget.removeEventListener('pointerdown', stop);
  };
  scroller.addEventListener('wheel', stop, { passive: true });
  scroller.addEventListener('touchstart', stop, { passive: true });
  pointerTarget.addEventListener('pointerdown', stop, { passive: true });

  const tick = (nowTs: number) => {
    frame = 0;
    if (stopped || !scroller.isConnected) {
      stop();
      return;
    }
    let frac: number;
    if (follow.playState === 'finished' || follow.playState === 'idle') {
      frac = 1;
    } else {
      const timing = follow.effect?.getComputedTiming();
      const local = timing?.localTime;
      const dur = Number(timing?.duration);
      if (local !== null && local !== undefined && Number.isFinite(dur) && dur > 0) {
        frac = Math.min(1, Math.max(0, Number(local) / dur));
      } else {
        if (last !== null) elapsed += Math.min(nowTs - last, ACC_INLINE_EXPAND.scrollMaxStepMs);
        last = nowTs;
        frac = Math.min(1, elapsed / Math.max(1, durationMs));
      }
    }
    const eased = easeInline(frac);
    scroller.scrollTop = from + distance * eased;
    if (frac >= 1) {
      stop();
      return;
    }
    frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);
  return stop;
}

/**
 * Scrolls the enclosing `<section>` (or `el`) back into view when collapsing an expanded list whose top scrolled
 * above the visible viewport, respecting `prefers-reduced-motion`.
 *
 * When invoked directly (or as a fallback under reduced motion / non-WAAPI hosts), snaps or scrolls cleanly.
 * During animated `InlineExpandMotion` collapses, `playInlineExpand` synchronizes the scroll glide to the height
 * animation clock so the page never fights browser scroll anchoring.
 */
export function anchorCollapseScroll(el: HTMLElement | null, instant = false): void {
  if (!el) return;
  const anchor = el.closest<HTMLElement>('section') ?? el;
  const scroller = findVerticalScrollContainer(anchor);
  const rect = safeRect(anchor);
  if (scroller) {
    const scrollerRect = safeRect(scroller);
    if (rect.top < scrollerRect.top + 8) {
      const target = Math.max(0, scroller.scrollTop + (rect.top - scrollerRect.top) - ACC_INLINE_EXPAND.collapseAnchorInsetPx);
      if (instant || prefersReducedMotion() || typeof scroller.scrollTo !== 'function') {
        scroller.scrollTop = target;
      } else {
        scroller.scrollTo({ top: target, behavior: 'smooth' });
      }
    }
    return;
  }
  if (rect.top < 0 && typeof anchor.scrollIntoView === 'function') {
    anchor.scrollIntoView({ block: 'nearest', behavior: instant || prefersReducedMotion() ? 'auto' : 'smooth' });
  }
}

/**
 * Captures live rendered height, scroll state, and inert clones of departing items immediately before React commits
 * an inline expansion or collapse. Reading `getBoundingClientRect()` naturally captures mid-flight animated heights.
 */
export function captureInlineExpand(
  shell: HTMLElement,
  items: readonly InlineExpandItem[],
  options: CaptureInlineExpandOptions = {},
): InlineExpandSnapshot {
  const liveItems = items.filter((item) => !isGhostElement(item.el));
  const fromHeight = cssHeightOf(shell);
  const prevKeys = new Set(liveItems.map((item) => item.key));
  const prevTailHeight = options.tail ? safeRect(options.tail).height : 0;

  const isTable = liveItems.some((item) => item.el.tagName === 'TR');
  const ghostHost = resolveGhostHost(shell, options.ghostHost, isTable);
  const ghostHostRect = safeRect(ghostHost);
  const scrollLeftOffset = (ghostHost.scrollLeft || 0) - (ghostHost.clientLeft || 0);
  const scrollTopOffset = (ghostHost.scrollTop || 0) - (ghostHost.clientTop || 0);
  const viewportBottom = typeof window !== 'undefined' ? window.innerHeight + 240 : 1400;

  const departingBlocks: DepartingBlock[] = [];
  const tableRowsToClone: { el: HTMLTableRowElement; rect: DOMRect; startOpacity: number }[] = [];

  if (options.removedKeys && options.removedKeys.size > 0) {
    const viewportTop = -120;
    const candidates: { item: InlineExpandItem; rect: DOMRect; startOpacity: number; inView: boolean }[] = [];
    for (const item of liveItems) {
      if (!options.removedKeys.has(item.key)) continue;
      const rect = safeRect(item.el);
      if (rect.width <= 0 || rect.height <= 0) continue;
      const startOpacity = liveOpacityOf(item.el);
      if (startOpacity <= 0.01) continue;
      candidates.push({
        item,
        rect,
        startOpacity,
        inView: rect.bottom >= viewportTop && rect.top <= viewportBottom,
      });
    }

    // Keep all departing rows up to MAX_DEPARTING_CLONES; on massive collapses (>24 rows), prioritize rows currently
    // in view plus leading rows directly beneath the kept items so neither the start nor end of a scrolled collapse
    // leaves a blank gap.
    let selected = candidates;
    if (candidates.length > MAX_DEPARTING_CLONES) {
      const keep = new Set<number>();
      for (let i = 0; i < candidates.length && keep.size < MAX_DEPARTING_CLONES; i++) {
        if (candidates[i].inView) keep.add(i);
      }
      for (let i = 0; i < candidates.length && keep.size < MAX_DEPARTING_CLONES; i++) {
        keep.add(i);
      }
      selected = candidates.filter((_, i) => keep.has(i));
    }

    for (const { item, rect, startOpacity } of selected) {
      if (item.el.tagName === 'TR') {
        tableRowsToClone.push({ el: item.el as HTMLTableRowElement, rect, startOpacity });
      } else {
        departingBlocks.push({
          clone: makeBlockClone(item.el, rect),
          relLeft: rect.left - ghostHostRect.left + scrollLeftOffset,
          relTop: rect.top - ghostHostRect.top + scrollTopOffset,
          width: rect.width,
          height: rect.height,
          startOpacity,
        });
      }
    }
  }

  const departingTable = tableRowsToClone.length > 0 ? makeTableGhost(tableRowsToClone, ghostHost, ghostHostRect) : null;

  let scroll: CapturedScroll | null = null;
  if (options.anchorOnCollapse !== false) {
    const anchor = shell.closest<HTMLElement>('section') ?? shell;
    const scroller = findVerticalScrollContainer(anchor);
    const anchorRect = safeRect(anchor);
    if (scroller) {
      const scrollerRect = safeRect(scroller);
      // Disable browser CSS scroll anchoring BEFORE React removes collapsing items so Chromium never yanks scrollTop
      // during the commit or pre-animation target measurement.
      const releaseOverflowAnchor =
        options.removedKeys && options.removedKeys.size > 0 ? acquireScrollAnchorLock(scroller) : null;
      scroll = {
        scroller,
        anchor,
        startScrollTop: scroller.scrollTop,
        anchorTopRel: anchorRect.top - scrollerRect.top,
        anchorOffset: scroller.scrollTop + (anchorRect.top - scrollerRect.top),
        preScrollHeight: scroller.scrollHeight,
        clientHeight: scroller.clientHeight,
        releaseOverflowAnchor,
      };
    } else {
      scroll = {
        scroller: null,
        anchor,
        startScrollTop: 0,
        anchorTopRel: anchorRect.top,
        anchorOffset: 0,
        preScrollHeight: 0,
        clientHeight: 0,
        releaseOverflowAnchor: null,
      };
    }
  }

  return {
    fromHeight,
    prevCount: liveItems.length,
    prevKeys,
    prevTailHeight,
    ghostHost,
    departingBlocks,
    departingTable,
    scroll,
  };
}

/**
 * Releases any in-flight inline expansion/collapse animations, inline overrides, and departing clones on `shell`.
 */
export function disposeInlineExpand(shell: HTMLElement | null | undefined, items?: readonly InlineExpandItem[]): void {
  if (!shell) return;
  stopActiveRun(shell);
  cancelInlineAnims(shell);
  clearGhosts(shell);
  const scrollContent = shell.querySelector<HTMLElement>(':scope > .custom-scrollbar-content');
  if (scrollContent) clearGhosts(scrollContent);
  if (items) {
    for (const item of items) cancelInlineAnims(item.el);
  }
}

/**
 * Plays fluid inline vertical expansion or collapse immediately after React commits the updated item list.
 */
export function playInlineExpand(
  shell: HTMLElement,
  snap: InlineExpandSnapshot,
  nextItems: readonly InlineExpandItem[],
  options: PlayInlineExpandOptions = {},
): void {
  // 1. Clean up any prior in-flight transition BEFORE measuring settled target geometry.
  stopActiveRun(shell);
  cancelInlineAnims(shell);
  clearGhosts(snap.ghostHost);
  const liveNextItems = nextItems.filter((item) => !isGhostElement(item.el));
  for (const item of liveNextItems) cancelInlineAnims(item.el);

  const reduced = Boolean(options.reduce) || prefersReducedMotion();
  const supportsWaapi = typeof Element !== 'undefined' && typeof Element.prototype.animate === 'function';
  const anchorOnCollapse = options.anchorOnCollapse !== false;

  const nextShellRect = safeRect(shell);
  const toHeight = cssHeightOf(shell);
  const delta = toHeight - snap.fromHeight;
  const isCollapse = delta < -HEIGHT_EPSILON || (Math.abs(delta) < HEIGHT_EPSILON && liveNextItems.length < snap.prevCount);
  const isExpand = delta > HEIGHT_EPSILON || (Math.abs(delta) < HEIGHT_EPSILON && liveNextItems.length > snap.prevCount);

  const restoreCapturedScrollAnchor = () => {
    snap.scroll?.releaseOverflowAnchor?.();
  };

  // Reduced motion: instant layout height, pure-opacity fade on newly revealed items, instant collapse scroll anchor.
  if (reduced) {
    restoreCapturedScrollAnchor();
    if (isExpand && supportsWaapi) {
      for (const item of liveNextItems) {
        if (snap.prevKeys.has(item.key)) continue;
        item.el.animate([{ opacity: 0 }, { opacity: 1 }], {
          duration: ACC_INLINE_EXPAND.reducedFadeMs,
          easing: ACC_INLINE_EXPAND.fadeEasing,
          fill: 'backwards',
          id: INLINE_EXPAND_ITEM_ID,
        });
      }
    }
    if (isCollapse && anchorOnCollapse) {
      anchorCollapseScroll(shell, true);
    }
    return;
  }

  // Non-WAAPI hosts (jsdom) or negligible height change: settle immediately and keep collapse scroll anchoring intact.
  if (!supportsWaapi || Math.abs(delta) < HEIGHT_EPSILON) {
    restoreCapturedScrollAnchor();
    if (isCollapse && anchorOnCollapse) {
      anchorCollapseScroll(shell, false);
    }
    return;
  }

  const direction: InlineExpandDirection = delta > 0 ? 'expand' : 'collapse';
  const durationMs = inlineExpandMs(delta, direction);
  const token = nextTokenId++;

  // Batch all layout reads before mutating styles.
  const view = shell.ownerDocument?.defaultView;
  const shellCs = view && typeof view.getComputedStyle === 'function' ? view.getComputedStyle(shell) : null;
  const ghostHostCs =
    snap.ghostHost !== shell && view && typeof view.getComputedStyle === 'function'
      ? view.getComputedStyle(snap.ghostHost)
      : null;
  const shellNeedsRelative = shellCs ? shellCs.position === 'static' : false;
  const ghostHostNeedsRelative = ghostHostCs ? ghostHostCs.position === 'static' : false;
  const hasDeparting = snap.departingBlocks.length > 0 || snap.departingTable !== null;
  // On wide `<ScrollX>` tables (`overflow-x: auto; overflow-y: hidden`), `.custom-scrollbar-content` shrinks to the
  // post-collapse table height as soon as React removes rows, which would clip the departing ghost table immediately
  // unless its height tracks `shell`'s animated height during collapse. Also subtract any negative bottom margin paired
  // with host bottom padding (ScrollX's `-my-2` / `py-2` 8px gutter) so rows clip cleanly at `TableFoot`'s hairline.
  const syncGhostHostHeight =
    direction === 'collapse' && hasDeparting && snap.ghostHost !== shell && snap.ghostHost.parentElement === shell;
  const bottomOverlap =
    syncGhostHostHeight && shellCs && ghostHostCs
      ? Math.min(Math.max(0, -(parseFloat(shellCs.marginBottom) || 0)), parseFloat(ghostHostCs.paddingBottom) || 0)
      : 0;
  const ghostHostNeedsClip = syncGhostHostHeight && bottomOverlap > 0 && ghostHostCs?.overflowY === 'visible';
  const tail = options.tail ?? null;
  const nextTailHeight = tail ? safeRect(tail).height : 0;
  const newItemMeasurements: { el: HTMLElement; relTop: number }[] = [];
  if (direction === 'expand') {
    for (const item of liveNextItems) {
      if (snap.prevKeys.has(item.key)) continue;
      const r = safeRect(item.el);
      if (r.height > 0) newItemMeasurements.push({ el: item.el, relTop: r.top - nextShellRect.top });
    }
  }

  // Save prior inline styles so cleanup restores the exact pre-animation state.
  const prevShell = {
    overflowY: shell.style.overflowY,
    position: shell.style.position,
    height: shell.style.height,
  };
  const prevGhostHost =
    snap.ghostHost !== shell
      ? {
          position: snap.ghostHost.style.position,
          height: snap.ghostHost.style.height,
          overflowY: snap.ghostHost.style.overflowY,
        }
      : null;
  const prevTail = tail
    ? {
        position: tail.style.position,
        left: tail.style.left,
        right: tail.style.right,
        bottom: tail.style.bottom,
        zIndex: tail.style.zIndex,
      }
    : null;
  const scroller = snap.scroll?.scroller ?? null;
  let releaseOverflowAnchor: (() => void) | null =
    snap.scroll?.releaseOverflowAnchor ?? (scroller ? acquireScrollAnchorLock(scroller) : null);

  // Apply temporary flight styles (batched writes).
  if (shellNeedsRelative) shell.style.position = 'relative';
  shell.style.overflowY = 'clip';
  shell.setAttribute(INLINE_EXPAND_ACTIVE_ATTR, direction);
  if (ghostHostNeedsRelative) snap.ghostHost.style.position = 'relative';
  if (syncGhostHostHeight) {
    snap.ghostHost.style.height = bottomOverlap > 0 ? `calc(100% - ${bottomOverlap}px)` : '100%';
    if (ghostHostNeedsClip) snap.ghostHost.style.overflowY = 'clip';
  }

  if (tail) {
    tail.style.position = 'absolute';
    tail.style.left = '0';
    tail.style.right = '0';
    tail.style.bottom = '0';
    tail.style.zIndex = '2';
  }

  const mountedGhosts: HTMLElement[] = [];
  const childAnims: Animation[] = [];
  let stopScrollGlide: (() => void) | null = null;
  let cleaned = false;

  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    stopScrollGlide?.();
    stopScrollGlide = null;
    shell.removeAttribute(INLINE_EXPAND_ACTIVE_ATTR);
    shell.style.overflowY = prevShell.overflowY;
    shell.style.position = prevShell.position;
    shell.style.height = prevShell.height;
    if (prevGhostHost) {
      if (ghostHostNeedsRelative) snap.ghostHost.style.position = prevGhostHost.position;
      if (syncGhostHostHeight) snap.ghostHost.style.height = prevGhostHost.height;
      if (ghostHostNeedsClip) snap.ghostHost.style.overflowY = prevGhostHost.overflowY;
    }
    if (tail && prevTail) {
      tail.style.position = prevTail.position;
      tail.style.left = prevTail.left;
      tail.style.right = prevTail.right;
      tail.style.bottom = prevTail.bottom;
      tail.style.zIndex = prevTail.zIndex;
    }
    releaseOverflowAnchor?.();
    releaseOverflowAnchor = null;
    for (const anim of childAnims) anim.cancel();
    for (const ghost of mountedGhosts) ghost.remove();
    if (activeRuns.get(shell)?.token === token) activeRuns.delete(shell);
  };

  activeRuns.set(shell, { token, cleanup });

  // 2. Smooth vertical height glide on `shell`.
  const heightAnim = shell.animate(
    [{ height: `${snap.fromHeight}px` }, { height: `${toHeight}px` }],
    {
      duration: durationMs,
      easing: ACC_INLINE_EXPAND.easing,
      id: INLINE_EXPAND_HEIGHT_ID,
    },
  );
  // Restore pre-commit scrollTop synchronously before the first paint in case measuring settled height briefly clamped
  // scrollTop on a collapsing page.
  if (direction === 'collapse' && scroller && snap.scroll) {
    scroller.scrollTop = snap.scroll.startScrollTop;
  }

  // 3. Expand: calm top-to-bottom opacity cascade synchronized to when the opening edge clears each item (zero blank gap, zero vertical travel).
  if (direction === 'expand' && newItemMeasurements.length > 0) {
    const revealStart = Math.max(0, snap.fromHeight - snap.prevTailHeight);
    const revealEnd = Math.max(revealStart + 1, toHeight - nextTailHeight);
    const span = revealEnd - revealStart;

    for (const { el, relTop } of newItemMeasurements) {
      const frac = Math.min(0.92, Math.max(0, (relTop - revealStart) / span));
      const reachTime = inverseEaseInline(frac) * durationMs;
      const delay = Math.round(Math.min(ACC_INLINE_EXPAND.enterCascadeMaxMs, reachTime * 0.8));
      const fadeMs = Math.min(
        ACC_INLINE_EXPAND.enterFadeMaxMs,
        Math.max(ACC_INLINE_EXPAND.enterFadeMinMs, durationMs - delay),
      );
      const anim = el.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: fadeMs,
        delay,
        easing: ACC_INLINE_EXPAND.fadeEasing,
        fill: 'backwards',
        id: INLINE_EXPAND_ITEM_ID,
      });
      childAnims.push(anim);
    }
  }

  // 4. Collapse: inert stripped clones fade out bottom-to-top right ahead of the rising closing edge (zero text slicing, zero blank gap).
  if (direction === 'collapse') {
    const collapseSpan = Math.max(1, snap.fromHeight - toHeight);
    const closingEdgeStart = Math.max(0, snap.fromHeight - snap.prevTailHeight - bottomOverlap);
    const exitTimingFor = (itemTop: number, itemHeight: number) => {
      const itemBottom = itemTop + itemHeight;
      const pBottom = Math.min(0.98, Math.max(0, (closingEdgeStart - itemBottom) / collapseSpan));
      const pTop = Math.min(1, Math.max(pBottom, (closingEdgeStart - itemTop) / collapseSpan));
      const clearMs = inverseEaseInline(pTop) * durationMs;
      const fadeMs = Math.round(
        ACC_INLINE_EXPAND.exitFadeMinMs +
          pBottom * (ACC_INLINE_EXPAND.exitFadeMaxMs - ACC_INLINE_EXPAND.exitFadeMinMs),
      );
      const finishMs = Math.min(durationMs, Math.max(fadeMs, clearMs));
      const delay = Math.round(Math.max(0, finishMs - fadeMs));
      return { fadeMs, delay };
    };

    for (const block of snap.departingBlocks) {
      Object.assign(block.clone.style, {
        position: 'absolute',
        left: `${block.relLeft}px`,
        top: `${block.relTop}px`,
        zIndex: '1',
      });
      snap.ghostHost.appendChild(block.clone);
      mountedGhosts.push(block.clone);

      const { fadeMs, delay } = exitTimingFor(block.relTop, block.height);
      const anim = block.clone.animate([{ opacity: block.startOpacity }, { opacity: 0 }], {
        duration: fadeMs,
        delay,
        easing: ACC_INLINE_EXPAND.fadeEasing,
        fill: 'forwards',
        id: INLINE_EXPAND_ITEM_ID,
      });
      childAnims.push(anim);
    }

    if (snap.departingTable) {
      const group = snap.departingTable;
      Object.assign(group.table.style, {
        position: 'absolute',
        left: `${group.relLeft}px`,
        top: `${group.relTop}px`,
        zIndex: '1',
      });
      snap.ghostHost.appendChild(group.table);
      mountedGhosts.push(group.table);

      for (const row of group.rows) {
        const { fadeMs, delay } = exitTimingFor(row.relTop, row.height);
        const anim = row.clone.animate([{ opacity: row.startOpacity }, { opacity: 0 }], {
          duration: fadeMs,
          delay,
          easing: ACC_INLINE_EXPAND.fadeEasing,
          fill: 'forwards',
          id: INLINE_EXPAND_ITEM_ID,
        });
        childAnims.push(anim);
      }
    }

    // 5. Synchronized collapse scroll glide: keeps section top smoothly anchored without scroll-anchor jumps.
    if (scroller && snap.scroll) {
      const { startScrollTop, anchorTopRel, anchorOffset, preScrollHeight, clientHeight } = snap.scroll;
      const postMaxScroll = Math.max(0, preScrollHeight - (snap.fromHeight - toHeight) - clientHeight);
      let targetScrollTop = startScrollTop;
      if (anchorOnCollapse && anchorTopRel < 8) {
        targetScrollTop = Math.min(postMaxScroll, Math.max(0, anchorOffset - ACC_INLINE_EXPAND.collapseAnchorInsetPx));
      } else if (startScrollTop > postMaxScroll) {
        targetScrollTop = postMaxScroll;
      }
      if (Math.abs(targetScrollTop - startScrollTop) >= 1) {
        stopScrollGlide = glideScrollFollow(scroller, startScrollTop, targetScrollTop, heightAnim, durationMs);
      }
    } else if (anchorOnCollapse && snap.scroll && snap.scroll.anchorTopRel < 0) {
      anchorCollapseScroll(shell, false);
    }
  }

  const settle = () => {
    if (activeRuns.get(shell)?.token === token) cleanup();
  };
  heightAnim.addEventListener('finish', settle, { once: true });
  heightAnim.addEventListener('cancel', settle, { once: true });
}

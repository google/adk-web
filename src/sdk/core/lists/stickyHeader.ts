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
 * Sticky table column header engine:
 * coordinates `data-acc-stuck` and horizontal-overflow `--acc-sticky-y` translation with the nearest enclosing
 * vertical scroller (`PageScroller`, `Scrollbar`, or `window`).
 *
 * Performance: multiple tables sharing one vertical scroll host share a single passive scroll listener that runs a
 * strict two-phase pass — reading `host.getBoundingClientRect().top` ONCE and all table/head rects before writing any
 * attributes or CSS custom properties — and skips DOM writes when cached state is unchanged (zero layout thrashing).
 */

export interface StickyTableParts {
  table: HTMLElement;
  head: HTMLElement;
}

/**
 * Finds the direct table and column-header element inside a horizontal scroller (supports both semantic `<table>`
 * `<thead>` and CSS-grid `[role="table"]` first `[role="row"]`).
 */
export function stickyTablePartsOf(scroller: HTMLElement): StickyTableParts | null {
  for (const child of scroller.children) {
    if (!(child instanceof HTMLElement)) continue;
    if (child.tagName === 'TABLE') {
      const head = (child as HTMLTableElement).tHead;
      return head ? { table: child, head } : null;
    }
    if (child.getAttribute('role') === 'table') {
      const first = child.firstElementChild;
      if (first instanceof HTMLElement && first.getAttribute('role') === 'row') {
        return { table: child, head: first };
      }
    }
  }
  return null;
}

/** Finds the nearest vertical scroll container enclosing `from` (`PageScroller`, `Scrollbar`, or `window`). */
export function findVerticalScroller(from: HTMLElement): HTMLElement | Window {
  const doc = from.ownerDocument;
  const view = doc?.defaultView ?? window;
  let node = from.parentElement;
  while (node && node !== doc.documentElement && node !== doc.body) {
    const oy = view.getComputedStyle(node).overflowY;
    if (oy === 'auto' || oy === 'scroll' || oy === 'overlay') return node;
    node = node.parentElement;
  }
  return view;
}

export interface StickyTableHeaderState {
  stuck: boolean;
  stickyY: string | null;
}

export interface SyncStickyHeaderOptions {
  frame: HTMLElement;
  scroller: HTMLElement;
  host: HTMLElement | Window | null;
  enabled: boolean;
  /** True when the table sits inside a SectionCard (0px top offset); false for loose tables (8px offset). */
  inCard: boolean;
  /** True when the table overflows horizontally and needs `--acc-sticky-y` transform translation. */
  overflowsX: boolean;
  /** Optional mutable cache to skip redundant attribute/style writes. */
  cache?: StickyTableHeaderState;
  /** Optional pre-read host top coordinate (used by the shared two-phase host batcher). */
  hostTop?: number;
}

interface PendingStickyWrite {
  frame: HTMLElement;
  stuck: boolean;
  stickyY: string | null;
  cache?: StickyTableHeaderState;
}

function applyStickyWrite({ frame, stuck, stickyY, cache }: PendingStickyWrite): void {
  if (!cache || cache.stuck !== stuck) {
    if (stuck) {
      if (!frame.hasAttribute('data-acc-stuck')) frame.setAttribute('data-acc-stuck', '');
    } else if (frame.hasAttribute('data-acc-stuck')) {
      frame.removeAttribute('data-acc-stuck');
    }
    if (cache) cache.stuck = stuck;
  }
  if (!cache || cache.stickyY !== stickyY) {
    if (stickyY !== null) {
      frame.style.setProperty('--acc-sticky-y', stickyY);
    } else if (frame.style.getPropertyValue('--acc-sticky-y')) {
      frame.style.removeProperty('--acc-sticky-y');
    }
    if (cache) cache.stickyY = stickyY;
  }
}

function measureStickyWrite(options: SyncStickyHeaderOptions): PendingStickyWrite {
  const { frame, scroller, host, enabled, inCard, overflowsX, cache } = options;
  if (!enabled) return { frame, stuck: false, stickyY: null, cache };
  const parts = stickyTablePartsOf(scroller);
  if (!parts) return { frame, stuck: false, stickyY: null, cache };

  const view = frame.ownerDocument?.defaultView ?? window;
  const hostTop =
    options.hostTop !== undefined
      ? options.hostTop
      : host && host !== view
        ? (host as HTMLElement).getBoundingClientRect().top
        : 0;
  const tableRect = parts.table.getBoundingClientRect();
  const headHeight = parts.head.getBoundingClientRect().height;

  const stickTop = inCard ? 0 : 8;
  const maxOffset = Math.max(0, tableRect.height - headHeight);
  const pastTop = hostTop + stickTop - tableRect.top;
  const stuck = maxOffset > 1 && pastTop > 0.5 && tableRect.bottom > hostTop + 0.5;
  const stickyY = overflowsX ? `${stuck ? Math.max(0, Math.min(pastTop, maxOffset)) : 0}px` : null;
  return { frame, stuck, stickyY, cache };
}

/**
 * Synchronizes `data-acc-stuck` and `--acc-sticky-y` on `frame` in one read-then-write pass.
 * Skips DOM writes whenever state has not changed.
 */
export function syncStickyTableHeader(options: SyncStickyHeaderOptions): void {
  applyStickyWrite(measureStickyWrite(options));
}

interface StickyHostSubscriber {
  frame: HTMLElement;
  scroller: HTMLElement;
  inCard: boolean;
  isOverflowingX: () => boolean;
  cache: StickyTableHeaderState;
}

interface SharedStickyHost {
  subscribers: Set<StickyHostSubscriber>;
  flush: () => void;
  stop: () => void;
}

const sharedHosts = new WeakMap<HTMLElement | Window, SharedStickyHost>();

function attachSharedHost(host: HTMLElement | Window, view: Window): SharedStickyHost {
  const existing = sharedHosts.get(host);
  if (existing) return existing;

  const subscribers = new Set<StickyHostSubscriber>();
  const flush = () => {
    if (subscribers.size === 0) return;
    // Phase 1: read host top ONCE and measure all tables with zero intervening DOM writes.
    const hostTop = host !== view ? (host as HTMLElement).getBoundingClientRect().top : 0;
    const writes: PendingStickyWrite[] = [];
    for (const sub of subscribers) {
      writes.push(
        measureStickyWrite({
          frame: sub.frame,
          scroller: sub.scroller,
          host,
          hostTop,
          enabled: true,
          inCard: sub.inCard,
          overflowsX: sub.isOverflowingX(),
          cache: sub.cache,
        }),
      );
    }
    // Phase 2: apply only changed attribute/style mutations.
    for (const w of writes) applyStickyWrite(w);
  };

  host.addEventListener('scroll', flush, { passive: true });
  let hostObserver: ResizeObserver | null = null;
  if (host !== view && typeof ResizeObserver !== 'undefined') {
    hostObserver = new ResizeObserver(flush);
    hostObserver.observe(host as HTMLElement);
  } else {
    view.addEventListener('resize', flush, { passive: true });
  }

  const shared: SharedStickyHost = {
    subscribers,
    flush,
    stop: () => {
      host.removeEventListener('scroll', flush);
      if (hostObserver) hostObserver.disconnect();
      else view.removeEventListener('resize', flush);
      sharedHosts.delete(host);
    },
  };
  sharedHosts.set(host, shared);
  return shared;
}

export interface BindStickyHeaderOptions {
  frame: HTMLElement;
  scroller: HTMLElement;
  inCard: boolean;
  isOverflowingX: () => boolean;
}

export interface StickyHeaderBinding {
  /** Synchronizes this table's sticky state immediately. */
  syncNow: () => void;
  /** Detaches this table from the shared vertical scroll host. */
  destroy: () => void;
}

/**
 * Attaches sticky header tracking to the nearest enclosing vertical scroller through a shared per-host
 * two-phase (read-all, write-changed) scroll batcher.
 */
export function bindStickyTableHeader(options: BindStickyHeaderOptions): StickyHeaderBinding {
  const { frame, scroller, inCard, isOverflowingX } = options;
  const view = frame.ownerDocument?.defaultView ?? window;
  const host = findVerticalScroller(frame);
  const cache: StickyTableHeaderState = {
    stuck: frame.hasAttribute('data-acc-stuck'),
    stickyY: frame.style.getPropertyValue('--acc-sticky-y') || null,
  };
  const sub: StickyHostSubscriber = { frame, scroller, inCard, isOverflowingX, cache };
  const shared = attachSharedHost(host, view);
  shared.subscribers.add(sub);

  let destroyed = false;
  const syncNow = () => {
    if (destroyed) return;
    syncStickyTableHeader({
      frame,
      scroller,
      host,
      enabled: true,
      inCard,
      overflowsX: isOverflowingX(),
      cache,
    });
  };
  syncNow();

  return {
    syncNow,
    destroy: () => {
      destroyed = true;
      if (shared.subscribers.delete(sub) && shared.subscribers.size === 0) {
        shared.stop();
      }
    },
  };
}

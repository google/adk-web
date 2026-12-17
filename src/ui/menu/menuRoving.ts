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

// The kit Menu's item keys on the SDK's roving focus. A kit menu's rows are whatever its caller renders (MenuItem,
// a gear row, a hand-built `role="menuitemradio"` button), so this finds them in the DOM instead of asking each row to
// register: it scans the menu's item area after every render and on every DOM change inside it, joins each row to one
// `createRovingFocus` group, and writes the one Tab stop back onto the rows. Framework-free, so it is unit tested
// without React.

import { canFocus, focusElement, isInertOrHidden } from '../../sdk/core/kernel/dom.ts';
import { isComposing } from '../../sdk/core/kernel/events.ts';
import { createStore } from '../../sdk/core/kernel/store.ts';
import { createRovingFocus, type RovingMove } from '../../sdk/core/focus/index.ts';

/** A row by its own say: a menu item role or a kit MenuItem. */
const MENU_ITEM_SELECTOR = '[role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"], [data-ge-menu-item="true"]';

/** What counts as a row: a menu item role, a kit MenuItem, or a plain button the caller put in a menu of buttons. */
const MENU_ROW_SELECTOR = `${MENU_ITEM_SELECTOR}, button`;

/** Fields that make a menu a form: its plain buttons are then form controls, not rows. */
const MENU_FIELD_SELECTOR =
  'input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]):not([type="button"]), textarea, select';

/** How long a typeahead query lasts after the last key, in ms (the APG's half second). */
const MENU_TYPEAHEAD_MS = 500;

export interface MenuRovingOptions {
  /**
   * Whether the rows share one Tab stop (`tabindex` 0 on one row, -1 on the rest). A floating menu does; an inline
   * menu keeps the page's own Tab order and only gains the keys.
   */
  manageTabStops: () => boolean;
  /**
   * Whether no row is a Tab stop now (`tabindex` -1 on every row): a search field owns focus and names the highlighted
   * row with `aria-activedescendant`. Defaults to false.
   */
  noStop?: () => boolean;
  /** Whether arrows wrap at the ends. The kit menu always wrapped. Defaults to true. */
  loop?: () => boolean;
  /** Typeahead pause in ms. Defaults to `MENU_TYPEAHEAD_MS`. */
  typeaheadTimeout?: number;
  /** Hears every move the keys make. */
  onMove?: (move: RovingMove, el: HTMLElement) => void;
  /** Hears a scan that joined or dropped rows (rows rendered after the menu opened). */
  onRowsChange?: () => void;
}

export interface MenuRoving {
  /** Points the group at the element that holds the rows (null detaches). Rescans when it changed. */
  setContainer(el: HTMLElement | null): void;
  /** Rescans the rows: joins new ones, drops removed ones, writes the Tab stop. Runs by itself on DOM changes. */
  sync(): void;
  /** Handles a key pressed on a row: arrows, Home, End, typeahead. Returns the move, or undefined. */
  keydown(event: KeyboardEvent): RovingMove | undefined;
  /** The row element holding a node, if it is one of this menu's rows. */
  rowOf(node: Node | null): HTMLElement | null;
  /** The rows that can take focus now and are enabled, in page order. */
  rows(): HTMLElement[];
  /**
   * Focuses a row: the first or last, or `preferred` (the selected row, else the first). `scroll` lets the browser
   * bring it into view, as a plain `focus()` does; otherwise it scrolls only as far as needed.
   */
  focusEdge(edge: 'first' | 'last' | 'preferred', options?: { scroll?: boolean }): HTMLElement | null;
  /** The row with the Tab stop. */
  stop(): HTMLElement | null;
  destroy(): void;
}

type StopState = { stop: string | null };

const isDisabledRow = (el: Element) =>
  (el as HTMLButtonElement).disabled === true || el.getAttribute('aria-disabled') === 'true' || el.hasAttribute('data-disabled');

/** Shown on screen: no `display: none` or `visibility: hidden` from the row up to the container, and not hidden or inert. */
function isShownRow(el: HTMLElement, container: HTMLElement | null): boolean {
  if (isInertOrHidden(el)) return false;
  const view = el.ownerDocument.defaultView;
  for (let node: HTMLElement | null = el; node && node !== container; node = node.parentElement) {
    const style = view?.getComputedStyle?.(node);
    if (style && (style.display === 'none' || style.visibility === 'hidden')) return false;
  }
  return true;
}

const isSelectedRow = (el: Element) => el.getAttribute('data-selected') === 'true';

/** What an inline style can change about whether rows show: `display` and `visibility`, read from the computed style. */
const shownKey = (el: Element) => {
  const style = el.ownerDocument.defaultView?.getComputedStyle?.(el);
  return style ? `${style.display}|${style.visibility}` : '';
};

/** A roving group over the rows a kit menu's caller rendered. */
export function createMenuRoving(options: MenuRovingOptions): MenuRoving {
  const store = createStore<StopState>({ stop: null });
  const destroyers: (() => void)[] = [];
  const keys = new WeakMap<Element, string>();
  let nextKey = 0;
  const keyOf = (el: Element) => {
    let key = keys.get(el);
    if (!key) {
      key = `row-${(nextKey += 1)}`;
      keys.set(el, key);
    }
    return key;
  };
  // Rows joined to the group, with their cleanup and the `tabindex` they had before we wrote one.
  const joined = new Map<HTMLElement, { leave: () => void; tabindex: string | null }>();
  const byKey = new Map<string, HTMLElement>();
  let container: HTMLElement | null = null;
  // The rows in page order as of the last scan, and the row that last had focus, to find where a removed row stood.
  let lastOrder: HTMLElement[] = [];
  // Per element whose inline style changed: its `display` and `visibility` when last seen (review m6).
  let shownKeys = new WeakMap<Element, string>();
  let lastFocused: HTMLElement | null = null;
  let stopListening: (() => void) | null = null;
  let observer: MutationObserver | null = null;
  let queued = false;
  let destroyed = false;

  const roving = createRovingFocus<StopState, HTMLElement>(
    { store, onDestroy: (cleanup) => destroyers.push(cleanup) },
    {
      key: 'stop',
      remember: true,
      orientation: () => 'vertical',
      loop: () => options.loop?.() ?? true,
      skipDisabled: () => true,
      disabled: (item) => {
        const el = byKey.get(item.key);
        return !el || isDisabledRow(el);
      },
      focusable: (item) => {
        const el = byKey.get(item.key);
        return !!el && el.isConnected && isShownRow(el, container);
      },
      preferred: (item) => {
        const el = byKey.get(item.key);
        return !!el && isSelectedRow(el);
      },
      typeahead: { timeout: options.typeaheadTimeout ?? MENU_TYPEAHEAD_MS },
      onItemsChange: () => writeStops(),
    },
  );

  function writeStops() {
    if (destroyed || !options.manageTabStops()) return;
    const state = store.get();
    const none = options.noStop?.() ?? false;
    for (const el of joined.keys()) {
      const value = none ? '-1' : String(roving.tabIndex(state, { key: keyOf(el), props: el }));
      if (el.getAttribute('tabindex') !== value) el.setAttribute('tabindex', value);
    }
  }
  destroyers.push(store.subscribe(() => writeStops()));

  /** The topmost rows under the container: a control nested inside a row is part of that row. */
  function scan(): HTMLElement[] {
    if (!container) return [];
    const all = [...container.querySelectorAll<HTMLElement>(MENU_ROW_SELECTOR)];
    // A plain button is a row in a menu of buttons. Beside fields (a form in the menu: fields, then Save and Cancel) it
    // is a form control and keeps the page's Tab order, as does any control its caller marks `data-menu-control`
    // (review M3).
    const holdsFields = all.length > 0 && [...container.querySelectorAll<HTMLElement>(MENU_FIELD_SELECTOR)].some((field) => !field.closest(MENU_ITEM_SELECTOR));
    const candidates = all.filter((el) => !el.hasAttribute('data-menu-control') && (!holdsFields || el.matches(MENU_ITEM_SELECTOR)));
    const set = new Set<Element>(candidates);
    return candidates.filter((el) => {
      for (let node = el.parentElement; node && node !== container; node = node.parentElement) {
        if (set.has(node)) return false;
        // Another menu inside this one keeps its own rows.
        if (node.getAttribute('role') === 'menu') return false;
      }
      // A control its caller took out of the Tab order (a field's clear button) is not a row.
      if (!joined.has(el) && el.getAttribute('tabindex') === '-1') return false;
      return true;
    });
  }

  function leaveRow(el: HTMLElement) {
    const entry = joined.get(el);
    if (!entry) return;
    joined.delete(el);
    byKey.delete(keyOf(el));
    entry.leave();
    if (options.manageTabStops() && el.isConnected) {
      if (entry.tabindex === null) el.removeAttribute('tabindex');
      else el.setAttribute('tabindex', entry.tabindex);
    }
  }

  function sync() {
    if (destroyed) return;
    const found = scan();
    const keep = new Set(found);
    // The row with the stop left the page while it had focus (a row a pick removed): focus fell to the page, so it
    // goes to the row that now stands where it stood, else the last one. Rows join after removal here (a scan, not a
    // ref cleanup), so the roving group's own recovery never sees the focus.
    const gone = lastFocused;
    const doc = container?.ownerDocument;
    const active = doc?.activeElement ?? null;
    const lostAt =
      gone && !keep.has(gone) && !gone.isConnected && container?.isConnected && (!active || active === doc?.body)
        ? lastOrder.indexOf(gone)
        : -1;
    if (gone && !keep.has(gone)) lastFocused = null;
    let changed = false;
    for (const el of [...joined.keys()]) {
      if (keep.has(el)) continue;
      leaveRow(el);
      changed = true;
    }
    for (const el of found) {
      if (joined.has(el)) continue;
      changed = true;
      const key = keyOf(el);
      byKey.set(key, el);
      const tabindex = el.getAttribute('tabindex');
      const leave = roving.bind(el, { key, props: el });
      joined.set(el, { leave, tabindex });
    }
    // Placing the stop reads each row's visibility; a scan that found the same rows (most renders) skips it.
    if (changed || store.get().stop === null) roving.check();
    writeStops();
    lastOrder = found;
    // Focus fell to the page from a removed row: the kernel's recovery focuses the row now at its place, else the last.
    if (lostAt !== -1) roving.recover(lostAt);
    if (changed) options.onRowsChange?.();
  }

  const schedule = (records?: MutationRecord[]) => {
    // A style write that changes no element's `display` or `visibility` (a sub-list's height on every animation frame)
    // shows or hides no row: no scan (review m6).
    if (records && records.every((record) => record.type === 'attributes' && record.attributeName === 'style')) {
      let shownChanged = false;
      for (const record of records) {
        const el = record.target as Element;
        const now = shownKey(el);
        const before = shownKeys.get(el);
        shownKeys.set(el, now);
        // Unseen before: only a hidden element can have hidden a row that showed at the last scan.
        const changed = before === undefined ? now.startsWith('none|') || now.endsWith('|hidden') : before !== now;
        if (changed) shownChanged = true;
      }
      if (!shownChanged) return;
    }
    if (queued) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      sync();
      // A row that turned disabled or hidden in place may have held the stop.
      if (!destroyed) roving.check();
    });
  };

  return {
    setContainer(el) {
      if (el === container) return;
      observer?.disconnect();
      observer = null;
      stopListening?.();
      stopListening = null;
      for (const row of [...joined.keys()]) leaveRow(row);
      store.set({ stop: null });
      lastOrder = [];
      lastFocused = null;
      shownKeys = new WeakMap();
      container = el;
      if (!el) return;
      const onFocusIn = (event: FocusEvent) => {
        const row = event.target instanceof HTMLElement && joined.has(event.target) ? event.target : null;
        if (row) lastFocused = row;
      };
      el.addEventListener('focusin', onFocusIn);
      stopListening = () => el.removeEventListener('focusin', onFocusIn);
      const Observer = el.ownerDocument.defaultView?.MutationObserver;
      if (Observer) {
        observer = new Observer(schedule);
        // Not `tabindex`: the group writes it, and hearing its own writes would loop.
        observer.observe(el, {
          childList: true,
          subtree: true,
          attributes: true,
          // Not `class` either: the search highlight and hover classes change on every render.
          attributeFilter: ['disabled', 'aria-disabled', 'data-disabled', 'role', 'hidden', 'aria-hidden', 'data-selected', 'style'],
        });
      }
      sync();
    },
    sync,
    keydown(event) {
      if (destroyed || event.defaultPrevented || isComposing(event)) return undefined;
      const row = event.target instanceof Element ? (joined.has(event.target as HTMLElement) ? (event.target as HTMLElement) : null) : null;
      if (!row) return undefined;
      const move = roving.keydown(event, row);
      if (!move) return undefined;
      const landed = byKey.get(move.key);
      if (landed) {
        // Roving focus moves without scrolling; a long menu scrolls just far enough to show the row.
        landed.scrollIntoView?.({ block: 'nearest' });
        options.onMove?.(move, landed);
      }
      return move;
    },
    rowOf(node) {
      for (let el = node instanceof Element ? node : (node?.parentElement ?? null); el && el !== container; el = el.parentElement) {
        if (joined.has(el as HTMLElement)) return el as HTMLElement;
      }
      return null;
    },
    rows: () => roving.items().map((item) => item.el).filter((el) => !isDisabledRow(el)),
    focusEdge(edge, { scroll = false } = {}) {
      const list = roving.items().map((item) => item.el).filter((el) => !isDisabledRow(el) && canFocus(el));
      const target =
        edge === 'last' ? list.at(-1) : edge === 'preferred' ? (list.find((el) => isSelectedRow(el)) ?? list[0]) : list[0];
      if (!target) return null;
      if (scroll) target.focus();
      else {
        focusElement(target);
        target.scrollIntoView?.({ block: 'nearest' });
      }
      return target;
    },
    stop() {
      const key = store.get().stop;
      return key === null ? null : (byKey.get(key) ?? null);
    },
    destroy() {
      if (destroyed) return;
      observer?.disconnect();
      observer = null;
      stopListening?.();
      stopListening = null;
      for (const row of [...joined.keys()]) leaveRow(row);
      destroyed = true;
      destroyers.splice(0).forEach((cleanup) => cleanup());
    },
  };
}

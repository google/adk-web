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

import { SDK_LISTBOX_MESSAGES } from '../../../copy/sdkLists.ts';
import { announce } from '../kernel/announce.ts';
import { idPart, type Attrs } from '../kernel/attrs.ts';
import { createChange, type ChangeDetails } from '../kernel/change.ts';
import { isTypingTarget } from '../kernel/dom.ts';
import { createOrder } from '../kernel/elements.ts';
import { isRTL } from '../kernel/env.ts';
import { isComposing } from '../kernel/events.ts';
import { messagesOf } from '../kernel/messages.ts';
import type { Store } from '../kernel/store.ts';
import { moveIndex, stepFor, type Step } from '../focus/collection.ts';
import { createRovingFocus, type RovingFocus, type RovingMoveContext } from '../focus/rovingFocus.ts';
import { isApplePlatform } from '../platform/shortcuts.ts';
import { createTypeahead, isTypeaheadKey, labelOf, type TypeaheadOptions } from '../focus/typeahead.ts';
import { folderFor } from '../text/match.ts';

/** An option as data. `value` is what choosing it reports; `label` is what typeahead and the filter read. */
export interface ListItem<T = string> {
  value: T;
  label: string;
  /** More words the filter matches, like a supporting line (ACC menus match `supportingText` too). */
  keywords?: readonly string[];
  disabled?: boolean;
}

/** A labelled group of options. A group with no match is dropped while a query filters the list. */
export interface ListGroup<T = string> {
  type: 'group';
  /** Stable id for the group's heading part. Defaults to its position. */
  id?: string;
  label?: string;
  items: readonly (ListItem<T> | (T & string))[];
}

export interface ListSeparator {
  type: 'separator';
}

/** A list as data: options, plain strings, groups and separators. */
export type ListData<T = string> = readonly (ListItem<T> | ListGroup<T> | ListSeparator | (T & string))[];

/**
 * How a query narrows the options. `contains` and `startsWith` fold case, accents, letters such as `ł` and `ø`, `ß`
 * and full-width forms the way the text family does (`foldText`: "resume" finds "Résumé", "lodz" finds "Łódź"),
 * reading the label and keywords. A function returns true, false, or a score above 0 that ranks the option (best
 * first; ties keep data order). `false` keeps every option, for results a server filtered.
 */
export type ListFilter<T = string> = 'contains' | 'startsWith' | false | ((item: ListItem<T>, query: string) => boolean | number);

/**
 * `roving`: DOM focus moves onto the options (one Tab stop through `createRovingFocus`), for a standalone listbox.
 * `activedescendant`: DOM focus stays on the element that owns the keys (a combobox input, or the listbox itself),
 * which names the highlighted option with `aria-activedescendant`. A combobox must use `activedescendant`.
 */
export type ListboxFocus = 'roving' | 'activedescendant';

/** The props an option part may carry when the options come from bound parts rather than `items`. */
export interface ListboxOptionProps {
  label?: string;
  keywords?: readonly string[];
  disabled?: boolean;
}

export interface ListboxOption<P extends ListboxOptionProps = ListboxOptionProps> {
  key: string;
  props: P;
}

/** One navigable option, as the listbox sees it after filtering. */
export interface ListboxEntry<T = string> {
  key: string;
  value: T | string;
  label: string;
  keywords: readonly string[];
  disabled: boolean;
  group?: string;
}

/** A row of `visibleData()`: a group heading, an option, or nothing else (separators drop while filtering). */
export type ListboxRow<T = string> =
  | { type: 'group'; id: string; label?: string; entries: ListboxEntry<T>[] }
  | { type: 'separator'; id: string }
  | ({ type: 'option' } & ListboxEntry<T>);

export type ListboxReason = 'list-navigation' | 'typeahead' | 'pointer' | 'filter' | 'item-press' | 'imperative';

export interface ListboxHighlightDetails {
  /** The option's index among the options that match, for a virtualizer to scroll to. -1 for none. */
  index: number;
  reason: ListboxReason;
  event?: Event;
}

/** What `keydown` reports. The caller decides what `choose` means (close a popup, follow a link). */
export type ListboxKeyResult =
  | { type: 'move'; key: string; reason: 'list-navigation' | 'typeahead' }
  | { type: 'select'; key: string }
  | { type: 'choose'; key: string; via: 'Enter' | 'Tab' | 'ArrowRight' };

export type ListboxMessages = typeof SDK_LISTBOX_MESSAGES;

export interface ListboxSelectionOptions<S extends object> {
  /** The state key that holds the selection: `string | null`, or `string[]` with `multiple`. */
  key: keyof S & string;
  /** Whether selection is on now, read on every call (a hook whose selection props arrive later). Defaults to true. */
  enabled?: () => boolean;
  multiple?: () => boolean;
  /** Single select only: the highlight selects as it moves (APG "selection follows focus"). Defaults to false. */
  followsFocus?: () => boolean;
}

export interface ListboxOptions<S extends object, T = string> {
  /** The state key that holds the highlighted option's key. Start it at `null`. */
  key: keyof S & string;
  /** Defaults to `roving`. See `ListboxFocus`. */
  focus?: ListboxFocus;
  /**
   * Options as data. Without it, or while it returns undefined (data still loading), the bound option parts are the
   * options, in page order. Read on every call, so data that arrives after the first render shows.
   */
  items?: () => ListData<T> | undefined;
  /** The key of a data option. Defaults to the string itself, else `value.id` or `value.value`, else `String(value)`. */
  itemKey?: (value: T) => string;
  query?: () => string;
  filter?: () => ListFilter<T>;
  /** Whether arrows wrap past either end. Defaults to true (ACC search menus wrap). */
  loop?: () => boolean;
  orientation?: () => 'vertical' | 'horizontal';
  /** Whether arrows, PageUp, PageDown and typeahead skip disabled options. Defaults to true. */
  skipDisabled?: () => boolean;
  /** Typeahead on printable keys. On by default, except where the key owner is a text field. */
  typeahead?: boolean | TypeaheadOptions;
  /** How far PageUp and PageDown move. Defaults to 10. */
  pageSize?: number;
  selection?: ListboxSelectionOptions<S>;
  /**
   * Keys that choose the highlighted option in `activedescendant` mode. Enter always does; `Tab` and `ArrowRight`
   * (only with the caret at the end of the field) are the ACC search menu's (`ACC_SEARCH_MENU`).
   */
  chooseKeys?: readonly ('Tab' | 'ArrowRight')[];
  /** With a query and nothing highlighted, Enter chooses the first match (the ACC search menu fallback). */
  chooseFirstMatch?: boolean;
  /** Whether a query that hides the highlight moves it to the first match instead of clearing it. Defaults to false. */
  autoHighlight?: () => boolean;
  /** Runs when the highlight moves. */
  onHighlight?: (key: string | null, details: ListboxHighlightDetails) => void;
  /** Runs when the highlight reaches the last option, so the next page can load. */
  onEnd?: () => void;
  /** Scrolls an option that is not rendered into the window (a virtual list). */
  reveal?: (key: string) => void;
  /** Whether `update()` reads out the result count after the query changed. Defaults to true. */
  announce?: boolean;
  messages?: Partial<ListboxMessages>;
}

/** Data, query and filter to read instead of the options' (see `Listbox.entries`). Missing fields fall back to the options. */
export interface ListboxView<T = string> {
  items?: ListData<T>;
  query?: string;
  filter?: ListFilter<T>;
}

export interface ListboxContext<S extends object> {
  /** The instance id: option ids are `<id>-option-<idPart(key)>`, the list `<id>-listbox`. */
  id: string;
  store: Store<S>;
  onDestroy(cleanup: () => void): void;
  /** For `on<Key>Change` callbacks (a primitive context, or a hook's options). */
  options?(): unknown;
  isControlled?(key: keyof S & string): boolean;
}

export interface Listbox<S extends object, T = string> {
  /** Joins an option element. Call it from the option part's `bind` and return its cleanup. */
  bind(el: HTMLElement, option: ListboxOption): () => void;
  /** Joins the listbox element, so highlight scrolling stays inside it (never the page). */
  bindList(el: HTMLElement): () => void;
  /** Handles a key on the element that owns the keys (an option, the listbox, or a combobox input). */
  keydown(event: KeyboardEvent, el: HTMLElement): ListboxKeyResult | undefined;
  /** Highlights on pointer move, without scrolling. */
  pointermove(key: string, event?: Event): void;
  /** Keeps DOM focus where it is in `activedescendant` mode (call it on an option's pointerdown). */
  pointerdown(event: Event): void;
  /** A press on an option: selects or toggles it, highlights it, and returns whether it took. */
  press(key: string, event?: Event): boolean;
  highlight(key: string | null, init?: { reason?: ListboxReason; event?: Event; scroll?: boolean }): void;
  /** Moves the highlight by a step or to an end; to none when nothing matches. */
  move(step: Step | number, event?: Event): string | null;
  select(key: string, event?: Event): boolean;
  toggle(key: string, event?: Event): boolean;
  selectAll(event?: Event): void;
  clear(event?: Event): void;
  isSelected(state: S, key: string): boolean;
  /** Recompute after the query or the items changed: keeps, moves or clears the highlight and reads out the count. */
  update(): void;
  /**
   * The options that match, in order (ranked when the filter scores). Pass `view` to read data, query and filter
   * given now rather than the options' (a hook's render, before its fresh options land after commit).
   */
  entries(view?: ListboxView<T>): readonly ListboxEntry<T>[];
  /** The data to render now: groups and options that match. Empty without `items`. `view` as in `entries`. */
  visibleData(view?: ListboxView<T>): readonly ListboxRow<T>[];
  /** Whether a bound option matches the query. */
  shows(key: string): boolean;
  count(view?: ListboxView<T>): number;
  optionId(key: string): string;
  listId: string;
  /** The highlighted option's id for `aria-activedescendant`, or undefined. */
  activeId(state: S): string | undefined;
  optionAttrs(state: S, option: ListboxOption): Attrs;
  listAttrs(state: S): Attrs;
  /** A combobox input's ARIA wiring (role `combobox` goes on the part's `role`). */
  inputAttrs(state: S, init: { expanded: boolean }): Attrs;
  roving: RovingFocus<S, ListboxOptionProps> | null;
}

const PAGE = 10;

/** Whether a query holds anything to match once folded (spaces alone don't). */
const hasQuery = (query: string) => folderFor().foldQuery(query) !== '';


/** The default key of a data option. */
export function listItemKey(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'object') {
    const own = (value as { id?: unknown }).id ?? (value as { value?: unknown }).value;
    if (own !== undefined && own !== null && typeof own !== 'object') return String(own);
  }
  return String(value);
}

const isGroup = <T>(entry: ListData<T>[number]): entry is ListGroup<T> =>
  typeof entry === 'object' && entry !== null && 'type' in entry && entry.type === 'group';
const isSeparator = <T>(entry: ListData<T>[number]): entry is ListSeparator =>
  typeof entry === 'object' && entry !== null && 'type' in entry && entry.type === 'separator';
const toItem = <T>(entry: ListItem<T> | (T & string)): ListItem<T> =>
  typeof entry === 'string' ? ({ value: entry, label: entry } as unknown as ListItem<T>) : entry;

/** A filter's score for one option: 0 hides it. Pure; exported for tests and for custom filters to wrap. */
export function scoreOption<T>(filter: ListFilter<T>, item: ListItem<T>, query: string): number {
  const folder = folderFor();
  const q = folder.foldQuery(query);
  if (!q || filter === false) return 1;
  if (typeof filter === 'function') {
    const result = filter(item, query);
    return typeof result === 'number' ? Math.max(0, result) : result ? 1 : 0;
  }
  // The text family's folder, so a listbox, a combobox and a search field agree on every query.
  const hit = (text: string) => {
    const folded = folder.fold(text).text.trim();
    return filter === 'startsWith' ? folded.startsWith(q) : folded.includes(q);
  };
  if (hit(item.label)) return 1;
  for (const keyword of item.keywords ?? []) if (hit(keyword)) return 1;
  return 0;
}


/** Scrolls `el` into view inside `list` only, nearest edge, never the page (ACC's scrollIntoView copies moved the page). */
export function scrollIntoList(list: HTMLElement, el: HTMLElement): void {
  const box = list.getBoundingClientRect();
  const rect = el.getBoundingClientRect();
  if (rect.top < box.top) list.scrollTop -= box.top - rect.top;
  else if (rect.bottom > box.bottom) list.scrollTop += rect.bottom - box.bottom;
  if (rect.left < box.left) list.scrollLeft -= box.left - rect.left;
  else if (rect.right > box.right) list.scrollLeft += rect.right - box.right;
}

type Bound = { key: string; el: HTMLElement; option: ListboxOption };

/**
 * A listbox highlight and selection, the way the WAI-ARIA listbox and combobox patterns ask: arrows, Home, End,
 * PageUp, PageDown, typeahead, disabled options skipped, options filtered and ranked by a query, and a highlight
 * that follows real focus (`roving`, built on `createRovingFocus`, so virtual rows reach unrendered keys through
 * `order` + `reveal`) or stays on a combobox input (`activedescendant`). Selection is optional and controlled or not.
 */
export function createListbox<S extends object, T = string>(context: ListboxContext<S>, options: ListboxOptions<S, T>): Listbox<S, T> {
  const { store, id } = context;
  const focusMode: ListboxFocus = options.focus ?? 'roving';
  const stateKey = options.key;
  const listId = `${id}-listbox`;
  const order = createOrder<Bound>();
  const messages = () => messagesOf(SDK_LISTBOX_MESSAGES, options.messages);
  const typeaheadOptions = typeof options.typeahead === 'object' ? options.typeahead : {};
  const typeaheadOn = () => options.typeahead !== false;
  // Roving mode uses the roving group's typeahead (one owner for Space, labels and unrendered keys); the
  // activedescendant mode, which has no roving group, keeps one of its own.
  const typeahead = focusMode === 'roving' ? null : createTypeahead(typeaheadOptions);
  const change = createChange<unknown, S>({
    store,
    options: () => context.options?.() ?? {},
    isControlled: (key) => context.isControlled?.(key) ?? false,
  });
  const keyOfItem = (value: T) => (options.itemKey ? options.itemKey(value) : listItemKey(value));
  let list: HTMLElement | null = null;
  let lastQuery: string | null = null;
  let destroyed = false;

  const highlighted = (state = store.get()) => (state[stateKey] as string | null | undefined) ?? null;
  const skipDisabled = () => options.skipDisabled?.() ?? true;
  // Read per call: data that arrives later switches the list to data options; a selection may turn on later.
  const isData = () => options.items?.() !== undefined;
  const selectionOf = () => (options.selection && (options.selection.enabled?.() ?? true) ? options.selection : undefined);
  const multiple = () => selectionOf()?.multiple?.() ?? false;
  const queryOf = () => options.query?.() ?? '';
  const filterOf = (): ListFilter<T> => options.filter?.() ?? 'contains';

  // Data entries, memoized by the items array, the query and the filter.
  let memo: { data: ListData<T> | undefined; query: string; filter: ListFilter<T>; entries: ListboxEntry<T>[]; rows: ListboxRow<T>[]; byKey: Map<string, ListboxEntry<T>>; keys: string[]; enabledKeys: string[] } | null = null;
  function computeData(view?: ListboxView<T>) {
    const data = view && 'items' in view ? view.items : options.items?.();
    const query = view?.query ?? queryOf();
    const filter = view?.filter ?? filterOf();
    if (memo && memo.data === data && memo.query === query && memo.filter === filter) return memo;
    const entries: ListboxEntry<T>[] = [];
    const rows: ListboxRow<T>[] = [];
    const queried = hasQuery(query);
    const ranked = typeof filter === 'function' && queried;
    const scored: { entry: ListboxEntry<T>; score: number; at: number }[] = [];
    const take = (raw: ListItem<T> | (T & string), group?: string) => {
      const item = toItem(raw);
      const score = scoreOption(filter, item, query);
      if (score <= 0) return null;
      const entry: ListboxEntry<T> = {
        key: keyOfItem(item.value),
        value: item.value,
        label: item.label,
        keywords: item.keywords ?? [],
        disabled: !!item.disabled,
        group,
      };
      scored.push({ entry, score, at: scored.length });
      return entry;
    };
    (data ?? []).forEach((raw, index) => {
      if (isSeparator(raw)) {
        if (!queried) rows.push({ type: 'separator', id: `separator-${index}` });
        return;
      }
      if (isGroup(raw)) {
        const groupId = raw.id ?? `group-${index}`;
        const members = raw.items.map((child) => take(child, groupId)).filter((entry): entry is ListboxEntry<T> => !!entry);
        if (members.length) rows.push({ type: 'group', id: groupId, label: raw.label, entries: members });
        return;
      }
      const entry = take(raw);
      if (entry) rows.push({ type: 'option', ...entry });
    });
    // Plain loops: a spread of a million arguments overflows the call stack.
    if (ranked) {
      scored.sort((a, b) => b.score - a.score || a.at - b.at);
      rows.length = 0;
      for (const { entry } of scored) {
        entries.push(entry);
        rows.push({ type: 'option', ...entry });
      }
    } else {
      for (const { entry } of scored) entries.push(entry);
    }
    memo = { data, query, filter, entries, rows, byKey: new Map(entries.map((entry) => [entry.key, entry])), keys: entries.map((entry) => entry.key), enabledKeys: entries.filter((entry) => !entry.disabled).map((entry) => entry.key) };
    return memo;
  }

  const partLabel = (b: Bound) => b.option.props.label ?? labelOf(b.el);
  const partEntry = (b: Bound): ListboxEntry<T> => ({
    key: b.key,
    value: b.key,
    label: partLabel(b),
    keywords: b.option.props.keywords ?? [],
    disabled: !!b.option.props.disabled,
  });
  const partMatches = (b: Bound) =>
    scoreOption(filterOf(), { value: b.key as unknown as T, label: partLabel(b), keywords: b.option.props.keywords }, queryOf()) > 0;

  function entries(view?: ListboxView<T>): readonly ListboxEntry<T>[] {
    if (view && 'items' in view) return view.items !== undefined ? computeData(view).entries : order.list().filter(partMatches).map(partEntry);
    if (isData()) return computeData().entries;
    return order.list().filter(partMatches).map(partEntry);
  }
  // Keyed lookups stay O(1), so a virtual list of a million options walks its order without a quadratic scan.
  const entryOf = (key: string) => (isData() ? computeData().byKey.get(key) : entries().find((entry) => entry.key === key));
  const boundOf = (key: string) => order.list().find((b) => b.key === key);
  const navigable = () => entries().filter((entry) => !(skipDisabled() && entry.disabled));
  const isDisabledKey = (key: string) => entryOf(key)?.disabled ?? boundOf(key)?.option.props.disabled ?? false;

  const optionId = (key: string) => `${id}-option-${idPart(key)}`;
  const activeId = (state: S) => {
    const key = highlighted(state);
    return key === null || !shows(key) ? undefined : optionId(key);
  };

  function scrollTo(key: string) {
    const bound = boundOf(key);
    if (bound) {
      const scroller = list ?? bound.el.closest<HTMLElement>('[role="listbox"]');
      if (scroller && scroller !== bound.el) scrollIntoList(scroller, bound.el);
      return;
    }
    options.reveal?.(key);
  }

  function setHighlight(key: string | null, reason: ListboxReason, event?: Event, scroll = true) {
    if (destroyed) return;
    const previous = highlighted();
    if (previous !== key) store.set({ [stateKey]: key } as unknown as Partial<S>);
    const list = entries();
    const index = key === null ? -1 : list.findIndex((entry) => entry.key === key);
    if (previous !== key) options.onHighlight?.(key, { index, reason, event });
    if (key !== null && scroll && reason !== 'pointer') scrollTo(key);
    if (key !== null && index !== -1 && index === list.length - 1 && previous !== key) options.onEnd?.();
  }

  // Roving mode: the highlight is the roving stop, so focus, Tab, removal and virtual rows come from one owner.
  const roving =
    focusMode === 'roving'
      ? createRovingFocus<S, ListboxOptionProps>(context, {
          key: stateKey,
          orientation: () => options.orientation?.() ?? 'vertical',
          loop: () => options.loop?.() ?? true,
          skipDisabled,
          // Data options keep `disabled` in the data; a part's props say it for parts (a hook passes `{}` for data rows).
          disabled: (item) => !!item.props?.disabled || isDisabledKey(item.key),
          focusable: (item) => (isData() ? true : shows(item.key)),
          preferred: (item) => isSelectedKey(store.get(), item.key),
          // The full key order: the data's (rendered or not, for a virtual list), else the bound parts in page order.
          order: () => (isData() ? computeData().keys : order.list().map((bound) => bound.key)),
          reveal: (key) => scrollTo(key),
          // The group's typeahead, reading data labels for keys that aren't rendered. Turned off per press below.
          typeahead: options.typeahead === false ? false : { ...typeaheadOptions, label: (key) => entryOf(key)?.label ?? '' },
          move: (event, moveContext) => rovingMove(event, moveContext),
        })
      : null;

  function rovingMove(event: KeyboardEvent, moveContext: RovingMoveContext<ListboxOptionProps>): string | undefined {
    const step = stepOf(event, moveContext.rtl, true);
    if (step === undefined) return undefined;
    const keys = moveContext.items.map((item) => item.key);
    const current = keys.indexOf(moveContext.from.key);
    return keys[stepIndex(current, step, keys.length)];
  }

  function stepOf(event: KeyboardEvent, rtl: boolean, homeEnd: boolean): Step | number | undefined {
    if (event.altKey) return undefined;
    const vertical = (options.orientation?.() ?? 'vertical') === 'vertical';
    if (event.key === 'PageDown') return options.pageSize ?? PAGE;
    if (event.key === 'PageUp') return -(options.pageSize ?? PAGE);
    if (vertical && event.metaKey && event.key === 'ArrowDown') return 'last';
    if (vertical && event.metaKey && event.key === 'ArrowUp') return 'first';
    const emacs = isApplePlatform() && event.ctrlKey && !event.metaKey && !event.shiftKey;
    if (vertical && emacs && event.key === 'n') return 1;
    if (vertical && emacs && event.key === 'p') return -1;
    if (event.ctrlKey || event.metaKey) return undefined;
    if (!homeEnd && (event.key === 'Home' || event.key === 'End')) return undefined;
    return stepFor(event.key, vertical ? 'vertical' : 'horizontal', rtl);
  }

  function stepIndex(current: number, step: Step | number, count: number): number {
    if (typeof step === 'number' && Math.abs(step) > 1) {
      if (current < 0) return step > 0 ? 0 : count - 1;
      return Math.min(count - 1, Math.max(0, current + step));
    }
    return moveIndex(current, step as Step, count, options.loop?.() ?? true);
  }

  function isSelectedKey(state: S, key: string): boolean {
    const sel = selectionOf();
    if (!sel) return false;
    const value = state[sel.key] as unknown;
    return Array.isArray(value) ? value.includes(key) : value === key;
  }

  const selectionValue = () => {
    const sel = selectionOf();
    return sel ? (store.get()[sel.key] as unknown) : undefined;
  };

  function writeSelection(next: unknown, event?: Event): boolean {
    const sel = selectionOf();
    if (!sel) return false;
    return change(sel.key, next as S[keyof S & string], { reason: 'item-press', event });
  }

  function select(key: string, event?: Event): boolean {
    if (!selectionOf() || isDisabledKey(key)) return false;
    if (multiple()) {
      const current = (selectionValue() as string[] | undefined) ?? [];
      return current.includes(key) ? false : writeSelection([...current, key], event);
    }
    return writeSelection(key, event);
  }

  function toggle(key: string, event?: Event): boolean {
    if (!selectionOf() || isDisabledKey(key)) return false;
    if (!multiple()) return select(key, event);
    const current = (selectionValue() as string[] | undefined) ?? [];
    return writeSelection(current.includes(key) ? current.filter((k) => k !== key) : [...current, key], event);
  }

  function shows(key: string): boolean {
    if (isData()) return computeData().byKey.has(key);
    const bound = boundOf(key);
    return bound ? partMatches(bound) : false;
  }

  function move(step: Step | number, event?: Event): string | null {
    const keys = navigable().map((entry) => entry.key);
    const current = keys.indexOf(highlighted() ?? '');
    const target = keys.length ? (keys[stepIndex(current, step, keys.length)] ?? null) : null;
    if (focusMode === 'roving' && target !== null) {
      roving?.focus(target);
      setHighlight(target, 'list-navigation', event);
    } else {
      setHighlight(target, 'list-navigation', event);
    }
    return target;
  }

  function followSelection(key: string, event: Event) {
    const sel = selectionOf();
    if (sel && !multiple() && sel.followsFocus?.()) select(key, event);
  }

  function keydownActive(event: KeyboardEvent, el: HTMLElement): ListboxKeyResult | undefined {
    const text = isTypingTarget(el);
    const current = highlighted();
    // Enter, Tab and ArrowRight choose; the caller closes, follows a link, or keeps a multi-select open.
    if (event.key === 'Enter' && !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const target = current ?? (options.chooseFirstMatch && hasQuery(queryOf()) ? (navigable()[0]?.key ?? null) : null);
      if (target === null || isDisabledKey(target)) return undefined;
      event.preventDefault();
      return { type: 'choose', key: target, via: 'Enter' };
    }
    if (event.key === 'Tab' && !event.shiftKey && options.chooseKeys?.includes('Tab')) {
      const target = current ?? (options.chooseFirstMatch && hasQuery(queryOf()) ? (navigable()[0]?.key ?? null) : null);
      if (target === null || isDisabledKey(target)) return undefined;
      event.preventDefault();
      return { type: 'choose', key: target, via: 'Tab' };
    }
    if (event.key === 'ArrowRight' && options.chooseKeys?.includes('ArrowRight') && current !== null) {
      const input = el as HTMLInputElement;
      const atEnd = !text || (input.selectionStart === input.value.length && input.selectionEnd === input.value.length);
      if (atEnd && !isDisabledKey(current)) {
        event.preventDefault();
        return { type: 'choose', key: current, via: 'ArrowRight' };
      }
    }
    if (!text && event.key === ' ' && !(typeahead?.active())) {
      if (current === null) return undefined;
      event.preventDefault();
      return toggle(current, event) || isSelectedKey(store.get(), current) ? { type: 'select', key: current } : undefined;
    }
    if (!text && typeahead && typeaheadOn() && isTypeaheadKey(event)) {
      const list = navigable();
      const index = typeahead.search(event.key, list.map((entry) => entry.label), list.findIndex((entry) => entry.key === current));
      if (index === -1) return undefined;
      event.preventDefault();
      const key = list[index]?.key as string;
      setHighlight(key, 'typeahead', event);
      followSelection(key, event);
      return { type: 'move', key, reason: 'typeahead' };
    }
    const step = stepOf(event, isRTL(el), !text);
    if (step === undefined) return undefined;
    event.preventDefault();
    typeahead?.reset();
    const keys = navigable().map((entry) => entry.key);
    if (!keys.length) {
      setHighlight(null, 'list-navigation', event);
      return undefined;
    }
    const key = keys[stepIndex(keys.indexOf(current ?? ''), step, keys.length)] as string;
    setHighlight(key, 'list-navigation', event);
    followSelection(key, event);
    return { type: 'move', key, reason: 'list-navigation' };
  }

  function keydownRoving(event: KeyboardEvent, el: HTMLElement): ListboxKeyResult | undefined {
    if (!roving) return undefined;
    const bound = order.list().find((b) => b.el === el);
    const querying = typeaheadOn() && roving.typeaheadActive();
    if (bound && event.key === ' ' && !querying && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      return toggle(bound.key, event) || isSelectedKey(store.get(), bound.key) ? { type: 'select', key: bound.key } : undefined;
    }
    if (bound && multiple() && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a' && !event.altKey) {
      event.preventDefault();
      selectAll(event);
      return { type: 'select', key: bound.key };
    }
    if (bound && event.key === 'Enter' && !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey) {
      if (isDisabledKey(bound.key)) return undefined;
      event.preventDefault();
      return { type: 'choose', key: bound.key, via: 'Enter' };
    }
    // Typeahead turned off after the group was made: printable keys go to the page.
    if (!typeaheadOn() && isTypeaheadKey(event)) return undefined;
    if (bound && isData()) {
      // Data options: step over the cached key order and let roving focus the target (rendered or not, through
      // `reveal`), so a million-option virtual list never maps its whole order on an arrow press.
      const step = stepOf(event, isRTL(el), true);
      if (step !== undefined) {
        const data = computeData();
        const keys = skipDisabled() ? data.enabledKeys : data.keys;
        const target = keys[stepIndex(keys.indexOf(bound.key), step, keys.length)];
        if (target === undefined) return undefined;
        event.preventDefault();
        if (target !== bound.key) roving.focus(target);
        return reportMove(target, 'list-navigation', event);
      }
    }
    // Typeahead and parts-mode arrows: the roving group's.
    const moved = roving.keydown(event, el);
    if (!moved) return undefined;
    return reportMove(moved.key, moved.reason, event);
  }

  /** A roving move landed: reads it out, loads the next page at the last option, and lets selection follow. */
  function reportMove(key: string, reason: 'list-navigation' | 'typeahead', event: KeyboardEvent): ListboxKeyResult {
    const list = entries();
    const index = isData() ? list.indexOf(computeData().byKey.get(key) as ListboxEntry<T>) : list.findIndex((entry) => entry.key === key);
    options.onHighlight?.(key, { index, reason, event });
    if (index !== -1 && index === list.length - 1) options.onEnd?.();
    followSelection(key, event);
    return { type: 'move', key, reason };
  }

  function selectAll(event?: Event) {
    if (!selectionOf() || !multiple()) return;
    const keys = entries()
      .filter((entry) => !entry.disabled)
      .map((entry) => entry.key);
    const current = (selectionValue() as string[] | undefined) ?? [];
    const all = keys.every((key) => current.includes(key));
    writeSelection(all ? current.filter((key) => !keys.includes(key)) : [...new Set([...current, ...keys])], event);
  }

  function update() {
    if (destroyed) return;
    memo = null;
    const keys = navigable().map((entry) => entry.key);
    const current = highlighted();
    if (current !== null && !keys.includes(current)) {
      setHighlight(options.autoHighlight?.() ? (keys[0] ?? null) : null, 'filter');
    } else if (current === null && options.autoHighlight?.() && keys.length && hasQuery(queryOf())) {
      setHighlight(keys[0] as string, 'filter');
    }
    const query = queryOf();
    if (lastQuery !== null && query !== lastQuery && (options.announce ?? true) && hasQuery(query)) {
      const count = entries().length;
      announce(count ? messages().results({ count }) : messages().noResults());
    }
    lastQuery = query;
  }

  context.onDestroy(() => {
    destroyed = true;
    typeahead?.reset();
    list = null;
  });

  return {
    bind(el, option) {
      const entry: Bound = { key: option.key, el, option };
      const leave = order.add(entry);
      const unbind = roving?.bind(el, { key: option.key, props: option.props });
      return () => {
        leave();
        unbind?.();
      };
    },
    bindList(el) {
      list = el;
      return () => {
        if (list === el) list = null;
      };
    },
    keydown(event, el) {
      if (destroyed || event.defaultPrevented || isComposing(event)) return undefined;
      return focusMode === 'roving' ? keydownRoving(event, el) : keydownActive(event, el);
    },
    pointermove(key, event) {
      // Roving: the highlight is where DOM focus is (the tab stop). Hover shows through CSS `:hover` only, so the
      // next key acts on the option that looks highlighted and Tab returns where focus was.
      if (focusMode === 'roving') return;
      if (highlighted() === key || isDisabledKey(key)) return;
      setHighlight(key, 'pointer', event, false);
    },
    pointerdown(event) {
      if (focusMode === 'activedescendant') event.preventDefault();
    },
    press(key, event) {
      if (isDisabledKey(key)) return false;
      if (focusMode === 'activedescendant') setHighlight(key, 'item-press', event, false);
      if (!selectionOf()) return true;
      return multiple() ? toggle(key, event) : select(key, event) || isSelectedKey(store.get(), key);
    },
    highlight(key, init = {}) {
      if (focusMode === 'roving' && key !== null) roving?.remember(key);
      setHighlight(key, init.reason ?? 'imperative', init.event, init.scroll ?? true);
    },
    move,
    select,
    toggle,
    selectAll,
    clear(event) {
      if (!selectionOf()) return;
      writeSelection(multiple() ? [] : null, event);
    },
    isSelected: isSelectedKey,
    update,
    entries,
    visibleData: (view) => {
      if (view && 'items' in view) return view.items !== undefined ? computeData(view).rows : [];
      return isData() ? computeData().rows : [];
    },
    shows,
    count: (view) => entries(view).length,
    optionId,
    listId,
    activeId,
    optionAttrs(state, option) {
      const isHighlighted = highlighted(state) === option.key;
      const disabled = option.props.disabled ?? (isData() ? isDisabledKey(option.key) : false);
      return {
        id: optionId(option.key),
        tabindex: roving ? roving.tabIndex(state, { key: option.key, props: option.props }) : undefined,
        'aria-selected': String(selectionOf() ? isSelectedKey(state, option.key) : isHighlighted),
        'aria-disabled': disabled ? 'true' : undefined,
        'data-highlighted': isHighlighted ? '' : undefined,
      };
    },
    listAttrs(state) {
      const own = focusMode === 'activedescendant';
      return {
        id: listId,
        'aria-multiselectable': multiple() ? 'true' : undefined,
        'aria-orientation': (options.orientation?.() ?? 'vertical') === 'horizontal' ? 'horizontal' : undefined,
        // A pure function of state: the attribute is there before focus arrives, so Tab into the list reads it.
        'aria-activedescendant': own ? activeId(state) : undefined,
      };
    },
    inputAttrs(state, init) {
      return {
        'aria-controls': listId,
        'aria-expanded': String(init.expanded),
        'aria-autocomplete': 'list',
        'aria-activedescendant': init.expanded ? activeId(state) : undefined,
        autocomplete: 'off',
      };
    },
    roving,
  };
}

/**
 * The ACC search menu as listbox options (`ui/menu/Menu.tsx`): focus stays in the search field, arrows wrap, and
 * Enter, Tab or ArrowRight with the caret at the end choose the highlighted row, else the first match.
 */
export const ACC_SEARCH_MENU = {
  focus: 'activedescendant',
  loop: () => true,
  filter: () => 'contains',
  chooseKeys: ['Tab', 'ArrowRight'],
  chooseFirstMatch: true,
} as const satisfies Partial<ListboxOptions<object>>;

/** ACC menus center the selected row 150 ms after they open (`Menu.tsx`), so the opening motion settles first. */
export const ACC_MENU_REVEAL_SELECTED_MS = 150;

export type { ChangeDetails as ListboxChangeDetails };

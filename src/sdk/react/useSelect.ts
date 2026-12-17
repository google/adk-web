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

// The select's behavior: a select-only combobox (APG combobox, "select-only" example) on `useListbox` with focus kept
// on the trigger (`aria-activedescendant`), and the SDK layer stack, presence and placement for its popup. This file
// has no look. It sits in the React tier, below the kit, so the kit's own value pickers (`SettingsSelectField`,
// `MultiSelectField`, the `TextField` with options) and the `Select` pattern share it; `SelectPopup`
// (`src/ui/menu/SelectPopup.tsx`) draws the popup with the kit menu's pieces.

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react';
import { hasModifier, isComposing } from '../core/kernel/events.ts';
import { topModalLayer } from '../core/popups/layers.ts';
import { atTabEdge, entryStop } from '../core/popups/tabEdges.ts';
import { isTypeaheadKey } from '../core/focus/typeahead.ts';
import type { ListItem } from '../core/lists/listbox.ts';
import { menuPlacement, type MenuOrigin } from '../core/positioning/position.ts';
import { composeRefs } from './composeRefs.ts';
import type { Ref } from 'react';
import { mergeProps } from './mergeProps.ts';
import { syncSynthetic } from './reactProps.ts';
import { useLayer } from './useLayer.ts';
import { useListbox, type ListboxValue } from './useListbox.ts';
import { usePosition } from './usePosition.ts';
import { usePresence } from './usePresence.ts';

/** One option of a select. */
export interface SelectOption<T extends string = string> {
  value: T;
  /** The row's headline, and the value's words on the trigger. */
  label: string;
  /** A muted line under the label in the row. */
  supporting?: string;
  /** A leading glyph (a Material Symbols name) in the row. */
  icon?: string;
  /** A leading element of your own in the row, in place of `icon` (a glyph in the error role). */
  leading?: ReactNode;
  /** Shown, never highlighted or picked; the arrows step over it. */
  disabled?: boolean;
  /** Why a disabled option can't be picked: its tooltip and its accessible description. */
  reason?: string;
  /** Options in a run with the same group sit under its label (`role="group"`). */
  group?: string;
  /** A divider line before this option. */
  divider?: boolean;
  /** Extra words the typeahead does not read but a search matches. */
  keywords?: readonly string[];
  /** Data attributes for the row (`{ 'data-env-option': 'prod' }`), for tests and the census. */
  rowAttrs?: Readonly<Record<`data-${string}`, string>>;
}

/** Where the popup opens: the kit Menu's origins (`menuPlacement`). */
export interface SelectPlacement {
  anchorOrigin: MenuOrigin;
  transformOrigin: MenuOrigin;
}

/** Under the trigger, the popup's start edge on the trigger's. */
export const SELECT_ALIGN_START: SelectPlacement = { anchorOrigin: { vertical: 'bottom', horizontal: 'left' }, transformOrigin: { vertical: 'top', horizontal: 'left' } };
/** Under the trigger, the popup's end edge on the trigger's (a header picker at the page's end). */
export const SELECT_ALIGN_END: SelectPlacement = { anchorOrigin: { vertical: 'bottom', horizontal: 'right' }, transformOrigin: { vertical: 'top', horizontal: 'right' } };

export type SelectValue<T extends string, M extends boolean | undefined> = M extends true ? readonly T[] : T | null;

export interface UseSelectOptions<T extends string = string> {
  /** The trigger's id. Options are `<id>-option-<value>`, the listbox `<id>-listbox`. */
  id: string;
  options: readonly SelectOption<T>[];
  /** Several values: the popup stays open on a pick and Space or Enter toggles. */
  multiple?: boolean;
  /** The value: one option's value (or null), or the values of a multiple select. */
  value: T | null | readonly T[];
  /** Called only when the value changes. */
  onValueChange: (value: T | null | readonly T[]) => void;
  disabled?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** A search field on top of the popup: focus moves into it on open, and it filters the options. */
  search?: { query: string; onQueryChange: (query: string) => void; matched?: boolean };
  /** What the popup hangs from, when not the trigger (a tray around it). */
  anchor?: HTMLElement | null;
  placement?: SelectPlacement;
  /** The trigger's text inset in px: the rows' fill edges land on the trigger's text (`Menu rowInset`). */
  rowInset?: number;
  /** The popup takes the trigger's width (a field's options). */
  matchWidth?: boolean;
  /** Caps the rows to N and a fraction (`8.5`). */
  maxVisibleItems?: number;
}

type HighlightTo = 'selected' | 'first' | 'last';

/**
 * Where the listbox reads a key from. A read-only input trigger (a text field with options) types nothing, so Home, End,
 * Space and letters go to the options, not the caret: the listbox reads them as from the input's box.
 */
const keyTarget = (el: HTMLElement): HTMLElement =>
  el instanceof HTMLInputElement && el.readOnly && el.parentElement ? el.parentElement : el;

const firstEnabled = <T extends string>(options: readonly SelectOption<T>[], from: 'first' | 'last') => {
  const list = from === 'first' ? options : [...options].reverse();
  return list.find((option) => !option.disabled)?.value ?? null;
};

/**
 * The select behavior for one trigger and its popup. Focus stays on the trigger while the popup is open
 * (`aria-activedescendant` names the highlighted option), except with `search`, where the search field holds it and
 * hands it back on close. See `docs/patterns-select.md`.
 */
export function useSelect<T extends string = string>(options: UseSelectOptions<T>) {
  const { id, multiple = false, disabled = false, search } = options;
  const [open, setOpenState] = useState(false);
  // Whether the highlight shows: a keyboard path paints it; a pointer open leaves the rows' own hover to the pointer,
  // as the kit Menu did (its focus ring is focus-visible only).
  const [highlightShown, setHighlightShown] = useState(false);
  const [trigger, setTrigger] = useState<HTMLElement | null>(null);
  const [scroller, setScroller] = useState<HTMLElement | null>(null);
  const swallowClick = useRef(false);
  // Whether the person moved the active option with the keys since the popup opened: only then does Tab pick it
  // (review XJ-06). An open on the selected option, or on the first one of an empty field, is not a move.
  const moved = useRef(false);
  // The popup's surface, so Tab from its search field can find the modal under it.
  const [surface, setSurface] = useState<HTMLElement | null>(null);
  // A `ref` the caller passed to `triggerProps`, and one stable callback that hands the trigger to both.
  const callerRef = useRef<Ref<HTMLElement> | undefined>(undefined);
  const attachTrigger = useCallback((el: HTMLElement | null) => {
    setTrigger(el);
    const theirs = callerRef.current;
    if (typeof theirs === 'function') theirs(el);
    else if (theirs) (theirs as { current: HTMLElement | null }).current = el;
  }, []);
  const latest = useRef(options);
  useLayoutEffect(() => {
    latest.current = options;
  });
  const searchInput = useRef<HTMLInputElement | null>(null);
  // A search field that mounts with the popup takes focus at once.
  const setSearchInputEl = useCallback((el: HTMLInputElement | null) => {
    const was = searchInput.current;
    searchInput.current = el;
    if (el && el !== was && latest.current.search) el.focus({ preventScroll: true });
  }, []);

  const valueKey = Array.isArray(options.value) ? (options.value as readonly T[]).join('\u0000') : options.value == null ? null : String(options.value);
  // One array per value, so the listbox store sees a new value only when it changes.
  const values = useMemo<readonly T[]>(
    () => (valueKey === null ? [] : Array.isArray(options.value) ? [...(options.value as readonly T[])] : [valueKey as T]),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [valueKey, multiple],
  );
  // Keyed by what the listbox reads, so options built inline on every render keep one items array.
  const itemsKey = options.options.map((option) => `${option.value}\u0001${option.label}\u0001${option.disabled ? 1 : 0}\u0001${(option.keywords ?? []).join(' ')}`).join('\u0002');
  const items = useMemo<ListItem<T>[]>(
    () => options.options.map((option) => ({ value: option.value, label: option.label, disabled: !!option.disabled, keywords: option.keywords })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [itemsKey],
  );

  const emit = useCallback((next: ListboxValue) => {
    const { value, onValueChange, multiple: many } = latest.current;
    if (many) {
      const list = (Array.isArray(next) ? next : next == null ? [] : [next]) as T[];
      const before = (Array.isArray(value) ? value : []) as readonly T[];
      if (list.length === before.length && list.every((v) => before.includes(v))) return;
      onValueChange(list);
      return;
    }
    const one = (Array.isArray(next) ? (next[0] ?? null) : next) as T | null;
    if (one === value) return;
    onValueChange(one);
  }, []);

  const setOpen = useCallback((next: boolean) => {
    setOpenState((was) => {
      if (was !== next) latest.current.onOpenChange?.(next);
      return next;
    });
    if (!next) latest.current.search?.onQueryChange('');
  }, []);

  const lb = useListbox<T>({
    id,
    focus: 'activedescendant',
    owner: 'input',
    items,
    // A server-matched list shows every option it gets, but the query still counts: Enter picks its first match and
    // the result count is announced (review XJ-06).
    query: search ? search.query : '',
    filter: search && !search.matched ? 'contains' : false,
    loop: true,
    multiple,
    // With a search field, Enter on words typed and no highlight picks the first match, as the kit menu's search did.
    chooseFirstMatch: !!search,
    value: multiple ? (values as unknown as string[]) : (values[0] ?? null),
    onValueChange: (next) => emit(next),
    onChoose: (key) => {
      if (!latest.current.multiple) setOpen(false);
      void key;
    },
  });

  const highlight = useCallback(
    (to: HighlightTo) => {
      const { options: list, value } = latest.current;
      const picked: readonly T[] = Array.isArray(value) ? (value as readonly T[]) : value == null ? [] : [value as T];
      const selected = picked.find((one) => list.some((option) => option.value === one && !option.disabled));
      const key = to === 'selected' ? (selected ?? firstEnabled(list, 'first')) : firstEnabled(list, to);
      lb.listbox.highlight(key, { reason: 'imperative', scroll: false });
    },
    [lb.listbox],
  );

  const openWith = useCallback(
    (source: 'keyboard' | 'pointer', to: HighlightTo = 'selected') => {
      if (latest.current.disabled) return;
      highlight(to);
      // Home and End on a closed select move to an option on purpose; an open on the selected option does not.
      moved.current = to !== 'selected';
      setHighlightShown(source === 'keyboard');
      setOpen(true);
    },
    [highlight, setOpen],
  );

  const close = useCallback(() => {
    // With a search field, focus is inside the popup: it goes back to the trigger before the popup leaves. Focus that
    // already moved on (Tab wrapped inside a modal, a press on another field) stays where it went.
    const doc = trigger?.ownerDocument;
    const active = doc?.activeElement ?? null;
    const inPopup = !active || active === doc?.body || !!surface?.contains(active);
    if (latest.current.search && trigger && doc && active !== trigger && inPopup) trigger.focus({ preventScroll: true });
    setOpen(false);
  }, [setOpen, trigger, surface]);

  const presence = usePresence(open, { exit: 'external' });

  const layerRef = useLayer({
    trigger,
    active: presence.phase === 'open',
    // A press outside only closes the popup, as the kit Menu's backdrop did: it never reaches what is under it.
    modal: true,
    closeOnEscape: true,
    closeOnFocusOut: true,
    onDismiss: () => close(),
  });

  const anchorEl = options.anchor ?? trigger;
  const placement = options.placement ?? SELECT_ALIGN_START;
  const position = usePosition({
    anchor: open || presence.mounted ? anchorEl : null,
    ...menuPlacement({
      anchorOrigin: placement.anchorOrigin,
      transformOrigin: placement.transformOrigin,
      rowInset: options.rowInset,
      matchAnchorWidth: options.matchWidth,
      maxVisibleItems: options.maxVisibleItems,
      scroller: () => scroller,
    }),
  });
  const surfaceRef = useMemo(() => composeRefs<HTMLElement>(position.ref, layerRef, presence.ref, setSurface), [position.ref, layerRef, presence.ref]);

  // The kit Menu centers the selected row 150ms after it opens, once the opening motion settled.
  useEffect(() => {
    if (!open || !scroller) return;
    const timer = setTimeout(() => {
      const selected = scroller.querySelector<HTMLElement>('[aria-selected="true"]');
      if (!selected || scroller.scrollHeight <= scroller.clientHeight) return;
      scroller.scrollTop = selected.offsetTop - scroller.clientHeight / 2 + selected.offsetHeight / 2;
    }, 150);
    return () => clearTimeout(timer);
  }, [open, scroller]);

  // With a search field, focus moves into it as the popup opens.
  const searching = !!search;
  useEffect(() => {
    if (open && searching) searchInput.current?.focus({ preventScroll: true });
  }, [open, searching]);

  /**
   * Keys while the popup is open, from the trigger or the search field. `from` is the element the listbox reads the key
   * as from: the search field itself (so it keeps letters, Space, Home and End: review XH-02), or the trigger.
   */
  const openKeys = (event: ReactKeyboardEvent<HTMLElement>, from: HTMLElement) => {
    const native = event.nativeEvent;
    if (event.key === 'Tab' && !hasModifier(native)) {
      // Tab commits the option the person moved to and moves on (APG select-only combobox, lead default lq-59);
      // Shift+Tab and an untouched open pick nothing; a multiple select keeps its picks (review XJ-06).
      if (!event.shiftKey && moved.current && !latest.current.multiple && lb.highlighted !== null) lb.listbox.select(lb.highlighted, native);
      // From a search field the modal's trap does not see the key (focus is in the popup's layer): at the modal's edge,
      // wrap as the trap would, so Tab never leaves the modal from the trigger it goes back to.
      const modal = latest.current.search ? topModalLayer(surface) : null;
      const edge = modal && trigger && modal.contains(trigger) && atTabEdge(modal, trigger, event.shiftKey) ? entryStop(modal, event.shiftKey) : null;
      close();
      if (edge) {
        event.preventDefault();
        edge.focus();
      }
      return;
    }
    if (event.key === 'ArrowUp' && event.altKey) {
      event.preventDefault();
      if (!latest.current.multiple && lb.highlighted !== null) lb.listbox.select(lb.highlighted, native);
      close();
      return;
    }
    if (event.key === 'Escape') {
      // The layer stack takes Escape first and closes; this covers a host that stopped the window listener.
      event.preventDefault();
      close();
      return;
    }
    const result = lb.keydown(native, from);
    if (!result) return;
    if (result.type === 'move') moved.current = true;
    setHighlightShown(true);
    if (result.type === 'choose') {
      if (latest.current.multiple) lb.listbox.toggle(result.key, native);
      else {
        lb.listbox.select(result.key, native);
        close();
      }
    } else if (result.type === 'select' && !latest.current.multiple) close();
    if (event.key === 'Enter' || event.key === ' ') swallowClick.current = true;
  };

  const onTriggerKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    const native = event.nativeEvent;
    if (event.defaultPrevented || isComposing(native) || latest.current.disabled) return;
    if (open) {
      if (!search) openKeys(event, keyTarget(event.currentTarget));
      syncSynthetic(event);
      return;
    }
    const plain = !event.ctrlKey && !event.metaKey;
    if (plain && (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      swallowClick.current = event.key === 'Enter' || event.key === ' ';
      openWith('keyboard', 'selected');
      return;
    }
    if (plain && !event.altKey && (event.key === 'Home' || event.key === 'End')) {
      event.preventDefault();
      openWith('keyboard', event.key === 'Home' ? 'first' : 'last');
      return;
    }
    if (!search && isTypeaheadKey(native)) {
      // Typing opens the popup on the first option that starts with the letters (APG select-only combobox). A letter no
      // option starts with leaves it closed and unhandled, so a page shortcut on that key still runs (review XH-12).
      // The search starts from the current value, as it does when the popup is open.
      highlight('selected');
      const result = lb.keydown(native, keyTarget(event.currentTarget));
      if (result?.type === 'move') {
        moved.current = true;
        setHighlightShown(true);
        setOpen(true);
      }
      // A key the listbox handled reaches React handlers above the trigger as handled (XF-10).
      syncSynthetic(event);
    }
  };

  const onTriggerKeyUp = (event: ReactKeyboardEvent<HTMLElement>) => {
    // A button clicks on the Space keyup: the keydown already acted. The click a key owes comes in this task or never
    // (a prevented Enter clicks nothing), so the flag drops after it, and a later press on the trigger counts.
    if (event.key === ' ' && swallowClick.current) event.preventDefault();
    if (event.key === ' ' || event.key === 'Enter') setTimeout(() => (swallowClick.current = false));
  };

  const onTriggerClick = (event: ReactMouseEvent<HTMLElement>) => {
    if (swallowClick.current) {
      swallowClick.current = false;
      return;
    }
    if (latest.current.disabled) return;
    if (open) {
      close();
      return;
    }
    // A click with no pointer (a screen reader's activation) is the keyboard's path.
    openWith(event.detail === 0 ? 'keyboard' : 'pointer', 'selected');
    // Safari leaves a pressed button unfocused; the keys work from the trigger.
    const el = event.currentTarget;
    if (el.ownerDocument.activeElement !== el && !latest.current.search) el.focus({ preventScroll: true });
  };

  const mounted = open || presence.mounted;
  const listId = lb.listbox.listId;
  const activeId = open ? lb.listbox.activeId({ highlighted: lb.highlighted, value: lb.value }) : undefined;

  return {
    open,
    mounted,
    presence,
    highlighted: lb.highlighted,
    highlightShown,
    values,
    listId,
    lb,
    surfaceRef,
    side: position.placement?.side ?? (placement.transformOrigin.vertical === 'top' ? 'bottom' : 'top'),
    align: placement.transformOrigin.horizontal,
    setScroller,
    /** The search field's input, so it takes focus as the popup opens. */
    setSearchInput: setSearchInputEl,
    close,
    openWith,
    /** Props for the trigger, a `<button>`. Your own props win, and your handlers run first. */
    triggerProps(user: Record<string, unknown> = {}) {
      const combobox = !search;
      // A caller's `ref` joins the select's own (mergeProps does not compose refs): both see the trigger (review XH-12).
      const { ref: userRef, ...rest } = user as { ref?: Ref<HTMLElement> } & Record<string, unknown>;
      callerRef.current = userRef;
      const ref = attachTrigger;
      const props = mergeProps(
        {
          id,
          ref: setTrigger,
          type: 'button',
          role: combobox ? 'combobox' : undefined,
          'aria-haspopup': 'listbox',
          'aria-expanded': open ? 'true' : 'false',
          'aria-controls': mounted ? listId : undefined,
          'aria-activedescendant': combobox ? activeId : undefined,
          disabled: disabled || undefined,
          'data-sdk-pattern': 'select',
          onKeyDown: onTriggerKeyDown,
          onKeyUp: onTriggerKeyUp,
          onPointerDown: () => {
            swallowClick.current = false;
          },
          onClick: onTriggerClick,
        },
        rest,
      );
      return { ...props, ref };
    },
    /** Keys for the search field. */
    onSearchKeyDown(event: ReactKeyboardEvent<HTMLElement>) {
      if (isComposing(event.nativeEvent)) return;
      const field = event.target instanceof HTMLElement ? event.target : event.currentTarget;
      openKeys(event, field);
      syncSynthetic(event);
    },
  };
}

export type SelectController<T extends string = string> = ReturnType<typeof useSelect<T>>;

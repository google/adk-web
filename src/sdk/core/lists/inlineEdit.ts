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

import { canFocus, focusElement } from '../kernel/dom.ts';
import { isComposing } from '../kernel/events.ts';
import { sourceOf, type InputSource } from '../kernel/inputSource.ts';
import type { Store } from '../kernel/store.ts';

export type InlineEditReason = 'edit-key' | 'type' | 'double-click' | 'enter-key' | 'escape-key' | 'focus-out' | 'tab-key' | 'imperative';

/** What the state key holds while an id is being edited. */
export interface InlineEditing {
  id: string;
  /** The text in the field now. */
  draft: string;
  /** The value when editing started. */
  initial: string;
  /** Whether editing started by typing a character (the caret goes to the end instead of selecting). */
  typed: boolean;
}

export interface InlineEditCommitDetails {
  reason: InlineEditReason;
  source: InputSource;
  event?: Event;
}

export interface InlineEditOptions<S extends object> {
  /** The state key that holds `InlineEditing | null`. */
  key: keyof S & string;
  /** The text an id shows now. */
  value: (id: string) => string;
  /** Saves the text. Return false to refuse it (invalid): Enter keeps editing, leaving puts the value back. */
  commit: (id: string, text: string, details: InlineEditCommitDetails) => boolean | void;
  disabled?: (id: string) => boolean;
  /** Trims the text before saving. Defaults to true (ACC's RenameDialog). */
  trim?: boolean;
  /** Whether an empty text is refused. Defaults to true (ACC's RenameDialog disables Save when empty). */
  rejectEmpty?: boolean;
  /** Whether an unchanged text ends without calling `commit`. Defaults to true. */
  skipUnchanged?: boolean;
  /** Ms before the field takes focus and selects (ACC's RenameDialog waits 60 ms for its dialog). Defaults to 0. */
  focusDelay?: number;
  /** Where focus goes when the element editing started from is gone: an element id. */
  fallback?: string;
  /** Hears the end of an edit, saved or not. */
  onEnd?: (id: string, details: { saved: boolean; reason: InlineEditReason }) => void;
}

export interface InlineEdit<S extends object> {
  editing(state: S): InlineEditing | null;
  /** Starts editing. `text` replaces the value (typing a character does). Returns whether it started. */
  start(id: string, init?: { reason?: InlineEditReason; event?: Event; text?: string }): boolean;
  /** A key where the value shows: Enter or F2 start with the text, a printable character starts over with it. */
  keydown(event: KeyboardEvent, id: string): boolean;
  dblclick(event: MouseEvent, id: string): boolean;
  /** Fills, focuses and selects the field once it renders. Return its cleanup from the field's `bind`. */
  bindInput(el: HTMLInputElement | HTMLTextAreaElement): () => void;
  /** Call on the field's `input` event. */
  input(event: Event): void;
  /**
   * A key in the field: Enter saves (Shift+Enter is a new line in a textarea), Tab saves and reports `tab` so a
   * grid moves on, Escape puts the value back without closing a popup around it. Ignored while an IME composes.
   */
  inputKeydown(event: KeyboardEvent): 'saved' | 'kept' | 'canceled' | 'tab' | undefined;
  /** Call on the field's `focusout`: saves, or puts the value back when the text is refused. */
  blur(event?: Event): void;
  /** Saves the draft and ends. Returns whether it ended (false: refused, still editing). */
  end(reason?: InlineEditReason, event?: Event): boolean;
  cancel(event?: Event): void;
}

/** ACC's RenameDialog field: trimmed, never empty, unchanged closes, and focus plus select after 60 ms. */
export const ACC_RENAME = { trim: true, rejectEmpty: true, skipUnchanged: true, focusDelay: 60 } as const;

const FOCUSABLE = 'button, a[href], input, select, textarea, [tabindex]:not([tabindex="-1"]), [role="gridcell"], [role="row"], [role="option"], [role="treeitem"]';

/**
 * Edits a value where it shows: a title, a cell, a file name. Enter or F2 start with the text selected, a printable
 * character starts over with it (a spreadsheet); Enter, Tab or leaving saves; Escape puts it back and stops there,
 * so a popup around stays open. Focus goes back where editing started, or the focusable element around the field,
 * or `fallback`, when that element is gone. Every key path ignores IME composition.
 */
export function createInlineEdit<S extends object>(context: { store: Store<S>; onDestroy(cleanup: () => void): void }, options: InlineEditOptions<S>): InlineEdit<S> {
  const { store } = context;
  const stateKey = options.key;
  let field: HTMLInputElement | HTMLTextAreaElement | null = null;
  let origin: HTMLElement | null = null;
  let holder: HTMLElement | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let ending = false;

  const current = () => (store.get()[stateKey] as InlineEditing | null | undefined) ?? null;
  const write = (value: InlineEditing | null) => store.set({ [stateKey]: value } as unknown as Partial<S>);

  function restoreFocus(doc: Document) {
    const from = { origin, holder };
    origin = null;
    holder = null;
    const left = field;
    // The element editing started from may re-render as a new element (a name button swapped for the field):
    // look again after the render, by the fallback id too.
    const attempt = () => {
      const active = doc.activeElement;
      // Code that moved focus on (a grid after Tab) keeps its place.
      if (active && active !== doc.body && active.isConnected && active !== left) return true;
      const back = [from.origin, from.holder, options.fallback ? doc.getElementById(options.fallback) : null].find((el): el is HTMLElement => canFocus(el));
      if (!back) return false;
      focusElement(back);
      return true;
    };
    queueMicrotask(() => {
      if (!attempt()) setTimeout(attempt, 0);
    });
  }

  function finish(saved: boolean, reason: InlineEditReason) {
    const editing = current();
    if (!editing) return;
    const doc = field?.ownerDocument ?? (typeof document === 'undefined' ? null : document);
    clearTimeout(timer);
    write(null);
    if (doc) restoreFocus(doc);
    options.onEnd?.(editing.id, { saved, reason });
  }

  function end(reason: InlineEditReason = 'imperative', event?: Event): boolean {
    const editing = current();
    if (!editing || ending) return false;
    const raw = field?.value ?? editing.draft;
    const text = (options.trim ?? true) ? raw.trim() : raw;
    if ((options.rejectEmpty ?? true) && text === '') return false;
    if ((options.skipUnchanged ?? true) && text === options.value(editing.id)) {
      finish(false, reason);
      return true;
    }
    ending = true;
    try {
      const result = options.commit(editing.id, text, { reason, source: event ? sourceOf(event) : 'programmatic', event });
      if (result === false) return false;
    } finally {
      ending = false;
    }
    finish(true, reason);
    return true;
  }

  function cancel(reason: InlineEditReason = 'escape-key') {
    finish(false, reason);
  }

  context.onDestroy(() => {
    clearTimeout(timer);
    field = null;
    origin = null;
    holder = null;
  });

  const api: InlineEdit<S> = {
    editing: (state) => (state[stateKey] as InlineEditing | null | undefined) ?? null,
    start(id, init = {}) {
      if (options.disabled?.(id) || current()?.id === id) return false;
      const active = typeof document === 'undefined' ? null : document.activeElement;
      origin = active instanceof HTMLElement && active !== active.ownerDocument.body ? active : null;
      const initial = options.value(id);
      write({ id, initial, draft: init.text ?? initial, typed: init.text !== undefined });
      return true;
    },
    keydown(event, id) {
      if (event.defaultPrevented || isComposing(event) || current() || event.ctrlKey || event.metaKey || event.altKey) return false;
      if (event.key === 'Enter' || event.key === 'F2') {
        event.preventDefault();
        return api.start(id, { reason: 'edit-key', event });
      }
      if (typeof event.key === 'string' && [...event.key].length === 1 && event.key !== ' ') {
        event.preventDefault();
        return api.start(id, { reason: 'type', event, text: event.key });
      }
      return false;
    },
    dblclick(event, id) {
      return api.start(id, { reason: 'double-click', event });
    },
    bindInput(el) {
      field = el;
      holder = el.parentElement?.closest<HTMLElement>(FOCUSABLE) ?? null;
      const editing = current();
      if (editing) el.value = editing.draft;
      const place = () => {
        if (field !== el || !el.isConnected) return;
        focusElement(el);
        if (editing?.typed) el.setSelectionRange(el.value.length, el.value.length);
        else el.select();
      };
      const delay = options.focusDelay ?? 0;
      if (delay > 0) timer = setTimeout(place, delay);
      else place();
      return () => {
        clearTimeout(timer);
        if (field === el) field = null;
      };
    },
    input(event) {
      const editing = current();
      const target = event.target as HTMLInputElement | null;
      if (editing && target && typeof target.value === 'string' && target.value !== editing.draft) write({ ...editing, draft: target.value });
    },
    inputKeydown(event) {
      if (isComposing(event) || !current()) return undefined;
      if (event.key === 'Enter' && !(event.shiftKey && event.target instanceof HTMLTextAreaElement)) {
        event.preventDefault();
        return end('enter-key', event) ? 'saved' : 'kept';
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        // A popup or dialog around the field would close on the same press.
        event.stopPropagation();
        cancel('escape-key');
        return 'canceled';
      }
      if (event.key === 'Tab') {
        event.preventDefault();
        if (!end('tab-key', event)) cancel('tab-key');
        return 'tab';
      }
      return undefined;
    },
    blur(event) {
      if (!current()) return;
      if (!end('focus-out', event)) cancel('focus-out');
    },
    end,
    cancel: () => cancel('imperative'),
  };
  return api;
}

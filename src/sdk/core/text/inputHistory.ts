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

// Earlier entries brought back with the arrow keys, as in a terminal or a chat box: ArrowUp shows the previous
// entry, ArrowDown the next, and ArrowDown past the newest brings back the draft. Edits to a recalled entry last
// until a send (`push` or `reset`); entries that change while the person browses keep the shown entry, the edits
// and the unsent draft. The caller either passes its own `entries` (a thread's messages) or lets the
// history keep a log, fed by `push(value)` after each send, optionally saved in localStorage. The arrows reach the
// history only at the caret's edge (the first or last visual row of a textarea), never while an input method is
// composing, a popup is open on the field, text is selected, or a modifier is held.

import { sdkTextHistoryDraft, sdkTextHistoryRecalled } from '../../../copy/sdkText.ts';
import { announce } from '../kernel/announce.ts';
import { createDetails, type ChangeDetails } from '../kernel/change.ts';
import { isComposing } from '../kernel/events.ts';
import { messagesOf } from '../kernel/messages.ts';

export type HistoryDirection = 'up' | 'down';

/** What `write` receives besides the value. `cancel()` (or returning false) keeps the field as it is. */
export interface InputHistoryDetails extends ChangeDetails<'input-history'> {
  direction: HistoryDirection;
  /** The position shown after the step: 0 is the oldest entry, `count` is the draft. */
  index: number;
  count: number;
  /** Whether the step brings back the draft. */
  draft: boolean;
}

export type InputHistoryMessages = {
  recalled: (position: { position: number; count: number }) => string;
  draft: () => string;
};

/**
 * When the arrows may reach the history. `edge` (default): whenever the caret can't move further that way.
 * `unedited`: only while the field is empty or shows a recalled entry unchanged, so a draft is never replaced by an
 * arrow press (the chat composer's safer choice).
 */
export type HistoryRecall = 'edge' | 'unedited';

export interface InputHistoryPersist<T> {
  /** The localStorage key, like `acc.composer.history`. */
  key: string;
  /** Defaults to `localStorage`; a storage that throws (private mode) falls back to memory. */
  storage?: () => Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null | undefined;
  /** Follows writes from other tabs (`storage` events). Defaults to false. */
  sync?: boolean;
  /** Reads one stored entry; return undefined to drop it. Defaults to keeping strings. */
  parse?: (raw: unknown) => T | undefined;
}

export interface InputHistoryOptions<T = string> {
  /** The earlier entries, oldest first (a thread's messages). Omit it to let the history keep its own log. */
  entries?: () => readonly T[] | undefined;
  /** The value the field shows now. */
  read: () => T;
  /** Shows a value as if the person typed it. Return false (or cancel the details) to refuse the step. */
  write: (value: T, details: InputHistoryDetails) => boolean | void;
  /** Whether the caret can't move further in `direction`. Defaults to the text field rule described above. */
  atEdge?: (direction: HistoryDirection, event: KeyboardEvent) => boolean;
  recall?: HistoryRecall;
  /** A key per entry (a message id): entries rebuilt from the same messages keep their place and their edits. */
  keyOf?: (entry: T) => string;
  /** Own log only: the most entries kept. Defaults to 50. */
  limit?: number;
  /** Own log only: drop an equal earlier entry (`all`, default), only the newest (`consecutive`), or none. */
  dedupe?: 'all' | 'consecutive' | 'none';
  /** Values never logged. Defaults to blank strings. */
  isEmpty?: (value: T) => boolean;
  /** Own log only: keep it across reloads. */
  persist?: InputHistoryPersist<T>;
  /** Reads the position out after each step ("Earlier message 2 of 5"). Defaults to false. */
  announce?: boolean;
  messages?: Partial<InputHistoryMessages>;
  /** Speaks a message; defaults to the SDK's polite live region. */
  speak?: (message: string) => void;
}

export interface InputHistory<T = string> {
  /** Handles ArrowUp and ArrowDown on the field. Returns whether it brought back a value (and prevented the key). */
  keydown(event: KeyboardEvent): boolean;
  /** Steps without a key (a button, an agent). Returns whether it moved. */
  step(direction: HistoryDirection, event?: Event): boolean;
  /** Records a sent value in the own log (blank values skipped) and starts again from the newest. */
  push(value: T): void;
  /** Starts again from the newest entry and forgets edits to recalled entries. */
  reset(): void;
  /** Forgets the own log, and its stored copy. */
  clear(): void;
  /** The entries, oldest first. */
  entries(): readonly T[];
  position(): { index: number; count: number; draft: boolean };
  /** Removes the cross-tab listener and drops pending caret work. */
  destroy(): void;
}

type TextField = HTMLInputElement | HTMLTextAreaElement;

const RECALLABLE_TYPES = new Set(['text', 'search', 'url', 'tel', '']);
const isTextField = (target: unknown): target is TextField => {
  const name = (target as Element | null)?.localName;
  return name === 'input' || name === 'textarea';
};
const fieldOf = (event: Event | undefined): TextField | undefined => (isTextField(event?.target) ? (event.target as TextField) : undefined);

const MIRRORED = [
  'boxSizing',
  'fontFamily',
  'fontSize',
  'fontStyle',
  'fontWeight',
  'fontVariationSettings',
  'fontStretch',
  'letterSpacing',
  'lineHeight',
  'paddingTop',
  'paddingRight',
  'paddingBottom',
  'paddingLeft',
  'textIndent',
  'textTransform',
  'wordSpacing',
  'tabSize',
  'direction',
] as const;

/**
 * Whether a textarea's caret sits on its first (`up`) or last (`down`) visual row: a long line wraps, so only its
 * first or last row is the edge. Measured in a hidden mirror that holds the field's text as one text node, so it
 * wraps exactly as the field does: each character's row is read from a range over it, and nothing is added to the
 * text (an added marker or trailing character could wrap by itself). The caret is on a row when the characters on
 * both sides of it are; at a soft wrap the caret may show at the end of one row or the start of the next, and the
 * page can't tell which, so it counts as on neither edge and the arrow moves the caret first. A newline beside the
 * caret settles its row. True without layout (jsdom), so the keys still work there.
 */
function caretOnEdgeRow(field: HTMLTextAreaElement, caret: number, direction: HistoryDirection): boolean {
  const doc = field.ownerDocument;
  const style = doc.defaultView?.getComputedStyle?.(field);
  const { value } = field;
  if (!style || !doc.body || field.clientWidth === 0 || !value) return true;
  const mirror = doc.createElement('div');
  for (const name of MIRRORED) mirror.style[name] = style[name];
  Object.assign(mirror.style, {
    position: 'absolute',
    visibility: 'hidden',
    top: '0',
    left: '-9999px',
    width: `${field.clientWidth}px`,
    boxSizing: 'border-box',
    whiteSpace: 'pre-wrap',
    overflowWrap: 'break-word',
    border: '0',
  });
  const text = doc.createTextNode(value);
  mirror.append(text);
  doc.body.append(mirror);
  try {
    const boxOf = (index: number) => {
      const range = doc.createRange();
      range.setStart(text, index);
      range.setEnd(text, index + 1);
      const box = typeof range.getBoundingClientRect === 'function' ? range.getBoundingClientRect() : null;
      return box && (box.width > 0 || box.height > 0) ? box : null;
    };
    const edge = boxOf(direction === 'up' ? 0 : value.length - 1);
    if (!edge) return true;
    const slack = Math.max(1, edge.height / 2);
    const onEdgeRow = (index: number) => {
      if (index < 0 || index >= value.length || value[index] === '\n') return true;
      const box = boxOf(index);
      return !box || Math.abs(box.top - edge.top) < slack;
    };
    return onEdgeRow(caret - 1) && onEdgeRow(caret);
  } finally {
    mirror.remove();
  }
}

/** The default edge rule: a text-like input is always at its edge; a textarea at its first or last visual row. */
export function atTextEdge(direction: HistoryDirection, event: KeyboardEvent): boolean {
  const field = fieldOf(event);
  if (!field) return true;
  const start = field.selectionStart ?? 0;
  const end = field.selectionEnd ?? start;
  if (start !== end) return false;
  if (field.localName === 'input') return RECALLABLE_TYPES.has((field as HTMLInputElement).type);
  const { value } = field;
  const edge = direction === 'up' ? 0 : value.length;
  if (start === edge) return true;
  const between = direction === 'up' ? value.slice(0, start) : value.slice(start);
  if (between.includes('\n')) return false;
  return caretOnEdgeRow(field as HTMLTextAreaElement, start, direction);
}

const defaultStorage = () => {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
};

const sameList = <T>(a: readonly T[], b: readonly T[]) => a.length === b.length && a.every((entry, index) => Object.is(entry, b[index]));

/** Steps through earlier entries with the arrow keys. See the module comment for the rules. */
export function createInputHistory<T = string>(options: InputHistoryOptions<T>): InputHistory<T> {
  // Every option is read when it is used, so a caller that passes a live view (the React hook) can change any of them
  // after creation: a new limit or dedupe rule applies to the next push, a new persist key reads that key's log.
  const limitOf = () => Math.max(1, options.limit ?? 50);
  const isEmpty = (value: T) => (options.isEmpty ? options.isEmpty(value) : typeof value === 'string' ? value.trim() === '' : value == null);
  const messagesNow = () => messagesOf<InputHistoryMessages>({ recalled: sdkTextHistoryRecalled, draft: sdkTextHistoryDraft }, options.messages);
  const speak = (message: string) => (options.speak ? options.speak(message) : announce(message));
  const storage = () => (options.persist?.storage ?? defaultStorage)();
  const parse = (raw: unknown): T | undefined => (options.persist?.parse ? options.persist.parse(raw) : typeof raw === 'string' ? (raw as T) : undefined);
  const same = (a: T, b: T) => (options.keyOf ? options.keyOf(a) === options.keyOf(b) : Object.is(a, b));

  let log: T[] | null = null;
  // The persist key the own log was loaded from (null: not persisted), so a new key loads its own log.
  let logKey: string | null = null;
  let seen: T[] = [];
  // The index shown, where `seen.length` is the draft.
  let at = 0;
  // Values the person typed over, by index (`seen.length` holds the draft while browsing).
  const edits = new Map<number, T>();
  // A recalled entry still in the field after the entries dropped it, while the position is back on the draft.
  let orphan: { value: T } | null = null;
  let destroyed = false;
  let unsync: (() => void) | undefined;

  function load(): T[] {
    const persist = options.persist;
    if (!persist) return [];
    try {
      const raw = storage()?.getItem(persist.key);
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(parsed)) return [];
      return parsed.map((entry) => parse(entry)).filter((entry): entry is T => entry !== undefined).slice(-limitOf());
    } catch {
      return [];
    }
  }

  function save() {
    const persist = options.persist;
    if (!persist || !log) return;
    try {
      storage()?.setItem(persist.key, JSON.stringify(log));
    } catch {
      // Private mode or a full quota: the log lives on in memory.
    }
  }

  // Follows other tabs' writes while `persist.sync` is on, under the key in use when the event arrives.
  function watchStorage() {
    const wanted = !destroyed && !!options.persist?.sync && typeof window !== 'undefined';
    if (wanted === !!unsync) return;
    if (!wanted) {
      unsync?.();
      unsync = undefined;
      return;
    }
    const onStorage = (event: StorageEvent) => {
      const persist = options.persist;
      if (persist?.sync && event.key === persist.key) {
        log = load();
        logKey = persist.key;
      }
    };
    window.addEventListener('storage', onStorage);
    unsync = () => window.removeEventListener('storage', onStorage);
  }

  function ownLog(): T[] {
    watchStorage();
    const key = options.persist?.key ?? null;
    if (log === null || key !== logKey) {
      log = load();
      logKey = key;
    }
    return log;
  }
  const current = (): readonly T[] => (options.entries ? (options.entries() ?? []) : ownLog());

  function reset() {
    seen = [...current()];
    at = seen.length;
    edits.clear();
    orphan = null;
  }

  // The entries changed under the history (a send, a new message, another tab). Keep the shown entry, the edits and
  // the unsent draft: by key with `keyOf`, else by the shift that keeps the shown entry equal (an entry appended keeps
  // it in place, a trimmed front moves it down). A shown entry that is gone leaves the field as it is: the draft
  // stays the draft, and the next step never writes the shown text over it.
  function refresh() {
    const next = current();
    if (sameList(next, seen)) return;
    const typing = edits.has(seen.length);
    const draft = edits.get(seen.length);
    const old = seen;
    const oldAt = at;
    const editsBefore = [...edits];
    const keyOf = options.keyOf;
    seen = [...next];
    edits.clear();
    orphan = null;
    let moved: (index: number) => number;
    if (keyOf) {
      const byKey = new Map<string, number>();
      seen.forEach((entry, index) => byKey.set(keyOf(entry), index));
      moved = (index) => byKey.get(keyOf(old[index] as T)) ?? -1;
    } else {
      const same = (index: number, shift: number) => index + shift >= 0 && index + shift < seen.length && Object.is(seen[index + shift], old[index]);
      let shift = 0;
      if (oldAt < old.length && !same(oldAt, 0)) {
        // The nearest shift that brings the shown entry back, looking at the newest first.
        let found: number | null = null;
        for (let index = seen.length - 1; index >= 0 && found === null; index -= 1) if (Object.is(seen[index], old[oldAt])) found = index - oldAt;
        shift = found ?? 0;
      }
      moved = (index) => (same(index, shift) ? index + shift : -1);
    }
    for (const [index, value] of editsBefore) {
      const to = index < old.length ? moved(index) : -1;
      if (to !== -1) edits.set(to, value);
    }
    if (typing) edits.set(seen.length, draft as T);
    if (oldAt < old.length) {
      const to = moved(oldAt);
      if (to !== -1) {
        at = to;
        return;
      }
      // The shown entry is gone: the field keeps its text, which is not the draft.
      orphan = { value: old[oldAt] as T };
    }
    at = seen.length;
  }

  const shownAt = (index: number): T => (edits.has(index) ? (edits.get(index) as T) : (seen[index] as T));

  function caretToEnd(event: Event | undefined) {
    const field = fieldOf(event);
    if (!field) return;
    const place = () => {
      if (destroyed || field.ownerDocument.activeElement !== field) return;
      const end = field.value.length;
      try {
        field.setSelectionRange(end, end);
      } catch {
        // Fields without a selection API (number, email) keep the browser's caret.
      }
    };
    place();
    // A framework that writes the value on its next render moves the caret again; put it back at the end.
    queueMicrotask(place);
  }

  function step(direction: HistoryDirection, event?: Event): boolean {
    if (destroyed) return false;
    refresh();
    const next = at + (direction === 'up' ? -1 : 1);
    if (next < 0 || next > seen.length) return false;
    const typed = options.read();
    const details: InputHistoryDetails = Object.assign(createDetails<'input-history'>({ reason: 'input-history', event }), {
      direction,
      index: next,
      count: seen.length,
      draft: next === seen.length,
    });
    if (options.write(shownAt(next), details) === false || details.canceled) return false;
    // Remember what was typed over, unless it is the entry unchanged, or a dropped entry still shown over the draft.
    if (at < seen.length && Object.is(typed, seen[at])) edits.delete(at);
    else if (!(orphan && at === seen.length && Object.is(typed, orphan.value))) edits.set(at, typed);
    orphan = null;
    at = next;
    caretToEnd(event);
    if (options.announce) {
      const messages = messagesNow();
      speak(at === seen.length ? messages.draft() : messages.recalled({ position: at + 1, count: seen.length }));
    }
    return true;
  }

  function unedited(): boolean {
    const value = options.read();
    if (isEmpty(value)) return true;
    if (orphan && at === seen.length && Object.is(value, orphan.value)) return true;
    return at < seen.length && Object.is(value, shownAt(at));
  }

  watchStorage();

  reset();

  return {
    keydown(event) {
      const direction = event.key === 'ArrowUp' ? 'up' : event.key === 'ArrowDown' ? 'down' : null;
      if (!direction || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return false;
      if (isComposing(event)) return false;
      const field = event.target as HTMLElement | null;
      if (field && isTextField(field) && (field.readOnly || field.disabled)) return false;
      // Arrows belong to a popup open on the field (a combobox, a mention menu; a textarea marks it with data-open).
      if (field?.getAttribute?.('aria-expanded') === 'true' || field?.hasAttribute?.('data-open')) return false;
      refresh();
      if ((options.recall ?? 'edge') === 'unedited' && !unedited()) return false;
      if (!(options.atEdge ?? atTextEdge)(direction, event)) return false;
      if (!step(direction, event)) return false;
      event.preventDefault();
      return true;
    },
    step,
    push(value) {
      if (!options.entries && !isEmpty(value)) {
        const list = ownLog();
        const dedupe = options.dedupe ?? 'all';
        const limit = limitOf();
        if (dedupe === 'all') {
          for (let index = list.length - 1; index >= 0; index--) if (same(list[index] as T, value)) list.splice(index, 1);
        }
        const newest = list[list.length - 1];
        if (!(dedupe === 'consecutive' && newest !== undefined && same(newest, value))) list.push(value);
        while (list.length > limit) list.shift();
        // A new array, so `refresh` and `entries()` callers see the change.
        log = [...list];
        save();
      }
      reset();
    },
    reset,
    clear() {
      log = [];
      const persist = options.persist;
      logKey = persist?.key ?? null;
      if (persist) {
        try {
          storage()?.removeItem(persist.key);
        } catch {
          // Nothing stored to forget.
        }
      }
      reset();
    },
    entries: () => [...current()],
    position() {
      refresh();
      return { index: at, count: seen.length, draft: at === seen.length };
    },
    destroy() {
      destroyed = true;
      unsync?.();
      unsync = undefined;
    },
  };
}

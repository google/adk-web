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

// A page's change history: it hears changes through the change bus (`observe`), and puts values back through the same
// `change` each owner made them with, so `on<Key>Change`, `cancel()` and controlled values all apply to an undo. It
// wires to no control. A change made after stepping back drops the entries after it, like undo in an editor.

import {
  SDK_HISTORY_NONE,
  SDK_HISTORY_WHO,
  sdkHistoryEntry,
  sdkHistoryRedone,
  sdkHistoryUndone,
} from '../../../copy/sdkHistory.ts';
import { announce } from '../kernel/announce.ts';
import { sourceOf, type InputSource } from '../kernel/inputSource.ts';
import { messagesOf } from '../kernel/messages.ts';
import { elementOf, withinOf, type ObserveOptions } from '../observe/observe.ts';
import { idPart } from '../kernel/attrs.ts';
import { listen, nameOf, type HeardExtras, type ObservedChange } from '../observe/registry.ts';

/** One change in the history. */
export interface HistoryEntry {
  id: string;
  /** The component's ref, as `observe` reports it, or the ref `record` was given. */
  ref: string;
  label: string;
  key: string;
  value: unknown;
  /** The value before, which stepping back over the entry restores. */
  previous: unknown;
  /** Who made it: `agent`, or how a person did, like `mouse` or `keyboard`. */
  source: InputSource;
  reason: string;
  /** When it was made, in ms since the epoch. */
  at: number;
  /** The value in words, when `record` was given them (item labels rather than keys). */
  valueText?: string;
  /** Reverted by `undoSource`, and left out of the page's state. */
  reverted?: boolean;
  /** A private value (`"[redacted]"`): stepping over it never puts it back, and reports it as not put back. */
  redacted?: boolean;
}

export type HistoryMessages = {
  entry: typeof sdkHistoryEntry;
  undone: typeof sdkHistoryUndone;
  redone: typeof sdkHistoryRedone;
};

const DEFAULT_MESSAGES: HistoryMessages = { entry: sdkHistoryEntry, undone: sdkHistoryUndone, redone: sdkHistoryRedone };

/** The keys a history records by default: values, checks, presses, selections and orders. Not `open` or highlights. */
export const HISTORY_KEYS: readonly string[] = ['value', 'checked', 'pressed', 'selected', 'order'];

/** How close two changes of one control must come to fold into one entry, in ms. */
export const HISTORY_COALESCE_MS = 1000;

export interface HistoryOptions {
  /** Hears only components inside this element, like one panel. Defaults to the whole page. */
  within?: ObserveOptions['within'];
  /** Keys worth an entry. Defaults to `HISTORY_KEYS`. */
  keys?: readonly string[];
  /**
   * Folds a run of changes on one control (a drag's steps, key presses) made within this many ms into one entry.
   * `true` is `HISTORY_COALESCE_MS`, `false` records every change. A press on an item never folds. Defaults to true.
   */
  coalesce?: boolean | number;
  /** How many entries are kept; the oldest go first. Defaults to 100. */
  limit?: number;
  /** Announces what Undo and Redo did in the SDK's live region. Defaults to true. */
  announce?: boolean;
  messages?: Partial<HistoryMessages>;
  /**
   * A heard change's value in words. Defaults to the names of the items its keys pick (an option's text for a listbox
   * selection, read from the SDK's `<id>-<part>-<key>` item ids), else the value itself.
   */
  valueText?: (change: ObservedChange) => string | undefined;
}

/** What `record` takes: a change to state that no SDK owner holds (a list's order in the app's own state). */
export interface RecordInit {
  ref: string;
  label: string;
  key?: string;
  value: unknown;
  previous: unknown;
  /** The value in words, for `describeEntry`. */
  valueText?: string;
  reason?: string;
  source?: InputSource;
  event?: Event;
}

/** Puts a recorded value back. Return false when it did not go back. */
export type Restore = (value: unknown, details: { source: InputSource; reason: string }) => boolean | void;

export interface History {
  /** Every entry, oldest first. */
  entries(): readonly HistoryEntry[];
  /** How many entries are applied: `entries().length` is now, 0 is the start. */
  position(): number;
  canUndo(): boolean;
  canRedo(): boolean;
  /** Steps back over one entry. Returns the entries it could not put back. Pass the press's event for its source. */
  undo(event?: Event): HistoryEntry[];
  /** Steps forward over one entry. */
  redo(event?: Event): HistoryEntry[];
  /** Puts the page back to how it was after `to` entries, or forward again. */
  seek(to: number, event?: Event): HistoryEntry[];
  /** Reverts every applied change one source made (`agent`), keeps the rest, and returns the ones it could not. */
  undoSource(source: InputSource, event?: Event): HistoryEntry[];
  /** Records a change to app state the bus does not hear, with how to put a value back. Ignored while restoring it. */
  record(change: RecordInit, restore: Restore): HistoryEntry | undefined;
  /** Hears the entries or the position change. */
  subscribe(listener: () => void): () => void;
  /** Forgets every entry, keeping the page as it is. */
  clear(): void;
  /** Stops recording. */
  destroy(): void;
}

const idOf = (entry: { ref: string; key: string }) => `${entry.ref}:${entry.key}`;
const ITEM = '[role="option"], [role="tab"], [role="radio"], [role="treeitem"], [role="menuitemradio"], [role="menuitemcheckbox"], [role="row"], [role="gridcell"]';

// The names of the items a value's keys pick, from the SDK's item ids (`<instance>-<part>-<idPart(key)>`).
function itemNames(change: ObservedChange): string | undefined {
  const keys = typeof change.value === 'string' ? [change.value] : Array.isArray(change.value) ? change.value : null;
  const root = elementOf(change.ref);
  if (!keys || !keys.length || !root || keys.some((key) => typeof key !== 'string')) return undefined;
  const items = [...root.querySelectorAll(ITEM)];
  const names: string[] = [];
  for (const key of keys as string[]) {
    const item = items.find((el) => el.id.endsWith(`-${idPart(key)}`));
    const name = item && nameOf(item);
    if (!name) return undefined;
    names.push(name);
  }
  return names.join(', ');
}
const NEVER_FOLD = new Set(['item-press', 'imperative', 'trigger-press', 'select-all', 'clear']);

const round = (value: number) => Math.round(value * 100) / 100;
const show = (value: unknown): string => {
  if (value === null || value === undefined || value === '') return SDK_HISTORY_NONE;
  if (Array.isArray(value)) return value.length ? value.map(show).join(', ') : SDK_HISTORY_NONE;
  if (typeof value === 'number') return String(round(value));
  if (typeof value === 'object') return JSON.stringify(value).replace(/"/g, '');
  return String(value);
};

/** A history entry in words, like "Agent set Region to Frankfurt". */
export function describeEntry(entry: HistoryEntry, messages?: Partial<HistoryMessages>): string {
  const words = messagesOf(DEFAULT_MESSAGES, messages);
  const who = entry.source === 'agent' ? SDK_HISTORY_WHO.agent : SDK_HISTORY_WHO.person;
  return words.entry({ who, label: entry.label, value: entry.valueText ?? show(entry.value) });
}

// A key's value after the first `position` entries, skipping reverted ones.
function valueAt(entries: readonly HistoryEntry[], position: number, id: string): { value: unknown; text?: string } {
  let value: unknown;
  let text: string | undefined;
  let seen = false;
  for (const [index, entry] of entries.entries()) {
    if (idOf(entry) !== id) continue;
    if (!seen) value = entry.previous;
    seen = true;
    if (index >= position) break;
    if (!entry.reverted) {
      value = entry.value;
      text = entry.valueText;
    }
  }
  return { value, text };
}

/**
 * Starts recording the page's changes and returns the history: `undo` and `redo` step over one entry, `seek(n)` puts
 * the page back to how it was after `n` entries, `undoSource('agent')` reverts what an agent did. Values go back through
 * each owner's own `change`, so a controlled owner hears `on<Key>Change` with reason `history`. For app state the bus
 * does not hear, call `record` with a restore function.
 *
 * ```ts
 * const history = createHistory({ within: () => panel });
 * history.subscribe(() => render(history.entries(), history.position()));
 * history.undo();
 * ```
 */
export function createHistory(options: HistoryOptions = {}): History {
  const keys = () => options.keys ?? HISTORY_KEYS;
  const foldWindow = () => (options.coalesce === false ? 0 : typeof options.coalesce === 'number' ? options.coalesce : HISTORY_COALESCE_MS);
  const limit = () => Math.max(1, options.limit ?? 100);
  const messages = () => messagesOf(DEFAULT_MESSAGES, options.messages);

  let entries: HistoryEntry[] = [];
  let position = 0;
  let count = 0;
  // How to put a value back, per `ref:key`: the owner's own `change`, or the restore `record` was given.
  const restorers = new Map<string, Restore>();
  // Whether a restore runs now: every change it causes, its own writes and any `onValueChange` cascade, makes no entry
  // (review XH-07: a cascade used to land as a new entry and drop the redo tail).
  let restoring = false;
  const listeners = new Set<() => void>();
  const update = (next: HistoryEntry[], at: number) => {
    entries = next;
    position = at;
    for (const listener of [...listeners]) listener();
  };

  const add = (entry: HistoryEntry) => {
    // A change made from the past drops the future it replaces.
    const kept = entries.slice(0, position);
    const last = kept[kept.length - 1];
    const window = foldWindow();
    if (
      window > 0 &&
      last &&
      !last.reverted &&
      idOf(last) === idOf(entry) &&
      last.source === entry.source &&
      last.reason === entry.reason &&
      !NEVER_FOLD.has(entry.reason) &&
      entry.at - last.at <= window
    ) {
      const merged = { ...last, value: entry.value, valueText: entry.valueText, at: entry.at };
      update([...kept.slice(0, -1), merged], kept.length);
      return merged;
    }
    let next = [...kept, entry];
    let at = next.length;
    const over = next.length - limit();
    if (over > 0) {
      next = next.slice(over);
      at -= over;
    }
    update(next, at);
    return entry;
  };

  const heard = (change: ObservedChange, extras: HeardExtras) => {
    if (change.kind !== 'change' || !keys().includes(change.key)) return;
    const id = idOf(change);
    if (restoring) return;
    const { rewrite, owner } = extras;
    if (options.within) {
      const root = withinOf(options.within);
      const el = elementOf(change.ref);
      if (!root || !el || !root.contains(el)) return;
    }
    if (rewrite) {
      // An owner already at the value counts as put back (`change` says false for the same value): undo moves on.
      const holds = (value: unknown) => {
        const store = owner as { get?: () => unknown };
        if (typeof store.get !== 'function') return false;
        const state = store.get();
        return !!state && typeof state === 'object' && Object.is((state as Record<string, unknown>)[change.key], value);
      };
      restorers.set(id, (value, details) => rewrite(value, { reason: details.reason, source: details.source }) || holds(value));
    }
    const entry: HistoryEntry = {
      id: `h${++count}`,
      ref: change.ref,
      // An owner with no name and no element reads by its key ("value"), never the generic "component".
      label: change.label ?? (change.component === 'component' ? change.key : change.component),
      key: change.key,
      value: change.value,
      previous: change.previous,
      source: change.source,
      reason: change.reason,
      at: Date.now(),
    };
    if (change.secret) entry.redacted = true;
    else {
      const text = options.valueText ? options.valueText(change) : itemNames(change);
      if (text !== undefined) entry.valueText = text;
    }
    add(entry);
  };
  // A drag that commits arrives settled, as one change.
  const stop = listen((change, extras) => heard(change, extras), false);

  // Puts each key back through its restorer; returns the keys that did not go back. A redacted key never does.
  const restore = (steps: { id: string; value: unknown }[], source: InputSource): Set<string> => {
    const redacted = new Set(entries.filter((entry) => entry.redacted).map(idOf));
    const failed = new Set<string>();
    const outer = restoring;
    restoring = true;
    try {
      for (const step of steps) {
        const put = restorers.get(step.id);
        let ok = false;
        if (put && !redacted.has(step.id)) {
          try {
            ok = put(step.value, { source, reason: 'history' }) !== false;
          } catch {
            ok = false;
          }
        }
        if (!ok) failed.add(step.id);
      }
    } finally {
      restoring = outer;
    }
    return failed;
  };

  const sourceFor = (event?: Event): InputSource => (event ? sourceOf(event) : 'programmatic');

  const seek = (to: number, event?: Event): HistoryEntry[] => {
    const target = Math.max(0, Math.min(entries.length, to));
    if (target === position) return [];
    const from = position;
    const touched = new Map<string, HistoryEntry>();
    // Back newest first, forward oldest first, so a control that depends on an earlier one goes back after it moved
    // (review XH-07). A key keeps the place of its first visit.
    const span = entries.slice(Math.min(target, from), Math.max(target, from));
    for (const entry of target < from ? span.reverse() : span) if (!touched.has(idOf(entry))) touched.set(idOf(entry), entry);
    const failed = restore(
      [...touched.keys()].map((id) => ({ id, value: valueAt(entries, target, id).value })),
      sourceFor(event),
    );
    // Nothing went back, so the page is still where it was.
    if (failed.size === touched.size) return [...touched.values()];
    update(entries, target);
    return [...touched.values()].filter((entry) => failed.has(idOf(entry)));
  };

  const say = (text: string) => {
    if (options.announce !== false) announce(text);
  };

  return {
    entries: () => entries,
    position: () => position,
    // An entry `undoSource` already reverted is no step, for the flags as for undo and redo (review XJ-09).
    canUndo: () => entries.slice(0, position).some((entry) => !entry.reverted),
    canRedo: () => entries.slice(position).some((entry) => !entry.reverted),
    undo(event) {
      if (position === 0) return [];
      // An entry `undoSource` already reverted is no step: undo goes on to the newest one still in effect (XH-07). When
      // none is, nothing changes and nothing is said (XJ-09).
      let to = position - 1;
      while (to > 0 && entries[to]!.reverted) to--;
      const entry = entries[to];
      if (!entry || entry.reverted) return [];
      const failed = seek(to, event);
      if (!failed.length) say(messages().undone(describeEntry(entry, options.messages)));
      return failed;
    },
    redo(event) {
      if (position >= entries.length) return [];
      let at = position;
      while (at < entries.length - 1 && entries[at]!.reverted) at++;
      const entry = entries[at];
      if (!entry || entry.reverted) return [];
      const failed = seek(at + 1, event);
      if (!failed.length) say(messages().redone(describeEntry(entry, options.messages)));
      return failed;
    },
    seek,
    undoSource(source, event) {
      const undone = new Set<HistoryEntry>();
      const values = new Map<string, unknown>();
      for (const entry of entries.slice(0, position)) {
        const id = idOf(entry);
        if (!values.has(id)) values.set(id, entry.previous);
        if (entry.reverted) continue;
        if (entry.source === source) undone.add(entry);
        else values.set(id, entry.value);
      }
      // Newest first, as `seek` goes back, so a control that depends on an earlier one goes back first (XJ-09).
      const touched = new Set([...undone].reverse().map(idOf));
      if (!touched.size) return [];
      const failed = restore(
        [...touched].map((id) => ({ id, value: values.get(id) })),
        sourceFor(event),
      );
      update(
        entries.map((entry) => (undone.has(entry) && !failed.has(idOf(entry)) ? { ...entry, reverted: true } : entry)),
        position,
      );
      return [...undone].filter((entry) => failed.has(idOf(entry)));
    },
    record(change, put) {
      const key = change.key ?? 'value';
      const id = idOf({ ref: change.ref, key });
      if (restoring) return undefined;
      restorers.set(id, put);
      const entry: HistoryEntry = {
        id: `h${++count}`,
        ref: change.ref,
        label: change.label,
        key,
        value: change.value,
        previous: change.previous,
        source: change.source ?? (change.event ? sourceOf(change.event) : 'programmatic'),
        reason: change.reason ?? 'imperative',
        at: Date.now(),
      };
      if (change.valueText !== undefined) entry.valueText = change.valueText;
      return add(entry);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    clear() {
      update([], 0);
    },
    destroy() {
      stop();
      listeners.clear();
      restorers.clear();
    },
  };
}

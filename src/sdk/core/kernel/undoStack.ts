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

export interface UndoStackOptions {
  /** How many entries are kept, the current one included. Defaults to 100. */
  limit?: number;
  /** Milliseconds of pause after which an edit of the same group starts a new entry. Defaults to 500. */
  groupDelay?: number;
}

export interface UndoStack<T> {
  /** Records the value after an edit. Edits of one `group` within `groupDelay` of each other join one entry. */
  record(value: T, options?: { group?: string; time?: number }): void;
  /** Ends the open group, so the next edit starts an entry (a caret jump, a blur). */
  seal(): void;
  /** Steps back and returns the value to show, or `undefined` at the first entry. Doesn't write any state. */
  undo(): T | undefined;
  /** Steps forward and returns the value to show, or `undefined` at the last entry. */
  redo(): T | undefined;
  canUndo(): boolean;
  canRedo(): boolean;
  /** The value of the current entry. */
  current(): T;
  /** Rewrites every entry, like a renamed item everywhere without an entry of its own. */
  map(update: (value: T) => T): void;
  /** Starts over from `value`, like after a controlled value arrives from outside. */
  reset(value: T): void;
}

/** Snapshots of a value you record, so you can undo and redo. Recording after an undo drops the redo branch. */
export function createUndoStack<T>(initial: T, options: UndoStackOptions = {}): UndoStack<T> {
  const limit = Math.max(1, options.limit ?? 100);
  const groupDelay = options.groupDelay ?? 500;
  let entries: T[] = [initial];
  let index = 0;
  let open: { group: string; at: number } | null = null;
  const clock = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

  return {
    record(value, { group, time = clock() } = {}) {
      entries = entries.slice(0, index + 1);
      if (group && open && open.group === group && time - open.at < groupDelay && index > 0) {
        entries[index] = value;
        open.at = time;
        return;
      }
      entries.push(value);
      if (entries.length > limit) entries.splice(0, entries.length - limit);
      index = entries.length - 1;
      open = group ? { group, at: time } : null;
    },
    seal() {
      open = null;
    },
    undo() {
      open = null;
      if (index === 0) return undefined;
      index--;
      return entries[index];
    },
    redo() {
      open = null;
      if (index >= entries.length - 1) return undefined;
      index++;
      return entries[index];
    },
    canUndo: () => index > 0,
    canRedo: () => index < entries.length - 1,
    current: () => entries[index] as T,
    map(update) {
      entries = entries.map(update);
    },
    reset(value) {
      entries = [value];
      index = 0;
      open = null;
    },
  };
}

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
 * Session-scoped "done" state for the Needs attention todo list.
 *
 * Checking off an item folds the row away and remembers its key in
 * `sessionStorage` under `acc.attention.done` so navigating to the fix
 * page and coming back keeps the row ticked off.
 */
import { useMemo } from 'react';
import { createStoredState } from '../storage/index.ts';

export const DONE_STORAGE_KEY = 'acc.attention.done';

const EMPTY_KEYS: readonly string[] = [];

const parseKeys = (raw: string): readonly string[] => {
  const parsed: unknown = JSON.parse(raw);
  return Array.isArray(parsed)
    ? parsed.filter((x): x is string => typeof x === 'string')
    : EMPTY_KEYS;
};

const doneKeysStore = createStoredState<readonly string[]>({
  key: DONE_STORAGE_KEY,
  defaultValue: EMPTY_KEYS,
  storage: 'session',
  parse: parseKeys,
});

export interface AttentionDoneSnapshot {
  readonly done: ReadonlySet<string>;
  readonly order: readonly string[];
  readonly lastDone: string | null;
}

export const markAttentionDone = (key: string): void => {
  const keys = doneKeysStore.get();
  if (keys.includes(key)) return;
  doneKeysStore.set([...keys, key]);
};

export const unmarkAttentionDone = (key: string): void => {
  const keys = doneKeysStore.get();
  if (!keys.includes(key)) return;
  doneKeysStore.set(keys.filter((k) => k !== key));
};

export const undoAttentionDone = (): string | null => {
  const keys = doneKeysStore.get();
  const last = keys.at(-1) ?? null;
  if (!last) return null;
  doneKeysStore.set(keys.slice(0, -1));
  return last;
};

/** Test helper: clears the session done list. */
export const resetAttentionDone = (): void => {
  doneKeysStore.set(EMPTY_KEYS);
};

export interface AttentionDoneApi extends AttentionDoneSnapshot {
  markDone: (key: string) => void;
  unmarkDone: (key: string) => void;
  undoLast: () => string | null;
}

export function useAttentionDone(): AttentionDoneApi {
  const keys = doneKeysStore.useValue();
  const snapshot = useMemo<AttentionDoneSnapshot>(
    () => ({
      done: new Set(keys),
      order: keys,
      lastDone: keys.at(-1) ?? null,
    }),
    [keys],
  );
  return {
    ...snapshot,
    markDone: markAttentionDone,
    unmarkDone: unmarkAttentionDone,
    undoLast: undoAttentionDone,
  };
}

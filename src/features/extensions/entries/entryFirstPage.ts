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
 * The first page the hook listed for an entry's fleet, kept in this browser so the next cold start can ask for that
 * page's body together with the pages list instead of after it. Only a page id: the list still says what exists, and a
 * page it doesn't list is dropped (`useEntryFirstBody`).
 */
import type { AgentRow } from '../../../hub/index.ts';
import type { TopEntryMode } from '../../../platform/extensions/extensionEntries.ts';

const ENTRY_FIRST_PAGE_KEY = 'acc.entry-first-page.v1';

type Remembered = Record<string, string>;
type EntryRow = Pick<AgentRow, 'extension' | 'target' | 'fleet'>;

const keyOf = (row: EntryRow, mode: TopEntryMode) => [row.extension ?? row.target, row.target, row.fleet ?? '', mode].join('\u0000');

function read(): Remembered {
  try {
    const raw = JSON.parse(window.localStorage.getItem(ENTRY_FIRST_PAGE_KEY) ?? '{}') as unknown;
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Remembered) : {};
  } catch {
    return {};
  }
}

export const rememberedEntryPage = (row: EntryRow, mode: TopEntryMode): string | undefined => {
  const id = read()[keyOf(row, mode)];
  return typeof id === 'string' ? id : undefined;
};

export function rememberEntryPage(row: EntryRow, mode: TopEntryMode, id: string): void {
  const all = read();
  if (all[keyOf(row, mode)] === id) return;
  try {
    window.localStorage.setItem(ENTRY_FIRST_PAGE_KEY, JSON.stringify({ ...all, [keyOf(row, mode)]: id }));
  } catch {
    // Full or blocked storage: the next cold start just reads the list first.
  }
}

/** Forgets the page, once the list has shown it isn't the person's (a member's list has none of an admin's pages). */
export function forgetEntryPage(row: EntryRow, mode: TopEntryMode): void {
  const all = read();
  if (!(keyOf(row, mode) in all)) return;
  delete all[keyOf(row, mode)];
  try {
    window.localStorage.setItem(ENTRY_FIRST_PAGE_KEY, JSON.stringify(all));
  } catch {
    // Blocked storage: the page is asked for once more.
  }
}

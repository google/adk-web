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
 * The last rows each extension sent for each of its fleets, so a failed hook (`unread` in agents-list/v1) leaves its
 * agents where they were, with an error, instead of collapsing the fleet to one "not checked" row and sending its agents
 * to ACC's "No record" page. Kept in this tab's session storage for the person signed in, so a reload keeps them and
 * the next person on the tab gets none, and only for fleets the hub
 * answered for: a fleet named in `unread` gets its kept rows back, each still that extension's, and the page says it
 * couldn't read the extension. Pure, but for the storage functions at the end.
 */
import type { AgentRow, AgentsList, HubUnread } from './types.ts';
import { normalizeUnreadEntry, readUnread } from './unread.ts';

/** Rows by `extension\0fleet`. */
export type KeptRows = Record<string, AgentRow[]>;

const keyOf = (extension: string, fleet: string | null | undefined) => `${extension}\u0000${fleet ?? ''}`;

/** Whether `row` belongs to an extension fleet the last read could not read. */
export const isUnreadRow = (row: Pick<AgentRow, 'extension' | 'fleet'>, unread: readonly HubUnread[]): boolean =>
  !!row.extension &&
  unread.some((raw) => {
    const u = normalizeUnreadEntry(raw);
    return !!u && u.source === row.extension && (u.fleet ?? '') === (row.fleet ?? '');
  });

/**
 * The list with each unread fleet's kept rows in place of what the hub built for it, and the rows to keep from now on:
 * those of every extension fleet the hub read.
 */
export function withLastGoodRows(list: AgentsList, kept: KeptRows): { list: AgentsList; kept: KeptRows } {
  const unread = new Set(readUnread(list).map((u) => keyOf(u.source, u.fleet)));
  const read: KeptRows = {};
  for (const row of list.rows) {
    if (!row.extension) continue;
    const key = keyOf(row.extension, row.fleet);
    if (!unread.has(key)) (read[key] ??= []).push(row);
  }
  const back = [...unread].filter((key) => kept[key]?.length);
  const next = { ...kept, ...read };
  if (!back.length) return { list, kept: next };
  const rows = list.rows.filter((r) => !r.extension || !back.includes(keyOf(r.extension, r.fleet)));
  return { list: { ...list, rows: [...rows, ...back.flatMap((key) => kept[key])] }, kept: next };
}

/** Where the kept rows are, with the email of the person they were read for. */
export const KEPT_ROWS_KEY = 'acc.extension-rows.v2';

/** The rows kept for `email`; none when they were kept for someone else, who used this tab before. */
export function loadKeptRows(email: string): KeptRows {
  try {
    const raw = JSON.parse(sessionStorage.getItem(KEPT_ROWS_KEY) ?? '{}') as { email?: unknown; rows?: unknown };
    const rows = raw?.rows;
    if (raw?.email !== email || !rows || typeof rows !== 'object' || Array.isArray(rows)) return {};
    return Object.fromEntries(
      Object.entries(rows).filter((e): e is [string, AgentRow[]] => Array.isArray(e[1]) && e[1].every((r) => r && typeof r.agent === 'string' && typeof r.target === 'string')),
    );
  } catch {
    // Unreadable or no storage: nothing kept.
    return {};
  }
}

export function saveKeptRows(email: string, kept: KeptRows): void {
  try {
    sessionStorage.setItem(KEPT_ROWS_KEY, JSON.stringify({ email, rows: kept }));
  } catch {
    // Full or blocked storage: the next failed read just has nothing to put back.
  }
}

/** Drops the kept rows (on sign-out). */
export function clearKeptRows(): void {
  try {
    sessionStorage.removeItem(KEPT_ROWS_KEY);
  } catch {
    // No storage: nothing was kept.
  }
}

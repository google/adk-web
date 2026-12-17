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
 * An extension the hub could not read (`unread` in agents-list/v1, agent-panels/v1 and metrics/v1): its hook failed or
 * timed out, so what it would have sent is unknown, not empty. Pure; `ExtensionReadError.tsx` draws it.
 */
import { readUnread, type HubUnread } from '../../hub/index.ts';
import { accExtensionUnreadBecause } from '../../copy.ts';

/** A read whose answer names a hook it could not read; the query fails with it, so its page shows the error. */
export class ExtensionUnreadError extends Error {
  constructor(readonly unread: readonly HubUnread[]) {
    super(unreadMessage(unread));
    this.name = 'ExtensionUnreadError';
  }
}

/** The `unread` entries of a hub answer (accepting `source` and legacy `extension`), optionally only those of `source`. */
export function unreadOf(doc: unknown, source?: string): HubUnread[] {
  return readUnread(doc, source);
}

/** "Couldn’t read Substrate: its hook took longer than 20s." */
export function unreadMessage(unread: readonly HubUnread[]): string {
  const labels = [...new Set(unread.map((u) => u.label ?? u.source))];
  const reasons = [...new Set(unread.map((u) => u.reason).filter(Boolean))];
  return accExtensionUnreadBecause(labels, reasons.length === 1 ? reasons[0] : '');
}

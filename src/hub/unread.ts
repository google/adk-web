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
 * Single reader for `unread` entries across every hub contract.
 * Accepts both the canonical `source` key and legacy `extension` from older hubs
 * (api-v1-routes.md Rule 9 backward compatibility).
 */
import type { HubUnread } from './types.ts';

const isText = (value: unknown): value is string => typeof value === 'string' && value.length > 0;

/** Normalize one canonical (`source`) or legacy (`extension`) `unread` entry; null if invalid. */
export function normalizeUnreadEntry(value: unknown): HubUnread | null {
  if (!value || typeof value !== 'object') return null;
  const u = value as { source?: unknown; extension?: unknown; label?: unknown; fleet?: unknown; reason?: unknown };
  const source = isText(u.source) ? u.source : isText(u.extension) ? u.extension : null;
  if (!source || typeof u.reason !== 'string') return null;
  return {
    source,
    label: isText(u.label) ? u.label : source,
    fleet: isText(u.fleet) ? u.fleet : null,
    reason: u.reason,
  };
}

/** Normalized `unread` entries of a hub response, optionally filtered to one `source`. */
export function readUnread(doc: unknown, source?: string): HubUnread[] {
  const raw = (doc as { unread?: unknown } | null | undefined)?.unread;
  if (!Array.isArray(raw)) return [];
  const out: HubUnread[] = [];
  for (const item of raw) {
    const normalized = normalizeUnreadEntry(item);
    if (normalized && (!source || normalized.source === source)) out.push(normalized);
  }
  return out;
}

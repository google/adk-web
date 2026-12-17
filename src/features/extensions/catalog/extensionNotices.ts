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
 * What an extension needs from the person: one count per
 * extension, the number every badge shows. The top bar's Extensions button (over every installed extension), the drawer's
 * card, a pinned tab's module and the details page's landing all read this one owner.
 *
 * The count adds the extension's agents with issues (`issueAgents`, the one "N agents with issues" count) and
 * its approvals waiting (`badgeCount`). An extension that flags attention with neither (a read it could not do) counts
 * one, so a badge never shows without a number.
 */
import { useMemo } from 'react';
import { canonicalExtensionId } from '../../../platform/extensions/marketplace.ts';
import { useToolbarExtensions, type ToolbarExtensionItem } from '../toolbar/extToolbarModel.ts';

export interface ExtensionNotice {
  /** How many things need the person: never 0 (an extension with nothing to say has no notice). */
  count: number;
  /** `error` when an agent is down or failed, else `warn`. */
  level: 'warn' | 'error';
  /** What needs attention, in the fleet table's words ("2 agents with issues"): the badge's accessible description. */
  reason: string | null;
  /** The extension's agents with issues, the details page's landing (its Agents tab). */
  issueAgents: number;
  /** Approvals waiting. */
  waiting: number;
}

/** The notice for one toolbar item, or null when it needs nothing. Pure, for every consumer and the tests. */
export function noticeOf(item: Pick<ToolbarExtensionItem, 'badgeCount' | 'issueAgents' | 'attentionLevel' | 'attentionReason'>): ExtensionNotice | null {
  const waiting = Math.max(0, item.badgeCount);
  const issueAgents = Math.max(0, item.issueAgents);
  const flagged = item.attentionLevel === 'warn' || item.attentionLevel === 'error';
  const count = issueAgents + waiting || (flagged ? 1 : 0);
  if (count === 0) return null;
  return { count, level: item.attentionLevel === 'error' ? 'error' : 'warn', reason: item.attentionReason, issueAgents, waiting };
}

/** Every extension's notice, keyed by its canonical id (`canonicalExtensionId`). */
export function useExtensionNotices(): ReadonlyMap<string, ExtensionNotice> {
  const { items } = useToolbarExtensions();
  return useMemo(() => {
    const map = new Map<string, ExtensionNotice>();
    for (const item of items) {
      const notice = noticeOf(item);
      if (!notice) continue;
      const ids = new Set([item.id, item.drawerId, ...item.aliases].map(canonicalExtensionId));
      for (const id of ids) if (!map.has(id)) map.set(id, notice);
    }
    return map;
  }, [items]);
}

/** Looks up an extension's notice whether `id` is its canonical catalog id or a live hub wire name. */
export const noticeFor = (notices: ReadonlyMap<string, ExtensionNotice>, id: string): ExtensionNotice | null =>
  notices.get(canonicalExtensionId(id)) ?? notices.get(id) ?? null;

/** The total over `ids`: what the top bar's Extensions button badges, over every installed extension (section 3, row 2). */
export function noticeTotal(notices: ReadonlyMap<string, ExtensionNotice>, ids: readonly string[]): ExtensionNotice | null {
  let count = 0;
  let level: ExtensionNotice['level'] = 'warn';
  let reason: string | null = null;
  let issueAgents = 0;
  let waiting = 0;
  for (const id of new Set(ids.map(canonicalExtensionId))) {
    const n = notices.get(id);
    if (!n) continue;
    count += n.count;
    issueAgents += n.issueAgents;
    waiting += n.waiting;
    if (n.level === 'error') level = 'error';
    reason ??= n.reason;
  }
  return count > 0 ? { count, level, reason, issueAgents, waiting } : null;
}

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
 * The ask layer's memory: recent places (the empty command bar lists them; a page that needs an
 * agent defaults to the latest one), and the Home search's recent searches: the last 5
 * picks and typed queries, newest first, in the one list. Module store, so the host, the bar and Home agree.
 */
import { useSyncExternalStore } from 'react';
import { ROUTES } from '../../routes.ts';
import { ACC_ASK_PARAM } from '../../platform/ask/askChips.ts';

export interface AskRecent {
  title: string;
  path: string;
  route: string;
  query: Record<string, string>;
  icon: string;
  cli?: string;
  agent?: string;
  /** A typed search with no pick: the text the person typed. Such an entry has no route; Home replays the text. */
  typedQuery?: string;
}

const KEY = 'acc.ask.recent';
const MAX = 5;

/** Whether a stored recent place is an agent Overview pick (never a typed search, view tab, extension, or `?ask=` filter). */
export function isAgentOverviewPlace(recent: AskRecent): boolean {
  return (
    !recent.typedQuery &&
    Boolean(recent.agent) &&
    !recent.query?.[ACC_ASK_PARAM] &&
    (recent.route === ROUTES.DEV_TOOLS_ADK_HOME || recent.route === ROUTES.DEV_TOOLS_ADK_AGENT_OVERVIEW)
  );
}

/** Whether a stored recent place is a discoverable Home view tab (`fleet` or a custom view, without `?ask=`). */
export function isViewPlace(recent: AskRecent): boolean {
  if (recent.typedQuery || recent.agent || recent.query?.[ACC_ASK_PARAM]) return false;
  if (recent.route === ROUTES.DEV_TOOLS_ADK_HOME) {
    const viewId = recent.query?.view?.trim();
    return Boolean(viewId && viewId !== 'agents' && viewId !== 'builder');
  }
  return recent.route === ROUTES.DEV_TOOLS_ADK_FLEET;
}

/** Shared case-insensitive key across agent Overview picks and typed searches so both dedupe as one history entry. */
function agentOrTypedKey(recent: AskRecent): string | null {
  if (recent.typedQuery) {
    const key = recent.typedQuery.trim().toLowerCase();
    return key || null;
  }
  if (isAgentOverviewPlace(recent) && recent.agent) {
    const key = recent.agent.trim().toLowerCase();
    return key || null;
  }
  return null;
}

function dedupeRecents(items: readonly AskRecent[]): AskRecent[] {
  const out: AskRecent[] = [];
  const seenPaths = new Set<string>();
  const indexByKey = new Map<string, number>();
  for (const item of items) {
    if (seenPaths.has(item.path)) continue;
    const key = agentOrTypedKey(item);
    if (key !== null) {
      const existingIdx = indexByKey.get(key);
      if (existingIdx !== undefined) {
        // Keep the richer agent Overview pick over an identical-name typed search while keeping the newer slot.
        if (isAgentOverviewPlace(item) && out[existingIdx]?.typedQuery) {
          seenPaths.delete(out[existingIdx].path);
          seenPaths.add(item.path);
          out[existingIdx] = item;
        }
        continue;
      }
      indexByKey.set(key, out.length);
    }
    seenPaths.add(item.path);
    out.push(item);
  }
  return out.slice(0, MAX);
}

function load(): AskRecent[] {
  try {
    const raw: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(raw)
      ? dedupeRecents(raw.filter((r): r is AskRecent => Boolean(r && typeof r === 'object' && typeof (r as AskRecent).path === 'string')))
      : [];
  } catch {
    return [];
  }
}

let recents: AskRecent[] = typeof window === 'undefined' ? [] : load();
const isPlace = (r: AskRecent) => !r.typedQuery;
// The places alone (no typed searches), for the command bar and the agent default; kept stable between changes.
let places: AskRecent[] = recents.filter(isPlace);
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

const commit = (next: AskRecent[]) => {
  recents = dedupeRecents(next);
  places = recents.filter(isPlace);
  try {
    window.localStorage.setItem(KEY, JSON.stringify(recents));
  } catch {
    // Private mode: recents last for the visit.
  }
  emit();
};

export function rememberAskPlace(r: AskRecent) {
  commit([r, ...recents]);
}

/** The path that names a typed search in the list (one entry per text, any case). */
export const typedSearchPath = (text: string) => `search:${text.trim().toLowerCase()}`;

/** Records a typed search the person left without a pick, so Home's "Recent searches" can replay it. */
export function rememberTypedSearch(text: string) {
  const typed = text.trim();
  if (!typed) return;
  const path = typedSearchPath(typed);
  commit([{ title: typed, path, route: '', query: {}, icon: 'search', typedQuery: typed }, ...recents]);
}

/** Recent places (picks only), newest first. */
export const useAskRecents = () =>
  useSyncExternalStore(
    subscribe,
    () => places,
    () => places,
  );

/** Recent searches for Home: picks and typed searches, newest first. */
export const useAskSearchHistory = () =>
  useSyncExternalStore(
    subscribe,
    () => recents,
    () => recents,
  );

export const clearAskRecents = () => {
  recents = [];
  places = [];
  try {
    window.localStorage.removeItem(KEY);
  } catch {
    // Nothing stored.
  }
  emit();
};

/** Agents opened lately, newest first. */
export const recentAskAgents = (list: readonly AskRecent[] = places) =>
  list.map((r) => r.agent).filter((a, i, all): a is string => !!a && all.indexOf(a) === i);

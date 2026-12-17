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

// The sessions each agent has with the current user, newest first, each named
// by the name it was given (`adk web`'s rename) or else its first message. `adk web` lists sessions without their events, so a
// title comes from fetching that session once; it's cached until the session
// changes (the key carries its last update). Shared by the header's session
// menu, the rail layout's agents panel and the agent details page.
import { useMemo } from 'react';
import { useQueries, type UseQueryResult } from '@tanstack/react-query';
import { getSession, listSessions, sessionDisplayName } from './adkSessions.ts';
import { useHubClient } from '../../platform/query/index.ts';
import { compactTime } from '../../platform/core/format.ts';
import { formatSessionPromptTitle } from '../../platform/core/sessionTitle.ts';
import { keys } from '../../platform/core/state.ts';
import type { AdkSession } from '../../platform/core/adkTypes.ts';
import { eventText, isSyntheticUserEvent } from './thread.ts';
import { parentSessionFromState, sampleSessionById } from '../../archetypes/registry.ts';
import { ADK_SESSION_EMPTY } from '../../copy.ts';
import { staleFor } from '../../hub/index.ts';

export interface SessionItem {
  id: string;
  app: string;
  /** Its given name, else the first message on one line; "Empty session" when there is none; the short id while it loads. */
  title: string;
  /** Compact recency for rows ("4m", "Yesterday"). */
  updated: string;
  /** Seconds since the epoch. */
  lastUpdateTime: number;
}

/** True when a session is a spawned child session recognized by any registered archetype module. */
export const isChildSession = (session: Pick<AdkSession, 'state'>): boolean =>
  parentSessionFromState(session.state) !== null;

/** A session's first message on one line, or '' when it has none. */
export const sessionFirstMessage = (session: Pick<AdkSession, 'events'>) => {
  const event = (session.events ?? []).find(
    (e) => e.author === 'user' && !isSyntheticUserEvent(e) && eventText(e),
  );
  return event ? formatSessionPromptTitle(eventText(event)) : '';
};

/** The name a session was given (`adk web`'s rename), else its first message, else ''. */
export const sessionTitle = (session: Pick<AdkSession, 'events' | 'state'>) =>
  sessionDisplayName(session) ?? sessionFirstMessage(session);

// Module-level, so react-query can keep each combined result while nothing changed.
const dataOf = <T,>(results: UseQueryResult<T>[]) => results.map((r) => r.data);

/** Cap per-app full-session title lookups when the picker opens so large stores stay bounded. */
const MAX_RESOLVED_TITLES = 20;

export interface SessionListOptions {
  enabled?: boolean;
  repo?: string | null;
  /** Resolve titles via `getSession()` for sessions lacking a displayName; false defers N+1 reads until needed. */
  resolveTitles?: boolean;
  /** Titles already known (e.g. the currently open session) so we skip re-fetching them. */
  knownTitles?: ReadonlyMap<string, string>;
  /** Session ids already loading elsewhere that should not be fetched in parallel here. */
  skipSessionIds?: ReadonlySet<string>;
  /** Session ids whose titles should resolve even while `resolveTitles` is false (e.g. a subagent's parent). */
  prioritySessionIds?: readonly string[];
}

export function useSessionLists(
  apps: readonly string[],
  userId: string,
  options?: SessionListOptions,
): Record<string, SessionItem[] | undefined> {
  const hub = useHubClient();
  const enabled = options?.enabled ?? true;
  const repo = options?.repo || undefined;
  const resolveTitles = options?.resolveTitles ?? true;
  const knownTitles = options?.knownTitles;
  const skipSessionIds = options?.skipSessionIds;
  const prioritySessionIds = options?.prioritySessionIds;
  const lists = useQueries({
    queries: apps.map((app) => ({
      queryKey: keys.sessions(app, userId, repo),
      queryFn: ({ signal }) => listSessions(hub, app, userId, undefined, repo, signal),
      enabled: enabled && !!app,
      staleTime: staleFor('activity'),
    })),
    combine: dataOf<AdkSession[]>,
  });

  const summaries = useMemo(() => {
    if (!enabled) return [];
    const priority = prioritySessionIds?.length ? new Set(prioritySessionIds) : null;
    if (!resolveTitles && !priority) return [];
    const out: { app: string; session: AdkSession }[] = [];
    apps.forEach((app, i) => {
      const sorted = (lists[i] ?? [])
        .filter((s) => !isChildSession(s))
        .sort((a, b) => b.lastUpdateTime - a.lastUpdateTime);
      let resolved = 0;
      for (const session of sorted) {
        if (sessionDisplayName(session) !== undefined || sampleSessionById(session.id)) continue;
        if (knownTitles?.has(session.id) || skipSessionIds?.has(session.id)) continue;
        const isPriority = Boolean(priority?.has(session.id));
        if (!isPriority && (!resolveTitles || resolved >= MAX_RESOLVED_TITLES)) continue;
        out.push({ app, session });
        if (!isPriority) resolved++;
      }
    });
    return out;
  }, [enabled, apps, lists, resolveTitles, knownTitles, skipSessionIds, prioritySessionIds]);
  const titles = useQueries({
    queries: summaries.map(({ app, session }) => ({
      queryKey: repo
        ? (['adk', 'session-title', app, userId, session.id, session.lastUpdateTime, repo] as const)
        : (['adk', 'session-title', app, userId, session.id, session.lastUpdateTime] as const),
      queryFn: ({ signal }) => getSession(hub, app, userId, session.id, undefined, repo, signal).then(sessionTitle),
      staleTime: staleFor('static'),
    })),
    combine: dataOf<string>,
  });

  return useMemo(() => {
    if (!enabled) return {};
    const titleById = new Map(summaries.map(({ session }, i) => [session.id, titles[i]]));
    const out: Record<string, SessionItem[] | undefined> = {};
    apps.forEach((app, i) => {
      const list = lists[i];
      out[app] = list
        ? list
            .filter((s) => !isChildSession(s))
            .sort((a, b) => b.lastUpdateTime - a.lastUpdateTime)
            .map((s) => {
              // A list that carries state already names a renamed session; others use known titles or deferred reads.
              const title = sessionDisplayName(s) ?? knownTitles?.get(s.id) ?? titleById.get(s.id);
              return {
                id: s.id,
                app,
                title: sampleSessionById(s.id)?.title ?? (title === undefined ? s.id.slice(0, 8) : title || ADK_SESSION_EMPTY),
                updated: compactTime(s.lastUpdateTime),
                lastUpdateTime: s.lastUpdateTime,
              };
            })
        : undefined;
    });
    return out;
  }, [enabled, apps, lists, summaries, titles, knownTitles]);
}

/** One agent's sessions (`useAdkSessionLists` for a single agent). */
export function useSessionList(app: string, userId: string, options?: SessionListOptions): SessionItem[] | undefined {
  const apps = useMemo(() => (app ? [app] : []), [app]);
  return useSessionLists(apps, userId, options)[app];
}

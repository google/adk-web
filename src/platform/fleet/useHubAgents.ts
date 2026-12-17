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
 * The fleet overview's agents-list/v1 rows, from `HubClient.listAgents()` (route 1), plus the unregistered agents
 * (`unlisted` rows) from one `?unlisted=1` read. Every adapter (`HttpHubClient` and `OfflineHubClient`) supplies its
 * own extension and unlisted rows behind `HubClient`.
 */
import { useEffect, useMemo, useRef } from 'react';
import { queryOptions, useQuery, type QueryClient } from '@tanstack/react-query';
import { adkCloudAccessProjectsSummary, adkCloudAccessRegionSummary } from '../../copy.ts';
import {
  agentsLifecycleQuery,
  agentsListQuery,
  hubKeys,
  hubQueryClient,
  isPartialAgentsList,
  readAgentsList,
  staleFor,
  unlistedAgentsQuery,
  type AgentRow,
  type AgentRowLifecycle,
  type AgentsList,
  type HubClient,
} from '../../hub/index.ts';
import { useHubCapabilitiesVersion } from '../core/state.ts';
import {
  useHubClient,
  useHubQueryClient,
} from '../query/index.ts';
import { unreadOf } from '../extensions/extensionUnread.ts';
import { isRowExtensionOff } from '../extensions/spec.ts';
import { useExtensions } from '../extensions/index.ts';
import { listAgentTabs, type TabsHookEntry, type TabsRow } from './fleetTabsSource.ts';

/** Route 1's rows (`agentsListQuery`, one shared read), for code outside React. */
export async function loadFleetAgents(client: HubClient, _signal?: AbortSignal): Promise<AgentsList> {
  return readAgentsList(client);
}

/**
 * Test seam: seeds the agents list cache for `client` without a hub call.
 * Pass `queryClient` when rendering inside `<PlatformQueryProvider queryClient={...}>`.
 */
export function setAgentsListForTests(
  list: AgentsList,
  { client, queryClient, updatedAt }: { client: HubClient; queryClient?: QueryClient; updatedAt?: number },
): void {
  const key = agentsListQuery(client).queryKey;
  if (queryClient) queryClient.setQueryData(key, list, { updatedAt });
  if (queryClient !== hubQueryClient()) hubQueryClient().setQueryData(key, list, { updatedAt });
}

const rowsOf = (list: AgentsList): AgentRow[] => list.rows;

const rowKey = (r: AgentRow) => `${r.agent}\0${r.target}\0${r.where}\0${r.env ?? ''}`;

/** `list` with the unlisted read's rows and notes it doesn't already hold, after its own. */
function withUnlisted(list: AgentsList | undefined, extra: AgentsList | undefined): AgentsList | undefined {
  if (!list || !extra) return list;
  const seen = new Set(list.rows.map(rowKey));
  const added = extra.rows.filter((r) => !seen.has(rowKey(r)));
  const existingNotes = list.notes ?? [];
  const seenNotes = new Set(existingNotes);
  const addedNotes = (extra.notes ?? []).filter((n) => !seenNotes.has(n));
  if (!added.length && !addedNotes.length) return list;
  return {
    ...list,
    ...(added.length ? { rows: [...list.rows, ...added] } : {}),
    ...(addedNotes.length ? { notes: [...existingNotes, ...addedNotes] } : {}),
  };
}

const ACCESS_NOTE_RE =
  /\broles\/[a-z0-9._-]+|\b403\b|permission[_ ]denied|does not have .* permission|insufficient permissions|^cannot read\b|not signed in|gcloud auth application-default login/i;

const REGION_ACCESS_NOTE_RE =
  /^(Cannot (?:read|list) .+?) in ([a-z0-9][a-z0-9.-]*)\/([a-z0-9-]+) (\(grant roles\/[a-z0-9._-]+\)\.?)$/i;

const PROJECT_ACCESS_NOTE_RE =
  /^(Cannot (?:read|list) .+?) in (?:project )?([a-z0-9][a-z0-9.-]*)(?:\/[a-z0-9-]+| across \d+ regions)? \(grant (roles\/[a-z0-9._-]+)\)\.?$/i;

/** Hub `agents-list/v1` notes reporting missing GCP permissions (403) or local sign-in failures. */
export function cloudAccessNotes(notes: readonly string[] | undefined): string[] {
  if (!notes?.length) return [];
  const step1: string[] = [];
  const seen = new Set<string>();
  const regionGroups = new Map<
    string,
    { index: number; prefix: string; project: string; suffix: string; regions: Set<string> }
  >();
  for (const raw of notes) {
    const note = raw.trim();
    if (!note || seen.has(note) || !ACCESS_NOTE_RE.test(note)) continue;
    seen.add(note);
    const match = REGION_ACCESS_NOTE_RE.exec(note);
    if (match) {
      const [, prefix, project, region, suffix] = match;
      const key = `${prefix}\0${project}\0${suffix}`;
      const existing = regionGroups.get(key);
      if (existing) {
        existing.regions.add(region);
        step1[existing.index] = adkCloudAccessRegionSummary(
          existing.prefix,
          existing.project,
          existing.regions.size,
          existing.suffix,
        );
        continue;
      }
      regionGroups.set(key, {
        index: step1.length,
        prefix,
        project,
        suffix,
        regions: new Set([region]),
      });
    }
    step1.push(note);
  }

  // Group per-project permission notes so 2+ inaccessible projects collapse into one concise sentence per role set.
  const byProject = new Map<string, { roles: string[]; notes: string[] }>();
  const entries: ({ kind: 'raw'; text: string } | { kind: 'project'; project: string })[] = [];
  for (const note of step1) {
    const match = PROJECT_ACCESS_NOTE_RE.exec(note);
    if (!match) {
      entries.push({ kind: 'raw', text: note });
      continue;
    }
    const [, , project, role] = match;
    let info = byProject.get(project);
    if (!info) {
      info = { roles: [], notes: [] };
      byProject.set(project, info);
      entries.push({ kind: 'project', project });
    }
    if (!info.roles.includes(role)) info.roles.push(role);
    info.notes.push(note);
  }
  if (byProject.size < 2) return step1;

  const byRoleKey = new Map<string, { projects: string[]; roles: string[] }>();
  for (const [project, info] of byProject) {
    const key = [...info.roles].sort().join('\0');
    let grp = byRoleKey.get(key);
    if (!grp) {
      grp = { projects: [], roles: [...info.roles] };
      byRoleKey.set(key, grp);
    }
    grp.projects.push(project);
  }

  const out: string[] = [];
  const emittedRoles = new Set<string>();
  for (const entry of entries) {
    if (entry.kind === 'raw') {
      out.push(entry.text);
      continue;
    }
    const info = byProject.get(entry.project)!;
    const key = [...info.roles].sort().join('\0');
    const grp = byRoleKey.get(key)!;
    if (grp.projects.length < 2) {
      out.push(...info.notes);
      continue;
    }
    if (emittedRoles.has(key)) continue;
    emittedRoles.add(key);
    out.push(adkCloudAccessProjectsSummary(grp.projects, grp.roles));
  }
  return out;
}

/** Attaches each agent's hub-computed `lifecycle` block to rows that do not already carry one. */
export function mergeRowLifecycle(
  rows: readonly AgentRow[],
  lifecycles: ReadonlyMap<string, AgentRowLifecycle> | undefined,
): readonly AgentRow[] {
  if (!lifecycles?.size || !rows.length) return rows;
  let changed = false;
  const next = rows.map((row) => {
    if (row.lifecycle) return row;
    const lc = lifecycles.get(row.agent);
    if (!lc) return row;
    changed = true;
    return { ...row, lifecycle: lc };
  });
  return changed ? next : rows;
}

/**
 * Separate `?lifecycle=1` read for hubs whose main `agentsListQuery` omits `lifecycle`. On HTTP hubs, runs in
 * parallel with `agentsListQuery` (the hub shares one snapshot); on other transports, waits for the main read first.
 * When every row already carries `lifecycle` (offline adapters, or a hub that returned them), this is a no-op.
 */
export function useAgentsLifecycle(enabled = true): {
  byAgent: ReadonlyMap<string, AgentRowLifecycle> | undefined;
  pending: boolean;
} {
  const client = useHubClient();
  const queryClient = useHubQueryClient();
  // Observe main agentsListQuery state without triggering a fetch if a unit test didn't mount useHubAgents.
  const main = useQuery({ ...agentsListQuery(client), enabled: false }, queryClient);
  const isPartialMain = isPartialAgentsList(main.data);
  const waitingMain = client.transport !== 'http' && (isPartialMain || (main.fetchStatus === 'fetching' && !main.data));
  const mainAlreadyPopulated = Boolean(main.data?.rows.length && main.data.rows.every((r) => r.lifecycle !== undefined));
  const needsLifecycle = !waitingMain && !mainAlreadyPopulated;
  const query = useQuery(
    {
      ...agentsLifecycleQuery(client),
      enabled: enabled && needsLifecycle,
      retry: false,
    },
    queryClient,
  );
  // Keep lifecycle in step whenever the main agents list refreshes (focus, manual refresh, or SWR) without
  // re-invalidating when the initial parallel stream finishes.
  const lastHandledMainUpdate = useRef(!isPartialMain ? main.dataUpdatedAt : 0);
  useEffect(() => {
    if (!enabled || !needsLifecycle || query.isFetching || isPartialMain) return;
    if (main.dataUpdatedAt <= 0) return;
    if (lastHandledMainUpdate.current === 0) {
      lastHandledMainUpdate.current = main.dataUpdatedAt;
      return;
    }
    if (main.dataUpdatedAt === lastHandledMainUpdate.current) return;
    const settledAt = Math.max(query.dataUpdatedAt, query.errorUpdatedAt);
    if (settledAt > 0 && main.dataUpdatedAt > settledAt) {
      lastHandledMainUpdate.current = main.dataUpdatedAt;
      void queryClient.invalidateQueries({ queryKey: agentsLifecycleQuery(client).queryKey }, { cancelRefetch: false });
    }
  }, [
    enabled,
    needsLifecycle,
    isPartialMain,
    main.dataUpdatedAt,
    query.dataUpdatedAt,
    query.errorUpdatedAt,
    query.isFetching,
    queryClient,
    client,
  ]);
  return {
    byAgent: query.data,
    pending: enabled && !mainAlreadyPopulated && (waitingMain || (needsLifecycle && query.isPending && !query.data)),
  };
}

/**
 * Route 1's rows for a page: every row, or (`core`) the rows without extension rows, a first paint. The same entry as
 * `useHubAgents` and every imperative read (`readAgentsList`).
 */
export function useAgentRows({ enabled = true }: { enabled?: boolean } = {}) {
  useHubCapabilitiesVersion();
  const client = useHubClient();
  const queryClient = useHubQueryClient();
  return useQuery({ ...agentsListQuery(client), select: rowsOf, refetchOnWindowFocus: false, enabled }, queryClient);
}

/**
 * The fleet's rows, drawn as each source arrives: a streaming hub publishes every row known so far into the one entry
 * (`agentsListQuery`). `extensionsPending` is true while rows are on screen and the rest are still coming. When the read
 * fails after some rows, they stay on screen: `error` is reserved for no rows at all, and `extensionsError` says why the
 * rest are missing. Every table shows all agents: once the list's first rows are in, one `?unlisted=1` read adds the
 * unregistered agents it doesn't hold, and `unlistedPending` is true while that slower read is out.
 */
export function useHubAgents({
  includeUnlisted = true,
  unlistedIfMissing,
}: { includeUnlisted?: boolean; unlistedIfMissing?: string } = {}) {
  useHubCapabilitiesVersion();
  const extensions = useExtensions();
  const client = useHubClient();
  const queryClient = useHubQueryClient();
  const full = useQuery({ ...agentsListQuery(client), refetchOnWindowFocus: false, retry: false }, queryClient);
  const partial = isPartialAgentsList(full.data);
  const hasNamedAgent = Boolean(
    unlistedIfMissing && full.data?.rows.some((r) => r.agent === unlistedIfMissing),
  );
  const needUnlisted =
    unlistedIfMissing !== undefined
      ? Boolean(unlistedIfMissing) && !!full.data && !partial && !hasNamedAgent
      : includeUnlisted && !!full.data;
  const mergeUnlisted = unlistedIfMissing !== undefined ? Boolean(unlistedIfMissing) : includeUnlisted;
  const unlisted = useQuery(
    { ...unlistedAgentsQuery(client), enabled: needUnlisted, refetchOnWindowFocus: false, retry: false },
    queryClient,
  );
  // An empty snapshot mid-stream (no local repos yet) means still looking, not no agents.
  const searching = partial && full.isFetching && !full.data?.rows.length;
  const merged = useMemo(() => (mergeUnlisted ? withUnlisted(full.data, unlisted.data) : full.data), [mergeUnlisted, full.data, unlisted.data]);
  const query = {
    ...full,
    data: merged,
    error: partial ? null : full.error,
    extensionsPending: partial && full.isFetching,
    extensionsError: partial ? full.error : null,
    unlistedPending: needUnlisted && unlisted.isFetching,
  };
  const data = useMemo<AgentsList | undefined>(() => {
    if (!query.data || searching) return undefined;
    const rows = query.data.rows.filter((r) => !isRowExtensionOff(extensions, r));
    return rows.length === query.data.rows.length ? query.data : { ...query.data, rows };
  }, [query.data, searching, extensions]);
  // The extension fleets the last read could not read; an extension turned off in ACC is not asked about.
  const unread = useMemo(
    () => unreadOf(query.data).filter((u) => !isRowExtensionOff(extensions, { target: u.source, extension: u.source })),
    [query.data, extensions],
  );
  return { ...query, data, unread };
}

/** A row's tabs as query options: the hook's own entry, which a prefetch fills too. */
export const agentTabsQuery = (row: TabsRow, client: HubClient) =>
  queryOptions<TabsHookEntry[]>({
    queryKey: hubKeys.agentTabs(row.agent, row.target, row.fleet ?? ''),
    queryFn: ({ signal }) => listAgentTabs(client, row, signal),
    staleTime: staleFor('detail'),
  });

/** A row's extension tabs (route 13): a fleet row's fleet pages, or one agent's own pages. */
export function useAgentTabs(row: TabsRow | null) {
  const client = useHubClient();
  return useQuery({ ...agentTabsQuery(row ?? { agent: '', target: '' }, client), enabled: !!row?.agent, retry: false });
}

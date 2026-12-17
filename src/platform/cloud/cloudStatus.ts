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

import { useSyncExternalStore } from 'react';
import {
  HubError,
  clearAgentsListCache,
  hubDefaultRegion,
  peekHubSession,
  readHubSession,
  type HubClient,
  type HubSession,
} from '../../hub/index.ts';
import { clearKeptEvalRuns } from '../../hub/keptEvalRuns.ts';
import type { CloudProject, CloudStatus } from '../core/adkTypes.ts';
import { readStored, writeStored } from '../storage/webStorage.ts';

const REMOTE_RECENT_KEY = 'acc.cloud.recentProjects';
const REMOTE_RECENT_LIMIT = 10;

export interface CloudOverride {
  readonly projects: readonly string[] | null;
  readonly recentProjects: readonly string[] | null;
  readonly region: string | null;
}

const EMPTY_CLOUD_OVERRIDE: CloudOverride = {
  projects: null,
  recentProjects: null,
  region: null,
};

// Reactive overrides strictly for non-persisting hubs (remote HTTP 403 / offline fixture clients) and explicit region overrides.
let overrides = new WeakMap<HubClient, CloudOverride>();
let overrideVersion = 0;
const overrideListeners = new Set<() => void>();

function notifyOverrideChange(): void {
  overrideVersion += 1;
  for (const listener of overrideListeners) listener();
}

const subscribeOverrides = (listener: () => void): (() => void) => {
  overrideListeners.add(listener);
  return () => overrideListeners.delete(listener);
};

const overrideOf = (client: HubClient): CloudOverride => overrides.get(client) ?? EMPTY_CLOUD_OVERRIDE;

function setCloudOverride(client: HubClient, next: CloudOverride): void {
  if (next.projects === null && next.recentProjects === null && next.region === null) {
    overrides.delete(client);
  } else {
    overrides.set(client, next);
  }
  notifyOverrideChange();
}

export function useCloudOverride(client: HubClient): CloudOverride {
  useSyncExternalStore(
    subscribeOverrides,
    () => overrideVersion,
    () => overrideVersion,
  );
  return overrideOf(client);
}

export function clearCloudSelection(client?: HubClient): void {
  if (client) {
    overrides.delete(client);
  } else {
    overrides = new WeakMap();
    writeStored(REMOTE_RECENT_KEY, null);
  }
  notifyOverrideChange();
}

function readRemoteRecents(): string[] {
  const raw = readStored(REMOTE_RECENT_KEY);
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string' && x.trim().length > 0) : [];
  } catch {
    return [];
  }
}

function mergeRecentList(superseded: readonly string[], nextActive: readonly string[], existing: readonly string[]): string[] {
  const nextSet = new Set(nextActive);
  return [
    ...superseded.filter((p) => !nextSet.has(p)),
    ...existing.filter((p) => !nextSet.has(p) && !superseded.includes(p)),
  ].slice(0, REMOTE_RECENT_LIMIT);
}

function recordRemoteRecent(superseded: readonly string[], nextActive: readonly string[]): string[] {
  const merged = mergeRecentList(superseded, nextActive, readRemoteRecents());
  writeStored(REMOTE_RECENT_KEY, JSON.stringify(merged));
  return merged;
}

/**
 * `GET /api/v1/session` through the shared React Query entry (`hubKeys.session`), so concurrent and back-to-back
 * callers across the app share one fetch and cache slot.
 */
export const currentHubSession = (client: HubClient): Promise<HubSession> => readHubSession(client);

/** Derives the UI `CloudStatus` view from a `HubSession`, any non-persisted override, and the default region. */
export function deriveCloudStatus(
  client: HubClient,
  session: HubSession,
  override: CloudOverride = overrideOf(client),
  defaultRegion: string = hubDefaultRegion(client),
): CloudStatus {
  const projects = [...(override.projects ?? session.catalog_projects ?? [])];
  const project = projects[0] ?? null;
  const activeSet = new Set(projects);
  const pinnedProjects = session.pinned_projects ?? [];
  const baseRecent = override.recentProjects ?? session.recent_projects ?? [];
  const recentProjects = (
    session.host === 'remote' ? [...new Set([...baseRecent, ...readRemoteRecents()])] : baseRecent
  ).filter((p) => !activeSet.has(p));
  const credentialType = session.signed_in
    ? 'user'
    : session.credential_source === 'adc_not_user'
      ? 'service_account'
      : null;
  return {
    provider: 'gcp',
    connected: session.signed_in && projects.length > 0,
    credentialsFound: session.signed_in,
    credentialType,
    account: session.signed_in ? (session.email ?? null) : null,
    project,
    projects,
    pinnedProjects,
    recentProjects,
    region: override.region ?? defaultRegion,
    message: session.notes?.[0] ?? null,
    host: session.host,
    chatUserId: session.chat_user_id ?? null,
    signedInUntil: session.signed_in_until ?? null,
    credentialSource: session.credential_source,
  };
}

export const getCloudStatus = async (client: HubClient): Promise<CloudStatus> => {
  const session = await currentHubSession(client);
  return deriveCloudStatus(client, session);
};

export interface ProjectSearchResult {
  projects: CloudProject[];
  truncated: boolean;
  notes: string[];
}

/**
 * The projects the Google Cloud dialog offers for `q`: the hub's search of the projects the person can see
 * (`GET /api/v1/projects`). A hub without that route, or a failed search, falls back to the session's active,
 * pinned, and recent project lists so the projects ACC reads stay choosable.
 */
export const listProjects = async (client: HubClient, q = ''): Promise<ProjectSearchResult> => {
  try {
    const doc = await client.listProjects(q);
    return {
      projects: doc.projects.map((p) => ({
        projectId: p.project_id,
        name: p.name,
        saved: p.saved,
        pinned: p.pinned,
        recent: p.recent,
        suggested: p.suggested,
      })),
      truncated: doc.truncated,
      notes: doc.notes ?? [],
    };
  } catch {
    const session = await readHubSession(client);
    const needle = q.trim().toLowerCase();
    const activeSet = new Set(session.catalog_projects);
    const pinnedSet = new Set(session.pinned_projects ?? []);
    const recentSet = new Set(session.recent_projects ?? []);
    const ordered: string[] = [];
    const seen = new Set<string>();
    for (const id of [
      ...session.catalog_projects,
      ...(session.pinned_projects ?? []),
      ...(session.recent_projects ?? []),
    ]) {
      if (!seen.has(id)) {
        seen.add(id);
        ordered.push(id);
      }
    }
    const projects = ordered
      .filter((id) => !needle || id.toLowerCase().includes(needle))
      .map((projectId) => ({
        projectId,
        name: projectId,
        saved: activeSet.has(projectId),
        pinned: pinnedSet.has(projectId),
        recent: recentSet.has(projectId),
      }));
    return { projects, truncated: false, notes: [] };
  }
};

export interface CloudConnectionMutationOptions {
  /** Set false when the caller (e.g. a UI mutation hook) runs `invalidateCloudConnection` once afterwards. */
  invalidate?: boolean;
}

export interface SelectProjectsOptions extends CloudConnectionMutationOptions {
  region?: string;
}

function disconnectedStatusFallback(client: HubClient, override: CloudOverride): CloudStatus {
  const projects = [...(override.projects ?? [])];
  return {
    provider: 'gcp',
    connected: false,
    credentialsFound: false,
    credentialType: null,
    account: null,
    project: projects[0] ?? null,
    projects,
    region: override.region ?? hubDefaultRegion(client),
    message: null,
  };
}

export interface SelectProjectsResult {
  status: CloudStatus;
  session?: HubSession;
}

/**
 * Replaces the active Google Cloud project list on the hub (`PUT /api/v1/settings/projects`)
 * and returns both the derived `CloudStatus` and the updated `HubSession` when the hub answered.
 * On remote read-only hubs (HTTP 403), stores the selection and recent list locally.
 */
export const selectProjects = async (
  client: HubClient,
  projects: string[],
  options?: SelectProjectsOptions,
): Promise<SelectProjectsResult> => {
  const cleaned = [...new Set(projects.map((p) => p.trim()).filter(Boolean))];
  const prev = overrideOf(client);
  const prevSession = peekHubSession(client);
  const prevActive = prev.projects ?? prevSession?.catalog_projects ?? [];
  let updatedSession: HubSession | undefined;
  let remoteRecents: string[] | null = null;
  try {
    updatedSession = await client.setProjects({ projects: cleaned });
  } catch (err) {
    if (!(err instanceof HubError && err.status === 403)) throw err;
    remoteRecents = recordRemoteRecent(prevActive, cleaned);
  }
  void clearKeptEvalRuns();
  const nextProjects = updatedSession?.catalog_projects ?? cleaned;
  const nextRecentProjects =
    remoteRecents ??
    updatedSession?.recent_projects ??
    mergeRecentList(prevActive, nextProjects, prev.recentProjects ?? prevSession?.recent_projects ?? []);
  const persistedLocally = Boolean(
    updatedSession && client.transport === 'http' && updatedSession.host === 'local',
  );
  const next: CloudOverride = {
    projects: persistedLocally ? null : nextProjects,
    region: options?.region?.trim() || prev.region,
    recentProjects: persistedLocally ? null : nextRecentProjects,
  };
  setCloudOverride(client, next);
  if (options?.invalidate === false) {
    const resolved = updatedSession ?? prevSession;
    return {
      status: resolved ? deriveCloudStatus(client, resolved, next) : disconnectedStatusFallback(client, next),
      session: updatedSession,
    };
  }
  // A project switch: `clearAgentsListCache` invalidates both agents-list and hub-session caches.
  clearAgentsListCache(client);
  return { status: await getCloudStatus(client), session: updatedSession };
};

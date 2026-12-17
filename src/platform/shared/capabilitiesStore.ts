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
 * Mode-free store of hub session host, read-only locks, and derived UI capabilities.
 *
 * Session fields (`host`, `capabilities.cloud_writes`, `capabilities.extension_actions`) come directly from
 * `hubKeys.session` via React Query, so initial loads, explicit refreshes, and SSE `'session'` invalidations
 * flow through one source of truth.
 */
import { useContext, useMemo, useSyncExternalStore } from 'react';
import { QueryClientContext, useQuery } from '@tanstack/react-query';
import {
  clearHubSessionCache,
  hubQueryClientFor,
  hubSessionQuery,
  onHubSessionResolved,
  peekHubSession,
  readHubSession,
  type HubClient,
  type HubHost,
  type HubSession,
} from '../../hub/index.ts';
import { useHubClient } from '../query/index.ts';
import {
  deriveCapabilities,
  readOnlyParam,
  type Capabilities,
  type CapabilitiesInput,
  type CapabilitiesOptions,
} from './capabilities.ts';
import {
  readSessionReadOnly,
  resetSessionReadOnlyForTests,
  subscribeSessionReadOnly,
  useSessionReadOnly,
} from './readOnlyStore.ts';

export type { Capabilities, CapabilitiesInput, CapabilitiesOptions };

interface SessionCapabilityFields {
  readonly host: HubHost;
  readonly cloudWrites: boolean;
  readonly actionExtensions: readonly string[];
}

const DEFAULT_SESSION_FIELDS: SessionCapabilityFields = {
  host: 'local',
  cloudWrites: true,
  actionExtensions: [],
};

function fieldsFromSession(session: HubSession | undefined): SessionCapabilityFields {
  if (!session) return DEFAULT_SESSION_FIELDS;
  const named = session.capabilities.extension_actions;
  return {
    host: session.host,
    cloudWrites: session.capabilities.cloud_writes,
    actionExtensions: Array.isArray(named) ? named.filter((n): n is string => typeof n === 'string') : [],
  };
}

let pageReadOnly =
  typeof window !== 'undefined' &&
  typeof window.location?.search === 'string' &&
  readOnlyParam(new URLSearchParams(window.location.search));
let imperativeSession: SessionCapabilityFields = DEFAULT_SESSION_FIELDS;
let hostOverride: HubHost | null = null;

interface InternalCapabilitiesState {
  readonly host: HubHost;
  readonly hostOverride: HubHost | null;
  readonly capsInput: CapabilitiesInput;
  readonly baseCapabilities: Capabilities;
}

function computeState(): InternalCapabilitiesState {
  const host: HubHost = hostOverride ?? imperativeSession.host;
  const remoteActionExtensions = host === 'remote' ? imperativeSession.actionExtensions : null;
  const capsInput: CapabilitiesInput = {
    host,
    cloudWrites: imperativeSession.cloudWrites,
    sessionReadOnly: readSessionReadOnly(),
    pageReadOnly,
    remoteActionExtensions,
  };
  return {
    host,
    hostOverride,
    capsInput,
    baseCapabilities: deriveCapabilities(capsInput),
  };
}

const sameList = (a: readonly string[] | null | undefined, b: readonly string[] | null | undefined): boolean =>
  a === b || (!!a && !!b && a.length === b.length && a.every((x, i) => x === b[i]));

let state: InternalCapabilitiesState = computeState();
const listeners = new Set<() => void>();

function syncState(): void {
  const next = computeState();
  if (
    next.host === state.host &&
    next.hostOverride === state.hostOverride &&
    next.capsInput.host === state.capsInput.host &&
    next.capsInput.cloudWrites === state.capsInput.cloudWrites &&
    next.capsInput.sessionReadOnly === state.capsInput.sessionReadOnly &&
    next.capsInput.pageReadOnly === state.capsInput.pageReadOnly &&
    sameList(next.capsInput.remoteActionExtensions, state.capsInput.remoteActionExtensions)
  ) {
    return;
  }
  state = next;
  listeners.forEach((l) => l());
}

subscribeSessionReadOnly(syncState);
onHubSessionResolved((_client, session) => {
  imperativeSession = fieldsFromSession(session);
  syncState();
});

export const subscribeCapabilities = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const getHubHost = (): HubHost => state.host;

/** Reads the current Host + `capabilities.cloud_writes` + read-only capability set (with optional route/host overrides). */
export function getCapabilities(opts?: CapabilitiesOptions): Capabilities {
  const urlReadOnly = Boolean(opts?.pageReadOnly) || (opts?.params ? readOnlyParam(opts.params) : false);
  const overrideHost = opts?.hostOverride ?? null;
  if (!urlReadOnly && !overrideHost) return state.baseCapabilities;
  return deriveCapabilities({
    ...state.capsInput,
    host: overrideHost ?? state.capsInput.host,
    pageReadOnly: Boolean(state.capsInput.pageReadOnly) || urlReadOnly,
  });
}

/** Sets whether the current page URL asks for read-only (`?readonly=1` / `?mode=manager|admin`). */
export function setPageReadOnly(on: boolean): void {
  pageReadOnly = on;
  syncState();
}

/** Synced by Diagnostics host-mode preview (`ExtensionHost.setHostMode`) so `'remote'` locks read-only consistently. */
export function setAccHostOverride(host: HubHost | null): void {
  hostOverride = host;
  syncState();
}

/** Reads `HubClient.getSession()` via the shared `hubKeys.session` query; `host === 'remote'` forces read-only. */
export async function refreshCapabilitiesSession(client: HubClient, _signal?: AbortSignal): Promise<HubSession | null> {
  try {
    return await readHubSession(client);
  } catch {
    return null;
  }
}

export function resetCapabilitiesForTests(): void {
  clearHubSessionCache();
  imperativeSession = DEFAULT_SESSION_FIELDS;
  hostOverride = null;
  pageReadOnly = false;
  resetSessionReadOnlyForTests();
  syncState();
}

const getInternalState = (): InternalCapabilitiesState => state;

function useActiveHubSession(client: HubClient): HubSession | undefined {
  const contextQc = useContext(QueryClientContext);
  const queryClient = contextQc ?? hubQueryClientFor(client);
  const { data } = useQuery(hubSessionQuery(client), queryClient);
  return data ?? peekHubSession(client);
}

/** React hook returning the current hub host (`'local'` or `'remote'`). */
export function useHubHost(): HubHost {
  const client = useHubClient();
  const session = useActiveHubSession(client);
  const current = useSyncExternalStore(subscribeCapabilities, getInternalState, getInternalState);
  return current.hostOverride ?? session?.host ?? DEFAULT_SESSION_FIELDS.host;
}

/** React hook returning the canonical Host + `capabilities.cloud_writes` + read-only capability set. */
export function useCapabilities(opts?: CapabilitiesOptions): Capabilities {
  const client = useHubClient();
  const session = useActiveHubSession(client);
  const current = useSyncExternalStore(subscribeCapabilities, getInternalState, getInternalState);
  const sessionReadOnly = useSessionReadOnly();
  const urlReadOnly = Boolean(opts?.pageReadOnly) || (opts?.params ? readOnlyParam(opts.params) : false);
  const effectiveHostOverride = opts?.hostOverride ?? null;
  return useMemo(() => {
    const fields = fieldsFromSession(session);
    const host: HubHost = effectiveHostOverride ?? current.hostOverride ?? fields.host;
    const remoteActionExtensions = host === 'remote' ? fields.actionExtensions : null;
    return deriveCapabilities({
      host,
      cloudWrites: fields.cloudWrites,
      sessionReadOnly,
      pageReadOnly: Boolean(current.capsInput.pageReadOnly) || urlReadOnly,
      remoteActionExtensions,
    });
  }, [session, current, sessionReadOnly, urlReadOnly, effectiveHostOverride]);
}

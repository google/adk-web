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

import { useCallback, useSyncExternalStore } from 'react';
import { hashKey, queryOptions, useQuery } from '@tanstack/react-query';
import {
  hubClientId,
  hubKeys,
  staleFor,
  type HubClient,
  type SignalDetailDoc,
  type SignalDetailQuery,
  type SignalRecord,
  type SignalsDoc,
  type SignalsQuery,
} from '../../hub/index.ts';
import { useHubClient, useHubQueryClient } from '../query/index.ts';

const SIGNALS_STALE_MS = staleFor('catalog');
const ACTIVE_STATES = new Set<SignalRecord['state']>(['open', 'acknowledged']);
const ISSUE_CATEGORIES = new Set<SignalRecord['category']>(['reliability', 'quality', 'deploy']);

type SignalsView = NonNullable<SignalsQuery['view']>;

interface SignalsStreamState {
  streaming: boolean;
  pending: number;
  attentionPending: number;
}

const IDLE_STREAM: SignalsStreamState = {
  streaming: false,
  pending: 0,
  attentionPending: 0,
};

/** Partial `signals/v1` documents published mid-stream before the final `result` arrives. */
const partialSignalsDocs = new WeakSet<SignalsDoc>();

export const isPartialSignalsDoc = (doc: SignalsDoc | undefined): boolean => !!doc && partialSignalsDocs.has(doc);

const streamStates = new Map<string, SignalsStreamState>();
const streamTokens = new Map<string, number>();
const streamListeners = new Map<string, Set<() => void>>();
let nextStreamToken = 1;

function emitStreamState(keyHash: string): void {
  const listeners = streamListeners.get(keyHash);
  if (!listeners) return;
  for (const listener of listeners) listener();
}

function setStreamState(keyHash: string, token: number, state: SignalsStreamState): void {
  if (streamTokens.get(keyHash) !== token) return;
  if (!state.streaming) {
    if (!streamStates.has(keyHash)) return;
    streamStates.delete(keyHash);
  } else {
    streamStates.set(keyHash, state);
  }
  emitStreamState(keyHash);
}

function subscribeStreamState(keyHash: string, listener: () => void): () => void {
  let set = streamListeners.get(keyHash);
  if (!set) {
    set = new Set();
    streamListeners.set(keyHash, set);
  }
  set.add(listener);
  return () => {
    set.delete(listener);
    if (set.size === 0) streamListeners.delete(keyHash);
  };
}

function getStreamState(keyHash: string): SignalsStreamState {
  return streamStates.get(keyHash) ?? IDLE_STREAM;
}

function matchesView(signal: SignalRecord, view: SignalsView): boolean {
  if (view === 'all') return true;
  if (view === 'attention') return Boolean(signal.admitted_to_attention);
  const active = ACTIVE_STATES.has(signal.state);
  if (view === 'issues') return active && ISSUE_CATEGORIES.has(signal.category);
  if (view === 'alerts') return active && signal.kind.endsWith('.alert');
  if (view === 'limits') return active && signal.category === 'cost';
  if (view === 'security') return active && signal.category === 'security';
  return true;
}

/** Filters a cached `view=all` `signals/v1` document down to `view` matching backend `ViewFilter`. */
export function filterSignalsByView(doc: SignalsDoc, view: SignalsView): SignalsDoc {
  if (view === 'all') return doc;
  return { ...doc, signals: doc.signals.filter((s) => matchesView(s, view)) };
}

export function signalsQuery(query?: SignalsQuery, client?: HubClient) {
  const resolvedClient = client;
  const normalized: SignalsQuery = query ?? {};
  const queryKey = hubKeys.signals(resolvedClient ? hubClientId(resolvedClient) : 0, normalized);
  const keyHash = hashKey(queryKey);
  return queryOptions<SignalsDoc, Error>({
    queryKey,
    queryFn: async ({ client: queryClient, signal }) => {
      if (!resolvedClient) throw new Error('signalsQuery requires a HubClient');
      if (!resolvedClient.supportsSignalsStream) {
        return resolvedClient.listSignals(normalized, signal);
      }
      const token = nextStreamToken++;
      streamTokens.set(keyHash, token);
      setStreamState(keyHash, token, { streaming: true, pending: 1, attentionPending: 1 });
      try {
        return await resolvedClient.listSignals(normalized, signal, {
          onSignals: (partial, progress) => {
            if (signal?.aborted || streamTokens.get(keyHash) !== token) return;
            partialSignalsDocs.add(partial);
            setStreamState(keyHash, token, {
              streaming: progress.pending > 0,
              pending: progress.pending,
              attentionPending: progress.attentionPending,
            });
            queryClient.setQueryData(queryKey, partial);
          },
        });
      } finally {
        setStreamState(keyHash, token, IDLE_STREAM);
      }
    },
    staleTime: (q) => (isPartialSignalsDoc(q.state.data) ? staleFor('live') : SIGNALS_STALE_MS),
    refetchOnWindowFocus: false,
    retry: false,
  });
}

/** Reads `GET /api/v1/signals` (`signals/v1`). */
export function useSignals(query?: SignalsQuery, options: { enabled?: boolean } = {}) {
  const client = useHubClient();
  const queryClient = useHubQueryClient();
  const requestedView: SignalsView = query?.view ?? 'all';
  const unfiltered = !query?.agent && !query?.category && !query?.state;
  const cacheQuery: SignalsQuery | undefined = unfiltered
    ? {
        view: 'all',
        ...(query?.project ? { project: query.project } : {}),
        ...(query?.catalog_project ? { catalog_project: query.catalog_project } : {}),
      }
    : query;
  const base = signalsQuery(cacheQuery, client);
  const keyHash = hashKey(base.queryKey);
  const streamState = useSyncExternalStore(
    useCallback((onStoreChange) => subscribeStreamState(keyHash, onStoreChange), [keyHash]),
    useCallback(() => getStreamState(keyHash), [keyHash]),
    () => IDLE_STREAM,
  );
  const selectView = useCallback((doc: SignalsDoc) => filterSignalsByView(doc, requestedView), [requestedView]);
  const queryResult = useQuery(
    {
      ...base,
      ...(unfiltered && requestedView !== 'all' ? { select: selectView } : {}),
      enabled: options.enabled ?? true,
    },
    queryClient,
  );
  return {
    ...queryResult,
    isStreaming: streamState.streaming,
    attentionSettled: !queryResult.isPending && (!streamState.streaming || streamState.attentionPending === 0),
  };
}

/** Reads `GET /api/v1/signals/detail` (`signal-detail/v1`) on demand for one expanded signal row. */
export function useSignalDetail(query: SignalDetailQuery, options: { enabled?: boolean } = {}) {
  const client = useHubClient();
  const queryClient = useHubQueryClient();
  const enabled = Boolean(query.id) && (options.enabled ?? true);
  return useQuery<SignalDetailDoc, Error>(
    {
      queryKey: hubKeys.signalDetail(hubClientId(client), query),
      queryFn: async ({ signal }) => {
        if (!client.getSignalDetail) {
          return {
            schema: 'signal-detail/v1',
            signal_id: query.id,
            vulnerabilities: [],
            notes: [],
          };
        }
        return client.getSignalDetail(query, signal);
      },
      enabled,
      staleTime: SIGNALS_STALE_MS,
      refetchOnWindowFocus: false,
      retry: false,
    },
    queryClient,
  );
}

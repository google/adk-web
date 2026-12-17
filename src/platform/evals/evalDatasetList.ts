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

// Canonical shared read for `GET /api/v1/agents/{agent}/evals/datasets`, so Overview, Datasets, Playground starters,
// and NewEvalRunDialog share both the React Query cache entry and any in-flight request.
import { queryOptions } from '@tanstack/react-query';
import { hubKeys, registeredHubQueryClient, staleFor } from '../../hub/index.ts';
import type { EvalDatasetDoc, EvalDatasetListDoc, EvalMetricListDoc, HubClient } from '../../hub/index.ts';

interface Flight {
  promise: Promise<EvalDatasetListDoc>;
  callers: number;
  abort: () => void;
}

const flightsOf = new WeakMap<HubClient, Map<string, Flight>>();

function withCallerAbort(
  promise: Promise<EvalDatasetListDoc>,
  signal?: AbortSignal,
): Promise<EvalDatasetListDoc> {
  if (!signal) return promise;
  if (signal.aborted) {
    return Promise.reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
  }
  return new Promise<EvalDatasetListDoc>((resolve, reject) => {
    const onAbort = () => reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (doc) => {
        signal.removeEventListener('abort', onAbort);
        resolve(doc);
      },
      (err) => {
        signal.removeEventListener('abort', onAbort);
        reject(err);
      },
    );
  });
}

function fetchEvalDatasetsInFlight(
  hub: HubClient,
  agent: string,
  signal?: AbortSignal,
): Promise<EvalDatasetListDoc> {
  if (signal?.aborted) {
    return Promise.reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
  }
  let flights = flightsOf.get(hub);
  if (!flights) flightsOf.set(hub, (flights = new Map()));
  let flight = flights.get(agent);
  if (!flight) {
    const controller = new AbortController();
    const call = signal ? hub.listEvalDatasets(agent, controller.signal) : hub.listEvalDatasets(agent);
    const promise = call.finally(() => {
      if (flights.get(agent) === flight) flights.delete(agent);
    });
    flight = { promise, callers: 0, abort: () => controller.abort() };
    flights.set(agent, flight);
  }
  const shared = flight;
  shared.callers += 1;
  if (!signal) return shared.promise;
  return new Promise<EvalDatasetListDoc>((resolve, reject) => {
    const leave = () => {
      if (--shared.callers === 0) {
        if (flights.get(agent) === shared) flights.delete(agent);
        shared.abort();
      }
      reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
    };
    signal.addEventListener('abort', leave, { once: true });
    shared.promise.then(
      (doc) => {
        signal.removeEventListener('abort', leave);
        resolve(doc);
      },
      (err) => {
        signal.removeEventListener('abort', leave);
        reject(err);
      },
    );
  });
}

export const evalDatasetsListQuery = (hub: HubClient, agent: string) =>
  queryOptions<EvalDatasetListDoc>({
    queryKey: hubKeys.evalDatasets(agent),
    queryFn: ({ signal }) => fetchEvalDatasetsInFlight(hub, agent, signal),
    staleTime: staleFor('detail'),
    retry: false,
  });

export const evalDatasetDetailQuery = (hub: HubClient, agent: string, datasetId: string) =>
  queryOptions<EvalDatasetDoc>({
    queryKey: hubKeys.evalDataset(agent, datasetId),
    queryFn: ({ signal }) => hub.getEvalDataset(agent, datasetId, signal),
    staleTime: staleFor('detail'),
    retry: false,
  });

export const evalMetricsQuery = (hub: HubClient, agent?: string) => {
  const target = agent || undefined;
  return queryOptions<EvalMetricListDoc>({
    queryKey: hubKeys.evalMetrics(target),
    queryFn: ({ signal }) => hub.listEvalMetrics(signal, target),
    staleTime: staleFor('detail'),
    retry: false,
  });
};

export function listEvalDatasetsShared(
  hub: HubClient,
  agent: string,
  signal?: AbortSignal,
): Promise<EvalDatasetListDoc> {
  const qc = registeredHubQueryClient();
  if (qc) return withCallerAbort(qc.fetchQuery(evalDatasetsListQuery(hub, agent)), signal);
  return fetchEvalDatasetsInFlight(hub, agent, signal);
}

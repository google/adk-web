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

// One `/evals/runs` read at a time per agent: the Eval page and the tab rules each ask for the
// same list, and on a large results location every extra read costs seconds. Callers that ask while one is in flight
// wait for it; the read stops only when every caller has aborted.
import { queryOptions } from '@tanstack/react-query';
import { HttpHubClient, hubKeys, readHubSession, registeredHubQueryClient, staleFor } from '../../hub/index.ts';
import type { EvalRunListDoc, HubClient, ReadQuery } from '../../hub/index.ts';
import { loadKeptEvalRuns, saveKeptEvalRuns, type KeptScope } from '../../hub/keptEvalRuns.ts';

interface Flight {
  promise: Promise<EvalRunListDoc>;
  callers: number;
  abort: () => void;
}

// Per client, so a swapped transport never waits on another's read.
const flightsOf = new WeakMap<HubClient, Map<string, Flight>>();

function withCallerAbort(
  promise: Promise<EvalRunListDoc>,
  signal?: AbortSignal,
): Promise<EvalRunListDoc> {
  if (!signal) return promise;
  if (signal.aborted) {
    return Promise.reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
  }
  return new Promise<EvalRunListDoc>((resolve, reject) => {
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

/** Who and where a kept list belongs to: this hub and the person it reads as. Null when it can't say (fixtures, no session), so nothing is kept or given back. */
async function keptScope(hub: HubClient): Promise<KeptScope | null> {
  if (hub.transport !== 'http') return null;
  try {
    const session = await readHubSession(hub);
    // A team instance read with no sign-in has no person to keep it for.
    if (session.host === 'remote' && !session.signed_in) return null;
    return { origin: hub instanceof HttpHubClient ? hub.origin : window.location.origin, email: session.email ?? '' };
  } catch {
    return null;
  }
}

/** The list kept from an earlier visit for this person, with when it was read. */
export async function keptEvalRuns(hub: HubClient, agent: string, query?: ReadQuery): Promise<{ doc: EvalRunListDoc; savedAt: number } | null> {
  const scope = await keptScope(hub);
  return scope ? loadKeptEvalRuns(scope, agent, query) : null;
}

function remember(hub: HubClient, agent: string, query: ReadQuery | undefined, doc: EvalRunListDoc): void {
  void keptScope(hub).then((scope) => scope && saveKeptEvalRuns(scope, agent, query, doc));
}

/** One read past the hub's cache and past any read in flight: what Refresh asks. Kept like any other read. */
export async function refreshEvalRuns(hub: HubClient, agent: string, query?: ReadQuery, signal?: AbortSignal): Promise<EvalRunListDoc> {
  const doc = await hub.listEvalRuns(agent, { ...query, refresh: true }, signal);
  remember(hub, agent, query, doc);
  if (!query) {
    registeredHubQueryClient()?.setQueryData(hubKeys.evalRuns(agent), doc);
  }
  return doc;
}

function fetchEvalRunsInFlight(hub: HubClient, agent: string, query?: ReadQuery, signal?: AbortSignal): Promise<EvalRunListDoc> {
  if (signal?.aborted) return Promise.reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
  let flights = flightsOf.get(hub);
  if (!flights) flightsOf.set(hub, (flights = new Map()));
  const key = JSON.stringify([agent, query ?? null]);
  let flight = flights.get(key);
  if (!flight) {
    const controller = new AbortController();
    const promise = hub
      .listEvalRuns(agent, query, controller.signal)
      .then((doc) => {
        remember(hub, agent, query, doc);
        return doc;
      })
      .finally(() => {
        if (flights.get(key) === flight) flights.delete(key);
      });
    flight = { promise, callers: 0, abort: () => controller.abort() };
    flights.set(key, flight);
  }
  const shared = flight;
  shared.callers += 1;
  if (!signal) return shared.promise;
  return new Promise<EvalRunListDoc>((resolve, reject) => {
    const leave = () => {
      if (--shared.callers === 0) {
        if (flights.get(key) === shared) flights.delete(key);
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

export const evalRunsListQuery = (hub: HubClient, agent: string) =>
  queryOptions<EvalRunListDoc>({
    queryKey: hubKeys.evalRuns(agent),
    queryFn: ({ signal }) => fetchEvalRunsInFlight(hub, agent, undefined, signal),
    staleTime: staleFor('detail'),
  });

/** Bypass the React Query `hubKeys.evalRuns` freshness window when actively polling a running eval, while updating that shared entry. */
export async function fetchEvalRunsFresh(
  hub: HubClient,
  agent: string,
  signal?: AbortSignal,
): Promise<EvalRunListDoc> {
  const doc = await fetchEvalRunsInFlight(hub, agent, undefined, signal);
  registeredHubQueryClient()?.setQueryData(hubKeys.evalRuns(agent), doc);
  return doc;
}

export function listEvalRunsShared(hub: HubClient, agent: string, query?: ReadQuery, signal?: AbortSignal): Promise<EvalRunListDoc> {
  if (!query) {
    const qc = registeredHubQueryClient();
    if (qc) return withCallerAbort(qc.fetchQuery(evalRunsListQuery(hub, agent)), signal);
  }
  return fetchEvalRunsInFlight(hub, agent, query, signal);
}

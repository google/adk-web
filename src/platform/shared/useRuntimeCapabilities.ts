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

// Runtime capability flags from `GET /api/v1/info` (`HubInfo.runtimes`).
// Each control gates on the OpenAPI route it calls instead of one umbrella flag.
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useActivityFeedState } from '../../hub/activityStore.ts';
import { findRuntimeInfo, hubClientId, hubInfoQuery, hubKeys, isLocalRuntimeSupported, type RuntimeInfo } from '../../hub/index.ts';
import { useHubClient } from '../query/index.ts';

// Backoff schedule (~10.5 s total) covering cold remote Cloud Run capability probes.
export const PENDING_RUNTIME_POLL_DELAYS_MS: readonly number[] = [600, 1000, 1500, 2200, 2600, 2600];

const SESSION_TRACE_ROUTE_RE = /^GET \/debug\/trace\/session\/\{[^/]+\}$/;
const EVENT_TRACE_ROUTE_RE = /^GET \/debug\/trace\/\{[^/]+\}$/;

export interface RuntimeCapabilities {
  runtimeInfo: RuntimeInfo | null;
  /** True while `/api/v1/info` is still loading its initial payload. */
  infoPending: boolean;
  /** True while a deployed runtime's initial capability probe is still in flight on the hub. */
  pending: boolean;
  /** True when `pending` stayed true past the bounded polling budget (so a later answer may trigger one more re-read). */
  pendingExhausted: boolean;
  /** True when the runtime serves `GET /debug/trace/session/{session_id}`. */
  sessionTrace: boolean;
  /** True when the runtime serves `GET /debug/trace/{event_id}`. */
  eventTrace: boolean;
  /** True when the local runtime records hub-readable local ATIF traces (`artifacts/agent_events/`). */
  localTraces: boolean;
  /** False when the hub reports that local HTTP runtime execution is unsupported for this agent's language. */
  localRuntimeSupported: boolean;
  /** Detected local agent language from `hub-info/v1`, when present. */
  language: string | null;
}

export { isLocalRuntimeSupported };

/** `repo` is the page's, set only when two local repos share the agent's name. */
export function useRuntimeCapabilities(app: string, env?: string, repo?: string | null): RuntimeCapabilities {
  const hub = useHubClient();
  const agent = app.split('__variant_')[0];
  const scopeKey = `${agent}|${env ?? ''}|${repo ?? ''}`;
  const queryClient = useQueryClient();
  const [pollBase, setPollBase] = useState<{ key: string; baseAttempts: number | null }>({
    key: scopeKey,
    baseAttempts: null,
  });

  const feedState = useActivityFeedState();
  const infoKey = hubKeys.info(hubClientId(hub));
  const info = useQuery({
    ...hubInfoQuery(hub),
    enabled: Boolean(app),
    refetchInterval: (query) => {
      if (feedState === 'live') return false;
      const current = findRuntimeInfo(query.state.data?.runtimes, agent, env, repo);
      if (!current?.pending) return false;
      const attempts = query.state.dataUpdateCount + query.state.errorUpdateCount;
      const base = pollBase.key === scopeKey ? pollBase.baseAttempts : null;
      const retriesUsed = base === null ? 0 : Math.max(0, attempts - base);
      if (retriesUsed >= PENDING_RUNTIME_POLL_DELAYS_MS.length) return false;
      return PENDING_RUNTIME_POLL_DELAYS_MS[retriesUsed];
    },
  });
  // Subscribe to every data/error update so tracked-query optimization never skips an identical pending payload.
  void info.dataUpdatedAt;
  void info.errorUpdatedAt;
  const infoPending = Boolean(app) && info.isPending && info.fetchStatus !== 'idle';
  const runtimeInfo = app ? findRuntimeInfo(info.data?.runtimes, agent, env, repo) : null;
  const localRuntimeSupported = runtimeInfo?.local_runtime_supported !== false;
  const language = runtimeInfo?.language ?? null;
  const pending = Boolean(runtimeInfo?.pending);
  const queryState = queryClient.getQueryState(infoKey);
  const attempts = (queryState?.dataUpdateCount ?? 0) + (queryState?.errorUpdateCount ?? 0);

  // Track the attempt count where `pending` began for the active scope, resetting on scope switch or settle.
  let effectiveBase = pollBase.baseAttempts;
  if (pollBase.key !== scopeKey) {
    effectiveBase = pending ? attempts : null;
    setPollBase({ key: scopeKey, baseAttempts: effectiveBase });
  } else if (!pending && pollBase.baseAttempts !== null) {
    effectiveBase = null;
    setPollBase({ key: scopeKey, baseAttempts: null });
  } else if (pending && pollBase.baseAttempts === null) {
    effectiveBase = attempts;
    setPollBase({ key: scopeKey, baseAttempts: attempts });
  }

  const retriesUsed = pending && effectiveBase !== null ? Math.max(0, attempts - effectiveBase) : 0;
  const pendingExhausted = pending && retriesUsed >= PENDING_RUNTIME_POLL_DELAYS_MS.length;

  // Fail closed when local execution is unsupported or the runtime is absent, pending, or unreachable.
  if (!localRuntimeSupported || !runtimeInfo || pending || !runtimeInfo.reachable) {
    return {
      runtimeInfo,
      infoPending,
      pending: localRuntimeSupported ? pending : false,
      pendingExhausted: localRuntimeSupported ? pendingExhausted : false,
      sessionTrace: false,
      eventTrace: false,
      localTraces: false,
      localRuntimeSupported,
      language,
    };
  }
  const localTraces = runtimeInfo.local_traces ?? true;
  if (runtimeInfo.routes.length > 0) {
    return {
      runtimeInfo,
      infoPending,
      pending: false,
      pendingExhausted: false,
      sessionTrace: runtimeInfo.routes.some((r) => SESSION_TRACE_ROUTE_RE.test(r)),
      eventTrace: runtimeInfo.routes.some((r) => EVENT_TRACE_ROUTE_RE.test(r)),
      localTraces,
      localRuntimeSupported,
      language,
    };
  }
  return {
    runtimeInfo,
    infoPending,
    pending: false,
    pendingExhausted: false,
    sessionTrace: runtimeInfo.debug_trace,
    eventTrace: runtimeInfo.debug_trace,
    localTraces,
    localRuntimeSupported,
    language,
  };
}

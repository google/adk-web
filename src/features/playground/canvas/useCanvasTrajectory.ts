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

// One ATIF trajectory per Playground canvas session, shared by the Graph and Trace tabs.
//
// Sources in priority order:
//   1. Deployed ("Try it"): `useDeployedTrace`'s ATIF once telemetry lands, else `adkEventsToAtif` over
//      the chat's streamed events while telemetry is processing.
//   2. Local hub `env=local` tier (`artifacts/agent_events/<session_id>.jsonl`) when present and
//      covering every turn of the session.
//   3. Local in-memory OTel spans + session events via `adkRunToAtif` (live local turns, interim).
//   4. Session events alone via `adkEventsToAtif` (reopened or seeded local sessions with 0 in-memory spans,
//      interim).
//
// In-UI conversions stay unlabelled.
import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { agentId } from '../../../platform/core/runtimeScope.ts';
import { staleFor } from '../../../hub/index.ts';
import { HubError, useHubClient } from '../../../platform/query/index.ts';
import { getSessionTrace } from '../../traces/adkSessions.ts';
import type { AdkEvent } from '../../../platform/core/adkTypes.ts';
import { graphPathFromAtif, type GraphPath } from '../../inspector/graph/graphModel.ts';
import type { GraphRunOption } from '../../inspector/graph/GraphTab.tsx';
import { analyze } from '../../traces/atif/analyze.ts';
import type { AtifDocument, AtifModel } from '../../../platform/traces/atifModel.ts';
import { eventsToAtif } from '../../../platform/traces/coreSources.ts';
import { spansToAtif, runToAtif } from '../../../platform/traces/spansToAtif.ts';
import { buildTraceRuns, eventText, resolveInvocationGroups, type InvocationGroups, type TraceRun } from '../../traces/thread.ts';
import { chatTurns, type DeployedTrace } from '../useDeployedTrace.ts';

interface CanvasRunOption extends GraphRunOption {
  /** Matching live in-memory OTel run when the local runtime still holds spans for this run. */
  traceRun?: TraceRun;
  /** All live in-memory OTel runs stitched into this logical turn when pause continuations exist. */
  traceRuns?: readonly TraceRun[];
}

export interface CanvasTrajectoryInput {
  app: string;
  sessionId: string | null;
  events: readonly AdkEvent[];
  invocationId: string | null;
  local: boolean;
  sessionTrace?: boolean;
  localTraces?: boolean;
  running?: boolean;
  envId?: string;
  repo?: string | null;
  deployed?: DeployedTrace;
}

export interface CanvasTrajectory {
  /** Analyzed ATIF model for the active run (or full session for hub/deployed ATIF), shared by Graph and Trace. */
  model: AtifModel | null;
  /** Raw ATIF document behind `model` (used by Trace's Export ATIF action). */
  raw: AtifDocument | null;
  /** Runs available for the toolbar run picker across ATIF, live spans, or session events. */
  runs: readonly CanvasRunOption[];
  /** Index of the active run in `runs`, or -1 when there are no runs yet. */
  activeIndex: number;
  /** Active run's invocation id (null when the ATIF source carries no per-step invocation ids). */
  activeInvocationId: string | null;
  /** Graph path derived from `model` for `activeInvocationId`. */
  path: GraphPath | null;
  /** Matching live OTel span run when in-memory spans exist (drives Trace's OTel spans view). */
  spanRun: TraceRun | null;
  /** True when `model` came from the hub's `env=local` ATIF tier. */
  fromHubLocal: boolean;
  /** True while the initial trace query is loading with nothing yet to display. */
  loading: boolean;
  /** True once the underlying trace read has settled (used by Graph's arrival animation). */
  ready: boolean;
}

const isMissingTraceError = (err: unknown): boolean => {
  if (err instanceof HubError) {
    return err.status === 404 || err.status === 501 || err.code === 'not_found' || err.code === 'not_available' || err.code === 'not_supported';
  }
  return err instanceof Error && /not found|not available|not supported/i.test(err.message);
};

const stepInvocationId = (step: AtifModel['steps'][number]): string | undefined =>
  typeof step.extra?.invocation_id === 'string' && step.extra.invocation_id ? step.extra.invocation_id : undefined;

const indexPromptsByInvocation = (events: readonly AdkEvent[]): Map<string, string> => {
  const byInv = new Map<string, string>();
  for (const e of events) {
    if (e.partial || e.author !== 'user' || !e.invocationId || byInv.has(e.invocationId)) continue;
    const text = eventText(e);
    if (text.trim().length > 0) byInv.set(e.invocationId, text);
  }
  return byInv;
};

const promptForInvocations = (promptsByInv: ReadonlyMap<string, string>, invocationIds: readonly string[]): string => {
  for (const invocationId of invocationIds) {
    const prompt = promptsByInv.get(invocationId);
    if (prompt) return prompt;
  }
  return '';
};

const findRunIndex = (runs: readonly CanvasRunOption[], invocationId: string | null): number => {
  if (!invocationId) return -1;
  return runs.findIndex((r) => r.invocationId === invocationId || Boolean(r.invocationIds?.includes(invocationId)));
};

const runsFromAtif = (
  model: AtifModel,
  events: readonly AdkEvent[],
  spanRuns: readonly TraceRun[],
  groups: InvocationGroups,
): CanvasRunOption[] => {
  const byInv = new Map<string, TraceRun>();
  for (const r of spanRuns) if (r.invocationId) byInv.set(r.invocationId, r);
  const promptsByInv = indexPromptsByInvocation(events);

  const groupedOrder: string[] = [];
  const groupedMembers = new Map<string, string[]>();
  const groupedMemberSets = new Map<string, Set<string>>();
  const firstUserStepByCanonical = new Map<string, AtifModel['steps'][number]>();
  const stepsByInv = new Map<string, AtifModel['steps'][number][]>();
  for (const s of model.steps) {
    const rawId = stepInvocationId(s);
    if (!rawId) continue;
    let invSteps = stepsByInv.get(rawId);
    if (!invSteps) {
      invSteps = [];
      stepsByInv.set(rawId, invSteps);
    }
    invSteps.push(s);
    const canonical = groups.canonicalOf.get(rawId) ?? rawId;
    if (s.source === 'user' && !firstUserStepByCanonical.has(canonical)) {
      firstUserStepByCanonical.set(canonical, s);
    }
    let members = groupedMembers.get(canonical);
    let memberSet = groupedMemberSets.get(canonical);
    if (!members || !memberSet) {
      members = [];
      memberSet = new Set();
      groupedMembers.set(canonical, members);
      groupedMemberSets.set(canonical, memberSet);
      groupedOrder.push(canonical);
    }
    if (!memberSet.has(rawId)) {
      memberSet.add(rawId);
      members.push(rawId);
    }
  }
  if (groupedOrder.length > 0) {
    return groupedOrder.map((canonical) => {
      const members = groupedMembers.get(canonical) ?? [canonical];
      const knownMembers = groups.membersOf.get(canonical);
      const allInvIds = knownMembers ? [...new Set([...knownMembers, ...members])] : members;
      const memberTraces = allInvIds.map((id) => byInv.get(id)).filter((r): r is TraceRun => Boolean(r));
      const traceRun = memberTraces[0];
      const userStep = firstUserStepByCanonical.get(canonical);
      const prompt = promptForInvocations(promptsByInv, allInvIds) || userStep?.message.split('\n')[0]?.trim() || '';
      // Sum per-invocation active durations so human pause/approval wait time is excluded.
      let durationSum = 0;
      let hasDuration = false;
      for (const inv of allInvIds) {
        const invTrace = byInv.get(inv);
        if (invTrace?.totalMs !== undefined) {
          durationSum += invTrace.totalMs;
          hasDuration = true;
          continue;
        }
        const invSteps = stepsByInv.get(inv);
        if (!invSteps) continue;
        let firstTs: number | null = null;
        let lastTs: number | null = null;
        let tsCount = 0;
        for (const s of invSteps) {
          if (s.ts === null) continue;
          if (firstTs === null) firstTs = s.ts;
          lastTs = s.ts;
          tsCount++;
        }
        if (tsCount >= 2 && firstTs !== null && lastTs !== null) {
          durationSum += Math.max(0, lastTs - firstTs);
          hasDuration = true;
        }
      }
      return {
        id: traceRun?.traceId ?? canonical,
        invocationId: canonical,
        invocationIds: allInvIds,
        prompt,
        durationMs: hasDuration ? durationSum : undefined,
        traceRun,
        ...(memberTraces.length > 0 ? { traceRuns: memberTraces } : {}),
      };
    });
  }

  return model.turns.map((t, idx) => ({
    id: `turn-${t.n}`,
    prompt: t.promptLine || t.ask,
    durationMs: t.startTs !== null && t.endTs !== null ? Math.max(0, t.endTs - t.startTs) : spanRuns[idx]?.totalMs,
    traceRun: spanRuns[idx],
  }));
};

const runsFromEvents = (events: readonly AdkEvent[], groups: InvocationGroups): CanvasRunOption[] => {
  const canonicalOrder: string[] = [];
  const seenCanonical = new Set<string>();
  const promptsByInv = new Map<string, string>();
  const timeRangeByInv = new Map<string, { min: number; max: number; count: number }>();

  for (const e of events) {
    if (e.partial || !e.invocationId) continue;
    const inv = e.invocationId;
    const canonical = groups.canonicalOf.get(inv) ?? inv;
    if (!seenCanonical.has(canonical)) {
      seenCanonical.add(canonical);
      canonicalOrder.push(canonical);
    }
    if (e.author === 'user' && !promptsByInv.has(inv)) {
      const text = eventText(e);
      if (text.trim().length > 0) promptsByInv.set(inv, text);
    }
    if (typeof e.timestamp === 'number' && Number.isFinite(e.timestamp)) {
      const cur = timeRangeByInv.get(inv);
      if (!cur) {
        timeRangeByInv.set(inv, { min: e.timestamp, max: e.timestamp, count: 1 });
      } else {
        if (e.timestamp < cur.min) cur.min = e.timestamp;
        if (e.timestamp > cur.max) cur.max = e.timestamp;
        cur.count++;
      }
    }
  }

  return canonicalOrder.map((canonical) => {
    const memberIds = groups.membersOf.get(canonical) ?? [canonical];
    // Sum active duration within each constituent invocation, excluding idle human wait between pauses.
    let durationSum = 0;
    let hasDuration = false;
    for (const inv of memberIds) {
      const range = timeRangeByInv.get(inv);
      if (range && range.count >= 2) {
        durationSum += Math.max(0, Math.round((range.max - range.min) * 1000));
        hasDuration = true;
      }
    }
    return {
      id: canonical,
      invocationId: canonical,
      invocationIds: memberIds,
      prompt: promptForInvocations(promptsByInv, memberIds),
      durationMs: hasDuration ? durationSum : undefined,
    };
  });
};

const runsFromSpans = (
  spanRuns: readonly TraceRun[],
  events: readonly AdkEvent[],
  groups: InvocationGroups,
): CanvasRunOption[] => {
  const promptsByInv = indexPromptsByInvocation(events);
  const groupedOrder: string[] = [];
  const groupedRuns = new Map<string, TraceRun[]>();
  for (const run of spanRuns) {
    const canonical = run.invocationId ? (groups.canonicalOf.get(run.invocationId) ?? run.invocationId) : run.traceId;
    let list = groupedRuns.get(canonical);
    if (!list) {
      list = [];
      groupedRuns.set(canonical, list);
      groupedOrder.push(canonical);
    }
    list.push(run);
  }
  return groupedOrder.map((key) => {
    const list = groupedRuns.get(key) ?? [];
    const first = list[0];
    const spanInvIds = list.map((r) => r.invocationId).filter((id): id is string => Boolean(id));
    const canonicalInv = first?.invocationId ? (groups.canonicalOf.get(first.invocationId) ?? first.invocationId) : undefined;
    const knownMembers = canonicalInv ? groups.membersOf.get(canonicalInv) : undefined;
    const allInvIds = knownMembers
      ? [...new Set([...knownMembers, ...spanInvIds])]
      : spanInvIds.length > 0
        ? [...new Set(spanInvIds)]
        : undefined;
    const totalMs = list.reduce((sum, r) => sum + (r.totalMs ?? 0), 0);
    return {
      id: first?.traceId ?? key,
      invocationId: canonicalInv,
      invocationIds: allInvIds,
      prompt: allInvIds ? promptForInvocations(promptsByInv, allInvIds) : '',
      durationMs: list.some((r) => r.totalMs !== undefined) ? totalMs : undefined,
      traceRun: first,
      traceRuns: list,
    };
  });
};

const analyzeSafe = (raw: AtifDocument | null): AtifModel | null => {
  if (!raw) return null;
  const res = analyze(raw);
  return res.ok && res.model.steps.length > 0 ? res.model : null;
};

export function useCanvasTrajectory({
  app,
  sessionId,
  events,
  invocationId,
  local,
  sessionTrace,
  localTraces = true,
  running = false,
  envId,
  repo,
  deployed,
}: CanvasTrajectoryInput): CanvasTrajectory {
  const hub = useHubClient();
  const canTrace = !deployed && (sessionTrace ?? local);
  const turns = useMemo(() => chatTurns(events), [events]);

  // 1. Live in-memory OTel spans (shared query key with AdkPlaygroundView).
  const spanQuery = useQuery({
    queryKey: envId
      ? ['adk', 'trace', app, sessionId, envId]
      : repo
        ? ['adk', 'trace', app, sessionId, repo]
        : ['adk', 'trace', app, sessionId],
    queryFn: () => getSessionTrace(hub, app, sessionId!, envId, repo),
    enabled: !!sessionId && canTrace && !running,
    staleTime: staleFor('activity'),
  });

  // 2. Durable local `env=local` ATIF from hub (`artifacts/agent_events/<session_id>.jsonl`).
  const localHubQuery = useQuery<AtifDocument | null>({
    queryKey: repo
      ? ['adk', 'local-trace-atif', app, sessionId, turns, repo]
      : ['adk', 'local-trace-atif', app, sessionId, turns],
    queryFn: async ({ signal }) => {
      try {
        const doc = await hub.getTrace(agentId(app), sessionId!, { env: 'local', atif: '2' }, signal);
        return doc as unknown as AtifDocument;
      } catch (err) {
        if (isMissingTraceError(err)) return null;
        throw err;
      }
    },
    enabled: !deployed && local && localTraces && !!sessionId,
    retry: false,
    refetchOnWindowFocus: false,
  });

  return useMemo<CanvasTrajectory>(() => {
    const groups = resolveInvocationGroups(events);

    // ── Deployed ("Try it") ──────────────────────────────────────────────────
    if (deployed) {
      const chatRaw = sessionId && events.length > 0 ? eventsToAtif(events, { app, sessionId }) : null;
      const chatModel = analyzeSafe(chatRaw);
      const telemetryRuns = deployed.atif ? runsFromAtif(deployed.atif, events, [], groups) : [];
      const telemetryInvIds = new Set(
        telemetryRuns.flatMap((r) => (r.invocationIds?.length ? r.invocationIds : r.invocationId ? [r.invocationId] : [])),
      );
      const chatRuns = chatModel ? runsFromAtif(chatModel, events, [], groups) : [];
      // Keep ingested telemetry runs, and immediately append any newer streamed chat turns while Cloud Trace catches up.
      const runs =
        telemetryRuns.length > 0
          ? telemetryInvIds.size > 0
            ? [
                ...telemetryRuns,
                ...chatRuns.filter((r) => {
                  const ids = r.invocationIds?.length ? r.invocationIds : r.invocationId ? [r.invocationId] : [];
                  return ids.length > 0 && !ids.some((id) => telemetryInvIds.has(id));
                }),
              ]
            : chatRuns.length > telemetryRuns.length
              ? [...telemetryRuns, ...chatRuns.slice(telemetryRuns.length)]
              : telemetryRuns
          : chatRuns;
      const picked = findRunIndex(runs, invocationId);
      const activeIndex = picked >= 0 ? picked : runs.length - 1;
      const active = runs[activeIndex];
      const activeInvocationId = active?.invocationId ?? invocationId ?? null;
      const activeInvocationIds = active?.invocationIds ?? (activeInvocationId ? [activeInvocationId] : null);
      const activeInTelemetry = Boolean(
        deployed.atif &&
          (activeInvocationIds
            ? activeInvocationIds.some((id) => telemetryInvIds.has(id))
            : activeIndex >= 0 && activeIndex < telemetryRuns.length),
      );
      const model = activeInTelemetry ? deployed.atif : (chatModel ?? deployed.atif);
      const raw =
        activeInTelemetry && deployed.atif
          ? (deployed.atif.native?.document ?? deployed.atif.raw)
          : ((chatModel ? chatRaw : null) ?? deployed.atif?.native?.document ?? deployed.atif?.raw ?? null);
      const path = graphPathFromAtif(model, activeInvocationIds);
      return {
        model,
        raw,
        runs,
        activeIndex,
        activeInvocationId,
        path,
        spanRun: null,
        fromHubLocal: false,
        loading: false,
        ready: Boolean(model),
      };
    }

    // ── Local session ────────────────────────────────────────────────────────
    const spanRuns = canTrace ? buildTraceRuns(spanQuery.data ?? []) : [];
    const localHubModel = analyzeSafe(localHubQuery.data ?? null);
    const useHubLocal = Boolean(localHubModel && (turns === 0 || localHubModel.turns.length >= turns));

    if (useHubLocal && localHubModel) {
      const runs = runsFromAtif(localHubModel, events, spanRuns, groups);
      const picked = findRunIndex(runs, invocationId);
      const activeIndex = picked >= 0 ? picked : runs.length - 1;
      const active = runs[activeIndex];
      const activeInvocationId = active?.invocationId ?? invocationId ?? null;
      const path = graphPathFromAtif(localHubModel, active?.invocationIds ?? activeInvocationId);
      return {
        model: localHubModel,
        raw: localHubModel.native?.document ?? localHubModel.raw,
        runs,
        activeIndex,
        activeInvocationId,
        path,
        spanRun: active?.traceRun ?? null,
        fromHubLocal: true,
        loading: false,
        ready: localHubQuery.isSuccess,
      };
    }

    if (spanRuns.length > 0 && sessionId) {
      const runs = runsFromSpans(spanRuns, events, groups);
      const picked = findRunIndex(runs, invocationId);
      const activeIndex = picked >= 0 ? picked : runs.length - 1;
      const active = runs[activeIndex];
      const spanRun = active?.traceRun ?? null;
      const activeInvocationId = active?.invocationId ?? null;
      const activeInvocationIds = active?.invocationIds ?? (activeInvocationId ? [activeInvocationId] : undefined);
      const spanList = (active?.traceRuns ?? (spanRun ? [spanRun] : [])).flatMap((r) => r.rows.map((row) => row.span));
      const raw =
        spanRun
          ? events.length > 0
            ? runToAtif(events, spanList, { app, sessionId, invocationId: activeInvocationId, invocationIds: activeInvocationIds })
            : spansToAtif(spanList, { app, sessionId, invocationId: activeInvocationId })
          : null;
      const model = analyzeSafe(raw);
      const path = graphPathFromAtif(model, activeInvocationIds ?? activeInvocationId);
      return {
        model,
        raw,
        runs,
        activeIndex,
        activeInvocationId,
        path,
        spanRun,
        fromHubLocal: false,
        loading: false,
        ready: spanQuery.isSuccess,
      };
    }

    // Reopened / seeded local session with 0 in-memory spans and no hub `env=local` file:
    // interim fallback over session events.
    if (sessionId && events.length > 0 && !spanQuery.isLoading) {
      const runs = runsFromEvents(events, groups);
      const picked = findRunIndex(runs, invocationId);
      const activeIndex = picked >= 0 ? picked : runs.length - 1;
      const active = runs[activeIndex];
      const activeInvocationId = active?.invocationId ?? invocationId ?? null;
      const activeInvocationIds = active?.invocationIds ?? (activeInvocationId ? [activeInvocationId] : undefined);
      const raw = eventsToAtif(events, {
        app,
        sessionId,
        invocationId: activeInvocationId,
        invocationIds: activeInvocationIds,
      });
      const model = analyzeSafe(raw);
      const path = graphPathFromAtif(model, activeInvocationIds ?? activeInvocationId);
      return {
        model,
        raw,
        runs,
        activeIndex,
        activeInvocationId,
        path,
        spanRun: null,
        fromHubLocal: false,
        loading: false,
        ready: true,
      };
    }

    return {
      model: null,
      raw: null,
      runs: [],
      activeIndex: -1,
      activeInvocationId: null,
      path: null,
      spanRun: null,
      fromHubLocal: false,
      loading: Boolean(sessionId && canTrace && spanQuery.isLoading),
      ready: !canTrace || spanQuery.isSuccess,
    };
  }, [app, sessionId, events, invocationId, canTrace, deployed, turns, spanQuery.data, spanQuery.isLoading, spanQuery.isSuccess, localHubQuery.data, localHubQuery.isSuccess]);
}

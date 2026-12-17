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
 * Operate -> Traces router (`AdkTracesRoute`):
 *   - Redirects unscoped `?trace=` links (no agent in the path) back to the list via `withoutRun`.
 *   - Routes extension-owned / archetype / ATIF fixture `?trace=` runs (e.g. `<env>:<k>:<file>`, `*.atif.json`,
 *     extension row / scope links) to `AdkTraceRunPage` so strict extension lens & archetype sections remain intact.
 *   - Routes `?session=`, `?atif=`, and ADK / Cloud Trace `?trace=` inspections to `AdkTracesView` (Stage 1 list
 *     and Stage 2). Both draw the one trajectory view; a leftover `?view=` is ignored.
 */
import React, { useMemo } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { HubError, isFixtureTransport, isLocalRuntimeSupported, readHubInfo } from '../../../hub/index.ts';
import { useHubClient, type HubClient } from '../../../platform/query/index.ts';
import { useAgentRows } from '../../../platform/fleet/useHubAgents.ts';
import { useRowScope, useApp } from '../../../platform/core/state.ts';
import { getSession, getSessionTrace, listSessions } from '../adkSessions.ts';
import type { AdkEvent, AdkSpan } from '../../../platform/core/adkTypes.ts';
import { dataAdapterTraceFixtures } from '../../../platform/core/dataAdapterSamples.ts';
import { isExtensionRow, isGroupRow, isUnlisted } from '../../../platform/core/extensionRowsModel.ts';
import { buildTraceRuns } from '../thread.ts';
import { getCapabilities } from '../../../platform/shared/capabilitiesStore.ts';
import { AsyncSurface, type AsyncSource } from '../../../platform/asyncState/index.ts';
import { TracesView } from '../TracesView.tsx';
import { analyze } from '../atif/analyze.ts';
import type { RunRef } from '../../../platform/traces/contract.ts';
import { defaultTraceSourceContext, seenTraceRow, TraceSourceError, traceSourceFor } from '../data/traceSource.ts';
import { openOutline } from '../data/openTrace.ts';
import { fixturesFor } from '../fixtures/index.ts';
import { parseSampleRunId } from '../list/sampleRuns.ts';
import { sessionToAtif } from '../../../platform/traces/spansToAtif.ts';
import { TraceRunPage, useTraceParam } from './TraceRunPage.tsx';
import { loadTraceRun, TraceLoadError, TraceRefusedError, type LoadedRun, type TraceRunLoader } from './loadRun.ts';
import { fillCopy } from './traceRunModel.ts';
import {
  ACC_INSPECTOR_TRACES_EMPTY_BODY,
  ACC_INSPECTOR_TRACES_EMPTY_TITLE,
  ACC_STAGE_CLEAR_FILTER,
  ACC_TRACES_LOADING,
  TRACES_RUN_PARSE_ERROR,
} from '../../../copy.ts';

interface RememberedPlaygroundRun {
  app: string;
  runId: string;
  sessionId: string;
  invocationId?: string;
  userId?: string;
  env?: string;
  events?: readonly AdkEvent[];
  spans?: readonly AdkSpan[];
}

const rememberedRuns = new Map<string, RememberedPlaygroundRun>();
const SESSION_STORAGE_PREFIX = 'acc.playground.run:';

const runKey = (app: string, runId: string) => `${app}|${runId}`;

export function rememberPlaygroundRun(entry: RememberedPlaygroundRun): void {
  const key = runKey(entry.app, entry.runId);
  rememberedRuns.set(key, entry);
  try {
    window.sessionStorage.setItem(
      `${SESSION_STORAGE_PREFIX}${key}`,
      JSON.stringify({
        sessionId: entry.sessionId,
        invocationId: entry.invocationId,
        userId: entry.userId,
        env: entry.env,
      }),
    );
  } catch {
    /* ignore storage quota or SSR errors */
  }
}

export function clearRememberedPlaygroundRuns(): void {
  rememberedRuns.clear();
}

function readRememberedRun(app: string, runId: string): RememberedPlaygroundRun | undefined {
  const key = runKey(app, runId);
  const mem = rememberedRuns.get(key);
  if (mem) return mem;
  try {
    const raw = window.sessionStorage.getItem(`${SESSION_STORAGE_PREFIX}${key}`);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as Partial<RememberedPlaygroundRun>;
    if (typeof parsed.sessionId === 'string' && parsed.sessionId) {
      return {
        app,
        runId,
        sessionId: parsed.sessionId,
        invocationId: typeof parsed.invocationId === 'string' ? parsed.invocationId : undefined,
        userId: typeof parsed.userId === 'string' ? parsed.userId : undefined,
        env: typeof parsed.env === 'string' ? parsed.env : undefined,
      };
    }
  } catch {
    /* ignore */
  }
  return undefined;
}

const isPlaygroundRunId = (app: string, runId: string): boolean =>
  runId.startsWith('local:') || /^e-[0-9a-fA-F-]{8,}$/.test(runId) || Boolean(readRememberedRun(app, runId));

async function loadSessionRun(client: HubClient, app: string, runId: string, env?: string): Promise<LoadedRun | null> {
  try {
    const remembered = readRememberedRun(app, runId);
    const effEnv =
      (env && env !== 'local' ? env : undefined) ??
      (remembered?.env && remembered.env !== 'local' ? remembered.env : undefined);
    // Deployed runs read from Route 8 (or in-tab `remembered` stream snapshots), never the runtime session store.
    const canReadSessionStore = !effEnv && !getCapabilities().isRemote;
    const userId = remembered?.userId || 'user';
    let sessionId = remembered?.sessionId || '';
    let invocationId: string | undefined = remembered?.invocationId;

    if (!sessionId) {
      if (runId.startsWith('local:')) {
        const rest = runId.slice('local:'.length);
        const colonIdx = rest.indexOf(':');
        if (colonIdx >= 0) {
          sessionId = rest.slice(0, colonIdx);
          invocationId = rest.slice(colonIdx + 1) || undefined;
        } else {
          sessionId = rest;
        }
      } else if (canReadSessionStore) {
        const info = await readHubInfo(client).catch(() => null);
        if (isLocalRuntimeSupported(info?.runtimes, app)) {
          const sessions = await listSessions(client, app, userId, effEnv).catch(() => []);
          const direct = sessions.find((s) => s.id === runId);
          if (direct) {
            sessionId = direct.id;
          } else {
            for (const s of sessions) {
              const full = s.events?.length ? s : await getSession(client, app, userId, s.id, effEnv).catch(() => null);
              if (full?.events?.some((e) => e.invocationId === runId)) {
                sessionId = s.id;
                invocationId = runId;
                break;
              }
            }
            if (!sessionId) {
              for (const s of sessions) {
                const traceSpans = await getSessionTrace(client, app, s.id, effEnv).catch(() => [] as AdkSpan[]);
                if (buildTraceRuns(traceSpans).some((r) => r.invocationId === runId || r.traceId === runId)) {
                  sessionId = s.id;
                  invocationId = runId;
                  break;
                }
              }
            }
          }
        }
      }
    }

    if (!sessionId && !remembered?.events?.length && !remembered?.spans?.length) return null;

    const [fetchedSession, fetchedSpans] =
      sessionId && canReadSessionStore
        ? await Promise.all([
            getSession(client, app, userId, sessionId, effEnv).catch(() => null),
            getSessionTrace(client, app, sessionId, effEnv).catch(() => [] as AdkSpan[]),
          ])
        : [null, [] as AdkSpan[]];

    const events: AdkEvent[] = fetchedSession?.events?.length ? fetchedSession.events : [...(remembered?.events ?? [])];
    const allSpans: AdkSpan[] = fetchedSpans.length > 0 ? fetchedSpans : [...(remembered?.spans ?? [])];
    if (events.length === 0 && allSpans.length === 0) return null;

    const targetInv = invocationId ?? (runId !== sessionId && !runId.startsWith('local:') ? runId : undefined);
    const runSpans =
      targetInv && allSpans.length > 0
        ? (buildTraceRuns(allSpans).find((r) => r.invocationId === targetInv || r.traceId === targetInv)?.rows.map((r) => r.span) ?? [])
        : allSpans;

    const effSessionId = sessionId || runId;
    const raw = sessionToAtif(events, runSpans, { app, sessionId: effSessionId, invocationId: targetInv });
    if (!raw.steps.length) return null;
    const result = analyze(raw);
    if (result.ok === false) return null;
    const model = result.model;
    return {
      ref: {
        app,
        runId,
        source: effEnv ? 'deployed' : 'local',
        env: effEnv ?? 'local',
        startedAt: model.summary.start ?? undefined,
      },
      model,
    };
  } catch {
    return null;
  }
}

export const loadListRun = async (
  client: HubClient,
  ...[app, runId, ingest, env, scope, trajectory]: Parameters<TraceRunLoader>
): ReturnType<TraceRunLoader> => {
  const trySessionFirst = isPlaygroundRunId(app, runId);
  if (trySessionFirst) {
    const sessionRun = await loadSessionRun(client, app, runId, env);
    if (sessionRun) return sessionRun;
  }
  let hubErr: HubError | null = null;
  const onReadError = (err: unknown) => {
    if (err instanceof TraceSourceError && err.code === 'refused') throw new TraceRefusedError(err.message);
    if (err instanceof HubError) {
      hubErr = err;
      return null;
    }
    throw err;
  };
  const source = traceSourceFor(client, defaultTraceSourceContext(app, ingest));
  // The outline first; the whole document where the source has no outline route or the run is small.
  const light = await openOutline(source, app, runId, { env, scope, trajectory }).catch(onReadError);
  const raw = light ?? (await source.getTrace(app, runId, { env, scope }).catch(onReadError));
  if (!raw) {
    const fixtureRun = await loadTraceRun(app, runId, ingest);
    if (fixtureRun) return fixtureRun;
    if (!trySessionFirst) {
      const sessionRun = await loadSessionRun(client, app, runId, env);
      if (sessionRun) return sessionRun;
    }
    if (hubErr) throw new TraceLoadError((hubErr as HubError).message);
    return null;
  }
  const result = analyze(raw, { trajectory });
  if (result.ok === false) throw new TraceLoadError(fillCopy(TRACES_RUN_PARSE_ERROR, { error: result.error }));
  const model = result.model;
  const seen = seenTraceRow(app, runId);
  const listedStart = seen ? Date.parse(seen.row.start) : NaN;
  const runEnv = seen?.env ?? env ?? parseSampleRunId(runId)?.envId;
  const ref: RunRef = {
    app,
    runId,
    source: seen?.row.source ?? 'fixture',
    ...(runEnv ? { env: runEnv } : {}),
    startedAt: Number.isFinite(listedStart) ? listedStart : (model.summary.start ?? undefined),
    ...(seen?.row.attrs ? { attrs: seen.row.attrs } : {}),
  };
  return { ref, model };
};

/** The query without the run: `?trace=` and the run's `env` go, the rest stays. */
export const withoutRun = (search: string): string => {
  const next = new URLSearchParams(search);
  next.delete('trace');
  next.delete('env');
  next.delete('trajectory');
  const rest = next.toString();
  return rest ? `?${rest}` : '';
};

const isAtifOrFixtureRunId = (app: string, runId: string): boolean => {
  if (parseSampleRunId(runId) !== null) return true;
  if (/\.(atif\.json|jsonl|json)$/i.test(runId)) return true;
  if (fixturesFor(app).some((f) => f.file === runId)) return true;
  if (__ACC_DEMO__ && dataAdapterTraceFixtures.runs[app]?.some((f) => f.file === runId)) return true;
  const seen = seenTraceRow(app, runId);
  if (seen && (seen.row.source === 'fixture' || seen.row.source === 'platform' || seen.row.status === 'waiting' || Boolean(seen.row.attrs))) {
    return true;
  }
  return false;
};

export const TracesRoute: React.FC = () => {
  const hub = useHubClient();
  const { app, runId, env, clear } = useTraceParam();
  const scope = useRowScope();
  const location = useLocation();
  const samples = __ACC_DEMO__ && isFixtureTransport(hub);
  const load = useMemo<TraceRunLoader>(() => (...a) => loadListRun(hub, ...a), [hub]);

  const scoped = useApp();
  const immediateExtOrAtif = Boolean(
    runId &&
      scoped &&
      (isAtifOrFixtureRunId(app, runId) || Boolean(scope.fleet && scope.target)),
  );

  const agentRows = useAgentRows({ enabled: Boolean(runId && scoped && !immediateExtOrAtif && !samples) });

  const mine = (agentRows.data ?? []).filter((r) => r.agent === app);
  const isExtOwnedAgent =
    !mine.some((r) => !isExtensionRow(r) && !isUnlisted(r)) &&
    mine.some((r) => isExtensionRow(r) && !isGroupRow(r));
  const useRunPage = immediateExtOrAtif || isExtOwnedAgent;
  const rowsPending = !samples && !immediateExtOrAtif && agentRows.isLoading;

  const routeSource = useMemo<AsyncSource<boolean>>(
    () => ({
      data: rowsPending ? undefined : useRunPage,
      isPending: rowsPending,
      error: null,
      isEmpty: () => false,
    }),
    [rowsPending, useRunPage],
  );

  if (runId && !scoped) {
    return <Navigate to={{ pathname: location.pathname, search: withoutRun(location.search) }} replace />;
  }

  if (!runId) {
    return <TracesView />;
  }

  return (
    <AsyncSurface
      id="adk-traces"
      source={routeSource}
      resetKey={`${app}|${runId}`}
      loading={{ id: 'adk-traces-loading', label: ACC_TRACES_LOADING }}
      empty={{
        id: 'adk-traces-empty',
        scene: 'traces',
        scope: 'page',
        title: ACC_INSPECTOR_TRACES_EMPTY_TITLE,
        body: ACC_INSPECTOR_TRACES_EMPTY_BODY,
        action: { label: ACC_STAGE_CLEAR_FILTER, onClick: clear },
      }}
    >
      {(runPage) =>
        runPage ? (
          <TraceRunPage key={`${app}|${runId}`} app={app} runId={runId} env={env} onBack={clear} load={load} />
        ) : (
          <TracesView />
        )
      }
    </AsyncSurface>
  );
};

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
 * The Traces source interface: one interface for every place trajectories live (local runs, a
 * `gs://` prefix, a BigQuery dataset, Cloud Trace, a platform extension's store such as Substrate's
 * agent trajectories), shaped like the hub routes that serve them (`schemas/trace-list-v1.schema.json`):
 *
 *   route 7  `GET /api/v1/agents/{agent}/traces?env=`  → `listTraces(agent, {env})`, a `trace-list/v1`
 *   route 8  `GET /api/v1/agents/{agent}/traces/{id}`  → `getTrace(agent, id)`, an ATIF document
 *
 * The list and the run page call `traceSourceFor`. Under the fixture transport it answers from the sample
 * runs below; with any other `HubClient` it reads routes 7 and 8 (`hubTraceSource`), so the hub build never
 * shows sample data. `setTraceSourceFactory` swaps either for a test.
 *
 * `source` on the list query is a proposed parameter: a platform source (Substrate) lists its own
 * runs beside core telemetry, never mixed with it, so a run appears once.
 */
import { isFixtureTransport, type TraceOutlineDoc, type TraceStepsDoc } from '../../../hub/index.ts';
import type { HubClient } from '../../../platform/query/index.ts';
import { agentEnvironments, type AgentEnvironmentBinding } from '../../../hub/fixtureEnvironments.ts';
import { analyze } from '../atif/analyze.ts';
import type { AtifDocument, AtifRaw } from '../../../platform/traces/atifModel.ts';
import type { RunRef, TraceIngestFormat, TraceSourceSpec } from '../../../platform/traces/contract.ts';
import { listSampleRuns, loadSampleRun, parseSampleRunId, type TraceIngest } from '../list/sampleRuns.ts';
import type { ExtensionSpec } from '../../../platform/extensions/spec.ts';
import { defaultExtensionSpecs } from '../../../platform/extensions/index.ts';
import { resolveTraceContributions } from '../registry.ts';
import { envTelemetry, type EnvTelemetry } from '../tracesModel.ts';
import { hubTraceSource, type RowScope } from './hubTraceSource.ts';
import { TRACE_LIST_SCHEMA, traceListRow, type TraceList, type TraceListRow, type TraceSourceKind } from './traceList.ts';

interface TraceListQuery {
  /** The environment id (`environments:` in agents-cli-manifest.yaml). */
  env: string;
  /** A platform source's id; absent: the environment's own telemetry. */
  source?: TraceSourceKind;
  /** The URL's row scope, for an agent with no row of its own (a finished run's). */
  scope?: RowScope;
  /** ISO-8601 start timestamp filter. */
  since?: string;
  /** ISO-8601 end timestamp filter. */
  until?: string;
  /** Server-side search text (BigQuery matches opening message, agent, user or session id prefix). */
  search?: string;
  /** Pagination token returned by a previous list call. */
  page_token?: string;
  signal?: AbortSignal;
}

export interface TraceSourceAdapter {
  /** Route 7: one environment's rows from one source, newest first. */
  listTraces(agent: string, query: TraceListQuery): Promise<TraceList>;
  /** Route 8: the trajectory as an ATIF document (1.x, or 2.0: a Trajectory or a TrajectoryBundle), or null when the agent has no such trace. */
  getTrace(agent: string, id: string, opts?: { signal?: AbortSignal; env?: string; scope?: RowScope }): Promise<AtifDocument | null>;
  /** Route 8b: every step with light fields only, or null when the hub has no such route (or no such trace). Absent on a source that has none. */
  getOutline?(agent: string, id: string, opts?: StepsReadOpts): Promise<TraceOutlineDoc | null>;
  /** Route 8c: the full steps of ids `first` to `last` (at most 100). */
  getSteps?(agent: string, id: string, first: number, last: number, opts?: StepsReadOpts): Promise<TraceStepsDoc>;
}

export interface StepsReadOpts {
  signal?: AbortSignal;
  env?: string;
  scope?: RowScope;
  /** A child of a 2.0 bundle. */
  trajectory?: string;
}

/** A source that answered but could not list (the route's `error.code`: `not_found`, `forbidden`). */
export class TraceSourceError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message);
  }
}

/**
 * What a transport may need besides the route's arguments. The hub reads all of it server side;
 * the fixture transport reads it here to stand in for the hub.
 */
export interface TraceSourceContext {
  /** Drivers that turn a non-ATIF capture into ATIF (the hub does this before route 8 answers). */
  ingest: TraceIngest;
  /** The agent's environments. */
  envs: readonly AgentEnvironmentBinding[];
  /** Each environment's telemetry (where its runs are read from, whether content is captured). */
  telemetry: (env: AgentEnvironmentBinding) => EnvTelemetry;
  /** Platform sources the agent's extensions declare (`acc.traces.source`). */
  platform: readonly TraceSourceSpec[];
}

export type TraceSourceFactory = (ctx: TraceSourceContext) => TraceSourceAdapter;

/* Rows seen, so the run page names the same source, environment and start as the row it opened. */

const SEEN_MAX = 2000;
const seen = new Map<string, { row: TraceListRow; env: string | null }>();
const seenKey = (agent: string, id: string) => `${agent}\u0000${id}`;

function remember(list: TraceList): void {
  for (const row of list.rows) {
    const key = seenKey(list.agent, row.id);
    seen.delete(key);
    seen.set(key, { row, env: list.env });
  }
  while (seen.size > SEEN_MAX) seen.delete(seen.keys().next().value as string);
}

/** The row a run id was last listed with, if any. */
export function seenTraceRow(agent: string, id: string): { row: TraceListRow; env: string | null } | null {
  return seen.get(seenKey(agent, id)) ?? null;
}

/* The fixture transport */

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);

/** A platform document as ATIF: parsed when it is text, through `ingest` when its format is not ATIF. */
function platformAtif(doc: unknown, format: TraceIngestFormat | undefined, ingest: TraceIngest): AtifRaw | null {
  try {
    if (format && format !== 'atif') {
      const driver = ingest[format];
      return driver && typeof doc === 'string' ? driver(doc) : null;
    }
    const parsed: unknown = typeof doc === 'string' ? JSON.parse(doc) : doc;
    return isObj(parsed) && Array.isArray(parsed.steps) ? (parsed as AtifRaw) : null;
  } catch {
    return null;
  }
}

/**
 * The prototype's trace source: core telemetry rows are the sample runs (`list/sampleRuns.ts`, real
 * ATIF fixtures varied per run); a platform source's rows are its declared command's runs, each
 * document summarized the way a hub would. Answers like the hub: the list never carries documents.
 */
export function fixtureTraceSource(ctx: TraceSourceContext): TraceSourceAdapter {
  const platformOf = new Map<string, { spec: TraceSourceSpec; ref: RunRef }>();
  /** Documents this source already built while listing: a row opens without rebuilding it. */
  const docs = new Map<string, AtifDocument>();

  const platformRows = async (agent: string, spec: TraceSourceSpec, env: string): Promise<TraceListRow[]> => {
    const refs = await spec.list(agent, env);
    // Sample captures carry fixed dates; the newest lands a few minutes ago, like the core sample runs,
    // so the default time range shows them. Row starts only: the documents keep their own timestamps.
    const newest = Math.max(...refs.map((r) => r.startedAt ?? -Infinity));
    const shift = Number.isFinite(newest) ? Date.now() - 5 * 60_000 - newest : 0;
    const rows = await Promise.all(
      refs.map(async (ref) => {
        const raw = platformAtif(await spec.load(ref), ref.format, ctx.ingest);
        const result = raw ? analyze(raw) : null;
        if (!result?.ok) return null;
        const startedAt = ref.startedAt === undefined ? undefined : ref.startedAt + shift;
        platformOf.set(ref.runId, { spec, ref });
        docs.set(ref.runId, result.model.native?.document ?? result.model.raw);
        return traceListRow(ref.runId, result.model, { source: spec.id, startedAt, attrs: ref.attrs ? { ...ref.attrs } : undefined });
      }),
    );
    return rows.filter((r): r is TraceListRow => r !== null).sort((a, b) => Date.parse(b.start) - Date.parse(a.start));
  };

  return {
    async listTraces(agent, { env: envId, source }) {
      const env = ctx.envs.find((e) => e.id === envId);
      if (!env) throw new TraceSourceError(envId, 'not_found');
      const telemetry = ctx.telemetry(env);
      const spec = source === undefined ? null : ctx.platform.find((p) => p.id === source) ?? null;
      if (source !== undefined && !spec) throw new TraceSourceError(String(source), 'not_found');
      let rows: TraceListRow[];
      if (spec) rows = await platformRows(agent, spec, envId);
      else {
        const runs = await listSampleRuns(agent, env, telemetry, ctx.ingest);
        for (const r of runs) docs.set(r.ref.runId, r.model.native?.document ?? r.model.raw);
        rows = runs.map((r) => r.row);
      }
      return {
        schema: TRACE_LIST_SCHEMA,
        agent,
        env: envId,
        source: spec ? spec.id : telemetry.source,
        rows,
        ...(spec ? {} : { content_captured: telemetry.contentCaptured, bigquery_provisioned: telemetry.bigQueryProvisioned }),
        notes: [],
      };
    },

    async getTrace(agent, id) {
      const known = docs.get(id);
      if (known) return known;
      if (parseSampleRunId(id)) {
        const run = await loadSampleRun(agent, id, ctx.ingest);
        if (run) return run.model.native?.document ?? run.model.raw;
      }
      let hit = platformOf.get(id);
      for (const spec of hit ? [] : ctx.platform) {
        const ref = (await spec.list(agent)).find((r) => r.runId === id);
        if (ref) {
          hit = { spec, ref };
          break;
        }
      }
      return hit ? platformAtif(await hit.spec.load(hit.ref), hit.ref.format, ctx.ingest) : null;
    },
  };
}

let override: TraceSourceFactory | null = null;

/** Swaps the transport for a test. Returns the undo. */
export function setTraceSourceFactory(next: TraceSourceFactory): () => void {
  const prev = override;
  override = next;
  return () => {
    override = prev;
  };
}

/** The fixture source answers only under the fixture transport; every other client is read through the hub. */
function activeFactory(client: HubClient): TraceSourceFactory {
  if (override) return override;
  return isFixtureTransport(client) ? fixtureTraceSource : hubTraceSource(client, (agent, id) => seenTraceRow(agent, id)?.env ?? undefined);
}

/** The trace source for this context; its listings are remembered for the run page. */
export function traceSourceFor(client: HubClient, ctx: TraceSourceContext): TraceSourceAdapter {
  const adapter = activeFactory(client)(ctx);
  return {
    listTraces: async (agent, query) => {
      const list = await adapter.listTraces(agent, query);
      remember(list);
      return list;
    },
    getTrace: (agent, id, opts) => adapter.getTrace(agent, id, opts),
    ...(adapter.getOutline ? { getOutline: (agent: string, id: string, opts?: StepsReadOpts) => adapter.getOutline!(agent, id, opts) } : {}),
    ...(adapter.getSteps ? { getSteps: (agent: string, id: string, first: number, last: number, opts?: StepsReadOpts) => adapter.getSteps!(agent, id, first, last, opts) } : {}),
  };
}

/** The platform sources the agent's installed extensions declare. */
export const platformTraceSources = (
  app: string,
  specs: readonly ExtensionSpec[] = defaultExtensionSpecs(),
): TraceSourceSpec[] =>
  resolveTraceContributions(app, specs).platform.flatMap((p) => (p.traceSource ? [p.traceSource] : []));

/** The context a page without the list's state uses (the run page opened from a link). */
export function defaultTraceSourceContext(
  app: string,
  ingest: TraceIngest,
  specs: readonly ExtensionSpec[] = defaultExtensionSpecs(),
): TraceSourceContext {
  return {
    ingest,
    envs: agentEnvironments({ app, deployments: [], deployedRevision: null }),
    telemetry: (env) => envTelemetry(env, false, app),
    platform: platformTraceSources(app, specs),
  };
}

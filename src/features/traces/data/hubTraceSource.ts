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
 * The hub's trace source: traces and trajectory routes through `HubClient`, for every
 * transport that is not the fixtures. The hub reads Cloud Trace, BigQuery or GCS for a deployed agent, and an
 * extension's trajectories (Substrate's) through the `hub.<ext>.traces` hook, so nothing here is sample data.
 *
 * The wire list (`traces`, `ok | error | unknown`) is narrower than the list the page draws (`rows`, with cost,
 * tokens and tools from the document). Fields the hub does not send stay absent, and the list shows them as empty.
 */
import { HubError, peekAgentsList, readAgentsList, type AgentRow, type HubClient, type ReadQuery, type TraceListDoc, type TraceListEntry, type TrajectoryDoc } from '../../../hub/index.ts';
import { TRACES_LIST_HUB_TRUNCATED } from '../../../copy.ts';
import { extensionAgentRow } from '../../../platform/fleet/agentOverviewModel.ts';
import { TRACE_LIST_SCHEMA, type TraceList, type TraceListRow, type TraceStatus } from './traceList.ts';
import { TraceSourceError, type TraceSourceFactory } from './traceSource.ts';

/** How many rows one list asks for; `since` and `until` scope the server query directly. */
const LIST_LIMIT = 100;
/** The viewer reads ATIF 2.0 natively, so it asks for it (the CLI's own default stays 1.8 for its other readers). GCS and an extension's hook answer 2.0 (a 1.x document is upgraded and keeps its version, so it still renders as an older format); Cloud Trace answers 1.x and renders as a preview. */
const ATIF_2 = '2';

/** What the hub's `text_param` refuses with a 400: a flag-like start or a control character (`FREE_TEXT_CONTROL_CHARS`). */
const HUB_TEXT_REFUSED = /^-|[\u0000-\u001f\u007f-\u009f\u2028\u2029\ud800-\udfff\u200b\u2060\u202a-\u202e\u2066-\u2069\ufeff]/u;

/** Search text the hub takes, or none: refused text would fail the whole list, so it stays a client-side search. */
export function hubSearchOf(search: string | undefined): string | undefined {
  const text = search?.trim();
  return text && text.length <= 1024 && !HUB_TEXT_REFUSED.test(text) ? text : undefined;
}

const WIRE_STATUS: Readonly<Record<TraceListEntry['status'], TraceStatus>> = { ok: 'succeeded', error: 'failed', unknown: 'unknown' };

function toTraceList(doc: TraceListDoc, agent: string, env: string): TraceList {
  const rows: TraceListRow[] = (doc.traces ?? [])
    .filter((entry) => Number.isFinite(Date.parse(entry.start)))
    .map((entry) => ({
      id: entry.id,
      start: entry.start,
      ...(entry.duration_ms !== undefined ? { duration_ms: entry.duration_ms } : {}),
      status: WIRE_STATUS[entry.status],
      source: doc.source,
      ...(entry.schema_version !== undefined ? { schema_version: entry.schema_version } : {}),
      ask: entry.title ?? null,
      first_tool: '',
      ...(entry.steps !== undefined ? { total_steps: entry.steps } : {}),
      ...(entry.turns !== undefined ? { turns: entry.turns } : {}),
      ...(entry.input_tokens !== undefined ? { input_tokens: entry.input_tokens } : {}),
      ...(entry.output_tokens !== undefined ? { output_tokens: entry.output_tokens } : {}),
    }));
  const nextPageToken = typeof doc.next_page_token === 'string' && doc.next_page_token !== '' ? doc.next_page_token : undefined;
  // A page token means the hub holds older runs than this list: say so, since the ranges filter only what came.
  const truncated = nextPageToken ? [TRACES_LIST_HUB_TRUNCATED.replace('{count}', String(rows.length))] : [];
  return {
    schema: TRACE_LIST_SCHEMA,
    agent,
    env: doc.env ?? env,
    source: doc.source,
    rows,
    ...(nextPageToken ? { next_page_token: nextPageToken } : {}),
    content_captured: doc.content_captured,
    bigquery_provisioned: doc.bigquery_provisioned,
    ...(doc.location ? { location: doc.location } : {}),
    ...(doc.telemetry ? { telemetry: doc.telemetry } : {}),
    ...(doc.observability ? { observability: doc.observability } : {}),
    notes: [...(doc.notes ?? []), ...truncated],
  };
}

/**
 * A hub answer that says "no such thing here" or "not for you", as the source's own error. For an extension's agent
 * (`owned`) a refusal (403) is the hook's own plain sentence: code `refused`, shown as a state, never as a failure. A 404 stays not found.
 */
function sourceError(err: unknown, owned = false): unknown {
  if (!(err instanceof HubError)) return err;
  if (owned && (err.status === 403 || err.code === 'forbidden')) {
    return new TraceSourceError(err.message, 'refused');
  }
  if (err.status === 403 || err.code === 'forbidden') return new TraceSourceError(err.message, 'forbidden');
  if (err.status === 404 || err.code === 'not_found') {
    return new TraceSourceError(err.message, 'not_found');
  }
  return err;
}

/** The row scope the page's URL names (`?fleet=&target=`); a run link names it, though a finished run has no row. */
export interface RowScope {
  fleet: string | null;
  target: string | null;
}

/**
 * The `target` and `fleet` that make the hub ask an extension's traces hook and never core's catalog, or nothing. The URL's
 * scope wins and needs no read: the hook decides who may read, and answers the same for a hidden run and a missing one.
 * Otherwise the rows the page already holds say, and only an agent they don't name waits for the list.
 */
async function ownerQuery(client: HubClient, agent: string, scope?: RowScope): Promise<ReadQuery> {
  if (scope?.target && scope.fleet) return { target: scope.target, fleet: scope.fleet };
  try {
    const named = (rows: readonly AgentRow[]) => rows.filter((r) => r.agent === agent);
    let rows = named(peekAgentsList(client)?.rows ?? []);
    if (!rows.length) rows = named((await readAgentsList(client)).rows);
    const row = extensionAgentRow(rows, scope);
    return row ? { target: row.target, ...(row.fleet ? { fleet: row.fleet } : {}) } : {};
  } catch {
    return {};
  }
}

/**
 * `envOf` names the environment a run was listed in, for route 8 when the caller did not pass one: a deployed agent's
 * trace is read from one environment's telemetry.
 */
export function hubTraceSource(client: HubClient, envOf: (agent: string, id: string) => string | undefined): TraceSourceFactory {
  return () => ({
    async listTraces(agent, { env, scope, since, until, search, page_token, signal }) {
      const owner = await ownerQuery(client, agent, scope);
      const wireSearch = hubSearchOf(search);
      try {
        return toTraceList(
          await client.listTraces(
            agent,
            {
              env,
              limit: LIST_LIMIT,
              atif: ATIF_2,
              ...(since ? { since } : {}),
              ...(until ? { until } : {}),
              ...(wireSearch ? { search: wireSearch } : {}),
              ...(page_token ? { page_token } : {}),
              ...owner,
            },
            signal,
          ),
          agent,
          env,
        );
      } catch (err) {
        throw sourceError(err, 'target' in owner);
      }
    },

    async getOutline(agent, id, opts) {
      const owner = await ownerQuery(client, agent, opts?.scope);
      try {
        return await client.getTraceOutline(agent, id, { env: opts?.env ?? envOf(agent, id), atif: ATIF_2, ...(opts?.trajectory ? { trajectory: opts.trajectory } : {}), ...owner }, opts?.signal);
      } catch (err) {
        // A hub without the route answers 404 or 400, as does a trace that is not there: either way route 8 is the next read.
        if (err instanceof HubError && (err.status === 404 || err.status === 400)) return null;
        throw sourceError(err, 'target' in owner);
      }
    },

    async getSteps(agent, id, first, last, opts) {
      const owner = await ownerQuery(client, agent, opts?.scope);
      try {
        return await client.getTraceSteps(agent, id, first, last, { env: opts?.env ?? envOf(agent, id), atif: ATIF_2, ...(opts?.trajectory ? { trajectory: opts.trajectory } : {}), ...owner }, opts?.signal);
      } catch (err) {
        throw sourceError(err, 'target' in owner);
      }
    },

    async getTrace(agent, id, opts) {
      const owner = await ownerQuery(client, agent, opts?.scope);
      try {
        const doc: TrajectoryDoc = await client.getTrace(agent, id, { env: opts?.env ?? envOf(agent, id), atif: ATIF_2, ...owner }, opts?.signal);
        return doc;
      } catch (err) {
        const mapped = sourceError(err, 'target' in owner);
        if (mapped instanceof TraceSourceError && mapped.code === 'not_found') return null;
        throw mapped;
      }
    },
  });
}

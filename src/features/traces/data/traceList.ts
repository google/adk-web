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
 * The trace list as the hub serves it (`GET /api/v1/agents/{agent}/traces?env=`, schema `trace-list/v1`).
 *
 * Mirrors the route's proposed fields (id, start, duration, status, source) and adds the optional summary
 * fields the list draws, named after ATIF `final_metrics` so a hub can copy them from the document.
 * When the schema lands it wins, and this file follows it. Nothing outside `traces/` imports this.
 *
 * The list draws only these rows; the trajectory (route 8, an ATIF document) loads when a run opens,
 * or when a lens column needs it (`ListColumn.cell` with a model).
 */
import type { ObservabilityStatus, TelemetryStatus } from '../../../hub/index.ts';
import type { AtifModel } from '../../../platform/traces/atifModel.ts';
import { stepExtra, type AtifGate, type RunRef } from '../../../platform/traces/contract.ts';

export const TRACE_LIST_SCHEMA = 'trace-list/v1';

/** What became of a run. Waiting: its last gate is still open. Running: no closing reply yet. Unknown: the source does not say. */
export type TraceStatus = 'succeeded' | 'failed' | 'waiting' | 'running' | 'unknown';

/**
 * Where a trace was read from. Core's: local runs (`local`), a `gs://` prefix (`gcs`), a BigQuery
 * dataset (`bigquery`), Cloud Trace (`cloud_trace`). A platform extension's source is its own id
 * (`TraceSourceSpec.id`, from its manifest), never named here.
 */
export type TraceSourceKind = 'local' | 'gcs' | 'bigquery' | 'cloud_trace' | (string & {});

/** A read-only gate fact on the wire (snake case); `AtifGate` in the UI. */
interface TraceListGate {
  status: AtifGate['status'];
  tool: string;
  command?: string;
  by?: string;
  via?: string;
  waited_ms?: number;
}

/** One row of `trace-list/v1`. */
export interface TraceListRow {
  /** Unique per agent: what route 8 takes as `{id}`. */
  id: string;
  /** RFC 3339. */
  start: string;
  /** Absent when the source does not time the run. */
  duration_ms?: number;
  status: TraceStatus;
  source: TraceSourceKind;
  /* Optional summary fields (proposed additions to the route table's five). */
  /** The document's `schema_version`. */
  schema_version?: string;
  /** The first ask; null when the environment does not capture message content. */
  ask?: string | null;
  /** The first tool the run called: what a row without content shows. */
  first_tool?: string;
  /** Every tool the run called, once each, for search. */
  tools?: string[];
  total_steps?: number;
  /** Turns and tokens as the hub counted them (`env=local` sends them without a document). */
  turns?: number;
  input_tokens?: number;
  output_tokens?: number;
  /** Prompt plus completion tokens, with the analyzer's estimate for steps that measured none. */
  total_tokens?: number;
  total_prompt_tokens?: number;
  total_cached_tokens?: number;
  /** Measured cost plus the estimate for steps that measured none. */
  total_cost_usd?: number;
  /** The failed tool call a failed run ended on. */
  failure?: { tool: string; message: string; step: number } | null;
  /** The run's last gate. */
  gate?: TraceListGate | null;
  /** Facts the source returned with the run (an actor id, a channel thread). Platform-owned. */
  attrs?: Record<string, string>;
}

/** `trace-list/v1`: one environment's rows from one source, newest first. */
export interface TraceList {
  schema: typeof TRACE_LIST_SCHEMA;
  agent: string;
  env: string | null;
  source: TraceSourceKind;
  rows: TraceListRow[];
  /** Cursor for fetching the next older page when more rows exist in the window. */
  next_page_token?: string;
  /** Whether the source keeps message content (Cloud Trace defaults to `NO_CONTENT`). */
  content_captured?: boolean;
  /** Whether a BigQuery telemetry dataset is configured and readable for the environment. */
  bigquery_provisioned?: boolean;
  /** Where the hub read the list from (`bq://project.dataset`, `gs://...`, Cloud Trace URL, or local path). */
  location?: { kind: string; uri: string };
  /** Telemetry availability diagnostic attached to empty, unfiltered page-1 responses. */
  telemetry?: TelemetryStatus;
  /** 3-state BigQuery Agent Analytics observability status (`off`, `waiting`, `on`). */
  observability?: ObservabilityStatus;
  /** Partial results are notes, not errors. */
  notes: string[];
}

/** A list row as the list draws it: the wire row plus what the table, filters and patterns read. */
export interface TraceListItem {
  ref: RunRef;
  row: TraceListRow;
  outcome: TraceStatus;
  ask: string | null;
  firstTool: string;
  failure: { tool: string; message: string; step: number } | null;
  gate: AtifGate | null;
}

/** The first line of an error result. */
const errorLine = (text: string | null) => (text ?? '').trim().split('\n')[0].slice(0, 160);

const gateFromWire = (g: TraceListGate | null | undefined): AtifGate | null =>
  g ? { status: g.status, tool: g.tool, ...(g.command ? { command: g.command } : {}), ...(g.by ? { by: g.by } : {}), ...(g.via ? { via: g.via } : {}), ...(g.waited_ms !== undefined ? { waitedMs: g.waited_ms } : {}) } : null;

const gateToWire = (g: AtifGate | null): TraceListGate | null =>
  g ? { status: g.status, tool: g.tool, ...(g.command ? { command: g.command } : {}), ...(g.by ? { by: g.by } : {}), ...(g.via ? { via: g.via } : {}), ...(g.waitedMs !== undefined ? { waited_ms: g.waitedMs } : {}) } : null;

/** The run's last gate, from its steps' `extra.gate` (read-only fact). */
function lastGate(model: AtifModel): AtifGate | null {
  for (let i = model.steps.length - 1; i >= 0; i--) {
    const gate = stepExtra(model.steps[i]).gate;
    if (gate) return gate;
  }
  return null;
}

/**
 * What became of a run: waiting on an open gate; failed when it ended on a failed tool call with
 * no reply after it; running with no closing reply; else succeeded.
 */
export function traceStatus(model: AtifModel): { status: TraceStatus; failure: TraceListRow['failure']; gate: AtifGate | null } {
  const gate = lastGate(model);
  if (gate?.status === 'waiting') return { status: 'waiting', failure: null, gate };
  const lastError = model.errors.length ? model.errors[model.errors.length - 1] : -1;
  if (lastError >= 0 && !model.steps.slice(lastError + 1).some((s) => s.kind === 'agent')) {
    const step = model.steps[lastError];
    const call = step.calls.find((c) => c.error) ?? step.calls[0];
    return { status: 'failed', failure: { tool: call?.name ?? '', message: errorLine(call?.result ?? null), step: lastError }, gate };
  }
  if (model.turns[model.turns.length - 1]?.running) return { status: 'running', failure: null, gate };
  return { status: 'succeeded', failure: null, gate };
}

/**
 * The summary row a trace source writes for one trajectory: what a hub computes once per document
 * so the list never opens it. `redacted` drops the ask (content not captured).
 */
export function traceListRow(id: string, model: AtifModel, opts: { source: TraceSourceKind; startedAt?: number; redacted?: boolean; attrs?: Record<string, string> }): TraceListRow {
  const s = model.summary;
  const { status, failure, gate } = traceStatus(model);
  const start = opts.startedAt ?? s.start ?? 0;
  return {
    id,
    start: new Date(start).toISOString(),
    duration_ms: s.duration,
    status,
    source: opts.source,
    ...(s.schema ? { schema_version: s.schema } : {}),
    ask: opts.redacted ? null : model.turns.find((t) => t.ask)?.ask ?? null,
    first_tool: model.steps.find((st) => st.calls.length)?.calls[0].name ?? '',
    tools: model.tools.map((t) => t.name),
    total_steps: s.steps,
    total_tokens: s.tokens + s.estimatedTokens,
    total_prompt_tokens: s.prompt,
    total_cached_tokens: s.cached,
    ...(s.hasCost ? { total_cost_usd: s.cost + s.estimatedCost } : {}),
    failure,
    gate: gateToWire(gate),
    ...(opts.attrs ? { attrs: opts.attrs } : {}),
  };
}

/** A wire row as the list draws it. */
export function traceListItem(app: string, row: TraceListRow, env: string | null): TraceListItem {
  const started = Date.parse(row.start);
  const ref: RunRef = {
    app,
    runId: row.id,
    source: row.source,
    ...(env ? { env } : {}),
    ...(Number.isFinite(started) ? { startedAt: started } : {}),
    ...(row.attrs ? { attrs: row.attrs } : {}),
  };
  return {
    ref,
    row,
    outcome: row.status,
    ask: row.ask ?? null,
    firstTool: row.first_tool ?? '',
    failure: row.failure ?? null,
    gate: gateFromWire(row.gate),
  };
}

/** The share of prompt tokens served from cache; null when the row measured no prompt tokens. */
export function rowCachedShare(row: TraceListRow): number | null {
  const prompt = row.total_prompt_tokens ?? 0;
  return prompt ? Math.min(1, (row.total_cached_tokens ?? 0) / prompt) : null;
}

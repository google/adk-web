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
 * Pure conversation-trace list, histogram, BigQuery SQL, telemetry-source, and vertical chronological waterfall +
 * transcript models.
 */
import type { EvalTrajectoryDoc } from '../../hub/index.ts';
import type { AdkEvent, AdkSession } from '../../platform/core/adkTypes.ts';
import { threadActionSets } from '../../archetypes/registry.ts';
import { runJobId, type EvalRun, type TrialRecord } from '../../platform/evals/evalRunModel.ts';
import type { AtifRaw } from '../../platform/traces/atifModel.ts';
import type { TraceListRow } from './data/traceList.ts';
import { envTelemetry } from './tracesModel.ts';
import type { AgentEnvironmentBinding } from '../../hub/fixtureEnvironments.ts';
import { ACC_TRACES_SWIM_JUST_NOW, ACC_TRACES_SWIM_SOURCE_CLOUD_TRACE, ACC_TRACES_SWIM_SOURCE_LOCAL, ACC_TRACES_SWIM_SOURCE_LOCAL_FILES, accTracesSwimAgo } from '../../copy.ts';

export type TracesTimeWindow = '24h' | '7d' | '30d' | '90d';
/** The columns after When and Asked, which the person picks and orders. */
export type OptionalTraceColumn = 'trouble' | 'agent' | 'tools' | 'turns' | 'duration' | 'tokens';

export const DEFAULT_OPTIONAL_COLUMNS: readonly OptionalTraceColumn[] = [
  'trouble',
  'agent',
  'turns',
  'duration',
  'tokens',
];

/** Every optional column in the edit dialog's order: Tools holds the tool filter and shows while one applies. */
export const TRACE_COLUMN_CATALOG: readonly OptionalTraceColumn[] = ['trouble', 'agent', 'tools', 'turns', 'duration', 'tokens'];

/** The Trouble filter's two picks beside the codes: any trouble at all (`?failed=1`), and none (a healthy conversation). */
export const TRACE_ANY_TROUBLE = 'any';
export const TRACE_NO_TROUBLE = 'none';

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

const WINDOW_SPAN_MS: Record<TracesTimeWindow, number> = {
  '24h': 24 * HOUR_MS,
  '7d': 7 * DAY_MS,
  '30d': 30 * DAY_MS,
  '90d': 90 * DAY_MS,
};

export interface ConversationTraceRow {
  sessionId: string;
  slug: string;
  invocationIds: string[];
  asked: string;
  searchText: string;
  trouble: string | null;
  troubleTone: 'warning' | 'error' | null;
  agent: string;
  turns: number;
  durationMs: number;
  inputTokens: number;
  outputTokens: number;
  startSec: number;
  tools: string[];
  seeded: boolean;
  /** True when folded from a wire `TraceListRow` whose full ATIF trajectory loads lazily via `HubClient.getTrace`. */
  wireOnly?: boolean;
  session: AdkSession;
}

const awaitsConfirmation = (response: unknown): boolean =>
  threadActionSets().some((set) => Boolean(set.waitsOnUser?.(response)));

const isFailedResponse = (response: unknown): boolean =>
  !!response &&
  typeof response === 'object' &&
  ('error' in (response as object) ||
    'error_message' in (response as object) ||
    (response as { status?: unknown }).status === 'error') &&
  !awaitsConfirmation(response);

function extractTrouble(events: readonly AdkEvent[]): {
  trouble: string | null;
  troubleTone: 'warning' | 'error' | null;
} {
  let lastTool: string | null = null;
  for (const e of events) {
    if (e.partial) continue;
    for (const p of e.content?.parts ?? []) {
      if (p.functionCall?.name) lastTool = p.functionCall.name;
      if (p.functionResponse && isFailedResponse(p.functionResponse.response)) {
        const name = p.functionResponse.name || lastTool || 'tool';
        const raw = JSON.stringify(p.functionResponse.response);
        if (/timeout|timed out|deadline/i.test(raw)) {
          return { trouble: `TIMEOUT: ${name}`, troubleTone: 'warning' };
        }
        return { trouble: `TOOL_ERROR: ${name}`, troubleTone: 'error' };
      }
    }
    if (e.errorCode || e.errorMessage) {
      const code = String(e.errorCode ?? '').trim();
      const msg = String(e.errorMessage ?? '').trim();
      const combined = `${code} ${msg}`;
      if (/^MAX_TOKENS$/i.test(code) || /max[_\s-]?tokens|output truncated/i.test(combined)) {
        return { trouble: 'MAX_TOKENS', troubleTone: 'warning' };
      }
      if (/timeout|timed out|deadline/i.test(combined)) {
        const m = /Tool\s+([\w.-]+)\s+failed/i.exec(msg);
        const tool = m?.[1] ?? lastTool;
        return { trouble: tool ? `TIMEOUT: ${tool}` : 'TIMEOUT', troubleTone: 'warning' };
      }
      if (code === '500' || /\b500\b|INTERNAL/i.test(combined)) {
        return { trouble: '500 INTERNAL', troubleTone: 'error' };
      }
      if (code === '429' || /RESOURCE_EXHAUSTED|quota/i.test(combined)) {
        return { trouble: '429 RESOURCE_EXHAUSTED', troubleTone: 'warning' };
      }
      const label = (code || msg || 'MODEL_ERROR').slice(0, 28).toUpperCase();
      return { trouble: label, troubleTone: 'error' };
    }
  }
  return { trouble: null, troubleTone: null };
}

/** Folds one `AdkSession` into a single conversation-trace row; returns null when the session has no settled events. */
export function conversationTraceOf(session: AdkSession, fallbackAgent: string): ConversationTraceRow | null {
  const settled = (session.events ?? []).filter((e) => !e.partial);
  if (settled.length === 0) return null;

  let firstSec = Infinity;
  let lastSec = -Infinity;
  let asked = '';
  let agent = '';
  let inputTokens = 0;
  let outputTokens = 0;
  let userTurns = 0;
  const invocationSet = new Set<string>();
  const toolSet = new Set<string>();
  const searchParts: string[] = [session.id];

  for (const e of settled) {
    if (typeof e.timestamp === 'number' && Number.isFinite(e.timestamp)) {
      firstSec = Math.min(firstSec, e.timestamp);
      lastSec = Math.max(lastSec, e.timestamp);
    }
    const inv = e.invocationId ?? e.id;
    if (inv) invocationSet.add(inv);

    if (e.author && e.author !== 'user') agent = e.author;

    const parts = e.content?.parts ?? [];
    if (e.author === 'user') {
      const userText = parts
        .filter((p) => p.text && !p.thought)
        .map((p) => p.text!)
        .join('')
        .trim();
      if (userText) {
        userTurns += 1;
        if (!asked) asked = userText;
        searchParts.push(userText);
      }
    } else {
      for (const p of parts) {
        if (p.text) searchParts.push(p.text);
        if (p.functionCall?.name) {
          toolSet.add(p.functionCall.name);
          searchParts.push(p.functionCall.name);
        }
      }
    }

    if (e.errorCode) searchParts.push(e.errorCode);
    if (e.errorMessage) searchParts.push(e.errorMessage);

    const u = e.usageMetadata;
    if (u) {
      const prompt = u.promptTokenCount ?? 0;
      const out = (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0);
      if (prompt > 0 || out > 0) {
        inputTokens += prompt;
        outputTokens += out;
      } else if (u.totalTokenCount) {
        inputTokens += u.totalTokenCount;
      }
    }
  }

  const startSec = Number.isFinite(firstSec) ? firstSec : session.lastUpdateTime;
  const durationMs =
    Number.isFinite(firstSec) && Number.isFinite(lastSec) && lastSec > firstSec
      ? Math.round((lastSec - firstSec) * 1000)
      : 0;
  const resolvedAgent = agent || fallbackAgent;
  const { trouble, troubleTone } = extractTrouble(settled);
  if (trouble) searchParts.push(trouble);
  searchParts.push(resolvedAgent);

  return {
    sessionId: session.id,
    slug: session.id,
    invocationIds: [...invocationSet],
    asked,
    searchText: searchParts.join('\n').toLowerCase(),
    trouble,
    troubleTone,
    agent: resolvedAgent,
    turns: Math.max(1, userTurns || invocationSet.size),
    durationMs,
    inputTokens,
    outputTokens,
    startSec,
    tools: [...toolSet],
    seeded: Boolean(session.state?.['acc.seeded']),
    session,
  };
}

/**
 * Folds a wire `TraceListRow` from `HubClient.listTraces` into a Stage 1 `ConversationTraceRow`.
 * Healthy traces (`succeeded`) leave `trouble` blank (`null`), while failed/waiting/running rows surface a concise code.
 */
export function conversationTraceFromWireRow(
  row: TraceListRow,
  app: string,
  fallbackAgent: string,
): ConversationTraceRow | null {
  const parsedMs = Date.parse(row.start);
  if (!row.id || !Number.isFinite(parsedMs)) return null;
  const startSec = parsedMs / 1000;
  const trouble: string | null =
    row.status === 'failed'
      ? row.first_tool
        ? `TOOL_ERROR: ${row.first_tool}`
        : 'ERROR'
      : row.status === 'waiting'
        ? 'WAITING'
        : row.status === 'running'
          ? 'RUNNING'
          : row.status === 'unknown'
            ? 'UNKNOWN'
            : null;
  const troubleTone: 'warning' | 'error' | null =
    row.status === 'failed'
      ? 'error'
      : row.status === 'waiting' || row.status === 'running' || row.status === 'unknown'
        ? 'warning'
        : null;
  const asked = (row.ask ?? '').trim();
  const tools = row.first_tool ? [row.first_tool] : [];
  const searchParts = [row.id, asked, ...tools, fallbackAgent, trouble ?? ''].filter(Boolean);

  return {
    sessionId: row.id,
    slug: row.id,
    invocationIds: [row.id],
    asked,
    searchText: searchParts.join('\n').toLowerCase(),
    trouble,
    troubleTone,
    agent: fallbackAgent,
    turns: Math.max(1, row.turns ?? row.total_steps ?? 1),
    durationMs: Math.max(0, row.duration_ms ?? 0),
    inputTokens: row.input_tokens ?? 0,
    outputTokens: row.output_tokens ?? 0,
    startSec,
    tools,
    seeded: false,
    wireOnly: true,
    session: {
      id: row.id,
      appName: app,
      userId: '',
      state: {},
      events: [],
      lastUpdateTime: startSec,
    },
  };
}

/** Merges live sessions at the top with seeded and wire rows (deduped by id), returning rows newest first. */
export function mergeConversationTraces(
  liveSessions: readonly AdkSession[],
  seededSessions: readonly AdkSession[],
  fallbackAgent: string,
  wireRows: readonly TraceListRow[] = [],
): ConversationTraceRow[] {
  const seen = new Set<string>();
  const rows: ConversationTraceRow[] = [];
  for (const s of [...liveSessions, ...seededSessions]) {
    if (seen.has(s.id)) continue;
    const row = conversationTraceOf(s, fallbackAgent);
    if (row) {
      seen.add(s.id);
      rows.push(row);
    }
  }
  for (const w of wireRows) {
    if (seen.has(w.id)) continue;
    const row = conversationTraceFromWireRow(w, fallbackAgent, fallbackAgent);
    if (row) {
      seen.add(w.id);
      rows.push(row);
    }
  }
  rows.sort((a, b) => b.startSec - a.startSec);
  return rows;
}

/** Reference clock (epoch ms) so live sessions and fixtures anchor deterministically. */
export function referenceClockOf(
  liveSessions: readonly AdkSession[],
  fallbackNowMs = Date.now(),
): number {
  let newestSec = 0;
  for (const s of liveSessions) {
    if (s.lastUpdateTime > newestSec) newestSec = s.lastUpdateTime;
    for (const e of s.events ?? []) {
      if (typeof e.timestamp === 'number' && e.timestamp > newestSec) newestSec = e.timestamp;
    }
  }
  return newestSec > 0 ? Math.ceil(newestSec * 1000) : fallbackNowMs;
}

/** Relative age label matching dense trace list conventions (`just now`, `14m ago`, `3d ago`, `1mo ago`). */
export function formatTraceAgo(startSec: number, nowMs: number): string {
  const diffSec = Math.max(0, Math.round((nowMs - startSec * 1000) / 1000));
  if (diffSec < 45) return ACC_TRACES_SWIM_JUST_NOW;
  if (diffSec < 3600) return accTracesSwimAgo(Math.max(1, Math.round(diffSec / 60)), 'm');
  if (diffSec < 86_400) return accTracesSwimAgo(Math.max(1, Math.round(diffSec / 3600)), 'h');
  if (diffSec < 30 * 86_400) return accTracesSwimAgo(Math.max(1, Math.round(diffSec / 86_400)), 'd');
  return accTracesSwimAgo(Math.max(1, Math.round(diffSec / (30 * 86_400))), 'mo');
}

export const formatCommaInt = (n: number): string => Math.round(n).toLocaleString('en-US');

// ── Filtering & Histogram ────────────────────────────────────────────────────

export interface ConversationFilterSpec {
  query: string;
  failedOnly: boolean;
  trouble: string | null;
  tool: string | null;
  legacyFailure?: string | null;
  slowOnly: boolean;
  window: TracesTimeWindow;
  fromMs: number | null;
  toMs: number | null;
  /**
   * The column header filters: picked trouble codes, with `TRACE_ANY_TROUBLE` and
   * `TRACE_NO_TROUBLE`; picked agents; picked tools (a conversation that called any of them). Empty or unset: no filter.
   */
  troubles?: ReadonlySet<string>;
  agents?: ReadonlySet<string>;
  tools?: ReadonlySet<string>;
  /** True when the hub already applied `query` server-side (BigQuery), so wire rows keep server matches like `user_id`. */
  serverSearched?: boolean;
}

/** Whether a row's trouble passes the Trouble filter's picks. */
const troublePicked = (trouble: string | null, picks: ReadonlySet<string>): boolean =>
  trouble === null ? picks.has(TRACE_NO_TROUBLE) : picks.has(TRACE_ANY_TROUBLE) || picks.has(trouble);

export function windowBoundsOf(
  window: TracesTimeWindow,
  fromMs: number | null,
  toMs: number | null,
  nowMs: number,
): [number, number] {
  if (fromMs !== null || toMs !== null) {
    const start = fromMs ?? (toMs !== null ? toMs - WINDOW_SPAN_MS[window] : nowMs - WINDOW_SPAN_MS[window]);
    const end = toMs ?? nowMs;
    return [Math.min(start, end), Math.max(start, end)];
  }
  return [nowMs - WINDOW_SPAN_MS[window], nowMs];
}

export function rowsInTimeBounds(
  rows: readonly ConversationTraceRow[],
  startMs: number,
  endMs: number,
): ConversationTraceRow[] {
  return rows.filter((r) => {
    const ms = r.startSec * 1000;
    return ms >= startMs && ms <= endMs + 1000;
  });
}

export function filterConversationTraces(
  rows: readonly ConversationTraceRow[],
  f: ConversationFilterSpec,
  nowMs: number,
): ConversationTraceRow[] {
  const [startMs, endMs] = windowBoundsOf(f.window, f.fromMs, f.toMs, nowMs);
  const q = f.query.trim().toLowerCase();
  return rowsInTimeBounds(rows, startMs, endMs).filter((r) => {
    if (q && !(f.serverSearched && r.wireOnly) && !r.searchText.includes(q)) return false;
    if (f.failedOnly && r.trouble === null) return false;
    if (f.trouble && r.trouble !== f.trouble) return false;
    if (f.tool && !r.tools.includes(f.tool)) return false;
    if (f.legacyFailure) {
      if (f.legacyFailure.startsWith('tool:')) {
        const wantTool = f.legacyFailure.slice(5);
        if (r.trouble === null || !r.tools.includes(wantTool)) return false;
      } else if (f.legacyFailure.startsWith('error:')) {
        const wantErr = f.legacyFailure.slice(6).toLowerCase();
        if (r.trouble === null || !r.searchText.includes(wantErr)) return false;
      }
    }
    if (f.slowOnly && r.durationMs <= 10_000) return false;
    if (f.troubles?.size && !troublePicked(r.trouble, f.troubles)) return false;
    if (f.agents?.size && !f.agents.has(r.agent)) return false;
    if (f.tools?.size && !r.tools.some((t) => f.tools!.has(t))) return false;
    return true;
  });
}

export interface TraceFacetCounts {
  /** Conversations with any trouble, and with none. */
  anyTrouble: number;
  noTrouble: number;
  troubles: Map<string, number>;
  agents: Map<string, number>;
  tools: Map<string, number>;
}

/**
 * Each header filter's counts: the rows the other filters, the search and the window keep, so a count says what a pick
 * would show (the agents table's facets, `facetCountsFor`).
 */
export function traceFacetCounts(
  rows: readonly ConversationTraceRow[],
  f: ConversationFilterSpec,
  nowMs: number,
): TraceFacetCounts {
  const without = (facet: 'troubles' | 'agents' | 'tools') => filterConversationTraces(rows, { ...f, [facet]: undefined }, nowMs);
  const counts: TraceFacetCounts = { anyTrouble: 0, noTrouble: 0, troubles: new Map(), agents: new Map(), tools: new Map() };
  for (const r of without('troubles')) {
    if (r.trouble === null) counts.noTrouble += 1;
    else {
      counts.anyTrouble += 1;
      counts.troubles.set(r.trouble, (counts.troubles.get(r.trouble) ?? 0) + 1);
    }
  }
  for (const r of without('agents')) counts.agents.set(r.agent, (counts.agents.get(r.agent) ?? 0) + 1);
  for (const r of without('tools')) for (const t of new Set(r.tools)) counts.tools.set(t, (counts.tools.get(t) ?? 0) + 1);
  return counts;
}

export interface HistogramBucket {
  index: number;
  startMs: number;
  endMs: number;
  label: string;
  total: number;
  ok: number;
  trouble: number;
}

function formatBucketLabel(ms: number, spanMs: number): string {
  const d = new Date(ms);
  if (spanMs <= 36 * HOUR_MS) {
    return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  }
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export function buildHistogramBuckets(
  allRows: readonly ConversationTraceRow[],
  window: TracesTimeWindow,
  fromMs: number | null,
  toMs: number | null,
  nowMs: number,
): HistogramBucket[] {
  const [startMs, endMs] = windowBoundsOf(window, fromMs, toMs, nowMs);
  const spanMs = Math.max(60_000, endMs - startMs);
  const count = fromMs !== null || toMs !== null ? 24 : window === '24h' ? 24 : window === '7d' ? 14 : 30;
  const stepMs = spanMs / count;
  const buckets: HistogramBucket[] = Array.from({ length: count }, (_, index) => {
    const bStart = Math.round(startMs + index * stepMs);
    const bEnd = index === count - 1 ? endMs : Math.round(startMs + (index + 1) * stepMs);
    return {
      index,
      startMs: bStart,
      endMs: bEnd,
      label: formatBucketLabel(bStart, spanMs),
      total: 0,
      ok: 0,
      trouble: 0,
    };
  });

  for (const r of allRows) {
    const ms = r.startSec * 1000;
    if (ms < startMs || ms > endMs + 1000) continue;
    const idx = Math.min(count - 1, Math.max(0, Math.floor((ms - startMs) / stepMs)));
    buckets[idx].total += 1;
    if (r.trouble !== null) buckets[idx].trouble += 1;
    else buckets[idx].ok += 1;
  }
  return buckets;
}

export function troubleBreakdownOf(rows: readonly ConversationTraceRow[]): { code: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const r of rows) {
    if (!r.trouble) continue;
    counts.set(r.trouble, (counts.get(r.trouble) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([code, count]) => ({ code, count }))
    .sort((a, b) => b.count - a.count || a.code.localeCompare(b.code));
}

// ── Telemetry source & BigQuery SQL ──────────────────────────────────────────

export interface TelemetrySourceInfo {
  kind: 'local' | 'cloud-trace' | 'bigquery';
  label: string;
  icon: 'terminal' | 'cloud' | 'database';
  project: string;
  agentSlug: string;
  table: string;
  /** The hub's `env=local` tier: files on disk, so no BigQuery table or SQL. */
  files?: boolean;
}

export function telemetrySourceOf(
  app: string,
  source: 'local' | 'cloud' | 'none',
  cloudProject?: string | null,
  bqOptIn = false,
  hubMeta?: { source: string; bigQueryProvisioned: boolean; locationUri?: string } | null,
  env?: AgentEnvironmentBinding | null,
): TelemetrySourceInfo {
  const agentName = (app || 'agent').replace(/[^a-zA-Z0-9_]/g, '_');
  const project = cloudProject || env?.gcpProjectId || (__ACC_DEMO__ ? 'example-sandbox' : '');
  const locationTable =
    hubMeta?.source === 'bigquery' && hubMeta.locationUri
      ? hubMeta.locationUri.replace(/^bq:\/\//, '')
      : '';
  const table = locationTable || (project ? `${project}.${agentName}_telemetry` : `${agentName}_telemetry`);

  if (hubMeta?.source === 'local') {
    return { kind: 'local', label: ACC_TRACES_SWIM_SOURCE_LOCAL_FILES, icon: 'terminal', project, agentSlug: agentName, table, files: true };
  }
  if (source === 'local' && !bqOptIn && !hubMeta) {
    return {
      kind: 'local',
      label: ACC_TRACES_SWIM_SOURCE_LOCAL,
      icon: 'terminal',
      project,
      agentSlug: agentName,
      table,
    };
  }
  const envHasBq = __ACC_DEMO__ && env ? envTelemetry(env, bqOptIn, app).source === 'bigquery' : false;
  const hasBq =
    bqOptIn ||
    Boolean(hubMeta?.bigQueryProvisioned) ||
    hubMeta?.source === 'bigquery' ||
    (!hubMeta && envHasBq) ||
    (__ACC_DEMO__ && app === 'support_agent' && !hubMeta && !env);

  if (hasBq) {
    return { kind: 'bigquery', label: table, icon: 'database', project, agentSlug: agentName, table };
  }
  return {
    kind: 'cloud-trace',
    label: ACC_TRACES_SWIM_SOURCE_CLOUD_TRACE,
    icon: 'cloud',
    project,
    agentSlug: agentName,
    table,
  };
}

export function buildTelemetrySql(source: TelemetrySourceInfo, filter: ConversationFilterSpec): string {
  const intervalSql =
    filter.fromMs !== null || filter.toMs !== null
      ? [
          filter.fromMs !== null ? `event_timestamp >= TIMESTAMP_MILLIS(${Math.round(filter.fromMs)})` : '',
          filter.toMs !== null ? `event_timestamp <= TIMESTAMP_MILLIS(${Math.round(filter.toMs)})` : '',
        ]
          .filter(Boolean)
          .join('\n  AND ')
      : filter.window === '24h'
        ? 'event_timestamp >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL 24 HOUR)'
        : filter.window === '7d'
          ? 'event_timestamp >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL 7 DAY)'
          : filter.window === '90d'
            ? 'event_timestamp >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL 90 DAY)'
            : 'event_timestamp >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL 30 DAY)';

  const predicates = [intervalSql];
  if (filter.failedOnly) predicates.push('trouble_code IS NOT NULL');
  if (filter.trouble) predicates.push(`trouble_code = '${filter.trouble.replace(/'/g, "''")}'`);
  if (filter.tool) predicates.push(`'${filter.tool.replace(/'/g, "''")}' IN UNNEST(tool_names)`);
  if (filter.slowOnly) predicates.push('duration_ms > 10000');
  const quote = (s: string) => `'${s.replace(/'/g, "''")}'`;
  if (filter.troubles?.size) {
    const codes = [...filter.troubles].filter((t) => t !== TRACE_ANY_TROUBLE && t !== TRACE_NO_TROUBLE);
    const either = [
      filter.troubles.has(TRACE_ANY_TROUBLE) ? 'trouble_code IS NOT NULL' : '',
      codes.length ? `trouble_code IN (${codes.map(quote).join(', ')})` : '',
      filter.troubles.has(TRACE_NO_TROUBLE) ? 'trouble_code IS NULL' : '',
    ].filter(Boolean);
    predicates.push(either.length > 1 ? `(${either.join(' OR ')})` : either[0]);
  }
  if (filter.agents?.size) predicates.push(`agent_name IN (${[...filter.agents].map(quote).join(', ')})`);
  if (filter.tools?.size) {
    predicates.push(`EXISTS (SELECT 1 FROM UNNEST(tool_names) AS tool WHERE tool IN (${[...filter.tools].map(quote).join(', ')}))`);
  }
  if (filter.query.trim()) {
    const escaped = filter.query.trim().toLowerCase().replace(/'/g, "''");
    predicates.push(
      `LOWER(CONCAT(first_user_prompt, ' ', COALESCE(trouble_code, ''), ' ', agent_name)) LIKE '%${escaped}%'`,
    );
  }

  return [
    'SELECT',
    '  session_id,',
    '  MIN(event_timestamp) AS started_at,',
    '  ANY_VALUE(first_user_prompt) AS asked,',
    '  MAX(trouble_code) AS trouble,',
    '  ANY_VALUE(agent_name) AS agent,',
    '  COUNT(DISTINCT invocation_id) AS turns,',
    '  TIMESTAMP_DIFF(MAX(event_timestamp), MIN(event_timestamp), MILLISECOND) AS duration_ms,',
    '  SUM(prompt_tokens) AS input_tokens,',
    '  SUM(completion_tokens) AS output_tokens',
    `FROM \`${source.table}.conversations\``,
    `WHERE ${predicates.join('\n  AND ')}`,
    'GROUP BY session_id',
    'ORDER BY started_at DESC',
    'LIMIT 500;',
  ].join('\n');
}

// ── Eval trial (`?atif=`) conversion ─────────────────────────────────────────

const objectArgs = (v: unknown): Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : v == null ? {} : { raw: v };

export function trialBundleToAtif(
  run: EvalRun | undefined,
  trial: TrialRecord | undefined,
  doc: EvalTrajectoryDoc | null | undefined,
): AtifRaw | null {
  if (doc?.trajectory) return doc.trajectory as unknown as AtifRaw;
  if (!trial?.steps?.length) return null;
  const parsedStart = Date.parse(trial.started_at);
  const start = Number.isFinite(parsedStart) ? parsedStart : Date.now();
  const modelName = trial.candidate?.model ?? '';
  const harnessName = trial.candidate?.harness || (run ? runJobId(run) : '') || 'agent';
  const tid = trial.trajectory_id || trial.trial || 'trial';
  const steps = trial.steps.map((s, i) => {
    const actions = (s.tool_calls ?? []).map((t, k) => ({
      action_id: `call-${i + 1}-${k + 1}`,
      type: 'tool',
      name: t.function_name || 'tool',
      arguments: objectArgs(t.arguments),
      ...(k === 0 && s.observation ? { output: [{ type: 'text', text: s.observation }] } : {}),
    }));
    const ts = new Date(start + i * 15_000).toISOString();
    return {
      step_id: i + 1,
      source: s.source,
      start_time: ts,
      content: s.message ? [{ type: 'text', text: s.message }] : [],
      ...(s.source === 'agent' && modelName ? { model: { name: modelName } } : {}),
      ...(actions.length ? { actions } : {}),
    };
  });
  return {
    schema_version: 'ATIF-v2.0',
    schema_kind: 'trajectory',
    trajectory_id: tid,
    session_id: tid,
    agent: { name: harnessName, ...(modelName ? { model: { name: modelName } } : {}) },
    steps,
  };
}

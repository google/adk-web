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
 * What Monitoring's inspector shows for a picked chart window, pure so the numbers are
 * tested: the window's figures from the metrics series, the error log entries in it grouped by message, and the traces
 * from `HubClient.listTraces` that started in it, slowest first.
 */
import type { TraceListEntry, TraceSeriesDoc } from '../../hub/index.ts';
import type { LogEntry, MetricsResponse } from '../../platform/core/adkTypes.ts';
import type { ChartSelection, ChartWindow } from './monitoringWindow.ts';

/** How many top errors and slowest traces the inspector lists. */
const INSPECTOR_TOP = 5;

const SEVERITY_RANK: Readonly<Record<string, number>> = {
  EMERGENCY: 8,
  ALERT: 7,
  CRITICAL: 6,
  ERROR: 5,
  WARNING: 4,
  NOTICE: 3,
  INFO: 2,
  DEBUG: 1,
  DEFAULT: 0,
};

export interface WindowFigures {
  requests: number;
  serverErrors: number;
  /** Server errors over requests, 0-1; null with no requests. */
  errorRate: number | null;
  /** The median of the window's p95 buckets, as the p95 tile reads its range; null with no latency in it. */
  p95Ms: number | null;
}

export interface TurnWindowFigures {
  turns: number;
  turnErrors: number;
  errorRate: number | null;
  p95Ms: number | null;
}

const inSelection = (time: string, sel: ChartSelection) => {
  const t = Date.parse(time);
  const a = Date.parse(sel.from);
  const b = Date.parse(sel.to);
  return t >= Math.min(a, b) && t <= Math.max(a, b);
};

/** The turn buckets covered by `sel`, summed (turns, errors) and median p95 latency. */
export function turnWindowFiguresOf(doc: TraceSeriesDoc, sel: ChartSelection): TurnWindowFigures {
  let turns = 0;
  let turnErrors = 0;
  const p95: number[] = [];
  for (const b of doc.buckets) {
    if (!inSelection(b.start, sel)) continue;
    turns += b.turns;
    turnErrors += b.errors;
    if (b.p95_ms !== null && Number.isFinite(b.p95_ms)) p95.push(b.p95_ms);
  }
  p95.sort((a, b) => a - b);
  return {
    turns: Math.round(turns),
    turnErrors: Math.round(turnErrors),
    errorRate: turns > 0 ? turnErrors / turns : null,
    p95Ms: p95.length ? p95[Math.floor(p95.length / 2)] : null,
  };
}

/** The buckets the selection covers, summed (requests, 5xx) or read as the tile reads them (p95: median of buckets). */
export function windowFiguresOf(m: MetricsResponse, sel: ChartSelection): WindowFigures {
  const requests = m.charts.find((c) => c.id === 'requests')?.series ?? [];
  let total = 0;
  let server = 0;
  for (const s of requests) {
    for (const p of s.points) {
      if (p.value === undefined || !inSelection(p.time, sel)) continue;
      total += p.value;
      if (s.name === '5xx') server += p.value;
    }
  }
  const p95 = (m.charts.find((c) => c.id === 'latency')?.series.find((s) => s.name === 'p95')?.points ?? [])
    .filter((p) => p.value !== undefined && inSelection(p.time, sel))
    .map((p) => p.value!)
    .sort((a, b) => a - b);
  return {
    requests: Math.round(total),
    serverErrors: Math.round(server),
    errorRate: total > 0 ? server / total : null,
    p95Ms: p95.length ? p95[Math.floor(p95.length / 2)] : null,
  };
}

export interface ErrorGroup {
  /** The message the entries share (first line, trimmed). */
  message: string;
  count: number;
  /** The newest entry's time, epoch ms. */
  lastAt: number;
}

/** An entry's group key: its message's first line, trimmed. */
const messageOf = (e: LogEntry) => (e.message ?? '').split('\n')[0].trim();

/** Error (and worse) entries inside the window, grouped by message, most entries first, then the newest; top `n`. */
export function topErrorsOf(entries: readonly LogEntry[], w: ChartWindow, n = INSPECTOR_TOP): ErrorGroup[] {
  const groups = new Map<string, ErrorGroup>();
  for (const e of entries) {
    if ((SEVERITY_RANK[e.severity] ?? 0) < SEVERITY_RANK.ERROR) continue;
    const at = Date.parse(e.timestamp);
    if (!(at >= w.from && at <= w.to)) continue;
    const message = messageOf(e);
    if (!message) continue;
    const g = groups.get(message);
    if (g) {
      g.count += 1;
      g.lastAt = Math.max(g.lastAt, at);
    } else groups.set(message, { message, count: 1, lastAt: at });
  }
  return [...groups.values()].sort((a, b) => b.count - a.count || b.lastAt - a.lastAt).slice(0, n);
}

export interface WindowTraceRow {
  id: string;
  /** Start time, epoch ms. */
  startMs: number;
  /** Duration in ms when reported by the trace source. */
  durationMs?: number;
  title: string;
  status: 'ok' | 'error' | 'unknown';
}

/** The decoded traces that started inside the window, longest first; top `n`. */
export function slowestTracesOf(traces: readonly TraceListEntry[], w: ChartWindow, n = INSPECTOR_TOP): WindowTraceRow[] {
  const rows: WindowTraceRow[] = [];
  for (const t of traces) {
    const startMs = Date.parse(t.start);
    if (!Number.isFinite(startMs) || startMs <= 0 || startMs < w.from || startMs > w.to) continue;
    rows.push({
      id: t.id,
      startMs,
      ...(t.duration_ms !== undefined ? { durationMs: t.duration_ms } : {}),
      title: t.title ?? '',
      status: t.status,
    });
  }
  return rows.sort((a, b) => (b.durationMs ?? -1) - (a.durationMs ?? -1) || b.startMs - a.startMs).slice(0, n);
}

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
 * The window a Monitoring chart selection covers, and where it leads: a click picks one
 * bucket, a drag a run of them; the window opens the deployment's Logs tab on Deployments or Traces, both filtered to it.
 * Pure, so the buckets' edges are tested.
 */
import type { MetricChart } from '../../platform/core/adkTypes.ts';
import { DEPLOYMENT_VIEW_PARAM } from '../deployments/logs/deploymentLogsModel.ts';

/** A selection on a chart: the first and last bucket, by their point times (a live window moves its indices). */
export interface ChartSelection {
  from: string;
  to: string;
}

/** Epoch ms. */
export interface ChartWindow {
  from: number;
  to: number;
}

/** The selection a press at `anchor` dragged to `at` makes: the buckets between them, either way. */
export function selectionOf(chart: MetricChart, anchor: number, at: number): ChartSelection | null {
  const points = chart.series[0]?.points ?? [];
  const lo = Math.max(0, Math.min(anchor, at));
  const hi = Math.min(points.length - 1, Math.max(anchor, at));
  if (!points[lo] || !points[hi]) return null;
  return { from: points[lo].time, to: points[hi].time };
}

/** The selection's bucket indices on the chart now; null when either end left the window. */
export function selectionIndices(chart: MetricChart, sel: ChartSelection | null): [number, number] | null {
  if (!sel) return null;
  const points = chart.series[0]?.points ?? [];
  const lo = points.findIndex((p) => p.time === sel.from);
  const hi = points.findIndex((p) => p.time === sel.to);
  return lo < 0 || hi < 0 ? null : [Math.min(lo, hi), Math.max(lo, hi)];
}

/**
 * The time a selection covers. Cloud Monitoring points stamp bucket-end (`anchor = 'end'`), so the window runs from one
 * bucket before the first point to the last point; `trace-series/v1` points stamp bucket-start (`anchor = 'start'`),
 * so the window runs from the first point to one bucket after the last point.
 */
export function chartWindowOf(
  chart: MetricChart,
  sel: ChartSelection,
  bucketSeconds?: number,
  anchor: 'end' | 'start' = 'end',
): ChartWindow | null {
  const points = chart.series[0]?.points ?? [];
  const spacing = points.length > 1 ? Date.parse(points[1].time) - Date.parse(points[0].time) : 0;
  const bucket = bucketSeconds ? bucketSeconds * 1000 : spacing;
  const first = Date.parse(sel.from);
  const last = Date.parse(sel.to);
  if (!Number.isFinite(first) || !Number.isFinite(last)) return null;
  const lo = Math.min(first, last);
  const hi = Math.max(first, last);
  return anchor === 'start'
    ? { from: lo, to: hi + Math.max(0, bucket) }
    : { from: lo - Math.max(0, bucket), to: hi };
}

/** Deployments' query for the window's Logs tab (`/deployments?view=logs&from=...&to=...`). */
export function windowLogsLinkOf(app: string, deployment: string, w: ChartWindow, trace?: string): Record<string, string> {
  return {
    app,
    deployment,
    [DEPLOYMENT_VIEW_PARAM]: 'logs',
    ...(trace ? { trace } : {}),
    from: String(Math.round(w.from)),
    to: String(Math.round(w.to)),
  };
}

/** Traces' query for the window (`/traces?from=...&to=...`, epoch ms). */
export const windowTracesLinkOf = (app: string, w: ChartWindow): Record<string, string> => ({
  app,
  from: String(Math.round(w.from)),
  to: String(Math.round(w.to)),
});

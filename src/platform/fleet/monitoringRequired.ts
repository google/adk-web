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
 * Monitoring's required actions (over our facts): an error rate over the
 * agent's alert, or slow turns, is something the person must look at; a link lands on its chart card under the spot's
 * fill (`AccSpot`). Pure: the agent's `agents-list/v1` rows (their
 * `attention`) and the page's readings in, `RequiredItem`s out.
 *
 * The error item's id is Home's Needs attention key for a firing alert (`${app}:error-alert`, `doneKeyOf`), so ticking
 * it on either page clears both. Slow turns have no Home item yet; their key is Monitoring's own.
 */
import { ROUTES } from '../../routes.ts';
import type { RequiredItem } from './required.ts';
import { ACC_MONITORING_ERROR_REASON, ACC_MONITORING_LATENCY_REASON } from '../../copy.ts';

/** What the page reads off its charts: the latest error rate (0..1) and alert, the latest p95 and its range's median. */
export interface MonitoringReadings {
  errorNow?: number;
  alert?: number;
  p95Now?: number;
  p95Typical?: number;
}

/** A p95 this many times its range's median reads as slow turns. */
export const SLOW_TURNS_FACTOR = 2;

export const errorItemId = (app: string) => `${app}:error-alert`;
export const latencyItemId = (app: string) => `${app}:monitoring-latency`;

export function monitoringRequired(app: string, r: MonitoringReadings): RequiredItem[] {
  const overAlert = r.alert !== undefined && r.errorNow !== undefined && r.errorNow > r.alert;
  const slow = r.p95Now !== undefined && !!r.p95Typical && r.p95Now > r.p95Typical * SLOW_TURNS_FACTOR;
  const page = ROUTES.DEV_TOOLS_ADK_MONITORING;
  return [
    ...(overAlert
      ? [{ id: errorItemId(app), severity: 'error' as const, reason: ACC_MONITORING_ERROR_REASON, page, spot: 'monitoring:error-rate' as const, agent: app }]
      : []),
    ...(slow
      ? [{ id: latencyItemId(app), severity: 'warning' as const, reason: ACC_MONITORING_LATENCY_REASON, page, spot: 'monitoring:latency' as const, agent: app }]
      : []),
  ];
}

/** The median of a series' values, or undefined with none. */
export function medianOf(values: readonly (number | null | undefined)[]): number | undefined {
  const v = values.filter((x): x is number => typeof x === 'number').sort((a, b) => a - b);
  return v.length ? v[Math.floor(v.length / 2)] : undefined;
}

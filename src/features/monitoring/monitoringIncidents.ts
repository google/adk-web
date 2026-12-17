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
 * Monitoring's Security incidents chart (one of the charts, like the Tokens chart): a card in the turn charts' grid, after Tokens, on the same buckets. Each bar is the incidents
 * open at that time, stacked by severity, worst at the base: the last bar is the open count Key metrics shows. Read
 * through `HubClient.listSecurityIncidents`; on a live HTTP hub it maps active `class: 'threat'` signals from
 * `/api/v1/signals?view=all` (SCC / Agent Anomaly Detection) and answers `reported: false` until an incident source is
 * ready, so the plot shows the Key metrics card's gap words instead of 0. The card is the `monitoring:incidents` spot,
 * where the Security incidents card's footer rows land.
 */
import type { SecurityIncident, SecurityIncidentsDoc, TraceSeriesDoc } from '../../hub/index.ts';
import type { SpotStrip } from '../../ui/shared/Spot.tsx';
import { VIZ_SERIES } from '../../ui/shared/dataviz/viz.ts';
import { agentId, resolveDeploymentScope } from '../../platform/core/runtimeScope.ts';
import type { HubClient } from '../../platform/query/index.ts';
import { relativeTime } from '../../platform/core/format.ts';
import type { TurnChart } from './turns/turnSeries.ts';
import {
  ACC_KM_GAP_INCIDENTS,
  ACC_MON_INCIDENT_SEVERITY,
  ACC_MON_INCIDENTS,
  ACC_MON_INCIDENTS_FAILED,
  ACC_MON_INCIDENTS_NONE,
  accMonIncidentsNewest,
  accMonIncidentsOpen,
  accMonIncidentsTakeaway,
} from '../../copy.ts';

export const securityIncidentsKey = (app: string, deploymentId: string) => ['adk', 'security-incidents', app, deploymentId] as const;

/** The deployment's open incidents (`listSecurityIncidents` in its environment). */
export const readSecurityIncidents = (hub: HubClient, app: string, deploymentId: string, signal?: AbortSignal): Promise<SecurityIncidentsDoc> => {
  const scope = resolveDeploymentScope(hub, app, deploymentId);
  return hub.listSecurityIncidents(agentId(app), scope.resource ? { env: scope.env, resource: scope.resource } : { env: scope.env }, signal);
};

/** Worst first: the stack's base and its legend's first entry. */
const SEVERITIES: readonly SecurityIncident['severity'][] = ['critical', 'high', 'medium', 'low'];

const newestFirst = (incidents: readonly SecurityIncident[]) => [...incidents].sort((a, b) => Date.parse(b.detected_at) - Date.parse(a.detected_at));

/**
 * The chart on the turn charts' buckets. The incidents are amounts (a chart about
 * vulnerabilities draws in the blue family): one series takes the turns chart's step, several step down the family from
 * the worst severity. No open incident is a reading (zero bars, the plot says so); no source or a failed read is a gap.
 */
export function incidentsChart(read: { doc?: SecurityIncidentsDoc; failed: boolean }, turns: TraceSeriesDoc, now = Date.now()): TurnChart {
  const width = turns.bucket_seconds * 1000;
  const open = read.doc?.reported ? read.doc.incidents : [];
  const present = SEVERITIES.filter((s) => open.some((i) => i.severity === s));
  const reading = !!read.doc?.reported;
  /** One series' bars: the incidents of `match` detected before each bucket's end (none counted on a gap). */
  const pointsOf = (match: (i: SecurityIncident) => boolean) =>
    turns.buckets.map((b) => {
      const end = Date.parse(b.start) + width;
      return { time: b.start, value: reading ? open.filter((i) => match(i) && Date.parse(i.detected_at) < end).length : undefined };
    });
  const series = present.length
    ? present.map((severity) => ({ name: ACC_MON_INCIDENT_SEVERITY[severity], color: 'primary' as const, points: pointsOf((i) => i.severity === severity) }))
    : [{ name: ACC_MON_INCIDENTS, color: 'primary' as const, points: pointsOf(() => true) }];
  const inks = Object.fromEntries(series.map((s, k) => [s.name, series.length === 1 ? VIZ_SERIES[1] : VIZ_SERIES[Math.min(k, VIZ_SERIES.length - 1)]]));
  const error = read.failed && !read.doc ? ACC_MON_INCIDENTS_FAILED : !reading ? ACC_KM_GAP_INCIDENTS : open.length === 0 ? ACC_MON_INCIDENTS_NONE : undefined;
  const newest = newestFirst(open)[0];
  return {
    chart: { id: 'incidents', title: ACC_MON_INCIDENTS, unit: ACC_MON_INCIDENTS, kind: 'bars', series, ...(error ? { error } : {}) },
    takeaway: newest
      ? accMonIncidentsTakeaway(open.length, relativeTime(newest.detected_at, now), present.length === 1 ? ACC_MON_INCIDENT_SEVERITY[present[0]] : undefined)
      : reading
        ? ACC_MON_INCIDENTS_NONE
        : undefined,
    inks,
  };
}

/** The landing's words (its screen-reader description): how many are open and the newest finding, or why none show. */
export function incidentsSpotStrip(read: { doc?: SecurityIncidentsDoc; failed: boolean }): SpotStrip | undefined {
  const doc = read.doc;
  if (!doc) return read.failed ? { title: ACC_MON_INCIDENTS_FAILED } : undefined;
  if (!doc.reported) return { title: ACC_KM_GAP_INCIDENTS };
  const newest = newestFirst(doc.incidents)[0];
  return newest ? { title: accMonIncidentsOpen(doc.incidents.length), fact: accMonIncidentsNewest(newest.title, doc.incidents.length) } : { title: ACC_MON_INCIDENTS_NONE };
}

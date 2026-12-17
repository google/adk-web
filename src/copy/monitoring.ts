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

// User-facing copy for Monitoring's chart window inspector.
// Re-exported from src/copy.ts: import from there like any other string.

export const ACC_MON_VIEW_LOGS = 'View logs for this window';
export const ACC_MON_VIEW_TRACES = 'View traces for this window';
export const accMonInspectorTitle = (from: string, to: string) => `${from} – ${to}`;
export const ACC_MON_INSPECT_REQUESTS = 'Requests';
export const ACC_MON_INSPECT_SERVER_ERRORS = 'Server errors';
export const ACC_MON_INSPECT_P95 = 'p95 latency';
export const accMonInspectServerErrors = (rate: string, count: string) => `${rate} (${count})`;
export const ACC_MON_TOP_ERRORS = 'Top errors';
export const ACC_MON_TOP_ERRORS_EMPTY = 'No errors logged in this window';
export const ACC_MON_TOP_ERRORS_FAILED = 'Couldn’t read the logs for this window';
export const accMonErrorFact = (count: number, last: string) => `${count} ${count === 1 ? 'entry' : 'entries'}, last at ${last}`;
export const ACC_MON_SLOWEST_TRACES = 'Slowest traces';
export const ACC_MON_SLOWEST_EMPTY = 'No traces started in this window';
export const ACC_MON_SLOWEST_FAILED = 'Couldn’t read the traces for this window';
export const ACC_MON_TRACE_UNTITLED = 'Untitled trace';
export const accMonTraceFact = (failed: boolean, took: string, at: string) =>
  [failed ? 'Failed' : '', took, at].filter(Boolean).join(', ');

/** The accessible name of Monitoring's one connected group of cards (`MonitoringBoard`). */
export const ACC_MON_BOARD_LABEL = 'Monitoring cards';

// Turn cost chart (`turnSeries.ts`). No provenance footnote under the charts.
export const ADK_TURNS_CHART_COST = 'Estimated cost (list price)';
export const ADK_TURNS_SERIES_COST = 'estimated cost';
export const ADK_TURNS_COST_ZERO = '$0 estimated cost in this range';
export const adkTurnsCostTotal = (cost: string) => `${cost} estimated (list price) in this range`;
export const adkTurnsCostReportedTotal = (cost: string) => `${cost} recorded in this range`;
export const adkTurnsCostPartial = (cost: string, priced: number, total: number) =>
  `${cost} estimated (list price), ${priced} of ${total} turns priced`;
export const adkTurnsCostReportedPartial = (cost: string, priced: number, total: number) =>
  `${cost} recorded, ${priced} of ${total} turns priced`;
// An agent's open security incidents, a chart on its Monitoring page.
export const ACC_MON_INCIDENTS = 'Security incidents';
export const ACC_MON_INCIDENTS_NONE = 'No open security incidents';
export const ACC_MON_INCIDENTS_FAILED = 'Couldn’t read the security incidents';
export const ACC_MON_INCIDENT_SEVERITY = { critical: 'Critical', high: 'High', medium: 'Medium', low: 'Low' } as const;
export const accMonIncidentsOpen = (n: number) => (n === 1 ? '1 open security incident' : `${n} open security incidents`);
/** "2 open, high severity, newest 5 hours ago": the severity only when every open incident shares it. */
export const accMonIncidentsTakeaway = (open: number, ago: string, severity?: string) =>
  `${open} open${severity ? `, ${severity.toLowerCase()} severity` : ''}, ${open === 1 ? 'detected' : 'newest'} ${ago}`;
export const accMonIncidentsNewest = (title: string, open: number) => (open === 1 ? title : `Newest: ${title}`);

// Layer SubTabs, cross-layer KPI strip, Turn error rate, and Turn inspector labels.
export const ACC_MON_TABS_LABEL = 'Telemetry layers';
export const ACC_MON_TAB_AGENT = 'Agent';
export const ACC_MON_TAB_RUNTIME = 'Runtime';
export const accMonTabServerErrors = (n: number) => (n === 1 ? '1 error' : `${n} errors`);
export const ACC_MON_TAB_ALERT = 'Alert';

export const ACC_MON_KPI_GROUP_LABEL = 'Monitoring key metrics';
export const ACC_MON_KPI_TURNS = 'Turns';
export const ACC_MON_KPI_TURN_ERRORS = 'Turn error rate';
export const ACC_MON_KPI_TURN_LATENCY = 'Turn p95 latency';
export const ACC_MON_KPI_TOKENS = 'Tokens';
export const ACC_MON_KPI_COST = 'Estimated cost';
export const ACC_MON_KPI_COST_REPORTED = 'Cost';
export const accMonKpiTokensSplit = (input: string, output: string) => `${input} in, ${output} out`;
export const accMonKpiTurnsOf = (errors: number, turns: number) => `${errors} of ${turns} ${turns === 1 ? 'turn' : 'turns'}`;
export const accMonKpiRequestsOf = (errors: number, requests: number) =>
  `${errors} of ${requests} ${requests === 1 ? 'request' : 'requests'}`;
export const accMonKpiSource = (source: string) => `Source: ${source}`;
export const accMonKpiCostBasis = (priced: number, total: number, reported: boolean) =>
  priced < total
    ? `${priced} of ${total} ${total === 1 ? 'turn' : 'turns'} priced`
    : reported
      ? 'Recorded cost across priced turns'
      : 'Published list price across priced turns';
export const accMonKpiLatencyPeak = (peak: string) => `Peak ${peak}`;

export const ADK_TURNS_CHART_ERROR_RATE = 'Turn error rate';
export const ADK_TURNS_CHART_TURN_LATENCY = 'Turn latency';
export const adkTurnsZeroErrorRate = (turns: string, one: boolean) => `0% turn error rate across ${turns} ${one ? 'turn' : 'turns'}`;
export const adkTurnsErrorRateSummary = (rate: string, errors: string, turns: string, oneTurn: boolean) =>
  `${rate} turn error rate (${errors} of ${turns} ${oneTurn ? 'turn' : 'turns'})`;
export const accMonRatioReadout = (
  time: string,
  rate: string,
  errors: number,
  total: number,
  singular: string,
  plural: string,
) => `${time}: ${rate} (${errors} of ${total} ${total === 1 ? singular : plural})`;
export const accMonNoTrafficReadout = (time: string, plural: string) => `${time}: no ${plural}`;

export const ACC_MON_INSPECT_TURNS = 'Turns';
export const ACC_MON_INSPECT_TURN_ERRORS = 'Turn errors';
export const ACC_MON_INSPECT_TURN_P95 = 'Turn p95 latency';

export const ACC_MON_TRACE_SOURCE_CLOUD_TRACE = 'Cloud Trace';
export const ACC_MON_TRACE_SOURCE_BIGQUERY = 'BigQuery';
export const ACC_MON_TRACE_SOURCE_GCS = 'GCS';
export const ACC_MON_TRACE_SOURCE_SERVED = 'Serving traces';

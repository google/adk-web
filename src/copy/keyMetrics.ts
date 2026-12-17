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

// Copy strings for the Key metrics section.
// Re-exported from src/copy.ts: import it from there like any other string.

// ─── The section and its dialog ────────────────────────────────────────────────
// [keyMetrics:section]
/** The section's title: no freshness after it. */
export const ACC_KM_TITLE = 'Key metrics';
/** The icon-only Edit at the title line's end: its name and tooltip. */
/**
 * A section's Edit control: "Edit" and the section's title as it reads on the title line, one pattern for every
 * section, Key metrics, a Manager section and a board alike ("Edit Key metrics", "Edit Cost & usage").
 */
export const accEditSection = (section: string): string => `Edit ${section}`;
export const ACC_KM_EDIT = accEditSection(ACC_KM_TITLE);
export const ACC_KM_DIALOG_TITLE = 'Key metrics';
export const ACC_KM_DIALOG_LIST = 'Metrics';
/** Save waits for one pick; the list's broken-rule line under it says why. */
export const ACC_KM_DIALOG_MIN = 'Pick at least one metric';
/** The dialog footer's start: the page's default metrics back in the draft, kept on Save. */
export const ACC_KM_DIALOG_RESET = 'Set to default';
// [/keyMetrics:section]

// ─── Metric names ──────────────────────────────────────────────────────────────
// [keyMetrics:metrics]
export const ACC_KM_TOKENS = 'Tokens, 7 days';
export const ACC_KM_SPEND = 'Spend, 7 days';
export const ACC_KM_SPEND_ESTIMATED = 'Estimated spend, 7 days';
/** Spend read from a row's `details` line (scale's sample rows, Substrate's estimate): a month-to-date figure. */
export const ACC_KM_SPEND_MONTH = 'Spend this month';
export const ACC_KM_ACTIVE = 'Active deployments';
export const ACC_KM_INCIDENTS = 'Security incidents';
export const ACC_KM_VULNERABILITIES = 'Vulnerabilities';
export const ACC_KM_REQUESTS = 'Requests, 7 days';
export const ACC_KM_REQUESTS_24H = 'Requests, 24 hours';
export const ACC_KM_TURNS_7D = 'Turns, 7 days';
export const ACC_KM_ERRORS = 'Error rate';
export const ACC_KM_LATENCY = 'p95 latency';
export const ACC_KM_REQUEST_LATENCY = 'Request p95 latency';
export const accKmLatencyRequestValue = (v: string) => `${v} / request`;
export const accKmLatencyTurnValue = (v: string) => `${v} / turn`;
export const ACC_KM_PASS_RATE = 'Eval pass rate';
// [/keyMetrics:metrics]

// ─── Readings: details, footers, gaps ──────────────────────────────────────────
// [keyMetrics:readings]
export const ACC_KM_NO_CHANGE = 'No change';
export const ACC_KM_VS_PRIOR = 'vs prior 7 days';
export const accKmChange = (direction: 'up' | 'down' | 'none', amount: string, basis: string) =>
  direction === 'none' ? `${ACC_KM_NO_CHANGE} ${basis}` : `${direction === 'up' ? 'Up' : 'Down'} ${amount} ${basis}`;
export const accKmPct = (pct: string) => `${pct}%`;
export const accKmPts = (pts: string) => `${pts} pts`;
export const ACC_KM_H_LAST = 'Last 7 days';
export const ACC_KM_H_PRIOR = 'Prior 7 days';
export const ACC_KM_H_PER_DAY = 'Per day';
export const ACC_KM_H_INPUT = 'Input';
export const ACC_KM_H_OUTPUT = 'Output';
export const ACC_KM_H_READ = 'Deployments read';
export const accKmRead = (read: number, total: number) => (read < total ? `${read} of ${total}` : String(total));
/** A Key metrics card while some of its reads are still out: its figure covers the ones that answered. */
export const accKmReadingMore = (n: number) => `Reading ${n} more`;
export const ACC_KM_H_AGENTS_RUN = 'Agents with a run';
export const ACC_KM_H_SERVING = 'Agents serving';
export const accKmOfAgents = (n: number) => `of ${n} ${n === 1 ? 'agent' : 'agents'}`;
export const accKmInEnvs = (n: number) => (n === 1 ? 'in 1 env' : `in ${n} envs`);
export const accKmDiscoveredNote = (n: number) => `${n} discovered ${n === 1 ? 'agent' : 'agents'} not in catalog`;
export const accKmAgentsInScope = (measured: number, total: number) => `${measured} of ${total} ${total === 1 ? 'agent' : 'agents'}`;
export const ACC_KM_F_MODELS_TOKENS = 'Top models by tokens';
export const ACC_KM_F_MODELS_TOKENS_ESTIMATED = 'Top models by tokens (estimated from spend)';
export const ACC_KM_F_MODELS_SPEND = 'Top models by spend';
export const ACC_KM_F_ENVS = 'Agents serving in each environment';
export const ACC_KM_F_REQUESTS = 'Busiest agents';
export const ACC_KM_F_ERRORS = 'Highest error rates';
export const ACC_KM_F_LATENCY = 'Slowest agents';
export const ACC_KM_F_PASS_RATE = 'Lowest pass rates';
export const ACC_KM_F_INCIDENTS = 'Most open incidents';
export const ACC_KM_F_NO_INCIDENTS = 'No open incidents';
export const ACC_KM_F_NO_ERRORS = 'No errors in 7 days';
export const ACC_KM_F_NO_TRAFFIC = 'No traffic yet';
export const ACC_KM_F_NO_DEPLOYMENTS = 'Nothing deployed yet';
export const ACC_KM_F_NO_RUNS = 'No eval runs yet';
/** A figure the readings don't hold yet: the card's dash says why (the hub never invents a 0). */
export const ACC_KM_NO_TRAFFIC = 'No traffic in 7 days';
/** Cloud Monitoring has requests, but the 7-day trace series has no turns to measure turn latency from yet. */
export const ACC_KM_NO_TRACED_TURNS = 'No traced turns in 7 days';
export const ACC_KM_NOT_DEPLOYED = 'Not deployed';
export const ACC_KM_NO_TOKENS = 'The trace source counts no tokens';
/** Turns came in, but the source keeps no per-turn latency (BigQuery `trajectory_summaries`, as agents-cli reads it). */
export const ACC_KM_NO_LATENCY = 'Not recorded by BigQuery';
export const ACC_KM_NO_RUNS = 'No eval runs yet';
/** Hub field gap messages shown when metrics sources are absent. */
export const ACC_KM_GAP_SPEND = 'Spend is not on the hub yet';
export const ACC_KM_GAP_MODELS = 'Usage by model is not on the hub yet';
export const ACC_KM_GAP_INCIDENTS = 'No security incidents source yet';
export const ACC_KM_GAP_VULNERABILITIES = 'No vulnerability scanner set up yet';
export const ACC_KM_VULN_LOCKFILE = 'Lockfile CVEs';
export const accKmVulnLockfile = (file: string) => `Lockfile CVEs (${file})`;
export const ACC_KM_VULN_CONTAINER = 'Container CVEs';
/** Active deployments' footer when the hub counts serving agents but its reply names no environment for them. */
export const ACC_KM_GAP_ENVS = 'Environments are not on the hub yet';

// Trace-derived 7d list-price spend provenance
export const ACC_KM_SPEND_INLINE_LIST = 'List price';
export const ACC_KM_SPEND_INLINE_REPORTED = 'Reported on traces';
export const ACC_KM_SPEND_INLINE_FALLBACK = 'stale cache';
export const ACC_KM_H_BASIS = 'Basis';
export const ACC_KM_SPEND_BASIS_LIST = 'Estimated (list price)';
export const ACC_KM_SPEND_BASIS_REPORTED = 'Reported on traces';
export const ACC_KM_H_SNAPSHOT = 'Price snapshot';
export const ACC_KM_H_PRICE_CACHE = 'Catalog';
export const ACC_KM_SPEND_FALLBACK = 'Fallback cache (fresh catalog unavailable)';
export const ACC_KM_H_COVERAGE = 'Priced turns';
export const accKmPricedTurns = (priced: number, total: number) => `${priced} of ${total} turns priced`;
export const accKmPricedTurnsShort = (priced: number, total: number) => `${priced} of ${total} turns`;
export const ACC_KM_F_SPEND_AGENTS = 'Highest estimated spend';
export const ACC_KM_F_TOKENS_AGENTS = 'Highest token usage';
export const ACC_KM_F_TURNS = 'Most turns';
export const ACC_KM_F_EVAL_COVERAGE = 'Lowest eval coverage';
export const ACC_KM_F_SPEND_MTD = 'Highest month-to-date spend';
export const ACC_KM_F_NO_DATA = 'No data yet';
// [/keyMetrics:readings]

// A card's detail lists every row behind its figure; a capped read says how much it covers.
export const ACC_KM_COL_AGENTS_READ = 'Agents read';
export const ACC_KM_COL_SOURCE = 'Source';
export const accKmAgentsRead = (read: number, agents: number) => `${read} of ${agents}`;
export const accKmReadHint = (read: number, of: number) =>
  `Read from ${read} of ${of} serving deployments, Production first. The hub has no fleet-wide trace read yet.`;
export const ACC_KM_EXT_TOKENS = 'Tokens, 7 days';
export const ACC_KM_SEARCH_MODELS = 'Search';

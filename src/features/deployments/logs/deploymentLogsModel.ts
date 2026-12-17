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
 * The Deployments page's Logs tab, pure: the deep link that opens a deployment's Logs tab
 * (`?deployment=<id>&view=logs`, with `trace=<id>` and `from=`/`to=` epoch ms), the window a Traces run links with, the
 * filters the tab applies to the entries it read, and the Cloud Logging URL it copies.
 *
 * `view`, not `tab`: `tab` is the horizontal agent tab's parameter.
 */
import type { LogEntry, LogsResponse } from '../../../platform/core/adkTypes.ts';
import { SEVERITY_RANK, logNameOf } from './logRows.tsx';

const DEPLOYMENT_PARAM = 'deployment';
export const DEPLOYMENT_VIEW_PARAM = 'view';
const LOGS_TRACE_PARAM = 'trace';
const LOGS_FROM_PARAM = 'from';
const LOGS_TO_PARAM = 'to';
const LOGS_REVISION_PARAM = 'revision';

/**
 * The deployment page's view tabs: Overview (default) and Logs.
 */
export type DeploymentTab = 'overview' | 'logs';

/** What a link asks the Deployments page to open: one deployment's tab, and for Logs a trace, window, or revision. */
export interface DeploymentLink {
  deployment: string | null;
  tab: DeploymentTab;
  trace: string | null;
  revision: string | null;
  /** Epoch ms. */
  from: number | null;
  to: number | null;
}

const epoch = (v: string | null) => {
  if (!v) return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};

export function readDeploymentLink(params: URLSearchParams): DeploymentLink {
  return {
    deployment: params.get(DEPLOYMENT_PARAM) || null,
    tab: params.get(DEPLOYMENT_VIEW_PARAM) === 'logs' ? 'logs' : 'overview',
    trace: params.get(LOGS_TRACE_PARAM) || null,
    revision: params.get(LOGS_REVISION_PARAM) || null,
    from: epoch(params.get(LOGS_FROM_PARAM)),
    to: epoch(params.get(LOGS_TO_PARAM)),
  };
}

/** The query a link to a deployment's Logs tab carries (`useAdkNavigate` adds the app). */
export function deploymentLogsLinkOf(o: {
  deployment: string;
  trace?: string | null;
  revision?: string | null;
  from?: number | null;
  to?: number | null;
}): Record<string, string> {
  const out: Record<string, string> = { [DEPLOYMENT_PARAM]: o.deployment, [DEPLOYMENT_VIEW_PARAM]: 'logs' };
  if (o.trace) out[LOGS_TRACE_PARAM] = o.trace;
  if (o.revision) out[LOGS_REVISION_PARAM] = o.revision;
  if (o.from) out[LOGS_FROM_PARAM] = String(Math.round(o.from));
  if (o.to) out[LOGS_TO_PARAM] = String(Math.round(o.to));
  return out;
}

/** The slack around a run when Traces links to its logs: 30 seconds either side. */
const LOGS_RUN_SLACK_MS = 30_000;

/** A run's logs window: 30s before it started to 30s after it ended. `startSec` is seconds since the epoch. */
export function runLogsWindowOf(startSec: number, durationMs: number): { from: number; to: number } {
  const start = startSec * 1000;
  return { from: start - LOGS_RUN_SLACK_MS, to: start + Math.max(0, durationMs) + LOGS_RUN_SLACK_MS };
}

/** The severity filter: everything, or this severity and worse. */
export type SeverityFilter = 'all' | 'INFO' | 'WARNING' | 'ERROR';

export interface LogsFilter {
  severity: SeverityFilter;
  /** One revision's entries, or every revision's (null). */
  revision: string | null;
  /** Words to find, case-insensitive, in the message, log, request path, trace, labels and payload. */
  text: string;
  /** A trace or session id a link names: entries that mention it. */
  trace: string | null;
  /** Epoch ms; the upper end of a linked window. The lower end goes to the server as `start`. */
  to: number | null;
  /** The header filters' picks: exact severities, log names and revisions; empty keeps all. */
  severities?: ReadonlySet<string>;
  logs?: ReadonlySet<string>;
  revisions?: ReadonlySet<string>;
}

export const NO_LOGS_FILTER: LogsFilter = { severity: 'all', revision: null, text: '', trace: null, to: null };

/** Everything an entry says, lower case, for the text and trace filters. */
function haystackOf(e: LogEntry): string {
  return [
    e.message,
    e.log ?? '',
    e.httpRequest?.method ?? '',
    e.httpRequest?.path ?? '',
    e.httpRequest?.status !== undefined ? String(e.httpRequest.status) : '',
    e.trace ?? '',
    e.revision ?? '',
    ...Object.values(e.labels ?? {}),
    e.payload ? JSON.stringify(e.payload) : '',
  ]
    .join(' ')
    .toLowerCase();
}

export function mentions(e: LogEntry, needle: string): boolean {
  const n = needle.trim().toLowerCase();
  return !n || haystackOf(e).includes(n);
}

export function filterLogEntries(entries: readonly LogEntry[], f: LogsFilter): LogEntry[] {
  const min = f.severity === 'all' ? -1 : (SEVERITY_RANK[f.severity] ?? 0);
  const picked = (set: ReadonlySet<string> | undefined, value: string | undefined) => !set?.size || (value !== undefined && set.has(value));
  return entries.filter(
    (e) =>
      (SEVERITY_RANK[e.severity] ?? 0) >= min &&
      (!f.revision || e.revision === f.revision) &&
      picked(f.severities, e.severity) &&
      picked(f.logs, logNameOf(e.log)) &&
      picked(f.revisions, e.revision) &&
      (!f.to || Date.parse(e.timestamp) <= f.to) &&
      (!f.trace || mentions(e, f.trace)) &&
      mentions(e, f.text),
  );
}

/**
 * What the server is asked for when the Severity filter holds picks: the least picked severity and worse (the hub's
 * `severity`), so a pick of errors reads errors across the whole window; the table then keeps the exact picks.
 */
export function severityThresholdOf(picks: ReadonlySet<string>): Exclude<SeverityFilter, 'all'> | undefined {
  if (!picks.size) return undefined;
  const least = Math.min(...[...picks].map((s) => SEVERITY_RANK[s] ?? 0));
  if (least >= SEVERITY_RANK.ERROR) return 'ERROR';
  if (least >= SEVERITY_RANK.WARNING) return 'WARNING';
  if (least >= SEVERITY_RANK.INFO) return 'INFO';
  return undefined;
}

/** The revisions the entries name, newest entry's first. */
export function revisionsOf(entries: readonly LogEntry[]): string[] {
  const seen: string[] = [];
  for (const e of entries) if (e.revision && !seen.includes(e.revision)) seen.push(e.revision);
  return seen;
}

/** Cloud Logging's query page for the read: the server's own link, else one built from its filter. */
export function cloudLoggingUrlOf(res: Pick<LogsResponse, 'consoleUrl' | 'filter'> | undefined, project = ''): string | null {
  if (!res) return null;
  if (res.consoleUrl) return res.consoleUrl;
  if (!res.filter) return null;
  return `https://console.cloud.google.com/logs/query;query=${encodeURIComponent(res.filter)}${project ? `?project=${encodeURIComponent(project)}` : ''}`;
}


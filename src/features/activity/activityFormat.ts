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

// What the feed's rows say (Q51). Pure, so the rules are tested without a screen.
import {
  ACTIVITY_CALLER_ACC,
  ACTIVITY_CALLER_PERSON,
  ACTIVITY_CANCELLED,
  ACTIVITY_ENDED,
  ACTIVITY_FAILED,
  ACTIVITY_PASSED,
  ACTIVITY_RUNNING,
  activityExit,
} from '../../copy.ts';
import { ROUTES } from '../../routes.ts';
import type { ActivityRow } from '../../hub/activityFeed.ts';

export const callerName = (caller: string): string =>
  caller === 'person' ? ACTIVITY_CALLER_PERSON : caller === 'acc' ? ACTIVITY_CALLER_ACC : caller;

/** Elapsed time (`frozenAt`: the clock stopped there, the stream dropped): `5s`, `1m 05s`, `1h 02m`. Live while a row runs (pass `now`); fixed after. Null with no duration (ended). */
export function rowDurationMs(row: ActivityRow, now: number, frozenAt?: number): number | null {
  if (row.status === 'running') return Math.max(0, (frozenAt ?? now) - row.startedAt);
  return row.durationMs;
}

export function formatDuration(ms: number | null): string {
  if (ms === null) return '-';
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${String(s % 60).padStart(2, '0')}s`;
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;
}

/** The result's word and its detail: a failure shows its `error_class`, or the exit code when there is none. */
export function rowResult(row: ActivityRow): { label: string; detail: string | null } {
  switch (row.status) {
    case 'running':
      return { label: ACTIVITY_RUNNING, detail: null };
    case 'passed':
      return { label: ACTIVITY_PASSED, detail: null };
    case 'cancelled':
      return { label: ACTIVITY_CANCELLED, detail: null };
    case 'ended':
      return { label: ACTIVITY_ENDED, detail: null };
    case 'failed':
      return { label: ACTIVITY_FAILED, detail: row.errorClass ?? activityExit(row.exitCode ?? 1) };
  }
}

export function formatStart(startedAt: number, now: number): string {
  const d = new Date(startedAt);
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return new Date(now).toDateString() === d.toDateString() ? time : `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })} ${time}`;
}

export interface ActivityScope {
  app: string;
  /** The agent's local repo, when the URL or the fleet names one. */
  repo: string | null;
}

/** A row belongs to the agent in scope when its `agent` and, if the scope knows the repo, its `repo` match. */
export const inScope = (row: ActivityRow, scope: ActivityScope): boolean =>
  row.agent === scope.app && (scope.repo === null || row.repo === scope.repo);

export type NoticeTarget = 'eval' | 'deploy';

export const NOTICE_ROUTE = { eval: ROUTES.DEV_TOOLS_ADK_EVAL_RUNS, deploy: ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS } as const;

/** Where an `eval` or `deploy` row's result lands, for the agent it ran in; nothing for other commands or a row with no agent. */
export function rowLink(row: ActivityRow): { target: NoticeTarget; app: string; repo: string | null } | null {
  const head = row.commandPath?.split('.')[0];
  return row.agent && (head === 'eval' || head === 'deploy') ? { target: head, app: row.agent, repo: row.repo } : null;
}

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

// Eval runs started from ACC (#1448, CUJ-2.1.3): one job per agent, streamed in background memory so closing the dialog
// or leaving the page loses nothing, and remembered by id in localStorage so a reloaded or reopened page reattaches to
// the hub's job (which runs on whether or not a page watches it). A second start while one runs (`409 job_running`)
// attaches to the running job instead. Mirrors `deployments/deployJobStore.ts`.
import { useSyncExternalStore } from 'react';
import { HubError, type HubClient, type JobEvent, type StartEvalRunOptions } from '../../../hub/index.ts';
import { stripAnsi } from '../../../platform/core/format.ts';

type EvalRunJobPhase = 'starting' | 'running' | 'succeeded' | 'failed' | 'cancelled' | 'interrupted';

export type EvalRunVerdict = 'PASS' | 'FAIL' | 'INCONCLUSIVE';

export interface EvalRunJobSnapshot {
  agent: string;
  jobId: string | null;
  phase: EvalRunJobPhase;
  /** The command's step: `generate` runs the cases, `grade` scores them. */
  step: 'generate' | 'grade' | null;
  /** The command's latest log line ("Ran case refund-ask-1 (3/12)"). */
  detail: string | null;
  /** Optional saved experiment ID passed via `--experiment` when starting this run. */
  experimentId: string | null;
  /** From the `result` event: the run the job wrote, its verdict, and its trial/case counts. */
  runId: string | null;
  verdict: EvalRunVerdict | null;
  passed: number | null;
  total: number | null;
  caseCount: number | null;
  trialsPerCase: number | null;
  judgeErrors: number | null;
  error: string | null;
  cancelling: boolean;
  /** The job was already running when this page asked to start one (409), or the page reattached to it. */
  attached: boolean;
}

/** One `agents-cli eval run --events jsonl` line (`eval-run-event/v1`), however the job log carried it. */
interface EvalRunEvent {
  event: 'progress' | 'log' | 'result' | 'error';
  phase?: string;
  status?: string;
  verdict?: EvalRunVerdict | null;
  message?: string;
  run?: {
    run_id?: string;
    counts?: { total?: number; passed?: number; scheduled?: number; judge_errors?: number };
    dataset?: { case_count?: number | null } | null;
    inference?: { trials_per_case?: number | null } | null;
  } | null;
  cases?: { case_id?: string; sample_index?: number }[];
  passed?: number;
  failed?: number;
}

const KINDS = new Set(['progress', 'log', 'result', 'error']);

/**
 * The eval run event a job line holds. `agents-cli eval run --events jsonl` emits `_json_output.py` lines
 * (`type: 'progress' | 'log' | 'result' | 'error'`), which `hub/jobs.py` passes through unwrapped (`result` carries
 * the `eval-run/v1` payload under `data`, and `error` carries `{code, message, exit_code, step?}` under `error`).
 * Legacy `eval-run-event/v1` objects (keyed `event`, wrapped in a `stdout` line's `text`) and flat fixture lines
 * are also accepted. Anything else is not an eval run event.
 */
export function readEvalRunEvent(line: JobEvent): EvalRunEvent | null {
  if (KINDS.has(line.type)) {
    if (line.type === 'result' && line.data && typeof line.data === 'object') {
      return { ...(line.data as Record<string, unknown>), event: 'result' } as EvalRunEvent;
    }
    if (line.type === 'error' && line.error && typeof line.error === 'object') {
      const errObj = line.error as Record<string, unknown>;
      return {
        ...(line as object),
        event: 'error',
        ...(typeof errObj.message === 'string' ? { message: errObj.message } : {}),
        ...(typeof errObj.step === 'string' ? { phase: errObj.step } : {}),
      } as EvalRunEvent;
    }
    const step = typeof line.step === 'string' ? line.step : undefined;
    return { ...(line as object), event: line.type as EvalRunEvent['event'], ...(step && !line.phase ? { phase: step } : {}) } as EvalRunEvent;
  }
  if (typeof line.text !== 'string' || !line.text.trimStart().startsWith('{')) return null;
  try {
    const value = JSON.parse(line.text) as Record<string, unknown>;
    return value && typeof value.event === 'string' && KINDS.has(value.event) ? (value as unknown as EvalRunEvent) : null;
  } catch {
    return null;
  }
}

// ─── Remembered jobs ─────────────────────────────────────────────────────────────────────────────────────────────

const STORAGE_KEY = 'acc.evalRunJobs';

interface RememberedJob {
  jobId: string;
  experimentId: string | null;
}

function remembered(): Record<string, RememberedJob> {
  try {
    const value = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '{}') as unknown;
    if (!value || typeof value !== 'object') return {};
    const out: Record<string, RememberedJob> = {};
    for (const [agent, raw] of Object.entries(value as Record<string, unknown>)) {
      if (typeof raw === 'string' && raw) {
        out[agent] = { jobId: raw, experimentId: null };
      } else if (raw && typeof raw === 'object' && typeof (raw as { jobId?: unknown }).jobId === 'string' && (raw as { jobId: string }).jobId) {
        const exp = (raw as { experimentId?: unknown }).experimentId;
        out[agent] = { jobId: (raw as { jobId: string }).jobId, experimentId: typeof exp === 'string' && exp ? exp : null };
      }
    }
    return out;
  } catch {
    return {};
  }
}

function remember(agent: string, jobId: string | null, experimentId: string | null = null): void {
  try {
    const next = remembered();
    if (jobId) next[agent] = { jobId, experimentId };
    else delete next[agent];
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Storage off (private window): the job still streams while this page is open.
  }
}

// ─── Store ───────────────────────────────────────────────────────────────────────────────────────────────────────

interface JobEntry {
  client: HubClient;
  snapshot: EvalRunJobSnapshot;
  abort: AbortController;
}

const entries = new Map<string, JobEntry>();
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

export const isEvalRunActive = (s: EvalRunJobSnapshot | null | undefined): boolean => s?.phase === 'starting' || s?.phase === 'running';

const blank = (agent: string, attached: boolean, experimentId: string | null = null): EvalRunJobSnapshot => ({
  agent,
  jobId: null,
  phase: 'starting',
  step: null,
  detail: null,
  experimentId,
  runId: null,
  verdict: null,
  passed: null,
  total: null,
  caseCount: null,
  trialsPerCase: null,
  judgeErrors: null,
  error: null,
  cancelling: false,
  attached,
});

/** What the store tells the page once a job ends. */
export type EvalRunSettled = (snapshot: EvalRunJobSnapshot) => void;

/** What the store tells the page as a job starts running or transitions steps. */
export type EvalRunProgressCallback = (snapshot: EvalRunJobSnapshot) => void;

/** Follows `jobId`'s log from its first line until `job_end`, folding each event into the agent's snapshot. */
async function follow(
  client: HubClient,
  agent: string,
  abort: AbortController,
  jobId: string,
  onSettled?: EvalRunSettled,
  onProgress?: EvalRunProgressCallback,
): Promise<void> {
  const update = (patch: Partial<EvalRunJobSnapshot>) => {
    const entry = entries.get(agent);
    if (!entry || entry.abort !== abort) return null;
    entry.snapshot = { ...entry.snapshot, ...patch };
    notify();
    return entry.snapshot;
  };
  const settle = (patch: Partial<EvalRunJobSnapshot>) => {
    const snapshot = update({ ...patch, cancelling: false });
    remember(agent, null);
    if (snapshot) onSettled?.(snapshot);
  };
  let stderr: string | null = null;
  const started = update({ jobId, phase: 'running' });
  remember(agent, jobId, started?.experimentId ?? null);
  if (started) onProgress?.(started);
  try {
    for await (const line of client.streamJobEvents(jobId, 0, abort.signal)) {
      if (abort.signal.aborted) return;
      if (line.type === 'job_end') {
        const state = line.state === 'succeeded' || line.state === 'cancelled' ? line.state : 'failed';
        const current = entries.get(agent)?.snapshot;
        settle({ phase: state, ...(state === 'failed' && !current?.error && stderr ? { error: stderr } : {}) });
        return;
      }
      const event = readEvalRunEvent(line);
      if (!event) {
        if (line.type === 'stderr' && typeof line.text === 'string' && line.text.trim()) stderr = stripAnsi(line.text.trim());
        continue;
      }
      if (event.event === 'progress' && (event.phase === 'generate' || event.phase === 'grade')) {
        const stepChanged = entries.get(agent)?.snapshot.step !== event.phase;
        const next = update({ step: event.phase, ...(event.status === 'started' || stepChanged ? { detail: null } : {}) });
        if (next && stepChanged) onProgress?.(next);
      }
      else if (event.event === 'log' && event.message) update({ detail: stripAnsi(event.message) });
      else if (event.event === 'error') update({ error: event.message ?? null });
      else if (event.event === 'result') {
        const counts = event.run?.counts;
        const passed = counts?.passed ?? event.passed ?? null;
        const total = counts?.total ?? (typeof event.passed === 'number' && typeof event.failed === 'number' ? event.passed + event.failed : null);
        const judgeErrors = typeof counts?.judge_errors === 'number' && counts.judge_errors >= 0 ? counts.judge_errors : null;
        const verdict = event.verdict === 'PASS' || event.verdict === 'FAIL' || event.verdict === 'INCONCLUSIVE' ? event.verdict : null;
        let trialsPerCase =
          typeof event.run?.inference?.trials_per_case === 'number' && event.run.inference.trials_per_case >= 1
            ? event.run.inference.trials_per_case
            : null;
        let caseCount =
          typeof event.run?.dataset?.case_count === 'number' && event.run.dataset.case_count >= 0
            ? event.run.dataset.case_count
            : null;
        if ((caseCount === null || trialsPerCase === null) && Array.isArray(event.cases) && event.cases.length > 0) {
          const perCase = new Map<string, number>();
          let maxSample = 0;
          for (const c of event.cases) {
            if (typeof c?.case_id === 'string' && c.case_id) perCase.set(c.case_id, (perCase.get(c.case_id) ?? 0) + 1);
            if (typeof c?.sample_index === 'number' && c.sample_index > maxSample) maxSample = c.sample_index;
          }
          if (perCase.size > 0) {
            if (caseCount === null) caseCount = perCase.size;
            if (trialsPerCase === null) trialsPerCase = Math.max(Math.max(...perCase.values()), maxSample + 1);
          }
        }
        if (
          caseCount === null &&
          trialsPerCase !== null &&
          trialsPerCase >= 1 &&
          typeof counts?.scheduled === 'number' &&
          counts.scheduled >= 0 &&
          counts.scheduled % trialsPerCase === 0
        ) {
          caseCount = counts.scheduled / trialsPerCase;
        }
        update({ runId: event.run?.run_id ?? null, verdict, passed, total, caseCount, trialsPerCase, judgeErrors });
      }
    }
    // Stream closed without `job_end` (for example after a hub restart mid-run): never claim success.
    const tail = entries.get(agent);
    if (tail && tail.abort === abort && isEvalRunActive(tail.snapshot)) settle({ phase: 'interrupted' });
  } catch (err) {
    if (abort.signal.aborted) return;
    // A job this hub no longer knows (another hub, or its files were cleaned): forget it quietly.
    if (err instanceof HubError && err.status === 404) {
      remember(agent, null);
      const entry = entries.get(agent);
      if (entry?.abort === abort) {
        entries.delete(agent);
        notify();
      }
      return;
    }
    settle({ phase: 'failed', error: err instanceof Error ? err.message : String(err) });
  }
}

/**
 * Starts `agents-cli eval run` for `agent` on the hub (or attaches to the one running, on 409 `job_running`) and
 * follows it. `onSettled` runs once the job ends, even after the page that started it has gone.
 */
export async function startEvalRunJob(params: {
  client: HubClient;
  agent: string;
  options: StartEvalRunOptions;
  onSettled?: EvalRunSettled;
  onProgress?: EvalRunProgressCallback;
}): Promise<void> {
  const { client, agent, options, onSettled, onProgress } = params;
  if (isEvalRunActive(entries.get(agent)?.snapshot)) return;
  entries.get(agent)?.abort.abort();
  const abort = new AbortController();
  entries.set(agent, { client, abort, snapshot: blank(agent, false, options.experiment ?? null) });
  notify();
  let jobId: string;
  try {
    jobId = (await client.startEvalRun(agent, options, abort.signal)).job_id;
  } catch (err) {
    if (abort.signal.aborted) return;
    if (err instanceof HubError && err.status === 409 && err.code === 'job_running' && typeof err.details.job_id === 'string') {
      jobId = err.details.job_id;
      const entry = entries.get(agent);
      if (entry) entry.snapshot = { ...entry.snapshot, attached: true, experimentId: null };
    } else {
      const entry = entries.get(agent);
      if (entry?.abort === abort) {
        entry.snapshot = { ...entry.snapshot, phase: 'failed', error: err instanceof Error ? err.message : String(err) };
        notify();
      }
      return;
    }
  }
  if (abort.signal.aborted) return;
  await follow(client, agent, abort, jobId, onSettled, onProgress);
}

/** Reattaches to the job this browser remembers for `agent`, when nothing here follows it yet. */
export function resumeEvalRunJob(
  client: HubClient,
  agent: string,
  onSettled?: EvalRunSettled,
  onProgress?: EvalRunProgressCallback,
): void {
  if (!agent || entries.has(agent)) return;
  const saved = remembered()[agent];
  if (!saved?.jobId) return;
  const abort = new AbortController();
  entries.set(agent, { client, abort, snapshot: { ...blank(agent, true, saved.experimentId), jobId: saved.jobId, phase: 'running' } });
  notify();
  void follow(client, agent, abort, saved.jobId, onSettled, onProgress);
}

export async function cancelEvalRunJob(agent: string): Promise<void> {
  const entry = entries.get(agent);
  const jobId = entry?.snapshot.jobId;
  if (!entry || !jobId || !isEvalRunActive(entry.snapshot) || entry.snapshot.cancelling) return;
  entry.snapshot = { ...entry.snapshot, cancelling: true };
  notify();
  try {
    await entry.client.cancelJob(jobId);
  } catch (err) {
    const latest = entries.get(agent);
    if (latest?.abort === entry.abort) {
      latest.snapshot = { ...latest.snapshot, cancelling: false, error: err instanceof Error ? err.message : String(err) };
      notify();
    }
  }
}

/** Forgets a finished job's outcome (the running job itself is never stopped here). */
export function dismissEvalRunJob(agent: string): void {
  const entry = entries.get(agent);
  if (!entry || isEvalRunActive(entry.snapshot)) return;
  entry.abort.abort();
  entries.delete(agent);
  notify();
}

export function resetEvalRunJobsForTests(): void {
  for (const entry of entries.values()) entry.abort.abort();
  entries.clear();
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Nothing kept.
  }
  notify();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

export function useEvalRunJob(agent: string): EvalRunJobSnapshot | null {
  return useSyncExternalStore(
    subscribe,
    () => (agent ? (entries.get(agent)?.snapshot ?? null) : null),
    () => null,
  );
}

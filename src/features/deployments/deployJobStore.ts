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

// External store for agent deploy jobs: closing or hiding the Deploy dialog leaves the hub job running and
// streaming so reopening from "A deploy is running" -> "View log" picks up the live log and settlement refreshes the list.
import { useSyncExternalStore } from 'react';
import type { QueryClient } from '@tanstack/react-query';
import {
  ACC_DEP_ROLLOUT_STEP_DEPLOY,
  ACC_DEP_ROLLOUT_STEP_RECORD,
  ACC_DEP_ROLLOUT_STEP_REGISTER,
  ACC_DEP_ROLLOUT_STEP_VALIDATE,
  ADK_DEPLOY_DIALOG_ERROR_AT_STEP,
  ADK_DEPLOY_DIALOG_RECORD_MISSING,
  ADK_DEPLOY_DIALOG_RESULT_URL,
} from '../../copy.ts';
import type { HubClient, JobEvent } from '../../hub/index.ts';
import { startAgentDeploy, type DeployCommandOptions } from '../../platform/core/deployCommands.ts';
import { stripAnsi } from '../../platform/core/format.ts';
import type { DeployTarget, Deployment } from '../../platform/core/adkTypes.ts';
import { invalidateDomains } from '../../platform/query/domainInvalidation.ts';

const agentKey = (app: string): string => app.split('__variant_')[0];

type DeployJobPhase = 'starting' | 'running' | 'succeeded' | 'failed' | 'cancelled' | 'interrupted';

export interface DeployRolloutStep {
  id: string;
  label: string;
  message: string;
  status: 'running' | 'done' | 'failed';
}

export interface DeployJobSnapshot {
  app: string;
  agent: string;
  jobId: string | null;
  phase: DeployJobPhase;
  logLines: string[];
  cancelling: boolean;
  error: string | null;
  warning: string | null;
  target?: DeployTarget;
  env?: string;
  project?: string;
  region?: string;
  displayName?: string;
  serviceName?: string;
  startedAt?: string;
  optimisticDeploymentId?: string | null;
  resource?: string | null;
  deploymentId?: string | null;
  steps: DeployRolloutStep[];
}

const STEP_LABELS: Record<string, string> = {
  validate: ACC_DEP_ROLLOUT_STEP_VALIDATE,
  register_start: ACC_DEP_ROLLOUT_STEP_REGISTER,
  deploy: ACC_DEP_ROLLOUT_STEP_DEPLOY,
  write_record: ACC_DEP_ROLLOUT_STEP_RECORD,
};

function labelForStep(step: string): string {
  return STEP_LABELS[step] ?? step;
}

function advanceRolloutStep(steps: readonly DeployRolloutStep[], step: string, message: string): DeployRolloutStep[] {
  const closed = steps.map((s) => (s.id !== step && s.status === 'running' ? { ...s, status: 'done' as const } : s));
  const idx = closed.findIndex((s) => s.id === step);
  if (idx >= 0) {
    const prev = closed[idx];
    const next = [...closed];
    next[idx] = { ...prev, status: 'running', message: message || prev.message };
    return next;
  }
  return [...closed, { id: step, label: labelForStep(step), message, status: 'running' }];
}

function finalizeRolloutSteps(
  steps: readonly DeployRolloutStep[],
  finalStatus: 'done' | 'failed',
  targetStep?: string,
): DeployRolloutStep[] {
  let matched = false;
  const out = steps.map((s) => {
    if (targetStep && s.id === targetStep) {
      matched = true;
      return { ...s, status: finalStatus };
    }
    if (!targetStep && s.status === 'running') {
      matched = true;
      return { ...s, status: finalStatus };
    }
    return s.status === 'running' ? { ...s, status: 'done' as const } : s;
  });
  if (!matched && targetStep && finalStatus === 'failed') {
    out.push({ id: targetStep, label: labelForStep(targetStep), message: '', status: 'failed' });
  }
  return out;
}

interface JobEntry {
  client: HubClient;
  snapshot: DeployJobSnapshot;
  abort: AbortController;
}

const entries = new Map<string, JobEntry>();
const listeners = new Set<() => void>();
const reattachedJobs = new Set<string>();

function notify(): void {
  for (const listener of listeners) listener();
}

function setSnapshot(agent: string, next: DeployJobSnapshot): void {
  const existing = entries.get(agent);
  if (!existing) return;
  existing.snapshot = next;
  notify();
}

// One log line per job event. `agents-cli deploy --events jsonl` (deploy/v1) writes `progress` and `log` lines with a
// `message`, then one `result` (`data.url`) or `error` (`error.message`, `error.step`); older hubs wrapped raw output as
// `{type: 'output' | 'stderr', text}`.
function formatEventLine(event: JobEvent): string | null {
  if (typeof event.text === 'string') return stripAnsi(event.text);
  if (event.type === 'result') return deployResultLine(event.data);
  if (event.type === 'error') return deployErrorLine(event.error);
  if (typeof event.message === 'string') return stripAnsi(event.message);
  if (event.type === 'started' && Array.isArray(event.command)) {
    return `$ ${event.command.map(String).join(' ')}`;
  }
  return null;
}

function deployResultLine(data: unknown): string | null {
  if (!data || typeof data !== 'object') return null;
  const { url, console_url: consoleUrl } = data as { url?: unknown; console_url?: unknown };
  const link = typeof url === 'string' ? url : typeof consoleUrl === 'string' ? consoleUrl : null;
  return link ? ADK_DEPLOY_DIALOG_RESULT_URL.replace('{url}', link) : null;
}

function deployErrorLine(error: unknown): string | null {
  if (!error || typeof error !== 'object') return null;
  const { message, step } = error as { message?: unknown; step?: unknown };
  if (typeof message !== 'string') return null;
  return typeof step === 'string' ? ADK_DEPLOY_DIALOG_ERROR_AT_STEP.replace('{step}', step).replace('{message}', message) : message;
}

export function isDeployJobActive(snapshot: DeployJobSnapshot | null | undefined): boolean {
  return snapshot?.phase === 'starting' || snapshot?.phase === 'running';
}

export function isDeployJobFinished(snapshot: DeployJobSnapshot | null | undefined): boolean {
  return (
    snapshot?.phase === 'succeeded' ||
    snapshot?.phase === 'failed' ||
    snapshot?.phase === 'cancelled' ||
    snapshot?.phase === 'interrupted'
  );
}

async function pumpDeployJobStream(params: {
  client: HubClient;
  queryClient?: QueryClient;
  agent: string;
  jobId: string;
  abort: AbortController;
  onSettled?: () => void;
}): Promise<void> {
  const { client, queryClient, agent, jobId, abort, onSettled } = params;
  const update = (patch: Partial<DeployJobSnapshot>) => {
    const entry = entries.get(agent);
    if (!entry || entry.abort !== abort) return;
    setSnapshot(agent, { ...entry.snapshot, ...patch });
  };
  let settled = false;
  const settle = () => {
    if (settled) return;
    settled = true;
    void invalidateDomains(queryClient, client, ['fleet', 'session'], { agents: [agent], local: true });
    onSettled?.();
  };
  try {
    let currentStep: string | null = null;
    for await (const event of client.streamJobEvents(jobId, 0, abort.signal)) {
      if (abort.signal.aborted) return;
      const latest = entries.get(agent);
      if (!latest || latest.abort !== abort) return;
      const patch: Partial<DeployJobSnapshot> = {};

      if (event.type === 'progress' && typeof event.step === 'string' && event.step) {
        currentStep = event.step;
        const stepMessage = typeof event.message === 'string' ? stripAnsi(event.message) : '';
        patch.steps = advanceRolloutStep(latest.snapshot.steps, event.step, stepMessage);
        if (event.step === 'register_start' && event.data && typeof event.data === 'object') {
          const data = event.data as Record<string, unknown>;
          if (typeof data.resource === 'string' && data.resource) patch.resource = data.resource;
          if (typeof data.deployment_id === 'string' && data.deployment_id) patch.deploymentId = data.deployment_id;
          if (typeof data.env === 'string' && data.env) patch.env = data.env;
          if (typeof data.display_name === 'string' && data.display_name) patch.displayName = data.display_name;
          void invalidateDomains(queryClient, client, ['fleet'], { agents: [agent], local: true });
        }
      }
      if (event.type === 'job_end') {
        const state = event.state === 'succeeded' || event.state === 'cancelled' ? event.state : 'failed';
        const finalStepStatus = state === 'succeeded' ? 'done' : 'failed';
        update({
          phase: state,
          cancelling: false,
          steps:
            state === 'cancelled'
              ? latest.snapshot.steps
              : finalizeRolloutSteps(latest.snapshot.steps, finalStepStatus),
        });
        settle();
        return;
      }
      if (event.type === 'error' && event.error && typeof event.error === 'object') {
        const { message, step } = event.error as { message?: unknown; step?: unknown };
        const failedStep = typeof step === 'string' && step ? step : currentStep ?? undefined;
        patch.steps = finalizeRolloutSteps(patch.steps ?? latest.snapshot.steps, 'failed', failedStep);
        if (typeof message === 'string' && message.trim()) {
          patch.error = stripAnsi(message.trim());
        } else {
          const formatted = deployErrorLine(event.error);
          if (formatted) patch.error = stripAnsi(formatted);
        }
      } else if (
        event.type === 'log' &&
        event.level === 'warning' &&
        typeof event.message === 'string' &&
        (currentStep === 'write_record' || event.message.startsWith('Deployed, but did not write the catalog record'))
      ) {
        patch.warning = stripAnsi(event.message);
      } else if (event.type === 'result' && event.data && typeof event.data === 'object') {
        const { status, record } = event.data as { status?: unknown; record?: unknown };
        if (status === 'deployed' && record === null && !latest.snapshot.warning) {
          patch.warning = ADK_DEPLOY_DIALOG_RECORD_MISSING;
        }
      }
      const line = formatEventLine(event);
      if (line !== null) {
        patch.logLines = [...latest.snapshot.logLines, line];
      }
      if (Object.keys(patch).length > 0) {
        update(patch);
      }
    }

    // Stream closed without explicit job_end frame (for example after a hub restart mid-deploy): never claim success.
    const tail = entries.get(agent);
    if (tail && tail.abort === abort && isDeployJobActive(tail.snapshot)) {
      update({ phase: 'interrupted', cancelling: false });
      settle();
    }
  } catch (err) {
    if (abort.signal.aborted) return;
    const message = err instanceof Error ? err.message : String(err);
    const tail = entries.get(agent);
    update({
      phase: 'failed',
      cancelling: false,
      error: message,
      ...(tail ? { steps: finalizeRolloutSteps(tail.snapshot.steps, 'failed') } : {}),
    });
    settle();
  }
}

/**
 * Starts a deploy job for `app` (or attaches to an already running one on 409 `job_running`), pumps its SSE log in
 * background memory so closing/hiding the dialog does not lose output, and invokes `onSettled` once `job_end` arrives.
 */
export async function startDeployJob(params: {
  client: HubClient;
  queryClient?: QueryClient;
  app: string;
  target: DeployTarget;
  options: DeployCommandOptions;
  optimisticDeploymentId?: string | null;
  onAccepted?: (snapshot: DeployJobSnapshot) => void;
  onStartError?: (message: string) => void;
  onSettled?: () => void;
}): Promise<void> {
  const { client, queryClient, app, target, options, optimisticDeploymentId, onAccepted, onStartError, onSettled } = params;
  const agent = agentKey(app);
  const current = entries.get(agent);
  if (isDeployJobActive(current?.snapshot)) return;

  current?.abort.abort();
  const abort = new AbortController();
  const initialSnapshot: DeployJobSnapshot = {
    app,
    agent,
    jobId: null,
    phase: 'starting',
    logLines: [],
    cancelling: false,
    error: null,
    warning: null,
    target,
    env: options.env,
    project: options.project,
    region: options.region,
    displayName: options.displayName,
    serviceName: options.serviceName,
    startedAt: new Date().toISOString(),
    optimisticDeploymentId: optimisticDeploymentId ?? null,
    resource: null,
    deploymentId: null,
    steps: [],
  };
  entries.set(agent, {
    client,
    abort,
    snapshot: initialSnapshot,
  });
  notify();

  try {
    const { jobId } = await startAgentDeploy(client, app, target, options, abort.signal);
    if (abort.signal.aborted) return;
    reattachedJobs.add(jobId);
    const entry = entries.get(agent);
    if (!entry || entry.abort !== abort) return;
    const acceptedSnapshot: DeployJobSnapshot = { ...entry.snapshot, jobId, phase: 'running' };
    setSnapshot(agent, acceptedSnapshot);
    onAccepted?.(acceptedSnapshot);
    await pumpDeployJobStream({ client, queryClient, agent, jobId, abort, onSettled });
  } catch (err) {
    if (abort.signal.aborted) return;
    const message = err instanceof Error ? err.message : String(err);
    const entry = entries.get(agent);
    if (onStartError) {
      if (entry && entry.abort === abort) {
        entries.delete(agent);
        notify();
      }
      onStartError(message);
      return;
    }
    if (entry && entry.abort === abort) {
      setSnapshot(agent, { ...entry.snapshot, phase: 'failed', cancelling: false, error: message });
    }
    void invalidateDomains(queryClient, client, ['fleet', 'session'], { agents: [agent], local: true });
    onSettled?.();
  }
}

/** Reattaches to an in-flight deploy job discovered after a reload via the activity feed. */
export async function reattachDeployJob(params: {
  client: HubClient;
  queryClient?: QueryClient;
  app: string;
  jobId: string;
  target?: DeployTarget;
  env?: string;
  project?: string;
  region?: string;
  optimisticDeploymentId?: string | null;
  startedAt?: string;
  onSettled?: () => void;
}): Promise<void> {
  const { client, queryClient, app, jobId, target, env, project, region, optimisticDeploymentId, startedAt, onSettled } =
    params;
  const agent = agentKey(app);
  if (!jobId || reattachedJobs.has(jobId)) return;
  const current = entries.get(agent);
  if (isDeployJobActive(current?.snapshot) || current?.snapshot.jobId === jobId) return;

  reattachedJobs.add(jobId);
  current?.abort.abort();
  const abort = new AbortController();
  entries.set(agent, {
    client,
    abort,
    snapshot: {
      app,
      agent,
      jobId,
      phase: 'running',
      logLines: [],
      cancelling: false,
      error: null,
      warning: null,
      target,
      env,
      project,
      region,
      startedAt,
      optimisticDeploymentId: optimisticDeploymentId ?? null,
      resource: null,
      deploymentId: null,
      steps: [],
    },
  });
  notify();
  await pumpDeployJobStream({ client, queryClient, agent, jobId, abort, onSettled });
}

export function matchesDeployJob(
  job: DeployJobSnapshot | null | undefined,
  d: Pick<Deployment, 'id' | 'resourceName' | 'deploymentId' | 'env' | 'target' | 'deployState'>,
): boolean {
  if (!job) return false;
  if (job.resource && d.resourceName && d.resourceName === job.resource) return true;
  if (job.deploymentId && (d.deploymentId === job.deploymentId || d.id === job.deploymentId)) return true;
  if (job.optimisticDeploymentId && d.id === job.optimisticDeploymentId) return true;
  if (job.target && d.target === job.target && job.env) {
    const matchesEnv = d.env === job.env || d.id.endsWith(`-${job.env}`);
    if (matchesEnv) {
      if (job.target === 'cloud_run' && job.serviceName && d.resourceName) {
        return d.resourceName.split('/').pop() === job.serviceName;
      }
      return true;
    }
  }
  if (!job.resource && !job.deploymentId && !job.optimisticDeploymentId && !job.target && d.deployState === 'deploying') {
    return true;
  }
  return false;
}

export async function cancelDeployJob(app: string): Promise<void> {
  const agent = agentKey(app);
  const entry = entries.get(agent);
  if (!entry || !entry.snapshot.jobId || !isDeployJobActive(entry.snapshot) || entry.snapshot.cancelling) return;
  const jobId = entry.snapshot.jobId;
  setSnapshot(agent, { ...entry.snapshot, cancelling: true });
  try {
    await entry.client.cancelJob(jobId);
  } catch (err) {
    const latest = entries.get(agent);
    if (latest && latest.abort === entry.abort) {
      setSnapshot(agent, {
        ...latest.snapshot,
        cancelling: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }
}

export function dismissDeployJob(app: string): void {
  const agent = agentKey(app);
  const entry = entries.get(agent);
  if (!entry) return;
  entry.abort.abort();
  entries.delete(agent);
  notify();
}

export function resetDeployJobsForTests(): void {
  for (const entry of entries.values()) entry.abort.abort();
  entries.clear();
  reattachedJobs.clear();
  notify();
}

function snapshotFor(app: string): DeployJobSnapshot | null {
  if (!app) return null;
  return entries.get(agentKey(app))?.snapshot ?? null;
}

export function useDeployJob(app: string): DeployJobSnapshot | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    () => snapshotFor(app),
    () => null,
  );
}

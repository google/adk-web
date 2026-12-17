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
 * A job action's run (route 18j, `job-event-v1`), as the job dialog shows it: the steps by stage, the human lines, the
 * step that waits for the person (`handoff`), and how it ended. `reduceJobEvent` folds one event line into the view;
 * `useActionJob` starts a run (or its resume, with the person's inputs) and follows its events. Inputs go to the hub in
 * the start request only: nothing here keeps them after the request.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { HubError, type JobEvent, type StartActionJobBody } from '../../../hub/index.ts';
import { useHubClient } from '../../../platform/query/index.ts';

export type JobStepState = 'running' | 'done' | 'failed';

export interface JobStep {
  id: string;
  title: string;
  phase?: string;
  state: JobStepState;
}

interface JobHandoffChoice {
  value: string;
  label: string;
  detail?: string;
}

interface JobHandoffField {
  name: string;
  label: string;
  secret: boolean;
  choices?: readonly JobHandoffChoice[];
}

export interface JobHandoffGuide {
  title: string;
  detail?: string;
  url?: string;
  linkLabel?: string;
}

export interface JobHandoff {
  action: string;
  title: string;
  message: string;
  url?: string;
  values: readonly (readonly [string, string])[];
  fields: readonly JobHandoffField[];
  guides: readonly JobHandoffGuide[];
}

export interface JobView {
  status: 'idle' | 'starting' | 'running' | 'waiting' | 'succeeded' | 'failed' | 'cancelled';
  jobId?: string;
  phases: readonly string[];
  steps: readonly JobStep[];
  progress: readonly string[];
  handoff?: JobHandoff;
  /** The last `result` line's `data`. */
  result?: Record<string, unknown>;
  /** One line saying why it failed, when the run or the start did. */
  error?: string;
}

export const IDLE_JOB: JobView = { status: 'idle', phases: [], steps: [], progress: [] };
const MAX_PROGRESS = 12;

const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v : undefined);
const httpsOnly = (v: unknown): string | undefined => {
  const s = str(v);
  return s && /^https:\/\/[^\s]+$/.test(s) ? s : undefined;
};

function choicesOf(raw: unknown): readonly JobHandoffChoice[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const parsed = raw.flatMap((c): JobHandoffChoice[] => {
    if (!c || typeof c !== 'object') return [];
    const r = c as Record<string, unknown>;
    const value = str(r.value);
    const label = str(r.label);
    if (!value || !label) return [];
    const detail = str(r.detail);
    return [{ value, label, ...(detail ? { detail } : {}) }];
  });
  return parsed.length > 0 ? parsed : undefined;
}

function guidesOf(raw: unknown): readonly JobHandoffGuide[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((g): JobHandoffGuide[] => {
    if (!g || typeof g !== 'object') return [];
    const r = g as Record<string, unknown>;
    const title = str(r.title);
    if (!title) return [];
    const detail = str(r.detail);
    const url = httpsOnly(r.url);
    const linkLabel = url ? str(r.link_label) : undefined;
    return [
      {
        title,
        ...(detail ? { detail } : {}),
        ...(url ? { url } : {}),
        ...(linkLabel ? { linkLabel } : {}),
      },
    ];
  });
}

function handoffOf(e: JobEvent): JobHandoff | undefined {
  const action = str(e.action);
  if (!action) return undefined;
  const values = e.values && typeof e.values === 'object' ? Object.entries(e.values as Record<string, unknown>).flatMap(([k, v]) => (typeof v === 'string' ? [[k, v] as const] : [])) : [];
  const fields = Array.isArray(e.fields)
    ? e.fields.flatMap((f): JobHandoffField[] => {
        const r = f as Record<string, unknown>;
        const name = str(r.name);
        const label = str(r.label);
        if (!name || !label) return [];
        const choices = choicesOf(r.choices);
        return [{ name, label, secret: r.secret === true, ...(choices ? { choices } : {}) }];
      })
    : [];
  const guides = guidesOf(e.guides);
  return { action, title: str(e.title) ?? action, message: str(e.message) ?? '', url: httpsOnly(e.url), values, fields, guides };
}

function resultError(data: Record<string, unknown> | undefined): string | undefined {
  const err = data?.error;
  if (err && typeof err === 'object') return str((err as Record<string, unknown>).message);
  return str(data?.message);
}

/** One event line folded into the view. A line of another type (a stderr line, a later contract's) changes nothing. */
export function reduceJobEvent(view: JobView, e: JobEvent): JobView {
  switch (e.type) {
    case 'plan': {
      if (!Array.isArray(e.phases)) return view;
      const phases = [...new Set(e.phases.filter((p): p is string => typeof p === 'string').map((p) => p.trim()).filter(Boolean))];
      return { ...view, phases };
    }
    case 'step': {
      const id = str(e.id);
      if (!id) return view;
      const state: JobStepState = e.state === 'done' || e.state === 'failed' ? e.state : 'running';
      const step: JobStep = { id, title: str(e.title) ?? id, ...(str(e.phase) ? { phase: str(e.phase) } : {}), state };
      const known = view.steps.some((s) => s.id === id);
      return { ...view, status: 'running', handoff: undefined, steps: known ? view.steps.map((s) => (s.id === id ? step : s)) : [...view.steps, step] };
    }
    case 'progress': {
      const message = str(e.message);
      return message ? { ...view, progress: [...view.progress, message].slice(-MAX_PROGRESS) } : view;
    }
    case 'handoff': {
      const handoff = handoffOf(e);
      return handoff ? { ...view, handoff } : view;
    }
    case 'result': {
      const data = e.data && typeof e.data === 'object' ? (e.data as Record<string, unknown>) : undefined;
      if (e.ok === true) {
        const steps = view.steps.map((s) => (s.state === 'running' ? { ...s, state: 'done' as const } : s));
        return { ...view, status: 'succeeded', steps, result: data, handoff: undefined };
      }
      if (view.handoff || data?.status === 'needs_action') return { ...view, status: 'waiting', result: data };
      return { ...view, status: 'failed', result: data, error: resultError(data) };
    }
    case 'job_end': {
      if (e.state === 'cancelled') return { ...view, status: 'cancelled', handoff: undefined };
      if (view.status === 'waiting' || view.status === 'succeeded' || view.status === 'failed') return view;
      return e.state === 'succeeded' ? { ...view, status: 'succeeded' } : view.handoff ? { ...view, status: 'waiting' } : { ...view, status: 'failed' };
    }
    default:
      return view;
  }
}

/** The stages the run went through (seeded by planned phases), in order, each with its state: what the dialog's stepper draws. */
export function stagesOf(
  steps: readonly JobStep[],
  phases: readonly string[] = [],
): { phase: string; state: JobStepState | 'waiting' | 'pending' }[] {
  const order: string[] = [];
  const byPhase = new Map<string, JobStep[]>();
  for (const planned of phases) {
    const clean = planned.trim();
    if (clean && !byPhase.has(clean)) {
      order.push(clean);
      byPhase.set(clean, []);
    }
  }
  for (const step of steps) {
    const phase = step.phase ?? step.title;
    if (!byPhase.has(phase)) {
      order.push(phase);
      byPhase.set(phase, []);
    }
    byPhase.get(phase)!.push(step);
  }
  return order.map((phase) => {
    const list = byPhase.get(phase)!;
    if (list.length === 0) return { phase, state: 'pending' as const };
    const state = list.some((s) => s.state === 'failed') ? 'failed' : list.every((s) => s.state === 'done') ? 'done' : 'running';
    return { phase, state };
  });
}

/** Starts and follows one job action's runs; a resume starts the same action again with the person's inputs. */
export function useActionJob(agent: string | null, action: string | null): {
  view: JobView;
  start: (inputs?: StartActionJobBody['inputs']) => void;
  stop: () => void;
} {
  const hub = useHubClient();
  const [view, setView] = useState<JobView>(IDLE_JOB);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  const follow = useCallback(async (jobId: string, signal: AbortSignal) => {
    for await (const event of hub.streamJobEvents(jobId, 0, signal)) {
      setView((v) => reduceJobEvent(v, event));
      if (event.type === 'job_end') return;
    }
  }, [hub]);

  const start = useCallback(
    (inputs?: StartActionJobBody['inputs']) => {
      if (!agent || !action) return;
      abort.current?.abort();
      const controller = new AbortController();
      abort.current = controller;
      setView((v) => ({ ...v, status: 'starting', phases: [], handoff: undefined, error: undefined, result: undefined }));
      void (async () => {
        let jobId: string;
        try {
          jobId = (await hub.startActionJob(agent, action, inputs ? { inputs } : {}, undefined, controller.signal)).job_id;
        } catch (err) {
          const running = err instanceof HubError && err.code === 'job_running' ? (err.details?.job_id as string | undefined) : undefined;
          if (!running) {
            if (!controller.signal.aborted) setView((v) => ({ ...v, status: 'failed', error: err instanceof Error ? err.message : String(err) }));
            return;
          }
          jobId = running;
        }
        setView((v) => ({ ...v, status: 'running', jobId }));
        try {
          await follow(jobId, controller.signal);
        } catch (err) {
          if (!controller.signal.aborted) setView((v) => ({ ...v, status: 'failed', error: err instanceof Error ? err.message : String(err) }));
        }
      })();
    },
    [hub, agent, action, follow],
  );

  const stop = useCallback(() => {
    const id = view.jobId;
    if (id && (view.status === 'running' || view.status === 'starting')) void hub.cancelJob(id).catch(() => undefined);
  }, [hub, view.jobId, view.status]);

  return { view, start, stop };
}

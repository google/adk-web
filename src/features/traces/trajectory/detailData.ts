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
 * What the step detail's tabs read from ATIF: the request a model call was made with (system text and tool list by
 * reference through `extra.request_shared`, the history from the steps before it), the context shares, and a step's
 * usage numbers. Nothing here reads spans or session events.
 */
import { CHARS_PER_TOKEN, isObj } from '../atif/analyze.ts';
import type { AtifModel, AtifStep } from '../../../platform/traces/atifModel.ts';
import {
  classifyCacheSteps,
  summarizeCache,
  type CacheCallInput,
  type CacheState,
  type CacheStepStatus,
  type CacheSummary,
} from '../../../platform/traces/promptCache.ts';
import type { Row, Trajectory } from './model.ts';
import { cacheBreakReasonOf, generationConfig } from './stepFacts.ts';

export type HistoryMessage = { role: 'user' | 'model' | 'tool'; text: string };

export interface RequestDetail {
  system: string | null;
  tools: { name: string; description: string }[] | null;
  /** Every message the model saw before the previous call, since the last compaction. */
  history: HistoryMessage[];
  /** What was added since the agent's previous call: its reply, its tool results, anything the person said. */
  newSince: HistoryMessage[];
  /** The generation settings the call was sent with. */
  config: Record<string, unknown> | null;
  /** System, Tools, History and New in whole percents (sum 100), or null when the run has no text for them. */
  shares: { system: number; tools: number; history: number; added: number } | null;
  inputTokens: number;
}

/** `extra.request_shared.<kind>[ref]` of the document. */
function shared(model: AtifModel, kind: 'system' | 'tools', ref: unknown): unknown {
  const table = isObj(model.raw.extra) && isObj(model.raw.extra.request_shared) ? model.raw.extra.request_shared[kind] : null;
  return typeof ref === 'string' && isObj(table) ? table[ref] : undefined;
}

/** The messages the model saw before `step`, split at the previous call: what came before it, and what is new since. */
function historyOf(model: AtifModel, step: AtifStep): { before: HistoryMessage[]; added: HistoryMessage[] } {
  const from = model.compactions.reduce((best, c) => (c.i <= step.i && c.i > best ? c.i : best), 0);
  let prev = -1;
  for (let i = step.i - 1; i >= from; i--) if (model.steps[i].source === 'agent') { prev = i; break; }
  const before: HistoryMessage[] = [];
  const added: HistoryMessage[] = [];
  for (const s of model.steps.slice(from, step.i)) {
    const into = prev >= 0 && s.i >= prev ? added : before;
    if (s.source === 'agent') {
      const text = s.message || s.calls.map((c) => `${c.name}(${c.argsText})`).join(', ');
      if (text) into.push({ role: 'model', text });
      for (const c of s.calls) if (c.result !== null) into.push({ role: 'tool', text: `${c.name} \u2192 ${c.result}` });
    } else if (s.message) into.push({ role: 'user', text: s.message });
  }
  return { before, added };
}

export function requestDetail(model: AtifModel, row: Row): RequestDetail {
  const step = row.step as AtifStep;
  const req = step.extra && isObj(step.extra.request) ? step.extra.request : {};
  const sys = shared(model, 'system', req.system_ref);
  const toolList = shared(model, 'tools', req.tools_ref);
  const system = typeof sys === 'string' ? sys : null;
  const tools = Array.isArray(toolList)
    ? toolList.flatMap((t) => (isObj(t) && typeof t.name === 'string' ? [{ name: t.name, description: typeof t.description === 'string' ? t.description : '' }] : []))
    : null;
  const { before: list, added: newSince } = historyOf(model, step);
  const before = (model.series.textBefore[step.i] ?? 0) * CHARS_PER_TOKEN;
  const added = Math.min(before, model.steps[step.i - 1]?.chars ?? 0);
  const parts = [system?.length ?? 0, tools ? JSON.stringify(tools).length : 0, Math.max(0, before - added), added];
  const sum = parts.reduce((a, b) => a + b, 0);
  const pct = parts.map((p) => Math.round((p / (sum || 1)) * 100));
  // Rounding drifts by a point or two: the History share (the largest, usually) takes it.
  pct[2] += 100 - pct.reduce((a, b) => a + b, 0);
  return {
    system,
    tools,
    history: list,
    newSince,
    config: generationConfig(step),
    shares: sum > 0 ? { system: pct[0], tools: pct[1], history: pct[2], added: pct[3] } : null,
    inputTokens: model.series.prompt[step.i] || model.series.context[step.i] || 0,
  };
}

export interface UsageDetail {
  inContext: number;
  input: number;
  output: number;
  cost: number;
  /** True when the step's cost was recorded (or calibrated/estimated from recorded step costs). */
  costRecorded: boolean;
  cumTokens: number;
  cumCost: number;
  cachedPct: number | null;
  cachedTokens: number;
  cacheState: CacheState;
  cacheBreakReason?: string;
  /** The numbers are estimated from text length, not measured. */
  estimated: boolean;
  addsTokens: boolean;
}

function cacheCallInputsForSteps(t: Trajectory, steps: readonly AtifStep[]): { stepIndices: number[]; calls: CacheCallInput[] } {
  const s = t.model.series;
  const stepIndices: number[] = [];
  const calls: CacheCallInput[] = [];
  for (const st of steps) {
    if (st.source !== 'agent') continue;
    const level = s.tokLevel[st.i] ?? 0;
    const promptTokens = s.prompt[st.i] ?? 0;
    if (level < 2 || promptTokens <= 0) continue;
    stepIndices.push(st.i);
    calls.push({
      promptTokens,
      cachedTokens: s.cached[st.i] ?? 0,
      breakReason: cacheBreakReasonOf(st),
    });
  }
  return { stepIndices, calls };
}

/** Per-step cache classification for measured LLM calls in `t`, keyed by `step.i`. */
function trajectoryCacheStatusMap(t: Trajectory): Map<number, CacheStepStatus> {
  const { stepIndices, calls } = cacheCallInputsForSteps(t, t.model.steps);
  const statuses = classifyCacheSteps(calls);
  const out = new Map<number, CacheStepStatus>();
  for (let k = 0; k < stepIndices.length; k++) {
    out.set(stepIndices[k], statuses[k]);
  }
  return out;
}

/** Aggregate prompt-cache summary across all measured LLM calls in `t`. */
export function trajectoryCacheSummary(t: Trajectory): CacheSummary {
  return summarizeCache(cacheCallInputsForSteps(t, t.model.steps).calls);
}

/** Aggregate prompt-cache summary for a trajectory group (turn, invocation, agent, or episode). */
export function groupCacheSummary(t: Trajectory, g: { a: number; b: number }): CacheSummary {
  const seen = new Set<number>();
  const steps: AtifStep[] = [];
  for (const leaf of t.leaves) {
    if (leaf.n < g.a || leaf.n > g.b || !leaf.step || seen.has(leaf.step.i)) continue;
    seen.add(leaf.step.i);
    steps.push(leaf.step);
  }
  return summarizeCache(cacheCallInputsForSteps(t, steps).calls);
}

export function usageDetail(t: Trajectory, row: Row): UsageDetail {
  const step = row.step as AtifStep;
  const i = step.i;
  const s = t.model.series;
  const input = s.prompt[i] ?? 0;
  const cost = s.cost[i] ?? 0;
  const level = s.tokLevel[i] ?? 0;
  let costRecorded = Boolean(step.metrics?.costRecorded);
  if (!costRecorded && level === 1) {
    for (let j = i; j < t.model.steps.length; j++) {
      const m = t.model.steps[j].metrics;
      if (m) {
        costRecorded = m.costRecorded;
        break;
      }
    }
  } else if (!costRecorded && level === 0 && cost > 0) {
    costRecorded = t.model.steps.some((st) => Boolean(st.metrics?.costRecorded));
  }
  const cacheStatus = trajectoryCacheStatusMap(t).get(i);
  const cacheBreakReason = cacheStatus?.breakReason ?? cacheBreakReasonOf(step) ?? undefined;
  return {
    inContext: s.context[i] ?? 0,
    input,
    output: s.completion[i] ?? 0,
    cost,
    costRecorded,
    cumTokens: s.cumTokens[i] ?? 0,
    cumCost: s.cumCost[i] ?? 0,
    cachedPct: cacheStatus?.hitPct ?? null,
    cachedTokens: cacheStatus?.cachedTokens ?? (s.cached[i] ?? 0),
    cacheState: cacheStatus?.state ?? 'none',
    ...(cacheBreakReason ? { cacheBreakReason } : {}),
    estimated: level < 2,
    addsTokens: row.kind !== 'user' && t.leafOfStep.get(i) === row,
  };
}

/** The step as the document wrote it. */
export const rawStepObject = (model: AtifModel, row: Row): unknown => (model.native?.steps ?? model.raw.steps)[(row.step as AtifStep).i] ?? null;
export const rawStep = (model: AtifModel, row: Row): string => JSON.stringify(rawStepObject(model, row), null, 2);

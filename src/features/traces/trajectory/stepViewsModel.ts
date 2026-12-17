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
 * The pure model behind the Context view and step descriptors of the trajectory view: each step's descriptor and what
 * filled each model call's context window, read through step indexes of `AtifModel`; the view maps them to the one
 * selection.
 */
import { CHARS_PER_TOKEN, hasModelStepSignal, isModelStep, peakContextStep, stepContextTokens } from '../atif/analyze.ts';
import type { AtifModel, AtifStep } from '../../../platform/traces/atifModel.ts';
import { routeToText, stepExtra } from '../../../platform/traces/contract.ts';
import { duration } from '../../../platform/core/format.ts';
import { factsFor } from '../../../platform/core/agentFacts.ts';
import { fillCopy, resolveNodeName, stepActors, transferTargetOf } from '../run/traceRunModel.ts';
import {
  TRACES_RUN_CONTEXT_CAT_CAPABILITIES,
  TRACES_RUN_CONTEXT_CAT_CAPABILITIES_DESC,
  TRACES_RUN_CONTEXT_CAT_HISTORY,
  TRACES_RUN_CONTEXT_CAT_HISTORY_DESC,
  TRACES_RUN_CONTEXT_CAT_SYSTEM,
  TRACES_RUN_CONTEXT_CAT_SYSTEM_DESC,
  TRACES_RUN_CONTEXT_CAT_TOOL_OUTPUT,
  TRACES_RUN_CONTEXT_CAT_TOOL_OUTPUT_DESC,
  TRACES_RUN_CONTEXT_CAT_TOOL_SCHEMAS,
  TRACES_RUN_CONTEXT_CAT_TOOL_SCHEMAS_DESC,
  TRACES_RUN_GRAPH_STEP_ARIA,
  TRACES_RUN_GRAPH_STEP_LABEL,
  TRACES_RUN_GRAPH_STEP_LABEL_DURATION,
} from '../../../copy.ts';

function primaryArg(args: unknown, files: string[], argsText: string): string {
  if (files[0]) return files[0].split('/').slice(-2).join('/');
  const a = args && typeof args === 'object' && !Array.isArray(args) ? (args as Record<string, unknown>) : {};
  for (const k of ['command', 'pattern', 'query', 'url', 'description', 'path']) {
    const v = a[k];
    if (typeof v === 'string') return v.replace(/\s+/g, ' ').slice(0, 120);
  }
  return argsText.replace(/\s+/g, ' ').slice(0, 100);
}

export interface ChartTakeaway {
  peakI: number;
  peak: number;
}

const takeaways = new WeakMap<AtifModel, ChartTakeaway>();

/** The chart's one takeaway: where input context peaked (the accent, named in the subtitle). Worked out once per model. */
export function chartTakeaway(model: AtifModel): ChartTakeaway {
  const hit = takeaways.get(model);
  if (hit) return hit;
  const out = peakContextStep(model);
  takeaways.set(model, out);
  return out;
}

/** The node a step ran in (a workflow's `extra.node` or `node_path`), or empty. */
const nodeOfStep = (step: AtifStep): string => {
  const ex = stepExtra(step);
  return ex.node_path?.split('/').filter(Boolean).at(-1) ?? ex.node ?? '';
};

/** What a run with no one context groups its calls by: the workflow node, else the agent (an AgentTool's child or ATIF 2.0 `step.agent_name`). */
export const contextGroupOf = (step: AtifStep): string => {
  const ex = stepExtra(step);
  return nodeOfStep(step) || ex.span?.agent || (step.source === 'agent' ? (ex.author ?? '') : '');
};

/**
 * Whether the run has ONE context window the band and the Context mode can draw as a run-level line and peak. A
 * workflow has none: each LLM node is its own agent with its own prompt, and a function node has no prompt at all. A
 * bundle's child runs are their own trajectories (never summed), and a Playground or Cloud Trace run marks the steps an
 * AgentTool's child agent ran, so a run with any has no one line either. Agents that transfer to each other share the session's history, so a multi-agent run keeps its line. The one
 * rule the band, the KPI cards and the Context mode ask.
 */
const agentToolRuns = new WeakMap<AtifModel, boolean>();
export const hasRunContext = (t: { workflow: boolean; model: AtifModel }): boolean => {
  if (t.workflow) return false;
  let tooled = agentToolRuns.get(t.model);
  if (tooled === undefined) {
    // The UI converters mark the steps an AgentTool's child agent ran (`extra.agent_tool`): its prompt is its own.
    tooled = t.model.steps.some((st) => Boolean((st.extra as { agent_tool?: unknown } | null)?.agent_tool));
    agentToolRuns.set(t.model, tooled);
  }
  return !tooled;
};

/** Who ran each step, once per model and agent name (every descriptor and breakdown asks). */
const actorTables = new WeakMap<AtifModel, Map<string, string[]>>();
function actorsOf(model: AtifModel, app: string): string[] {
  let byApp = actorTables.get(model);
  if (!byApp) actorTables.set(model, (byApp = new Map()));
  let actors = byApp.get(app);
  if (!actors) byApp.set(app, (actors = stepActors(model, app)));
  return actors;
}

/**
 * What a context breakdown needs from the steps before it, worked out in one pass: the start of each compaction window,
 * running sums of the history and tool text (so a window's size is a subtraction), and the capability items active up to
 * each step (a snapshot shared between steps that add none). Without it every breakdown walks the run again.
 */
interface ContextTables {
  windowStart: Int32Array;
  history: Float64Array;
  toolOutput: Float64Array;
  capabilities: string[][];
  toolNames: string[];
}
const contextTables = new WeakMap<AtifModel, Map<string, ContextTables>>();

function tablesOf(model: AtifModel, app: string): ContextTables {
  let byApp = contextTables.get(model);
  if (!byApp) contextTables.set(model, (byApp = new Map()));
  const hit = byApp.get(app);
  if (hit) return hit;
  const n = model.steps.length;
  const compactedAt = new Set(model.compactions.map((c) => c.i));
  const windowStart = new Int32Array(n);
  const history = new Float64Array(n + 1);
  const toolOutput = new Float64Array(n + 1);
  const capabilities: string[][] = [];
  const items = new Set<string>();
  const add = (cap: unknown) => {
    if (typeof cap === 'string' && cap.trim()) items.add(cap.trim());
  };
  for (const block of Object.values(factsFor(app)?.blocks ?? {})) {
    const record = block as Record<string, unknown> | undefined;
    if (record && typeof record === 'object' && Array.isArray(record.capabilities)) record.capabilities.forEach(add);
  }
  if (Array.isArray(model.agentExtra?.capabilities)) model.agentExtra.capabilities.forEach(add);
  let start = 0;
  let snapshot = [...items];
  for (let k = 0; k < n; k++) {
    const s = model.steps[k];
    if (s.compaction || compactedAt.has(k)) start = k;
    windowStart[k] = start;
    history[k + 1] = history[k] + Math.ceil((s.message.length + s.reasoning.length) / CHARS_PER_TOKEN);
    let tool = 0;
    for (const c of s.calls) tool += Math.ceil((c.argsText.length + (c.result ? c.result.length : 0)) / CHARS_PER_TOKEN);
    toolOutput[k + 1] = toolOutput[k] + tool;
    const before = items.size;
    if (Array.isArray(s.extra?.capabilities)) s.extra.capabilities.forEach(add);
    for (const c of s.calls) {
      if (c.name.toLowerCase() === 'skill' && c.args && typeof c.args === 'object' && !Array.isArray(c.args)) add((c.args as Record<string, unknown>).skill);
    }
    if (s.compaction) items.add('compaction');
    if (items.size !== before) snapshot = [...items];
    capabilities.push(snapshot);
  }
  const out = { windowStart, history, toolOutput, capabilities, toolNames: model.tools.map((t) => t.name) };
  byApp.set(app, out);
  return out;
}

/** Step duration in milliseconds within the same turn, excluding approval wait time. */
function stepDurationMs(model: AtifModel, stepIndex: number): number | null {
  const s = model.steps[stepIndex];
  if (!s || s.ts === null) return null;
  const turn = model.turnOf[stepIndex];
  const next = model.steps[stepIndex + 1];
  let dt: number | null = null;
  if (next && next.ts !== null && model.turnOf[stepIndex + 1] === turn && next.ts >= s.ts) {
    dt = next.ts - s.ts;
  } else if (stepIndex > 0) {
    const prev = model.steps[stepIndex - 1];
    if (prev && prev.ts !== null && model.turnOf[stepIndex - 1] === turn && s.ts >= prev.ts) {
      dt = s.ts - prev.ts;
    }
  }
  if (dt === null) return null;
  const waited = stepExtra(s).gate?.waitedMs;
  if (typeof waited === 'number' && waited > 0 && dt > waited) dt -= waited;
  return dt > 0 ? dt : null;
}

/** The prompt or input text that "Replay from this step" seeds into the Playground. */
export function replayInputForStep(model: AtifModel, stepIndex: number): string {
  const s = model.steps[stepIndex];
  if (!s) return '';
  if (s.source === 'user' && s.message.trim()) return s.message.trim();
  const turnIdx = model.turnOf[stepIndex] ?? 0;
  const turnPrompt = model.turns[turnIdx]?.prompt?.trim();
  if (turnPrompt) return turnPrompt;
  if (s.message.trim()) return s.message.trim();
  const firstCall = s.calls[0];
  if (firstCall) return `${firstCall.name} ${primaryArg(firstCall.args, firstCall.files, firstCall.argsText)}`.trim();
  return model.turns[0]?.prompt?.trim() ?? '';
}

interface GraphStepDescriptor {
  stepIndex: number;
  stepId: number;
  actor: string;
  target: string | null;
  transition: string;
  durationMs: number | null;
  durationLabel: string | null;
  label: string;
  ariaLabel: string;
  inspectNode: string;
  replayPrompt: string;
}

/** Summary of one step for the Graph view's step scrubber ("Step 3 of 7 · coder → bash · 1.8s"). */
export function graphStepDescriptor(model: AtifModel, app: string, stepIndex: number): GraphStepDescriptor {
  if (!model.steps.length) {
    const fallbackNode = app || model.summary.agentName || 'agent';
    return {
      stepIndex: 0,
      stepId: 1,
      actor: fallbackNode,
      target: null,
      transition: fallbackNode,
      durationMs: null,
      durationLabel: null,
      label: fillCopy(TRACES_RUN_GRAPH_STEP_LABEL, { step: 1, total: 1, transition: fallbackNode }),
      ariaLabel: fillCopy(TRACES_RUN_GRAPH_STEP_ARIA, { step: 1, total: 1, transition: fallbackNode }),
      inspectNode: fallbackNode,
      replayPrompt: '',
    };
  }
  const idx = Math.max(0, Math.min(stepIndex, model.steps.length - 1));
  const step = model.steps[idx];
  const actors = actorsOf(model, app);
  const owner = actors[idx] ?? (app || model.summary.agentName || 'agent');
  const extra = stepExtra(step);

  let actor = owner;
  let target: string | null;
  if (step.source === 'user') {
    actor = 'user';
    target = owner;
  } else {
    const transferTarget =
      extra.transfer?.to ||
      step.calls.map((c) => (c.name === 'transfer_to_agent' ? transferTargetOf(c.args) : '')).find(Boolean) ||
      '';
    const tools = step.calls.filter((c) => c.name !== 'transfer_to_agent' && c.name !== owner).map((c) => c.name);
    const routeTarget = extra.route?.to ? resolveNodeName(routeToText(extra.route.to), undefined, app) : '';
    target = transferTarget || (tools.length ? tools.join(', ') : '') || routeTarget || null;
  }
  const transition = target ? `${actor} → ${target}` : actor;
  const durationMs = stepDurationMs(model, idx);
  const durationLabel = durationMs !== null ? duration(durationMs) : null;
  const total = model.steps.length;
  const label = durationLabel
    ? fillCopy(TRACES_RUN_GRAPH_STEP_LABEL_DURATION, { step: step.id, total, transition, duration: durationLabel })
    : fillCopy(TRACES_RUN_GRAPH_STEP_LABEL, { step: step.id, total, transition });
  const ariaLabel = fillCopy(TRACES_RUN_GRAPH_STEP_ARIA, { step: step.id, total, transition });
  return {
    stepIndex: idx,
    stepId: step.id,
    actor,
    target,
    transition,
    durationMs,
    durationLabel,
    label,
    ariaLabel,
    inspectNode: owner,
    replayPrompt: replayInputForStep(model, idx),
  };
}

/* Context view model (extends chartTakeaway / Peak context) */

export type ContextCategoryKey = 'system' | 'toolSchemas' | 'capabilities' | 'history' | 'toolOutput';

interface ContextCategorySlice {
  key: ContextCategoryKey;
  label: string;
  description: string;
  tokens: number;
  /** Share of `total` (0..1). */
  share: number;
  /** Integer percentage (0..100). */
  pct: number;
  items?: readonly string[];
}

export interface StepContextBreakdown {
  stepIndex: number;
  stepId: number;
  actor: string;
  transition: string;
  /** Total input (prompt) tokens in context at this model call; buckets partition this count only. */
  total: number;
  prompt: number;
  completion: number;
  cached: number;
  cachedShare: number | null;
  cachedPct: number | null;
  isPeak: boolean;
  compacted: boolean;
  categories: ContextCategorySlice[];
  system: number;
  toolSchemas: number;
  capabilities: number;
  history: number;
  toolOutput: number;
  capabilityItems: string[];
  toolNames: string[];
}

/**
 * Computes what filled the model call at `stepIndex` (system, tool schemas, capability items from
 * archetypes, history, tool output, and cached share), extending `chartTakeaway(model)` and `model.series`.
 */
export function stepContextBreakdown(model: AtifModel, stepIndex: number, app = ''): StepContextBreakdown {
  if (!model.steps.length) {
    return {
      stepIndex: 0,
      stepId: 1,
      actor: app || 'agent',
      transition: app || 'agent',
      total: 0,
      prompt: 0,
      completion: 0,
      cached: 0,
      cachedShare: null,
      cachedPct: null,
      isPeak: true,
      compacted: false,
      categories: [],
      system: 0,
      toolSchemas: 0,
      capabilities: 0,
      history: 0,
      toolOutput: 0,
      capabilityItems: [],
      toolNames: [],
    };
  }
  const idx = Math.max(0, Math.min(stepIndex, model.steps.length - 1));
  const step = model.steps[idx];
  const { series } = model;
  const desc = graphStepDescriptor(model, app, idx);
  const takeaway = chartTakeaway(model);
  // Partition input (prompt) tokens only; series.context includes the step's completion tokens.
  const total = Math.max(0, Math.round(stepContextTokens(model, idx)));
  const prompt = total;
  const completion = Math.max(0, Math.round(series.completion[idx] || 0));
  const cached = Math.max(0, Math.round(series.cached[idx] || 0));
  const hasMeasuredCache = Boolean(step.metrics && step.metrics.prompt > 0);
  const cachedShare = prompt > 0 && (hasMeasuredCache || cached > 0) ? Math.min(1, cached / prompt) : null;
  const cachedPct = cachedShare !== null ? Math.round(cachedShare * 100) : null;

  const tables = tablesOf(model, app);
  const windowStart = tables.windowStart[idx];
  // Only steps before this model call belong to its input window (not this step's own output or post-call observation).
  const historyRaw = tables.history[idx] - tables.history[windowStart];
  const toolOutputRaw = tables.toolOutput[idx] - tables.toolOutput[windowStart];

  const capabilityItems = tables.capabilities[idx];
  const toolNames = [...new Set([...tables.toolNames, ...step.calls.map((c) => c.name)])].filter(
    (n) => n !== 'transfer_to_agent' && n !== desc.actor,
  );

  const rawOffset = Math.max(0, Math.round(series.prompt[idx] - series.textBefore[idx]));
  const dynRaw = historyRaw + toolOutputRaw;
  let prefixTokens = 0;
  if (total > 0) {
    if (rawOffset > 0 && rawOffset < total) {
      prefixTokens = rawOffset;
    } else if (rawOffset >= total && dynRaw > 0) {
      const reserve = Math.min(dynRaw, Math.max(1, Math.round(total * 0.25)));
      prefixTokens = Math.max(0, total - reserve);
    } else {
      prefixTokens = Math.round(total * 0.35);
    }
  }
  const dynamicTokens = Math.max(0, total - prefixTokens);

  const toolOutput = dynRaw > 0 ? Math.round((dynamicTokens * toolOutputRaw) / dynRaw) : 0;
  const history = Math.max(0, dynamicTokens - toolOutput);

  const sysW = 4;
  const toolW = toolNames.length > 0 ? Math.min(6, 1.5 + toolNames.length * 1.1) : 0;
  const capW = capabilityItems.length > 0 ? Math.min(6, 1.5 + capabilityItems.length * 0.9) : 0;
  const wSum = sysW + toolW + capW;
  const toolSchemas = toolW > 0 ? Math.round((prefixTokens * toolW) / wSum) : 0;
  const capabilities = capW > 0 ? Math.round((prefixTokens * capW) / wSum) : 0;
  const system = Math.max(0, prefixTokens - toolSchemas - capabilities);

  const slice = (
    key: ContextCategoryKey,
    label: string,
    description: string,
    tokens: number,
    items?: readonly string[],
  ): ContextCategorySlice => ({
    key,
    label,
    description,
    tokens,
    share: total > 0 ? tokens / total : 0,
    pct: total > 0 ? Math.round((tokens / total) * 100) : 0,
    ...(items?.length ? { items } : {}),
  });

  const categories: ContextCategorySlice[] = [
    slice('system', TRACES_RUN_CONTEXT_CAT_SYSTEM, TRACES_RUN_CONTEXT_CAT_SYSTEM_DESC, system),
    slice('toolSchemas', TRACES_RUN_CONTEXT_CAT_TOOL_SCHEMAS, TRACES_RUN_CONTEXT_CAT_TOOL_SCHEMAS_DESC, toolSchemas, toolNames),
    slice('capabilities', TRACES_RUN_CONTEXT_CAT_CAPABILITIES, TRACES_RUN_CONTEXT_CAT_CAPABILITIES_DESC, capabilities, capabilityItems),
    slice('history', TRACES_RUN_CONTEXT_CAT_HISTORY, TRACES_RUN_CONTEXT_CAT_HISTORY_DESC, history),
    slice('toolOutput', TRACES_RUN_CONTEXT_CAT_TOOL_OUTPUT, TRACES_RUN_CONTEXT_CAT_TOOL_OUTPUT_DESC, toolOutput),
  ];

  return {
    stepIndex: idx,
    stepId: step.id,
    actor: desc.actor === 'user' ? desc.inspectNode : desc.actor,
    transition: desc.transition,
    total,
    prompt,
    completion,
    cached,
    cachedShare,
    cachedPct,
    isPeak: idx === takeaway.peakI,
    compacted: step.compaction || model.compactions.some((c) => c.i === idx),
    categories,
    system,
    toolSchemas,
    capabilities,
    history,
    toolOutput,
    capabilityItems,
    toolNames,
  };
}

/** Context breakdowns for every model-call step in the run (falls back to all steps when none is a model call). */
export function runContextCalls(model: AtifModel, app = ''): StepContextBreakdown[] {
  const hasModel = hasModelStepSignal(model.steps);
  const modelSteps = model.steps.filter((s) => isModelStep(s, hasModel));
  const targets = modelSteps.length > 0 ? modelSteps : model.steps;
  return targets.map((s) => stepContextBreakdown(model, s.i, app));
}

/** Default selected step in the Context view: `cur` if it is a model call, else the Peak context step (`chartTakeaway(model).peakI`). */
export function defaultContextStepIndex(model: AtifModel, cur: number | null): number {
  const hasModel = hasModelStepSignal(model.steps);
  const isCall = (s: AtifStep) => isModelStep(s, hasModel);
  const hasModelSteps = model.steps.some(isCall);
  if (cur !== null && cur >= 0 && cur < model.steps.length) {
    if (!hasModelSteps || isCall(model.steps[cur])) return cur;
    // A step with no model call of its own (the request, a function node) reads at the next call, else the one before.
    const next = model.steps.findIndex((st, i) => i > cur && isCall(st));
    if (next >= 0) return next;
    for (let i = cur - 1; i >= 0; i--) if (isCall(model.steps[i])) return i;
  }
  const { peakI } = chartTakeaway(model);
  if (!hasModelSteps || isCall(model.steps[peakI])) return peakI;
  const firstModel = model.steps.findIndex(isCall);
  return firstModel >= 0 ? firstModel : peakI;
}


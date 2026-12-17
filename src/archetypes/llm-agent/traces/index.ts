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

import {
  TRACES_WFLLM_CALLS_FAILED,
  TRACES_WFLLM_CALLS_MANY,
  TRACES_WFLLM_CALLS_ONE,
  TRACES_WFLLM_STEPS_MANY,
  TRACES_WFLLM_STEPS_ONE,
} from '../../../copy.ts';
import {
  TRACES_LLM_AGENT,
  TRACES_LLM_AGENT_PATH,
  TRACES_LLM_COMPACTIONS_MANY,
  TRACES_LLM_COMPACTIONS_ONE,
  TRACES_LLM_MODEL,
  TRACES_LLM_MODEL_CALL,
  TRACES_LLM_PEAK_CONTEXT,
  TRACES_LLM_REQUEST,
  TRACES_LLM_REQUEST_TOKENS,
  TRACES_LLM_RESPONSE,
  TRACES_LLM_RESPONSE_REPLY,
  TRACES_LLM_TOOL_CALLS,
  TRACES_LLM_TRANSFER,
  TRACES_LLM_TRANSFER_FROM,
  TRACES_LLM_TRANSFER_TO,
  TRACES_LLM_STEP_MODEL_CALL,
  TRACES_LLM_STEP_TRANSFER,
} from '../copy.ts';
import { vizCategoricalFor } from '../../../ui/shared/dataviz/viz.ts';
import { fmtTokens, peakContextStep } from '../../../features/traces/atif/analyze.ts';
import type { AtifModel, AtifStep } from '../../../platform/traces/atifModel.ts';
import {
  spanMetaAt,
  stepExtra,
  type AtifSpanMeta,
  type AtifTransfer,
  type FactRow,
  type RailRow,
  type Segment,
  type StepRange,
  type TraceLens,
} from '../../../platform/traces/contract.ts';
import { fill, ownedSteps, plural, scopeRanges } from '../../../features/traces/lensKit.ts';

const matches = (span: AtifSpanMeta): boolean => span.archetype === 'llm-agent';

/** The LlmAgent tool that hands the conversation to another agent. */
const TRANSFER_TOOL = 'transfer_to_agent';

/** The explicit agent on step `idx`: `extra.span.agent`, else ATIF 2.0 `step.agent_name` (`extra.author` on agent steps). */
function stepAgent(model: AtifModel, idx: number): string {
  const step = model.steps[idx];
  if (!step) return '';
  return spanMetaAt(model, idx).agent || (step.source === 'agent' ? (stepExtra(step).author ?? '') : '');
}

/** The agent or sub-agent that produced step `i`: its span's/author's, else the turn's/run's root agent. */
export function agentAt(model: AtifModel, i: number): string {
  const own = stepAgent(model, i);
  if (own) return own;
  // User prompts (and other steps without span.agent) belong to the agent that handles the turn,
  // so a hyphenated project name in `agent.name` never splits a single-agent run from its ADK root agent.
  if (model.steps[i]?.kind === 'user') {
    for (let j = i + 1; j < model.steps.length; j++) {
      if (model.steps[j].kind === 'user') break;
      const next = stepAgent(model, j);
      if (next) return next;
    }
  }
  for (let j = i - 1; j >= 0; j--) {
    const prev = stepAgent(model, j);
    if (prev) return prev;
  }
  for (let j = 0; j < model.steps.length; j++) {
    const first = stepAgent(model, j);
    if (first) return first;
  }
  return model.summary.agentName;
}

/** The step's transfer: its `extra.transfer`, else a `transfer_to_agent` call. */
export function transferOf(model: AtifModel, step: AtifStep): AtifTransfer | null {
  const recorded = stepExtra(step).transfer;
  if (recorded) return recorded;
  const call = step.calls.find((c) => c.name === TRANSFER_TOOL);
  const args = call?.args;
  const to = args && typeof args === 'object' && 'agent_name' in args ? (args as { agent_name: unknown }).agent_name : undefined;
  return typeof to === 'string' ? { from: agentAt(model, step.i), to } : null;
}

/** An agent's stretch of steps. */
export interface AgentTurn extends StepRange {
  agent: string;
}

/**
 * The agent turns in `ranges` (the whole run by default): consecutive steps from one agent, split
 * at each user prompt when `splitAtPrompts`.
 */
export function agentTurns(model: AtifModel, ranges?: readonly StepRange[], splitAtPrompts = true): AgentTurn[] {
  const out: AgentTurn[] = [];
  for (const { start, end } of scopeRanges(model, ranges)) {
    let open: AgentTurn | null = null;
    for (let i = start; i <= end; i++) {
      const agent = agentAt(model, i);
      const prompt = splitAtPrompts && model.steps[i].kind === 'user';
      if (open && open.agent === agent && !prompt) {
        open.end = i;
        continue;
      }
      if (open) out.push(open);
      open = { agent, start: i, end: i };
    }
    if (open) out.push(open);
  }
  return out;
}

/** This lens's steps in `start..end`. */
function ownedIn(model: AtifModel, start: number, end: number): AtifStep[] {
  const owned = ownedSteps(model, matches);
  return model.steps.slice(start, end + 1).filter((s) => owned[s.i]);
}

const toolCalls = (steps: readonly AtifStep[]) => steps.flatMap((s) => s.calls.filter((c) => c.name !== TRANSFER_TOOL));

/** `2 calls`, `2 calls · 1 failed`. */
function callsValue(calls: number, failed: number): string {
  const n = plural(calls, TRACES_WFLLM_CALLS_ONE, TRACES_WFLLM_CALLS_MANY);
  return failed ? fill(TRACES_WFLLM_CALLS_FAILED, { calls: n, count: failed }) : n;
}

/**
 * The LlmAgent module's Traces lens: agent and sub-agent turns colored by agent, the tools and
 * transfers of each turn, calls per tool, the agent path, and each model call's request and
 * response, and peak context (input tokens of the largest call, matching the Context tab). Contributed via
 * `llmAgentArchetype.operate.traces` and resolved per span in `adk/traces/registry.ts`.
 */
export const llmAgentLens: TraceLens = {
  id: 'llm-agent',
  matches,
  palette: {},

  segments(model, scope) {
    const owned = ownedSteps(model, matches);
    const hues = vizCategoricalFor(model.steps.filter((s) => owned[s.i]).map((s) => agentAt(model, s.i)));
    return agentTurns(model, scope).map((t): Segment => ({
      start: t.start,
      end: t.end,
      key: t.agent,
      label: t.agent,
      token: hues[t.agent] ?? null,
      ...(model.steps[t.end].error ? { status: 'failed' as const } : {}),
    }));
  },

  railSections: [
    {
      id: 'tool-calls',
      title: TRACES_LLM_TOOL_CALLS,
      rows: (model) => {
        const by = new Map<string, { calls: number; failed: number; step: number }>();
        for (const s of ownedIn(model, 0, model.steps.length - 1)) {
          for (const c of toolCalls([s])) {
            const t = by.get(c.name) ?? { calls: 0, failed: 0, step: s.i };
            t.calls++;
            if (c.error) t.failed++;
            by.set(c.name, t);
          }
        }
        return [...by]
          .sort((a, b) => b[1].calls - a[1].calls)
          .map(([name, t]): RailRow => ({ label: name, value: callsValue(t.calls, t.failed), step: t.step, ...(t.failed ? { tone: 'bad' as const } : {}) }));
      },
    },
    {
      id: 'agent-path',
      title: TRACES_LLM_AGENT_PATH,
      rows: (model) => {
        const owned = ownedSteps(model, matches);
        const ranges: StepRange[] = [];
        owned.forEach((own, i) => {
          if (!own) return;
          const last = ranges.at(-1);
          if (last && last.end === i - 1) last.end = i;
          else ranges.push({ start: i, end: i });
        });
        const path = agentTurns(model, ranges, false);
        if (path.length < 2) return [];
        return path.map((t): RailRow => ({
          label: t.agent,
          value: plural(t.end - t.start + 1, TRACES_WFLLM_STEPS_ONE, TRACES_WFLLM_STEPS_MANY),
          step: t.start,
        }));
      },
    },
  ],

  kpis: [
    {
      id: 'peak-context',
      label: TRACES_LLM_PEAK_CONTEXT,
      value: (model) => {
        const owned = ownedSteps(model, matches);
        const { peak } = peakContextStep(model, owned);
        if (!peak) return null;
        const compactions = model.compactions.filter((c) => owned[c.i]);
        return {
          figure: fmtTokens(peak),
          ...(compactions.length ? { support: plural(compactions.length, TRACES_LLM_COMPACTIONS_ONE, TRACES_LLM_COMPACTIONS_MANY) } : {}),
        };
      },
    },
  ],

  stepRenderers: [
    {
      id: 'model-call',
      label: TRACES_LLM_STEP_MODEL_CALL,
      kinds: ['agent', 'tool', 'thinking'],
      matches: (step, model) => step.source === 'agent' && ownedSteps(model, matches)[step.i],
      blocks: (step, model) => {
        const rows: FactRow[] = [{ label: TRACES_LLM_AGENT, value: agentAt(model, step.i) }];
        const modelName = step.model || model.summary.model;
        if (modelName) rows.push({ label: TRACES_LLM_MODEL, value: modelName });
        if (step.metrics) {
          rows.push({
            label: TRACES_LLM_REQUEST,
            value: fill(TRACES_LLM_REQUEST_TOKENS, { tokens: step.metrics.prompt.toLocaleString('en-US'), cached: step.metrics.cached.toLocaleString('en-US') }),
          });
        }
        // The response: the tools the model asked for, else its reply's length.
        const reply = step.metrics ? fill(TRACES_LLM_RESPONSE_REPLY, { tokens: step.metrics.completion.toLocaleString('en-US') }) : '';
        const response = step.calls.length ? step.calls.map((c) => c.name).join(', ') : reply;
        if (response) rows.push({ label: TRACES_LLM_RESPONSE, value: response });
        return [{ kind: 'facts', title: TRACES_LLM_MODEL_CALL, rows }];
      },
    },
    {
      id: 'transfer',
      label: TRACES_LLM_STEP_TRANSFER,
      kinds: ['agent', 'tool', 'thinking'],
      matches: (step, model) => ownedSteps(model, matches)[step.i] && transferOf(model, step) !== null,
      blocks: (step, model) => {
        const t = transferOf(model, step);
        if (!t) return [];
        return [
          {
            kind: 'facts',
            title: TRACES_LLM_TRANSFER,
            rows: [
              { label: TRACES_LLM_TRANSFER_FROM, value: t.from },
              { label: TRACES_LLM_TRANSFER_TO, value: t.to },
            ],
          },
        ];
      },
    },
  ],
};

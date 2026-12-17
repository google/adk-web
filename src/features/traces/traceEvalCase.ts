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
 * A trace as an eval case in the agents-cli dataset format (`tests/eval/datasets/*.json`, read by
 * `agents-cli eval dataset show`). ACC never writes datasets: Traces hands the case over to copy or
 * download, and the developer adds it to a dataset file in the agent's project.
 *
 * One turn becomes `prompt` + `reference.response` + `reference.tool_calls`; more turns move user
 * messages into `agent_data.turns` and per-turn expected outputs into `reference.turns`.
 */
import type { AtifModel, AtifStep } from '../../platform/traces/atifModel.ts';

interface EvalCaseToolCall {
  name: string;
  args: Record<string, unknown>;
}

interface EvalCaseContent<R extends 'user' | 'model' = 'user' | 'model'> {
  role: R;
  parts: { text: string }[];
}

interface EvalCaseTurn {
  user: string;
  response?: string;
  tool_calls: EvalCaseToolCall[];
}

interface EvalCaseAgentDataTurn {
  turn_index: number;
  events: { author: 'user'; content: EvalCaseContent<'user'> }[];
}

interface EvalCaseReferenceTurn {
  response?: EvalCaseContent<'model'>;
  tool_calls: EvalCaseToolCall[];
}

export interface TraceEvalCase {
  eval_case_id: string;
  prompt?: EvalCaseContent<'user'>;
  agent_data?: { turns: EvalCaseAgentDataTurn[] };
  reference: {
    response?: EvalCaseContent<'model'>;
    tool_calls?: EvalCaseToolCall[];
    turns?: EvalCaseReferenceTurn[];
  };
  metadata: { source: 'trace'; trace_id: string; tags: string[] };
}

interface TraceEvalDataset {
  eval_cases: TraceEvalCase[];
}

/** Where the agents-cli reader looks first for a project's datasets. */
export const EVAL_DATASET_DIR = 'tests/eval/datasets';

const argsOf = (args: unknown): Record<string, unknown> =>
  args && typeof args === 'object' && !Array.isArray(args) ? { ...(args as Record<string, unknown>) } : {};

/** Splits steps into turns at each user message; steps before the first user message are dropped. */
export function evalTurnsOf(steps: readonly AtifStep[]): EvalCaseTurn[] {
  const turns: EvalCaseTurn[] = [];
  for (const step of steps) {
    if (step.source === 'user') {
      if (step.message.trim()) turns.push({ user: step.message.trim(), tool_calls: [] });
      continue;
    }
    const turn = turns[turns.length - 1];
    if (!turn || step.source !== 'agent') continue;
    for (const call of step.calls) turn.tool_calls.push({ name: call.name, args: argsOf(call.args) });
    if (step.message.trim() && step.calls.length === 0) turn.response = step.message.trim();
  }
  return turns;
}

const slugOf = (s: string): string =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'case';

/** The trace as one eval case, or null when it has no user message to replay. */
export function evalCaseOfTrace(model: AtifModel, traceId: string): TraceEvalCase | null {
  const turns = evalTurnsOf(model.steps);
  const first = turns[0];
  if (!first) return null;
  const metadata: TraceEvalCase['metadata'] = { source: 'trace', trace_id: traceId, tags: ['from-trace'] };
  if (turns.length === 1) {
    const reference: TraceEvalCase['reference'] = {};
    if (first.response) reference.response = { role: 'model', parts: [{ text: first.response }] };
    if (first.tool_calls.length) reference.tool_calls = first.tool_calls;
    return {
      eval_case_id: slugOf(first.user),
      prompt: { role: 'user', parts: [{ text: first.user }] },
      reference,
      metadata,
    };
  }
  // RFC-1167 / google.agent_eval.test_case puts multi-turn user inputs in agent_data.turns and model Content dicts in reference.turns.
  return {
    eval_case_id: slugOf(first.user),
    agent_data: {
      turns: turns.map((t, turn_index) => ({
        turn_index,
        events: [{ author: 'user', content: { role: 'user', parts: [{ text: t.user }] } }],
      })),
    },
    reference: {
      turns: turns.map((t) => ({
        ...(t.response ? { response: { role: 'model', parts: [{ text: t.response }] } } : {}),
        tool_calls: t.tool_calls,
      })),
    },
    metadata,
  };
}

/** A one-case dataset file body, ready to save under `EVAL_DATASET_DIR`. */
export function evalDatasetJsonOf(evalCase: TraceEvalCase): string {
  const doc: TraceEvalDataset = { eval_cases: [evalCase] };
  return JSON.stringify(doc, null, 2);
}

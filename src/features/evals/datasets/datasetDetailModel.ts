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

// One dataset as `agents-cli eval dataset show --json` (`eval-dataset-show/v1`) returns it, read into what the dataset
// page draws: its facts and its cases, each a list of turns (the user's message, the tool calls and the reference
// response it expects, any rubrics). An ADK `*.evalset.json` arrives already normalized by agents-cli (CUJ-8.4.1), so
// the page reads every format the same way and converts nothing.
import type { EvalDatasetDoc } from '../../../hub/index.ts';
import type { EvalRun } from '../../../platform/evals/evalRunModel.ts';
import type { EvalRunModel } from '../../../platform/evals/experimentStats.ts';

export interface DatasetToolCall {
  name: string;
  args: Record<string, unknown>;
}

export interface DatasetTurn {
  user: string;
  /** The reference response the turn expects, or '' when it names none. */
  response: string;
  toolCalls: DatasetToolCall[];
  /** The turn's own rubrics, as one line of words each. */
  rubrics: string[];
}

export interface DatasetCase {
  id: string;
  version: string;
  turns: DatasetTurn[];
  /** The case's rubric groups (`rubric_groups`), each group's rubrics as one line of words each. */
  rubricGroups: { name: string; rubrics: string[] }[];
  tags: string[];
  split: string;
  source: string;
  /** Expected final session/environment state (`reference.final_state`), when provided. */
  finalState: unknown;
  /** The ADK session's starting state, when it holds anything. */
  initialState: Record<string, unknown> | null;
  /** A simulated user's scenario (`user_scenario`), as the file writes it. */
  userScenario: Record<string, unknown> | null;
  /** Normalized case metadata dictionary (including extension-defined fields). */
  metadata: Record<string, unknown>;
  /** Raw wire item for structured JSON inspection. */
  raw: Record<string, unknown>;
}

export interface DatasetDetail {
  id: string;
  name: string;
  format: string;
  path: string;
  aliases?: string[];
  version: string;
  description: string;
  cases: DatasetCase[];
}

const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((t): t is string => typeof t === 'string') : []);

const toolCallsOf = (v: unknown): DatasetToolCall[] =>
  (Array.isArray(v) ? v : []).flatMap((c) => {
    const o = obj(c);
    const name = str(o?.name);
    return name ? [{ name, args: obj(o?.args) ?? {} }] : [];
  });

/** A rubric as one line: its text (`text`, ADK's `rubric_content.text_property`, `content`), else the record itself. */
const rubricText = (v: unknown): string => {
  if (typeof v === 'string') return v;
  const o = obj(v);
  if (!o) return '';
  const text = str(o.text) || str(obj(o.rubric_content)?.text_property) || str(o.content) || str(o.description);
  return text || JSON.stringify(o);
};

const rubricsOf = (v: unknown): string[] => (Array.isArray(v) ? v.map(rubricText).filter(Boolean) : []);

/** Extract plain non-thought text from a GenAI `Content` object or string. */
function contentText(v: unknown): string {
  if (typeof v === 'string') return v;
  const o = obj(v);
  if (!o) return '';
  if (Array.isArray(o.parts)) {
    return o.parts
      .flatMap((p) => {
        const part = obj(p);
        if (!part || part.thought === true) return [];
        return typeof part.text === 'string' ? [part.text] : [];
      })
      .join('')
      .trim();
  }
  return str(o.text);
}

/** Extract `function_call` / `functionCall` entries from a GenAI `Content` object. */
function contentToolCalls(v: unknown): DatasetToolCall[] {
  const o = obj(v);
  if (!o || !Array.isArray(o.parts)) return [];
  return o.parts.flatMap((p) => {
    const part = obj(p);
    const fc = obj(part?.function_call) ?? obj(part?.functionCall);
    const name = str(fc?.name);
    return name ? [{ name, args: obj(fc?.args) ?? {} }] : [];
  });
}

/** Shape B multi-turn cases (`agent_data.turns[]`) read into the same `DatasetTurn[]` shape. */
function agentDataTurnsOf(c: Record<string, unknown>): DatasetTurn[] {
  const agentData = obj(c.agent_data);
  const rawTurns = Array.isArray(agentData?.turns) ? agentData.turns : [];
  if (!rawTurns.length) return [];
  const out: DatasetTurn[] = [];
  for (const rawTurn of rawTurns) {
    const turn = obj(rawTurn);
    if (!turn) continue;
    const events = Array.isArray(turn.events) ? turn.events : [];
    const userChunks: string[] = [];
    const modelChunks: string[] = [];
    const calls: DatasetToolCall[] = [];
    for (const rawEv of events) {
      const ev = obj(rawEv);
      if (!ev) continue;
      const content = ev.content;
      const role = str(obj(content)?.role).toLowerCase();
      const author = str(ev.author).toLowerCase();
      const text = contentText(content);
      if (author === 'user' || role === 'user') {
        if (text) userChunks.push(text);
      } else {
        if (text) modelChunks.push(text);
        calls.push(...contentToolCalls(content));
      }
    }
    const user = userChunks.join('\n').trim();
    const response = modelChunks.join('\n').trim();
    if (user || response || calls.length) {
      out.push({ user, response, toolCalls: calls, rubrics: [] });
    }
  }
  return out;
}

/** The case's turns: the reference's own turns when it has them, else its prompt, else Shape B `agent_data.turns`. */
function turnsOf(c: Record<string, unknown>): DatasetTurn[] {
  const ref = obj(c.reference) ?? {};
  const turns = Array.isArray(ref.turns) ? ref.turns : [];
  if (turns.length) {
    return turns.flatMap((t) => {
      const o = obj(t);
      if (!o) return [];
      return [{ user: str(o.user), response: str(o.response), toolCalls: toolCallsOf(o.tool_calls), rubrics: rubricsOf(o.rubrics) }];
    });
  }
  const prompt = str(c.prompt);
  if (prompt) {
    return [{ user: prompt, response: str(ref.response), toolCalls: toolCallsOf(ref.tool_calls), rubrics: [] }];
  }
  const agentTurns = agentDataTurnsOf(c);
  if (agentTurns.length) {
    const refResp = str(ref.response);
    const refCalls = toolCallsOf(ref.tool_calls);
    if (refResp || refCalls.length) {
      const last = agentTurns[agentTurns.length - 1]!;
      agentTurns[agentTurns.length - 1] = {
        ...last,
        response: last.response || refResp,
        toolCalls: last.toolCalls.length ? last.toolCalls : refCalls,
      };
    }
    return agentTurns;
  }
  return [{ user: '', response: str(ref.response), toolCalls: toolCallsOf(ref.tool_calls), rubrics: [] }];
}

function caseOf(item: unknown): DatasetCase | null {
  const c = obj(item);
  const id = str(c?.eval_case_id);
  if (!c || !id) return null;
  const meta = obj(c.metadata) ?? {};
  const ref = obj(c.reference);
  const groups = obj(c.rubric_groups) ?? {};
  const state = obj(obj(c.session)?.state);
  const rawFinalState = ref && 'final_state' in ref ? ref.final_state : undefined;
  const hasFinalState =
    rawFinalState !== undefined &&
    rawFinalState !== null &&
    (typeof rawFinalState !== 'object' || Array.isArray(rawFinalState) ? true : Object.keys(rawFinalState).length > 0);
  return {
    id,
    version: str(c.case_version),
    turns: turnsOf(c),
    rubricGroups: Object.entries(groups)
      .map(([name, rubrics]) => ({ name, rubrics: rubricsOf(rubrics) }))
      .filter((g) => g.rubrics.length),
    tags: strings(meta.tags),
    split: str(meta.split),
    source: str(meta.source),
    finalState: hasFinalState ? rawFinalState : undefined,
    initialState: state && Object.keys(state).length ? state : null,
    userScenario: obj(c.user_scenario),
    metadata: meta,
    raw: c,
  };
}

/** Keys owned by dedicated built-in case sections rather than extension metadata columns. */
export const RESERVED_META_KEYS: ReadonlySet<string> = new Set(['tags', 'split', 'source', 'adk']);

export type ScalarMetaValue = string | number | boolean;

export const isScalarMeta = (v: unknown): v is ScalarMetaValue =>
  (typeof v === 'string' && v.trim() !== '') || (typeof v === 'number' && Number.isFinite(v)) || typeof v === 'boolean';

export const formatMetaScalar = (v: ScalarMetaValue): string => (typeof v === 'boolean' ? (v ? 'Yes' : 'No') : String(v));

export const extraMetaKeysOf = (cases: readonly DatasetCase[]): string[] => {
  const keys = new Set<string>();
  for (const c of cases) {
    for (const [k, v] of Object.entries(c.metadata)) {
      if (!RESERVED_META_KEYS.has(k) && isScalarMeta(v)) keys.add(k);
    }
  }
  return [...keys].sort((a, b) => a.localeCompare(b));
};

export const nonScalarMetaEntriesOf = (c: DatasetCase): [string, unknown][] =>
  Object.entries(c.metadata).filter(([k, v]) => {
    if (RESERVED_META_KEYS.has(k) || isScalarMeta(v) || v === null || v === undefined || v === '') return false;
    if (Array.isArray(v)) return v.length > 0;
    if (typeof v === 'object') return Object.keys(v as Record<string, unknown>).length > 0;
    return false;
  });

/** The page's dataset from the hub's document. */
export function datasetDetailOf(doc: EvalDatasetDoc): DatasetDetail {
  const d = doc.dataset;
  const meta = obj(d.metadata) ?? {};
  const aliases = strings(d.aliases).filter(Boolean);
  return {
    id: str(d.id),
    name: str(d.name) || str(d.id),
    format: str(d.format),
    path: str(d.path),
    ...(aliases.length ? { aliases } : {}),
    version: str(d.version),
    description: str(meta.description),
    cases: (Array.isArray(d.cases) ? d.cases : []).map(caseOf).filter((c): c is DatasetCase => !!c),
  };
}

/** The case's first message, the name its row goes by. */
export const caseTitle = (c: DatasetCase): string => c.turns[0]?.user ?? '';

/** Human-readable task summary across conversational cases and task/benchmark metadata. */
export const caseTaskSummary = (c: DatasetCase): string => {
  const title = caseTitle(c);
  if (title) return title;
  for (const key of ['instruction', 'task', 'title', 'summary', 'goal']) {
    const val = str(c.metadata[key]);
    if (val) return val;
  }
  const scenarioGoal = str(c.userScenario?.instructions) || str(c.userScenario?.conversation_plan);
  return scenarioGoal;
};

/** Total rubrics defined across the case's rubric groups and turn-level rubrics. */
export const caseRubricCount = (c: DatasetCase): number =>
  c.rubricGroups.reduce((n, g) => n + g.rubrics.length, 0) + c.turns.reduce((n, t) => n + t.rubrics.length, 0);

/** Source only when it adds new information beyond the dataset's format. */
export const effectiveCaseSource = (c: DatasetCase, datasetFormat?: string): string =>
  c.source && c.source !== datasetFormat ? c.source : '';

/** Every tool call the case expects, in order, as one line: `search_catalog → check_inventory`. */
export const toolChain = (c: DatasetCase): string =>
  c.turns
    .flatMap((t) => t.toolCalls.map((call) => (call.name === 'transfer_to_agent' && typeof call.args.agent_name === 'string' ? `\u2192 ${call.args.agent_name}` : call.name)))
    .join(' \u2192 ');

/** The reference response a row shows: the last turn's. */
export const caseReference = (c: DatasetCase): string => c.turns.at(-1)?.response ?? '';

/** A tool call as one line of code: `check_inventory(sku="TR-45", size="M")`. */
export const callText = (call: DatasetToolCall): string =>
  `${call.name}(${Object.entries(call.args)
    .map(([k, v]) => `${k}=${JSON.stringify(v)}`)
    .join(', ')})`;

/** The runs on one dataset, newest first, the metrics they scored it with, and each metric's owning dataset group key. */
export function datasetRunsOf(model: EvalRunModel | null, datasetId: string, aliases?: readonly string[]) {
  if (!model) return { runs: [] as EvalRun[], metrics: [] as string[], metricDataset: new Map<string, string>() };
  const keys = new Set([datasetId, ...(aliases ?? [])].filter(Boolean));
  const runs = model.runs.filter((e) => keys.has(e.dataset.id)).sort((a, b) => (b.started ?? '').localeCompare(a.started ?? ''));
  const metrics: string[] = [];
  const metricDataset = new Map<string, string>();
  const primary = model.datasets.filter((g) => g.dataset === datasetId);
  const secondary = model.datasets.filter((g) => g.dataset !== datasetId && keys.has(g.dataset));
  for (const g of [...primary, ...secondary]) {
    for (const m of g.criteria) {
      if (!metricDataset.has(m)) {
        metrics.push(m);
        metricDataset.set(m, g.dataset);
      }
    }
  }
  return { runs, metrics, metricDataset };
}

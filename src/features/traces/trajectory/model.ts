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
 * The one trajectory view's row model: ATIF in (through `analyze()`), a tree of rows out. Spans and session
 * events are not inputs. Leaves are the steps (a model call, a tool call, a user message, an agent reply);
 * groups are turns, agents, workflow nodes and a lens's episodes. Times come from `extra.started_at` and
 * `duration_ms` on a step and in a tool result's extra, else from the step timestamps.
 */
import type { AtifModel, AtifStep, AtifToolCall } from '../../../platform/traces/atifModel.ts';
import { formatOf, hasModelStepSignal, isModelStep, isObj, oneLine, stepContextTokens } from '../atif/analyze.ts';
import { TRAJ_FALLBACK_NOTE, TRAJ_SOURCE, TRAJ_SOURCE_NAMES, trajFormatTag } from '../../../copy.ts';
import { stepExtra, type Segment } from '../../../platform/traces/contract.ts';
import { chartTakeaway } from './stepViewsModel.ts';
import { markersOf, problemOf, type Marker, type Problem } from './stepFacts.ts';

const NO_MARKERS: readonly Marker[] = [];

export type RowKind = 'run' | 'turn' | 'agent' | 'node' | 'ep' | 'model' | 'tool' | 'user' | 'reply';
export const isLeafKind = (k: RowKind): boolean => k === 'model' || k === 'tool' || k === 'user' || k === 'reply';

/** What the root lens asks of the tree (`TraceTrajectory`, with its resolved segments). */
export interface TrajectoryLens {
  merged?: boolean;
  nodes?: boolean;
  episodes?: readonly Segment[];
  /** The agent that ran a step (`stepActors`: the span's agent, a node, or the target of a transfer); default `extra.span.agent`. */
  agentOf?: (step: AtifStep) => string | undefined;
  /** The run is still going: the last row and its parents are live. Absent, the last turn's own `running` decides. */
  running?: boolean;
  tests?: (step: AtifStep) => { passed: number; failed: number } | null;
}

export interface Row {
  id: string;
  kind: RowKind;
  parent: string | null;
  depth: number;
  name: string;
  /** A tool row's arguments on one line; a node row's run number. */
  detail: string;
  /** Narration: the agent's words on a tool row, what a turn ended with. */
  line2: string;
  who: string;
  /** The agent or workflow node that ran the step (`lens.agentOf`), or empty. */
  agent: string;
  /** The leaf's number from 1; 0 on a group. */
  n: number;
  step: AtifStep | null;
  call: AtifToolCall | null;
  /** Milliseconds from the run's start, and how long. `d` is null when unknown. */
  t: number;
  d: number | null;
  live: boolean;
  /** The step failed: a tool result that failed, or a model call that errored or was blocked. */
  error: boolean;
  /** A problem that is not a failure (a reply cut at `MAX_TOKENS`). */
  warning: boolean;
  /** A model call's own problem, with its code and message. */
  problem: Problem | null;
  /** The time or duration was worked out from neighbouring steps, not recorded. */
  estimated: boolean;
  /** Transfer, state change, confirmation, long-running call, escalation. */
  markers: readonly Marker[];
  tests: { passed: number; failed: number } | null;
  seg: Segment | null;
  parallel: boolean;
  /** A group has children. */
  group: boolean;
  /** The model's context after the step, in tokens (leaves). */
  ctx: number;
}

interface Agg {
  tokens: number;
  cost: number;
  /** True when at least one step inside this row recorded or estimated cost. */
  costRecorded: boolean;
  leaves: number;
  /** Distinct ATIF steps inside: what a count of "steps" means (a step with two calls is two leaves). */
  steps: number;
  /** The first and last leaf number inside. */
  a: number;
  b: number;
  errors: number;
  tools: string[];
  files: string[];
  passed: number;
  failed: number;
  t0: number;
  t1: number;
  /** Leaves inside that have a duration; a group with none shows no time. */
  timed: number;
}

export interface Trajectory {
  model: AtifModel;
  rows: Row[];
  byId: Map<string, Row>;
  leaves: Row[];
  agg: Map<string, Agg>;
  /** The whole run in milliseconds; 0 without timing. */
  total: number;
  timed: boolean;
  /** Leaves that failed (a tool result, or a model call that errored or was blocked), in order. */
  errors: Row[];
  /** Leaves with a warning (a reply cut at `MAX_TOKENS`), in order. */
  warnings: Row[];
  /** Errors and warnings together, in order: what problem stepping walks. */
  problems: Row[];
  /** The first leaf of each ATIF step, by step index. */
  leafOfStep: Map<number, Row>;
  running: boolean;
  /** The run names more than one agent. */
  multiAgent: boolean;
  /** The prompt and tool results are not in the document (Cloud Trace preview). */
  preview: boolean;
  /** Where the context peaked: the step index and the tokens in context. The band and the Context mode both read this one. */
  peak: { peakI: number; peak: number };
  /** The run is a workflow's nodes (`lens.nodes`): no one context window (see `hasRunContext`). */
  workflow: boolean;
}

const ms = (v: unknown): number | null => {
  if (typeof v !== 'string') return null;
  const t = Date.parse(v);
  return Number.isFinite(t) ? t : null;
};
const nr = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

interface Timing {
  start: number | null;
  dur: number | null;
}
function timingOf(extra: unknown): Timing {
  if (!isObj(extra)) return { start: null, dur: null };
  const start = ms(extra.started_at);
  const end = ms(extra.ended_at);
  return { start, dur: nr(extra.duration_ms) ?? (start !== null && end !== null ? Math.max(0, end - start) : null) };
}

/** A tool result's raw `extra` (its own start and duration). */
function resultTiming(model: AtifModel, step: AtifStep, call: AtifToolCall): Timing {
  const raw = model.raw.steps[step.i];
  const results = isObj(raw) && isObj(raw.observation) && Array.isArray(raw.observation.results) ? raw.observation.results : [];
  const hit = results.find((r) => isObj(r) && r.source_call_id === call.id);
  return timingOf(isObj(hit) ? hit.extra : null);
}

const callDetail = (c: AtifToolCall): string => {
  const a = c.args;
  if (isObj(a)) for (const k of ['command', 'cmd', 'path', 'file_path', 'file', 'query', 'pattern', 'url']) if (typeof a[k] === 'string') return oneLine(a[k] as string, 200);
  // Flat arguments read as `days: 30, kind: all`; anything nested or longer than a row holds is left to the detail tab.
  if (isObj(a)) {
    const flat = Object.entries(a).every(([, v]) => v === null || ['string', 'number', 'boolean'].includes(typeof v));
    const text = flat ? Object.entries(a).map(([k, v]) => `${k}: ${String(v)}`).join(', ') : '';
    return oneLine(text, 200).length > 40 ? '' : oneLine(text, 200);
  }
  return oneLine(c.argsText, 200);
};

/** What a Cloud Trace run writes where it kept no content: `[call_llm: message content not captured in Cloud Trace]`. */
const NOT_CAPTURED = /^\[[^\]]*not captured in Cloud Trace\]$/;
const captured = (text: string): string => (NOT_CAPTURED.test(text.trim()) ? '' : text);

const baseName = (n: string) => n.replace(/@\d+$/, '');

/** A row while the tree is built: absolute times, not yet offsets. */
interface Draft extends Row {
  tAbs: number | null;
  dAbs: number | null;
}

const blank = (id: string, kind: RowKind, name: string): Draft => ({
  id,
  kind,
  parent: null,
  depth: 0,
  name,
  detail: '',
  line2: '',
  who: '',
  agent: '',
  n: 0,
  step: null,
  call: null,
  t: 0,
  d: null,
  live: false,
  error: false,
  warning: false,
  problem: null,
  estimated: false,
  markers: NO_MARKERS,
  tests: null,
  seg: null,
  parallel: false,
  group: false,
  ctx: 0,
  tAbs: null,
  dAbs: null,
});

/** A model row's own problem, markers, from the step's `extra`. */
function applyModelFacts(row: Draft, step: AtifStep) {
  const problem = problemOf(step);
  if (problem) {
    row.problem = problem;
    row.error = problem.severity === 'error';
    row.warning = problem.severity === 'warning';
  }
  const markers = markersOf(step);
  if (markers.length) row.markers = markers;
}

/** The leaves of every step, in order, with their times in absolute milliseconds. */
function leavesOf(model: AtifModel, lens: TrajectoryLens): Draft[] {
  const leaves: Draft[] = [];
  const hasModelSignal = hasModelStepSignal(model.steps);
  const leaf = (step: AtifStep, kind: RowKind, name: string): Draft => {
    const row = blank(`s${leaves.length + 1}`, kind, name);
    row.n = leaves.length + 1;
    row.step = step;
    row.ctx = stepContextTokens(model, step.i);
    row.agent = step.source === 'agent' ? (lens.agentOf?.(step) ?? stepExtra(step).span?.agent ?? stepExtra(step).author ?? '') : '';
    leaves.push(row);
    return row;
  };
  for (const step of model.steps) {
    const own = timingOf(step.extra);
    const start = own.start ?? step.ts;
    if (step.source !== 'agent') {
      const row = leaf(step, 'user', oneLine(captured(step.message), 200));
      row.who = step.source;
      row.tAbs = start;
      row.dAbs = 0;
      const own_problem = problemOf(step);
      if (own_problem) {
        row.problem = own_problem;
        row.error = own_problem.severity === 'error';
        row.warning = own_problem.severity === 'warning';
      }
    } else if (lens.merged) {
      // One row per step: the first call names it, the rest are in its Tool tab.
      const c = step.calls[0];
      const row = leaf(step, c ? 'tool' : 'reply', c ? c.name : oneLine(captured(step.message), 200));
      row.who = 'agent';
      applyModelFacts(row, step);
      if (c) {
        const rt = resultTiming(model, step, c);
        row.estimated = (rt.start ?? own.start) === null || (rt.dur ?? own.dur) === null;
        row.call = c;
        row.detail = callDetail(c) + (step.calls.length > 1 ? ` +${step.calls.length - 1}` : '');
        row.line2 = oneLine(captured(step.message) || step.reasoning, 240);
        row.error = row.error || step.calls.some((x) => x.error);
        row.tests = lens.tests?.(step) ?? null;
        row.tAbs = rt.start ?? start;
        row.dAbs = rt.dur ?? own.dur;
      } else {
        row.estimated = own.start === null || own.dur === null;
        row.tAbs = start;
        row.dAbs = own.dur;
      }
    } else if (!isModelStep(step, hasModelSignal)) {
      const row = leaf(step, 'reply', oneLine(captured(step.message), 200));
      row.who = 'agent';
      applyModelFacts(row, step);
      row.estimated = own.start === null || own.dur === null;
      row.tAbs = start;
      row.dAbs = own.dur;
    } else {
      const head = leaf(step, 'model', step.model || model.summary.model);
      head.who = 'agent';
      applyModelFacts(head, step);
      head.estimated = own.start === null || own.dur === null;
      head.line2 = oneLine(captured(step.message) || step.reasoning, 240);
      head.tAbs = start;
      head.dAbs = own.dur;
      for (const c of step.calls) {
        const row = leaf(step, 'tool', c.name);
        const rt = resultTiming(model, step, c);
        row.call = c;
        row.detail = callDetail(c);
        row.error = c.error;
        row.estimated = rt.start === null || rt.dur === null;
        row.tAbs = rt.start ?? (start !== null ? start + (own.dur ?? 0) : null);
        row.dAbs = rt.dur;
      }
    }
  }
  return leaves;
}

export function buildTrajectory(model: AtifModel, lens: TrajectoryLens = {}): Trajectory {
  const running = lens.running ?? model.turns.at(-1)?.running ?? false;
  const leaves = leavesOf(model, lens);

  // Times: offsets from the first start; a missing duration is the gap to the next row that has a start.
  // (Loops, not spreads: a run may have 100k rows.)
  let base = Infinity;
  for (const r of leaves) if (r.tAbs !== null && r.tAbs < base) base = r.tAbs;
  const timed = Number.isFinite(base);
  // The next start at or after each row, from one backward pass.
  const nextStart: (number | null)[] = new Array(leaves.length + 1).fill(null);
  for (let i = leaves.length - 1; i >= 0; i--) nextStart[i] = leaves[i].tAbs ?? nextStart[i + 1];
  leaves.forEach((r, i) => {
    r.t = timed && r.tAbs !== null ? r.tAbs - base : (leaves[i - 1]?.t ?? 0);
    if (r.dAbs !== null) r.d = r.dAbs;
    else if (r.tAbs !== null) {
      const next = nextStart[i + 1];
      // No measured duration and no gap to the next row: unknown, not zero.
      const gap = next !== null ? next - r.tAbs : 0;
      r.d = gap > 0 ? gap : null;
    }
  });

  // Hierarchy: groups by first appearance, leaves under their group.
  const root = blank('root', 'run', '');
  const kids = new Map<string, Draft[]>([[root.id, []]]);
  const groups = new Map<string, Draft>();
  const attach = (parent: Draft, row: Draft) => {
    row.parent = parent === root ? null : parent.id;
    kids.get(parent.id)?.push(row);
    kids.set(row.id, kids.get(row.id) ?? []);
  };
  const group = (key: string, parent: Draft, make: () => Draft): Draft => {
    let g = groups.get(key);
    if (!g) {
      g = make();
      groups.set(key, g);
      attach(parent, g);
    }
    return g;
  };
  const episodeGroup = (parent: Draft, key: string, e: number, seg: Segment): Draft =>
    group(key, parent, () => {
      const g = blank(`e${e + 1}`, 'ep', seg.label);
      g.seg = seg;
      return g;
    });
  const agentOf = lens.agentOf ?? ((s: AtifStep) => stepExtra(s).span?.agent ?? stepExtra(s).author);
  const multiAgent = new Set(model.steps.filter((s) => s.source === 'agent').map(agentOf).filter(Boolean)).size > 1;
  // The workflow's own name roots every node path; a run that names only `extra.node` gets the agent's.
  const runPath = leaves.map((l) => stepExtra(l.step as AtifStep).node_path?.split('/')[0]).find(Boolean) ?? `${model.summary.agentName || 'root'}@1`;
  let lastAgent: { turn: number; agent: string; draft: Draft } | null = null;
  let agentRuns = 0;
  for (const row of leaves) {
    const step = row.step as AtifStep;
    const ex = stepExtra(step);
    let parent = root;
    if (lens.nodes) {
      // A step in no node (the user's request) sits under the workflow's run row.
      const path = ex.node_path || (ex.node ? `${runPath}/${ex.node}@${ex.node_run ?? 1}` : runPath);
      let key = '';
      path
        .split('/')
        .filter(Boolean)
        .forEach((seg, depth) => {
          key += `/${seg}`;
          const id = `n${key}`;
          parent = group(id, parent, () => {
            const g = blank(id, depth === 0 ? 'run' : 'node', baseName(seg));
            g.detail = /@(\d+)$/.exec(seg)?.[1] ?? '';
            return g;
          });
        });
      // A harness span inside a node draws its episodes under that node.
      const e = lens.episodes?.findIndex((s) => step.i >= s.start && step.i <= s.end) ?? -1;
      if (lens.episodes && e >= 0) parent = episodeGroup(parent, `${parent.id}/e${e + 1}`, e, lens.episodes[e]);
    } else {
      const turn = model.turnOf[step.i] ?? 0;
      const tn = model.turns[turn];
      parent = group(`t${turn + 1}`, parent, () => {
        const g = blank(`t${turn + 1}`, 'turn', captured(tn?.ask ?? '') || captured(tn?.promptLine ?? ''));
        g.line2 = captured(tn?.ended ?? '');
        return g;
      });
      const e = lens.episodes?.findIndex((s) => step.i >= s.start && step.i <= s.end) ?? -1;
      if (lens.episodes && e >= 0) {
        parent = episodeGroup(parent, `t${turn + 1}/e${e + 1}`, e, lens.episodes[e]);
      } else if (multiAgent && step.source === 'agent' && agentOf(step)) {
        const agent = agentOf(step) as string;
        if (!lastAgent || lastAgent.turn !== turn || lastAgent.agent !== agent) {
          const draft = blank(`a${++agentRuns}`, 'agent', agent);
          attach(parent, draft);
          lastAgent = { turn, agent, draft };
        }
        parent = lastAgent.draft;
      }
    }
    attach(parent, row);
  }

  // Flatten depth first.
  const drafts: Draft[] = [];
  const walk = (list: Draft[], depth: number) => {
    for (const r of list) {
      r.depth = depth;
      r.group = (kids.get(r.id)?.length ?? 0) > 0;
      drafts.push(r);
      walk(kids.get(r.id) ?? [], depth + 1);
    }
  };
  walk(kids.get('root') ?? [], 0);
  const rows: Row[] = drafts.map(({ tAbs: _a, dAbs: _b, ...row }) => row);
  const byId = new Map(rows.map((r) => [r.id, r]));

  // Aggregates up the parents; tokens and cost count once per ATIF step, on its first leaf.
  const agg = new Map<string, Agg>(rows.map((r) => [r.id, { tokens: 0, cost: 0, costRecorded: false, leaves: 0, steps: 0, a: Infinity, b: 0, errors: 0, tools: [], files: [], passed: 0, failed: 0, t0: Infinity, t1: 0, timed: 0 }]));
  const leafOfStep = new Map<number, Row>();
  for (const l of rows) if (l.step && !leafOfStep.has(l.step.i)) leafOfStep.set(l.step.i, l);
  const parentOf = (r: Row): Row | undefined => (r.parent ? byId.get(r.parent) : undefined);
  for (const l of rows.filter((r) => isLeafKind(r.kind))) {
    const step = l.step as AtifStep;
    const first = leafOfStep.get(step.i) === l;
    const tokens = first ? (model.series.prompt[step.i] ?? 0) + (model.series.completion[step.i] ?? 0) : 0;
    const cost = first ? (model.series.cost[step.i] ?? 0) : 0;
    const stepCostRecorded = first && (Boolean(step.metrics?.costRecorded) || cost > 0);
    for (let cur: Row | undefined = l; cur; cur = parentOf(cur)) {
      const g = agg.get(cur.id) as Agg;
      g.tokens += tokens;
      g.cost += cost;
      if (stepCostRecorded) g.costRecorded = true;
      g.leaves++;
      if (first) g.steps++;
      g.a = Math.min(g.a, l.n);
      g.b = Math.max(g.b, l.n);
      if (l.error) g.errors++;
      if (l.call && cur !== l && !g.tools.includes(l.call.name)) g.tools.push(l.call.name);
      if (first) for (const f of step.files) if (!g.files.includes(f)) g.files.push(f);
      if (l.tests) {
        g.passed += l.tests.passed;
        g.failed += l.tests.failed;
      }
      g.t0 = Math.min(g.t0, l.t);
      if (l.d !== null) {
        g.timed++;
        g.t1 = Math.max(g.t1, l.t + l.d);
      }
    }
  }
  for (const r of rows) {
    if (isLeafKind(r.kind)) continue;
    const g = agg.get(r.id) as Agg;
    r.t = g.t0;
    r.d = timed && g.timed ? g.t1 - g.t0 : null;
  }
  const last = rows.filter((r) => isLeafKind(r.kind)).at(-1);
  if (running) for (let cur = last; cur; cur = parentOf(cur)) cur.live = true;
  // Nodes that overlap a sibling in time ran in parallel.
  const nodes = rows.filter((r) => r.kind === 'node');
  for (const r of nodes) r.parallel = nodes.some((o) => o !== r && o.parent === r.parent && o.t < r.t + (r.d ?? 0) && r.t < o.t + (o.d ?? 0));

  // A group's time is an estimate when any step inside it is.
  for (const r of rows) if (isLeafKind(r.kind) && r.estimated && r.d !== null) for (let cur = parentOf(r); cur; cur = parentOf(cur)) cur.estimated = true;
  const leafRows = rows.filter((r) => isLeafKind(r.kind));
  return {
    model,
    rows,
    byId,
    leaves: leafRows,
    agg,
    total: timed ? leafRows.reduce((m, l) => Math.max(m, l.t + (l.d ?? 0)), 0) : 0,
    timed,
    errors: leafRows.filter((r) => r.error),
    warnings: leafRows.filter((r) => r.warning),
    problems: leafRows.filter((r) => r.error || r.warning),
    leafOfStep,
    running,
    multiAgent,
    preview: isPreviewRun(model),
    peak: chartTakeaway(model),
    workflow: !!lens.nodes,
  };
}

/** The prompt and tool results were never recorded (a Cloud Trace run): the view says so instead of showing empty tabs. */
export const isPreviewRun = (model: AtifModel): boolean => isObj(model.raw.extra) && Array.isArray(model.raw.extra.losses) && model.raw.extra.losses.includes('message_content');

export interface Preview {
  /** `older`: a 1.x document, read best effort. `cloud_trace`: built from spans, so no prompts or tool results. */
  kind: 'older' | 'cloud_trace';
  version: string;
}

/** Sources the hub folds into 2.0 itself: a 1.x document from one of them is a fallback, not an older producer. */
const FOLDED_SOURCES = ['bigquery', 'local'];

/**
 * What gets the format marker's note: a Cloud Trace document (it may have lost the prompts and tool results), or a 1.x document a hub
 * served from a producer that has no 2.0 (GCS, an extension's hook, Harbor), named by `extra.source`. A document with no
 * source was converted in the UI (Playground, local runtime sessions, an Eval case, samples) and is no one's old format.
 */
export function previewOf(model: AtifModel): Preview | null {
  const f = model.format ?? formatOf(model.raw);
  // A 1.x document the hub upgraded to 2.0 (GCS, an extension's hook) is still its producer's old format.
  if (f.kind === 'atif2') return f.sourceVersion && !(f.source && FOLDED_SOURCES.includes(f.source)) ? { kind: 'older', version: f.sourceVersion } : null;
  if (f.kind === 'cloud_trace') return { kind: 'cloud_trace', version: f.version };
  return f.source && !FOLDED_SOURCES.includes(f.source) ? { kind: 'older', version: f.version } : null;
}

export interface ReaderNote {
  text: string;
  /** The hub's own words, for a tooltip, when `text` is the short sentence. */
  detail?: string;
}

/**
 * The hub's notes on a read (truncation, a failed 2.0 build), quietly. A BigQuery or local read that fell back to 1.8
 * gets one plain sentence with the hub's words as its detail; a 2.0 document's notes show as written.
 */
export function readerNote(model: AtifModel): ReaderNote | null {
  const f = model.format ?? formatOf(model.raw);
  const all = isObj(model.raw.extra) && Array.isArray(model.raw.extra.reader_notes) ? model.raw.extra.reader_notes : [];
  const notes = all.filter((n): n is string => typeof n === 'string' && n !== '');
  if (!notes.length) return null;
  if (f.kind === 'atif2') return { text: notes.join(' ') };
  return f.kind === 'atif1' && f.source && FOLDED_SOURCES.includes(f.source) ? { text: TRAJ_FALLBACK_NOTE, detail: notes.join(' ') } : null;
}

/** The bundle the open trajectory is the root of, when the bundle holds more than the root (its header counts them all). */
export const rootBundleOf = (model: AtifModel): NonNullable<AtifModel['bundle']> | null =>
  model.bundle && model.bundle.trajectories.length > 1 && model.bundle.current === model.bundle.trajectories[0].id ? model.bundle : null;

/** Opens a trajectory of the bundle: a child from its parent call, or back up (`null` is the root, `replace` swaps the history entry). */
export type OpenTrajectory = (trajectoryId: string | null, replace?: boolean) => void;

/** The format pill's text: the run's ATIF version, or "Cloud Trace" for a document built from its spans. */
export function formatLabel(model: AtifModel): string {
  const f = model.format ?? formatOf(model.raw);
  const note = previewOf(model);
  return f.kind === 'cloud_trace' ? TRAJ_SOURCE_NAMES.cloud_trace : trajFormatTag((note?.kind === 'older' ? note : f).version);
}

/** The header's pill after the format marker: where the run was read from, unless the marker already says so. */
export const headerTags = (source: string | undefined, marker: string): string[] =>
  source && source !== marker ? [TRAJ_SOURCE.replace('{source}', source)] : [];

/** Ids from a row's parent up to the root. */
export function ancestorIds(t: Trajectory, id: string): string[] {
  const out: string[] = [];
  for (let cur = t.byId.get(id)?.parent; cur; cur = t.byId.get(cur)?.parent) out.push(cur);
  return out;
}

/** What a search matches in a row: its name, arguments, words, and tool result. */
export const rowHaystack = (row: Row): string => `${row.name} ${row.detail} ${row.line2} ${row.step?.message ?? ''} ${row.call?.result ?? ''}`.toLowerCase();

/** The turn row of the invocation a link names (`?run=<invocation id>`): the one whose steps carry it. */
export function turnRowForInvocation(model: AtifModel, invocationId: string | null | undefined): string | null {
  const step = invocationId ? model.steps.find((s) => stepExtra(s).invocation_id === invocationId) : undefined;
  return step ? `t${(model.turnOf[step.i] ?? 0) + 1}` : null;
}

/**
 * The row an old `?node=<span id>` link named, before rows had their own ids: the model row of the step whose span it
 * was (`extra.span.spanId` or `extra.span_id`), or the tool row whose result carries it (`extra.span_id`). Null when
 * nothing in the document names it.
 */
export function rowForSpanId(t: Trajectory, id: string): string | null {
  if (!id) return null;
  const { model } = t;
  for (const step of model.steps) {
    const x = step.extra;
    const own = (isObj(x?.span) && x.span.spanId === id) || x?.span_id === id;
    if (own) return t.leafOfStep.get(step.i)?.id ?? null;
    const raw = model.raw.steps[step.i];
    const results = isObj(raw) && isObj(raw.observation) && Array.isArray(raw.observation.results) ? raw.observation.results : [];
    const hit = results.find((r) => isObj(r) && isObj(r.extra) && r.extra.span_id === id);
    if (isObj(hit)) {
      const call = step.calls.find((c) => c.id === hit.source_call_id);
      return (call && t.leaves.find((l) => l.step === step && l.call === call)?.id) || t.leafOfStep.get(step.i)?.id || null;
    }
  }
  return null;
}

/** The number a step goes by on every screen: its ATIF step id (the leaf number is only a row's place in the list). */
export const stepNo = (row: Pick<Row, 'step' | 'n'>): number => row.step?.id ?? row.n;

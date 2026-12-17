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
 * The Traces contract: what Core, the 1P agent-type lenses and the platform extensions
 * agree on.
 *
 * - Core owns every pixel: the run page, KPI strip, context chart, scrubber, step panel,
 *   list, and the ATIF analysis (`atif/analyze.ts`).
 * - A lens (`TraceLens`, in-process TS, an archetype module's `operate.traces`) turns the ATIF
 *   model into its agent type's vocabulary. It never mentions a runtime.
 * - A platform contribution (`TracePlatformContribution`, from any installed extension: today
 *   AQuA, Agent Channels, AX Substrate) is data only: slots its manifest declares (`acc.traces`), each
 *   filled by a command it declares. It never mentions phases or nodes.
 *
 * Strict gating: a lens draws only what its module implements, for the agents whose nodes resolve
 * to that module; a platform item renders only for the agents the extension is installed for, and
 * only when its manifest declares it (`extensions/traceSlots.ts`, `registry.ts`). An item that resolves
 * to no value (null, an empty list) renders nothing: no empty section, no "N/A", no disabled
 * control.
 * Traces has no Approve or Deny: a gate is a read-only fact (`AtifGate`), and `ActionSpec` is a link.
 */
import type { CategoricalToken, VizTone } from '../../ui/shared/dataviz/viz.ts';
import type { AtifExtra, AtifModel, AtifRaw, AtifStep, StepKind } from './atifModel.ts';

/** A lens id: the id of the archetype module that contributes it (`archetypes/registry.ts`). */
type TraceLensId = string;

/* ATIF step extras: the keys the 1P fixtures write under `step.extra` (and `agent.extra`). */

/**
 * Per-span meta for lens resolution, at `step.extra.span`. A step without one inherits the run's
 * (`agent.extra.span`), then the agent's archetype. Lenses resolve per span, so a workflow's
 * harness node draws harness episodes inside its node segment.
 */
export interface AtifSpanMeta {
  /** The span's node kind (`harness`, `workflow`): an archetype module id, an open set. */
  archetype?: string;
  /** The agent or sub-agent that produced the span (`refund_agent` after a transfer). */
  agent?: string;
  /** Runtime driver for harness spans (for example `claude-code`, `antigravity`). */
  driver?: string;
  spanId?: string;
  parentSpanId?: string;
}

/** A human-in-the-loop gate, recorded as a fact. Who decided and where; never an action here. */
export interface AtifGate {
  status: 'waiting' | 'approved' | 'denied';
  /** The gated tool or node (`bash`, `issue_refund`). */
  tool: string;
  /** The gated command or request, one line (`git push origin hotfix/p99`). */
  command?: string;
  /** Pseudonymous id of whoever decided. */
  by?: string;
  /** Where they decided (`slack`, `playground`, `client`). */
  via?: string;
  /** Wait so far (waiting) or until the decision, in milliseconds. */
  waitedMs?: number;
}

/** A workflow route decision (the workflow module). */
interface AtifRoute {
  from: string;
  /** The route value the node returned: a node name, or a bool, int or list (`[a, b]` for a fan-out). */
  to: AtifRouteTo;
  reason?: string;
}

export type AtifRouteTo = string | number | boolean | readonly (string | number | boolean)[];

const isRouteScalar = (v: unknown): v is string | number | boolean => ['string', 'number', 'boolean'].includes(typeof v);

export const isAtifRouteTo = (v: unknown): v is AtifRouteTo =>
  isRouteScalar(v) || (Array.isArray(v) && v.every(isRouteScalar));

/** Parse a `flow@1/leaf@2` node path into its leaf node name and optional integer run number. */
export function parseNodePathLeaf(raw: unknown): { node: string; run?: number } | null {
  const path = typeof raw === 'string' ? raw.trim() : '';
  if (!path) return null;
  const segment = path.split('/').filter(Boolean).pop()?.trim();
  if (!segment) return null;
  const at = segment.lastIndexOf('@');
  if (at > 0) {
    const node = segment.slice(0, at).trim();
    if (!node) return null;
    const suffix = segment.slice(at + 1);
    return /^\d+$/.test(suffix) ? { node, run: Number(suffix) } : { node };
  }
  return { node: segment };
}

/** A route value as one line: a list joins with commas. */
export const routeToText = (to: AtifRouteTo): string => (Array.isArray(to) ? to.join(', ') : String(to));

/** An agent transfer (the LlmAgent module). */
export interface AtifTransfer {
  from: string;
  to: string;
}

/** `step.extra` as the 1P fixtures write it. Core reads `span` only; each lens owns the rest. */
export interface AtifStepExtra {
  span?: AtifSpanMeta;
  /** The workflow node this step runs in (the workflow module). */
  node?: string;
  /** The agent that authored the step (ATIF 2.0 `step.agent_name` or ATIF 1.x `step.extra.author`). */
  author?: string;
  /** `refund_workflow@1/billing@1`: each level's name, `@`, its run number. */
  node_path?: string;
  node_run?: number;
  /** The invocation (one user turn) the step belongs to. */
  invocation_id?: string;
  route?: AtifRoute;
  gate?: AtifGate;
  transfer?: AtifTransfer;
}

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);

/** The step's extras, typed. Untrusted input: fields of the wrong shape read as absent. */
export function stepExtra(step: Pick<AtifStep, 'extra'>): AtifStepExtra {
  const x: AtifExtra | null = step.extra;
  if (!x) return {};
  const out: AtifStepExtra = {};
  if (isObj(x.span)) out.span = x.span as AtifSpanMeta;
  if (typeof x.node === 'string') out.node = x.node;
  if (typeof x.author === 'string' && x.author) out.author = x.author;
  if (typeof x.node_path === 'string') out.node_path = x.node_path;
  if (typeof x.node_run === 'number') out.node_run = x.node_run;
  if (typeof x.invocation_id === 'string') out.invocation_id = x.invocation_id;
  if (isObj(x.route) && typeof x.route.from === 'string' && isAtifRouteTo(x.route.to)) {
    out.route = x.route as unknown as AtifRoute;
  }
  if (isObj(x.gate) && typeof x.gate.tool === 'string' && typeof x.gate.status === 'string') out.gate = x.gate as unknown as AtifGate;
  if (isObj(x.transfer) && typeof x.transfer.from === 'string' && typeof x.transfer.to === 'string') out.transfer = x.transfer as unknown as AtifTransfer;
  return out;
}

/** What the span helpers read: `AtifModel` fits. */
export interface SpanSource {
  agentExtra: AtifExtra | null;
  steps: readonly Pick<AtifStep, 'extra'>[];
}

/** The run's span meta (`agent.extra.span`), else the agent's archetype. */
export function runSpanMeta(model: Pick<SpanSource, 'agentExtra'>, fallbackArchetype?: string): AtifSpanMeta {
  const span = model.agentExtra && isObj(model.agentExtra.span) ? (model.agentExtra.span as AtifSpanMeta) : {};
  return span.archetype || !fallbackArchetype ? span : { ...span, archetype: fallbackArchetype };
}

/** Step `i`'s span meta: its own over the run's. */
export function spanMetaAt(model: SpanSource, i: number, fallbackArchetype?: string): AtifSpanMeta {
  const run = runSpanMeta(model, fallbackArchetype);
  const own = model.steps[i] ? stepExtra(model.steps[i]).span : undefined;
  return own ? { ...run, ...own } : run;
}

/* Runs */

/** Where a run came from: Core's sources, or a platform `TraceSourceSpec.id`. */
type TraceSourceId = 'fixture' | 'cloud_trace' | 'bigquery' | 'local_file' | 'playground' | (string & {});

/** A run as the list knows it, before (or without) loading its ATIF. */
export interface RunRef {
  app: string;
  /** ATIF `session_id`, or the trace id. */
  runId: string;
  source: TraceSourceId;
  env?: string;
  /** Epoch milliseconds. */
  startedAt?: number;
  /** Facts the source returned with the run (actor id, channel thread), by key. Platform-owned. */
  attrs?: Readonly<Record<string, string>>;
  /** What `TraceSourceSpec.load` returns for it; absent means `atif`. Else pass it to `ingestFor`. */
  format?: TraceIngestFormat;
}

/** An inclusive step range in `model.steps`. */
export interface StepRange {
  start: number;
  end: number;
}

/* Lens slots */

/**
 * One mark on the segment strip (and its band on the chart). The strip is one track: the root
 * lens's segments (the run's own archetype) over the whole run; another lens's segments that fall
 * inside a root segment draw as a thin inner track under it (a workflow node running a harness).
 */
export interface Segment extends StepRange {
  /** Lens vocabulary: `explore`, a node name, an agent name. */
  key: string;
  label: string;
  /**
   * Its preferred hue, a `VIZ_CATEGORICAL` key; null draws it in ink. Core allocates the final hues
   * across the run (`vizAllocateCategorical`, root lens first), so one hue never means two things.
   */
  token: CategoricalToken | null;
  /** `failed` draws in `VIZ_INK.bad` whatever the token (red is for failures only). */
  status?: 'success' | 'failed' | 'running' | 'waiting';
}

/** A one-line fact (`ACC_CARD_ROW`): label first, value at the end in muted ink. */
export interface FactRow {
  label: string;
  value: string;
  /** Opens in a new tab. */
  href?: string;
  /** A failure: the error mark leads the value and the value takes error ink. */
  tone?: 'bad';
}

/** A rail row; a row with a step selects it. */
export interface RailRow {
  label: string;
  value?: string;
  step?: number;
  /** 0 to 1: a bar behind the value (a tool's calls over the busiest tool's). */
  share?: number;
  /** A failure (an error step, a failed node): the mark turns bad, the words stay ink. */
  tone?: 'bad';
}

/** A run-level section in the step panel when no step is open. No rows: not drawn. */
export interface RailSection {
  id: string;
  /** Title, from copy.ts. */
  title: string;
  rows(model: AtifModel): RailRow[];
}

/** A KPI StatCard beside Core's (steps, tokens, cost, duration, errors). Null: not drawn. */
export interface KpiSpec {
  id: string;
  label: string;
  value(model: AtifModel): { figure: string; support?: string } | null;
}

/** Content Core draws in the step panel after the message and tool args and results. */
export type StepBlock =
  | { kind: 'facts'; title?: string; rows: FactRow[] }
  | { kind: 'code'; title: string; code: string; language?: string }
  | { kind: 'diff'; title: string; path: string; before: string; after: string }
  | { kind: 'markdown'; title?: string; text: string };

/** Adds blocks to the step panel for the steps it matches (an edit step's diff, a route decision). */
export interface StepRenderer {
  id: string;
  /** Its name where ACC lists what a lens draws (the Extensions page), from the module's copy; the id when absent. */
  label?: string;
  kinds: readonly StepKind[];
  matches?(step: AtifStep, model: AtifModel): boolean;
  blocks(step: AtifStep, model: AtifModel): StepBlock[];
}

/** A list-table column. Core's are Ask, Outcome, Steps, Duration, Cost, When. */
export interface ListColumn {
  id: string;
  label: string;
  align?: 'start' | 'end';
  /** Model is null when the run's ATIF is not loaded; null draws Core's empty-cell mark. */
  cell(run: RunRef, model: AtifModel | null): string | null;
}

/** A count filter in the list toolbar (`3 waiting for approval`). No matching runs: not drawn. */
export interface ListFilter {
  id: string;
  /** From copy.ts, with `{count}`. */
  label: string;
  test(run: RunRef, model: AtifModel | null): boolean;
}

/** An event on the run's time axis. Placed at `step`, else at the step nearest `at`. */
export interface TimelineMark {
  id: string;
  label: string;
  step?: number;
  /** Epoch milliseconds. */
  at?: number;
  /** The end of a span of time (suspended until), epoch milliseconds. */
  until?: number;
  /** The contributor's own vocabulary (`compaction`, `wake`, `message-in`). */
  kind?: string;
  /** The extension a platform mark comes from, named on hover (set by the host, not the contributor). */
  source?: string;
}

/** A lens's chart overlay or header fact, declared by id under `overlays`. */
export interface TraceOverlay {
  /** `compactions`, `approval-gates`. */
  id: string;
  /** Its name where ACC lists what a lens draws (the Extensions page), from the module's copy; the id when absent. */
  label?: string;
  marks?(model: AtifModel, scope?: readonly StepRange[]): TimelineMark[];
  /** The run's gate as a read-only fact; null when there is none. */
  gate?(model: AtifModel): AtifGate | null;
}

/** Formats a lens can turn into ATIF; `atif` needs no ingest. The fixtures use these ids. */
export type TraceIngestFormat = 'atif' | 'claude-jsonl' | 'adk-session' | 'agy-acp' | (string & {});

/** How a lens shapes the one trajectory view (the tree, the run band and the overview). */
export interface TraceTrajectory {
  /** Group each turn's steps into the root lens's segments (episodes), and draw the run band above the cards. */
  episodes?: boolean;
  /** One row per tool call, the agent's words on its second line, and no separate model-call row. */
  merged?: boolean;
  /** Group steps by `extra.node_path` (workflow nodes), and draw the node graph with its route decisions. */
  nodes?: boolean;
  /** Rail sections the one view leaves out, by full id (`<lens>:<section>`). */
  skipRail?: readonly string[];
  /** The test counts a step's tool results report, drawn on the row's second line. */
  tests?(step: AtifStep, model: AtifModel): { passed: number; failed: number } | null;
}

/** An agent-type lens (1P, in-process): the ATIF model in its archetype's words. */
export interface TraceLens {
  id: TraceLensId;
  /** Per span, so hybrids work: a workflow run's harness node resolves to the harness lens. */
  matches(span: AtifSpanMeta): boolean;
  /**
   * No scope: this is the run's root lens (`rootLens`); cover the whole run, including spans that
   * delegate to another lens. A scope (the steps whose span resolved to this lens inside another
   * lens's run): segments over those steps only.
   */
  segments?(model: AtifModel, scope?: readonly StepRange[]): Segment[];
  /** The lens reads tool arguments and results (tests, files, phases): a run opened from its outline shows none of its figures until every step is read. */
  needsContent?: boolean;
  /** Fixed vocabulary hues for the legend (harness phases). Dynamic keys set `Segment.token`. */
  palette: Readonly<Record<string, CategoricalToken>>;
  /** The legend's name for a segment key, from copy (`explore` → "Explore"); without it, the key as written. */
  segmentLabel?(key: string): string | undefined;
  /**
   * The run's kind for the header meta line (`Claude Code`, `Workflow`), from the run's span
   * (`runSpanMeta`); null: no label. Part of the lens itself: shown whenever `lens` is declared.
   */
  runLabel?(span: AtifSpanMeta, model: AtifModel): string | null;
  railSections?: RailSection[];
  kpis?: KpiSpec[];
  stepRenderers?: StepRenderer[];
  overlays?: TraceOverlay[];
  trajectory?: TraceTrajectory;
  listColumns?: ListColumn[];
  listFilters?: ListFilter[];
  /** Drivers to ATIF, by format (`claude-jsonl`, `adk-session`, `agy-acp`); raw is the file's text. */
  ingest?: Readonly<Partial<Record<TraceIngestFormat, (raw: string) => AtifRaw>>>;
}

/* Platform slots: each ships only with two real consumers, one of them not Substrate (plan 2c). */

/** Where runs come from (actor trajectory store, sandbox bucket, Phoenix project). */
export interface TraceSourceSpec {
  id: string;
  label: string;
  list(app: string, env?: string): Promise<RunRef[]>;
  /** The run's document in `run.format` (ATIF when absent): text, or parsed ATIF. */
  load(run: RunRef): Promise<unknown>;
}

/** "What went wrong" across runs. */
export interface Pattern {
  id: string;
  label: string;
  count: number;
  runIds: string[];
  detail?: string;
}

/** A per-step mark (a judge score). */
export interface Badge {
  label: string;
  tone?: VizTone;
}

/** A tonal header action. Links only: Traces has no Approve or Deny and no mutating action. */
export interface ActionSpec {
  id: string;
  label: string;
  icon?: string;
  /** Null: not drawn for this run. */
  href(run: RunRef): string | null;
}

/**
 * A platform extension's contribution (any extension): data only, ACC renders it. Built from the manifest's
 * `acc.traces` slots (`extensions/traceSlots.ts`), each answered by a command the extension declares.
 */
export interface TracePlatformContribution {
  traceSource?: TraceSourceSpec;
  /** Loads what the list's columns and filters (and the run's actions) read for these runs; awaited before they draw. */
  prepare?: (runs: readonly RunRef[]) => Promise<void>;
  timelineMarks?: (run: RunRef) => Promise<TimelineMark[]>;
  /** Header meta plus one rail section. */
  runFacts?: (run: RunRef) => Promise<FactRow[]>;
  listColumns?: ListColumn[];
  listFilters?: ListFilter[];
  patternProvider?: (runs: RunRef[]) => Promise<Pattern[]>;
  stepBadges?: (run: RunRef) => Promise<Record<number, Badge>>;
  actions?: ActionSpec[];
}


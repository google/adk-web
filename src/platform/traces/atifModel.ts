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

// Types for the ATIF analyzer, ported from Substrate's trajectory viewer (atif.js).
//
// ATIF-v1.8: {schema_version, session_id, agent{name, version, model_name}, steps[{step_id,
// timestamp, source user|agent|system, message, reasoning_content?, model_name?, tool_calls?
// [{tool_call_id, function_name, arguments}], observation?{results[{source_call_id, content,
// extra?}]}, metrics?{prompt_tokens, completion_tokens, cached_tokens, cost_usd, extra?}}],
// final_metrics}. `message` and a result's `content` are a string or a list of content parts
// ({type: text, text} | {type: image|audio, source{media_type, path, duration_sec?}}).
// Readers accept ATIF-v1.0 to v1.8 alike: v1.8 only adds the `audio` part.
//
// These types are true for every agent; AtifModel is what analyze() returns. The harness
// module's phases and episodes (its `traces/model.ts`) build on them; the core
// analyzer never produces those.

/**
 * A parsed ATIF document: a JSON object with a steps list. Nothing inside is checked (a step may
 * be null, `agent` may be a string), so read the normalized AtifStep and AtifModel fields, not
 * these.
 */
export interface AtifRaw {
  [key: string]: unknown;
  schema_version?: unknown;
  session_id?: unknown;
  agent?: unknown;
  steps: unknown[];
  final_metrics?: unknown;
  extra?: unknown;
}

/** A document as the hub or a file gives it: ATIF 1.x, or a 2.0 Trajectory or TrajectoryBundle. `analyze()` reads it. */
export type AtifDocument = Record<string, unknown>;

/** A JSON object's fields, checked to be an object and nothing more. */
export type AtifExtra = Record<string, unknown>;

export type ParseResult = { ok: true; raw: AtifRaw; bundle?: AtifBundle; native?: AtifModel['native'] } | { ok: false; error: string };

export type StepSource = 'user' | 'agent' | 'system';

/** A compaction summary posted as a user message is a `system` step. */
export type StepKind = 'user' | 'agent' | 'thinking' | 'tool' | 'system';

/** What a tool does, from the ACP kind when given, else its name. */
export type ToolKind = 'explore' | 'edit' | 'run' | 'neutral' | 'other';

export interface AtifToolCall {
  id: string;
  name: string;
  args: unknown;
  argsText: string;
  /** The result's content as text, or null when no result came back. */
  result: string | null;
  error: boolean;
  /** File paths in the arguments (directories are left out). */
  files: string[];
  kind: ToolKind;
}

export interface StepMetrics {
  prompt: number;
  completion: number;
  cached: number;
  cost: number;
  /** True when the step's metrics recorded a finite non-negative `cost_usd`. */
  costRecorded: boolean;
  /** `turn` when the metrics cover every model call since the turn started. */
  scope: 'step' | 'turn';
  /** Optional cost source tag from `metrics.extra.cost_source`. */
  costSource?: string;
}

export interface AtifPricingMetadata {
  source?: string;
  snapshotDate?: string;
  assumptions?: string;
  skus?: string[];
  fallback?: boolean;
}

/**
 * How the reader took `schema_version`:
 * `current` for ATIF-v1.0 to ATIF-v1.8, `newer_minor` for a later v1 minor (read best effort),
 * `legacy` for a document with no version. Any other version is rejected by `parseAtif`.
 */
export type AtifVersionStatus = 'current' | 'newer_minor' | 'legacy';

/**
 * A content part that is not text: an `image` (v1.6), an `audio` clip (v1.8), or a type this
 * reader does not know. The viewer never plays or fetches it; the text it reads in place of the
 * part is a labelled placeholder that names the type and the file.
 */
export interface AtifMediaPart {
  type: string;
  /** `audio/wav`, `image/png`; empty when the part names none. */
  mediaType: string;
  /** The file the part points at (relative to the trajectory); empty when it names none. */
  path: string;
  durationSec: number | null;
  /** In the step's message, or in a tool result. */
  in: 'message' | 'result';
}

export interface AtifStep {
  /** Index into raw.steps (and into every TokenSeries array). */
  i: number;
  id: number;
  source: StepSource;
  kind: StepKind;
  /** Epoch milliseconds, or null without a valid timestamp. */
  ts: number | null;
  message: string;
  reasoning: string;
  model: string;
  calls: AtifToolCall[];
  error: boolean;
  files: string[];
  metrics: StepMetrics | null;
  compaction: boolean;
  /** Characters the step adds to the context window. */
  chars: number;
  /** Characters the model wrote (message, reasoning, tool arguments). */
  outChars: number;
  /** The raw step's `extra` when it is an object (per-span meta sits at `extra.span`). */
  extra: AtifExtra | null;
  /** Non-text content parts in the message and tool results, in order; absent when there are none. */
  media?: AtifMediaPart[];
}

/** Per-step series, one entry per step. Level arrays hold SeriesLevel values. */
export interface TokenSeries {
  /** Tokens in the context window after the step. */
  context: Float64Array;
  ctxLevel: Uint8Array;
  prompt: Float64Array;
  completion: Float64Array;
  cached: Float64Array;
  cost: Float64Array;
  tokLevel: Uint8Array;
  cumTokens: Float64Array;
  cumCost: Float64Array;
  peak: number;
  /** Window text (tokens) before the step since the last compaction. */
  textBefore: Float64Array;
}

export interface Compaction {
  i: number;
  before: number;
  after: number;
  /** True when found from a measured drop, false when from a summary marker. */
  measured: boolean;
}

/** One per user turn (steps before the first user step form turn 1). */
export interface AtifTurn {
  n: number;
  start: number;
  end: number;
  prompt: string;
  promptLine: string;
  /** The prompt's first sentence, without a nod such as "Plan looks good." */
  ask: string;
  /** The agent's last message in the turn, one line. */
  ended: string;
  tokens: number;
  cost: number;
  errors: number;
  startTs: number | null;
  endTs: number | null;
  /** The last turn of a run without a closing reply. */
  running: boolean;
}

export interface ToolStat {
  name: string;
  calls: number;
  errors: number;
}

export interface AtifSummary {
  steps: number;
  tokens: number;
  prompt: number;
  completion: number;
  cached: number;
  cachedShare: number | null;
  measured: boolean;
  estimatedTokens: number;
  calls: number;
  cost: number;
  estimatedCost: number;
  /** True when any step or `final_metrics` recorded a finite non-negative cost. */
  hasCost: boolean;
  /** Pricing provenance from `final_metrics.extra.pricing` (or 2.0 `final_metrics.extensions["com.google.adk"].pricing`). */
  pricing?: AtifPricingMetadata;
  start: number | null;
  end: number | null;
  duration: number;
  agentName: string;
  agentVersion: string;
  model: string;
  sessionId: string;
  schema: string;
  peak: number;
}

export interface DownsampleBucket {
  i0: number;
  i1: number;
  max: number;
  min: number;
  last: number;
}

/** analyze() output: the universal analysis every lens reads. */
export interface AtifModel {
  raw: AtifRaw;
  steps: AtifStep[];
  series: TokenSeries;
  compactions: Compaction[];
  turns: AtifTurn[];
  /** Turn index (0-based) per step. */
  turnOf: Int32Array;
  tools: ToolStat[];
  /** Step indices with a failed tool result. */
  errors: number[];
  summary: AtifSummary;
  /** The raw `agent.extra` when both are objects. */
  agentExtra: AtifExtra | null;
  /** How `schema_version` was read; absent on models built by hand (read as `current`). */
  version?: AtifVersionStatus;
  /** What the document is; absent on models built by hand (read as `atif1`). */
  format?: AtifFormat;
  /** The document as it was written, for a 2.0 input (whose `raw` is the 1.8-shaped reading): the whole Trajectory or bundle, and the open trajectory's own steps, index for index with `steps`. */
  native?: { document: AtifDocument; steps: unknown[] };
  /** Set when the document is a bundle (2.0): the open trajectory and its links. */
  bundle?: AtifBundle;
  /**
   * Set when the document is a run's outline with some steps filled in (#672): `doc` is that document, `loaded` the ids of
   * the steps that hold their full content. The other steps carry only what the outline has: no tool arguments or
   * results, the message only when the preview held it. Absent for a whole document.
   */
  partial?: { doc: AtifDocument; loaded: ReadonlySet<number> };
}

/**
 * What the document is, for the header's version note: `atif2` (read natively), `atif1` (an older format, read as a
 * preview) or `cloud_trace` (a 1.x document built from spans, which never held prompts or tool results).
 */
type AtifFormatKind = 'atif2' | 'atif1' | 'cloud_trace';
export interface AtifFormat {
  kind: AtifFormatKind;
  /** The document's `schema_version` as written ('' for a versionless file). */
  version: string;
  /** `extra.source` of a 1.x document: who produced it (`bigquery`, `local`, `gcs`, `cloud_trace`, an extension). Absent on a document converted in the UI. */
  source?: string;
  /** `schema_version` an upgraded 1.x document was written in (`extensions["com.google.agents-cli"].source_version`, 2.0 only): the producer has no 2.0. */
  sourceVersion?: string;
}

/** A child trajectory of the open one: where an AgentTool call leads. */
export interface AtifChildRef {
  trajectoryId: string;
  agentName: string;
}

export interface AtifBundleEntry {
  id: string;
  agentName: string;
  /** First user prompt line of this trajectory, used for breadcrumb parent labels. */
  ask?: string;
  /** The trajectory it came from (a subagent, retry or fork), or null for the root. */
  parent: string | null;
  /** `subagent`, `retry`, ...; empty for the root. */
  reason: string;
  steps: number;
}

/** The trajectory that is open inside a TrajectoryBundle, and how it links to the others. */
export interface AtifBundle {
  /** The open trajectory's id. */
  current: string;
  trajectories: AtifBundleEntry[];
  /** Children of the open trajectory by the parent action (tool call) id that spawned them. A Map: an action id is the producer's string. */
  children: Map<string, AtifChildRef>;
  /** The whole bundle's tokens and cost (native steps only, as RFC 0004 sums them), for the root's header. */
  totals: { tokens: number; cost: number };
  /** The parent action the open trajectory was spawned from; null for the root. */
  parent: { trajectoryId: string; actionId: string; agentName: string; ask?: string } | null;
}

export type AnalyzeResult = { ok: true; model: AtifModel } | { ok: false; error: string };

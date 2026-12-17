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

// ATIF analyzer: pure functions, no DOM, safe on untrusted input. A faithful port of the
// universal half of Substrate's trajectory viewer model (atif.js); the harness half (phases,
// episodes, hot files, test runs) lives in the harness module (its `traces/episodes.ts`),
// which imports from here and never the other way round.
//
//   analyze(input)            parse + every derived view below; {ok, error} or {ok, model}.
//   parseAtif(input, opts)    string or object -> {ok: true, raw} | {ok: false, error}. Never throws.
//                             Reads ATIF-v2.0 (a Trajectory or a TrajectoryBundle, `atif2.ts`) into the same
//                             1.8-shaped raw; opts.trajectory opens a bundle's child. Reads ATIF-v1.x (`atifVersionStatus`); rejects
//                             other versions with the version shown.
//   normalizeSteps(rawSteps)  -> AtifStep[] with kinds, tool calls, errors, files and metrics.
//                             Content-part messages and results read as their text, with image,
//                             audio and unknown parts as labelled placeholders (`step.media`).
//   tokenSeries(steps, raw)   per step: context (tokens in the window after the step), ctxLevel
//                             (2 measured, 1 calibrated from turn metrics, 0 estimated), prompt,
//                             completion, cached, cost, tokLevel, and cumulative tokens and cost.
//                             Text counts 4 chars per token; turn metrics (extra.usage_scope "turn")
//                             calibrate the hidden system prefix and are spread over the turn's calls.
//   compactions(steps, series) steps where the context was compacted, with before/after.
//   turns(steps, series)      one per user turn: prompt, ask, what the agent ended with, totals.
//   oneLine(text, max)        the first line of prose in Markdown, without headings or fences.
//   toolStats(steps)          [{name, calls, errors}] by calls.
//   errorSteps(steps)         step indices with a failed tool result.
//   search(steps, query)      step indices whose text matches, case-insensitive.
//   downsample(values, from, to, buckets)  [{i0, i1, max, min, last}] at most `buckets` long.
//   summarize(model)          header numbers: steps, tokens, cached share, cost, duration. Tokens are
//                             prompt + completion summed over the steps' metrics; final_metrics only
//                             when no step has metrics.
//   fmtTokens(n)              "229M", "12.4k".
import type {
  AnalyzeResult,
  AtifDocument,
  AtifFormat,
  AtifMediaPart,
  AtifModel,
  AtifPricingMetadata,
  AtifRaw,
  AtifStep,
  AtifSummary,
  AtifToolCall,
  AtifTurn,
  AtifVersionStatus,
  Compaction,
  DownsampleBucket,
  ParseResult,
  StepKind,
  StepMetrics,
  StepSource,
  TokenSeries,
  ToolKind,
  ToolStat,
} from '../../../platform/traces/atifModel.ts';
import { atif2ToRaw, isAtif2Version } from './atif2.ts';
import { CHARS_KEY, loadedIds } from './outlineDoc.ts';
import {
  TRACES_ATIF_EMPTY_FILE,
  TRACES_ATIF_NO_SCHEMA_OR_STEPS,
  TRACES_ATIF_NO_SOURCE,
  TRACES_ATIF_NO_STEPS,
  TRACES_ATIF_NOT_OBJECT,
  tracesAtifMediaPart,
  tracesAtifNoStepsList,
  tracesAtifNotJson,
  tracesAtifTooManySteps,
  tracesAtifUnsupportedVersion,
  tracesAtifWrongSchema,
} from '../../../copy.ts';

export const CHARS_PER_TOKEN = 4;
// Claude Code's summary after a compaction and the /compact command; other harnesses' words.
const COMPACT_TEXT =
  /^\s*(this session is being continued from a previous conversation|<command-name>\/compact|\/compact\b|context (was )?compacted|conversation (was )?compacted|compacted conversation)/i;
// A measured context that falls below this share of the one before is a compaction.
const COMPACT_DROP = 0.6;
const MAX_STEPS = 200000;

type Obj = Record<string, unknown>;

export const isObj = (v: unknown): v is Obj =>
  v !== null && typeof v === 'object' && !Array.isArray(v);
export const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const optCost = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null;
const num = (v: unknown): number =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0;
const tokensOf = (chars: number): number => Math.ceil(chars / CHARS_PER_TOKEN);

function safeJson(value: unknown): string {
  if (value === undefined) return '';
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value, null, 2) || '';
  } catch {
    return String(value);
  }
}

/* Parse */

/** The newest ATIF minor this reader knows field by field (Harbor's default, ATIF-v1.8). */
const ATIF_KNOWN_MINOR = 8;
/** ATIF-v2.0 (RFC 0004, a draft): the only 2.x minor this reader knows. */
const ATIF2_KNOWN_MINOR = 0;

/**
 * The reader rule: `ATIF-v1.<n>` is read, as `current` up to the known minor and as
 * `newer_minor` past it; no version reads as `legacy`; anything else (another major, a malformed
 * string) is null, which `parseAtif` rejects with the version shown. v1.7 and v1.8 differ only by
 * the `audio` content part, so nothing else branches on the minor.
 */
export function atifVersionStatus(version: unknown): AtifVersionStatus | null {
  const v = str(version);
  if (!v) return 'legacy';
  const m = /^ATIF-v([12])\.(\d+)$/.exec(v);
  if (!m) return null;
  return Number(m[2]) > (m[1] === '1' ? ATIF_KNOWN_MINOR : ATIF2_KNOWN_MINOR) ? 'newer_minor' : 'current';
}

/** `trajectory` opens one trajectory of a 2.0 bundle (default: the root); it is ignored for any other document. */
export interface ParseOptions {
  trajectory?: string;
}

export function parseAtif(input: unknown, opts: ParseOptions = {}): ParseResult {
  let raw: unknown = input;
  if (typeof input === 'string') {
    if (!input.trim()) return { ok: false, error: TRACES_ATIF_EMPTY_FILE };
    try {
      raw = JSON.parse(input);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return { ok: false, error: tracesAtifNotJson((message || String(err)).slice(0, 160)) };
    }
  }
  if (!isObj(raw)) return { ok: false, error: TRACES_ATIF_NOT_OBJECT };
  const version = str(raw.schema_version);
  if (isAtif2Version(version)) {
    if (atifVersionStatus(version) === null) return { ok: false, error: tracesAtifUnsupportedVersion(version.slice(0, 40)) };
    const v2 = atif2ToRaw(raw, opts.trajectory);
    if (v2.ok === false) return v2;
    if (v2.raw.steps.length > MAX_STEPS) return { ok: false, error: tracesAtifTooManySteps(v2.raw.steps.length, MAX_STEPS) };
    return v2;
  }
  const steps = raw.steps;
  if (!Array.isArray(steps)) {
    return {
      ok: false,
      error: version ? tracesAtifNoStepsList(version.slice(0, 40)) : TRACES_ATIF_NO_SCHEMA_OR_STEPS,
    };
  }
  if (version && !/^ATIF/i.test(version)) {
    return { ok: false, error: tracesAtifWrongSchema(version.slice(0, 40)) };
  }
  if (version && atifVersionStatus(version) === null) {
    return { ok: false, error: tracesAtifUnsupportedVersion(version.slice(0, 40)) };
  }
  if (!version && !steps.some((s) => isObj(s) && typeof s.source === 'string')) {
    return { ok: false, error: TRACES_ATIF_NO_SOURCE };
  }
  if (steps.length > MAX_STEPS) {
    return { ok: false, error: tracesAtifTooManySteps(steps.length, MAX_STEPS) };
  }
  return { ok: true, raw: raw as AtifRaw };
}

/* Steps */

// Tool kinds decide how a result's text is read for errors (file contents never count), so
// they stay with the step model; the harness lens builds its phases on top of them.
const EXPLORE_TOOLS =
  /^(read|grep|glob|ls|list|find|search|view|cat|fetch|webfetch|websearch|web_fetch|web_search|read_file|view_file|list_dir|list_directory|codebase_search|file_search|grep_search|notebookread)/i;
const EDIT_TOOLS =
  /^(edit|multiedit|write|create|replace|str_replace|apply_patch|patch|notebookedit|delete|move|rename|insert|write_file|edit_file|create_file|replace_file_content)/i;
const NEUTRAL_TOOLS = /^(todowrite|todoread|task|think|exitplanmode|update_plan)/i;
const RUN_TOOLS =
  /^(bash|shell|run|exec|execute|command|terminal|run_command|run_terminal_cmd|command_execution|powershell)/i;
const ACP_KINDS: Record<string, ToolKind> = {
  read: 'explore',
  search: 'explore',
  fetch: 'explore',
  edit: 'edit',
  delete: 'edit',
  move: 'edit',
  execute: 'run',
  think: 'neutral',
  other: 'neutral',
};
const FILE_KEYS = [
  'file_path',
  'path',
  'filePath',
  'notebook_path',
  'target_file',
  'file',
  'filename',
  'absolute_path',
  'TargetFile',
  'AbsolutePath',
];
const ERROR_TEXT =
  /^\s*(<tool_use_error>|error[:\s]|exit code [1-9]|exited with code [1-9]|command failed|traceback \(most recent call last\)|fatal:|permission denied|no such file)/i;
const ERROR_TAIL =
  /(\b\d+ failed\b|\bexit status [1-9]\d*\s*$|\bFAILED\b|\bBUILD FAILED\b|^error(\[\w+\])?:)/im;

function callKind(name: string, extra: unknown): ToolKind {
  const acp = isObj(extra) ? str(extra.kind) : '';
  if (acp && Object.hasOwn(ACP_KINDS, acp)) return ACP_KINDS[acp];
  const n = name.replace(/^mcp__\w+__/, '');
  if (NEUTRAL_TOOLS.test(n)) return 'neutral';
  if (EDIT_TOOLS.test(n)) return 'edit';
  if (EXPLORE_TOOLS.test(n)) return 'explore';
  if (RUN_TOOLS.test(n)) return 'run';
  return 'other';
}

function filesOf(args: unknown): string[] {
  if (!isObj(args)) return [];
  const out: string[] = [];
  for (const key of FILE_KEYS) {
    const v = args[key];
    if (typeof v === 'string' && v.length < 400) out.push(v);
  }
  if (Array.isArray(args.paths)) {
    for (const v of args.paths.slice(0, 20) as unknown[]) {
      if (typeof v === 'string' && v.length < 400) out.push(v);
    }
  }
  // A directory (a search root) isn't a file: keep names with an extension or well-known names.
  return out.filter(
    (p) =>
      /\.[A-Za-z0-9]{1,8}$/.test(p) ||
      /(^|\/)(Makefile|Dockerfile|Justfile|BUILD|WORKSPACE|go\.mod|LICENSE)$/.test(p),
  );
}

/**
 * A list of ATIF content parts (`[{type: 'text', text}, {type: 'audio', source}]`): every item an
 * object with a string `type`. Any other array is plain JSON and reads as JSON text.
 */
const isContentParts = (v: unknown): v is Obj[] =>
  Array.isArray(v) && v.length > 0 && v.every((p) => isObj(p) && typeof p.type === 'string');

/** A non-text part as a reference; never fetched or played. */
function mediaPart(p: Obj, where: AtifMediaPart['in']): AtifMediaPart {
  const source = isObj(p.source) ? p.source : {};
  const duration = source.duration_sec;
  return {
    type: str(p.type).slice(0, 40),
    mediaType: str(source.media_type).slice(0, 80),
    path: str(source.path).slice(0, 400),
    durationSec: typeof duration === 'number' && Number.isFinite(duration) && duration >= 0 ? duration : null,
    in: where,
  };
}

/**
 * A message or result as text: a string as it is; content parts as their text, with each image,
 * audio or unknown part read as a labelled placeholder (`tracesAtifMediaPart`) and collected into
 * `media` when given; anything else as JSON.
 */
function partsText(value: unknown, where: AtifMediaPart['in'], media?: AtifMediaPart[]): string {
  if (typeof value === 'string') return value;
  if (value === undefined || value === null) return '';
  if (!isContentParts(value)) return safeJson(value);
  return value
    .map((p) => {
      if (p.type === 'text') return str(p.text);
      const part = mediaPart(p, where);
      media?.push(part);
      return tracesAtifMediaPart(part);
    })
    .filter(Boolean)
    .join('\n\n');
}

const PY_ESCAPES: Record<string, string> = { n: '\n', t: '\t', r: '\r', '\\': '\\', "'": "'", '"': '"' };
const PY_SINGLE_KEY = /^\{\s*'(?:content|output)'\s*:\s*(?:'((?:[^'\\]|\\.)*)\\?(?:'\s*\})?|"((?:[^"\\]|\\.)*)\\?(?:"\s*\})?)$/s;

/** A tool result that is a Python repr of one `content` or `output` string (the agent event log, cut short when long): the string, escapes read. */
function unwrapRepr(text: string): string {
  const m = PY_SINGLE_KEY.exec(text.trim());
  const body = m?.[1] ?? m?.[2];
  return body === undefined
    ? text
    : body.replace(/\\(?:x([0-9a-fA-F]{2})|u([0-9a-fA-F]{4})|(.))/gs, (all, x?: string, u?: string, c?: string) =>
        x || u ? String.fromCharCode(parseInt((x ?? u)!, 16)) : (PY_ESCAPES[c ?? ''] ?? all),
      );
}

const contentText = (r: Obj): string => {
  const text = partsText(r.content, 'result');
  return typeof r.content === 'string' ? unwrapRepr(text) : text;
};

function resultError(result: Obj | undefined, kind: ToolKind): boolean {
  if (!isObj(result)) return false;
  const extra = isObj(result.extra) ? result.extra : {};
  if (extra.is_error === true || str(extra.status) === 'failed' || extra.error === true) return true;
  if (kind === 'explore') return false; // File contents may say anything.
  const text = contentText(result);
  if (ERROR_TEXT.test(text.slice(0, 300))) return true;
  return kind === 'run' && ERROR_TAIL.test(text.slice(-600));
}

/** The shell command a run tool was given, whatever the harness calls the argument. */
export function commandOf(args: unknown): string {
  if (!isObj(args)) return '';
  return (
    str(args.command) ||
    str(args.cmd) ||
    str(args.CommandLine) ||
    (Array.isArray(args.command) ? args.command.join(' ') : '')
  );
}

const SOURCES: readonly StepSource[] = ['user', 'agent', 'system'];

export function normalizeSteps(rawSteps: unknown): AtifStep[] {
  const list: unknown[] = Array.isArray(rawSteps) ? rawSteps : [];
  const steps: AtifStep[] = [];
  for (let i = 0; i < list.length; i++) {
    const item = list[i];
    const s: Obj = isObj(item) ? item : {};
    const source: StepSource = SOURCES.includes(s.source as StepSource)
      ? (s.source as StepSource)
      : 'agent';
    const media: AtifMediaPart[] = [];
    const message = partsText(s.message, 'message', media);
    const reasoning = str(s.reasoning_content);
    const observation = s.observation;
    const results: Obj[] =
      isObj(observation) && Array.isArray(observation.results)
        ? (observation.results as unknown[]).filter(isObj)
        : [];
    for (const r of results) partsText(r.content, 'result', media);
    const rawCalls: Obj[] = Array.isArray(s.tool_calls)
      ? (s.tool_calls as unknown[]).filter(isObj)
      : [];
    let chars = message.length + reasoning.length;
    let outChars = chars;
    const used = new Set<number>();
    const calls = rawCalls.map((c, k): AtifToolCall => {
      const id = str(c.tool_call_id) || `call-${i}-${k}`;
      const name = (str(c.function_name) || 'tool').slice(0, 80);
      const args: unknown = c.arguments === undefined ? {} : c.arguments;
      const argsText = safeJson(args);
      let result = results.find((r) => r.source_call_id === id);
      // Results without a matching id pair up in order (never stealing keyed results or synthetic observations).
      if (!result) {
        result = results.find(
          (r, j) =>
            !used.has(j) &&
            !str(r.source_call_id) &&
            !(isObj(r.extra) && r.extra.synthetic_observation === true),
        );
      }
      if (result) used.add(results.indexOf(result));
      const content = result ? contentText(result) : null;
      const kind = callKind(name, c.extra);
      chars += argsText.length + (content ? content.length : 0);
      outChars += argsText.length;
      return {
        id,
        name,
        args,
        argsText,
        result: content,
        error: resultError(result, kind),
        files: filesOf(args),
        kind,
      };
    });
    for (let j = 0; j < results.length; j++) {
      if (!used.has(j)) chars += contentText(results[j]).length;
    }
    // A step of an outline has no text: the sizes it weighs come with the row (`acc_chars`).
    const weigh = isObj(s.extra) && isObj(s.extra[CHARS_KEY]) ? s.extra[CHARS_KEY] : null;
    if (weigh && Number.isFinite(weigh.chars) && Number.isFinite(weigh.out)) {
      chars = Math.max(chars, Number(weigh.chars));
      outChars = Math.max(outChars, Number(weigh.out));
    }
    const compaction = source !== 'agent' && COMPACT_TEXT.test(message.slice(0, 200));
    let kind: StepKind;
    if (source === 'user') kind = compaction ? 'system' : 'user';
    else if (source === 'system') kind = 'system';
    else if (message.trim()) kind = 'agent';
    else if (calls.length) kind = 'tool';
    else kind = 'thinking';
    const m = isObj(s.metrics) ? s.metrics : null;
    const extra = m && isObj(m.extra) ? m.extra : {};
    const rawCost = m ? optCost(m.cost_usd) : null;
    const costSource = str(extra.cost_source);
    const metrics: StepMetrics | null = m
      ? {
          prompt: num(m.prompt_tokens),
          completion: num(m.completion_tokens),
          cached: num(m.cached_tokens),
          cost: rawCost ?? 0,
          costRecorded: rawCost !== null,
          scope: str(extra.usage_scope) === 'turn' ? 'turn' : 'step',
          ...(costSource ? { costSource } : {}),
        }
      : null;
    const ts = Date.parse(str(s.timestamp));
    steps.push({
      i,
      id: typeof s.step_id === 'number' && Number.isInteger(s.step_id) ? s.step_id : i + 1,
      source,
      kind,
      ts: Number.isFinite(ts) ? ts : null,
      message,
      reasoning,
      model: str(s.model_name).slice(0, 100),
      calls,
      error: calls.some((c) => c.error),
      files: [...new Set(calls.flatMap((c) => c.files))],
      metrics,
      compaction,
      chars,
      outChars,
      extra: isObj(s.extra) ? s.extra : null,
      ...(media.length ? { media } : {}),
    });
  }
  return steps;
}

/** Whether any agent step identifies itself as a model call via a model name or metrics. */
export function hasModelStepSignal(steps: readonly AtifStep[]): boolean {
  return steps.some((s) => s.source === 'agent' && Boolean(s.metrics || s.model));
}

/**
 * Whether an ATIF step represents a real LLM call rather than a user/system step or a non-model
 * agent step (e.g. a deterministic router node or an echoed response). When no step carries a
 * model name or metrics, every agent step counts so unmetered fixtures keep working.
 */
export function isModelStep(step: AtifStep, hasModelSignal: boolean): boolean {
  if (step.source !== 'agent') return false;
  if (!hasModelSignal) return true;
  if (step.metrics || step.model || step.calls.length || step.reasoning) return true;
  const ex = step.extra;
  return Boolean(
    ex &&
      (isObj(ex.request) ||
        typeof ex.error === 'string' ||
        ex.stop_reason === 'max_tokens' ||
        ex.stop_reason === 'safety' ||
        ex.stop_reason === 'error'),
  );
}

/* Tokens */

export function tokenSeries(steps: AtifStep[], raw?: unknown): TokenSeries {
  const n = steps.length;
  const textBefore = new Float64Array(n); // window text before the step since the last compaction
  const context = new Float64Array(n);
  const ctxLevel = new Uint8Array(n);
  const prompt = new Float64Array(n);
  const completion = new Float64Array(n);
  const cached = new Float64Array(n);
  const cost = new Float64Array(n);
  const tokLevel = new Uint8Array(n);
  const cumTokens = new Float64Array(n);
  const cumCost = new Float64Array(n);
  let acc = 0;
  for (let i = 0; i < n; i++) {
    if (steps[i].compaction) acc = 0;
    textBefore[i] = acc;
    acc += tokensOf(steps[i].chars);
  }
  const textAfter = (i: number): number => textBefore[i] + tokensOf(steps[i].chars);
  const hasModelSignal = hasModelStepSignal(steps);
  const isCall = (s: AtifStep): boolean => isModelStep(s, hasModelSignal);

  // Offsets: the hidden prefix (system prompt, tools) a measured prompt shows over the text.
  const offsetAt = new Float64Array(n).fill(Number.NaN);
  const scaleAt = new Float64Array(n).fill(1);
  let turnStart = 0;
  let measuredPromptCost = 0;
  let measuredPrompt = 0;
  for (let i = 0; i < n; i++) {
    const s = steps[i];
    if (s.kind === 'user') turnStart = i;
    const m = s.metrics;
    if (!m || !isCall(s)) continue;
    measuredPrompt += m.prompt;
    measuredPromptCost += m.cost;
    if (m.scope === 'step') {
      offsetAt[i] = m.prompt - textBefore[i];
      context[i] = m.prompt + tokensOf(s.chars) - tokensOf(s.outChars) + m.completion;
      ctxLevel[i] = 2;
      prompt[i] = m.prompt;
      completion[i] = m.completion;
      cached[i] = m.cached;
      cost[i] = m.cost;
      tokLevel[i] = 2;
      continue;
    }
    // Turn scope: every agent step from the turn's start to here is one call.
    const callsIdx: number[] = [];
    for (let j = turnStart; j <= i; j++) {
      if (isCall(steps[j]) && !(steps[j].metrics && j !== i)) callsIdx.push(j);
    }
    let sumText = 0;
    for (const j of callsIdx) sumText += textBefore[j];
    let offset = callsIdx.length ? (m.prompt - sumText) / callsIdx.length : 0;
    let scale = 1;
    if (offset < 0) {
      offset = 0;
      scale = sumText ? m.prompt / sumText : 1;
    }
    let sumPrompt = 0;
    let sumOut = 0;
    for (const j of callsIdx) {
      sumPrompt += offset + scale * textBefore[j];
      sumOut += tokensOf(steps[j].outChars);
    }
    for (let j = turnStart; j <= i; j++) {
      offsetAt[j] = offset;
      scaleAt[j] = scale;
    }
    for (const j of callsIdx) {
      const p = sumPrompt
        ? (m.prompt * (offset + scale * textBefore[j])) / sumPrompt
        : m.prompt / callsIdx.length;
      prompt[j] = p;
      completion[j] = sumOut
        ? (m.completion * tokensOf(steps[j].outChars)) / sumOut
        : m.completion / callsIdx.length;
      cached[j] = m.prompt ? (m.cached * p) / m.prompt : 0;
      cost[j] = m.prompt ? (m.cost * p) / m.prompt : m.cost / callsIdx.length;
      tokLevel[j] = 1;
    }
    turnStart = i + 1;
  }
  // Steps no metric covers borrow the nearest offset: the next one before the first metric,
  // else the last one; with no metrics at all, the harness's own context fill when it gives one.
  let firstOffset = Number.NaN;
  for (let i = 0; i < n; i++) {
    if (!Number.isNaN(offsetAt[i])) {
      firstOffset = offsetAt[i];
      break;
    }
  }
  let fallback = 0;
  if (Number.isNaN(firstOffset) && isObj(raw) && isObj(raw.extra) && n) {
    const usage = raw.extra.context_usage;
    if (isObj(usage)) {
      const usedTokens = num(usage.used);
      if (usedTokens) fallback = Math.max(0, usedTokens - textAfter(n - 1));
    }
  }
  const pricePerPrompt = measuredPrompt ? measuredPromptCost / measuredPrompt : 0;
  let carryOffset = Number.isNaN(firstOffset) ? fallback : firstOffset;
  let carryScale = 1;
  for (let i = 0; i < n; i++) {
    if (!Number.isNaN(offsetAt[i])) {
      carryOffset = offsetAt[i];
      carryScale = scaleAt[i];
    }
    if (ctxLevel[i] !== 2) {
      context[i] = Math.max(0, carryOffset + carryScale * textAfter(i));
      ctxLevel[i] = Number.isNaN(offsetAt[i]) ? 0 : 1;
    }
    if (tokLevel[i] === 0 && isCall(steps[i])) {
      prompt[i] = Math.max(0, carryOffset + carryScale * textBefore[i]);
      completion[i] = tokensOf(steps[i].outChars);
      cost[i] = prompt[i] * pricePerPrompt;
    }
  }
  let t = 0;
  let c = 0;
  for (let i = 0; i < n; i++) {
    t += prompt[i] + completion[i];
    c += cost[i];
    cumTokens[i] = t;
    cumCost[i] = c;
  }
  let peak = 0;
  for (let i = 0; i < n; i++) if (context[i] > peak) peak = context[i];
  return {
    context,
    ctxLevel,
    prompt,
    completion,
    cached,
    cost,
    tokLevel,
    cumTokens,
    cumCost,
    peak,
    textBefore,
  };
}

/**
 * Input (prompt) context size at step `i`: measured or calibrated prompt tokens when present
 * (`tokLevel[i] > 0`), else the estimated context window (`series.context[i]`).
 * Shared by the Peak context KPI, run timeline, and Context view.
 */
export function stepContextTokens(model: AtifModel, i: number): number {
  const { prompt, context, tokLevel } = model.series;
  if (tokLevel[i] > 0 && prompt[i] > 0) return prompt[i];
  return context[i] ?? 0;
}

/**
 * Peak context across the run (or a masked subset of steps): maximum `stepContextTokens(model, i)`
 * across included steps (breaking ties toward metered steps). Shared by the Peak context KPI,
 * run timeline peak marker, and Context view.
 */
export function peakContextStep(
  model: AtifModel,
  mask?: ArrayLike<number | boolean>,
): { peakI: number; peak: number } {
  const { tokLevel } = model.series;
  const n = model.steps.length;
  let peakI = 0;
  let peak = 0;
  for (let i = 0; i < n; i++) {
    if (mask && !mask[i]) continue;
    const v = stepContextTokens(model, i);
    if (v > peak || (v === peak && v > 0 && tokLevel[i] > tokLevel[peakI])) {
      peak = v;
      peakI = i;
    }
  }
  return { peakI, peak };
}

export function compactions(steps: AtifStep[], series: TokenSeries): Compaction[] {
  const out: Compaction[] = [];
  let lastMeasured = -1;
  for (let i = 0; i < steps.length; i++) {
    const before = i ? series.context[i - 1] : 0;
    if (steps[i].compaction) {
      out.push({ i, before, after: series.context[i], measured: false });
      lastMeasured = -1;
      continue;
    }
    if (series.ctxLevel[i] === 2) {
      if (lastMeasured >= 0) {
        const prev = series.context[lastMeasured];
        if (
          prev > 20000 &&
          series.context[i] < prev * COMPACT_DROP &&
          !out.some((x) => x.i > lastMeasured)
        ) {
          out.push({ i, before: prev, after: series.context[i], measured: true });
        }
      }
      lastMeasured = i;
    }
  }
  return out;
}

/* Turns */

/** A nod that opens a prompt or a message: "Plan looks good." */
export const NOD =
  /^(ok(ay)?|great|good|thanks|thank you|nice|perfect|(the )?plan looks good|looks good|lgtm|yes|sure|cool|awesome|done)\b[^.!?]{0,20}[.!?:]$/i;

/** Turns as [start, end] step ranges, split at user steps. */
export function turnRanges(steps: AtifStep[]): [number, number][] {
  const out: [number, number][] = [];
  let start = 0;
  for (let i = 1; i < steps.length; i++) {
    if (steps[i].kind === 'user') {
      out.push([start, i - 1]);
      start = i;
    }
  }
  out.push([start, steps.length - 1]);
  return out;
}

/** False while a run has no closing reply after its last prompt: it is still going. */
export function finishedRun(steps: AtifStep[]): boolean {
  const n = steps.length;
  let lastUser = -1;
  for (let i = n - 1; i >= 0; i--) {
    if (steps[i].kind === 'user') {
      lastUser = i;
      break;
    }
  }
  const last = steps[n - 1];
  // A model call with no content (message capture off) is no reply to look for: it closes the run once it has ended.
  if (last && last.kind === 'thinking' && !last.calls.length && !last.message && !last.reasoning && typeof last.extra?.ended_at === 'string') return true;
  return (
    steps.slice(lastUser + 1).some((s) => s.kind === 'agent' && !s.calls.length) &&
    steps[n - 1].kind === 'agent'
  );
}

export function oneLine(text: unknown, max = 160): string {
  const lines = str(text)
    .replace(/```[\s\S]*?(```|$)/g, '\n')
    .split('\n')
    .map((l) => l.trim());
  const line =
    lines.find(
      (l) =>
        l &&
        !/^#{1,6}\s/.test(l) &&
        !/^([-*_])(\s*\1){2,}$/.test(l) &&
        !/^\|?[\s:|-]+\|?$/.test(l),
    ) || '';
  const clean = line
    .replace(/^([-*+>]|\d{1,3}[.)])\s+/, '')
    .replace(/\*\*|`/g, '')
    .replace(/\*([^*\s][^*]*)\*/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}...` : clean;
}

// What a prompt asks, in one sentence: "Plan looks good. Move the writers." asks to move them.
function askOf(text: string, max = 120): string {
  let s = oneLine(text, 2000);
  const nod = s.match(/^(.{4,}?[.!?])(\s|$)/);
  if (nod && NOD.test(nod[1]) && s.length > nod[0].length + 8) s = s.slice(nod[0].length);
  const first = s.match(/^(.{8,}?[.!?])(\s|$)/);
  s = (first ? first[1] : s).replace(/\.$/, '');
  return s.length > max ? `${s.slice(0, max - 1).trimEnd()}...` : s;
}

export function turns(steps: AtifStep[], series: TokenSeries): AtifTurn[] {
  if (!steps.length) return [];
  const finished = finishedRun(steps);
  const ranges = turnRanges(steps);
  return ranges.map(([a, b], t): AtifTurn => {
    const prompt = steps[a].kind === 'user' ? steps[a].message : '';
    let tokens = 0;
    let cost = 0;
    let errors = 0;
    let ended = '';
    for (let i = a; i <= b; i++) {
      const s = steps[i];
      tokens += series.prompt[i] + series.completion[i];
      cost += series.cost[i];
      if (s.error) errors++;
      if (s.source === 'agent' && s.message.trim()) ended = s.message;
    }
    return {
      n: t + 1,
      start: a,
      end: b,
      prompt,
      promptLine: oneLine(prompt, 240),
      ask: askOf(prompt),
      ended: oneLine(ended, 240),
      tokens,
      cost,
      errors,
      startTs: steps[a].ts,
      endTs: steps[b].ts,
      running: t === ranges.length - 1 && !finished,
    };
  });
}

/* Stats and search */

export function toolStats(steps: AtifStep[]): ToolStat[] {
  const by = new Map<string, ToolStat>();
  for (const s of steps) {
    for (const c of s.calls) {
      const t = by.get(c.name) || { name: c.name, calls: 0, errors: 0 };
      t.calls++;
      if (c.error) t.errors++;
      by.set(c.name, t);
    }
  }
  return [...by.values()].sort((a, b) => b.calls - a.calls || a.name.localeCompare(b.name));
}

const errorSteps = (steps: AtifStep[]): number[] =>
  steps.filter((s) => s.error).map((s) => s.i);

const hay = new WeakMap<AtifStep, string>();
function haystack(step: AtifStep): string {
  let h = hay.get(step);
  if (h === undefined) {
    h = [
      step.message,
      step.reasoning,
      ...step.calls.flatMap((c) => [c.name, c.argsText, c.result || '']),
    ]
      .join('\n')
      .toLowerCase();
    hay.set(step, h);
  }
  return h;
}

export function search(steps: AtifStep[], query: unknown): number[] {
  const q = str(query).trim().toLowerCase();
  if (!q) return [];
  const out: number[] = [];
  for (const s of steps) if (haystack(s).includes(q)) out.push(s.i);
  return out;
}

export function downsample(
  values: ArrayLike<number>,
  from: number,
  to: number,
  buckets: number,
): DownsampleBucket[] {
  const out: DownsampleBucket[] = [];
  const a = Math.max(0, Math.floor(from));
  const b = Math.min(values.length - 1, Math.ceil(to));
  if (b < a || buckets < 1) return out;
  const span = b - a + 1;
  const per = Math.max(1, span / buckets);
  for (let k = 0; k * per < span; k++) {
    const i0 = a + Math.floor(k * per);
    const i1 = Math.min(b, a + Math.floor((k + 1) * per) - 1);
    let max = -Infinity;
    let min = Infinity;
    for (let i = i0; i <= Math.max(i0, i1); i++) {
      const v = values[i];
      if (v > max) max = v;
      if (v < min) min = v;
    }
    out.push({ i0, i1: Math.max(i0, i1), max, min, last: values[Math.max(i0, i1)] });
  }
  return out;
}

/* Header numbers */

function pricingOf(fm: Obj): AtifPricingMetadata | undefined {
  const extra = isObj(fm.extra) ? fm.extra : null;
  const raw = extra && isObj(extra.pricing) ? extra.pricing : null;
  if (!raw) return undefined;
  const source = str(raw.source);
  const snapshotDate = str(raw.snapshot_date);
  const assumptions = str(raw.assumptions);
  const skus = Array.isArray(raw.skus) ? raw.skus.filter((x): x is string => typeof x === 'string' && x !== '') : undefined;
  const fallback = typeof raw.fallback === 'boolean' ? raw.fallback : undefined;
  if (!source && !snapshotDate && !assumptions && !skus?.length && fallback === undefined) return undefined;
  return {
    ...(source ? { source } : {}),
    ...(snapshotDate ? { snapshotDate } : {}),
    ...(assumptions ? { assumptions } : {}),
    ...(skus?.length ? { skus } : {}),
    ...(fallback !== undefined ? { fallback } : {}),
  };
}

export function summarize(model: Pick<AtifModel, 'raw' | 'steps' | 'series'>): AtifSummary {
  const { raw, steps, series } = model;
  const fm: Obj = isObj(raw.final_metrics) ? raw.final_metrics : {};
  // One definition everywhere: the steps' metrics summed, as the control service stores them
  // for the Trajectories list; a file whose steps carry none falls back to its final_metrics.
  const fromSteps = steps.some((s) => s.metrics);
  const sum = (key: 'prompt' | 'completion' | 'cached' | 'cost'): number =>
    steps.reduce((t, s) => t + (s.metrics ? s.metrics[key] : 0), 0);
  const prompt = fromSteps ? sum('prompt') : num(fm.total_prompt_tokens);
  const completion = fromSteps ? sum('completion') : num(fm.total_completion_tokens);
  const cachedTotal = fromSteps ? sum('cached') : num(fm.total_cached_tokens);
  const hasModelSignal = hasModelStepSignal(steps);
  const calls = steps.filter((s) => isModelStep(s, hasModelSignal)).length;
  // When final_metrics already supplies measured totals without per-step metrics, don't add text-length estimates on top.
  const fmMeasured = !fromSteps && prompt + completion > 0;
  let estimated = 0;
  let estCost = 0;
  if (!fmMeasured) {
    for (let i = 0; i < steps.length; i++) {
      if (series.tokLevel[i] === 0 && isModelStep(steps[i], hasModelSignal)) {
        estimated += series.prompt[i] + series.completion[i];
        estCost += series.cost[i];
      }
    }
  }
  const times = steps.map((s) => s.ts).filter((t): t is number => t !== null);
  const agent: Obj = isObj(raw.agent) ? raw.agent : {};
  const models = new Set(steps.map((s) => s.model).filter(Boolean));
  const costFromSteps = steps.some((s) => Boolean(s.metrics?.costRecorded));
  const fmCost = optCost(fm.total_cost_usd);
  const hasCost = costFromSteps || fmCost !== null;
  const pricing = pricingOf(fm);
  return {
    steps: steps.length,
    tokens: prompt + completion,
    prompt,
    completion,
    cached: cachedTotal,
    cachedShare: prompt ? Math.min(1, cachedTotal / prompt) : null,
    measured: prompt + completion > 0,
    estimatedTokens: estimated,
    calls,
    cost: costFromSteps ? sum('cost') : (fmCost ?? 0),
    estimatedCost: estCost,
    hasCost,
    ...(pricing ? { pricing } : {}),
    start: times.length ? times[0] : null,
    end: times.length ? times[times.length - 1] : null,
    duration: times.length > 1 ? times[times.length - 1] - times[0] : 0,
    agentName: str(agent.name).slice(0, 80),
    agentVersion: str(agent.version).slice(0, 40),
    model: str(agent.model_name).slice(0, 100) || [...models][0] || '',
    sessionId: str(raw.session_id).slice(0, 200),
    schema: str(raw.schema_version).slice(0, 40),
    peak: series.peak,
  };
}

export function fmtTokens(n: unknown): string {
  const v = Number(n) || 0;
  if (v >= 1e9) return `${(v / 1e9).toFixed(v >= 1e10 ? 0 : 1)}B`;
  if (v >= 1e6) return `${(v / 1e6).toFixed(v >= 1e8 ? 0 : 1)}M`;
  if (v >= 1e3) return `${(v / 1e3).toFixed(v >= 1e5 ? 0 : 1)}k`;
  return String(Math.round(v));
}

/** What the document is: 2.0, Cloud Trace (a 1.x built from spans, so no prompts or tool results) or an older 1.x. */
export function formatOf(raw: AtifRaw): AtifFormat {
  const version = str(raw.schema_version).slice(0, 40);
  const extra = isObj(raw.extra) ? raw.extra : {};
  if (isAtif2Version(version)) return { kind: 'atif2', version, ...(str(extra.source_schema_version) ? { sourceVersion: str(extra.source_schema_version).slice(0, 40) } : {}), ...(typeof extra.source === 'string' ? { source: extra.source } : {}) };
  const lost = Array.isArray(extra.losses) && extra.losses.includes('message_content');
  const source = typeof extra.source === 'string' ? extra.source : undefined;
  return { kind: source === 'cloud_trace' || lost ? 'cloud_trace' : 'atif1', version, ...(source ? { source } : {}) };
}

export function analyze(input: unknown, opts: ParseOptions = {}): AnalyzeResult {
  const parsed = parseAtif(input, opts);
  if (parsed.ok === false) return { ok: false, error: parsed.error };
  const raw = parsed.raw;
  const steps = normalizeSteps(raw.steps);
  if (!steps.length) return { ok: false, error: TRACES_ATIF_NO_STEPS };
  const series = tokenSeries(steps, raw);
  const turnList = turns(steps, series);
  const held = loadedIds(input);
  const turnOf = new Int32Array(steps.length);
  for (const t of turnList) for (let i = t.start; i <= t.end; i++) turnOf[i] = t.n - 1;
  const model: AtifModel = {
    raw,
    steps,
    series,
    compactions: compactions(steps, series),
    turns: turnList,
    turnOf,
    tools: toolStats(steps),
    errors: errorSteps(steps),
    summary: summarize({ raw, steps, series }),
    agentExtra: isObj(raw.agent) && isObj(raw.agent.extra) ? raw.agent.extra : null,
    version: atifVersionStatus(raw.schema_version) ?? 'current',
    format: formatOf(raw),
    ...(parsed.bundle ? { bundle: parsed.bundle } : {}),
    ...(parsed.native ? { native: parsed.native } : {}),
    ...(held ? { partial: { doc: input as AtifDocument, loaded: held } } : {}),
  };
  return { ok: true, model };
}

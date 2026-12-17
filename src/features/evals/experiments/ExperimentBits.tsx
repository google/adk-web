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

// The small pieces of the Eval tab's experiments: the delta chip, the noise
// badge, the trials' range strip, the experiment's letter and name, and the
// figures every view formats the same way. Status color sits on small marks
// only (an arrow, a dot, a tick); the words stay in ink.
import React from 'react';
import { Icon } from '../../../styles/Icons.tsx';
import { ACC_TEXT_ACTION } from '../../../ui/shared/hoverInk.ts';
import { ACC_CELL_TRUNCATE } from '../../../ui/shared/table/Table.tsx';
import { TableStatus, type TableStatusTone } from '../../../sdk/patterns/table/Table.tsx';
import { TruncatedText } from '../../../sdk/patterns/truncated-text/TruncatedText.tsx';
import { Tooltip } from '../../../ui/tooltip/Tooltip.tsx';
import { VIZ_INK } from '../../../ui/shared/dataviz/viz.ts';
import { createKeyCounter } from '../../../ui/shared/listKey.ts';
import { cn } from '../../../lib/utils.ts';
import { EVAL_CODE_STYLE, fill } from '../../../platform/shared/evalFormat.ts';
import { compactNumber } from '../../../platform/core/format.ts';
import { PageStatusMark, type PageStatusTone } from '../../../platform/shared/PageFrame.tsx';
import { sumSplits, type CostSplit } from './costSplit.ts';
import { agentErrorsFromCounts, isAllCrashedRun, runningProgressFromCounts, type EvalRun, type EvalRunCounts, type RunningProgress, type TrialRecord } from '../../../platform/evals/evalRunModel.ts';
import {
  chipOf,
  formatEvalMetricValue,
  formatP,
  metricCatalogEntry,
  metricScale,
  significance,
  type ChipState,
  type CompareRunChipLabel,
  type MetricCatalogEntry,
  type MetricVerdict,
} from '../../../platform/evals/experimentStats.ts';
import { wordDiff } from './wordDiff.ts';
import { ACC_EVAL_METRIC_SCALE_LINE } from '../../../copy/eval.ts';
import { ADK_EXP_BETTER, ADK_EXP_CASE_ERROR_INFRA_MANY, ADK_EXP_CASE_ERROR_INFRA_ONE, ADK_EXP_CASE_ERROR_MANY, ADK_EXP_CASE_ERROR_ONE, ADK_EXP_DATASET_VERSION_CURRENT, ADK_EXP_ERRORS_INFRA, ADK_EXP_ERRORS_JUDGE, adkExpJudgeErrorNote, ADK_EXP_INCOMPLETE, ADK_EXP_INCOMPLETE_HELP, ADK_EXP_LABEL_PAIR, ADK_EXP_NOISE_CI, ADK_EXP_NOISE_CI_COST, ADK_EXP_NOISE_CI_JOIN, ADK_EXP_NOISE_CI_PART, ADK_EXP_NOISE_CI_SCORE, ADK_EXP_NOISE_HELP, ADK_EXP_NOISE_NONE, ADK_EXP_NOISE_SIGNIFICANT, ADK_EXP_NOISE_WITHIN, ADK_EXP_LOAD_FAILED, ADK_EXP_MARK_SAME, ADK_EXP_MARK_UNCLEAR, ADK_EXP_MARK_WORSE, ADK_EXP_RANGE, ADK_EXP_SOURCE_AGENTS_CLI, ADK_EXP_FACT_ENGINE, ADK_EXP_FACT_SOURCE_ENGINE, ADK_EXP_TIMEOUT, ADK_EXP_TOKENS_CACHED, ADK_EXP_COST_SPLIT, ADK_EXP_COST_SPLIT_CACHED, ADK_EXP_COST_SPLIT_ESTIMATE, ADK_EXP_COST_SPLIT_OUTPUT, ADK_EXP_COST_SPLIT_PART_JOIN, ADK_EXP_COST_SPLIT_UNCACHED, ADK_EXP_CALLS, ADK_EXP_CALLS_ONE, ADK_EXP_COST_SPLIT_UNRECORDED, ADK_EXP_CALLS_THINKING, ADK_EXP_RUNNING, adkExpRunningDetail, adkExpRunningProgress, ADK_EXP_STATUS_ERRORED, ADK_EXP_STATUS_FINISHED, ADK_EXP_STATUS_RUNNING, ADK_EXP_STATUS_STOPPED, ADK_EXP_STOPPED, ADK_EXP_STOPPED_COUNTS, ADK_EXP_STOPPED_PENDING, ADK_EXP_STOPPED_HELP, ADK_EXP_TILE_ERRORS_DETAIL, ADK_EXP_TILE_ERRORS_DETAIL_JUDGE, ADK_EXP_VERDICT_CASES_FAILED, ADK_EXP_VERDICT_FAIL, ADK_EXP_VERDICT_INCONCLUSIVE, ADK_EXP_VERDICT_PASS, ADK_EXP_VERDICT_TRIALS_FAILED } from '../../../copy.ts';

export const DASH = '–';

/**
 * Compact run label for Compare pills, legend items, and multi-run matrix headers: prevents container overflow,
 * preserves any disambiguator suffix alongside a truncated base title, and surfaces the full label in the kit
 * `Tooltip` without introducing extra Tab stops.
 */
export const CompareRunLabel: React.FC<{
  label: CompareRunChipLabel;
  className?: string;
}> = ({ label, className }) => {
  const shortened = label.text !== label.full && !label.disambiguator;
  if (shortened) {
    return (
      <Tooltip content={label.full}>
        <span className={cn('min-w-0 truncate', className)}>{label.text}</span>
      </Tooltip>
    );
  }
  if (label.disambiguator) {
    return (
      <Tooltip content={label.full}>
        <span className={cn('flex min-w-0 items-baseline overflow-hidden', className)}>
          <span className="min-w-0 flex-1 truncate">{label.text}</span>
          <span className="min-w-0 max-w-[55%] shrink-0 truncate whitespace-nowrap text-ui-on-surface-variant">
            {` (${label.disambiguator})`}
          </span>
        </span>
      </Tooltip>
    );
  }
  return <TruncatedText text={label.text} tip={label.full} focusable={false} className={cn('min-w-0', className)} />;
};

/** Core's own runs say agents-cli; any other source is the extension or tool that wrote the bundle, shown as it names itself. */
export function sourceLabel(source: string) {
  if (source === 'agents-cli') return ADK_EXP_SOURCE_AGENTS_CLI;
  return source.charAt(0).toUpperCase() + source.slice(1);
}

/** Where the run came from, with the engine's version: the engine is named when it isn't the source (Ax · Harbor 0.25.0). */
export function sourceFact(e: Pick<EvalRun, 'source' | 'engine' | 'engineVersion'>): string {
  if (!e.engineVersion) return sourceLabel(e.source);
  if (e.engine && e.engine.toLowerCase() !== e.source.toLowerCase()) {
    return fill(ADK_EXP_FACT_SOURCE_ENGINE, { source: sourceLabel(e.source), engine: sourceLabel(e.engine), version: e.engineVersion });
  }
  return fill(ADK_EXP_FACT_ENGINE, { source: sourceLabel(e.source), version: e.engineVersion });
}

/** A score or mean: two decimals. */
export const score = (v: number | null | undefined) => (typeof v === 'number' ? v.toFixed(2) : DASH);
export const money = (v: number | null | undefined) => (typeof v === 'number' ? `$${v.toFixed(v < 1 ? 3 : 2)}` : DASH);
/** A share as a percent: one decimal under 10% (so 1 crashed trial of 48 reads 2.1%, not 2%), whole above. */
export const percent = (v: number | null | undefined) => (typeof v !== 'number' ? DASH : `${(v * 100).toFixed(v > 0 && v < 0.1 ? 1 : 0)}%`);

/**
 * The run's error rate (agent errors only; judge errors and infra exclusions stay excluded): the run's own
 * `error_rate` when it writes one, else the crashed trials (agent errors) over the trials that count.
 */
export function errorRateOf(exp: EvalRun, counts: { ok: number; agent: number; infra: number; excluded: number }): number | null {
  if (typeof exp.errorRate === 'number') return exp.errorRate;
  const counted = counts.ok + counts.agent;
  return counted ? counts.agent / counted : null;
}

const LONG_SHA256_RE = /^sha256:([0-9a-f]{7})[0-9a-f]+$/i;
const LONG_HEX_RE = /^([0-9a-f]{7})[0-9a-f]{5,}$/i;

/** Shortens a long content digest (`sha256:<64 hex>` -> `7 hex`) while leaving short labels intact. */
export function shortDatasetVersion(version: string): string {
  const m = LONG_SHA256_RE.exec(version) ?? LONG_HEX_RE.exec(version);
  return m ? m[1] : version;
}

/**
 * Dataset (or case) version display: renders a short 7-hex digest with the full version in the kit `Tooltip`
 * (never a native `title`), so 71-char `sha256:...` digests stay compact on every surface without wrapping across
 * lines or getting clipped to a single hex character. Pass `focusable={false}` inside a clickable table row.
 */
export const DatasetVersionText: React.FC<{
  version: string;
  /** Current dataset version; when matching `version`, displays "Current (<short>)" with the full version on hover. */
  currentVersion?: string | null;
  /** Optional wrapper around the displayed version (e.g. `{dataset} · {version}`). */
  format?: (displayVersion: string) => string;
  /** Optional tooltip text override (e.g. to include dataset id when it differs from display name). */
  tipFormat?: (fullVersion: string) => string;
  /** Apply single-line truncation (`ACC_CELL_TRUNCATE` / `TruncatedText`) when inside a narrow table cell. */
  truncate?: boolean;
  focusable?: boolean;
  className?: string;
}> = ({ version, currentVersion, format, tipFormat, truncate = false, focusable = true, className }) => {
  const short = shortDatasetVersion(version);
  const isCurrent = Boolean(currentVersion && version === currentVersion);
  const displayVersion = isCurrent ? fill(ADK_EXP_DATASET_VERSION_CURRENT, { version: short }) : short;
  const shortened = short !== version;
  const text = format ? format(displayVersion) : displayVersion;
  const fullText = tipFormat ? tipFormat(version) : format ? format(version) : version;
  const hasTip = shortened || isCurrent || fullText !== text;
  if (hasTip) {
    return (
      <Tooltip content={fullText}>
        <span
          data-dataset-version={version}
          tabIndex={focusable ? 0 : undefined}
          className={cn(truncate ? ACC_CELL_TRUNCATE : 'inline-block', className)}
        >
          {text}
        </span>
      </Tooltip>
    );
  }
  if (truncate) return <TruncatedText text={text} focusable={focusable} className={className} />;
  return <span className={className}>{text}</span>;
};

/** Format a metric value with its unit (`s` -> `25.95 s`, `tokens` -> `3,659`, counts/scores -> `0.33` or `1`). */
export const metricValue = formatEvalMetricValue;

/** Metric value with explicit unit suffix for summary cards (`tokens` -> `3,016 tokens`, `s` -> `8.57 s`, `calls` -> `2 calls`). */
export function metricCardValue(
  v: number | null | undefined,
  unit?: string | null,
  scale?: readonly [number, number] | null,
): string {
  if (typeof v !== 'number' || !Number.isFinite(v)) return DASH;
  if (unit === 'tokens') return `${Math.round(v).toLocaleString('en-US')} tokens`;
  if (unit === 'calls') return `${Number.isInteger(v) ? String(v) : v.toFixed(2)} calls`;
  return metricValue(v, unit, scale);
}

/** Description and optional non-[0,1] scale line for a metric tooltip or StatusHover bullets. */
export function metricTooltipLines(
  runs: readonly EvalRun[],
  name: string,
  catalog?: readonly MetricCatalogEntry[],
): string[] {
  const lines: string[] = [];
  const desc = metricCatalogEntry(catalog, name)?.description?.trim();
  if (desc) lines.push(desc);
  const scale = metricScale(runs, name, catalog);
  if (scale && (Math.abs(scale[0]) > 1e-9 || Math.abs(scale[1] - 1) > 1e-9)) {
    lines.push(fill(ACC_EVAL_METRIC_SCALE_LINE, { min: scale[0], max: scale[1] }));
  }
  return lines;
}

/** Single-string metric description + scale tooltip for table headers and metric hover cards. */
export function metricTooltipText(
  runs: readonly EvalRun[],
  name: string,
  catalog?: readonly MetricCatalogEntry[],
): string | undefined {
  const lines = metricTooltipLines(runs, name, catalog);
  return lines.length ? lines.join(' ') : undefined;
}

/** Format a signed metric delta with its unit (`s` -> `+6.10 s`, `percent` -> `+50%`, `tokens` -> `+23%` when `prior` is non-zero, `±0` stays unsigned). */
export function metricDelta(v: number | null | undefined, unit?: string | null, prior?: number | null): string {
  if (typeof v !== 'number' || !Number.isFinite(v)) return DASH;
  if (unit === 'percent') {
    const pct = Math.abs(v) * 100;
    const digits = pct > 0 && pct < 10 ? 1 : 0;
    const body = pct.toFixed(digits);
    if (Number(body) === 0) return '±0%';
    return `${v < 0 ? '−' : '+'}${body}%`;
  }
  if (unit === 'tokens' && typeof prior === 'number' && Number.isFinite(prior) && Math.abs(prior) > 1e-9) {
    const absDelta = Math.abs(v);
    if (Math.round(absDelta) === 0) return '±0%';
    const pct = (absDelta / Math.abs(prior)) * 100;
    const body = pct < 0.1 ? '<0.1' : pct < 10 ? pct.toFixed(1).replace(/\.0$/, '') : String(Math.round(pct));
    return `${v < 0 ? '−' : '+'}${body}%`;
  }
  const digits = unit === 'tokens' ? 0 : 2;
  const chip = chipOf(v, false, digits);
  if (chip.text === '±0' || chip.state === 'none') return chip.text;
  if (unit === 's') return `${chip.text} s`;
  return chip.text;
}

/** Format an axis tick for a metric with its unit (`0`, `20 s`, `40 s`, `2K`, `50%`, `0.5`, `1.0`). */
export function metricTick(v: number, domain: readonly [number, number], unit?: string | null): string {
  if (unit === 'percent') return `${Math.round(v * 100)}%`;
  if (v === 0) return '0';
  if (unit === 's') return `${Number.isInteger(v) ? v : Number(v.toFixed(1))} s`;
  if (unit === 'tokens') return compactNumber(Math.round(v));
  if (domain[0] === 0 && domain[1] === 1 && !unit) return v.toFixed(1);
  return Number.isInteger(v) ? String(v) : Number(v.toFixed(1)).toString();
}

/** The part of the input the prompt cache served, as "93% of input cached"; null when the source gave no cache count or when zero is omitted. */
export function cachedText(t: { input: number; cache?: number } | undefined, opts?: { omitZero?: boolean }) {
  if (!t || typeof t.cache !== 'number' || t.input <= 0) return null;
  const pct = Math.min(100, Math.round((100 * t.cache) / t.input));
  if (opts?.omitZero && pct <= 0) return null;
  return fill(ADK_EXP_TOKENS_CACHED, { pct });
}

function formatCostSplitParts(split: CostSplit, omitZero: boolean): string | null {
  if (!omitZero) {
    return fill(ADK_EXP_COST_SPLIT, { uncached: money(split.uncached), cached: money(split.cached), output: money(split.output) });
  }
  const zeroMoney = money(0);
  const entries = [
    [ADK_EXP_COST_SPLIT_UNCACHED, money(split.uncached)],
    [ADK_EXP_COST_SPLIT_CACHED, money(split.cached)],
    [ADK_EXP_COST_SPLIT_OUTPUT, money(split.output)],
  ].filter(([, formatted]) => formatted !== zeroMoney);
  if (entries.length === 0) return null;
  const joined = entries.map(([tpl, value]) => fill(tpl, { value })).join(ADK_EXP_COST_SPLIT_PART_JOIN);
  return joined.charAt(0).toUpperCase() + joined.slice(1);
}

/** The cost by token type, then what it is: an estimate with no recorded cost, or beside the recorded total when the list price does not reproduce it (within 1%). */
export function costSplitText(split: CostSplit | null, recorded: number | null | undefined, opts?: { omitZero?: boolean }) {
  if (!split) return null;
  const total = split.uncached + split.cached + split.output;
  const text = formatCostSplitParts(split, Boolean(opts?.omitZero));
  if (!text) return null;
  if (typeof recorded !== 'number') return `${text}, ${ADK_EXP_COST_SPLIT_UNRECORDED}`;
  const off = Math.abs(total - recorded) > 0.01 * Math.max(total, recorded);
  return off ? `${text}, ${fill(ADK_EXP_COST_SPLIT_ESTIMATE, { total: money(total), recorded: money(recorded) })}` : text;
}

/** "38 calls · 59.3K prompt and 2,255 output per call (1,746 thinking)"; null when the trajectory gave no call count. */
export function callsText(t: { calls?: number; tokens?: { input: number; output: number; reasoning?: number } }) {
  const k = t.tokens;
  const shown = Math.round(t.calls ?? 0);
  if (!shown || !k) return null;
  const per = (n: number) => compactNumber(Math.round(n / t.calls!));
  const text = fill(shown === 1 ? ADK_EXP_CALLS_ONE : ADK_EXP_CALLS, { calls: shown.toLocaleString('en-US'), prompt: per(k.input), output: per(k.output) });
  return typeof k.reasoning === 'number' ? text + fill(ADK_EXP_CALLS_THINKING, { thinking: per(k.reasoning) }) : text;
}

/**
 * The cost split and the calls line over some trials, per trial on average when `perTrial` (a run's figures sit
 * beside its per-trial cost). Each is null where any trial lacks the data: a partial sum would pass for the whole.
 */
export function figuresOf(trials: readonly TrialRecord[], perTrial = false, opts?: { omitZero?: boolean }) {
  const n = perTrial ? trials.length || 1 : 1;
  const total = (xs: readonly number[]) => xs.reduce((x, y) => x + y, 0);
  const costed = trials.filter((t) => typeof t.cost_usd === 'number');
  const recorded = costed.length === trials.length && trials.length ? total(costed.map((t) => t.cost_usd!)) / n : null;
  const all = sumSplits(trials);
  const split = all && { uncached: all.uncached / n, cached: all.cached / n, output: all.output / n };
  const called = trials.filter((t) => t.calls && t.tokens);
  const thinking = called.every((t) => typeof t.tokens!.reasoning === 'number');
  const calls =
    trials.length && called.length === trials.length
      ? callsText({
          calls: total(called.map((t) => t.calls!)) / n,
          tokens: {
            input: total(called.map((t) => t.tokens!.input)) / n,
            output: total(called.map((t) => t.tokens!.output)) / n,
            ...(thinking ? { reasoning: total(called.map((t) => t.tokens!.reasoning!)) / n } : {}),
          },
        })
      : null;
  return { split: costSplitText(split, recorded, opts), calls };
}

/** A 95% interval as "−0.05 to +0.21"; a zero that rounds away is unsigned, never "−0.00". */
const signed = (digits: number, prefix = '') => (v: number) => {
  const body = Math.abs(v).toFixed(digits);
  return `${Number(body) === 0 ? '' : v < 0 ? '−' : '+'}${prefix}${body}`;
};
const interval = (name: string, ci: [number, number] | null | undefined, f: (v: number) => string) => (ci ? [fill(ADK_EXP_NOISE_CI_PART, { name, lo: f(ci[0]), hi: f(ci[1]) })] : []);
function intervalText(ci: { score: [number, number] | null; cost: [number, number] | null } | undefined) {
  const parts = [...interval(ADK_EXP_NOISE_CI_SCORE, ci?.score, signed(2)), ...interval(ADK_EXP_NOISE_CI_COST, ci?.cost, signed(3, '$'))];
  return parts.length ? fill(ADK_EXP_NOISE_CI, { parts: parts.join(ADK_EXP_NOISE_CI_JOIN) }) : '';
}

export function duration(seconds: number | null | undefined) {
  if (typeof seconds !== 'number') return DASH;
  if (seconds > 0 && seconds < 10) return `${Number(seconds.toFixed(1))} s`;
  const s = Math.round(seconds);
  if (s < 60) return `${s} s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${m % 60} min`;
}

/** Judge errors recorded on a run's wire counts (`counts.judge_errors`), or 0 when absent. */
export function judgeErrorsOf(exp: EvalRun): number {
  const n = exp.counts.judge_errors;
  return typeof n === 'number' && n > 0 ? n : 0;
}

/** Total error count across agent, infrastructure, and judge errors for a run row. */
export function totalErrorsOf(counts: { agent: number; infra: number }, exp: EvalRun): number {
  return counts.agent + counts.infra + judgeErrorsOf(exp);
}

/** Error breakdown detail line for run tiles and Compare rows ("0 agent · 0 infra" or "0 agent · 0 infra · 4 judge"). */
export function errorsDetailText(counts: { agent: number; infra: number }, exp: EvalRun): string {
  const judge = judgeErrorsOf(exp);
  return judge > 0
    ? fill(ADK_EXP_TILE_ERRORS_DETAIL_JUDGE, { agent: counts.agent, infra: counts.infra, judge })
    : fill(ADK_EXP_TILE_ERRORS_DETAIL, { agent: counts.agent, infra: counts.infra });
}

/** Agent errors, infrastructure errors, and judge errors: "2 + 1 infra + 4 judge"; a dash for none (for table columns headed Errors). */
export function errorsText({ agent, infra, judge = 0 }: { agent: number; infra: number; judge?: number }) {
  if (!agent && !infra && !judge) return DASH;
  return [
    agent ? String(agent) : null,
    infra ? fill(ADK_EXP_ERRORS_INFRA, { count: infra }) : null,
    judge ? fill(ADK_EXP_ERRORS_JUDGE, { count: judge }) : null,
  ]
    .filter(Boolean)
    .join(' + ');
}

/** Labeled inline error count for case rows: "1 error", "2 errors", "1 infra error" (never a bare trailing number). */
export function caseErrorsText({ agent, infra }: { agent: number; infra: number }) {
  const parts = [
    agent ? (agent === 1 ? ADK_EXP_CASE_ERROR_ONE : fill(ADK_EXP_CASE_ERROR_MANY, { count: agent })) : null,
    infra ? (infra === 1 ? ADK_EXP_CASE_ERROR_INFRA_ONE : fill(ADK_EXP_CASE_ERROR_INFRA_MANY, { count: infra })) : null,
  ].filter(Boolean);
  return parts.join(', ');
}

const EVAL_TRIAL_RE = /^eval:[^:]+:[^:]+:(.+)$/;

/** Harbor names a trial "<case>__<7 characters>", agents-cli names it "eval:<run>:<case>:<index>": the suffix tells trials of one case apart. */
export function trialShort(trial: string) {
  const i = trial.lastIndexOf('__');
  if (i >= 0) return trial.slice(i + 2);
  const m = EVAL_TRIAL_RE.exec(trial);
  return m ? m[1] : trial;
}

const CHIP = 'inline-flex h-6 shrink-0 items-center gap-0.5 whitespace-nowrap rounded-full bg-ui-on-surface-low px-2 body-small tabular-nums';

/**
 * A change against the baseline as a pill. Coloured (an arrow in the status color, the number in ink) only when
 * `significant`; otherwise the number sits muted, within noise. `approx` adds the ≈ mark a large grey change carries.
 */
export const DeltaChip: React.FC<{
  id?: string;
  change: number | null | undefined;
  significant: boolean;
  tooltip?: string;
  approx?: string;
  /** A lower-is-better metric: a fall is the good change, so its arrow takes the positive color. */
  lowerIsBetter?: boolean;
  /** Optional metric unit (`s`, `tokens`, `calls`) for formatting the signed delta. */
  unit?: string | null;
  /** Optional baseline value used to format token deltas as percentages. */
  base?: number | null;
}> = ({ id, change, significant, tooltip, approx, lowerIsBetter, unit, base }) => {
  if (typeof change !== 'number' || !Number.isFinite(change)) {
    return <span className="body-small text-ui-on-surface-variant">{DASH}</span>;
  }
  const label = metricDelta(change, unit, base);
  const isZero = label === '±0' || label === '±0%';
  const state: ChipState = isZero || !significant ? 'noise' : change < 0 ? 'down' : 'up';
  const good = state === (lowerIsBetter ? 'down' : 'up');
  const body = (
    <span id={id} data-state={state} className={cn(CHIP, state === 'noise' ? 'text-ui-on-surface-variant' : 'text-ui-on-surface')}>
      {state !== 'noise' && (
        <Icon size={14} className={good ? 'text-ui-positive' : 'text-ui-error'} aria-hidden>
          {state === 'up' ? 'arrow_upward' : 'arrow_downward'}
        </Icon>
      )}
      {label}
      {approx && (
        <span data-approx className="pl-0.5" aria-label={approx}>
          ≈
        </span>
      )}
    </span>
  );
  const tip = [tooltip, approx].filter(Boolean).join('. ');
  return tip ? (
    <Tooltip content={tip}>
      <span className="inline-flex">{body}</span>
    </Tooltip>
  ) : (
    body
  );
};

/**
 * The noise badge: whether a score change is beyond the trials' noise, from the stratified permutation test. A
 * regression beyond noise carries an error dot; positive/within-noise changes stay plain words.
 */
export const NoiseBadge: React.FC<{
  id?: string;
  p: number | null;
  delta: number | null;
  lowerIsBetter?: boolean;
  ci?: { score: [number, number] | null; cost: [number, number] | null };
}> = ({ id, p, delta, lowerIsBetter, ci }) => {
  const kind = significance(p);
  const label = kind === 'significant' ? ADK_EXP_NOISE_SIGNIFICANT : kind === 'noise' ? ADK_EXP_NOISE_WITHIN : ADK_EXP_NOISE_NONE;
  const bad = lowerIsBetter ? (delta ?? 0) > 0 : (delta ?? 0) < 0;
  const badge = (
    <span id={id} data-noise={kind} className={cn(CHIP, kind === 'significant' ? 'gap-1.5 text-ui-on-surface' : 'text-ui-on-surface-variant')}>
      {kind === 'significant' && bad && <span aria-hidden className="size-1.5 rounded-full bg-ui-error" />}
      {label}
    </span>
  );
  return kind === 'none' ? (
    badge
  ) : (
    <Tooltip content={[fill(ADK_EXP_NOISE_HELP, { p: formatP(p) }), intervalText(ci)].filter(Boolean).join(' ')}>
      <span className="inline-flex">{badge}</span>
    </Tooltip>
  );
};

/**
 * The trials of one case (or one experiment) on a 0 to `max` (default 1) track: the min to max bar, at least 4px wide
 * so trials that agree still show, a tick at the mean, and the baseline's mean as a lighter tick when given.
 */
export const RangeStrip: React.FC<{
  min: number | null;
  max: number | null;
  mean: number | null;
  n: number;
  ghost?: number | null;
  width?: number;
  scaleMin?: number;
  scaleMax?: number;
  unit?: string | null;
  failed?: boolean;
}> = ({ min, max, mean, n, ghost, width = 72, scaleMin = 0, scaleMax = 1, unit, failed = false }) => {
  if (typeof min !== 'number' || typeof max !== 'number') return <span aria-hidden className="inline-block" style={{ width }} />;
  const span = scaleMax - scaleMin;
  const at = (v: number) => (span > 0 ? Math.min(1, Math.max(0, (v - scaleMin) / span)) : 0) * width;
  const pad = Math.max(0, 4 - (at(max) - at(min))) / 2;
  const left = Math.max(0, at(min) - pad);
  const right = Math.min(width, at(max) + pad);
  return (
    <span
      role="img"
      aria-label={fill(ADK_EXP_RANGE, { n, min: metricValue(min, unit), max: metricValue(max, unit), mean: metricValue(mean, unit) })}
      data-viz="range-strip"
      data-failed={failed ? 'true' : undefined}
      className="relative inline-block h-3 shrink-0"
      style={{ width }}
    >
      <span className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 rounded-full" style={{ background: VIZ_INK.track }} />
      <span className="absolute top-1/2 h-1 -translate-y-1/2 rounded-full" style={{ left, width: right - left, background: failed ? VIZ_INK.bad : VIZ_INK.secondary }} />
      {typeof ghost === 'number' && <span className="absolute inset-y-0 w-px" style={{ left: at(ghost), background: VIZ_INK.baseline }} />}
      {typeof mean === 'number' && <span className="absolute inset-y-0 w-0.5 rounded-full" style={{ left: Math.max(0, at(mean) - 1), background: failed ? VIZ_INK.bad : VIZ_INK.data }} />}
    </span>
  );
};

/** A score on a 0 to `scaleMax` (default 1) bar with the baseline's mean as a lighter tick: the summary's headline row. */
export const ScoreBar: React.FC<{
  value: number | null;
  ghost?: number | null;
  width?: number;
  scaleMin?: number;
  scaleMax?: number;
  failed?: boolean;
}> = ({
  value,
  ghost,
  width = 64,
  scaleMin = 0,
  scaleMax = 1,
  failed = false,
}) => {
  const span = scaleMax - scaleMin;
  const norm = (v: number) => (span > 0 ? Math.min(1, Math.max(0, (v - scaleMin) / span)) : 0);
  return (
    <span aria-hidden data-viz="score-bar" className="relative inline-block h-1.5 shrink-0 rounded-full" style={{ width, background: VIZ_INK.track }}>
      {typeof value === 'number' && (
        <span
          className="absolute inset-y-0 left-0 rounded-full"
          style={{
            width: failed ? Math.max(4, norm(value) * width) : norm(value) * width,
            background: failed ? VIZ_INK.bad : VIZ_INK.data,
          }}
        />
      )}
      {typeof ghost === 'number' && <span className="absolute -inset-y-0.5 w-px" style={{ left: norm(ghost) * width, background: VIZ_INK.baseline }} />}
    </span>
  );
};

/**
 * Shared score readout with optional `ScoreBar` for tables: uses `min-w-10` so wide numbers (`3795.17`, `1952.50`)
 * never collide with the bar, and omits the bar when `scaleMax` is null (unbounded metrics).
 */
export const ScoreValueBar: React.FC<{
  value: number | null | undefined;
  scaleMin?: number;
  scaleMax: number | null;
  unit?: string | null;
  formatted?: string;
  width?: number;
  hideBarOnMobile?: boolean;
  valueClassName?: string;
}> = ({ value, scaleMin = 0, scaleMax, unit, formatted, width = 56, hideBarOnMobile = false, valueClassName }) => {
  const label = formatted ?? (unit ? metricValue(value, unit) : score(value));
  return (
    <span className="flex items-center justify-between gap-2">
      <span className={cn('min-w-10 tabular-nums', valueClassName)}>{label}</span>
      {scaleMax !== null && (
        <span className={hideBarOnMobile ? 'hidden sm:inline-flex' : 'inline-flex'}>
          <ScoreBar value={value ?? null} width={width} scaleMin={scaleMin} scaleMax={scaleMax} />
        </span>
      )}
    </span>
  );
};

/**
 * The better run's mark on a Compare row: the word in ink without a decorative green dot.
 * Only shown for a change beyond noise, so it never says more than the delta chip does.
 */
export const BetterMark: React.FC = () => (
  <span data-better="" className="inline-flex shrink-0 items-center body-small text-ui-on-surface">
    {ADK_EXP_BETTER}
  </span>
);

/**
 * A metric's verdict at the end of a Compare Summary row: Worse beyond noise carries an error dot,
 * Better stays crisp ink without a green dot, and no clear change stays muted words with its reason when given.
 */
export const VerdictMark: React.FC<{ id?: string; verdict: MetricVerdict; reason?: string; tooltip?: string }> = ({ id, verdict, reason, tooltip }) => {
  if (verdict === 'none') return null;
  const word =
    verdict === 'better'
      ? ADK_EXP_BETTER
      : verdict === 'worse'
        ? ADK_EXP_MARK_WORSE
        : verdict === 'same'
          ? ADK_EXP_MARK_SAME
          : ADK_EXP_MARK_UNCLEAR;
  const muted = verdict === 'unclear' || verdict === 'same';
  const mark = (
    <span
      id={id}
      data-verdict={verdict}
      tabIndex={tooltip ? 0 : undefined}
      className={cn(
        'inline-flex shrink-0 items-center gap-1.5 body-small',
        muted ? 'text-ui-on-surface-variant' : 'text-ui-on-surface',
        tooltip && 'rounded-extra-small focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-ui-on-surface',
      )}
    >
      {verdict === 'worse' && <span aria-hidden className="size-1.5 rounded-full bg-ui-error" />}
      {reason ? `${word} (${reason})` : word}
    </span>
  );
  return tooltip ? <Tooltip content={tooltip}>{mark}</Tooltip> : mark;
};

/** A word diff as text (the design prototype's DiffText): removed words struck through and muted, added words emphasized. Full value replacements separate old and new with an arrow (`→`). No fills: color stays for status. */
export const DiffText: React.FC<{ id?: string; before: string; after: string; className?: string }> = ({ id, before, after, className }) => {
  const keyOf = createKeyCounter();
  const parts = wordDiff(before, after);
  const isReplacement = parts.length === 2 && parts[0].kind === 'removed' && parts[1].kind === 'added';
  return (
    <p id={id} className={cn('min-w-0 whitespace-pre-wrap break-words body-medium text-ui-on-surface', className)} style={EVAL_CODE_STYLE}>
      {isReplacement ? (
        <>
          <del className="text-ui-on-surface-variant decoration-ui-on-surface-variant">{parts[0].text.trimEnd()}</del>
          <span aria-hidden className="mx-1.5 text-ui-on-surface-variant">
            {'\u2192'}
          </span>
          <ins className="font-[540] no-underline">{parts[1].text}</ins>
        </>
      ) : (
        parts.map((p, idx) => {
          const k = keyOf(`${p.kind}:${p.text}`);
          const needsSpace = p.kind === 'removed' && !/\s$/.test(p.text) && parts[idx + 1]?.kind === 'added';
          return p.kind === 'same' ? (
            <span key={k}>{p.text}</span>
          ) : p.kind === 'removed' ? (
            <React.Fragment key={k}>
              <del className="text-ui-on-surface-variant decoration-ui-on-surface-variant">{p.text}</del>
              {needsSpace && ' '}
            </React.Fragment>
          ) : (
            <ins key={k} className="font-[540] no-underline">
              {p.text}
            </ins>
          );
        })
      )}
    </p>
  );
};

/** An experiment's letter: A is the baseline, then B, C in the order shown. Identity, not status, so it stays in ink. */
export const Mono: React.FC<{ letter: string }> = ({ letter }) => (
  <span
    aria-hidden
    className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-ui-on-surface-low body-small text-ui-on-surface"
    style={EVAL_CODE_STYLE}
  >
    {letter}
  </span>
);

/** Trial progress for an in-progress run (`state === 'RUNNING'`), or null when total is unknown. */
export function runningProgressOf(exp: EvalRun): RunningProgress | null {
  return exp.hasCounts ? runningProgressFromCounts(exp.counts) : null;
}

/** Human-readable progress line for an in-progress run, or null when counts are unavailable. */
export function runningHelp(exp: EvalRun): string | null {
  const progress = runningProgressOf(exp);
  if (!progress) return null;
  return adkExpRunningDetail(progress.completed, progress.scheduled, progress.grading);
}

/** Why a run is Stopped, and its counts when the run list has them. */
export const stoppedHelp = (exp: EvalRun): string => {
  if (!exp.hasCounts) return ADK_EXP_STOPPED_HELP;
  const c = exp.counts;
  // On the wire `scored` counts graded cases only (no pass or fail), so it adds to passed and failed;
  // mid-inference CLI runs carry completed trajectories in `trajectories` before grading starts.
  const completed = Math.max(c.passed + c.failed + (c.scored ?? 0), c.trajectories ?? 0);
  const counts = fill(ADK_EXP_STOPPED_COUNTS, { completed, errored: c.errored });
  const pending = Math.max(0, (c.scheduled ?? c.total) - completed - c.errored - c.infra_excluded);
  return `${ADK_EXP_STOPPED_HELP} ${counts}${pending > 0 ? `, ${fill(ADK_EXP_STOPPED_PENDING, { pending })}` : ''}`;
};

/** Short detail for a failing run verdict (e.g. "1 of 4 cases failed" or "1 of 10 trials failed"), or null when unavailable. */
export function runVerdictDetail(verdict: EvalRun['verdict'], counts: EvalRunCounts | undefined): string | null {
  if (verdict !== 'FAIL' || !counts) return null;
  const failed = counts.cases_failed;
  const total = counts.cases_total;
  if (typeof failed === 'number' && failed > 0 && typeof total === 'number' && total > 0) {
    return fill(ADK_EXP_VERDICT_CASES_FAILED, { failed, total });
  }
  const countedTrials = Math.max(0, counts.total - (counts.infra_excluded ?? 0));
  const agentErrs = agentErrorsFromCounts(counts);
  const badTrials = counts.failed + agentErrs;
  if (badTrials > 0 && countedTrials > 0) {
    return fill(ADK_EXP_VERDICT_TRIALS_FAILED, { failed: badTrials, total: countedTrials });
  }
  return null;
}

export type RunDisplayStatus = 'pass' | 'fail' | 'inconclusive' | 'errored' | 'finished' | 'stopped' | 'running';

interface RunDisplayStatusMeta {
  readonly label: string;
  readonly pageTone: PageStatusTone;
  readonly tableTone: TableStatusTone;
  readonly verdict?: NonNullable<EvalRun['verdict']>;
  /** Dynamic status label (e.g. `Running · 2/5`), falling back to `label`. */
  readonly labelOf?: (exp: EvalRun) => string;
  /** Tooltip detail for this status (e.g. trial counts, error note, or fail verdict detail). */
  readonly helpOf?: (exp: EvalRun) => string | null;
}

/** Single status-to-label/tone table shared by `RunVerdictChip`, `RunHeaderStatus` (Run detail), and `RunStatus` (Runs list, Dataset > Runs). */
const RUN_DISPLAY_STATUS_META: Record<RunDisplayStatus, RunDisplayStatusMeta> = {
  pass: { label: ADK_EXP_VERDICT_PASS, pageTone: 'neutral', tableTone: 'neutral', verdict: 'PASS' },
  fail: {
    label: ADK_EXP_VERDICT_FAIL,
    pageTone: 'error',
    tableTone: 'error',
    verdict: 'FAIL',
    helpOf: (exp) => runVerdictDetail('FAIL', exp.hasCounts ? exp.counts : undefined),
  },
  inconclusive: { label: ADK_EXP_VERDICT_INCONCLUSIVE, pageTone: 'warning', tableTone: 'warning', verdict: 'INCONCLUSIVE' },
  errored: { label: ADK_EXP_STATUS_ERRORED, pageTone: 'error', tableTone: 'error', helpOf: (exp) => runErrorNoteOf(exp) },
  finished: { label: ADK_EXP_STATUS_FINISHED, pageTone: 'neutral', tableTone: 'neutral' },
  stopped: { label: ADK_EXP_STATUS_STOPPED, pageTone: 'warning', tableTone: 'neutral', helpOf: stoppedHelp },
  running: {
    label: ADK_EXP_STATUS_RUNNING,
    pageTone: 'busy',
    tableTone: 'neutral',
    labelOf: (exp) => {
      const progress = runningProgressOf(exp);
      return progress ? adkExpRunningProgress(progress.completed, progress.scheduled, progress.grading) : ADK_EXP_STATUS_RUNNING;
    },
    helpOf: runningHelp,
  },
};

const VERDICT_DISPLAY_STATUS: Record<NonNullable<EvalRun['verdict']>, 'pass' | 'fail' | 'inconclusive'> = {
  PASS: 'pass',
  FAIL: 'fail',
  INCONCLUSIVE: 'inconclusive',
};

/** Run verdict status mark from wire `run.verdict` (`PASS`, `FAIL`, `INCONCLUSIVE`) on the kit `PageStatusMark` owner. */
const RunVerdictChip: React.FC<{
  id?: string;
  verdict: NonNullable<EvalRun['verdict']>;
  counts?: EvalRunCounts;
  showDetail?: boolean;
}> = ({ id, verdict, counts, showDetail = false }) => {
  const meta = RUN_DISPLAY_STATUS_META[VERDICT_DISPLAY_STATUS[verdict]];
  const detail = runVerdictDetail(verdict, counts);
  const chip = (
    <span id={id} data-run-verdict={verdict} className="inline-flex">
      <PageStatusMark tone={meta.pageTone} label={showDetail && detail ? `${meta.label}: ${detail}` : meta.label} />
    </span>
  );
  return !showDetail && detail ? (
    <Tooltip content={detail}>
      <span tabIndex={0} className="inline-flex">
        {chip}
      </span>
    </Tooltip>
  ) : (
    chip
  );
};

/**
 * Single owner of a run's display status across `RunStatus`, `RunHeaderStatus`, `runStatusSortRank`, `matchesFilters`,
 * and `statusFilter`: unfinished runs are `running` or `stopped`; an all-crashed run (`state === 'FAILED'` with zero
 * graded trials) is always `errored` even if a legacy payload carried a stale verdict; otherwise finished runs use wire
 * `verdict` when present, else `errored` when `state === 'FAILED'` or `counts.judge_errors > 0` (matching the CLI's
 * `RESULT: ERRORED`), else `finished`.
 */
export function runDisplayStatusOf(exp: EvalRun): RunDisplayStatus {
  if (!exp.finished) return exp.stopped ? 'stopped' : 'running';
  if (exp.evalVerdict?.allCrashed || isAllCrashedRun(exp.state, exp.hasCounts ? exp.counts : null)) return 'errored';
  const v = exp.verdict;
  if (v === 'PASS') return 'pass';
  if (v === 'FAIL') return 'fail';
  if (v === 'INCONCLUSIVE') return 'inconclusive';
  if (exp.state.toUpperCase() === 'FAILED' || judgeErrorsOf(exp) > 0) return 'errored';
  return 'finished';
}

/** Human-readable display label for a run's status. */
export function runDisplayStatusLabel(exp: EvalRun): string {
  const meta = RUN_DISPLAY_STATUS_META[runDisplayStatusOf(exp)];
  return meta.labelOf ? meta.labelOf(exp) : meta.label;
}

/** Run-level error explanation for an `errored` status mark or detail banner: wire `run.error`, else the judge-error note. */
export function runErrorNoteOf(exp: EvalRun): string | null {
  const judgeErrors = judgeErrorsOf(exp);
  const runError = exp.error?.trim() || null;
  if (runError && judgeErrors > 0) return `${runError} ${adkExpJudgeErrorNote(judgeErrors)}`;
  if (runError) return runError;
  return judgeErrors > 0 ? adkExpJudgeErrorNote(judgeErrors) : null;
}

/**
 * Run detail header status mark from the single `runDisplayStatusOf` + `RUN_DISPLAY_STATUS_META` owner:
 * Pass/Fail/Inconclusive verdict, Errored, Finished (no pass criteria), Stopped (with counts tooltip), or Running.
 */
export const RunHeaderStatus: React.FC<{ id?: string; exp: EvalRun }> = ({ id, exp }) => {
  const status = runDisplayStatusOf(exp);
  const meta = RUN_DISPLAY_STATUS_META[status];
  if (meta.verdict) {
    return <RunVerdictChip id={id} verdict={meta.verdict} counts={exp.hasCounts ? exp.counts : undefined} showDetail />;
  }
  const label = meta.labelOf ? meta.labelOf(exp) : meta.label;
  const mark = (
    <span id={id} data-run-status={status} className="inline-flex">
      <PageStatusMark tone={meta.pageTone} label={label} />
    </span>
  );
  const helpText = meta.helpOf ? meta.helpOf(exp) : null;
  return helpText ? (
    <Tooltip content={helpText}>
      <span tabIndex={0} className="inline-flex">
        {mark}
      </span>
    </Tooltip>
  ) : (
    mark
  );
};

/** Whether `exp` matches a Status column filter value (`pass`, `fail`, `inconclusive`, `errored`, `finished`, `running`, `stopped`, `errors`). */
export function matchesRunStatusFilter(
  exp: EvalRun,
  status: 'all' | RunDisplayStatus | 'errors',
  hasErrors: boolean,
): boolean {
  if (status === 'all') return true;
  if (status === 'errors') return hasErrors;
  return runDisplayStatusOf(exp) === status;
}

/**
 * A run's Status table cell (shared by Evaluation runs and Dataset > Runs) rendered on the SDK `TableStatus` owner:
 * uses the same `runDisplayStatusOf` + `RUN_DISPLAY_STATUS_META` mapping as `RunHeaderStatus`, plus Incomplete when the
 * converter missed trials.
 */
export const RunStatus: React.FC<{ exp: EvalRun }> = ({ exp }) => {
  const status = runDisplayStatusOf(exp);
  const meta = RUN_DISPLAY_STATUS_META[status];
  const label = meta.labelOf ? meta.labelOf(exp) : meta.label;
  const words = meta.verdict ? (
    <span data-run-verdict={meta.verdict} className="inline-flex">
      <TableStatus word={label} tone={meta.tableTone} />
    </span>
  ) : (
    <span data-run-status={status} className="inline-flex">
      <TableStatus word={label} tone={meta.tableTone} />
    </span>
  );
  const helpText = meta.helpOf ? meta.helpOf(exp) : null;
  return (
    <span className="inline-flex items-center gap-2">
      {helpText ? (
        <Tooltip content={helpText}>
          <span tabIndex={0} className="inline-flex">
            {words}
          </span>
        </Tooltip>
      ) : (
        words
      )}
      {exp.incomplete && (
        <Tooltip content={exp.conversionNotes?.length ? `${ADK_EXP_INCOMPLETE_HELP} ${exp.conversionNotes.join(' ')}` : ADK_EXP_INCOMPLETE_HELP}>
          <span className="inline-flex items-center gap-1" data-incomplete="">
            <Icon size={16} className="text-ui-warning" aria-hidden>
              warning
            </Icon>
            {ADK_EXP_INCOMPLETE}
          </span>
        </Tooltip>
      )}
    </span>
  );
};

/** Sort key for a run's Status cell (worst first when sorting ascending, matching RunStatus words). */
export function runStatusSortRank(exp: EvalRun): number {
  switch (runDisplayStatusOf(exp)) {
    case 'fail':
      return 0;
    case 'errored':
      return 1;
    case 'running':
      return 2;
    case 'stopped':
      return 3;
    case 'inconclusive':
      return 4;
    case 'pass':
      return 5;
    case 'finished':
      return 6;
  }
}

/** A run's state beside its name: incomplete (the converter missed trials), stopped, running, or its verdict (Pass/Fail/Inconclusive). */
export const ExperimentStateChips: React.FC<{ exp: EvalRun }> = ({ exp }) => {
  const status = runDisplayStatusOf(exp);
  const verdict: EvalRun['verdict'] =
    status === 'pass' ? 'PASS' : status === 'fail' ? 'FAIL' : status === 'inconclusive' ? 'INCONCLUSIVE' : undefined;
  return (
    <>
      {verdict && <RunVerdictChip verdict={verdict} counts={exp.hasCounts ? exp.counts : undefined} />}
      {exp.incomplete && (
        <Tooltip content={exp.conversionNotes?.length ? `${ADK_EXP_INCOMPLETE_HELP} ${exp.conversionNotes.join(' ')}` : ADK_EXP_INCOMPLETE_HELP}>
          <span tabIndex={0} className="inline-flex" data-incomplete="">
            <PageStatusMark tone="warning" label={ADK_EXP_INCOMPLETE} />
          </span>
        </Tooltip>
      )}
      {!exp.finished && exp.stopped && (
        <Tooltip content={stoppedHelp(exp)}>
          <span tabIndex={0} className="inline-flex">
            <PageStatusMark tone="warning" label={ADK_EXP_STOPPED} />
          </span>
        </Tooltip>
      )}
      {!exp.finished && !exp.stopped && <PageStatusMark tone="busy" label={ADK_EXP_RUNNING} />}
    </>
  );
};

/** A quiet Label pill beside a name ("Baseline"): the UI kit Label pill, words muted. */
export const LabelPill: React.FC<{ children: React.ReactNode }> = ({ children }) => <span className={cn(CHIP, 'text-ui-on-surface-variant')}>{children}</span>;

/** What the Eval tab says when reading experiments failed: the 504 gets its own words, anything else the hub's message. */
export const experimentsErrorText = (error: Error) =>
  (error as { status?: number }).status === 504 ? ADK_EXP_TIMEOUT : fill(ADK_EXP_LOAD_FAILED, { message: error.message });

/** Safe HTTPS hyperlinks attached to a run, rendered as quiet `ACC_TEXT_ACTION` links with an external-link icon and URL tooltip. */
export const RunLinks: React.FC<{ links: readonly { label: string; url: string }[] }> = ({ links }) => (
  <span className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1">
    {links.map((link) => (
      <Tooltip
        key={`${link.label}:${link.url}`}
        content={link.url}
        className="!max-w-[min(480px,calc(100vw-32px))]"
      >
        <a
          href={link.url}
          target="_blank"
          rel="noopener noreferrer"
          className={cn(ACC_TEXT_ACTION, 'max-w-[calc(100%+16px)]')}
        >
          <span className="min-w-0 truncate">{link.label}</span>
          <Icon size={16} aria-hidden className="shrink-0 text-ui-on-surface-variant">
            open_in_new
          </Icon>
        </a>
      </Tooltip>
    ))}
  </span>
);

/** User-defined key/value labels attached to a run, rendered in plain Body M ink. */
export const RunLabels: React.FC<{ labels: readonly { key: string; value: string }[] }> = ({ labels }) => (
  <span className="flex min-w-0 flex-wrap gap-x-3 gap-y-1">
    {labels.map((item) => (
      <span key={item.key} className="min-w-0 break-words">
        {fill(ADK_EXP_LABEL_PAIR, { key: item.key, value: item.value })}
      </span>
    ))}
  </span>
);

/**
 * The line over the list once the runs are read: the read failed, or the route's notes (a skipped source is a sentence,
 * never an error). While they are read, the page's skeleton shows it, with no words.
 */
export const ExperimentsNotice: React.FC<{ id: string; error: Error | null; notes: string[] }> = ({ id, error, notes }) => {
  const lines = [...(error ? [experimentsErrorText(error)] : []), ...notes];
  if (!lines.length) return null;
  const keyOf = createKeyCounter();
  return (
    <div id={id} role="status" className="flex flex-col gap-1">
      {lines.map((line, i) => (
        <p key={keyOf(line)} className="flex items-start gap-2 body-small text-ui-on-surface-variant">
          <span className="flex h-[1lh] shrink-0 items-center body-small">
            <Icon size={16} aria-hidden>
              {error && i === 0 ? 'error' : 'info'}
            </Icon>
          </span>
          {line}
        </p>
      ))}
    </div>
  );
};

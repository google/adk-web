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

// The Experiments list's numeric and date filters: score, cost and tokens per trial, and when the run
// started. The URL holds each as `min..max`, either side open (`score=..0.5`, `cost=0.1..`,
// `started=2026-10-01..2026-10-31`), so a filtered view can be shared. Pure functions, no DOM.
import type { EvalRun } from '../../../platform/evals/evalRunModel.ts';
import { perTrialUsageOf, type RunStats } from '../../../platform/evals/experimentStats.ts';

export interface Range {
  min: number | null;
  max: number | null;
}

/** Whole days (`YYYY-MM-DD`, UTC), both ends included. */
export interface DateRange {
  from: string | null;
  to: string | null;
}

export interface RangeFilters {
  score: Range;
  cost: Range;
  tokens: Range;
  started: DateRange;
}

/** What the ranges compare: the list's own numbers for the experiment. */
export interface ExperimentFacts {
  score: number | null;
  /** Mean cost of a billed trial (passed, failed or the agent's error), as the Cost / trial column shows. */
  cost: number | null;
  /** Mean input plus output tokens of a billed trial. */
  tokens: number | null;
  started: string | null;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

const number = (raw: string) => {
  if (!raw.trim()) return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
};

export function parseRange(raw: string | null): Range {
  const [min = '', max = ''] = (raw ?? '').split('..');
  return { min: number(min), max: number(max) };
}

export function parseDates(raw: string | null): DateRange {
  const [from = '', to = ''] = (raw ?? '').split('..');
  return { from: DAY.test(from) ? from : null, to: DAY.test(to) ? to : null };
}

export const formatRange = (r: Range) => (r.min === null && r.max === null ? null : `${r.min ?? ''}..${r.max ?? ''}`);
export const formatDates = (r: DateRange) => (r.from === null && r.to === null ? null : `${r.from ?? ''}..${r.to ?? ''}`);

export const rangeFiltersFromParams = (params: URLSearchParams): RangeFilters => ({
  score: parseRange(params.get('score')),
  cost: parseRange(params.get('cost')),
  tokens: parseRange(params.get('tokens')),
  started: parseDates(params.get('started')),
});

/** How many of the ranges narrow the list. */
export const activeRangeCount = (f: RangeFilters) =>
  [formatRange(f.score), formatRange(f.cost), formatRange(f.tokens), formatDates(f.started)].filter((v) => v !== null).length;

export function experimentFacts(r: EvalRun, stats: RunStats): ExperimentFacts {
  const tok = perTrialUsageOf(r).tokens;
  return { score: stats.score, cost: stats.cost.avg, tokens: tok ? tok.input + tok.output : null, started: r.started };
}

const within = (v: number | null, r: Range) =>
  (r.min === null && r.max === null) || (v !== null && (r.min === null || v >= r.min - 1e-12) && (r.max === null || v <= r.max + 1e-12));

/** Whether the experiment has a value inside every range set; one with no value for a set range is left out. */
export function matchesRanges(facts: ExperimentFacts, f: RangeFilters): boolean {
  if (!within(facts.score, f.score) || !within(facts.cost, f.cost) || !within(facts.tokens, f.tokens)) return false;
  if (f.started.from === null && f.started.to === null) return true;
  const day = facts.started?.slice(0, 10);
  if (!day || !DAY.test(day)) return false;
  return (f.started.from === null || day >= f.started.from) && (f.started.to === null || day <= f.started.to);
}

/**
 * What an old `?experiment=<name>[&experimentDataset=<dataset id>]` folder link becomes on All runs, or null when the
 * URL has none. A dataset's default folder was named after the dataset, so it becomes the dataset filter; a named one
 * becomes the batch filter (with its dataset when the link gave one); a name that matches nothing opens All runs.
 */
export function legacyFolderFilters(
  runs: readonly EvalRun[],
  params: URLSearchParams,
): Record<string, string | null> | null {
  const name = params.get('experiment');
  if (name === null) return null;
  const dataset = params.get('experimentDataset');
  const cleared = { experiment: null, experimentDataset: null };
  if (!name) return cleared;
  if (dataset === null && runs.some((r) => r.dataset.id === name)) return { ...cleared, datasetName: name };
  if (runs.some((r) => r.batchId === name && (dataset === null || r.dataset.id === dataset))) {
    return { ...cleared, batch: name, ...(dataset ? { datasetName: dataset } : {}) };
  }
  return cleared;
}

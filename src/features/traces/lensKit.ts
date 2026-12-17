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
 * The trace lens kit: helpers any module's lens may use (the LlmAgent and Workflow lenses do), so
 * modules share them without importing each other. The steps a lens owns in a run, and the short
 * durations and counts their rails show.
 */
import {
  TRACES_WFLLM_DURATION_H_MIN,
  TRACES_WFLLM_DURATION_MIN,
  TRACES_WFLLM_DURATION_MIN_S,
  TRACES_WFLLM_DURATION_MS,
  TRACES_WFLLM_DURATION_S,
} from '../../copy.ts';
import type { AtifModel } from '../../platform/traces/atifModel.ts';
import { spanMetaAt, type AtifSpanMeta, type StepRange } from '../../platform/traces/contract.ts';

/** Fills `{name}` placeholders in a copy template. */
export function fill(template: string, values: Readonly<Record<string, string | number>>): string {
  return template.replace(/\{(\w+)\}/g, (all, key: string) => (key in values ? String(values[key]) : all));
}

/** `1 call` or `{count} calls`. */
export const plural = (count: number, one: string, many: string): string => (count === 1 ? one : fill(many, { count }));

/** A short duration: `850 ms`, `3 s`, `4 min 3 s`, `1 h 5 min`. */
export function fmtDuration(ms: number): string {
  if (ms < 1000) return fill(TRACES_WFLLM_DURATION_MS, { n: Math.max(0, Math.round(ms)) });
  const s = Math.round(ms / 1000);
  if (s < 60) return fill(TRACES_WFLLM_DURATION_S, { n: s });
  const m = Math.floor(s / 60);
  if (m >= 60) return fill(TRACES_WFLLM_DURATION_H_MIN, { h: Math.floor(m / 60), m: m % 60 });
  return s % 60 ? fill(TRACES_WFLLM_DURATION_MIN_S, { m, s: s % 60 }) : fill(TRACES_WFLLM_DURATION_MIN, { n: m });
}

const OWNED = new WeakMap<AtifModel, Map<(span: AtifSpanMeta) => boolean, boolean[]>>();

/**
 * Which steps a lens owns: those whose span it matches. A step whose span names no archetype is
 * the lens's too, since the registry resolved the lens for the whole agent. Mirrors `lensScopes`
 * for the run-level slots (story, rail, KPI, step panel), which get the model but no scope.
 * Cached per model, since story cells and step renderers ask once per turn or step.
 */
export function ownedSteps(model: AtifModel, matches: (span: AtifSpanMeta) => boolean): boolean[] {
  let byLens = OWNED.get(model);
  if (!byLens) OWNED.set(model, (byLens = new Map()));
  const cached = byLens.get(matches);
  if (cached) return cached;
  const owned = model.steps.map((_, i) => {
    const span = spanMetaAt(model, i);
    return span.archetype === undefined || matches(span);
  });
  byLens.set(matches, owned);
  return owned;
}

/** The scope as ranges; no scope is the whole run. */
export function scopeRanges(model: AtifModel, scope?: readonly StepRange[]): readonly StepRange[] {
  if (scope) return scope;
  return model.steps.length ? [{ start: 0, end: model.steps.length - 1 }] : [];
}

/**
 * How long steps `start..end` took: from the step before `start` (when the previous work ended) to
 * `end`. Null without timestamps.
 */
export function rangeMs(model: AtifModel, start: number, end: number): number | null {
  const from = model.steps[start > 0 ? start - 1 : start]?.ts;
  const to = model.steps[end]?.ts;
  return from == null || to == null ? null : Math.max(0, to - from);
}

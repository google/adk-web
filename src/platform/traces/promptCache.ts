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
 * Pure prompt-cache classification and aggregation shared across Traces,
 * Playground Thread, Session panel, and Harness Composition views.
 */

export type CacheState = 'warming' | 'warm' | 'miss' | 'break' | 'none';

export interface CacheCallInput {
  promptTokens: number;
  cachedTokens: number;
  breakReason?: string | null;
}

export interface CacheStepStatus {
  state: CacheState;
  hitPct: number | null;
  promptTokens: number;
  cachedTokens: number;
  uncachedTokens: number;
  breakReason?: string;
}

export interface CacheSummary {
  state: CacheState;
  /** Aggregate cache hit % across all prompt-bearing calls (0-100), or null when no prompt tokens exist. */
  overallPct: number | null;
  /** Steady-state cache hit % across calls after an initial cold warming call, or null if not yet warmed. */
  warmPct: number | null;
  totalPrompt: number;
  totalCached: number;
  totalUncached: number;
  breakCount: number;
  callCount: number;
  warmCallCount: number;
}

function nonNegativeInt(value: number): number {
  return Number.isFinite(value) && value > 0 ? Math.round(value) : 0;
}

/** Classifies an ordered sequence of LLM calls into per-step cache states. */
export function classifyCacheSteps(calls: readonly CacheCallInput[]): CacheStepStatus[] {
  let seenPromptCall = false;
  return calls.map((call) => {
    const promptTokens = nonNegativeInt(call.promptTokens);
    const cachedTokens = Math.min(promptTokens, nonNegativeInt(call.cachedTokens));
    const uncachedTokens = promptTokens - cachedTokens;
    const breakReason = typeof call.breakReason === 'string' && call.breakReason.trim() ? call.breakReason.trim() : undefined;

    if (promptTokens <= 0) {
      return { state: 'none', hitPct: null, promptTokens: 0, cachedTokens: 0, uncachedTokens: 0, ...(breakReason ? { breakReason } : {}) };
    }

    const hitPct = Math.round((cachedTokens / promptTokens) * 100);
    let state: CacheState;
    if (breakReason) {
      state = 'break';
    } else if (cachedTokens > 0) {
      state = 'warm';
    } else if (!seenPromptCall) {
      state = 'warming';
    } else {
      state = 'miss';
    }
    seenPromptCall = true;
    return {
      state,
      hitPct,
      promptTokens,
      cachedTokens,
      uncachedTokens,
      ...(breakReason ? { breakReason } : {}),
    };
  });
}

/** Summarizes an ordered sequence of LLM calls (one turn, invocation, or full session). */
export function summarizeCache(calls: readonly CacheCallInput[]): CacheSummary {
  const steps = classifyCacheSteps(calls);
  let totalPrompt = 0;
  let totalCached = 0;
  let breakCount = 0;
  let callCount = 0;
  let startedCold = false;
  let warmPrompt = 0;
  let warmCached = 0;
  let warmCallCount = 0;

  for (const step of steps) {
    if (step.state === 'none') continue;
    if (callCount === 0 && step.state === 'warming') {
      startedCold = true;
    } else if (startedCold) {
      warmPrompt += step.promptTokens;
      warmCached += step.cachedTokens;
      warmCallCount += 1;
    }
    totalPrompt += step.promptTokens;
    totalCached += step.cachedTokens;
    if (step.state === 'break') breakCount += 1;
    callCount += 1;
  }

  const totalUncached = totalPrompt - totalCached;
  const overallPct = totalPrompt > 0 ? Math.round((totalCached / totalPrompt) * 100) : null;
  const warmPct = startedCold
    ? warmPrompt > 0
      ? Math.round((warmCached / warmPrompt) * 100)
      : null
    : overallPct;

  let state: CacheState;
  if (callCount === 0) {
    state = 'none';
  } else if (breakCount > 0) {
    state = 'break';
  } else if (totalCached > 0) {
    state = 'warm';
  } else if (startedCold && callCount === 1) {
    state = 'warming';
  } else {
    state = 'miss';
  }

  return {
    state,
    overallPct,
    warmPct,
    totalPrompt,
    totalCached,
    totalUncached,
    breakCount,
    callCount,
    warmCallCount,
  };
}

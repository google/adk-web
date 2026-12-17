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

// A trial's cost by token type, computed by agents-cli from deployments/pricing/.
// The caller shows it beside the recorded total.
import type { CostSplit, TrialRecord } from '../../../platform/evals/evalRunModel.ts';

export type { CostSplit };

/** The server-computed split for one trial, or null when missing or incomplete. */
export function splitCost(t: Pick<TrialRecord, 'cost_split'>): CostSplit | null {
  const s = t.cost_split;
  if (!s) return null;
  if (!Number.isFinite(s.uncached) || !Number.isFinite(s.cached) || !Number.isFinite(s.output)) return null;
  return { uncached: s.uncached, cached: s.cached, output: s.output };
}

/** The sum over trials, or null when any trial has no split (a partial sum would pass for the whole). */
export function sumSplits(trials: readonly Pick<TrialRecord, 'cost_split'>[]): CostSplit | null {
  if (!trials.length) return null;
  const sum: CostSplit = { uncached: 0, cached: 0, output: 0 };
  for (const trial of trials) {
    const s = splitCost(trial);
    if (!s) return null;
    sum.uncached += s.uncached;
    sum.cached += s.cached;
    sum.output += s.output;
  }
  return sum;
}

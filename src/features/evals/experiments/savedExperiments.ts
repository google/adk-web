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

// Saved experiments (eval-runs spec section 8): named comparisons over a pinned list of runs on one dataset
// version, read from the hub client's `listEvalExperiments` (only the sample fleet has any until the hub reads
// `experiments/<id>.json`). Each resolves against the agent's runs: its runs, its baseline, and why Compare cannot open it
// when a run is missing or the runs are not all on its dataset id and version (the RFC's strict rule).
import { useQuery } from '@tanstack/react-query';
import { hubKeys, staleFor, type EvalExperimentRecord } from '../../../hub/index.ts';
import { useHubClient } from '../../../platform/query/index.ts';
import { fill } from '../../../platform/shared/evalFormat.ts';
import type { EvalRun } from '../../../platform/evals/evalRunModel.ts';
import type { EvalRunModel } from '../../../platform/evals/experimentStats.ts';
import {
  ADK_EXP_SAVE_CLI,
  ADK_SAVED_INVALID_DATASET,
  ADK_SAVED_INVALID_MISSING,
  ADK_SAVED_INVALID_NO_RUNS,
  ADK_SAVED_INVALID_NO_VERSION,
  ADK_SAVED_INVALID_VERSION,
} from '../../../copy/eval.ts';

export interface SavedExperiment {
  id: string;
  name: string;
  dataset: string;
  /** Declared human-readable dataset name when known, else `dataset`. */
  datasetName: string;
  version: string | null;
  /** The runs it pins that the agent has, in its order. */
  runs: EvalRun[];
  baseline: EvalRun | null;
  updated: string | null;
  /** Why Compare cannot open it, or null when it can. */
  invalid: string | null;
}

export const savedExperimentsKey = (agent: string) => hubKeys.evalExperiments(agent);
export const savedExperimentKey = (agent: string, id: string) => hubKeys.evalExperiment(agent, id);

/** The agent's saved experiments as the hub lists them; a client without the read, or a failed read, lists none. */
export function useSavedExperiments(agent: string) {
  const hub = useHubClient();
  return useQuery({
    queryKey: savedExperimentsKey(agent),
    queryFn: async ({ signal }) => {
      if (typeof hub.listEvalExperiments !== 'function') return [];
      return (await hub.listEvalExperiments(agent, signal)).experiments;
    },
    enabled: !!agent,
    staleTime: staleFor('detail'),
    retry: false,
  });
}

/** One saved experiment by id (`GET /agents/{agent}/evals/experiments/{id}`), used on deep links missing from the list. */
export function useSavedExperiment(agent: string, experimentId: string | null) {
  const hub = useHubClient();
  return useQuery({
    queryKey: savedExperimentKey(agent, experimentId ?? ''),
    queryFn: async ({ signal }) => {
      if (!experimentId || typeof hub.getEvalExperiment !== 'function') return null;
      return hub.getEvalExperiment(agent, experimentId, signal);
    },
    enabled: Boolean(agent && experimentId && typeof hub.getEvalExperiment === 'function'),
    staleTime: staleFor('detail'),
    retry: false,
  });
}

/** One saved experiment against the agent's runs. */
export function resolveSaved(model: EvalRunModel, record: EvalExperimentRecord): SavedExperiment {
  const rowOf = (runId: string) => model.byId.get(runId) ?? null;
  const runs = record.run_ids.map(rowOf).filter((e): e is EvalRun => !!e);
  const missing = record.run_ids.find((id) => !rowOf(id));
  const versionOf = (e: EvalRun) => e.dataset.version ?? null;
  const offDataset = runs.find((e) => e.dataset.id !== record.dataset_id);
  const noVersion = runs.find((e) => !versionOf(e));
  const offVersion = runs.find((e) => versionOf(e) !== record.dataset_version);
  const invalid = !record.run_ids.length
    ? ADK_SAVED_INVALID_NO_RUNS
    : missing
      ? fill(ADK_SAVED_INVALID_MISSING, { run: missing })
      : offDataset
        ? fill(ADK_SAVED_INVALID_DATASET, { run: offDataset.runId, dataset: offDataset.dataset.id, expected: record.dataset_id })
        : noVersion || !record.dataset_version
          ? fill(ADK_SAVED_INVALID_NO_VERSION, { run: (noVersion ?? runs[0]).runId })
          : offVersion
            ? fill(ADK_SAVED_INVALID_VERSION, { run: offVersion.runId, dataset: record.dataset_id })
            : null;
  const baseline = record.baseline_run_id ? rowOf(record.baseline_run_id) : null;
  const group = model.datasets.find((g) => g.dataset === record.dataset_id);
  const datasetName =
    group?.datasetName ??
    runs.find((e) => e.dataset.name && e.dataset.name !== e.dataset.id)?.dataset.name ??
    record.dataset_id;
  return {
    id: record.experiment_id,
    name: record.display_name || record.experiment_id,
    dataset: record.dataset_id,
    datasetName,
    version: record.dataset_version,
    runs,
    baseline: baseline && runs.includes(baseline) ? baseline : null,
    updated: record.updated_at ?? record.created_at ?? null,
    invalid,
  };
}

/** The Compare URL keys that open a valid saved experiment: its runs, the baseline first. */
export const savedCompareParams = (s: SavedExperiment) => {
  const base = s.baseline ?? s.runs[0];
  return { exp: [base, ...s.runs.filter((e) => e !== base)].map((e) => e.runId).join(','), base: base.runId };
};

/** The URL keys that open a saved experiment by identity so Compare resolves its live runs and baseline. */
export const savedOpenParams = (s: SavedExperiment) => ({
  saved: s.id,
  exp: null,
  base: null,
});

/**
 * Whether the runs currently shown in Compare have diverged from `saved` on run-ID set or baseline state.
 * Reordering non-baseline runs without changing membership or baseline does not count as divergence; when
 * `saved.baseline` is null, Compare's initial unpinned reference (`saved.runs[0]`) counts as unmodified until
 * the user explicitly pins a baseline (`baselinePinned = true`) or changes the reference run.
 */
export function isSavedExperimentDiverged(
  saved: SavedExperiment,
  exps: readonly EvalRun[],
  baselinePinned: boolean = Boolean(saved.baseline),
): boolean {
  const savedIds = new Set(saved.runs.map((r) => r.runId));
  const currentIds = new Set(exps.map((e) => e.runId));
  if (savedIds.size !== currentIds.size) return true;
  for (const id of currentIds) {
    if (!savedIds.has(id)) return true;
  }
  if (Boolean(saved.baseline) !== baselinePinned) return true;
  const effectiveSavedBase = (saved.baseline ?? saved.runs[0])?.runId ?? null;
  const currentBase = exps[0]?.runId ?? null;
  return effectiveSavedBase !== currentBase;
}

const shellArg = (value: string): string =>
  /^[a-zA-Z0-9._/:=-]+$/.test(value) ? value : `'${value.replace(/'/g, `'\\''`)}'`;

/** Copyable CLI twin for `SaveExperimentDialog` on read-only/remote hubs. */
export function saveExperimentCliCommand({
  agent,
  name,
  runIds,
  baselineRunId,
}: {
  agent?: string;
  name: string;
  runIds: readonly string[];
  baselineRunId?: string | null;
}): string {
  const cleanName = name.replace(/[\r\n]+/g, ' ').trim();
  const parts = [ADK_EXP_SAVE_CLI];
  if (agent) parts.push('--agent', shellArg(agent));
  parts.push('--name', shellArg(cleanName));
  for (const runId of runIds) parts.push('--run', shellArg(runId));
  if (baselineRunId) parts.push('--baseline', shellArg(baselineRunId));
  return parts.join(' ');
}

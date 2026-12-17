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

import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button } from '../../../ui/foundation/Button.tsx';
import { FormDialog, Fact, FactField, Rows, FormSelectField, FormTextField, ADK_TONAL_ON_DIALOG } from '../../../platform/shared/fields.tsx';
import { ErrorState } from '../../../platform/shared/ErrorState.tsx';
import { agentId } from '../../../platform/core/runtimeScope.ts';
import { useHubClient } from '../../../platform/query/index.ts';
import { datasetDisplayLabel, datasetRunKeys } from '../../../platform/evals/datasetIdentity.ts';
import { evalDatasetDetailQuery, evalDatasetsListQuery, evalMetricsQuery } from '../../../platform/evals/evalDatasetList.ts';
import { evalRunsListQuery } from '../../../platform/evals/evalRunList.ts';
import { isCustomMetric } from '../../../platform/evals/experimentStats.ts';
import { isLocallyRunnableEvalRun } from '../../../platform/extensions/index.ts';
import { type EvalDatasetDoc, type EvalDatasetListDoc, type EvalMetricItem, type StartEvalRunOptions } from '../../../hub/index.ts';
import { CODE_FONT_FAMILY } from '../../../ui/code/codeFont.ts';
import { fill } from '../../../platform/shared/evalFormat.ts';
import { useSavedExperiments } from '../experiments/savedExperiments.ts';
import { EvalMetricsField, type EvalMetricGroup, type EvalMetricOption } from './EvalMetricsField.tsx';
import {
  ACC_EVAL_RUN_COMMAND,
  ACC_EVAL_RUN_CONFIG_SOURCE,
  ACC_EVAL_RUN_DATASET,
  accEvalRunDatasetOption,
  ACC_EVAL_RUN_DATASETS_FAILED,
  ACC_EVAL_RUN_DIALOG_LEAD,
  ACC_EVAL_RUN_DIALOG_TITLE,
  ACC_EVAL_RUN_EXPERIMENT,
  ACC_EVAL_RUN_EXPERIMENT_HELP,
  ACC_EVAL_RUN_EXPERIMENT_NEW,
  ACC_EVAL_RUN_EXPERIMENT_NEW_ERROR,
  ACC_EVAL_RUN_EXPERIMENT_NEW_HELP,
  ACC_EVAL_RUN_EXPERIMENT_NEW_LABEL,
  ACC_EVAL_RUN_EXPERIMENT_NEW_PLACEHOLDER,
  ACC_EVAL_RUN_EXPERIMENT_NEW_TAKEN,
  ACC_EVAL_RUN_EXPERIMENT_NONE,
  ACC_EVAL_RUN_METRIC_NEEDED,
  ACC_EVAL_RUN_METRICS,
  ACC_EVAL_RUN_METRICS_FAILED,
  ACC_EVAL_RUN_NO_DATASETS,
  ACC_EVAL_RUN_READING,
  ACC_EVAL_RUN_START,
  ACC_EVAL_RUN_TRIALS,
  ACC_EVAL_RUN_TRIALS_ERROR,
  ACC_EVAL_RUN_TRIALS_HELP,
  ADK_EVAL_CASES,
  BUTTON_CANCEL,
} from '../../../copy.ts';
import { ADK_SAVED_LOAD_FAILED } from '../../../copy/eval.ts';

const EVAL_RUN_DIALOG_ID = 'adk-eval-run';
const ID = EVAL_RUN_DIALOG_ID;
const EXP_NONE = '';
const EXP_NEW = '__new__';
const EXP_SLUG_RE = /^(?=.{1,64}$)[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** A dataset the run can take: `path` is what `--dataset` (the hub's `dataset`) reads, relative to the repo. */
interface EvalRunDataset {
  id: string;
  name: string;
  path: string;
  aliases?: string[];
  cases: number | null;
  version: string | null;
}

/** What an earlier run on the agent graded: the metrics (and their bars) and trial count the dialog preselects. */
interface PastRun {
  id: string;
  dataset: string;
  at: number;
  metrics: { name: string; threshold: number | null; scored: boolean }[];
  trials: number | null;
}

const str = (v: unknown) => (typeof v === 'string' ? v : '');

function datasetsOf(doc: EvalDatasetListDoc): EvalRunDataset[] {
  return doc.datasets.map((d) => ({
    id: d.id,
    name: d.name || d.id,
    path: d.path || d.id,
    ...(d.aliases?.length ? { aliases: d.aliases } : {}),
    cases: d.case_count,
    version: d.version || null,
  }));
}

function pastRunsOf(runs: unknown[]): PastRun[] {
  return runs
    .flatMap((item) => {
      const o = (item ?? {}) as Record<string, unknown>;
      // A remote benchmark run is graded by its own oracle, not by metrics this command takes.
      if (!isLocallyRunnableEvalRun(o)) return [];
      const ds = (o.dataset ?? {}) as Record<string, unknown>;
      const metrics = (Array.isArray(o.metrics) ? o.metrics : []).flatMap((m) => {
        const r = (m ?? {}) as Record<string, unknown>;
        const scored = typeof r.mean === 'number' || typeof r.pass_rate === 'number';
        return str(r.name) ? [{ name: str(r.name), threshold: typeof r.threshold === 'number' ? r.threshold : null, scored }] : [];
      });
      const inference = (o.inference ?? {}) as Record<string, unknown>;
      const rawTrials = inference.trials_per_case;
      const trials = typeof rawTrials === 'number' && Number.isInteger(rawTrials) && rawTrials >= 1 ? rawTrials : null;
      const at = Date.parse(str(o.finished_at) || str(o.created_at));
      return str(ds.id) ? [{ id: str(o.run_id), dataset: str(ds.id), at: Number.isFinite(at) ? at : 0, metrics, trials }] : [];
    })
    .sort((a, b) => b.at - a.at);
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/**
 * Resolves a recorded metric name from a past run against the catalog in strict specificity order:
 * 1. Exact case-sensitive `item.name` (keeps explicit ADK local names like `hallucinations_v1` distinct from
 *    Vertex metrics like `HALLUCINATION`).
 * 2. Exact case-sensitive alias match (for example lowercase `hallucination` on Vertex `HALLUCINATION`, or
 *    `response_match_score` on local `rouge_1`).
 * 3. Case-insensitive `item.name` match (for legacy casing when no alias claims the name).
 * 4. Case-insensitive alias match.
 * 5. Strip a trailing `_vN` suffix (such as legacy Vertex `grounding_v1` or `hallucination_v1`) against non-local
 *    (Vertex) catalog names.
 */
function resolvePastMetric(items: readonly EvalMetricItem[], metricName: string): EvalMetricItem[] {
  const byExactName = items.filter((item) => item.name === metricName);
  if (byExactName.length) return byExactName;
  const byExactAlias = items.filter((item) => (item.aliases ?? []).includes(metricName));
  if (byExactAlias.length) return byExactAlias;
  const byName = items.filter((item) => same(item.name, metricName));
  if (byName.length) return byName;
  const byAlias = items.filter((item) => (item.aliases ?? []).some((alias) => same(alias, metricName)));
  if (byAlias.length) return byAlias;
  const base = metricName.replace(/_v\d+$/i, '');
  if (base === metricName) return [];
  return items.filter((item) => item.execution !== 'local' && same(base, item.name));
}

function matchedNamesForList(items: readonly EvalMetricItem[], metricNames: readonly string[]): string[] {
  const matched = new Set<string>();
  for (const name of metricNames) {
    for (const item of resolvePastMetric(items, name)) matched.add(item.name);
  }
  return items.map((item) => item.name).filter((name) => matched.has(name));
}

function matchedNamesForRun(items: readonly EvalMetricItem[], run: PastRun): string[] {
  return matchedNamesForList(
    items,
    run.metrics.map((m) => m.name),
  );
}

interface DatasetReferenceSignals {
  known: boolean;
  hasRefResponse: boolean;
  hasRefTools: boolean;
}

function datasetReferenceSignals(doc: EvalDatasetDoc | undefined): DatasetReferenceSignals {
  const cases = doc?.dataset?.cases;
  if (!Array.isArray(cases) || cases.length === 0) {
    return { known: false, hasRefResponse: false, hasRefTools: false };
  }
  const hasRefResponse = cases.some(
    (c) =>
      Boolean(c.reference?.response?.trim()) ||
      Boolean(c.reference?.turns?.some((t) => Boolean(t.response?.trim()))),
  );
  const hasRefTools = cases.some(
    (c) =>
      (c.reference?.tool_calls?.length ?? 0) > 0 ||
      Boolean(c.reference?.turns?.some((t) => (t.tool_calls?.length ?? 0) > 0)),
  );
  return { known: true, hasRefResponse, hasRefTools };
}

/**
 * The metrics to start with: when an existing saved experiment is selected, its newest run that matches at least one
 * catalog metric; else `eval_config.yaml` `metrics_to_run` when configured on the agent; else the newest run on this
 * dataset (matching id or filename stem); else the newest matching run on the agent; else zero-cost deterministic
 * metrics matched to the dataset's reference fields (or efficiency/code fallback when reference signals are unknown).
 */
function preselect(
  items: readonly EvalMetricItem[],
  defaultMetrics: readonly string[],
  past: readonly PastRun[],
  datasetKeys: ReadonlySet<string>,
  experimentRunIds?: ReadonlySet<string> | null,
  datasetSignals?: DatasetReferenceSignals,
): Set<string> {
  if (experimentRunIds && experimentRunIds.size > 0) {
    for (const run of past) {
      if (!experimentRunIds.has(run.id)) continue;
      const names = matchedNamesForRun(items, run);
      if (names.length) return new Set(names);
    }
  }
  if (defaultMetrics.length) {
    const configured = matchedNamesForList(items, defaultMetrics);
    if (configured.length) return new Set(configured);
  }
  for (const run of past) {
    if (!datasetKeys.has(run.dataset)) continue;
    const names = matchedNamesForRun(items, run);
    if (names.length) return new Set(names);
  }
  for (const run of past) {
    const names = matchedNamesForRun(items, run);
    if (names.length) return new Set(names);
  }
  if (datasetSignals?.known) {
    const wanted: string[] = [];
    if (datasetSignals.hasRefResponse) wanted.push('rouge_1', 'response_match_score');
    if (datasetSignals.hasRefTools) wanted.push('tool_trajectory', 'tool_trajectory_avg_score');
    if (wanted.length) {
      const matched = matchedNamesForList(items, wanted);
      if (matched.length) return new Set(matched);
    }
    const zeroCost = items.find((item) => item.kind === 'efficiency')?.name;
    return new Set(zeroCost ? [zeroCost] : []);
  }
  const deterministic = items.filter((item) => item.kind === 'code' && !isCustomMetric(item)).map((item) => item.name);
  if (deterministic.length) return new Set(deterministic);
  const answer = items.find((item) => /final_response/i.test(item.name))?.name ?? items[0]?.name;
  return new Set(answer ? [answer] : []);
}

/** The trial count to start with: the selected experiment's last run's, else scoped config default, else dataset/agent last run's, else 1. */
function defaultTrials(
  past: readonly PastRun[],
  datasetKeys: ReadonlySet<string>,
  experimentRunIds?: ReadonlySet<string> | null,
  configDefaultTrials?: number | null,
): string {
  if (experimentRunIds && experimentRunIds.size > 0) {
    const inExperiment = past.find((r) => experimentRunIds.has(r.id));
    if (inExperiment) return String(inExperiment.trials ?? 1);
  }
  if (typeof configDefaultTrials === 'number' && Number.isInteger(configDefaultTrials) && configDefaultTrials >= 1) {
    return String(configDefaultTrials);
  }
  const onDataset = past.find((r) => datasetKeys.has(r.dataset));
  if (onDataset) return String(onDataset.trials ?? 1);
  return String(past[0]?.trials ?? 1);
}

/** The command the run is: what the dialog starts, and what to type for the same run in a terminal. */
const evalRunCommand = (options: StartEvalRunOptions) => {
  const cases = typeof options.case === 'string' ? [options.case] : (options.case ?? []);
  return [
    'agents-cli eval run',
    options.dataset ? `--dataset ${options.dataset}` : '',
    options.config ? `--config ${options.config}` : '',
    options.metrics?.length ? `--metrics ${options.metrics.join(',')}` : '',
    options.trials && options.trials > 1 ? `--trials ${options.trials}` : '',
    options.experiment ? `--experiment ${options.experiment}` : '',
    ...cases.map((c) => `--case ${c}`),
  ]
    .filter(Boolean)
    .join(' ');
};

/**
 * New eval run (ported from the design prototype's `NewEvalRunDialog`): one lead line, then one stack of rows. The dataset (a pick with two or more, a read-only field with one),
 * the metrics (`EvalMetricsField`: one line each, from `GET /eval/metrics`, preselected from the dataset's last run or
 * deterministic code metrics when none exist), trials per case, then the cases and the command as facts. Run starts
 * `agents-cli eval run` on the hub (`POST /agents/{a}/evals/run`) and closes; progress shows on the page
 * (`evalRunJobStore.ts`).
 */
export const NewEvalRunDialog: React.FC<{
  app: string;
  open: boolean;
  /** Currently scoped dataset id or name on the caller page; preselected ahead of the newest run when present in the list. */
  initialDataset?: string | null;
  onClose: () => void;
  onStart: (options: StartEvalRunOptions) => void;
}> = ({ app, open, initialDataset, onClose, onStart }) => {
  const hub = useHubClient();
  const agent = agentId(app);
  const datasets = useQuery({
    ...evalDatasetsListQuery(hub, agent),
    select: (doc) => datasetsOf(doc),
    enabled: open && !!agent,
    retry: false,
  });
  const metrics = useQuery({
    ...evalMetricsQuery(hub, agent),
    select: (doc) => ({
      items: doc.metrics.filter((m) => Boolean(m.name)),
      defaultMetrics: Array.isArray(doc.default_metrics) ? doc.default_metrics.filter((m): m is string => typeof m === 'string' && Boolean(m)) : [],
      configSource: typeof doc.config_source === 'string' && doc.config_source ? doc.config_source : null,
      defaultTrials: typeof doc.default_trials === 'number' && Number.isInteger(doc.default_trials) && doc.default_trials >= 1 ? doc.default_trials : null,
    }),
    enabled: open,
  });
  const runs = useQuery({
    ...evalRunsListQuery(hub, agent),
    select: (doc) => pastRunsOf(doc.runs),
    enabled: open && !!agent,
    retry: false,
  });
  const savedExperimentsQuery = useSavedExperiments(open ? agent : '');
  const savedExperimentsError = (savedExperimentsQuery.error as Error | null) ?? null;

  const list = useMemo(() => datasets.data ?? [], [datasets.data]);
  const items = useMemo(() => metrics.data?.items ?? [], [metrics.data]);
  const defaultMetrics = useMemo(() => metrics.data?.defaultMetrics ?? [], [metrics.data]);
  const configSource = metrics.data?.configSource ?? null;
  const configDefaultTrials = metrics.data?.defaultTrials ?? null;
  const past = useMemo(() => runs.data ?? [], [runs.data]);
  const savedExperimentsData = savedExperimentsQuery.data;
  const [datasetDraft, setDatasetDraft] = useState<string | null>(null);
  const [trialsDraft, setTrialsDraft] = useState<{ scope: string; value: string } | null>(null);
  const [experimentDraft, setExperimentDraft] = useState<{ dataset: string; value: string } | null>(null);
  const [newExperimentSlugDraft, setNewExperimentSlugDraft] = useState<{ dataset: string; value: string } | null>(null);
  const scopedDatasetId = initialDataset
    ? (list.find((d) => d.id === initialDataset || datasetRunKeys(d, list).includes(initialDataset))?.id ?? null)
    : null;
  const defaultDatasetId = useMemo(() => {
    for (const r of past) {
      const hit = list.find((d) => datasetRunKeys(d, list).includes(r.dataset));
      if (hit) return hit.id;
    }
    return list[0]?.id ?? '';
  }, [past, list]);
  const datasetId = datasetDraft ?? scopedDatasetId ?? defaultDatasetId;
  const dataset = list.find((d) => d.id === datasetId);
  const datasetVersion = dataset?.version ?? null;
  const datasetDetailQuery = useQuery({
    ...evalDatasetDetailQuery(hub, agent, datasetId),
    enabled:
      open &&
      !!agent &&
      !!datasetId &&
      !metrics.isPending &&
      !runs.isPending &&
      defaultMetrics.length === 0 &&
      past.length === 0 &&
      typeof hub.getEvalDataset === 'function',
  });
  const datasetSignals = useMemo(
    () => datasetReferenceSignals(datasetDetailQuery.data),
    [datasetDetailQuery.data],
  );
  const datasetKeys = useMemo(
    () => new Set(dataset ? datasetRunKeys(dataset, list) : datasetId ? [datasetId] : []),
    [dataset, list, datasetId],
  );
  const datasetExperiments = useMemo(
    () =>
      (savedExperimentsData ?? []).filter(
        (e) =>
          EXP_SLUG_RE.test(e.experiment_id) &&
          Boolean(e.dataset_version) &&
          datasetKeys.has(e.dataset_id) &&
          (!datasetVersion || e.dataset_version === datasetVersion),
      ),
    [savedExperimentsData, datasetKeys, datasetVersion],
  );
  const rawExpValue = experimentDraft && experimentDraft.dataset === datasetId ? experimentDraft.value : EXP_NONE;
  const expValue =
    rawExpValue === EXP_NONE || rawExpValue === EXP_NEW || datasetExperiments.some((e) => e.experiment_id === rawExpValue)
      ? rawExpValue
      : EXP_NONE;
  const selectedExperiment =
    expValue !== EXP_NONE && expValue !== EXP_NEW
      ? (datasetExperiments.find((e) => e.experiment_id === expValue) ?? null)
      : null;
  const experimentRunIds = useMemo(
    () => (selectedExperiment ? new Set(selectedExperiment.run_ids) : null),
    [selectedExperiment],
  );
  // Picks and trial count start from the selected saved experiment's newest run, else eval_config.yaml / the dataset's
  // last run, and reset when switching dataset or saved experiment (while keeping manual edits between None and New).
  const scopeKey = selectedExperiment ? `${datasetId}\0exp:${selectedExperiment.experiment_id}` : datasetId;
  const [picks, setPicks] = useState<{ scope: string; names: ReadonlySet<string> } | null>(null);
  const settled = !datasets.isLoading && !metrics.isLoading && !runs.isLoading;
  const picked =
    picks && picks.scope === scopeKey
      ? picks.names
      : settled
        ? preselect(items, defaultMetrics, past, datasetKeys, experimentRunIds, datasetSignals)
        : new Set<string>();
  const setPicked = (next: ReadonlySet<string>) => setPicks({ scope: scopeKey, names: next });
  const trialsValue =
    trialsDraft && trialsDraft.scope === scopeKey
      ? trialsDraft.value
      : settled
        ? defaultTrials(past, datasetKeys, experimentRunIds, configDefaultTrials)
        : '1';

  const parsedTrials = /^\d+$/.test(trialsValue.trim()) ? Number.parseInt(trialsValue.trim(), 10) : NaN;
  const trialsValid = Number.isInteger(parsedTrials) && parsedTrials >= 1;
  const trialsError = trialsValid ? undefined : ACC_EVAL_RUN_TRIALS_ERROR;

  const existingExperimentIds = useMemo(
    () => new Set((savedExperimentsData ?? []).map((e) => e.experiment_id)),
    [savedExperimentsData],
  );
  const newExperimentSlug = newExperimentSlugDraft && newExperimentSlugDraft.dataset === datasetId ? newExperimentSlugDraft.value : '';
  const trimmedNewSlug = newExperimentSlug.trim();
  const newSlugValid = EXP_SLUG_RE.test(trimmedNewSlug);
  const newSlugTaken = expValue === EXP_NEW && trimmedNewSlug.length > 0 && existingExperimentIds.has(trimmedNewSlug);
  const experimentValid = expValue !== EXP_NEW || (newSlugValid && !newSlugTaken);
  const newExperimentError =
    expValue === EXP_NEW && trimmedNewSlug.length > 0
      ? !newSlugValid
        ? ACC_EVAL_RUN_EXPERIMENT_NEW_ERROR
        : newSlugTaken
          ? ACC_EVAL_RUN_EXPERIMENT_NEW_TAKEN
          : undefined
      : undefined;
  const chosenExperiment =
    expValue === EXP_NONE ? undefined : expValue === EXP_NEW ? (newSlugValid && !newSlugTaken ? trimmedNewSlug : undefined) : expValue;

  const experimentOptions = [
    { value: EXP_NONE, label: ACC_EVAL_RUN_EXPERIMENT_NONE },
    ...datasetExperiments.map((e) => ({
      value: e.experiment_id,
      label: e.display_name || e.experiment_id,
      ...(e.display_name && e.display_name !== e.experiment_id ? { description: e.experiment_id } : {}),
    })),
    { value: EXP_NEW, label: ACC_EVAL_RUN_EXPERIMENT_NEW },
  ];

  const options: EvalMetricOption[] = useMemo(() => {
    const last =
      (experimentRunIds && experimentRunIds.size > 0 ? past.find((r) => experimentRunIds.has(r.id)) : undefined) ??
      past.find((r) => datasetKeys.has(r.dataset));
    const configured = new Set(defaultMetrics);
    return items.map((item) => {
      const pastMetric = last?.metrics.find((m) => resolvePastMetric(items, m.name).some((hit) => hit.name === item.name));
      const hasPastBar = Boolean(pastMetric && pastMetric.scored && typeof pastMetric.threshold === 'number');
      const threshold = hasPastBar ? pastMetric!.threshold : (item.default_threshold ?? null);
      const thresholdSource =
        typeof threshold !== 'number' ? undefined : hasPastBar ? ('last-run' as const) : ('config' as const);
      const group: EvalMetricGroup =
        configured.has(item.name) || isCustomMetric(item)
          ? 'config'
          : item.execution === 'vertex'
            ? 'vertex'
            : 'local';
      return {
        name: item.name,
        kind: item.kind,
        custom: item.custom,
        threshold,
        thresholdSource,
        execution: item.execution,
        direction: item.direction,
        scale: item.scale ?? null,
        description: item.description,
        group,
      };
    });
  }, [items, defaultMetrics, past, datasetKeys, experimentRunIds]);

  const chosen = items.map((item) => item.name).filter((n) => picked.has(n));
  const start: StartEvalRunOptions = {
    ...(dataset ? { dataset: dataset.path } : {}),
    ...(chosen.length ? { metrics: chosen } : {}),
    ...(trialsValid && parsedTrials > 1 ? { trials: parsedTrials } : {}),
    ...(chosenExperiment ? { experiment: chosenExperiment } : {}),
  };
  const ready = settled && !!dataset && chosen.length > 0 && trialsValid && experimentValid;
  const submit = () => {
    if (!ready) return;
    onStart(start);
    onClose();
  };

  const cancel = (
    <Button id={`${ID}-cancel`} type="button" variant="on-surface" size="ui-small" onClick={onClose}>
      {BUTTON_CANCEL}
    </Button>
  );
  const failed = (datasets.error ?? metrics.error) as Error | null;
  if (!settled || failed || !list.length) {
    const lead = !settled
      ? ACC_EVAL_RUN_READING
      : datasets.error
        ? fill(ACC_EVAL_RUN_DATASETS_FAILED, { message: (datasets.error as Error).message })
        : metrics.error
          ? fill(ACC_EVAL_RUN_METRICS_FAILED, { message: (metrics.error as Error).message })
          : ACC_EVAL_RUN_NO_DATASETS;
    // Cancel alone: a lone action is tonal.
    const lone = (
      <Button id={`${ID}-cancel`} type="button" variant="tonal-kit" size="ui-small" className={ADK_TONAL_ON_DIALOG} onClick={onClose}>
        {BUTTON_CANCEL}
      </Button>
    );
    return <FormDialog id={ID} open={open} onClose={onClose} width={420} title={ACC_EVAL_RUN_DIALOG_TITLE} lead={<p id={`${ID}-state`}>{lead}</p>} actions={lone} />;
  }

  return (
    <FormDialog
      id={ID}
      open={open}
      onClose={onClose}
      title={ACC_EVAL_RUN_DIALOG_TITLE}
      lead={<p>{ACC_EVAL_RUN_DIALOG_LEAD}</p>}
      onSubmit={submit}
      actions={
        <>
          {cancel}
          <Button id={`${ID}-start`} type="submit" variant="tonal-kit" size="ui-small" className={ADK_TONAL_ON_DIALOG} disabled={!ready}>
            {ACC_EVAL_RUN_START}
          </Button>
        </>
      }
    >
      <Rows>
        {list.length > 1 ? (
          <FormSelectField
            id={`${ID}-dataset`}
            label={ACC_EVAL_RUN_DATASET}
            value={datasetId}
            onChange={setDatasetDraft}
            options={list.map((d) => {
              const displayName = datasetDisplayLabel(d, list);
              return {
                value: d.id,
                label: d.cases === null ? displayName : accEvalRunDatasetOption(displayName, d.cases),
              };
            })}
            autoFocus
          />
        ) : (
          <FactField id={`${ID}-dataset`} label={ACC_EVAL_RUN_DATASET}>
            {list[0].name}
          </FactField>
        )}
        <FormSelectField
          id={`${ID}-experiment`}
          label={ACC_EVAL_RUN_EXPERIMENT}
          tip={ACC_EVAL_RUN_EXPERIMENT_HELP}
          value={expValue}
          onChange={(value) => setExperimentDraft({ dataset: datasetId, value })}
          options={experimentOptions}
        />
        {savedExperimentsError && (
          <ErrorState
            id={`${ID}-experiments-error`}
            scope="inline"
            nested
            message={fill(ADK_SAVED_LOAD_FAILED, { message: savedExperimentsError.message })}
            onRetry={() => void savedExperimentsQuery.refetch()}
          />
        )}
        {expValue === EXP_NEW && (
          <FormTextField
            id={`${ID}-experiment-new`}
            label={ACC_EVAL_RUN_EXPERIMENT_NEW_LABEL}
            placeholder={ACC_EVAL_RUN_EXPERIMENT_NEW_PLACEHOLDER}
            tip={ACC_EVAL_RUN_EXPERIMENT_NEW_HELP}
            value={newExperimentSlug}
            onChange={(e) => setNewExperimentSlugDraft({ dataset: datasetId, value: e.target.value })}
            error={newExperimentError}
          />
        )}
        <EvalMetricsField
          baseId={ID}
          label={ACC_EVAL_RUN_METRICS}
          metrics={options}
          picked={picked}
          onChange={(name, on) => setPicked(new Set([...picked].filter((n) => n !== name).concat(on ? [name] : [])))}
          error={chosen.length ? undefined : ACC_EVAL_RUN_METRIC_NEEDED}
        />
        <FormTextField
          id={`${ID}-trials`}
          label={ACC_EVAL_RUN_TRIALS}
          tip={ACC_EVAL_RUN_TRIALS_HELP}
          type="number"
          min={1}
          step={1}
          inputMode="numeric"
          value={trialsValue}
          onChange={(e) => setTrialsDraft({ scope: scopeKey, value: e.target.value })}
          error={trialsError}
        />
        {configSource && (
          <Fact id={`${ID}-config`} label={ACC_EVAL_RUN_CONFIG_SOURCE}>
            <code className="break-all body-small text-ui-on-surface-variant" style={{ fontFamily: CODE_FONT_FAMILY }}>
              {configSource}
            </code>
          </Fact>
        )}
        {dataset?.cases !== null && dataset?.cases !== undefined && (
          <Fact id={`${ID}-cases`} label={ADK_EVAL_CASES}>
            <span className="tabular-nums">{dataset.cases}</span>
          </Fact>
        )}
        <Fact id={`${ID}-command`} label={ACC_EVAL_RUN_COMMAND}>
          <code className="break-all body-small text-ui-on-surface-variant" style={{ fontFamily: CODE_FONT_FAMILY }}>
            {evalRunCommand(start)}
          </code>
        </Fact>
      </Rows>
    </FormDialog>
  );
};

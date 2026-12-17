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

// The Eval runs page's view (runs/runsView.ts): a hook that returns the frame's
// slots (All runs, or the results of the runs the URL names). All runs lists every run with the saved experiments
// above it; a batch (`batch=<name>`, a Harbor job or `--experiment` name) is a filter that titles the page, and an old
// `experiment=<name>[&experimentDataset=<id>]` folder link is rewritten to the dataset or batch filter. The URL holds the
// state so a link shares it: `exp=<id>,<id>` (the runs in the results page), `base=<id>`, `headline=<metric>` and
// `case=<case>` (the case page, with `trial=<id>` and `step=<n>`; Escape and Back leave it),
// plus the runs table's search and filters (`q`, `datasetName`, `datasetVersion`, `batch`, `harnessName`, `model`, `status`,
// `score`, `cost`, `tokens`, `started`), `climb=<candidate>` for the progress chart, and `task=<case>` for one case across runs.
// The list shows every run from its totals; the runs a results page or the task view
// names are read with their trials when it opens.
import { OPENED_CASE_STATE, openedCase } from '../../../platform/core/state.ts';
import React, { useCallback, useEffect, useEffectEvent, useMemo, useState } from 'react';
import { ACC_SHORTCUTS, ACC_SHORTCUT_SKIP } from '../../../sdk/core/platform/shortcuts.ts';
import { useAccShortcuts } from '../../../contexts/accShortcuts.ts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocation, useNavigate } from 'react-router-dom';
import { agentId } from '../../../platform/core/runtimeScope.ts';
import { useHubClient } from '../../../platform/query/index.ts';
import {
  beginLocalWrite,
  invalidateDomains,
  type LocalInvalidationHandle,
} from '../../../platform/query/domainInvalidation.ts';
import { isFixtureTransport, type EvalExperimentRecord } from '../../../hub/index.ts';
import { evalMetricsQuery } from '../../../platform/evals/evalDatasetList.ts';
import {
  ACC_AGENTS_COLS_EDIT,
  ADK_EXP_COMPARE_TITLE,
  ADK_EXP_HEADLINE,
  ADK_EXP_READING,
  ADK_NAV_EVAL_RUNS,
  ADK_PAGE_LOADING,
  ADK_EXP_LOADING_TRIALS,
  ADK_EXP_TRIALS_FAILED,
  ADK_EXP_TASK_TITLE,
  adkExpClimbCount,
} from '../../../copy.ts';
import {
  ACC_EVAL_START_BODY,
  ACC_EVAL_START_CMD_RUN,
  ACC_EVAL_START_TITLE,
  ADK_EXP_BASELINE_CLEARED_TOAST,
  ADK_EXP_CASE_SWITCHER_LABEL,
  ADK_EXP_CLEAR_BASELINE_ACTION,
  ADK_EXP_COMPARE,
  ADK_EXP_COMPARE_LATEST_TIP,
  ADK_EXP_COMPARE_WITH_PREVIOUS,
  adkExpCompareCount,
  ADK_EXP_DATASET_MENU,
  ADK_EXP_DATASET_PREFIX,
  ADK_EXP_HEADLINE_PREFIX,
  ADK_EXP_LABELS_BLIND_DISABLE,
  ADK_EXP_LABELS_BLIND_ENABLE,
  ADK_EXP_REMOVED_TOAST,
  ADK_EXP_RENAME_ACTION,
  ADK_EXP_RUN_SWITCHER_LABEL,
  ADK_EXP_DELETE_ACTION,
  ADK_EXP_SAVE_ACTION,
  ADK_EXP_SAVE_NEW_ACTION,
  ADK_EXP_TAB_CASES,
  ADK_EXP_TAB_CONFIGURATION,
  ADK_EXP_TAB_LIST_LABEL,
  ADK_EXP_UNDO_ACTION,
  ADK_EXP_UPDATE_ACTION,
  ADK_EXP_UPDATE_FAILED,
  ADK_EXP_UPDATE_NEED_VERSION,
  ADK_EXP_UPDATE_OFF_DATASET,
  ADK_EXP_UPDATED_TOAST,
  ADK_EXP_UPDATING,
  ADK_SAVED_NOT_FOUND,
} from '../../../copy/eval.ts';
import { useCapabilities } from '../../../platform/shared/capabilitiesStore.ts';
import { toast } from '../../../sdk/patterns/toast/toastStore.ts';
import { Button } from '../../../ui/foundation/Button.tsx';
import { Menu } from '../../../ui/menu/Menu.tsx';
import { MenuItem } from '../../../ui/menu/MenuItem.tsx';
import { Icon } from '../../../styles/Icons.tsx';
import { Tooltip } from '../../../ui/tooltip/Tooltip.tsx';
import { HeaderIconButton } from '../../../ui/shared/HeaderIconButton.tsx';
import { relativeTime } from '../../../platform/core/format.ts';
import { SubTabs, subTabPanelProps } from '../../../platform/shared/SubTabs.tsx';
import type { MoreMenuItem } from '../../../ui/shared/MoreMenu.tsx';
import { AddToExperimentDialog } from './AddToExperimentDialog.tsx';
import { RenameExperimentDialog } from './RenameExperimentDialog.tsx';
import { DeleteExperimentDialog } from './DeleteExperimentDialog.tsx';
import { SaveExperimentDialog, sharedDatasetVersion } from './SaveExperimentDialog.tsx';
import { AsyncSurface, type AsyncSource } from '../../../platform/asyncState/index.ts';
import { ErrorState, PillSelect } from '../../../platform/shared/PageFrame.tsx';
import { useEvalSelection } from '../../../platform/evals/EvalBits.tsx';
import { isEvalRunActive, useEvalRunJob } from '../dialogs/evalRunJobStore.ts';
import type { EvalRunsContext, EvalRunsSlots } from '../runs/runsView.ts';
import { evalRunDetailQueryOptions, parseTrajectoryParam, refreshAgentEvals, useAgentEvalRuns, useAgentEvals, useEvalRunDetails, useKeptEvalRuns } from '../../../platform/evals/evalsSource.ts';
import type { EvalRun } from '../../../platform/evals/evalRunModel.ts';
import { legacyFolderFilters } from './experimentFilters.ts';
import {
  buildModel,
  criteriaOf,
  defaultBaseline,
  evalMetricDisplay,
  headlineOf,
  needsTrials,
  previousRun,
  runName,
  type CaseFilter,
  type EvalRunModel,
} from '../../../platform/evals/experimentStats.ts';
import { experimentsErrorText, runDisplayStatusLabel } from './ExperimentBits.tsx';
import { EXP_ID, EvalRunsKpiSkeleton, ExperimentsListBody, activeDatasetOf, compareBlock, evalRunsSkeletonTable, filtersFromParams } from './ExperimentsList.tsx';
import {
  isSavedExperimentDiverged,
  resolveSaved,
  savedExperimentKey,
  savedExperimentsKey,
  savedOpenParams,
  useSavedExperiment,
  useSavedExperiments,
  type SavedExperiment,
} from './savedExperiments.ts';
import { fill } from '../../../platform/shared/evalFormat.ts';
import { DEFAULT_CASE_SORT, ResultsCases, ResultsChips, ResultsConfig, ResultsSummary, caseSortColumns, orderedCases, resultsCasesSkeleton, type ResultsContext } from './ExperimentResults.tsx';
import { ComparePanes, CompareSummary, CompareSwap, compareCaseOrder } from './ExperimentCompare.tsx';
import { trialShort } from './ExperimentBits.tsx';
import { useTableSort } from '../../../ui/shared/table/useTableSort.ts';
import { viewModeOf, viewParamOf } from '../../../platform/traces/modes.ts';
import { CaseActions, CaseBody, caseTraceControls, useCase, type CaseUrl } from './ExperimentCase.tsx';
import { TASK_PAGE, TaskBody, taskCandidates } from './ExperimentTask.tsx';

const PENDING_RUNS_SOURCE: AsyncSource<never, Error> = {
  data: undefined,
  isPending: true,
  error: null,
};

const UNREACHABLE_RUNS_EMPTY = {
  scene: 'evals',
  scope: 'page',
  title: ACC_EVAL_START_TITLE,
  body: ACC_EVAL_START_BODY || ADK_EXP_READING,
  command: ACC_EVAL_START_CMD_RUN,
} as const;

/**
 * The page while the runs are read: the page the runs fill, Key metrics over the runs table, the
 * same one the list's own read draws, so the page does not change while the reads hand over. No words on screen.
 */
export const ReadingRuns: React.FC<{ id: string; app?: string }> = ({ id, app }) => (
  <AsyncSurface
    id={id}
    source={PENDING_RUNS_SOURCE}
    loading={{
      id,
      shape: 'table',
      label: ADK_PAGE_LOADING,
      table: evalRunsSkeletonTable(),
      lead: <EvalRunsKpiSkeleton app={app} />,
    }}
    empty={UNREACHABLE_RUNS_EMPTY}
  >
    {() => null}
  </AsyncSurface>
);

/** The agent's experiments: route 6 through the lane's adapter, grouped once into the model the views read. */
export function useExperimentsData(app: string, enabled: boolean, active: boolean) {
  // The list call says how many runs there are; the runs' cases come with the second read.
  useKeptEvalRuns(app, enabled);
  const client = useQueryClient();
  const hub = useHubClient();
  const runs = useAgentEvalRuns(app, { enabled });
  const query = useAgentEvals(app, { enabled: enabled && active });
  const model = useMemo<EvalRunModel | null>(() => (query.data ? buildModel(query.data.runs) : null), [query.data]);
  return {
    query,
    runs,
    refresh: () => refreshAgentEvals(client, app, hub).then(() => undefined),
    evals: query.data ?? null,
    model,
    count: model?.runs.length ?? runs.data?.count ?? 0,
    notes: query.data?.notes ?? runs.data?.notes ?? [],
  };
}

export type ExperimentsData = ReturnType<typeof useExperimentsData>;

/** Merge runs read in full (`eval-runs-show/v1`) into the list's runs, preferring the list's cross-run `evalVerdict`. */
const withTrials = (runs: readonly EvalRun[], loaded: readonly EvalRun[]): EvalRun[] => {
  const byId = new Map(loaded.map((r) => [r.runId, r]));
  return runs.map((r) => {
    const detail = byId.get(r.runId);
    if (!detail) return r;
    return r.evalVerdict ? { ...detail, evalVerdict: r.evalVerdict } : detail;
  });
};

/**
 * The runs the URL names, all on one dataset and compatible dataset version, the baseline first. Null when it names
 * none. When `?exp=` is absent and `activeSaved` is valid, resolves its live runs with its baseline first. The version
 * anchor is the requested `base` run (when it has one), else the first run on that dataset with a version, so an
 * unversioned first run never lets two different versions compare side by side.
 */
function resolveSelection(model: EvalRunModel, params: URLSearchParams, activeSaved?: SavedExperiment | null) {
  const named = (params.get('exp') ?? '')
    .split(',')
    .map((id) => model.byId.get(id))
    .filter((e): e is NonNullable<typeof e> => !!e);
  if (!named.length) {
    if (!activeSaved || activeSaved.invalid || !activeSaved.runs.length) return null;
    const base = activeSaved.baseline ?? activeSaved.runs[0];
    const group = model.datasets.find((g) => g.dataset === base.dataset.id);
    if (!group) return null;
    return { group, exps: [base, ...activeSaved.runs.filter((e) => e !== base)] };
  }
  const requestedBase = named.find((e) => e.runId === params.get('base')) ?? null;
  const dataset = (requestedBase ?? named[0]).dataset.id;
  const onDataset = named.filter((e) => e.dataset.id === dataset);
  const anchorVersion = requestedBase?.dataset.version ?? onDataset.find((e) => e.dataset.version)?.dataset.version ?? null;
  const inSet = anchorVersion ? onDataset.filter((e) => !e.dataset.version || e.dataset.version === anchorVersion) : onDataset;
  const base =
    (requestedBase && inSet.includes(requestedBase) ? requestedBase : null) ??
    (activeSaved && !activeSaved.baseline ? inSet[0] : defaultBaseline(inSet));
  const group = model.datasets.find((g) => g.dataset === base.dataset.id)!;
  return { group, exps: [base, ...inSet.filter((e) => e !== base)] };
}

export function useExperimentsView(ctx: EvalRunsContext, data: ExperimentsData, active: boolean): EvalRunsSlots | null {
  const hub = useHubClient();
  const { app, params, update } = ctx;
  const agent = agentId(app);
  const queryClient = useQueryClient();
  const caps = useCapabilities({ params });
  const selection = useEvalSelection();
  const [filter, setFilter] = useState<CaseFilter>('all');
  const [saveOpenFor, setSaveOpenFor] = useState<string | null>(null);
  const [renameOpen, setRenameOpen] = useState(false);
  // A saved experiment picked from a Saved experiments row's More (All runs), or Compare's own More (Delete).
  const [renameTarget, setRenameTarget] = useState<SavedExperiment | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SavedExperiment | null>(null);
  const [updatingSaved, setUpdatingSaved] = useState(false);
  const [addToDraft, setAddToDraft] = useState<{ runs: readonly EvalRun[]; targets: readonly SavedExperiment[] } | null>(null);
  const [dismissedSavedId, setDismissedSavedId] = useState<string | null>(null);
  const [singleRunTab, setSingleRunTab] = useState<'cases' | 'configuration'>('cases');
  const [caseColsOpen, setCaseColsOpen] = useState(false);
  const [caseColsSeq, setCaseColsSeq] = useState(0);
  const [compareAnchor, setCompareAnchor] = useState<HTMLElement | null>(null);
  const stepParam = Number(params.get('step'));
  const caseUrl: CaseUrl = {
    caseRun: params.get('caseRun'),
    trial: params.get('trial'),
    step: params.get('step') && Number.isInteger(stepParam) ? stepParam : null,
    view: params.get('view') ? viewModeOf(params.get('view')) : null,
    blind: params.get('blind') === '1',
    set: (p) =>
      update({
        ...(p.caseRun !== undefined && { caseRun: p.caseRun }),
        ...(p.trial !== undefined && { trial: p.trial }),
        ...(p.step !== undefined && { step: p.step === null ? null : String(p.step) }),
        ...(p.view !== undefined && { view: p.view ? viewParamOf(p.view) : null }),
        ...(p.blind !== undefined && { blind: p.blind ? '1' : null }),
      }),
  };
  const [taskShown, setTaskShown] = useState(TASK_PAGE);
  const { evals, query } = data;
  const listModel = data.model;
  const listFilters = useMemo(() => filtersFromParams(params), [params]);
  const savedParam = params.get('saved');
  if (dismissedSavedId && savedParam !== dismissedSavedId) {
    setDismissedSavedId(null);
  }
  const effectiveSavedParam = savedParam && savedParam !== dismissedSavedId ? savedParam : null;
  const task = params.get('exp') || effectiveSavedParam ? null : params.get('task');
  // Another task, or other filters, start the reads over from the first page.
  const taskKey = JSON.stringify([task, filtersFromParams(params), params.get('headline')]);
  const [taskKeySeen, setTaskKeySeen] = useState(taskKey);
  if (taskKeySeen !== taskKey) {
    setTaskKeySeen(taskKey);
    setTaskShown(TASK_PAGE);
  }
  const savedQuery = useSavedExperiments(active ? agent : '');
  const savedFromList = effectiveSavedParam ? (savedQuery.data?.find((r) => r.experiment_id === effectiveSavedParam) ?? null) : null;
  const needSingleSaved = Boolean(active && effectiveSavedParam && !savedFromList && !savedQuery.isLoading);
  const singleSavedQuery = useSavedExperiment(needSingleSaved ? agent : '', needSingleSaved ? effectiveSavedParam : null);
  const activeSavedRecord =
    savedFromList ?? (effectiveSavedParam && singleSavedQuery.data?.experiment_id === effectiveSavedParam ? singleSavedQuery.data : null);
  const waitingForSaved = Boolean(
    effectiveSavedParam && !params.get('exp') && !activeSavedRecord && (savedQuery.isLoading || (needSingleSaved && singleSavedQuery.isLoading)),
  );
  const saved = useMemo(() => (listModel && savedQuery.data ? savedQuery.data.map((r) => resolveSaved(listModel, r)) : []), [listModel, savedQuery.data]);
  const activeSavedList = useMemo(() => (listModel && activeSavedRecord ? resolveSaved(listModel, activeSavedRecord) : null), [listModel, activeSavedRecord]);
  const taskSavedRunIds = useMemo(() => {
    if (listFilters.savedExp === 'all') return null;
    const match = saved.find((s) => s.id === listFilters.savedExp);
    return new Set(match ? match.runs.map((r) => r.runId) : []);
  }, [saved, listFilters.savedExp]);
  // The runs the task view reads, newest first, a page at a time.
  const taskAll = active && listModel && task ? taskCandidates(listModel, listFilters, params.get('headline'), taskSavedRunIds) : [];
  const taskReading = taskAll.slice(0, taskShown);
  // An old `?trajectory=` link names a run and one of its trials: the run's trials say which case that is.
  const legacyTrajectory = params.get('trajectory');
  const legacyIds = parseTrajectoryParam(legacyTrajectory);
  const legacyRun = active && listModel && legacyIds ? listModel.runs.filter((e) => e.runId === legacyIds.runId) : [];
  // The runs the URL opens that the list gave without trials: read each once. By id, not page order: a Swap reorders the
  // same runs, so the reads, the model and every stat and comparison it has read stay as they are.
  const missing =
    active && listModel
      ? [...new Set([...(resolveSelection(listModel, params, activeSavedList)?.exps ?? []), ...taskReading, ...legacyRun].filter(needsTrials).map((e) => e.runId))].sort()
      : [];
  const details = useEvalRunDetails(app, missing);
  const loadedKey = details.loaded.map((r) => r.runId).join(',');
  const model = useMemo(
    () => (listModel && evals && details.loaded.length ? buildModel(withTrials(evals.runs, details.loaded)) : listModel),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the loaded runs are cached query data, named by `loadedKey`.
    [listModel, evals, loadedKey],
  );
  const activeSaved = useMemo(() => (model && activeSavedRecord ? resolveSaved(model, activeSavedRecord) : null), [model, activeSavedRecord]);
  const activeValidSaved = activeSaved && !activeSaved.invalid && activeSaved.runs.length > 0 ? activeSaved : null;
  const picked = active && model ? resolveSelection(model, params, activeValidSaved) : null;
  const metricCatalogQuery = useQuery({
    ...evalMetricsQuery(hub, agent),
    select: (doc) => doc.metrics,
    enabled: Boolean(active && agent),
  });
  const activeRunJob = isEvalRunActive(useEvalRunJob(agent));
  const pickedCriteria = picked ? criteriaOf(picked.exps) : [];
  const viewCriteria = picked ? (pickedCriteria.length ? pickedCriteria : picked.group.criteria) : [];
  const headline = picked ? headlineOf(viewCriteria, params.get('headline')) : '';
  const caseParam = params.get('case');

  const baselinePinned = !activeValidSaved || Boolean(activeValidSaved.baseline || params.get('base'));
  const results: ResultsContext | null = picked
    ? {
        model: model!,
        group: picked.group,
        exps: picked.exps,
        headline,
        metricCatalog: metricCatalogQuery.data,
        baselinePinned,
        current: caseParam,
        onBase: (id) => update({ base: id, exp: [id, ...picked.exps.filter((e) => e.runId !== id).map((e) => e.runId)].join(',') }),
        onAdd: (id) => update({ exp: [...picked.exps.map((e) => e.runId), id].join(','), base: baselinePinned ? (picked.exps[0]?.runId ?? null) : null }),
        onRemove: (id) => {
          const removed = picked.exps.find((e) => e.runId === id);
          const prevSaved = params.get('saved');
          const prevExp = params.get('exp');
          const prevBase = params.get('base');
          const rest = picked.exps.filter((e) => e.runId !== id);
          update({
            ...(rest.length === 0 ? { saved: null } : {}),
            exp: rest.map((e) => e.runId).join(',') || null,
            base: rest[0] && baselinePinned ? rest[0].runId : null,
          });
          if (removed) {
            toast.show(fill(ADK_EXP_REMOVED_TOAST, { name: runName(removed) }), {
              id: `${EXP_ID}-remove-undo`,
              variant: 'inverse',
              action: {
                label: ADK_EXP_UNDO_ACTION,
                onClick: () => update({ saved: prevSaved, exp: prevExp, base: prevBase }),
              },
            });
          }
        },
        onOpenCase: (name, runId) =>
          update(
            {
              case: name || null,
              caseRun: name && runId && runId !== picked.exps[0]?.runId ? runId : null,
              trial: null,
              step: null,
            },
            name ? { push: true, state: OPENED_CASE_STATE } : undefined,
          ),
        onHeadline: (metric) => update({ headline: metric }),
      }
    : null;
  // The cases open in their default order; a header sorts them, and J and K walk what the table shows.
  const caseTable = useTableSort({
    id: 'adk-eval-cases',
    columns: results ? caseSortColumns(results) : [],
    rows: results ? orderedCases(results, filter, DEFAULT_CASE_SORT) : [],
    initial: null,
  });
  // J and K walk what the page shows: one run's cases table in its header's order, Compare's cases group by group.
  const order = results && results.exps.length > 1 ? compareCaseOrder(results) : caseTable.rows;
  // The page's case: one the lead run or any run of the page has. An old `?trajectory=` link is rewritten first, so no case opens on its default trial meanwhile.
  const openCase = results && caseParam && !legacyTrajectory && results.exps.some((e) => e.cases.has(caseParam)) ? caseParam : null;
  const caseView = useCase(results, app, openCase, caseUrl.trial, caseUrl.caseRun);
  const at = openCase ? order.indexOf(openCase) : -1;
  const prev = at > 0 ? order[at - 1] : null;
  const next = at >= 0 && at < order.length - 1 ? order[at + 1] : null;

  // Opening a case pushed an entry (`OPENED_CASE_STATE`): leaving goes back to the cases, a link that opened on one just drops it.
  const location = useLocation();
  const goBack = useNavigate();
  const pushed = openedCase(location.state);
  const closeCase = useCallback(
    () => (pushed ? goBack(-1) : update({ case: null, caseRun: null, trial: null, step: null, view: null, blind: null })),
    [pushed, goBack, update],
  );

  // J and K walk the cases and Escape leaves the page, unless a field, a menu or a dialog has the key, or a modal is
  // open (the product's shortcut rule, `contexts/accShortcuts.ts`). None marks the key handled, as before.
  useAccShortcuts(
    [
      { keys: ACC_SHORTCUTS.leaveCase, skipInside: ACC_SHORTCUT_SKIP.dialogOrMenu, preventDefault: false, run: () => closeCase() },
      { keys: ACC_SHORTCUTS.nextCase, skipInside: ACC_SHORTCUT_SKIP.dialogOrMenu, preventDefault: false, when: () => !!next, run: () => next && update({ case: next, trial: null, step: null }) },
      { keys: ACC_SHORTCUTS.previousCase, skipInside: ACC_SHORTCUT_SKIP.dialogOrMenu, preventDefault: false, when: () => !!prev, run: () => prev && update({ case: prev, trial: null, step: null }) },
    ],
    { enabled: !!openCase },
  );

  // An old `?trajectory=` link becomes the case page of its trial: its run, case, trial and step. One that names nothing
  // this agent has (a bad id, a run or trial it lacks) is dropped, and the link lands on what else it names.
  const readingList = query.isFetching;
  const readExpParam = useEffectEvent(() => params.get('exp') ?? '');
  useEffect(() => {
    if (!active || !legacyTrajectory || !model) return;
    const ids = parseTrajectoryParam(legacyTrajectory);
    if (!ids) return void update({ trajectory: null, step: null });
    if (details.loading) return;
    for (const e of model.runs.filter((x) => x.runId === ids.runId)) {
      const trial = e.trials.find((t) => t.trajectory_id === ids.trajectoryId);
      if (!trial) continue;
      const listed = readExpParam().split(',').filter(Boolean);
      return void update({ trajectory: null, exp: (listed.includes(e.runId) ? listed : [e.runId]).join(','), base: e.runId, case: trial.case, caseRun: null, trial: trialShort(trial.trial) });
    }
    // A kept or cached list can predate the run the link names: wait for the live read before giving up on it.
    if (!readingList) update({ trajectory: null, step: null });
  }, [active, legacyTrajectory, model, details.loading, readingList, update]);

  // An old `?experiment=` folder link (interim) becomes All runs' dataset or batch filter once the runs load.
  const legacyFolder = params.get('experiment');
  const resolveLegacyFolder = useEffectEvent((runs: readonly EvalRun[]) => legacyFolderFilters(runs, params));
  useEffect(() => {
    if (!active || legacyFolder === null || !listModel) return;
    const change = resolveLegacyFolder(listModel.runs);
    if (change) update(change);
  }, [active, legacyFolder, listModel, update]);

  if (!active) return null;

  if (query.isLoading || !model || !evals) {
    const pending = query.isLoading || (!model && !query.error);
    const listLoadSource: AsyncSource<boolean, Error> = {
      data: undefined,
      isPending: pending,
      error: pending ? null : ((query.error as Error | null) ?? new Error('')),
      retry: () => void query.refetch(),
    };
    return {
      title: ADK_NAV_EVAL_RUNS,
      body: (
        <AsyncSurface
          id={EXP_ID}
          source={listLoadSource}
          resetKey={app}
          loading={{
            id: `${EXP_ID}-loading`,
            shape: 'table',
            label: ADK_PAGE_LOADING,
            table: evalRunsSkeletonTable(),
            lead: <EvalRunsKpiSkeleton app={app} />,
          }}
          error={(err, retry) => (
            <ErrorState id={`${EXP_ID}-error`} message={experimentsErrorText(err)} onRetry={retry} />
          )}
          empty={UNREACHABLE_RUNS_EMPTY}
        >
          {() => null}
        </AsyncSurface>
      ),
    };
  }

  const canUpdateSaved =
    caps.canWrite &&
    typeof hub.updateEvalExperiment === 'function' &&
    (hub.canSaveEvalExperiment ? hub.canSaveEvalExperiment(agent) : true);
  const canDeleteSaved =
    caps.canWrite &&
    typeof hub.deleteEvalExperiment === 'function' &&
    (hub.canSaveEvalExperiment ? hub.canSaveEvalExperiment(agent) : true);
  // Back returns to All runs with its active filters preserved in the URL.
  const backToRuns = () => update({ saved: null, exp: null, base: null, case: null, caseRun: null, view: null });

  if (waitingForSaved) {
    return {
      title: ADK_NAV_EVAL_RUNS,
      back: { onClick: backToRuns },
      body: <ReadingRuns id={`${EXP_ID}-saved-loading`} app={app} />,
    };
  }

  if (effectiveSavedParam && !params.get('exp') && !results) {
    const readError = (singleSavedQuery.error ?? savedQuery.error) as Error | null;
    const isNotFound = (readError as { status?: number } | null)?.status === 404;
    const message =
      activeSaved?.invalid ??
      (readError
        ? isNotFound
          ? readError.message || fill(ADK_SAVED_NOT_FOUND, { id: effectiveSavedParam })
          : experimentsErrorText(readError)
        : fill(ADK_SAVED_NOT_FOUND, { id: effectiveSavedParam }));
    return {
      title: activeSaved?.name || effectiveSavedParam,
      back: { onClick: backToRuns },
      body: (
        <ErrorState
          id={`${EXP_ID}-saved-error`}
          message={message}
          onRetry={
            readError && !isNotFound
              ? () => {
                  if (singleSavedQuery.error) void singleSavedQuery.refetch();
                  else void savedQuery.refetch();
                }
              : undefined
          }
        />
      ),
    };
  }

  if (task && !results) {
    return {
      title: fill(ADK_EXP_TASK_TITLE, { name: task }),
      back: { onClick: () => update({ task: null }) },
      body: (
        <TaskBody
          model={model}
          task={task}
          reading={taskReading.map((e) => model.byId.get(e.runId) ?? e)}
          total={taskAll.length}
          headlineParam={params.get('headline')}
          loading={details.loading}
          error={details.error}
          onMore={() => setTaskShown((n) => n + TASK_PAGE)}
          onOpen={(id) => update({ task: null, saved: null, exp: id, base: id, case: task }, { push: true })}
        />
      ),
    };
  }

  if (!results) {
    // All runs: scoped to one dataset at a time, defaulting to the most recently active dataset.
    // Batch and Experiments are in-place column filters, so the page keeps its Evaluations title.
    const activeDataset = activeDatasetOf(model, listFilters, saved);
    const activeGroup = activeDataset ? (model.datasets.find((g) => g.dataset === activeDataset) ?? null) : null;
    const openCompare = (ids: string[]) => {
      const exps = ids.map((id) => model.byId.get(id)).filter((e): e is EvalRun => !!e);
      if (exps.length < 2) return;
      const base = defaultBaseline(exps);
      const ordered = [base, ...exps.filter((e) => e !== base)];
      selection.clear();
      update({ saved: null, exp: ordered.map((e) => e.runId).join(','), base: base.runId, case: null }, { push: true });
    };
    const selectedExps = [...selection.selected].map((id) => model.byId.get(id)).filter((e): e is EvalRun => !!e);
    const selectedBlock = selectedExps.length >= 2 ? compareBlock(selectedExps) : null;
    const latestPair: [EvalRun, EvalRun] | null = (() => {
      const runs = (activeGroup?.runs ?? []).filter((r) => r.finished || r.stopped);
      for (let i = 0; i < runs.length; i += 1) {
        const newer = runs[i];
        const older = runs.slice(i + 1).find((r) => !newer.dataset.version || !r.dataset.version || newer.dataset.version === r.dataset.version);
        if (older) return [older, newer];
      }
      return null;
    })();
    const compareButton =
      selectedExps.length >= 2 ? (
        <Tooltip content={selectedBlock ?? ''} disabled={!selectedBlock}>
          <span className="inline-flex">
            <Button
              type="button"
              variant="tonal-kit"
              size="ui-small"
              disabled={Boolean(selectedBlock)}
              icon={<Icon>compare_arrows</Icon>}
              onClick={() => openCompare(selectedExps.map((e) => e.runId))}
            >
              {adkExpCompareCount(selectedExps.length)}
            </Button>
          </span>
        </Tooltip>
      ) : latestPair ? (
        <Tooltip content={ADK_EXP_COMPARE_LATEST_TIP}>
          <Button type="button" variant="tonal-kit" size="ui-small" icon={<Icon>compare_arrows</Icon>} onClick={() => openCompare(latestPair.map((e) => e.runId))}>
            {ADK_EXP_COMPARE}
          </Button>
        </Tooltip>
      ) : null;
    const datasetPicker =
      model.datasets.length > 1 && activeDataset ? (
        <PillSelect
          id={`${EXP_ID}-dataset`}
          label={ADK_EXP_DATASET_MENU}
          prefix={ADK_EXP_DATASET_PREFIX}
          compact
          value={activeDataset}
          onChange={(v) => {
            selection.clear();
            update({ datasetName: v, datasetVersion: null, batch: null, savedExp: null, climb: null });
          }}
          options={model.datasets.map((g) => {
            const runsText = adkExpClimbCount(g.runs.length);
            return {
              value: g.dataset,
              label: g.datasetName,
              supporting: g.datasetName !== g.dataset ? `${g.dataset}, ${runsText}` : runsText,
            };
          })}
        />
      ) : null;
    const hasControls = Boolean(datasetPicker || compareButton);
    return {
      title: ADK_NAV_EVAL_RUNS,
      activeDataset,
      controls: hasControls ? (
        <>
          {datasetPicker &&
            (activeGroup && activeGroup.datasetName !== activeGroup.dataset ? (
              <Tooltip content={activeGroup.dataset}>
                <span className="inline-flex">{datasetPicker}</span>
              </Tooltip>
            ) : (
              datasetPicker
            ))}
          {compareButton}
        </>
      ) : undefined,
      body: (
        <>
          <ExperimentsListBody
            app={app}
            evals={evals}
            model={model}
            headlineParam={params.get('headline')}
            metricCatalog={metricCatalogQuery.data}
            activeRunJob={activeRunJob}
            selection={selection}
            filters={listFilters}
            climbCandidate={params.get('climb')}
            onFilters={update}
            onOpen={(id) => update({ saved: null, exp: id, base: id, case: null }, { push: true })}
            onPrefetchRun={(exp) => {
              if ((exp.finished || exp.stopped) && !isFixtureTransport(hub) && typeof hub.getEvalRun === 'function') {
                void queryClient.prefetchQuery(evalRunDetailQueryOptions(hub, app, exp.runId, exp));
              }
            }}
            onCompare={(ids) => {
              const exps = ids.map((id) => model.byId.get(id)!);
              const base = defaultBaseline(exps);
              const ordered = [base, ...exps.filter((e) => e !== base)];
              selection.clear();
              update({ saved: null, exp: ordered.map((e) => e.runId).join(','), base: base.runId, case: null }, { push: true });
            }}
            saved={saved}
            savedError={(savedQuery.error as Error | null) ?? null}
            onRetrySaved={() => void savedQuery.refetch()}
            onOpenSaved={(sv) => {
              if (sv.invalid || !sv.runs.length) return;
              selection.clear();
              update({ ...savedOpenParams(sv), case: null }, { push: true });
            }}
            canAddToExperiment={canUpdateSaved}
            onAddToExperiment={(runs, targets) => setAddToDraft({ runs, targets })}
            onRenameSaved={canUpdateSaved ? setRenameTarget : undefined}
            onDeleteSaved={canDeleteSaved ? setDeleteTarget : undefined}
          />
          {renameTarget && canUpdateSaved && (
            <RenameExperimentDialog key={renameTarget.id} app={app} open experiment={renameTarget} onClose={() => setRenameTarget(null)} />
          )}
          {canDeleteSaved && <DeleteExperimentDialog app={app} experiment={deleteTarget} onClose={() => setDeleteTarget(null)} />}
          {addToDraft && (
            <AddToExperimentDialog
              key={`${addToDraft.runs.map((r) => r.runId).join(',')}|${addToDraft.targets.map((t) => t.id).join(',')}`}
              app={app}
              open
              runs={addToDraft.runs}
              targets={addToDraft.targets}
              onClose={() => setAddToDraft(null)}
              onAdded={() => selection.clear()}
            />
          )}
        </>
      ),
    };
  }

  const base = results.exps[0];
  const single = results.exps.length === 1;
  const runTitle = activeValidSaved ? activeValidSaved.name : single ? runName(base) : ADK_EXP_COMPARE_TITLE;
  if (details.loading || details.error) {
    const trialsPending = !details.error && details.loading;
    const trialsSource: AsyncSource<boolean, Error> = {
      data: undefined,
      isPending: trialsPending,
      error: trialsPending ? null : (details.error ?? new Error('')),
      retry: details.retry,
    };
    return {
      title: runTitle,
      back: { onClick: backToRuns },
      body: (
        <AsyncSurface
          id={`${EXP_ID}-trials`}
          source={trialsSource}
          resetKey={results.exps.map((e) => e.runId).join(',')}
          loading={{ id: `${EXP_ID}-trials-loading`, shape: 'table', label: ADK_EXP_LOADING_TRIALS, table: resultsCasesSkeleton(results) }}
          error={(err, retry) => (
            <ErrorState id={`${EXP_ID}-trials-error`} message={fill(ADK_EXP_TRIALS_FAILED, { message: err.message })} onRetry={retry} />
          )}
          empty={UNREACHABLE_RUNS_EMPTY}
        >
          {() => null}
        </AsyncSurface>
      ),
    };
  }
  // A case is one page, in the lead run: the case's header and trajectory in one column, nothing beside it.
  if (openCase) {
    const traceControls = caseTraceControls(caseView);
    const caseOptions = order.map((caseName) => {
      const cs = results.model.stats(base, headline).cases.get(caseName);
      const scoreText =
        !caseUrl.blind && cs && cs.total && headline
          ? evalMetricDisplay([base], headline, cs.mean, metricCatalogQuery.data).formatted
          : undefined;
      return {
        value: caseName,
        label: caseName,
        ...(scoreText ? { supporting: scoreText } : {}),
      };
    });
    const caseSwitcher =
      caseOptions.length > 1 ? (
        <PillSelect
          id={`${EXP_ID}-case-switcher`}
          label={ADK_EXP_CASE_SWITCHER_LABEL}
          compact
          value={openCase}
          onChange={(name) => update({ case: name, trial: null, step: null })}
          options={caseOptions}
        />
      ) : undefined;
    return {
      title: openCase,
      caseName: openCase,
      back: { onClick: closeCase },
      subviewParents: [{ label: runTitle, onBack: closeCase }],
      controls: caseSwitcher,
      actions: (
        <>
          <CaseActions
            prev={prev}
            next={next}
            onOpen={(name) => update({ case: name, trial: null, step: null })}
            onTask={() => update({ task: openCase, datasetName: base.dataset.id, saved: null, exp: null, base: null, case: null, caseRun: null, trial: null, step: null, view: null, blind: null }, { push: true })}
          />
          {traceControls.actions}
        </>
      ),
      primary: traceControls.primary,
      more: [
        {
          id: `${EXP_ID}-case-blind-toggle`,
          label: caseUrl.blind ? ADK_EXP_LABELS_BLIND_DISABLE : ADK_EXP_LABELS_BLIND_ENABLE,
          icon: caseUrl.blind ? 'visibility' : 'visibility_off',
          onSelect: () => caseUrl.set({ blind: !caseUrl.blind }),
        },
      ],
      body: <CaseBody c={results} app={app} name={openCase} view={caseView} url={caseUrl} />,
    };
  }
  // Compare's order is the URL's: the first run is the baseline, so a drag or Swap that puts a run first makes it the baseline.
  // Every change of order glides: the runs' cards and chips travel to their new places.
  const reorder = (ids: string[]) => {
    const pin = baselinePinned || ids[0] !== results.exps[0]?.runId;
    update({ exp: ids.join(','), base: pin ? (ids[0] ?? null) : null });
  };
  const compareKey = results.exps.map((e) => e.runId).join(',');
  const saveOpen = saveOpenFor === compareKey;
  const diverged = activeValidSaved ? isSavedExperimentDiverged(activeValidSaved, results.exps, baselinePinned) : false;
  const currentVersion = sharedDatasetVersion(results.exps);
  const offSavedDataset = activeValidSaved ? results.exps.some((e) => e.dataset.id !== activeValidSaved.dataset) : false;
  const updateBlock = !activeValidSaved
    ? null
    : offSavedDataset
      ? fill(ADK_EXP_UPDATE_OFF_DATASET, { dataset: activeValidSaved.dataset, name: activeValidSaved.name })
      : !currentVersion || currentVersion !== activeValidSaved.version
        ? fill(ADK_EXP_UPDATE_NEED_VERSION, { version: activeValidSaved.version ?? '', name: activeValidSaved.name })
        : null;

  const syncUpdatedRecord = (updated: EvalExperimentRecord, localWrite?: LocalInvalidationHandle) => {
    queryClient.setQueryData(savedExperimentKey(agent, updated.experiment_id), updated);
    queryClient.setQueryData<EvalExperimentRecord[]>(savedExperimentsKey(agent), (prev) =>
      prev ? prev.map((e) => (e.experiment_id === updated.experiment_id ? updated : e)) : [updated],
    );
    void invalidateDomains(queryClient, hub, ['evals'], {
      agents: [agent],
      ...(localWrite ? { localWrite } : { local: true }),
      evalScope: 'experiments',
    });
  };

  const handleUpdateSaved = async () => {
    if (!activeValidSaved || !hub.updateEvalExperiment || updateBlock || updatingSaved) return;
    setUpdatingSaved(true);
    const localWrite = beginLocalWrite(['evals'], [agent]);
    try {
      const nextRunIds = [...new Set(results.exps.map((e) => e.runId))];
      const nextBaseline = results.exps[0]?.runId ?? null;
      const updated = await hub.updateEvalExperiment(agent, activeValidSaved.id, {
        run_ids: nextRunIds,
        ...(baselinePinned ? { baseline_run_id: nextBaseline } : {}),
      });
      syncUpdatedRecord(updated, localWrite);
      update({ saved: activeValidSaved.id, exp: null, base: null });
      toast.show(fill(ADK_EXP_UPDATED_TOAST, { name: activeValidSaved.name }), { variant: 'inverse' });
    } catch (err) {
      toast.show(fill(ADK_EXP_UPDATE_FAILED, { name: activeValidSaved.name, message: err instanceof Error ? err.message : String(err) }), { variant: 'inverse' });
    } finally {
      localWrite.cancel();
      setUpdatingSaved(false);
    }
  };

  const handleClearBaseline = async () => {
    if (!activeValidSaved || !hub.updateEvalExperiment || updatingSaved) return;
    setUpdatingSaved(true);
    const localWrite = beginLocalWrite(['evals'], [agent]);
    try {
      const updated = await hub.updateEvalExperiment(agent, activeValidSaved.id, { baseline_run_id: null });
      syncUpdatedRecord(updated, localWrite);
      const savedIds = new Set(activeValidSaved.runs.map((r) => r.runId));
      const currentIds = new Set(results.exps.map((e) => e.runId));
      const sameRunSet = savedIds.size === currentIds.size && [...currentIds].every((id) => savedIds.has(id));
      update({
        saved: activeValidSaved.id,
        base: null,
        ...(sameRunSet ? { exp: null } : {}),
      });
      toast.show(fill(ADK_EXP_BASELINE_CLEARED_TOAST, { name: activeValidSaved.name }), { variant: 'inverse' });
    } catch (err) {
      toast.show(fill(ADK_EXP_UPDATE_FAILED, { name: activeValidSaved.name, message: err instanceof Error ? err.message : String(err) }), { variant: 'inverse' });
    } finally {
      localWrite.cancel();
      setUpdatingSaved(false);
    }
  };

  const updatePrimary =
    activeValidSaved && diverged && canUpdateSaved
      ? (() => {
          const btn = (
            <Button
              id={`${EXP_ID}-update-experiment`}
              variant="tonal-kit"
              size="ui-small"
              disabled={Boolean(updateBlock) || updatingSaved}
              aria-description={updateBlock ?? undefined}
              onClick={() => void handleUpdateSaved()}
            >
              {updatingSaved ? ADK_EXP_UPDATING : ADK_EXP_UPDATE_ACTION}
            </Button>
          );
          return updateBlock ? (
            <Tooltip content={updateBlock}>
              <span className="inline-flex">{btn}</span>
            </Tooltip>
          ) : (
            btn
          );
        })()
      : undefined;

  const moreItems: MoreMenuItem[] = activeValidSaved
    ? [
        ...(canUpdateSaved
          ? [
              {
                id: `${EXP_ID}-rename-experiment`,
                label: ADK_EXP_RENAME_ACTION,
                icon: 'edit',
                onSelect: () => setRenameOpen(true),
              },
            ]
          : []),
        {
          id: `${EXP_ID}-save-as-new`,
          label: ADK_EXP_SAVE_NEW_ACTION,
          icon: 'save',
          onSelect: () => setSaveOpenFor(compareKey),
        },
        ...(canDeleteSaved
          ? [
              {
                id: `${EXP_ID}-delete-experiment`,
                label: ADK_EXP_DELETE_ACTION,
                icon: 'delete',
                onSelect: () => setDeleteTarget(activeValidSaved),
              },
            ]
          : []),
        ...(canUpdateSaved && activeValidSaved.baseline
          ? [
              {
                id: `${EXP_ID}-clear-baseline`,
                label: ADK_EXP_CLEAR_BASELINE_ACTION,
                icon: 'restart_alt',
                disabled: updatingSaved,
                onSelect: () => void handleClearBaseline(),
              },
            ]
          : []),
      ]
    : [];

  const saveDialog =
    saveOpen && (!single || activeValidSaved) ? (
      <SaveExperimentDialog
        key={compareKey}
        app={app}
        open
        exps={results.exps}
        onClose={() => setSaveOpenFor(null)}
        onSaved={(rec) => update({ saved: rec.experiment_id, exp: null, base: null })}
      />
    ) : null;

  const renameDialog =
    activeValidSaved && canUpdateSaved ? (
      <RenameExperimentDialog
        key={activeValidSaved.id}
        app={app}
        open={renameOpen}
        experiment={activeValidSaved}
        onClose={() => setRenameOpen(false)}
      />
    ) : null;

  // Delete from Compare confirms, then goes back to All runs (the experiment's runs stay there).
  const deleteDialog = canDeleteSaved ? (
    <DeleteExperimentDialog
      app={app}
      experiment={deleteTarget}
      onClose={() => setDeleteTarget(null)}
      onDeleted={(target) => {
        setDismissedSavedId(target.id);
        backToRuns();
      }}
    />
  ) : null;

  const headlineControl =
    viewCriteria.length > 1 ? (
      <PillSelect
        id={`${EXP_ID}-headline`}
        label={ADK_EXP_HEADLINE}
        prefix={ADK_EXP_HEADLINE_PREFIX}
        compact
        value={headline}
        onChange={(v) => update({ headline: v })}
        options={viewCriteria.map((n) => ({ value: n, label: n }))}
      />
    ) : undefined;

  const compatVersion = base.dataset.version ?? null;
  const compatRuns = compatVersion
    ? results.group.runs.filter((e) => !e.dataset.version || e.dataset.version === compatVersion)
    : results.group.runs;
  const runOptionSummary = (e: EvalRun): string => {
    const startedMs = e.started ? Date.parse(e.started) : NaN;
    const when = Number.isFinite(startedMs) ? relativeTime(startedMs) : null;
    const statusText = runDisplayStatusLabel(e);
    const scoreText = headline ? evalMetricDisplay([e], headline, model.stats(e, headline).score, metricCatalogQuery.data).formatted : null;
    return [when, statusText, scoreText && scoreText !== '–' ? scoreText : null].filter(Boolean).join(', ');
  };
  const singleRunSwitcher =
    single && compatRuns.length > 1 ? (
      <PillSelect
        id={`${EXP_ID}-run-switcher`}
        label={ADK_EXP_RUN_SWITCHER_LABEL}
        compact
        value={base.runId}
        onChange={(id) => {
          setCompareAnchor(null);
          update({ saved: null, exp: id, base: id, case: null });
        }}
        options={compatRuns.map((e) => ({
          value: e.runId,
          label: runName(e),
          supporting: runOptionSummary(e),
        }))}
      />
    ) : undefined;
  const otherCompatRuns = compatRuns.filter((e) => e.runId !== base.runId && (e.finished || e.stopped));
  const openSingleCompare = (target: EvalRun) => {
    const exps = [target, base];
    const chosenBase = defaultBaseline(exps);
    const ordered = [chosenBase, ...exps.filter((e) => e !== chosenBase)];
    setCompareAnchor(null);
    update({ saved: null, exp: ordered.map((e) => e.runId).join(','), base: chosenBase.runId, case: null }, { push: true });
  };
  const prevCompatRun = previousRun(compatRuns.filter((e) => e.finished || e.stopped), base) ?? otherCompatRuns[0] ?? null;
  const singleComparePrimary =
    single && (base.finished || base.stopped) && otherCompatRuns.length > 0 ? (
      otherCompatRuns.length === 1 ? (
        <Button
          id={`${EXP_ID}-compare-action`}
          variant="tonal-kit"
          size="ui-small"
          icon={<Icon>compare_arrows</Icon>}
          onClick={() => openSingleCompare(otherCompatRuns[0])}
        >
          {ADK_EXP_COMPARE}
        </Button>
      ) : (
        <>
          <Button
            id={`${EXP_ID}-compare-action`}
            variant="tonal-kit"
            size="ui-small"
            icon={<Icon>compare_arrows</Icon>}
            trailingIcon={<Icon>expand_more</Icon>}
            aria-haspopup="menu"
            aria-expanded={compareAnchor !== null}
            onClick={(e) => setCompareAnchor(e.currentTarget)}
          >
            {ADK_EXP_COMPARE}
          </Button>
          <Menu anchorEl={compareAnchor} open={compareAnchor !== null} onClose={() => setCompareAnchor(null)} className="max-w-[calc(100vw-32px)]">
            {prevCompatRun && (
              <MenuItem
                id={`${EXP_ID}-compare-prev-${prevCompatRun.runId}`}
                headline={fill(ADK_EXP_COMPARE_WITH_PREVIOUS, { name: runName(prevCompatRun) })}
                supportingText={runOptionSummary(prevCompatRun)}
                onClick={() => openSingleCompare(prevCompatRun)}
              />
            )}
            {otherCompatRuns
              .filter((e) => e !== prevCompatRun)
              .map((e) => (
                <MenuItem
                  key={e.runId}
                  id={`${EXP_ID}-compare-with-${e.runId}`}
                  headline={runName(e)}
                  supportingText={runOptionSummary(e)}
                  onClick={() => openSingleCompare(e)}
                />
              ))}
          </Menu>
        </>
      )
    ) : undefined;

  return {
    title: runTitle,
    back: { onClick: backToRuns },
    actions: results.exps.length === 2 ? <CompareSwap onSwap={() => reorder([results.exps[1].runId, results.exps[0].runId])} /> : undefined,
    primary: activeValidSaved
      ? updatePrimary
      : !single
        ? (
            <Button id={`${EXP_ID}-save-experiment`} variant="tonal-kit" size="ui-small" onClick={() => setSaveOpenFor(compareKey)}>
              {ADK_EXP_SAVE_ACTION}
            </Button>
          )
        : singleComparePrimary,
    more: moreItems.length ? moreItems : undefined,
    controls: single ? singleRunSwitcher : headlineControl,
    body: single ? (
      (() => {
        const runTabs = [
          { key: 'cases' as const, title: ADK_EXP_TAB_CASES, detail: String(base.cases.size) },
          { key: 'configuration' as const, title: ADK_EXP_TAB_CONFIGURATION },
        ];
        const activeRunTab = runTabs.find((t) => t.key === singleRunTab) ?? runTabs[0];
        return (
          <>
            <ResultsSummary c={results} />
            <div className="flex items-center justify-between gap-4">
              <SubTabs
                id={`${EXP_ID}-results-tabs`}
                label={ADK_EXP_TAB_LIST_LABEL}
                look="underline"
                current={activeRunTab}
                onOpen={(t) => {
                  if (t.key !== 'cases') setCaseColsOpen(false);
                  setSingleRunTab(t.key);
                }}
                tabs={runTabs}
              />
              {singleRunTab === 'cases' && (
                <HeaderIconButton
                  id={`${EXP_ID}-results-cases-edit-cols`}
                  icon="edit"
                  label={ACC_AGENTS_COLS_EDIT}
                  aria-haspopup="dialog"
                  onClick={() => {
                    setCaseColsSeq((n) => n + 1);
                    setCaseColsOpen(true);
                  }}
                />
              )}
            </div>
            <div {...subTabPanelProps(`${EXP_ID}-results-tabs`, runTabs, activeRunTab)}>
              {singleRunTab === 'cases' ? (
                <ResultsCases
                  c={results}
                  filter={filter}
                  table={caseTable}
                  onFilter={setFilter}
                  colsDialog={{ open: caseColsOpen, seq: caseColsSeq, onClose: () => setCaseColsOpen(false) }}
                />
              ) : (
                <ResultsConfig c={results} />
              )}
            </div>
            {saveDialog}
            {renameDialog}
            {deleteDialog}
          </>
        );
      })()
    ) : (
      // Compare: the Summary card on the page, the runs as connected columns on the band.
      <>
        <ResultsChips c={results} />
        <CompareSummary c={results} />
        {saveDialog}
        {renameDialog}
        {deleteDialog}
      </>
    ),
    band: single ? undefined : <ComparePanes c={results} onReorder={reorder} />,
  };
}

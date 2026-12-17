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
 * Group 1 (`Inventory & quality`) detail views (`inventory.evals`, `inventory.projects`,
 * `inventory.cloud`, `inventory.in-dev`, `inventory.below-baseline`) reached via `fleet-detail/<group>/<detail>`.
 */
import React, { useMemo } from 'react';
import {
  ACC_EVAL_BELOW_BASELINE,
  ACC_HV2_ALL_AGENTS_TITLE,
  ACC_MGR_COL_AGENT,
  ACC_MGR_COL_STATUS,
  ACC_MGR_TRENDS_COL_DELTA,
  ACC_CARD_CLOUD,
  ACC_FIX4_CARD_PROJECTS,
  ACC_FIX4_NO_PROJECTS,
  ACC_G1_COL_LAST_RUN,
  ACC_G1_COL_PASS_RATE,
  ACC_G1_EVAL_SEARCH,
  ACC_G1_NO_EVALS,
  ACC_G4_COL_PROJECT,
  ACC_OPEN_IN,
  ACC_COL_AGENTS_COUNT,
  ACC_COL_ENVIRONMENTS,
  ACC_COL_SERVING_COUNT,
  ACC_COL_SHADOW_COUNT,
  ACC_SEARCH_PROJECTS,
  ACC_NO_BELOW,
  ACC_STAGE_KPI_IN_DEV,
  ADK_EXP_TASK_COL_DATASET,
  ADK_NAV_EVAL_RUNS,
  ADK_PAGE_LOAD_FAILED,
  ACC_MGR_TRENDS_STATUS_NO_RUNS,
} from '../../../../copy.ts';
import {
  ACC_EVAL_VERDICT_FAILING,
  ACC_EVAL_VERDICT_NEVER_RUN,
  ACC_EVAL_VERDICT_PASSING,
  ACC_EVAL_VERDICT_REGRESSED,
  ACC_EVAL_SUMMARY_LOAD_FAILED,
  ADK_EXP_STATUS_FINISHED,
  accEvalSummaryPartialFailed,
} from '../../../../copy/eval.ts';
import { ROUTES } from '../../../../routes.ts';
import type { AgentRow } from '../../../../hub/types.ts';
import { useAppNavigate } from '../../../../platform/core/state.ts';
import { envKeyOf, envLabelOf, envTierRoleOf } from '../../../../platform/fleet/agentDeploymentsModel.ts';
import { isCoreAgentRow, isCoreServingRow } from '../../../../platform/fleet/fleetFacts.ts';
import type { AllAgentsEvalRow, AllAgentsEvalStatus } from '../../../../platform/fleet/allAgentsRunsModel.ts';
import { scopeProjectOf } from '../../../../platform/navigation/scopeGroups.ts';
import { shadowAgentRows } from '../../manager/managerSignals.ts';
import { ErrorState, Section } from '../../../../platform/shared/PageFrame.tsx';
import { fill } from '../../../../platform/shared/evalFormat.ts';
import { projectOf } from '../../../../platform/core/extensionRowsModel.ts';
import { useExtensionColumns } from '../../../../platform/extensions/extensionColumns.ts';
import { useAgentMetricColumns } from '../../../../platform/metrics/agentMetricColumns.ts';
import { AllAgentsTable } from '../../tables/AllAgentsTable.tsx';
import {
  FactAgent,
  FactChange,
  FactCount,
  FactPercent,
  FactState,
  FactText,
  FactTime,
  HomeFactTable,
  type FactTone,
  type HomeFactColumn,
} from '../detail/HomeFactTable.tsx';
import { useManagerHomeData } from '../managerHomeContext.tsx';
import { HubUnreportedCard } from './HubUnreported.tsx';

/** The one verdict's words, as Evaluations and Datasets say them. */
const EVAL_STATUS_LABEL: Readonly<Record<AllAgentsEvalStatus, { word: string; tone: FactTone }>> = {
  regressed: { word: ACC_EVAL_VERDICT_REGRESSED, tone: 'error' },
  failing: { word: ACC_EVAL_VERDICT_FAILING, tone: 'error' },
  passing: { word: ACC_EVAL_VERDICT_PASSING, tone: 'positive' },
  finished: { word: ADK_EXP_STATUS_FINISHED, tone: 'neutral' },
  'no-eval': { word: ACC_EVAL_VERDICT_NEVER_RUN, tone: 'neutral' },
};

const deltaOf = (row: AllAgentsEvalRow): number | null =>
  row.score !== null && row.baselineScore !== null ? row.score - row.baselineScore : null;

const EVAL_COLUMNS: readonly HomeFactColumn<AllAgentsEvalRow>[] = [
  {
    key: 'agent',
    label: ACC_MGR_COL_AGENT,
    fill: true,
    floor: 180,
    value: (r) => r.agent,
    cell: (r) => <FactAgent id={`acc-evals-${r.agent}`} name={r.agent} />,
  },
  {
    key: 'dataset',
    label: ADK_EXP_TASK_COL_DATASET,
    fill: true,
    floor: 160,
    value: (r) => r.datasetName ?? r.targetName ?? '',
    cell: (r) =>
      r.datasetName ?? r.targetName ? (
        <FactText text={r.datasetName ?? r.targetName!} />
      ) : (
        <FactText text={ACC_MGR_TRENDS_STATUS_NO_RUNS} />
      ),
  },
  {
    key: 'score',
    label: ACC_G1_COL_PASS_RATE,
    numeric: true,
    descendingFirst: true,
    value: (r) => r.score,
    cell: (r) => <FactPercent value={r.score} scoreFormat={r.scoreFormat} />,
  },
  {
    key: 'delta',
    label: ACC_MGR_TRENDS_COL_DELTA,
    numeric: true,
    descendingFirst: true,
    value: deltaOf,
    cell: (r) => {
      const delta = deltaOf(r);
      const words =
        delta !== null && r.scoreFormat.kind === 'score'
          ? {
              direction: (Math.abs(delta) < 1e-6 ? 'none' : delta > 0 ? 'up' : 'down') as
                | 'up'
                | 'down'
                | 'none',
              amount: Math.abs(delta) < 1e-6 ? '0' : Math.abs(delta).toFixed(2),
            }
          : undefined;
      return <FactChange value={delta} upIsGood basis={ACC_MGR_TRENDS_COL_DELTA} words={words} />;
    },
  },
  {
    key: 'lastRun',
    label: ACC_G1_COL_LAST_RUN,
    numeric: true,
    descendingFirst: true,
    value: (r) => r.lastRunAt,
    cell: (r) => <FactTime at={r.lastRunAt} />,
  },
  {
    key: 'status',
    label: ACC_MGR_COL_STATUS,
    shrink: true,
    value: (r) => EVAL_STATUS_LABEL[r.status].word,
    facet: {
      param: 'status',
      values: (r) => [EVAL_STATUS_LABEL[r.status].word],
      order: [ACC_EVAL_VERDICT_REGRESSED, ACC_EVAL_VERDICT_FAILING, ACC_EVAL_VERDICT_PASSING, ACC_EVAL_VERDICT_NEVER_RUN],
    },
    cell: (r) => {
      const s = EVAL_STATUS_LABEL[r.status];
      return <FactState word={s.word} tone={s.tone} />;
    },
  },
];

interface ProjectDetailRow {
  project: string;
  agents: number;
  serving: number;
  shadow: number;
  envList: readonly string[];
  environments: string;
}

const PROJECT_COLUMNS: readonly HomeFactColumn<ProjectDetailRow>[] = [
  {
    key: 'project',
    label: ACC_G4_COL_PROJECT,
    fill: true,
    floor: 200,
    value: (r) => r.project,
    facet: {
      param: 'project',
      values: (r) => [r.project],
    },
    cell: (r) => <FactText text={r.project} />,
  },
  {
    key: 'agents',
    label: ACC_COL_AGENTS_COUNT,
    numeric: true,
    descendingFirst: true,
    value: (r) => r.agents,
    cell: (r) => <FactCount value={r.agents} />,
  },
  {
    key: 'serving',
    label: ACC_COL_SERVING_COUNT,
    numeric: true,
    descendingFirst: true,
    value: (r) => r.serving,
    cell: (r) => <FactCount value={r.serving} />,
  },
  {
    key: 'shadow',
    label: ACC_COL_SHADOW_COUNT,
    numeric: true,
    descendingFirst: true,
    value: (r) => r.shadow,
    cell: (r) => <FactCount value={r.shadow} />,
  },
  {
    key: 'environments',
    label: ACC_COL_ENVIRONMENTS,
    fill: true,
    floor: 160,
    value: (r) => r.environments,
    facet: {
      param: 'env',
      normalize: (raw) => envLabelOf(envKeyOf(raw)),
      values: (r) => r.envList,
      order: ['Production', 'Staging', 'Development'],
    },
    cell: (r) => (r.environments ? <FactText text={r.environments} /> : <FactText text="–" />),
  },
];

export const InventoryProjectsDetail: React.FC<{ initialSearch?: string }> = ({ initialSearch }) => {
  const { scope } = useManagerHomeData();
  const navigate = useAppNavigate();
  const rows = useMemo<ProjectDetailRow[]>(() => {
    const map = new Map<string, { agents: Set<string>; serving: Set<string>; shadow: Set<string>; envs: Set<string> }>();
    const ensure = (p: string) => {
      let entry = map.get(p);
      if (!entry) {
        entry = { agents: new Set(), serving: new Set(), shadow: new Set(), envs: new Set() };
        map.set(p, entry);
      }
      return entry;
    };
    for (const r of scope.listedRows) {
      if (!isCoreAgentRow(r)) continue;
      const p = scopeProjectOf(r);
      if (!p) continue;
      const entry = ensure(p);
      entry.agents.add(r.agent);
      if (isCoreServingRow(r)) {
        entry.serving.add(r.agent);
      }
      if (r.env && r.target !== 'none') entry.envs.add(envLabelOf(envKeyOf(r.env)));
    }
    for (const s of shadowAgentRows(scope.scopedRows)) {
      const p = scopeProjectOf(s) ?? projectOf(s.where);
      if (!p) continue;
      map.get(p)?.shadow.add(s.agent);
    }
    return [...map.entries()]
      .map(([project, e]) => {
        const envList = [...e.envs].sort();
        return {
          project,
          agents: e.agents.size,
          serving: e.serving.size,
          shadow: e.shadow.size,
          envList,
          environments: envList.join(', '),
        };
      })
      .sort((a, b) => b.agents - a.agents || a.project.localeCompare(b.project));
  }, [scope.listedRows, scope.scopedRows]);

  return (
    <HomeFactTable
      id="acc-detail-inventory-projects"
      label={ACC_FIX4_CARD_PROJECTS}
      columns={PROJECT_COLUMNS}
      rows={rows}
      rowKey={(r) => r.project}
      initialSort={{ key: 'agents', descending: true }}
      open={{
        label: () => ACC_OPEN_IN(ACC_HV2_ALL_AGENTS_TITLE),
        onOpen: (r) =>
          navigate(ROUTES.DEV_TOOLS_ADK_HOME, {
            app: '',
            tab: '',
            view: 'agents',
            project: r.project,
            focus: 'agents',
          }),
      }}
      empty={ACC_FIX4_NO_PROJECTS}
      search={{
        placeholder: ACC_SEARCH_PROJECTS,
        text: (r) => `${r.project} ${r.environments}`,
        initial: initialSearch,
      }}
    />
  );
};

export const InventoryCloudDetail: React.FC = () => {
  const { scope, evals, evalsPending, openAgent } = useManagerHomeData();
  const extensionColumns = useExtensionColumns();
  const metricColumns = useAgentMetricColumns(scope.scopedRows);
  const cloudByAgent = useMemo(() => {
    const out = new Map<string, AgentRow[]>();
    for (const [agent, rows] of scope.byAgent) {
      const coreRows = rows.filter(isCoreAgentRow);
      if (coreRows.some(isCoreServingRow)) out.set(agent, coreRows);
    }
    return out;
  }, [scope.byAgent]);

  return (
    <Section id="acc-detail-inventory-cloud-section" title={ACC_CARD_CLOUD} titleHidden>
      <AllAgentsTable
        id="acc-detail-inventory-cloud"
        byAgent={cloudByAgent}
        evals={evals}
        evalsPending={evalsPending}
        extensionColumns={extensionColumns}
        metricColumns={metricColumns}
        variant="manager"
        onOpen={openAgent}
        pageSearch
        titleHidden
      />
    </Section>
  );
};

export const InventoryInDevDetail: React.FC = () => {
  const { scope, evals, evalsPending, openAgent } = useManagerHomeData();
  const extensionColumns = useExtensionColumns();
  const metricColumns = useAgentMetricColumns(scope.scopedRows);
  const inDevByAgent = useMemo(() => {
    const out = new Map<string, AgentRow[]>();
    for (const [agent, rows] of scope.byAgent) {
      const coreRows = rows.filter(isCoreAgentRow);
      if (!coreRows.length) continue;
      const hasLiveProd = coreRows.filter(isCoreServingRow).some((r) => envTierRoleOf(r) === 'prod');
      if (!hasLiveProd) out.set(agent, coreRows);
    }
    return out;
  }, [scope.byAgent]);

  return (
    <Section id="acc-detail-inventory-in-dev-section" title={ACC_STAGE_KPI_IN_DEV} titleHidden>
      <AllAgentsTable
        id="acc-detail-inventory-in-dev"
        byAgent={inDevByAgent}
        evals={evals}
        evalsPending={evalsPending}
        extensionColumns={extensionColumns}
        metricColumns={metricColumns}
        variant="manager"
        onOpen={openAgent}
        pageSearch
        titleHidden
      />
    </Section>
  );
};

export const InventoryEvalsDetail: React.FC<{ initialSearch?: string }> = ({ initialSearch }) => {
  const { evalModel, evalsPending, openAgentIn } = useManagerHomeData();
  if (evalModel.error || (evalModel.partialError && !evalModel.hasAnyEval)) {
    const err = evalModel.error ?? evalModel.partialError!;
    return (
      <ErrorState
        id="acc-detail-inventory-evals-error"
        message={
          !evalModel.error && evalModel.failedSummaryAgents.length > 0
            ? accEvalSummaryPartialFailed(evalModel.failedSummaryAgents, err.message)
            : fill(ADK_PAGE_LOAD_FAILED, { message: err.message })
        }
        onRetry={evalModel.refetch}
      />
    );
  }
  return (
    <div className="flex min-w-0 flex-col gap-3">
      {evalModel.partialError && (
        <ErrorState
          id="acc-detail-inventory-evals-partial-error"
          scope="inline"
          nested
          message={
            evalModel.failedSummaryAgents.length > 0
              ? accEvalSummaryPartialFailed(evalModel.failedSummaryAgents, evalModel.partialError.message)
              : fill(ACC_EVAL_SUMMARY_LOAD_FAILED, { message: evalModel.partialError.message })
          }
          onRetry={evalModel.refetch}
        />
      )}
      <HomeFactTable
        id="acc-detail-inventory-evals"
        label={ADK_NAV_EVAL_RUNS}
        columns={EVAL_COLUMNS}
        rows={evalModel.rows}
        rowKey={(r) => r.agent}
        initialSort={{ key: 'score', descending: false }}
        open={{
          label: () => ACC_OPEN_IN(ADK_NAV_EVAL_RUNS),
          onOpen: (r) => openAgentIn(ROUTES.DEV_TOOLS_ADK_EVAL_RUNS, r.agent),
        }}
        empty={ACC_G1_NO_EVALS}
        loading={Boolean(evalsPending) || evalModel.isSummaryLoading}
        search={{
          placeholder: ACC_G1_EVAL_SEARCH,
          text: (r) => `${r.agent} ${r.targetName ?? ''} ${r.datasetName ?? ''}`,
          initial: initialSearch,
        }}
      />
    </div>
  );
};

export const InventoryBelowBaselineDetail: React.FC<{ initialSearch?: string }> = ({ initialSearch }) => {
  const { evalModel, openAgentIn } = useManagerHomeData();
  const failing = useMemo(
    () => evalModel.rows.filter((r) => r.status === 'failing' || r.status === 'regressed'),
    [evalModel.rows],
  );
  if (evalModel.error || (evalModel.partialError && !evalModel.hasAnyEval)) {
    const err = evalModel.error ?? evalModel.partialError!;
    return (
      <ErrorState
        id="acc-detail-inventory-below-baseline-error"
        message={
          !evalModel.error && evalModel.failedSummaryAgents.length > 0
            ? accEvalSummaryPartialFailed(evalModel.failedSummaryAgents, err.message)
            : fill(ADK_PAGE_LOAD_FAILED, { message: err.message })
        }
        onRetry={evalModel.refetch}
      />
    );
  }
  if (!evalModel.hasAnyEval) return <HubUnreportedCard id="acc-detail-inventory-below-baseline" />;
  return (
    <div className="flex min-w-0 flex-col gap-3">
      {evalModel.partialError && (
        <ErrorState
          id="acc-detail-inventory-below-baseline-partial-error"
          scope="inline"
          nested
          message={
            evalModel.failedSummaryAgents.length > 0
              ? accEvalSummaryPartialFailed(evalModel.failedSummaryAgents, evalModel.partialError.message)
              : fill(ACC_EVAL_SUMMARY_LOAD_FAILED, { message: evalModel.partialError.message })
          }
          onRetry={evalModel.refetch}
        />
      )}
      <HomeFactTable
        id="acc-detail-inventory-below-baseline"
        label={ACC_EVAL_BELOW_BASELINE}
        columns={EVAL_COLUMNS}
        rows={failing}
        rowKey={(r) => r.agent}
        initialSort={{ key: 'score', descending: false }}
        open={{
          label: () => ACC_OPEN_IN(ADK_NAV_EVAL_RUNS),
          onOpen: (r) => openAgentIn(ROUTES.DEV_TOOLS_ADK_EVAL_RUNS, r.agent),
        }}
        empty={ACC_NO_BELOW}
        search={{
          placeholder: ACC_G1_EVAL_SEARCH,
          text: (r) => `${r.agent} ${r.targetName ?? ''} ${r.datasetName ?? ''}`,
          initial: initialSearch,
        }}
      />
    </div>
  );
};

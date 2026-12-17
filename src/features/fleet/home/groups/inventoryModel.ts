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
 * Group 1 (`Inventory & quality`) KPI model & current-state environment/eval coverage over Hub data.
 * Default 3 cards: `Agents`, `Eval coverage`, `Projects` (with optional `Cloud agents`, `In development`, `Below baseline`
 * in the section's Edit dialog). Unifies on canonical 30-day passing `eval_coverage` across headline, chart, and summary.
 */
import {
  ACC_AGENT_STAT_NONE,
  ACC_EVAL_BELOW_BASELINE,
  ACC_CARD_AGENTS,
  ACC_CARD_CLOUD,
  ACC_ENV_DEV,
  ACC_ENV_EVAL_ONLY,
  ACC_ENV_LOCAL,
  ACC_ENV_PROD,
  ACC_ENV_STAGING,
  ACC_FIX4_CARD_PROJECTS,
  ACC_FIX4_F_PROJECTS,
  ACC_FIX4_NO_PROJECTS,
  ACC_F_BELOW,
  ACC_F_KINDS,
  ACC_F_RUNTIMES,
  ACC_F_STEPS,
  ACC_G1_NO_EVALS,
  ACC_NO_CLOUD,
  ACC_NO_PROD,
  ACC_F_IN_DEV,
  ACC_NO_IN_DEV,
  ACC_NO_BELOW,
  ACC_STAGE_KPI_EVAL_COVERAGE,
  ACC_STAGE_KPI_IN_DEV,
  accFoldedInventory,
  accFoldedInventoryCountOnly,
  accAgentsExtrasNote,
  accOfAgents,
  accFooterCloud,
  accFooterEvalSteps,
  accFooterInDev,
  accFooterProjects,
  accFooterStages,
} from '../../../../copy.ts';
import {
  ACC_MM_EVAL_COVERAGE_WINDOW,
  accMmEvalCovered,
} from '../../../../copy/managerMetrics.ts';
import type { AgentRow, FleetMetric } from '../../../../hub/types.ts';
import {
  formatReadoutBasis,
  formatReadoutCoverage,
  formatReadoutValue,
  hasExplicitBasis,
  provenanceHoverOf,
} from '../../../../platform/metrics/readout/index.ts';
import type { Status, StatusFooterChartPoint } from '../../../../platform/shared/calm/StatusCard.tsx';
import { ROUTES } from '../../../../routes.ts';
import { restTextOf } from '../../../../sdk/core/text/restText.ts';
import { envKeyOf, envLabelOf, envTierRoleOf } from '../../../../platform/fleet/agentDeploymentsModel.ts';
import {
  agentEnvironmentOf,
  isCoreAgentRow,
  isCoreServingRow,
  isExtensionAgentRow,
  isUnlistedAgentRow,
  rowProjectOf,
} from '../../../../platform/fleet/fleetFacts.ts';
import { loadingLine } from '../../../../platform/metrics/fleetKpis.ts';
import { formatEvalSummaryScore } from '../../../../platform/evals/evalVerdict.ts';
import { runtimeLabelOfRows } from '../../tables/CatalogCells.tsx';
import type { ManagerHomeData } from '../managerHomeContext.tsx';
import type { ManagerDomainCardItem } from './ManagerDomainCardsSection.tsx';
import { unreported } from './unreported.ts';

export const INVENTORY_KPI_STORE_KEY = 'acc.managerHome.g1';
export const INVENTORY_DEFAULT_KEYS = ['agents', 'eval-coverage', 'projects'] as const;

const fmtCount = (n: number) => n.toLocaleString('en-US');

const STAGES = ['Build', 'Dev', 'Staging', 'Prod'] as const;
const DAY_MS = 24 * 60 * 60 * 1000;
const EVAL_WINDOW_MS = 30 * DAY_MS;

export type InventoryEnvKey = 'prod' | 'staging' | 'dev' | 'local' | 'other';

const BASE_ENV_BUCKETS: readonly { key: Exclude<InventoryEnvKey, 'other'>; label: string }[] = [
  { key: 'prod', label: ACC_ENV_PROD },
  { key: 'staging', label: ACC_ENV_STAGING },
  { key: 'dev', label: ACC_ENV_DEV },
  { key: 'local', label: ACC_ENV_LOCAL },
];

const ALL_ENV_KEYS: readonly InventoryEnvKey[] = ['prod', 'staging', 'dev', 'local', 'other'];

/**
 * A deployment tier in environment words (Local, Development, Staging, Production): the bars count where agents run, so
 * they never take the lifecycle's stage names, which the agents table's Lifecycle column uses.
 * The `?stage=` drill keeps the tier.
 */
const tierLabelOf = (tier: (typeof STAGES)[number]): string => envLabelOf(tier === 'Build' ? 'local' : envKeyOf(tier));

export interface InventoryEnvironmentBucket {
  key: InventoryEnvKey;
  label: string;
  covered: number;
  uncovered: number;
  total: number;
  evalPct: number | null;
}

function anchorMsOf(data: Pick<ManagerHomeData, 'fleetMetrics'>, explicitAnchorMs?: number): number {
  if (explicitAnchorMs !== undefined && Number.isFinite(explicitAnchorMs)) return explicitAnchorMs;
  const parsedEnd = data.fleetMetrics?.end ? Date.parse(data.fleetMetrics.end) : NaN;
  return Number.isFinite(parsedEnd) ? parsedEnd : Date.now();
}

function passingAgentsFromEvalModel(data: Pick<ManagerHomeData, 'evalModel'>, anchorMs: number): Set<string> {
  const out = new Set<string>();
  for (const row of data.evalModel.rows) {
    const passing =
      row.status === 'passing' ||
      (row.status === 'finished' && row.score !== null && row.score >= 0.8);
    if (!passing) continue;
    if (row.lastRunAt && anchorMs - row.lastRunAt > EVAL_WINDOW_MS) continue;
    out.add(row.agent);
  }
  return out;
}

interface EvalCoverageSummary {
  ratio: number | null;
  covered: number;
  inScope: number;
  metric: FleetMetric | null;
  coveredAgents: ReadonlySet<string>;
}

function scopedSourceRowsOf(data: Pick<ManagerHomeData, 'scope' | 'agentGroups'>): AgentRow[] {
  return [...(data.scope?.scopedRows ?? data.agentGroups.flatMap((g) => g.rows))];
}

function coreRowsByAgentOf(data: Pick<ManagerHomeData, 'scope' | 'agentGroups'>): Map<string, AgentRow[]> {
  const byAgent = new Map<string, AgentRow[]>();
  for (const row of scopedSourceRowsOf(data)) {
    if (!isCoreAgentRow(row)) continue;
    const list = byAgent.get(row.agent);
    if (list) list.push(row);
    else byAgent.set(row.agent, [row]);
  }
  return byAgent;
}

function runtimeLabelOfCoreRows(rows: readonly AgentRow[]): string {
  return runtimeLabelOfRows(rows, ACC_AGENT_STAT_NONE);
}

function evalCoverageOf(
  data: Pick<ManagerHomeData, 'scope' | 'agentGroups' | 'fleetMetrics' | 'evalModel'>,
  coreAgentNames: ReadonlySet<string>,
  explicitAnchorMs?: number,
): EvalCoverageSummary {
  const anchorMs = anchorMsOf(data, explicitAnchorMs);
  const fleetMetrics = data.fleetMetrics;
  const metric = fleetMetrics?.metrics.find((m) => m.id === 'eval_coverage') ?? null;
  if (fleetMetrics && metric) {
    const hasHubBreakdown = Array.isArray(metric.breakdown);
    const breakdownPassing = new Set(
      (metric.breakdown ?? []).filter((row) => row.value !== null && row.value > 0).map((row) => row.key),
    );
    const entryPassing = new Set(
      fleetMetrics.agents
        .filter((a) => (a.values.eval_coverage?.value ?? 0) > 0)
        .map((a) => a.agent),
    );
    const rawModelPassing = passingAgentsFromEvalModel(data, anchorMs);
    const modelPassing =
      coreAgentNames.size > 0
        ? new Set([...rawModelPassing].filter((a) => coreAgentNames.has(a)))
        : rawModelPassing;
    const fleetPassing = hasHubBreakdown
      ? breakdownPassing
      : new Set([...entryPassing, ...modelPassing]);

    if (data.scope?.team) {
      const scopedPassing = new Set([...fleetPassing].filter((a) => coreAgentNames.has(a)));
      const inScope = coreAgentNames.size;
      const hasAnyData = hasHubBreakdown || entryPassing.size > 0 || modelPassing.size > 0;
      if (hasAnyData) {
        return {
          ratio: inScope > 0 ? scopedPassing.size / inScope : null,
          covered: scopedPassing.size,
          inScope,
          metric,
          coveredAgents: scopedPassing,
        };
      }
      // Fall through to evalModel when team-scoped and fleet-metrics carries no per-agent data.
    } else {
      const inScope = metric.coverage.in_scope;
      const covered = hasHubBreakdown
        ? breakdownPassing.size
        : metric.value !== null && inScope > 0
          ? Math.round(metric.value * inScope)
          : fleetPassing.size;
      return {
        ratio: metric.value,
        covered,
        inScope,
        metric,
        coveredAgents: fleetPassing,
      };
    }
  }

  const { evalModel } = data;
  const rawPassing = passingAgentsFromEvalModel(data, anchorMs);
  const coveredAgents =
    coreAgentNames.size > 0 ? new Set([...rawPassing].filter((a) => coreAgentNames.has(a))) : rawPassing;
  const inScope = coreAgentNames.size || evalModel.totalAgents || data.agentGroups.length;
  const relevantEvalRows =
    coreAgentNames.size > 0 ? evalModel.rows.filter((r) => coreAgentNames.has(r.agent)) : evalModel.rows;
  const covered = relevantEvalRows.length > 0 ? coveredAgents.size : Math.min(evalModel.coveredAgents, inScope);
  const hasRuns =
    relevantEvalRows.length > 0
      ? relevantEvalRows.some((r) => r.status !== 'no-eval')
      : evalModel.hasAnyEval;
  return {
    ratio: hasRuns && inScope > 0 ? covered / inScope : null,
    covered,
    inScope,
    metric: null,
    coveredAgents,
  };
}

/**
 * Builds the current-state breakdown of core listed agents across environments alongside canonical 30-day passing
 * `eval_coverage` per environment, matching `Active deployments`, `Agents`, `Eval coverage`, and `inventoryGroupSummary`.
 */
export function buildInventoryEnvironmentCoverage(
  data: ManagerHomeData,
  explicitAnchorMs?: number,
): {
  buckets: InventoryEnvironmentBucket[];
  hasEvalRuns: boolean;
  latestDeployed: number;
  latestProd: number;
  latestNonProd: number;
  latestCovLabel: string | null;
} {
  const coreByAgent = coreRowsByAgentOf(data);
  const coreNames = new Set(coreByAgent.keys());
  const evalCoverage = evalCoverageOf(data, coreNames, explicitAnchorMs);
  const agentsByEnv = new Map<InventoryEnvKey, string[]>(ALL_ENV_KEYS.map((key) => [key, []]));
  let latestProd = 0;
  let latestNonProd = 0;

  for (const [agent, rows] of coreByAgent) {
    const envKey = agentEnvironmentOf(rows) ?? 'other';
    agentsByEnv.get(envKey)!.push(agent);
    const servingRows = rows.filter(isCoreServingRow);
    if (servingRows.length > 0) {
      if (servingRows.some((r) => envTierRoleOf(r) === 'prod')) latestProd += 1;
      else latestNonProd += 1;
    }
  }

  const envOrder: { key: InventoryEnvKey; label: string }[] = [...BASE_ENV_BUCKETS];
  if ((agentsByEnv.get('other')?.length ?? 0) > 0) {
    envOrder.push({ key: 'other', label: ACC_ENV_EVAL_ONLY });
  }

  const buckets: InventoryEnvironmentBucket[] = envOrder.map(({ key, label }) => {
    const agents = agentsByEnv.get(key) ?? [];
    const total = agents.length;
    const covered = agents.filter((a) => evalCoverage.coveredAgents.has(a)).length;
    const uncovered = total - covered;
    const evalPct = total > 0 ? Math.round((covered / total) * 1000) / 10 : null;
    return { key, label, covered, uncovered, total, evalPct };
  });

  const latestDeployed = latestProd + latestNonProd;
  const latestCovLabel = evalCoverage.ratio !== null ? formatReadoutValue(evalCoverage.ratio, 'ratio') : null;

  return {
    buckets,
    hasEvalRuns: evalCoverage.ratio !== null,
    latestDeployed,
    latestProd,
    latestNonProd,
    latestCovLabel,
  };
}

export function buildInventoryCardItems(data: ManagerHomeData): ManagerDomainCardItem[] {
  const { evalModel } = data;
  // The eval reads still out: no runs yet is not "no runs recorded".
  const evalsPending = Boolean(data.evalsPending) || evalModel.isSummaryLoading;
  const coreByAgent = coreRowsByAgentOf(data);
  const coreNames = new Set(coreByAgent.keys());
  const totalAgents = coreByAgent.size;

  const projectAgents = new Map<string, Set<string>>();
  const cloudAgentsSet = new Set<string>();
  const runtimeCounts = new Map<string, number>();
  const stageCounts = new Map<string, number>(STAGES.map((s) => [s, 0]));
  let prodCount = 0;
  let nonProdCloudCount = 0;
  let localOnlyCount = 0;
  let missingDeployCount = 0;
  let evalOnlyCount = 0;
  let inDevCount = 0;

  for (const [agent, rows] of coreByAgent) {
    const servingRows = rows.filter(isCoreServingRow);
    if (servingRows.length > 0) {
      cloudAgentsSet.add(agent);
      const runtime = runtimeLabelOfCoreRows(rows);
      runtimeCounts.set(runtime, (runtimeCounts.get(runtime) ?? 0) + 1);
      if (servingRows.some((r) => envTierRoleOf(r) === 'prod')) {
        prodCount += 1;
        stageCounts.set('Prod', (stageCounts.get('Prod') ?? 0) + 1);
      } else {
        nonProdCloudCount += 1;
        const tierKey = servingRows.some((r) => envTierRoleOf(r) === 'staging') ? 'Staging' : 'Dev';
        stageCounts.set(tierKey, (stageCounts.get(tierKey) ?? 0) + 1);
        inDevCount += 1;
      }
    } else if (rows.some((r) => r.target === 'local') && !rows.some((r) => r.target !== 'local' && r.target !== 'none')) {
      localOnlyCount += 1;
      stageCounts.set('Build', (stageCounts.get('Build') ?? 0) + 1);
      inDevCount += 1;
    } else if (rows.every((r) => r.target === 'none')) {
      evalOnlyCount += 1;
      inDevCount += 1;
    } else {
      missingDeployCount += 1;
      inDevCount += 1;
    }
    for (const r of rows) {
      const p = rowProjectOf(r);
      if (p) {
        let set = projectAgents.get(p);
        if (!set) {
          set = new Set();
          projectAgents.set(p, set);
        }
        set.add(agent);
      }
    }
  }

  const cloudProjects = [...projectAgents.entries()]
    .map(([p, set]): [string, number] => [p, set.size])
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const agentsInProjects = new Set<string>();
  for (const set of projectAgents.values()) for (const a of set) agentsInProjects.add(a);

  const evalCoverage = evalCoverageOf(data, coreNames);
  const covTotal = evalCoverage.inScope;
  const covPassing = evalCoverage.covered;
  const coreEvaluatedRows = evalModel.rows.filter((r) => coreNames.has(r.agent) && r.status !== 'no-eval');
  const covEvaluated = Math.max(
    evalModel.rows.length > 0 ? coreEvaluatedRows.length : Math.min(evalModel.coveredAgents, covTotal),
    covPassing,
  );
  const covRatio = evalCoverage.ratio !== null ? Math.round(evalCoverage.ratio * 100) : null;
  const covMetric = evalCoverage.metric;
  const covBasisText = covMetric && hasExplicitBasis(covMetric.basis) ? formatReadoutBasis(covMetric.basis).text : null;
  const covCoverageText = covMetric ? formatReadoutCoverage(covMetric.coverage) : null;

  const failingRows = evalModel.rows
    // The one verdict: the card counts the rows its detail lists.
    .filter((r) => (coreNames.size === 0 || coreNames.has(r.agent)) && (r.status === 'failing' || r.status === 'regressed'))
    .sort((a, b) => Number(b.regressed) - Number(a.regressed) || (a.score ?? 1) - (b.score ?? 1));

  const stagePoints: StatusFooterChartPoint[] = STAGES.map((stage) => {
    const n = stageCounts.get(stage) ?? 0;
    return {
      label: tierLabelOf(stage),
      value: n,
      tip: `${tierLabelOf(stage)}: ${fmtCount(n)}`,
      // Every stage opens Home's All agents tab, narrowed to the stage.
      to: {
        route: ROUTES.DEV_TOOLS_ADK_HOME,
        query: { app: '', tab: '', view: 'agents', stage, focus: 'agents' },
      },
    };
  });

  const sourceRows = scopedSourceRowsOf(data);
  const extensionAgentNames = new Set(
    sourceRows
      .filter((r) => isExtensionAgentRow(r) && !coreNames.has(r.agent))
      .map((r) => r.agent),
  );
  const unregisteredCount = new Set(
    sourceRows
      .filter((r) => isUnlistedAgentRow(r) && !coreNames.has(r.agent) && !extensionAgentNames.has(r.agent))
      .map((r) => r.agent),
  ).size;

  const agentsStatus: Status = {
    id: 'acc-g1-agents',
    title: ACC_CARD_AGENTS,
    value: fmtCount(totalAgents),
    detail:
      extensionAgentNames.size > 0 || unregisteredCount > 0
        ? accAgentsExtrasNote(extensionAgentNames.size, unregisteredCount)
        : totalAgents === 0
          ? ACC_NO_PROD
          : undefined,
    footerChart: {
      label: ACC_F_KINDS,
      kind: 'bars',
      points: totalAgents > 0 ? stagePoints : [],
      lead: STAGES.indexOf('Prod'),
      caption:
        totalAgents > 0
          ? accFooterStages(prodCount, nonProdCloudCount, localOnlyCount, missingDeployCount, evalOnlyCount)
          : ACC_NO_PROD,
    },
  };

  const evalDetailTo = { route: ROUTES.DEV_TOOLS_ADK_EVAL_RUNS, query: { app: '', tab: '' } };
  const evalPoints: StatusFooterChartPoint[] =
    evalModel.trend.length >= 3
      ? evalModel.trend.map((b) => {
          const pct = Math.round(b.meanScore * 100);
          return {
            label: b.day,
            value: pct,
            tip: `${b.day}: ${pct}% (${fmtCount(b.runCount)} runs)`,
            to: evalDetailTo,
          };
        })
      : [];

  // The counts the ratio stands for, its basis, coverage and window go in the hover card, never under the figure: the
  // figure says the share.
  const evalHover = provenanceHoverOf({
    window: ACC_MM_EVAL_COVERAGE_WINDOW,
    counts: covTotal > 0 ? accMmEvalCovered(covPassing, covTotal) : undefined,
    basis: covBasisText ?? undefined,
    coverage: covMetric && covRatio !== null ? (covCoverageText ?? undefined) : undefined,
  });

  // The caption keeps the card's counts, as on Nov 19; the window, basis and coverage are in the hover card.
  const evalCaption =
    evalModel.hasAnyEval || (covMetric && covRatio !== null)
      ? restTextOf({ counts: [accFooterEvalSteps(covEvaluated, covPassing)] })
      : evalsPending
        ? loadingLine
        : ACC_G1_NO_EVALS;

  const evalBase: Status = {
    id: 'acc-g1-eval-coverage',
    title: ACC_STAGE_KPI_EVAL_COVERAGE,
    value: covRatio !== null ? formatReadoutValue(evalCoverage.ratio, 'ratio') : ACC_AGENT_STAT_NONE,
    hover: evalHover,
    footerChart: {
      label: ACC_F_STEPS,
      kind: 'line',
      points: evalPoints,
      caption: evalCaption,
    },
  };
  const evalStatus: Status =
    covMetric && covRatio === null
      ? {
          ...unreported(evalBase),
          hover: covBasisText ? provenanceHoverOf({ basis: covBasisText }) : undefined,
          footerChart: {
            ...unreported(evalBase).footerChart!,
            caption: ACC_G1_NO_EVALS,
          },
        }
      : evalBase;

  const projectPoints: StatusFooterChartPoint[] = cloudProjects.slice(0, 8).map(([proj, count]) => ({
    label: proj,
    value: count,
    tip: `${proj}: ${fmtCount(count)}`,
    to: {
      route: ROUTES.DEV_TOOLS_ADK_FLEET_DETAIL,
      query: { app: '', tab: '', view: 'inventory.projects', project: proj },
    },
  }));

  const projectsStatus: Status = {
    id: 'acc-g1-projects',
    title: ACC_FIX4_CARD_PROJECTS,
    value: fmtCount(cloudProjects.length),
    detail: cloudProjects.length === 0 ? ACC_FIX4_NO_PROJECTS : undefined,
    footerChart: {
      label: ACC_FIX4_F_PROJECTS,
      kind: 'bars',
      points: projectPoints,
      caption:
        cloudProjects.length > 0
          ? accFooterProjects(cloudProjects.length, agentsInProjects.size, cloudProjects[0][1])
          : ACC_FIX4_NO_PROJECTS,
    },
  };

  const sortedRuntimes = [...runtimeCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const cloudStatus: Status = {
    id: 'acc-g1-cloud',
    title: ACC_CARD_CLOUD,
    value: fmtCount(cloudAgentsSet.size),
    detail: accOfAgents(totalAgents),
    footerChart: {
      label: ACC_F_RUNTIMES,
      kind: 'bars',
      points: sortedRuntimes.map(([rt, n]) => ({
        label: rt,
        value: n,
        tip: `${rt}: ${fmtCount(n)}`,
        to: { route: ROUTES.DEV_TOOLS_ADK_FLEET_DETAIL, query: { app: '', tab: '', view: 'inventory.cloud', runtime: rt } },
      })),
      caption: sortedRuntimes.length > 0 ? accFooterCloud(sortedRuntimes.length) : ACC_NO_CLOUD,
    },
  };

  const buildStageCount = stageCounts.get('Build') ?? 0;
  const devStagingCount = (stageCounts.get('Dev') ?? 0) + (stageCounts.get('Staging') ?? 0);
  const inDevStatus: Status = {
    id: 'acc-g1-in-dev',
    title: ACC_STAGE_KPI_IN_DEV,
    value: fmtCount(inDevCount),
    detail: accOfAgents(totalAgents),
    footerChart: {
      label: ACC_F_IN_DEV,
      kind: 'bars',
      points: (['Build', 'Dev', 'Staging'] as const).map((s) => ({
        label: tierLabelOf(s),
        value: stageCounts.get(s) ?? 0,
        tip: `${tierLabelOf(s)}: ${fmtCount(stageCounts.get(s) ?? 0)}`,
        to: { route: ROUTES.DEV_TOOLS_ADK_FLEET_DETAIL, query: { app: '', tab: '', view: 'inventory.in-dev', stage: s } },
      })),
      caption:
        inDevCount > 0
          ? accFooterInDev(buildStageCount, devStagingCount, missingDeployCount, evalOnlyCount)
          : ACC_NO_IN_DEV,
    },
  };

  const belowBase: Status = {
    id: 'acc-g1-below-baseline',
    title: ACC_EVAL_BELOW_BASELINE,
    value: fmtCount(failingRows.length),
    detail: failingRows.length === 0 ? undefined : accOfAgents(covTotal),
    footer: {
      label: ACC_F_BELOW,
      kind: 'list',
      rows: failingRows.slice(0, 3).map((r) => ({
        label: r.agent,
        value: formatEvalSummaryScore(r.score, r.scoreFormat),
        tone: 'bad' as const,
        to: {
          route: ROUTES.DEV_TOOLS_ADK_FLEET_DETAIL,
          query: { app: '', tab: '', view: 'inventory.below-baseline', agent: r.agent },
        },
      })),
      empty: ACC_NO_BELOW,
    },
  };

  return [
    {
      key: 'agents',
      to: { route: ROUTES.DEV_TOOLS_ADK_HOME, query: { app: '', tab: '', view: 'agents', focus: 'agents' } },
      status: agentsStatus,
    },
    { key: 'eval-coverage', to: evalDetailTo, status: evalStatus },
    { key: 'projects', view: 'inventory.projects', status: projectsStatus },
    { key: 'cloud', view: 'inventory.cloud', status: cloudStatus },
    { key: 'in-dev', view: 'inventory.in-dev', status: inDevStatus },
    {
      key: 'below-baseline',
      view: 'inventory.below-baseline',
      status: evalModel.hasAnyEval || evalsPending ? belowBase : unreported(belowBase),
    },
  ];
}

export function buildInventoryStatuses(data: ManagerHomeData): Map<string, Status> {
  return new Map(buildInventoryCardItems(data).map((item) => [item.key, item.status]));
}

export function inventoryGroupSummary(data: ManagerHomeData): string | null {
  const coreByAgent = coreRowsByAgentOf(data);
  if (coreByAgent.size === 0 && data.agentGroups.length === 0) return null;
  const evalCoverage = evalCoverageOf(data, new Set(coreByAgent.keys()));
  const count = coreByAgent.size;
  if (evalCoverage.ratio !== null) {
    return accFoldedInventory(count, formatReadoutValue(evalCoverage.ratio, 'ratio'));
  }
  return accFoldedInventoryCountOnly(count);
}

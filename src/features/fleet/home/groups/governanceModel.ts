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
 * Group 4 (`Governance`) model backed by Hub row facts (`registered`, `identity`, `model`),
 * `signals/v1` governance signals, `source-status/v1` readiness (`model_policy`, `shadow_discovery`),
 * and `fleet-metrics/v1` observed runtime `by_model` telemetry.
 */
import {
  ACC_DETAIL_MODELS,
  ACC_G4_APPROVED,
  ACC_G4_F_IDENTITY,
  ACC_G4_F_MODELS,
  ACC_G4_F_SHADOW,
  ACC_G4_MODEL_POLICY_LABEL,
  ACC_G4_NOT_APPROVED,
  ACC_G4_NO_IDENTITY,
  ACC_G4_NO_MODELS,
  ACC_G4_NO_SHADOW,
  ACC_G4_SHADOW_SCANNER_EXPANDS,
  ACC_G4_SHADOW_SCANNER_FALLBACK,
  ACC_IDENTITY_COMPUTE_DEFAULT,
  ACC_IDENTITY_RUNTIME_DEFAULT,
  ACC_O24_MAP_BREACH_IDENTITY,
  ACC_STAGE_KPI_SHADOW,
  accFoldedGovernance,
  accG4InProjects,
  accG4ModelRow,
  accG4OfProduction,
  accOfAgents,
} from '../../../../copy.ts';
import { ACC_MM_GOV_NO_POLICY, ACC_MM_GOV_POLICY_SETUP_CAPTION } from '../../../../copy/managerMetrics.ts';
import {
  ACC_SOURCES_HOW_TO_SET_UP,
  ACC_SOURCES_NOT_SET_UP,
  accSourcesSetupActionAria,
} from '../../../../copy/sources.ts';
import type { AgentRow, FleetMetricBreakdownRow, FleetMetricsDoc, SignalRecord, SourceStatusEntry } from '../../../../hub/types.ts';
import { projectOf } from '../../../../platform/core/extensionRowsModel.ts';
import { isServingRow } from '../../../../platform/metrics/fleetKpis.ts';
import { scopeProjectOf } from '../../../../platform/navigation/scopeGroups.ts';
import type { Status } from '../../../../platform/shared/calm/StatusCard.tsx';
import { ROUTES } from '../../../../routes.ts';
import { envTierRoleOf } from '../../../../ui/shared/environment.ts';
import type { ManagerBarItem } from '../../manager/ManagerParts.tsx';
import { formatUsd } from '../../manager/managerModel.ts';
import { shadowAgentRows, unapprovedModelSignals } from '../../manager/managerSignals.ts';
import type { ManagerHomeData } from '../managerHomeContext.tsx';
import type { ManagerDomainCardItem } from './ManagerDomainCardsSection.tsx';
import { unreported } from './unreported.ts';

export const GOVERNANCE_KPI_STORE_KEY = 'acc.managerHome.g4';
export const GOVERNANCE_DEFAULT_KEYS = ['shadow', 'identity', 'models'] as const;

interface UnapprovedModelEntry {
  agent: string;
  model: string;
  owner: string | null;
}

export interface GovernanceModelRow {
  agent: string;
  model: string;
  approved: boolean;
  owner: string | null;
}

export interface GovernanceSummaryModel {
  shadows: AgentRow[];
  unapproved: UnapprovedModelEntry[];
  modelRows: GovernanceModelRow[];
  modelsMeasuredCount: number;
  policyKnown: boolean;
  unreadyGovernanceSources: SourceStatusEntry[];
  items: ManagerDomainCardItem[];
  statuses: Map<string, Status>;
  modelBars: ManagerBarItem[];
  /** Production agents on a runtime default account; null when no production agent reports `row.identity`. */
  identityGaps: IdentityGapEntry[] | null;
}

export interface BuildGovernanceOptions {
  onOpenSourceSetup?: (entry: SourceStatusEntry) => void;
}

/** Reads `row.model` directly from an agent's Hub rows (preferring serving prod rows first). */
export function rowModelOf(rows: readonly AgentRow[]): string | undefined {
  for (const r of rows) {
    if (isServingRow(r) && envTierRoleOf(r) === 'prod') {
      const m = r.model?.trim();
      if (m) return m;
    }
  }
  for (const r of rows) {
    if (isServingRow(r)) {
      const m = r.model?.trim();
      if (m) return m;
    }
  }
  for (const r of rows) {
    const m = r.model?.trim();
    if (m) return m;
  }
  return undefined;
}

/** The runtime default accounts an agent runs as when it has no identity of its own. */
export type DefaultIdentity = 'compute' | 'runtime';

export const DEFAULT_IDENTITY_LABEL: Readonly<Record<DefaultIdentity, string>> = {
  compute: ACC_IDENTITY_COMPUTE_DEFAULT,
  runtime: ACC_IDENTITY_RUNTIME_DEFAULT,
};

/**
 * Which runtime default an account is, or null for an agent's own: Cloud Run and GKE nodes fall back to the Compute Engine
 * default account, Agent Runtime to its service agent (`service_runtime_account`, `agent_runtime_writer` in agents-cli).
 */
export function defaultIdentityOf(account: string): DefaultIdentity | null {
  const id = account.trim().toLowerCase();
  if (id.endsWith('-compute@developer.gserviceaccount.com')) return 'compute';
  if (/@gcp-sa-aiplatform(-re)?\.iam\.gserviceaccount\.com$/.test(id)) return 'runtime';
  return null;
}

export interface IdentityGapEntry {
  agent: string;
  /** The account its production deployment runs as. */
  account: string;
  kind: DefaultIdentity;
  target: string;
  project: string | null;
  spendUsd: number | null;
  owner: string | null;
}

function allowLocalEntriesOf(fm: FleetMetricsDoc): boolean {
  const spendMetric = fm.metrics.find((m) => m.id === 'spend');
  const mtdMetric = fm.metrics.find((m) => m.id === 'spend_mtd');
  const tokensMetric = fm.metrics.find((m) => m.id === 'tokens');
  const hasNonLocal = fm.agents.some((e) => e.target !== 'local' && e.env !== 'local');
  return (
    spendMetric?.basis.source === 'local' ||
    mtdMetric?.basis.source === 'local' ||
    tokensMetric?.basis.source === 'local' ||
    (!spendMetric && !mtdMetric && !tokensMetric && !hasNonLocal)
  );
}

function agentSpendMapOf(data: Pick<ManagerHomeData, 'fleetMetrics'>): Map<string, number> {
  const out = new Map<string, number>();
  const fm = data.fleetMetrics;
  if (!fm) return out;
  const allowLocal = allowLocalEntriesOf(fm);
  for (const entry of fm.agents) {
    if (!allowLocal && (entry.target === 'local' || entry.env === 'local')) continue;
    const val = entry.values.spend_mtd?.value ?? entry.values.spend?.value ?? null;
    if (val === null || !Number.isFinite(val)) continue;
    out.set(entry.agent, (out.get(entry.agent) ?? 0) + val);
  }
  return out;
}

function addModelBreakdown(target: Map<string, number>, rows: readonly FleetMetricBreakdownRow[] | undefined): void {
  for (const row of rows ?? []) {
    if (row.value === null || !Number.isFinite(row.value) || row.value <= 0) continue;
    const model = (row.label || row.key).trim();
    if (!model) continue;
    target.set(model, (target.get(model) ?? 0) + row.value);
  }
}

function observedModelsOf(data: Pick<ManagerHomeData, 'scope' | 'fleetMetrics'>): {
  totals: Map<string, number>;
  agentModels: Map<string, string>;
} {
  const totals = new Map<string, number>();
  const agentModelWeights = new Map<string, Map<string, number>>();
  const fm = data.fleetMetrics;
  if (!fm) return { totals, agentModels: new Map() };

  const allowLocal = allowLocalEntriesOf(fm);
  const scopedAgents = data.scope.team || data.scope.byAgent.size > 0 ? new Set(data.scope.byAgent.keys()) : null;

  const collectFromAgents = (metricId: 'tokens' | 'spend'): Map<string, number> => {
    const out = new Map<string, number>();
    for (const entry of fm.agents) {
      if (!allowLocal && (entry.target === 'local' || entry.env === 'local')) continue;
      if (scopedAgents && !scopedAgents.has(entry.agent)) continue;
      const rows = entry.values[metricId]?.by_model;
      if (!rows?.length) continue;
      addModelBreakdown(out, rows);
      let perAgent = agentModelWeights.get(entry.agent);
      if (!perAgent) {
        perAgent = new Map<string, number>();
        agentModelWeights.set(entry.agent, perAgent);
      }
      addModelBreakdown(perAgent, rows);
    }
    return out;
  };

  if (!data.scope.team) {
    const fleetTokens = new Map<string, number>();
    addModelBreakdown(fleetTokens, fm.metrics.find((m) => m.id === 'tokens')?.by_model);
    if (fleetTokens.size > 0) {
      for (const [k, v] of fleetTokens) totals.set(k, v);
    }
  }
  const agentTokens = collectFromAgents('tokens');
  if (totals.size === 0 && agentTokens.size > 0) {
    for (const [k, v] of agentTokens) totals.set(k, v);
  }

  if (totals.size === 0) {
    if (!data.scope.team) {
      addModelBreakdown(totals, fm.metrics.find((m) => m.id === 'spend')?.by_model);
    }
    const agentSpend = collectFromAgents('spend');
    if (totals.size === 0 && agentSpend.size > 0) {
      for (const [k, v] of agentSpend) totals.set(k, v);
    }
  } else {
    // Populate agentModels even if fleet-level tokens settled totals, when agent tokens had none.
    for (const entry of fm.agents) {
      if (agentModelWeights.has(entry.agent)) continue;
      if (!allowLocal && (entry.target === 'local' || entry.env === 'local')) continue;
      if (scopedAgents && !scopedAgents.has(entry.agent)) continue;
      const rows = entry.values.spend?.by_model;
      if (!rows?.length) continue;
      const perAgent = new Map<string, number>();
      addModelBreakdown(perAgent, rows);
      agentModelWeights.set(entry.agent, perAgent);
    }
  }

  const agentModels = new Map<string, string>();
  for (const [agent, weights] of agentModelWeights) {
    const top = [...weights.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
    if (top) agentModels.set(agent, top[0]);
  }
  return { totals, agentModels };
}

function governanceSourceStateOf(
  data: Pick<ManagerHomeData, 'sourcesStatus' | 'signals'>,
  govModelSignals: readonly SignalRecord[],
): {
  policyKnown: boolean;
  policyNeedsSetup: boolean;
  policySetupEntry: SourceStatusEntry | null;
  shadowDiscoveryEntry: SourceStatusEntry | null;
  unreadyGovernanceSources: SourceStatusEntry[];
} {
  const byId = new Map<string, SourceStatusEntry>();
  let modelPolicyEntry: SourceStatusEntry | null = null;
  let shadowDiscoveryEntry: SourceStatusEntry | null = null;

  for (const entry of data.sourcesStatus?.sources ?? []) {
    if (entry.id === 'model_policy') modelPolicyEntry = entry;
    if (entry.id === 'shadow_discovery') shadowDiscoveryEntry = entry;
    if (entry.category !== 'governance') continue;
    if (entry.status === 'needs_setup' || entry.status === 'no_access') {
      byId.set(entry.id, entry);
    }
  }

  const govSignalSource = data.signals?.sources.find((s) => s.source === 'governance');
  if (
    govSignalSource &&
    (govSignalSource.status === 'needs_setup' || govSignalSource.status === 'no_access') &&
    !byId.has('model_policy')
  ) {
    const synthesized: SourceStatusEntry = {
      id: 'model_policy',
      label: ACC_G4_MODEL_POLICY_LABEL,
      category: 'governance',
      status: govSignalSource.status,
      feeds: ['unapproved_models', 'model_mix'],
      requirements: [],
      ...(govSignalSource.note ? { note: govSignalSource.note } : {}),
    };
    modelPolicyEntry ??= synthesized;
    byId.set('model_policy', synthesized);
  }

  const policyKnown = modelPolicyEntry
    ? modelPolicyEntry.status === 'ready'
    : govSignalSource
      ? govSignalSource.status === 'ready'
      : govModelSignals.length > 0;

  const policyNeedsSetup =
    !policyKnown &&
    Boolean(
      (modelPolicyEntry && (modelPolicyEntry.status === 'needs_setup' || modelPolicyEntry.status === 'no_access')) ||
        (govSignalSource && (govSignalSource.status === 'needs_setup' || govSignalSource.status === 'no_access')),
    );

  const policySetupEntry = policyNeedsSetup ? (byId.get('model_policy') ?? modelPolicyEntry) : null;

  return {
    policyKnown,
    policyNeedsSetup,
    policySetupEntry,
    shadowDiscoveryEntry,
    unreadyGovernanceSources: [...byId.values()],
  };
}

/**
 * Production agents (a serving Production row) whose rows carry `row.identity`, and the ones on a runtime default,
 * busiest by spend first. Null when no production agent reports `row.identity`.
 */
export function identityGapsOf(
  scope: ManagerHomeData['scope'],
  spendByAgent?: ReadonlyMap<string, number>,
): { production: number; gaps: IdentityGapEntry[] } | null {
  let production = 0;
  const gaps: IdentityGapEntry[] = [];
  for (const [agent, rows] of scope.byAgent) {
    const prod = rows.find((r) => isServingRow(r) && envTierRoleOf(r) === 'prod');
    const account = prod && (prod.identity?.trim() || rows.map((r) => r.identity?.trim()).find(Boolean));
    if (!prod || !account) continue;
    production += 1;
    const kind = defaultIdentityOf(account);
    if (!kind) continue;
    gaps.push({
      agent,
      account,
      kind,
      target: prod.target,
      project: scopeProjectOf(prod) ?? projectOf(prod.where) ?? null,
      spendUsd: spendByAgent?.get(agent) ?? null,
      owner: scope.ownersByAgent.get(agent) ?? null,
    });
  }
  if (production === 0) return null;
  gaps.sort((a, b) => (b.spendUsd ?? 0) - (a.spendUsd ?? 0) || a.agent.localeCompare(b.agent));
  return { production, gaps };
}

export function buildGovernanceModel(data: ManagerHomeData, opts?: BuildGovernanceOptions): GovernanceSummaryModel {
  const { scope, signals } = data;
  const shadows = shadowAgentRows(scope.scopedRows);
  const hasRegistrationFact =
    shadows.length > 0 || scope.scopedRows.some((r) => typeof r.registered === 'boolean');

  const shadowAgentsByProject = new Map<string, Set<string>>();
  for (const r of shadows) {
    const p = scopeProjectOf(r) ?? projectOf(r.where);
    if (!p) continue;
    let set = shadowAgentsByProject.get(p);
    if (!set) {
      set = new Set();
      shadowAgentsByProject.set(p, set);
    }
    set.add(r.agent);
  }
  const shadowByProject = new Map<string, number>(
    [...shadowAgentsByProject.entries()].map(([p, set]) => [p, set.size]),
  );
  const topProjects = [...shadowByProject.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));

  const scopedAgents = scope.team || scope.byAgent.size > 0 ? new Set(scope.byAgent.keys()) : undefined;
  const govModelSignals = unapprovedModelSignals(signals?.signals ?? [], scopedAgents);
  const unapprovedAgentsFromSignals = new Set(govModelSignals.map((s) => s.agent));

  const {
    policyKnown,
    policyNeedsSetup,
    policySetupEntry,
    shadowDiscoveryEntry,
    unreadyGovernanceSources,
  } = governanceSourceStateOf(data, govModelSignals);

  const { totals: observedTotals, agentModels: observedAgentModels } = observedModelsOf(data);

  const configuredCounts = new Map<string, number>();
  const unapprovedModelsSet = new Set<string>();
  for (const sig of govModelSignals) {
    const flaggedModel = typeof sig.evidence?.value === 'string' ? sig.evidence.value.trim() : '';
    if (flaggedModel) unapprovedModelsSet.add(flaggedModel);
  }

  const unapproved: UnapprovedModelEntry[] = [];
  const modelRows: GovernanceModelRow[] = [];
  let modelsMeasuredCount = 0;

  for (const [agent, rows] of scope.byAgent) {
    const model = rowModelOf(rows) ?? observedAgentModels.get(agent);
    if (!model) continue;
    modelsMeasuredCount += 1;
    configuredCounts.set(model, (configuredCounts.get(model) ?? 0) + 1);

    const flaggedBySignal = unapprovedAgentsFromSignals.has(agent);
    const approved = !policyKnown || !flaggedBySignal;

    modelRows.push({
      agent,
      model,
      approved,
      owner: scope.ownersByAgent.get(agent) ?? null,
    });

    if (!approved) {
      unapprovedModelsSet.add(model);
      unapproved.push({
        agent,
        model,
        owner: scope.ownersByAgent.get(agent) ?? null,
      });
    }
  }

  unapproved.sort((a, b) => a.model.localeCompare(b.model) || a.agent.localeCompare(b.agent));
  modelRows.sort(
    (a, b) => Number(a.approved) - Number(b.approved) || a.model.localeCompare(b.model) || a.agent.localeCompare(b.agent),
  );

  const mixCounts = observedTotals.size > 0 ? observedTotals : configuredCounts;
  const sortedModels = [...mixCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const maxModel = sortedModels[0]?.[1] || 1;
  const totalModels = sortedModels.reduce((sum, [, n]) => sum + n, 0) || 1;

  const shadowStatus: Status = {
    id: 'acc-g4-shadow',
    title: ACC_STAGE_KPI_SHADOW,
    value: shadows.length.toLocaleString('en-US'),
    detail: shadowByProject.size > 0 ? accG4InProjects(shadowByProject.size) : undefined,
    hover: {
      bullets: [
        { text: shadowDiscoveryEntry?.note?.trim() || ACC_G4_SHADOW_SCANNER_FALLBACK },
        { text: ACC_G4_SHADOW_SCANNER_EXPANDS },
      ],
    },
    footer: {
      label: ACC_G4_F_SHADOW,
      kind: 'list',
      rows: topProjects.slice(0, 3).map(([proj, n]) => ({
        label: proj,
        value: n.toLocaleString('en-US'),
        to: { route: ROUTES.DEV_TOOLS_ADK_FLEET_DETAIL, query: { app: '', tab: '', view: 'governance.shadow', project: proj } },
      })),
      empty: ACC_G4_NO_SHADOW,
    },
  };

  const spendByAgent = agentSpendMapOf(data);
  const identity = identityGapsOf(scope, spendByAgent);
  const gaps = identity?.gaps ?? [];
  const production = identity?.production ?? 0;
  const identityStatus: Status = {
    id: 'acc-g4-identity',
    title: ACC_O24_MAP_BREACH_IDENTITY,
    value: gaps.length.toLocaleString('en-US'),
    detail: accG4OfProduction(production),
    footer: {
      label: ACC_G4_F_IDENTITY,
      kind: 'list',
      rows: gaps.slice(0, 3).map((g) => ({
        label: g.agent,
        value: g.spendUsd !== null && g.spendUsd > 0 ? formatUsd(g.spendUsd) : DEFAULT_IDENTITY_LABEL[g.kind],
        to: { route: ROUTES.DEV_TOOLS_ADK_FLEET_DETAIL, query: { app: '', tab: '', view: 'governance.identity', agent: g.agent } },
      })),
      empty: ACC_G4_NO_IDENTITY,
    },
  };

  const unapprovedByModel = new Map<string, number>();
  for (const entry of unapproved) {
    unapprovedByModel.set(entry.model, (unapprovedByModel.get(entry.model) ?? 0) + 1);
  }
  const topUnapprovedModels = [...unapprovedByModel.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));

  const modelsBase: Status = {
    id: 'acc-g4-models',
    title: ACC_DETAIL_MODELS,
    value: unapproved.length.toLocaleString('en-US'),
    detail: unapproved.length === 0 ? ACC_G4_NO_MODELS : accOfAgents(modelsMeasuredCount),
    footer: {
      label: ACC_G4_F_MODELS,
      kind: 'list',
      rows: topUnapprovedModels.slice(0, 3).map(([model, count]) => ({
        label: model,
        value: count.toLocaleString('en-US'),
        to: { route: ROUTES.DEV_TOOLS_ADK_FLEET_DETAIL, query: { app: '', tab: '', view: 'governance.models', model } },
      })),
      empty: ACC_G4_NO_MODELS,
    },
  };

  const modelsUnreported = unreported(modelsBase);
  const modelsStatus: Status =
    modelsMeasuredCount > 0 && policyKnown
      ? modelsBase
      : policyNeedsSetup
        ? {
            ...modelsUnreported,
            detail: ACC_SOURCES_NOT_SET_UP,
            ...(policySetupEntry && opts?.onOpenSourceSetup
              ? {
                  detailAction: {
                    id: 'acc-g4-models-setup',
                    label: ACC_SOURCES_HOW_TO_SET_UP,
                    ariaLabel: accSourcesSetupActionAria(policySetupEntry.label),
                    onClick: () => opts.onOpenSourceSetup!(policySetupEntry),
                  },
                }
              : {}),
            footer: {
              ...modelsUnreported.footer!,
              empty: ACC_MM_GOV_POLICY_SETUP_CAPTION,
            },
          }
        : {
            ...modelsUnreported,
            ...(modelsMeasuredCount > 0 && !policyKnown ? { detail: ACC_MM_GOV_NO_POLICY } : {}),
          };

  const items: ManagerDomainCardItem[] = [
    {
      key: 'shadow',
      view: 'governance.shadow',
      status: hasRegistrationFact
        ? shadowStatus
        : unreported({
            ...shadowStatus,
            hover: undefined,
          }),
    },
    {
      key: 'identity',
      view: 'governance.identity',
      status: identity ? identityStatus : unreported(identityStatus),
    },
    {
      key: 'models',
      view: 'governance.models',
      status: modelsStatus,
    },
  ];

  const statuses = new Map<string, Status>(items.map((item) => [item.key, item.status]));

  const modelBars: ManagerBarItem[] = sortedModels.map(([model, count]) => {
    const sharePct = `${Math.round((count / totalModels) * 100)}%`;
    if (!policyKnown) {
      return {
        id: model,
        label: model,
        count,
        total: maxModel,
        value: sharePct,
      };
    }
    const approved = !unapprovedModelsSet.has(model);
    return {
      id: model,
      label: model,
      count,
      total: maxModel,
      value: accG4ModelRow(model, approved ? ACC_G4_APPROVED : ACC_G4_NOT_APPROVED, sharePct).replace(`${model}: `, ''),
      state: approved ? undefined : 'warn',
    };
  });

  return {
    shadows,
    unapproved,
    modelRows,
    modelsMeasuredCount,
    policyKnown,
    unreadyGovernanceSources,
    items,
    statuses,
    modelBars,
    identityGaps: identity?.gaps ?? null,
  };
}

export function governanceGroupSummary(data: ManagerHomeData): string | null {
  const { shadows, unapproved, modelsMeasuredCount, policyKnown } = buildGovernanceModel(data);
  if (shadows.length === 0 && (modelsMeasuredCount === 0 || !policyKnown)) return null;
  return accFoldedGovernance(shadows.length, unapproved.length);
}

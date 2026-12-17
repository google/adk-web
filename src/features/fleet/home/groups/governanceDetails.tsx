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
 * Group 4 (`Governance`) detail views (`governance.shadow`, `governance.identity`, `governance.models`).
 */
import React, { useMemo } from 'react';
import {
  ACC_AGENT_STAT_NONE,
  ACC_MGR_COL_AGENT,
  ACC_MGR_COL_OWNER,
  ACC_DETAIL_MODELS,
  ACC_G4_APPROVED,
  ACC_G4_COL_COMMAND,
  ACC_G4_COL_POLICY,
  ACC_G4_COL_PROJECT,
  ACC_G4_COL_RUNTIME,
  ACC_G4_NOT_APPROVED,
  ACC_G4_NO_IDENTITY,
  ACC_G4_NO_MODELS,
  ACC_G4_NO_SHADOW,
  ACC_G4_SEARCH_MODELS,
  ACC_G4_SEARCH_SHADOW,
  ACC_COL_ACCOUNT,
  ACC_COL_RUNS_AS,
  ACC_G4_SEARCH_IDENTITY,
  ACC_O24_MAP_BREACH_IDENTITY,
  ACC_STAGE_KPI_SHADOW,
  ADK_DEPLOY_COL_TARGET,
  accCostOpenAgent,
  accG4CopyHubAdd,
  accG4OpenModelAgent,
} from '../../../../copy.ts';
import { ACC_MM_COST_MTD_TITLE } from '../../../../copy/managerMetrics.ts';
import { ROUTES } from '../../../../routes.ts';
import { TARGET_LABEL } from '../../../../platform/core/format.ts';
import type { AgentRow } from '../../../../hub/types.ts';
import { scopeProjectOf } from '../../../../platform/navigation/scopeGroups.ts';
import { projectOf } from '../../../../platform/core/extensionRowsModel.ts';
import { hubAddCommandOrNull, hubAddPreviewCommandOrNull } from '../../../../platform/fleet/hubAddModel.ts';
import {
  FactAgent,
  FactCode,
  FactMoney,
  FactOwner,
  FactState,
  FactText,
  HomeFactTable,
  type HomeFactColumn,
} from '../detail/HomeFactTable.tsx';
import { useManagerHomeData } from '../managerHomeContext.tsx';
import {
  DEFAULT_IDENTITY_LABEL,
  buildGovernanceModel,
  type GovernanceModelRow,
  type IdentityGapEntry,
} from './governanceModel.ts';
import { HubUnreportedCard } from './HubUnreported.tsx';

/** A target in the Runtime column's words ("Cloud Run"), as every agents table writes it; the raw id only for one it doesn't know. */
const runtimeOf = (target: string): string => (TARGET_LABEL as Readonly<Record<string, string | undefined>>)[target] ?? target;

const SHADOW_COLUMNS: readonly HomeFactColumn<AgentRow>[] = [
  {
    key: 'agent',
    label: ACC_MGR_COL_AGENT,
    shrink: true,
    value: (r) => r.agent,
    cell: (r) => <FactText text={r.agent} />,
  },
  {
    key: 'project',
    label: ACC_G4_COL_PROJECT,
    shrink: true,
    value: (r) => scopeProjectOf(r) ?? projectOf(r.where) ?? '',
    facet: {
      param: 'project',
      values: (r) => {
        const p = scopeProjectOf(r) ?? projectOf(r.where);
        return p ? [p] : [];
      },
    },
    cell: (r) => <FactText text={scopeProjectOf(r) ?? projectOf(r.where) ?? ACC_AGENT_STAT_NONE} />,
  },
  {
    key: 'runtime',
    label: ACC_G4_COL_RUNTIME,
    shrink: true,
    value: (r) => runtimeOf(r.target),
    facet: {
      param: 'runtime',
      values: (r) => [runtimeOf(r.target)],
    },
    cell: (r) => <FactText text={runtimeOf(r.target)} />,
  },
  {
    key: 'target',
    label: ADK_DEPLOY_COL_TARGET,
    fill: true,
    floor: 160,
    value: (r) => r.where,
    cell: (r) => <FactText text={r.where} />,
  },
  {
    key: 'command',
    label: ACC_G4_COL_COMMAND,
    fill: true,
    floor: 220,
    value: (r) => hubAddPreviewCommandOrNull(r) ?? '',
    cell: (r) => {
      const cmd = hubAddPreviewCommandOrNull(r);
      return cmd ? <FactCode text={cmd} /> : <FactText text={ACC_AGENT_STAT_NONE} />;
    },
  },
];

const MODEL_COLUMNS: readonly HomeFactColumn<GovernanceModelRow>[] = [
  {
    key: 'agent',
    label: ACC_MGR_COL_AGENT,
    fill: true,
    floor: 180,
    value: (r) => r.agent,
    cell: (r) => <FactAgent id={`acc-gov-model-${r.agent}`} name={r.agent} />,
  },
  {
    key: 'model',
    label: ACC_DETAIL_MODELS,
    shrink: true,
    value: (r) => r.model,
    facet: {
      param: 'model',
      values: (r) => [r.model],
    },
    cell: (r) => <FactCode text={r.model} />,
  },
  {
    key: 'policy',
    label: ACC_G4_COL_POLICY,
    shrink: true,
    value: (r) => (r.approved ? ACC_G4_APPROVED : ACC_G4_NOT_APPROVED),
    facet: {
      param: 'policy',
      values: (r) => [r.approved ? ACC_G4_APPROVED : ACC_G4_NOT_APPROVED],
      order: [ACC_G4_NOT_APPROVED, ACC_G4_APPROVED],
      defaultPicked: [ACC_G4_NOT_APPROVED],
    },
    cell: (r) =>
      r.approved ? (
        <FactState word={ACC_G4_APPROVED} tone="positive" />
      ) : (
        <FactState word={ACC_G4_NOT_APPROVED} tone="warning" />
      ),
  },
  {
    key: 'owner',
    label: ACC_MGR_COL_OWNER,
    fill: true,
    floor: 140,
    value: (r) => r.owner ?? '',
    cell: (r) => <FactOwner owner={r.owner} />,
  },
];

export const GovernanceShadowDetail: React.FC<{ initialSearch?: string }> = ({ initialSearch }) => {
  const data = useManagerHomeData();
  const { shadows } = useMemo(() => buildGovernanceModel(data), [data]);
  if (shadows.length === 0) return <HubUnreportedCard id="acc-detail-governance-shadow" />;

  return (
    <HomeFactTable
      id="acc-detail-governance-shadow"
      label={ACC_STAGE_KPI_SHADOW}
      columns={SHADOW_COLUMNS}
      rows={shadows}
      rowKey={(r) => `${r.agent}:${r.where}`}
      initialSort={{ key: 'agent', descending: false }}
      actions={(r) => {
        const cmd = hubAddCommandOrNull(r);
        if (!cmd) return [];
        return [
          {
            id: `acc-gov-shadow-copy-${r.agent}`,
            icon: 'content_copy',
            label: accG4CopyHubAdd(r.agent),
            onClick: () => void navigator.clipboard?.writeText(cmd),
          },
        ];
      }}
      empty={ACC_G4_NO_SHADOW}
      search={{
        placeholder: ACC_G4_SEARCH_SHADOW,
        text: (r) => `${r.agent} ${r.where} ${runtimeOf(r.target)}`,
        initial: initialSearch,
      }}
    />
  );
};

const IDENTITY_COLUMNS: readonly HomeFactColumn<IdentityGapEntry>[] = [
  {
    key: 'agent',
    label: ACC_MGR_COL_AGENT,
    fill: true,
    floor: 180,
    value: (r) => r.agent,
    cell: (r) => <FactAgent id={`acc-gov-identity-${r.agent}`} name={r.agent} />,
  },
  {
    key: 'runtime',
    label: ACC_G4_COL_RUNTIME,
    shrink: true,
    value: (r) => runtimeOf(r.target),
    facet: { param: 'runtime', values: (r) => [runtimeOf(r.target)] },
    cell: (r) => <FactText text={runtimeOf(r.target)} />,
  },
  {
    key: 'runs-as',
    label: ACC_COL_RUNS_AS,
    shrink: true,
    value: (r) => DEFAULT_IDENTITY_LABEL[r.kind],
    cell: (r) => <FactText text={DEFAULT_IDENTITY_LABEL[r.kind]} />,
  },
  {
    key: 'account',
    label: ACC_COL_ACCOUNT,
    fill: true,
    floor: 160,
    value: (r) => r.account,
    cell: (r) => <FactCode text={r.account} />,
  },
  {
    key: 'spend',
    label: ACC_MM_COST_MTD_TITLE,
    numeric: true,
    descendingFirst: true,
    value: (r) => r.spendUsd,
    cell: (r) => <FactMoney value={r.spendUsd} />,
  },
  {
    key: 'owner',
    label: ACC_MGR_COL_OWNER,
    fill: true,
    floor: 140,
    value: (r) => r.owner ?? '',
    cell: (r) => <FactOwner owner={r.owner} />,
  },
];

export const GovernanceIdentityDetail: React.FC<{ initialSearch?: string }> = ({ initialSearch }) => {
  const data = useManagerHomeData();
  const { identityGaps } = useMemo(() => buildGovernanceModel(data), [data]);
  if (identityGaps === null) return <HubUnreportedCard id="acc-detail-governance-identity" />;
  return (
    <HomeFactTable
      id="acc-detail-governance-identity"
      label={ACC_O24_MAP_BREACH_IDENTITY}
      columns={IDENTITY_COLUMNS}
      rows={identityGaps}
      rowKey={(r) => r.agent}
      initialSort={{ key: 'spend', descending: true }}
      open={{
        label: (r) => accCostOpenAgent(r.agent),
        onOpen: (r) => data.openAgentIn(ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS, r.agent),
      }}
      empty={ACC_G4_NO_IDENTITY}
      search={{
        placeholder: ACC_G4_SEARCH_IDENTITY,
        text: (r) => `${r.agent} ${r.account} ${r.project ?? ''} ${r.owner ?? ''}`,
        initial: initialSearch,
      }}
    />
  );
};

export const GovernanceModelsDetail: React.FC<{ initialSearch?: string }> = ({ initialSearch }) => {
  const data = useManagerHomeData();
  const { modelsMeasuredCount, policyKnown, modelRows } = useMemo(() => buildGovernanceModel(data), [data]);
  if (modelsMeasuredCount === 0 || !policyKnown) return <HubUnreportedCard id="acc-detail-governance-models" />;
  return (
    <HomeFactTable
      id="acc-detail-governance-models"
      label={ACC_DETAIL_MODELS}
      columns={MODEL_COLUMNS}
      rows={modelRows}
      rowKey={(r) => r.agent}
      initialSort={{ key: 'agent', descending: false }}
      open={{
        label: (r) => accG4OpenModelAgent(r.agent),
        onOpen: (r) => data.openAgent(r.agent),
      }}
      empty={ACC_G4_NO_MODELS}
      search={{
        placeholder: ACC_G4_SEARCH_MODELS,
        text: (r) => `${r.agent} ${r.model} ${r.owner ?? ''}`,
        initial: initialSearch,
      }}
    />
  );
};

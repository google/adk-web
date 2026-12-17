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
 * Group 2 (`Cost & usage`) body on Manager Home:
 * default chart-footer cards (`Spend`, `Month to date`, `Usage spikes`, `Tokens`, with `Limit breaches` available
 * in Edit) with pencil Edit customization and deep links, plus `Spend by model` when spend is reported: the
 * cluster's tail, beside `Tokens` across the last row's two empty slots.
 */
import React, { useMemo } from 'react';
import { ACC_MGR_COST_MODELS_TITLE, ACC_GROUP_COST } from '../../../../copy.ts';
import { ACC_MM_COST_MODELS_FILTER_HINT, accMmCostModelsCount } from '../../../../copy/managerMetrics.ts';
import { useAppNavigate } from '../../../../platform/core/state.ts';
import { homeDetailQuery } from '../../../../platform/fleet/homeDetails.ts';
import { StatusTailCard } from '../../../../platform/shared/calm/StatusTailCard.tsx';
import { sectionBreakdownKey } from '../../../../platform/views/customModules.ts';
import { ROUTES } from '../../../../routes.ts';
import { ManagerBars, type ManagerBarItem } from '../../manager/ManagerParts.tsx';
import { useManagerHomeData } from '../managerHomeContext.tsx';
import { useSectionDomId } from '../../../../platform/views/sectionScope.ts';
import { ManagerDomainCardsSection } from './ManagerDomainCardsSection.tsx';
import { COST_DEFAULT_KEYS, COST_KPI_STORE_KEY, buildCostModel } from './costModel.ts';

export const CostGroupBody: React.FC = () => {
  const data = useManagerHomeData();
  const navigate = useAppNavigate();
  // The tail's ids follow the section's scope (code review #4): Manager's own on the Manager tab.
  const tailId = useSectionDomId('acc-g2-models');
  const model = useMemo(() => buildCostModel(data), [data]);
  const hasTail = model.modelBars.length > 0;
  // A module of Spend by model shows the tail's own split, read the section's way.
  const moduleBreakdowns = useMemo(() => ({ [sectionBreakdownKey('spend', 'model')]: model.modelRows }), [model.modelRows]);
  const interactiveRows = useMemo<ManagerBarItem[]>(
    () =>
      model.modelBars.map((row) => ({
        ...row,
        onClick: () =>
          navigate(ROUTES.DEV_TOOLS_ADK_FLEET_DETAIL, {
            app: '',
            tab: '',
            ...homeDetailQuery('cost.spend', row.unattributed ? {} : { search: row.label }),
          }),
      })),
    [model.modelBars, navigate],
  );
  const namedModelCount = useMemo(
    () => model.modelBars.filter((row) => !row.unattributed).length,
    [model.modelBars],
  );

  return (
    <ManagerDomainCardsSection
      id="acc-manager-home-cost"
      sectionTitle={ACC_GROUP_COST}
      storeKey={COST_KPI_STORE_KEY}
      items={model.items}
      defaults={COST_DEFAULT_KEYS}
      tailLabel={ACC_MGR_COST_MODELS_TITLE}
      customModules
      moduleBreakdowns={moduleBreakdowns}
      tail={
        hasTail ? (
          <StatusTailCard
            id={`${tailId}-card`}
            title={ACC_MGR_COST_MODELS_TITLE}
            align="top"
            end={
              namedModelCount > 0 ? (
                <span className="body-small tabular-nums text-ui-on-surface-variant">
                  {accMmCostModelsCount(namedModelCount)}
                </span>
              ) : undefined
            }
            caption={
              <p className="body-small text-ui-on-surface-variant">{ACC_MM_COST_MODELS_FILTER_HINT}</p>
            }
          >
            <ManagerBars id={tailId} rows={interactiveRows} />
          </StatusTailCard>
        ) : undefined
      }
    />
  );
};

export { costGroupSummary } from './costModel.ts';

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
 * Group 4 (`Governance`) body on Manager Home:
 * 3 chart-footer cards (`Shadow agents`, `No agent identity`, `Unapproved models`)
 * with inline `Not set up` source setup when `model_policy` is unconfigured,
 * plus `Model mix` as the cluster's tail when models are reported.
 */
import React, { useMemo, useState } from 'react';
import { ACC_GROUP_GOVERNANCE, ACC_STAGE_MODEL_MIX } from '../../../../copy.ts';
import { StatusTailCard } from '../../../../platform/shared/calm/StatusTailCard.tsx';
import { useSectionDomId } from '../../../../platform/views/sectionScope.ts';
import { SourceSetupDialog, SourcesSetupAction } from '../../../sources/index.ts';
import { ManagerBars } from '../../manager/ManagerParts.tsx';
import { useManagerHomeData } from '../managerHomeContext.tsx';
import { ManagerDomainCardsSection } from './ManagerDomainCardsSection.tsx';
import {
  GOVERNANCE_DEFAULT_KEYS,
  GOVERNANCE_KPI_STORE_KEY,
  buildGovernanceModel,
} from './governanceModel.ts';

export const GovernanceGroupBody: React.FC = () => {
  const data = useManagerHomeData();
  // The tail's ids follow the section's scope (code review #4): Manager's own on the Manager tab.
  const tailId = useSectionDomId('acc-g4-model-mix');
  const sourcesId = useSectionDomId('acc-g4-governance-sources');
  const [activeSourceId, setActiveSourceId] = useState<string | null>(null);

  const model = useMemo(
    () =>
      buildGovernanceModel(data, {
        onOpenSourceSetup: (entry) => setActiveSourceId(entry.id),
      }),
    [data],
  );

  const project =
    data.sourcesStatus?.project ?? (data.scope.team?.projects.length === 1 ? data.scope.team.projects[0] : null);
  const activeSource = useMemo(
    () => (activeSourceId ? (model.unreadyGovernanceSources.find((entry) => entry.id === activeSourceId) ?? null) : null),
    [activeSourceId, model.unreadyGovernanceSources],
  );
  const hasTail = model.modelBars.length > 0;

  return (
    <>
      <ManagerDomainCardsSection
        id="acc-manager-home-governance"
        headerLead={<SourcesSetupAction id={sourcesId} count={model.unreadyGovernanceSources.length} />}
        sectionTitle={ACC_GROUP_GOVERNANCE}
        storeKey={GOVERNANCE_KPI_STORE_KEY}
        items={model.items}
        defaults={GOVERNANCE_DEFAULT_KEYS}
        tailLabel={ACC_STAGE_MODEL_MIX}
        tail={
          hasTail ? (
            <StatusTailCard id={`${tailId}-card`} title={ACC_STAGE_MODEL_MIX} align="top">
              <ManagerBars id={tailId} rows={model.modelBars} />
            </StatusTailCard>
          ) : undefined
        }
      />
      {activeSource && (
        <SourceSetupDialog
          open
          onClose={() => setActiveSourceId(null)}
          entry={activeSource}
          project={project}
          onCheckAgain={data.refreshSources}
        />
      )}
    </>
  );
};

export { governanceGroupSummary } from './governanceModel.ts';

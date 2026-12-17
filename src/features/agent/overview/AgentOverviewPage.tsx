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
 * The Agent Overview: where an agent opens, at the top of its nav, to see how it is doing across the
 * lifecycle and what to do next. Under the header (the agent's name) the sections, in this order:
 *
 * 1. Key metrics: the shared section (`AgentKeyMetricsSection`): one pick and order for both Homes
 *    and every Overview.
 * 2. Lifecycle: one card holding the lifecycle ring over the five ADLC stages and its inline stage items, the one next
 *    best action a button in the current stage's item (`ring/LifecycleRingBody`).
 * 3. Deployments: one row per environment, Not deployed where the agent isn't (`AgentDeploymentsTable`).
 * 4. Owner, on someone else's agent, when a row names an owner (`AgentOwnerSection`).
 * 5. The archetype modules' sections, then Powered by: the extensions that shape its view (`AgentPoweredBy`).
 *
 * Facts come from the hub (`useAgentOverview`, `useOverviewReadings`). Local, deployed and catalog-only agents all
 * render: each is a set of `agents-list/v1` rows. An agent an extension serves gets the same frame from its row and
 * panels (`ExtensionAgentOverviewPage`, `AgentExtensionOverview`).
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { Button } from '../../../ui/foundation/Button.tsx';
import { useAppNavigate, useParams, useRowScope } from '../../../platform/core/state.ts';
import { cardClass } from '../../../ui/shared/motion.ts';
import { AgentKeyMetricsSection, KeyMetricsSkeleton } from '../../metrics/KeyMetricsSection.tsx';
import { AsyncSurface, type AsyncSource } from '../../../platform/asyncState/index.ts';
import {
  ErrorState,
  PageFrame,
  Section,
  SectionSkeleton,
  sectionDelay,
} from '../../../platform/shared/PageFrame.tsx';
import type { AgentRow } from '../../../hub/index.ts';
import { AgentActionOutcome, useAgentActionRunner, withActions } from '../../../platform/fleet/AgentActions.tsx';
import { agentActionsHeader } from '../../../platform/fleet/agentActionsHeader.tsx';
import { agentDisplayTitleOf, extensionLabelOf, isNeedsRegistrationAgent } from '../../../platform/core/extensionRowsModel.ts';
import { RegisterAgentDialog } from '../../../platform/fleet/RegisterAgentDialog.tsx';
import { useHubAgents } from '../../../platform/fleet/useHubAgents.ts';
import { isUnreadRow } from '../../../hub/lastGoodRows.ts';
import { ExtensionReadError } from '../../../platform/extensions/ExtensionReadError.tsx';
import { overviewSectionsFor } from '../../../archetypes/registry.ts';
import { LifecycleRingBody } from './ring/LifecycleRingBody.tsx';
import { SectionCard } from '../../../ui/shared/calm/SectionCard.tsx';
import { AgentOwnerSection } from './AgentOwnerSection.tsx';
import { AgentBindingsOverview } from './AgentBindingsOverview.tsx';
import { AgentExtensionOverview } from './AgentExtensionOverview.tsx';
import { extensionAgentRow, extensionGroupRow, type OverviewFacts } from '../../../platform/fleet/agentOverviewModel.ts';
import type { OverviewSources } from '../../../platform/metrics/overviewMetrics.ts';
import { fleetGroupKeyOf, fleetGroupPath } from '../../../platform/fleet/fleetGroupModel.ts';
import { ROUTES } from '../../../routes.ts';
import { hubAgent, useAgentOverview, useOverviewReadings } from './useAgentOverview.ts';
import {
  ACC_EMPTY_BACK_HOME,
  ACC_OVERVIEW_LOADING,
  ACC_OVERVIEW_NAV,
  ACC_AGENT_NOT_FOUND_BODY,
  ACC_AGENT_NOT_FOUND_TITLE,
  ACC_OVERVIEW_SECTION_LIFECYCLE,
  REGISTER_BUTTON,
  accOverviewLoadFailed,
} from '../../../copy.ts';

const ID = 'adk-agent-overview';

export const AgentOverviewPage: React.FC = () => {
  const { app, appsLoading } = useParams();
  const scope = useRowScope();
  const navigate = useAppNavigate();
  const { facts, isLoading, error, refetch } = useAgentOverview(app);
  const hub = useHubAgents({ unlistedIfMissing: hubAgent(app) });
  const [registerOpen, setRegisterOpen] = useState(false);
  const { graph, summaries } = useOverviewReadings(app);
  // A fleet's own row opened by URL (`/agents/<fleet>`, no agent of that name): its page is the Fleet page filtered to it.
  const groupRow = facts && !isLoading ? extensionGroupRow(facts.rows, scope) : null;
  const groupFleet = groupRow ? fleetGroupKeyOf(groupRow).fleet : '';
  const groupTarget = groupRow?.target ?? '';
  useEffect(() => {
    if (groupFleet) navigate(fleetGroupPath({ fleet: groupFleet, target: groupTarget }), {}, { replace: true });
  }, [groupFleet, groupTarget, navigate]);

  const retryAll = useCallback(() => {
    refetch();
    void hub.refetch();
  }, [refetch, hub]);

  const pending = !app || isLoading || appsLoading || Boolean(groupRow);
  const overviewSource = useMemo<AsyncSource<OverviewFacts | null, Error>>(
    () => ({
      data: pending ? undefined : facts,
      isPending: pending,
      streaming: hub.extensionsPending && !facts,
      error,
      unread: hub.unread,
      retry: retryAll,
      isEmpty: (value) => value === null,
    }),
    [pending, facts, hub.extensionsPending, error, hub.unread, retryAll],
  );

  const wrapPage = (node: React.ReactNode) => (
    <PageFrame id={ID} title={app || ACC_OVERVIEW_NAV}>
      {node}
    </PageFrame>
  );

  return (
    <AsyncSurface
      id={ID}
      source={overviewSource}
      resetKey={app}
      loading={{
        id: `${ID}-loading`,
        shape: 'cards',
        label: ACC_OVERVIEW_LOADING,
        // The page it opens on: Key metrics over the Development lifecycle section.
        skeleton: (
          <>
            <KeyMetricsSkeleton id={`${ID}-kpis-skeleton`} />
            <SectionSkeleton id={`${ID}-lifecycle-skeleton`} title={ACC_OVERVIEW_SECTION_LIFECYCLE} rows={3} />
          </>
        ),
        wrap: wrapPage,
      }}
      error={(err, retry) =>
        wrapPage(
          <motion.div variants={cardClass} custom={sectionDelay(0)}>
            <ErrorState id={`${ID}-error`} message={accOverviewLoadFailed(err.message)} onRetry={retry ?? refetch} />
          </motion.div>,
        )
      }
      unread={(unread, retry) =>
        wrapPage(
          <motion.div variants={cardClass} custom={sectionDelay(0)}>
            <ExtensionReadError id={`${ID}-unread`} unread={unread} onRetry={retry ?? retryAll} />
          </motion.div>,
        )
      }
      empty={{
        id: `${ID}-no-record`,
        scene: 'registry',
        scope: 'page',
        title: ACC_AGENT_NOT_FOUND_TITLE,
        body: ACC_AGENT_NOT_FOUND_BODY,
        action: { label: ACC_EMPTY_BACK_HOME, onClick: () => navigate(ROUTES.DEV_TOOLS_ADK_HOME, { app: '' }) },
      }}
      emptyWrap={(node) =>
        wrapPage(
          <motion.div variants={cardClass} custom={sectionDelay(0)}>
            {node}
          </motion.div>,
        )
      }
    >
      {(readyFacts) => {
        if (!readyFacts) return null;
        const sources: OverviewSources = { facts: readyFacts, graph, summaries };
        const archetypeSections = overviewSectionsFor(readyFacts.agent, graph);
        const extensionRow = extensionAgentRow(readyFacts.rows, scope);
        if (extensionRow) {
          return <ExtensionAgentOverviewPage row={extensionRow} />;
        }
        const registerRow = isNeedsRegistrationAgent(readyFacts.rows) ? readyFacts.rows[0] : undefined;
        const displayTitle = agentDisplayTitleOf(app, readyFacts.rows);
        return (
          <PageFrame
            id={ID}
            title={displayTitle}
            primary={
              registerRow ? (
                <Button
                  id={`${ID}-register`}
                  type="button"
                  variant="tonal-kit"
                  size="ui-small"
                  onClick={() => setRegisterOpen(true)}
                >
                  {REGISTER_BUTTON}
                </Button>
              ) : undefined
            }
          >
            <AgentKeyMetricsSection id="agent-kpis" agent={readyFacts.agent} sources={sources} delay={sectionDelay(0)} />
            <Section id={`${ID}-lifecycle`} title={ACC_OVERVIEW_SECTION_LIFECYCLE} delay={sectionDelay(1)}>
              <SectionCard id="agent-life-cycle-card">
                <LifecycleRingBody facts={readyFacts} />
              </SectionCard>
            </Section>
            <AgentOwnerSection agent={readyFacts.agent} rows={readyFacts.rows} delay={sectionDelay(2)} />
            {archetypeSections.map((section, i) => (
              <Section key={section.id} id={`${ID}-${section.id}`} title={section.label} delay={sectionDelay(3 + i)}>
                <section.Component id={`${ID}-${section.id}`} app={readyFacts.agent} nodes={section.nodes} />
              </Section>
            ))}
            <AgentBindingsOverview agent={readyFacts.agent} rows={readyFacts.rows} delay={sectionDelay(3 + archetypeSections.length)} />
            {registerOpen && registerRow && <RegisterAgentDialog open row={registerRow} onClose={() => setRegisterOpen(false)} />}
          </PageFrame>
        );
      }}
    </AsyncSurface>
  );
};

const IDENTITY_DIALOG_ACTIONS = new Set(['google-access', 'revoke-google-access', 'setup-google-access']);

/**
 * An agent an extension serves, as any agent's page: its name with the extension's label as a tag, its actions in
 * the header's menu (for its owner: the extension lists another person none) but for the one its extension marks
 * primary, which is the header's filled button (#467), and the Overview drawn from its row and panels. Powered by names
 * the extension the hub says serves it.
 */
const ExtensionAgentOverviewPage: React.FC<{ row: AgentRow }> = ({ row }) => {
  const rawRunner = useAgentActionRunner(row, `${ID}-actions`);
  const runner = withActions(rawRunner, (a) => !IDENTITY_DIALOG_ACTIONS.has(a.id));
  const label = extensionLabelOf(row);
  const { primary, more } = agentActionsHeader(runner, ID);
  const hub = useHubAgents({ includeUnlisted: false });
  // Its fleet's last read failed: the row is the one it last sent in this tab (`withLastGoodRows`).
  const unread = hub.unread.filter((u) => isUnreadRow(row, [u]));
  return (
    <PageFrame id={ID} title={row.display_name?.trim() || row.agent} tag={label} more={more} primary={primary}>
      {unread.length > 0 && <ExtensionReadError id={`${ID}-unread`} unread={unread} onRetry={() => void hub.refetch()} scope="inline" />}
      {runner.outcome && <AgentActionOutcome id={`${ID}-actions-outcome`} outcome={runner.outcome} />}
      <AgentExtensionOverview row={row} runner={runner} />
      {runner.dialog}
    </PageFrame>
  );
};

export default AgentOverviewPage;

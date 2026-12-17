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
 * The `/new-agent` address. New agent is a modal over the page that opens it
 * (`NewAgentDialog`), so the address has no page of its own: it goes to the fleet's Builder entry, the page whose
 * header holds New agent, and hands over the modal to open there, with the address's `template`. Until the hub lists
 * the fleet it shows the wait, a failed read, or that no fleet takes a new agent.
 */
import React, { useCallback, useEffect, useMemo } from 'react';
import { motion } from 'framer-motion';
import { useSearchParams } from 'react-router-dom';
import { ROUTES } from '../../../routes.ts';
import type { AgentRow } from '../../../hub/index.ts';
import { cardClass } from '../../../ui/shared/motion.ts';
import { useAppNavigate } from '../../../platform/core/state.ts';
import { AsyncSurface, type AsyncSource } from '../../../platform/asyncState/index.ts';
import { PageFrame, sectionDelay } from '../../../platform/shared/PageFrame.tsx';
import { hasCapability } from '../../../platform/extensions/index.ts';
import { ExtensionReadError, QueryReadError } from '../../../platform/extensions/ExtensionReadError.tsx';
import { entryRows, extensionEntryRoute } from '../../../platform/extensions/extensionEntries.ts';
import { useHubAgents } from '../../../platform/fleet/useHubAgents.ts';
import { fleetGroupKeyOf } from '../../../platform/fleet/fleetGroupModel.ts';
import { ACC_EMPTY_BACK_HOME, ACC_NEW_AGENT_LOAD_FAILED, ACC_NEW_AGENT_LOADING, ACC_NEW_AGENT_NO_TEMPLATES, ACC_NEW_AGENT_TITLE } from '../../../copy.ts';

const ID = 'adk-new-agent';

function pickFleetRow(rows: readonly AgentRow[], fleet: string | null, target: string | null): AgentRow | null {
  const groups = entryRows(rows);
  if (fleet) {
    const exact = groups.find((r) => fleetGroupKeyOf(r).fleet === fleet && (!target || r.target === target));
    if (exact) return exact;
  }
  return groups.find((r) => hasCapability(r, 'create_agent')) ?? groups[0] ?? null;
}

export const NewAgentPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const navigate = useAppNavigate();
  const hub = useHubAgents();
  const fleetParam = searchParams.get('fleet');
  const targetParam = searchParams.get('target');
  const template = searchParams.get('template');
  const fleetRow = useMemo(() => pickFleetRow(hub.data?.rows ?? [], fleetParam, targetParam), [hub.data, fleetParam, targetParam]);

  useEffect(() => {
    if (!fleetRow) return;
    navigate(
      extensionEntryRoute(fleetRow.extension ?? fleetRow.target, 'builder'),
      { fleet: fleetGroupKeyOf(fleetRow).fleet, target: fleetRow.target },
      { replace: true, state: { newAgent: template ? { template } : {} } },
    );
  }, [fleetRow, navigate, template]);

  const retry = useCallback(() => void hub.refetch(), [hub]);
  const source = useMemo<AsyncSource<AgentRow | null, unknown>>(() => {
    if (!hub.data && !hub.error) return { data: undefined, isPending: true, error: null, retry };
    if (hub.error && !hub.data) return { data: undefined, isPending: false, error: hub.error, retry };
    return {
      data: fleetRow ?? (hub.extensionsPending ? undefined : null),
      isPending: hub.isLoading,
      isFetching: hub.isFetching,
      streaming: hub.extensionsPending,
      error: hub.extensionsError,
      unread: hub.unread,
      retry,
      isEmpty: (v) => v === null,
    };
  }, [hub.data, hub.error, hub.extensionsPending, hub.isLoading, hub.isFetching, hub.extensionsError, hub.unread, fleetRow, retry]);

  const wrapPage = (node: React.ReactNode) => (
    <PageFrame id={ID} title={ACC_NEW_AGENT_TITLE}>
      {node}
    </PageFrame>
  );
  const card = (node: React.ReactNode) =>
    wrapPage(
      <motion.div variants={cardClass} custom={sectionDelay(0)}>
        {node}
      </motion.div>,
    );

  return (
    <AsyncSurface
      id={ID}
      source={source}
      resetKey={`${fleetParam ?? ''}:${targetParam ?? ''}`}
      loading={{ id: `${ID}-loading`, label: ACC_NEW_AGENT_LOADING, wrap: wrapPage }}
      error={(err, retryFn) => card(<QueryReadError id={`${ID}-error`} error={err} fallback={() => ACC_NEW_AGENT_LOAD_FAILED} onRetry={retryFn ?? retry} />)}
      unread={(unread, retryFn) => card(<ExtensionReadError id={`${ID}-unread`} unread={unread} onRetry={retryFn ?? retry} />)}
      empty={{
        id: `${ID}-empty`,
        scene: 'extensions',
        scope: 'page',
        title: ACC_NEW_AGENT_LOAD_FAILED,
        body: ACC_NEW_AGENT_NO_TEMPLATES,
        action: { label: ACC_EMPTY_BACK_HOME, onClick: () => navigate(ROUTES.DEV_TOOLS_ADK_HOME) },
      }}
      emptyWrap={card}
    >
      {/* The fleet is listed: the effect above has gone on to its entry. */}
      {() => null}
    </AsyncSurface>
  );
};

export default NewAgentPage;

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
 * Every page of one agent opens only for an agent in the person's own agents list (route 1: ACC's catalog and every
 * extension's rows). Any other name, a deep link to any sub-page included, gets one plain state: nothing about the
 * agent is drawn, and nothing says whether it exists. While an extension's rows could not be read the agent may be one
 * of its own, so that read's error stands in for the guess, as does a failed full list. A link that names an extension's
 * fleet (`?fleet=&target=`) that the list holds opens too: that is a finished run's, whose agent is never listed. Before
 * it says not found, it asks Agent Registry search once (`searchAgents`): the list reads only the regions its records
 * name, so an agent registered elsewhere is still let in.
 */
import React, { useCallback, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { hubClientId, hubKeys, staleFor, type AgentsList } from '../../hub/index.ts';
import { useHubClient } from '../../platform/query/index.ts';
import { ACC_AGENT_LIST_FAILED, ACC_AGENT_NOT_FOUND_BODY, ACC_AGENT_PAGE_TITLE, ACC_AGENT_NOT_FOUND_TITLE, ACC_EMPTY_BACK_HOME, ACC_OVERVIEW_LOADING } from '../../copy.ts';
import { useHubAgents } from '../../platform/fleet/useHubAgents.ts';
import { ExtensionReadError } from '../../platform/extensions/ExtensionReadError.tsx';
import { ROUTES } from '../../routes.ts';
import { AsyncSurface, combineSources, type AsyncSource } from '../../platform/asyncState/index.ts';
import { ErrorState, PageFrame } from '../../platform/shared/PageFrame.tsx';
import { useAppNavigate, useRowScope } from '../../platform/core/state.ts';
import { agentInList } from '../../platform/fleet/agentScope.ts';

const ID = 'adk-agent-gate';

export const AgentGate: React.FC<{ app: string; children: React.ReactNode }> = ({ app, children }) => {
  const hub = useHubAgents({ unlistedIfMissing: app });
  const scope = useRowScope();
  const navigate = useAppNavigate();
  const listed = !!app && agentInList(hub.data?.rows ?? [], app, scope);
  const waiting = !hub.data || hub.isLoading || hub.extensionsPending || hub.unlistedPending;
  // A failed read says nothing about the agent: the page's own error handling stands.
  const failed = !hub.data && !!hub.error;
  const notFound = !!app && !listed && !failed && !waiting && !hub.unread.length && !hub.extensionsError;
  const client = useHubClient();
  const search = useQuery({
    queryKey: hubKeys.agentsSearch(hubClientId(client), app),
    queryFn: ({ signal }) => client.searchAgents(app, signal),
    enabled: notFound,
    staleTime: staleFor('catalog'),
    retry: false,
    refetchOnWindowFocus: false,
  });

  const retryHub = useCallback(() => {
    void hub.refetch();
  }, [hub]);

  const combinedSource = useMemo(() => {
    const hubSource: AsyncSource<AgentsList, Error> = {
      data: hub.data,
      isPending: !hub.data || hub.isLoading,
      isFetching: hub.isFetching,
      streaming: hub.extensionsPending,
      error: hub.error,
      partialError: hub.extensionsError,
      unread: hub.unread,
      retry: retryHub,
      isEmpty: (list) => !agentInList(list.rows, app, scope),
    };
    const searchSource: AsyncSource<AgentsList, Error> = {
      data: notFound ? search.data : undefined,
      isPending: notFound && search.isPending,
      isFetching: notFound && search.isFetching,
      error: null,
      retry: notFound ? () => void search.refetch() : undefined,
      isEmpty: (list) => !agentInList(list.rows, app, scope),
    };
    return combineSources(hubSource, searchSource);
  }, [
    hub.data,
    hub.isLoading,
    hub.isFetching,
    hub.extensionsPending,
    hub.error,
    hub.extensionsError,
    hub.unread,
    retryHub,
    app,
    scope,
    notFound,
    search,
  ]);

  if (!app || failed) return <>{children}</>;

  const frame = (node: React.ReactNode) => (
    <PageFrame id={ID} title={ACC_AGENT_PAGE_TITLE}>
      {node}
    </PageFrame>
  );

  return (
    <AsyncSurface
      id={ID}
      source={combinedSource}
      resetKey={`${app}\0${scope.fleet ?? ''}\0${scope.target ?? ''}`}
      loading={{
        id: `${ID}-loading`,
        label: ACC_OVERVIEW_LOADING,
        wrap: frame,
      }}
      unread={(unread, retry) => frame(<ExtensionReadError id={`${ID}-unread`} unread={unread} onRetry={retry ?? retryHub} />)}
      error={(_err, retry) => frame(<ErrorState id={`${ID}-list-error`} message={ACC_AGENT_LIST_FAILED} onRetry={retry ?? retryHub} />)}
      empty={{
        id: `${ID}-not-found`,
        scene: 'agents',
        scope: 'page',
        title: ACC_AGENT_NOT_FOUND_TITLE,
        body: ACC_AGENT_NOT_FOUND_BODY,
        action: { label: ACC_EMPTY_BACK_HOME, onClick: () => navigate(ROUTES.DEV_TOOLS_ADK_HOME, { app: '' }) },
      }}
      emptyWrap={frame}
    >
      {() => <>{children}</>}
    </AsyncSurface>
  );
};

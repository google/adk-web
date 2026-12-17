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
 * Manager Home detail subpage (`/fleet-detail/<group>/<id>`):
 * canonicalizes detail aliases, redirects unknown views cleanly back to Manager Home, and renders each
 * second-level view over `ManagerHomeProvider` with a 2-level breadcrumb (`Home / <Title>`)
 * and visible `<h1>` page title.
 */
import React, { useCallback, useMemo } from 'react';
import { Navigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ACC_MGR_HOME_EMPTY_BODY,
  ACC_MGR_HOME_EMPTY_TITLE,
  ACC_MGR_HOME_STEP_HUB_CMD,
  ADK_FLEET_HUB_ERROR,
  ADK_HOME_LOADING,
} from '../../../../copy.ts';
import { ROUTES } from '../../../../routes.ts';
import { useAppNavigate } from '../../../../platform/core/state.ts';
import { fill } from '../../../../platform/shared/evalFormat.ts';
import { ExtensionReadError } from '../../../../platform/extensions/ExtensionReadError.tsx';
import { AsyncSurface, type AsyncSource } from '../../../../platform/asyncState/index.ts';
import {
  ErrorState,
  PageFrame,
  SectionSkeleton,
} from '../../../../platform/shared/PageFrame.tsx';
import { CostLimitsDetail, CostSpendDetail, CostSpikesDetail } from '../groups/costDetails.tsx';
import {
  GovernanceIdentityDetail,
  GovernanceModelsDetail,
  GovernanceShadowDetail,
} from '../groups/governanceDetails.tsx';
import {
  InventoryBelowBaselineDetail,
  InventoryCloudDetail,
  InventoryEvalsDetail,
  InventoryInDevDetail,
  InventoryProjectsDetail,
} from '../groups/inventoryDetails.tsx';
import {
  IssuesAllDetail,
  IssuesFiringDetail,
  IssuesHealthDetail,
  IssuesSecurityDetail,
} from '../groups/issuesDetails.tsx';
import { KpisBreakdownDetail } from '../groups/kpisBreakdownDetail.tsx';
import { KpisActiveDetail, KpisIncidentsDetail } from '../groups/kpisDetails.tsx';
import { ManagerHomeProvider, useBuildManagerHomeData } from '../managerHomeContext.tsx';
import {
  homeDetailOf,
  homeDetailView,
  type HomeDetailView,
} from '../../../../platform/fleet/homeDetails.ts';

function renderDetailBody(view: HomeDetailView, initialSearch?: string): React.ReactNode {
  switch (view) {
    // A Key metrics card's detail lists every row behind its figure, from the card's own read and window.
    case 'kpis.tokens':
      return <KpisBreakdownDetail metricKey="tokens" initialSearch={initialSearch} />;
    case 'kpis.ext-tokens':
      return <KpisBreakdownDetail metricKey="ext-tokens" initialSearch={initialSearch} />;
    case 'kpis.spend':
      return <KpisBreakdownDetail metricKey="spend" initialSearch={initialSearch} />;
    case 'kpis.active':
      return <KpisActiveDetail initialSearch={initialSearch} />;
    case 'kpis.incidents':
      return <KpisIncidentsDetail initialSearch={initialSearch} />;
    case 'kpis.requests':
      return <KpisBreakdownDetail metricKey="requests" initialSearch={initialSearch} />;
    case 'kpis.errors':
      return <KpisBreakdownDetail metricKey="errors" initialSearch={initialSearch} />;
    case 'kpis.latency':
      return <KpisBreakdownDetail metricKey="latency" initialSearch={initialSearch} />;
    case 'inventory.evals':
      return <InventoryEvalsDetail initialSearch={initialSearch} />;
    case 'inventory.projects':
      return <InventoryProjectsDetail initialSearch={initialSearch} />;
    case 'inventory.cloud':
      return <InventoryCloudDetail />;
    case 'inventory.in-dev':
      return <InventoryInDevDetail />;
    case 'inventory.below-baseline':
      return <InventoryBelowBaselineDetail initialSearch={initialSearch} />;
    case 'cost.spend':
      return <CostSpendDetail initialSearch={initialSearch} />;
    case 'cost.spikes':
      return <CostSpikesDetail initialSearch={initialSearch} />;
    case 'cost.limits':
      return <CostLimitsDetail />;
    case 'issues.firing':
      return <IssuesFiringDetail initialSearch={initialSearch} />;
    case 'issues.health':
      return <IssuesHealthDetail initialSearch={initialSearch} />;
    case 'issues.security':
      return <IssuesSecurityDetail initialSearch={initialSearch} />;
    case 'issues.all':
      return <IssuesAllDetail initialSearch={initialSearch} />;
    case 'governance.shadow':
      return <GovernanceShadowDetail initialSearch={initialSearch} />;
    case 'governance.identity':
      return <GovernanceIdentityDetail initialSearch={initialSearch} />;
    case 'governance.models':
      return <GovernanceModelsDetail initialSearch={initialSearch} />;
  }
}

export const ManagerHomeDetailPage: React.FC = () => {
  const navigate = useAppNavigate();
  const [params] = useSearchParams();
  const { group, detail: detailId } = useParams();
  const rawView = group && detailId ? `${group}.${detailId}` : null;
  const initialSearch = params.get('search') ?? undefined;

  const openAgent = useCallback(
    (agent: string, repo?: string) => navigate(ROUTES.DEV_TOOLS_ADK_AGENT_OVERVIEW, { app: agent, repo: repo ?? '' }),
    [navigate],
  );
  const openAgentIn = useCallback(
    (route: string, agent: string) => navigate(route, { app: agent }),
    [navigate],
  );
  const homeData = useBuildManagerHomeData({ openAgent, openAgentIn });
  const { scope } = homeData;
  const { hub, listedAgents } = scope;
  const detail = homeDetailOf(rawView);

  const retryHub = useCallback(() => {
    void hub.refetch();
  }, [hub]);
  const hasContent = homeData.agentGroups.length > 0 || scope.scopedRows.length > 0;
  const detailSource = useMemo<AsyncSource<boolean, Error>>(
    () => ({
      data: hub.data ? hasContent : undefined,
      isPending: !hub.data && !hub.error,
      isFetching: hub.isFetching,
      streaming: hub.extensionsPending,
      error: hub.error,
      partialError: hub.extensionsError,
      unread: hub.unread,
      retry: retryHub,
      isEmpty: (ready) => !ready || (listedAgents.length === 0 && hub.unread.length > 0),
    }),
    [hub.data, hasContent, hub.error, hub.isFetching, hub.extensionsPending, hub.extensionsError, hub.unread, retryHub, listedAgents.length],
  );

  if (!detail) {
    const clean = new URLSearchParams(params);
    clean.delete('search');
    const q = clean.toString();
    return <Navigate to={{ pathname: ROUTES.DEV_TOOLS_ADK_FLEET, search: q ? `?${q}` : '' }} replace />;
  }

  const detailView = homeDetailView(detail);
  const evalDetailHandlesError =
    (detailView === 'inventory.evals' || detailView === 'inventory.below-baseline') &&
    Boolean(homeData.evalModel.error || homeData.evalModel.partialError);
  const pageId = `acc-home-detail-${detail.group}-${detail.id}`;

  return (
    <PageFrame id={pageId} title={detail.title} scopeLabel={scope.scopeLabel || undefined}>
      <AsyncSurface
        id={pageId}
        source={detailSource}
        resetKey={`${scope.team?.id ?? 'all'}:${detail.group}.${detail.id}`}
        loading={{
          id: `${pageId}-loading`,
          shape: 'cards',
          label: ADK_HOME_LOADING,
          nested: true,
          skeleton: <SectionSkeleton id={`${pageId}-skeleton`} title={detail.title} rows={6} />,
        }}
        error={(err, retry) => (
          <ErrorState
            id={`${pageId}-error`}
            message={fill(ADK_FLEET_HUB_ERROR, {
              message: err instanceof Error ? err.message : String(err),
            })}
            onRetry={retry}
          />
        )}
        unread={(unread, retry) => (
          <ExtensionReadError id={`${pageId}-unread`} unread={unread} onRetry={retry ?? retryHub} />
        )}
        empty={{
          id: `${pageId}-empty`,
          scene: 'agents',
          scope: 'page',
          title: ACC_MGR_HOME_EMPTY_TITLE,
          body: ACC_MGR_HOME_EMPTY_BODY,
          command: ACC_MGR_HOME_STEP_HUB_CMD,
        }}
      >
        {(_ready, meta) => (
          <ManagerHomeProvider value={homeData}>
            {meta.unread.length > 0 && (
              <ExtensionReadError id={`${pageId}-unread`} unread={meta.unread} onRetry={retryHub} scope="inline" />
            )}
            {homeData.readErrorMessage && !evalDetailHandlesError && (
              <ErrorState
                id={`${pageId}-read-error`}
                scope="inline"
                message={homeData.readErrorMessage}
                onRetry={homeData.retryReadErrors}
              />
            )}
            {renderDetailBody(detailView, initialSearch)}
          </ManagerHomeProvider>
        )}
      </AsyncSurface>
    </PageFrame>
  );
};

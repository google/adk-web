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

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import { ROUTES } from '../../routes.ts';
import { Button } from '../../ui/foundation/Button.tsx';
import { HeaderIconButton } from '../../ui/shared/HeaderIconButton.tsx';
import { cardClass } from '../../ui/shared/motion.ts';
import type { SpotId } from '../../ui/shared/spot.ts';
import { ACC_SECTION, ACC_TEXT_INSET } from '../../ui/shared/calm/calm.ts';
import { operateDeployment, useAppNavigate, useParams, useAppDeployments, useCloudStatus } from '../../platform/core/state.ts';
import { deploymentScopeResource } from '../../platform/core/runtimeScope.ts';
import { openProjectPicker } from '../../platform/cloud/projectPickerStore.ts';
import type { Deployment } from '../../platform/core/adkTypes.ts';
import { useHubClient } from '../../platform/query/index.ts';
import { invalidateDomains } from '../../platform/query/domainInvalidation.ts';
import { useActivityFeed } from '../../hub/activityStore.ts';
import { useCapabilities } from '../../platform/shared/capabilitiesStore.ts';
import { AsyncSurface, type AsyncSource } from '../../platform/asyncState/index.ts';
import { ADK_CONTENT_DELAY, ErrorState, PageFrame } from '../../platform/shared/PageFrame.tsx';
import { DeploymentCanvas } from './DeploymentCanvas.tsx';
import { cardTitleOf, sortCards, toDeploymentCardRow, type DeploymentCardRow } from './deploymentCardsModel.ts';
import { DEPLOY_POLL_MS, useDeployPoll } from './deploymentParts.tsx';
import { DEPLOYMENTS_SKELETON_COLUMNS, DeploymentsTable } from './DeploymentsTable.tsx';
import { isDeployJobActive, isDeployJobFinished, matchesDeployJob, reattachDeployJob, useDeployJob } from './deployJobStore.ts';
import { DEPLOYMENT_VIEW_PARAM, readDeploymentLink, type DeploymentTab } from './logs/deploymentLogsModel.ts';
import type { DeploymentLogsLink } from './logs/DeploymentLogs.tsx';
import { NewDeployDialog } from './NewDeployDialog.tsx';
import { envTierRoleOf } from '../../platform/fleet/agentDeploymentsModel.ts';
import { agentEnvironmentPlanOf } from '../../platform/fleet/agentEnvironmentsModel.ts';
import { hubAgent } from '../../platform/fleet/agentOverviewQueries.ts';
import { useAgentRows } from '../../platform/fleet/useHubAgents.ts';
import { TryDeployedDialog } from './TryDeployedDialog.tsx';
import {
  ACC_DEPLOYMENTS_EMPTY_BODY,
  ACC_DEP_OPEN_MONITORING,
  ADK_DEP_OPEN_IN_CONSOLE,
  ACC_CLOUD_UNREACHABLE,
  ACC_STAGE_CLEAR_FILTER,
  ADK_DEPLOY_DIALOG_VIEW_LOG,
  ADK_DEPLOY_TRY,
  ADK_NAV_DEPLOYMENTS,
  ADK_OPERATE_DEPLOY,
  ADK_OPERATE_DEPLOY_RUNNING,
  ADK_PAGE_DISCONNECTED_BODY,
  ADK_PAGE_DISCONNECTED_TITLE,
  ADK_PAGE_LOAD_FAILED,
  ADK_PAGE_LOADING,
  ADK_PAGE_NO_DEPLOYMENTS_TITLE,
} from '../../copy.ts';

const ID = 'adk-deployments';

/**
 * AdkDeploymentsView — the agent's own deployments (only the agent in the path; other agents and services in the
 * project are not listed). The landing is one table of the
 * agent's deployments under the page title (`DeploymentsTable`). A row, or arriving with `?deployment=<id>` (or a `/logs`
 * redirect, `?view=logs`), opens that deployment's page: its title is the deployment ("Production · Cloud Run", one more
 * breadcrumb), its header holds Open in Monitoring, Try it and Deploy (on its environment), and its body is Overview and
 * Logs (`DeploymentCanvas`). No row opens a side panel.
 */
export const DeploymentsView: React.FC = () => {
  const { app, params, update } = useParams();
  const navigate = useAppNavigate();
  const hub = useHubClient();
  const queryClient = useQueryClient();
  const status = useCloudStatus();
  const query = useAppDeployments(app);
  const { data, mine } = query;
  const agentName = hubAgent(app);
  const activeJob = useDeployJob(app);
  const { rows: activityRows } = useActivityFeed();
  const activeFeedDeploy = useMemo(
    () => activityRows.find((r) => r.status === 'running' && r.agent === agentName && /\bdeploy\b/i.test(r.command)) ?? null,
    [activityRows, agentName],
  );
  const jobActive = isDeployJobActive(activeJob);
  const cliDeployActive = Boolean(activeFeedDeploy);
  const rolling = jobActive || cliDeployActive || !!data?.deployInProgress || mine.some((d) => d.state === 'updating');
  useDeployPoll(query.refetch, rolling ? DEPLOY_POLL_MS.rollout : DEPLOY_POLL_MS.deployments, !!app);

  // Reattach to an in-flight hub deploy job across browser reloads, and refresh on CLI-only deploy settlement.
  const cliRunIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (activeFeedDeploy?.jobId && !jobActive) {
      void reattachDeployJob({
        client: hub,
        queryClient,
        app,
        jobId: activeFeedDeploy.jobId,
        onSettled: () => void query.refetch(),
      });
      return;
    }
    if (activeFeedDeploy && !activeFeedDeploy.jobId) {
      cliRunIdRef.current = activeFeedDeploy.id;
      return;
    }
    const prevId = cliRunIdRef.current;
    if (prevId) {
      const finished = activityRows.find((r) => r.id === prevId && r.status !== 'running');
      if (finished || !activeFeedDeploy) {
        cliRunIdRef.current = null;
        void invalidateDomains(queryClient, hub, ['fleet', 'session'], { agents: [agentName], local: true });
        void query.refetch();
      }
    }
  }, [activeFeedDeploy, activityRows, jobActive, hub, queryClient, app, agentName, query]);

  const [tryFor, setTryFor] = useState<Deployment | null>(null);
  const handleTry = (d: Deployment) => {
    setTryFor(d);
  };

  const { canWriteCloud: canDeploy } = useCapabilities({ params });
  const deployOpen = canDeploy && params.get('deploy') === '1';
  const setDeployOpen = (open: boolean) => {
    if (canDeploy) update({ deploy: open ? '1' : null, ...(open ? {} : { deployEnv: null }) });
  };

  const closeDeploy = () => {
    let keyboard = true;
    try {
      keyboard = document.activeElement?.matches(':focus-visible') ?? true;
    } catch {
      /* fallback to keyboard focus restore */
    }
    setDeployOpen(false);
    if (!keyboard) return;
    let frames = 30;
    const refocus = () => {
      if (document.querySelector('[role="dialog"]') && frames-- > 0) return void window.requestAnimationFrame(refocus);
      document.getElementById(`${ID}-new`)?.focus({ preventScroll: true });
    };
    window.requestAnimationFrame(refocus);
  };

  const link = readDeploymentLink(params);
  const project = data?.project ?? status.data?.project ?? '';
  const region = data?.region ?? status.data?.region ?? '';
  const matchedServerRow = useMemo(
    () => (activeJob ? mine.find((d) => matchesDeployJob(activeJob, d)) ?? null : null),
    [activeJob, mine],
  );
  const effectiveMine = useMemo<Deployment[]>(() => {
    if (!activeJob) return mine;
    const isRunning = isDeployJobActive(activeJob);
    const syntheticId = activeJob.optimisticDeploymentId ?? `${agentName}-${activeJob.env || activeJob.target || 'deploy'}-pending`;
    const keepOptimistic =
      isRunning ||
      activeJob.phase === 'failed' ||
      activeJob.phase === 'interrupted' ||
      activeJob.phase === 'succeeded' ||
      (activeJob.phase === 'cancelled' && link.deployment === syntheticId);
    if (matchedServerRow) {
      if (isRunning) {
        return mine.map((d) =>
          d.id === matchedServerRow.id
            ? {
                ...d,
                state: 'updating',
                stateKind: 'updating',
                rawState: 'deploying',
                deployState: 'deploying',
              }
            : d,
        );
      }
      if (
        activeJob.phase === 'failed' &&
        matchedServerRow.deployState !== 'failed' &&
        matchedServerRow.lastDeployStatus !== 'failed'
      ) {
        return mine.map((d) =>
          d.id === matchedServerRow.id
            ? {
                ...d,
                lastDeployStatus: 'failed',
                deployState: 'failed',
                deployError: activeJob.error ?? d.deployError,
              }
            : d,
        );
      }
      return mine;
    }
    if (!keepOptimistic) return mine;
    const env = activeJob.env;
    const target = activeJob.target ?? 'cloud_run';
    const finishedSuccess = activeJob.phase === 'succeeded';
    const finishedFailed = activeJob.phase === 'failed';
    const finishedCancelled = activeJob.phase === 'cancelled';
    const synthState: Deployment['state'] = finishedSuccess
      ? 'ready'
      : finishedFailed
        ? 'failed'
        : finishedCancelled
          ? 'unknown'
          : 'updating';
    const synthStateKind: Deployment['stateKind'] = finishedSuccess
      ? activeJob.warning
        ? 'unlisted'
        : 'serving'
      : finishedFailed
        ? 'failed'
        : finishedCancelled
          ? 'unknown'
          : 'updating';
    const synthRawState = isRunning ? 'deploying' : activeJob.phase;
    const synthDeployState: Deployment['deployState'] = isRunning
      ? 'deploying'
      : finishedSuccess
        ? 'ready'
        : finishedFailed
          ? 'failed'
          : undefined;
    const synthetic: Deployment = {
      id: syntheticId,
      ...(activeJob.deploymentId ? { deploymentId: activeJob.deploymentId } : {}),
      target,
      region: activeJob.region || region,
      project: activeJob.project || project,
      resourceName: activeJob.resource || '',
      displayName: activeJob.displayName || activeJob.serviceName || agentName,
      state: synthState,
      stateKind: synthStateKind,
      rawState: synthRawState,
      ...(synthDeployState ? { deployState: synthDeployState } : {}),
      deployStartedAt: activeJob.startedAt,
      ...(activeJob.error ? { deployError: activeJob.error } : {}),
      ...(finishedFailed ? { lastDeployStatus: 'failed' } : finishedSuccess ? { lastDeployStatus: 'succeeded' } : {}),
      labels: env ? { env } : {},
      matchesApp: true,
      agent: agentName,
      ...(env ? { env } : {}),
      optimistic: !finishedSuccess || isDeployJobFinished(activeJob),
    };
    return [...mine, synthetic];
  }, [activeJob, matchedServerRow, mine, agentName, region, project, link.deployment]);

  const rows: DeploymentCardRow[] = sortCards(effectiveMine.map(toDeploymentCardRow));
  const multiProject = useMemo(
    () => new Set(rows.map((r) => r.deployment.project).filter(Boolean)).size > 1,
    [rows],
  );
  const hubRows = useAgentRows();
  const agentHubRows = (hubRows.data ?? []).filter((r) => r.agent === agentName);
  const { environments: dialogEnvs, defaultEnv: dialogDefaultEnv, envTiers: dialogEnvTiers } =
    agentEnvironmentPlanOf(agentHubRows).deployDialogOptions();
  const history = (data?.history ?? []).filter((h) => mine.some((d) => d.id === h.deploymentId));
  const connected = !!status.data?.connected;

  // Deep links (`?deployment=<id>&view=logs&trace=…&revision=…&from=…&to=…`) or `/logs` redirects (`?view=logs`) open the deployment.
  const logsRedirectTarget = !link.deployment && params.get(DEPLOYMENT_VIEW_PARAM) === 'logs' ? operateDeployment(effectiveMine, 'cloud_run') : null;
  const targetId = link.deployment ?? logsRedirectTarget?.id ?? null;
  const openRow = rows.find((r) => r.deployment.id === targetId) ?? null;
  useEffect(() => {
    if (!targetId || !activeJob?.optimisticDeploymentId || targetId !== activeJob.optimisticDeploymentId) return;
    if (matchedServerRow && matchedServerRow.id !== targetId) {
      update({ deployment: matchedServerRow.id });
    }
  }, [targetId, activeJob?.optimisticDeploymentId, matchedServerRow, update]);
  const logsLink: DeploymentLogsLink | null =
    link.trace || link.from || link.revision
      ? { trace: link.trace, revision: link.revision, from: link.from, to: link.to }
      : null;

  const openDeployment = (d: Deployment) => update({ deployment: d.id, view: null, trace: null, revision: null, from: null, to: null });
  const openLogs = (d: Deployment, revision?: string | null) =>
    update({ deployment: d.id, view: 'logs', trace: null, revision: revision ?? null, from: null, to: null });
  const setTab = (tab: DeploymentTab) =>
    update({
      deployment: openRow?.deployment.id ?? null,
      view: tab === 'overview' ? null : tab,
      ...(tab !== 'logs' ? { trace: null, revision: null, from: null, to: null } : {}),
    });
  const backToCards = () => update({ deployment: null, view: null, trace: null, revision: null, from: null, to: null });

  const isFailedRow = (r: DeploymentCardRow) => r.deployment.state === 'failed' || r.deployment.lastDeployStatus === 'failed';
  const prodRow = rows.find(
    (r) => envTierRoleOf({ env: r.deployment.env ?? r.envKey, tier: r.deployment.tier, stage: r.deployment.stage }) === 'prod',
  );
  const failedRow = rows.find(isFailedRow);
  const spotsOf = (r: DeploymentCardRow): SpotId[] => {
    const at = (x?: DeploymentCardRow) => !!x && x.deployment.id === r.deployment.id;
    return [at(prodRow) && 'deployments:prod', at(failedRow) && 'deployments:failed'].filter((x): x is SpotId => !!x);
  };

  const canvas = (!!data || !!openRow?.deployment.optimistic) && !!openRow;
  const deployButton = connected && canDeploy && (
    <Button id={`${ID}-new`} variant="accent" size="ui-small" onClick={() => setDeployOpen(true)}>
      {ADK_OPERATE_DEPLOY}
    </Button>
  );
  const activeDeploymentTarget =
    matchedServerRow?.id ??
    activeJob?.optimisticDeploymentId ??
    effectiveMine.find((d) => d.deployState === 'deploying' || d.rawState === 'deploying')?.id ??
    null;
  const inProgress = !canvas && connected && (data?.deployInProgress || jobActive || cliDeployActive) && (
    <motion.div
      variants={cardClass}
      custom={ADK_CONTENT_DELAY}
      role="status"
      id={`${ID}-in-progress`}
      className={`flex flex-wrap items-center gap-2 body-medium text-ui-on-surface ${ACC_TEXT_INSET}`}
    >
      <span aria-hidden className="size-2 animate-pulse rounded-full bg-[color:var(--sys-color-accent-fixed)] motion-reduce:animate-none" />
      <span>{ADK_OPERATE_DEPLOY_RUNNING}</span>
      {jobActive && canDeploy && (
        <Button
          id={`${ID}-view-log`}
          variant="on-surface"
          size="ui-small"
          onClick={() => (activeDeploymentTarget ? update({ deployment: activeDeploymentTarget, view: null }) : setDeployOpen(true))}
        >
          {ADK_DEPLOY_DIALOG_VIEW_LOG}
        </Button>
      )}
    </motion.div>
  );

  const retryStatus = useCallback(() => {
    void status.refetch();
  }, [status]);
  const retryDeployments = useCallback(() => {
    void query.refetch();
  }, [query]);
  const cloudSource = useMemo<AsyncSource<boolean, Error>>(
    () => ({
      data: status.data ? connected : undefined,
      isPending: !status.data && !status.isError,
      isFetching: status.isFetching,
      error: !status.data && status.isError ? ((status.error as Error | null) ?? new Error(ACC_CLOUD_UNREACHABLE)) : null,
      retry: retryStatus,
      isEmpty: (isConnected) => !isConnected,
    }),
    [status.data, connected, status.isError, status.isFetching, status.error, retryStatus],
  );
  const deploymentsSource = useMemo<AsyncSource<readonly Deployment[], Error>>(
    () => ({
      data: query.data || effectiveMine.some((d) => d.optimistic) ? effectiveMine : undefined,
      isPending: !query.data && !query.error && !effectiveMine.some((d) => d.optimistic),
      isFetching: query.isFetching,
      error: (query.error as Error | null) ?? null,
      retry: retryDeployments,
      isEmpty: (list) => list.length === 0,
    }),
    [query.data, effectiveMine, query.error, query.isFetching, retryDeployments],
  );
  const wrapLoadingSection = (node: React.ReactNode) => (
    <motion.section variants={cardClass} custom={ADK_CONTENT_DELAY} className={ACC_SECTION}>
      {node}
    </motion.section>
  );

  return (
    <PageFrame
      id={ID}
      title={canvas && openRow ? cardTitleOf(openRow) : ADK_NAV_DEPLOYMENTS}
      tag={canvas && openRow?.envTag ? openRow.envTag : undefined}
      back={canvas ? { onClick: backToCards } : undefined}
      actions={
        canvas && openRow ? (
          <>
            <HeaderIconButton
              id={`${ID}-monitoring`}
              icon="monitoring"
              label={ACC_DEP_OPEN_MONITORING}
              onClick={() => navigate(ROUTES.DEV_TOOLS_ADK_MONITORING, { deployment: openRow.deployment.id })}
            />
            {/* The runtime's own console page, when the hub names one: it opens in a new tab. */}
            {openRow.deployment.consoleUrl && (
              <HeaderIconButton
                id={`${ID}-console`}
                icon="open_in_new"
                label={ADK_DEP_OPEN_IN_CONSOLE}
                href={openRow.deployment.consoleUrl}
                target="_blank"
                rel="noopener noreferrer"
              />
            )}
          </>
        ) : undefined
      }
      primary={
        canvas && openRow ? (
          <>
            <Button
              id={`${ID}-try`}
              variant="tonal-kit"
              size="ui-small"
              disabled={
                openRow.deployment.state === 'failed' ||
                openRow.deployment.optimistic ||
                openRow.deployment.deployState === 'deploying' ||
                openRow.deployment.rawState === 'deploying'
              }
              onClick={() => handleTry(openRow.deployment)}
            >
              {ADK_DEPLOY_TRY}
            </Button>
            {deployButton}
          </>
        ) : (
          deployButton
        )
      }
    >
      {inProgress}
      <AsyncSurface
        id={`${ID}-cloud`}
        source={cloudSource}
        loading={{
          id: `${ID}-loading`,
          // The deployments are a table (`DeploymentsTable`): its skeleton, columns and lines as they will be.
          shape: 'table',
          label: ADK_PAGE_LOADING,
          table: { columns: DEPLOYMENTS_SKELETON_COLUMNS },
          wrap: wrapLoadingSection,
        }}
        error={(_err, retry) => (
          <motion.div variants={cardClass} custom={ADK_CONTENT_DELAY}>
            <ErrorState id={`${ID}-unreachable`} message={ACC_CLOUD_UNREACHABLE} onRetry={retry} />
          </motion.div>
        )}
        empty={{
          id: `${ID}-disconnected`,
          scene: 'connect',
          scope: 'page',
          title: ADK_PAGE_DISCONNECTED_TITLE,
          body: ADK_PAGE_DISCONNECTED_BODY,
          action: {
            label: ADK_PAGE_DISCONNECTED_TITLE,
            onClick: () => openProjectPicker(),
            accent: true,
          },
        }}
        emptyWrap={(node) => (
          <motion.div variants={cardClass} custom={ADK_CONTENT_DELAY}>
            {node}
          </motion.div>
        )}
      >
        {() => (
          <AsyncSurface
            id={ID}
            source={deploymentsSource}
            resetKey={app}
            loading={{
              id: `${ID}-loading`,
              shape: 'table',
              label: ADK_PAGE_LOADING,
              table: { columns: DEPLOYMENTS_SKELETON_COLUMNS },
              wrap: wrapLoadingSection,
            }}
            error={(err, retry) => (
              <motion.div variants={cardClass} custom={ADK_CONTENT_DELAY}>
                <ErrorState id={`${ID}-error`} message={ADK_PAGE_LOAD_FAILED.replace('{message}', err.message)} onRetry={retry} />
              </motion.div>
            )}
            empty={{
              id: `${ID}-mine-empty`,
              scene: 'deployments',
              scope: 'page',
              title: ADK_PAGE_NO_DEPLOYMENTS_TITLE,
              body: ACC_DEPLOYMENTS_EMPTY_BODY.replace('{agent}', app),
              action: canDeploy
                ? {
                    label: ADK_OPERATE_DEPLOY,
                    onClick: () => setDeployOpen(true),
                  }
                : {
                    label: ACC_STAGE_CLEAR_FILTER,
                    onClick: () => navigate(ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS, { app: '' }),
                  },
            }}
            emptyWrap={wrapLoadingSection}
          >
            {() =>
              canvas ? (
                <DeploymentCanvas
                  key={openRow.deployment.id}
                  app={app}
                  row={openRow}
                  resource={openRow.deployment.optimistic ? undefined : deploymentScopeResource(openRow.deployment, mine)}
                  showProject={multiProject}
                  history={history}
                  tab={link.tab}
                  onTab={setTab}
                  onOpenLogs={(revisionName) => openLogs(openRow.deployment, revisionName)}
                  onDismissOptimistic={backToCards}
                  logsLink={logsLink}
                />
              ) : (
                <motion.section variants={cardClass} custom={ADK_CONTENT_DELAY} className={ACC_SECTION}>
                  <DeploymentsTable
                    id={`${ID}-list`}
                    app={app}
                    rows={rows}
                    history={history}
                    spotsOf={spotsOf}
                    onOpen={openDeployment}
                    onOpenLogs={openLogs}
                    onTry={handleTry}
                  />
                </motion.section>
              )
            }
          </AsyncSurface>
        )}
      </AsyncSurface>

      {tryFor && (
        <TryDeployedDialog
          open
          onClose={() => setTryFor(null)}
          app={app}
          project={project}
          deployments={mine}
          initialId={tryFor.id}
          onStart={(d, user) => {
            setTryFor(null);
            navigate(ROUTES.DEV_TOOLS_ADK_PLAYGROUND, {
              try: d.id,
              tryUser: user,
            });
          }}
        />
      )}
      <NewDeployDialog
        open={canDeploy && deployOpen}
        onClose={closeDeploy}
        app={app}
        project={project}
        region={region}
        runtimes={mine.filter((d) => d.target === 'agent_runtime')}
        deployments={mine}
        onStarted={(deploymentId) => update({ deploy: null, deployEnv: null, deployment: deploymentId, view: null })}
        environments={dialogEnvs}
        defaultEnv={dialogDefaultEnv}
        envTiers={dialogEnvTiers}
        initialEnv={params.get('deployEnv') ?? openRow?.deployment.env ?? openRow?.envKey ?? null}
        initialTarget={openRow?.deployment.target ?? mine[0]?.target ?? null}
      />
    </PageFrame>
  );
};

export default DeploymentsView;

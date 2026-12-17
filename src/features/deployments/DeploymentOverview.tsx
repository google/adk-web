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
 * A deployment's Overview: first a compact inline metadata strip
 * (status, endpoint with link and Copy, region, last deployment with its failure reason once, and conditional channel,
 * live error, or eval evidence), then its Revisions explorer and deploy history (`DeploymentRevisions.tsx`). Its traffic
 * figures live on Monitoring (Open in Monitoring in the page header), so the Overview repeats none.
 */
import React from 'react';
import { Icon } from '../../styles/Icons.tsx';
import { cn } from '../../lib/utils.ts';
import { ACC_CARD_MUTED } from '../../ui/shared/card.ts';
import { CopyableValue } from '../../ui/shared/CopyableValue.tsx';
import { Fact, FactList } from '../../ui/shared/FactList.tsx';
import { ACC_TEXT_INSET } from '../../ui/shared/calm/calm.ts';
import { cleanHubErrorMessage } from '../../platform/core/hubMappers.ts';
import { TARGET_LABEL, deploymentLocator, relativeTime } from '../../platform/core/format.ts';
import type { DeployHistoryEntry, Deployment } from '../../platform/core/adkTypes.ts';
import { StateMark } from '../../platform/shared/PageFrame.tsx';
import { deploymentEnvOf } from '../../platform/core/runtimeScope.ts';
import { activeRevisionOf, endpointUrlOf, lastDeployAtOf, type DeploymentCardRow } from './deploymentCardsModel.ts';
import { DeploySource, DeployStatus, deployLength, deploysOf, failureReasonOf, unlistedResourceOf, useDeploymentLive } from './deploymentParts.tsx';
import { DeploymentDeploysSection, DeploymentRevisionsSection } from './DeploymentRevisions.tsx';
import { DeploymentRolloutCard } from './DeploymentRolloutCard.tsx';
import { dismissDeployJob, matchesDeployJob, useDeployJob } from './deployJobStore.ts';
import {
  ACC_AGENT_FACT_LAST_DEPLOY,
  ACC_DEP_CHANNEL,
  ACC_DEP_COL_ENDPOINT,
  ACC_DEP_COL_RUNTIME,
  ACC_DEP_COPY_ENDPOINT,
  ACC_DEP_ENDPOINT_COPIED,
  ACC_DEP_EVIDENCE,
  ACC_DEP_ROLLOUT_ENDPOINT_PENDING,
  ACC_ENV_TIER_LABEL,
  ACC_ENV_TIER_UNSET,
  ADK_DEPLOY_CHANNEL_DAILY,
  ADK_DEPLOY_CHANNEL_RELEASE,
  ADK_DEPLOY_FACT_LIVE,
  ADK_DEPLOY_REVISION,
  LABEL_PROJECT,
  LABEL_REGION,
  LABEL_STATUS,
  adkDeployEvidenceSummary,
} from '../../copy.ts';

const channelLabel = (channel?: string | null) =>
  channel === 'release' ? ADK_DEPLOY_CHANNEL_RELEASE : channel === 'daily' ? ADK_DEPLOY_CHANNEL_DAILY : null;

export const DeploymentOverview: React.FC<{
  app: string;
  row: DeploymentCardRow;
  resource?: string;
  showProject?: boolean;
  history: readonly DeployHistoryEntry[];
  onOpenLogs?: (revisionName?: string | null) => void;
  onDismissOptimistic?: () => void;
}> = ({ app, row, resource, showProject, history, onOpenLogs, onDismissOptimistic }) => {
  const { deployment } = row;
  const id = `adk-deployment-${deployment.id}-overview`;
  const activeJob = useDeployJob(app);
  const matchedJob = activeJob && matchesDeployJob(activeJob, deployment) ? activeJob : null;
  const showRollout = matchedJob !== null || deployment.deployState === 'deploying';
  const live = useDeploymentLive(
    app,
    deployment.id,
    !deployment.optimistic,
    deploymentEnvOf(app, deployment),
    resource ?? unlistedResourceOf(deployment),
  );
  const deploys = deploysOf(history, deployment.id);
  const chan = channelLabel(deployment.labels?.channel);
  const rawReason = failureReasonOf(deployment, deploys);
  const rolloutError = showRollout ? (matchedJob?.error ?? null) : null;
  const reason = rawReason && rolloutError && rolloutError.includes(rawReason) ? null : rawReason;
  const rawLiveError =
    live.data?.error ??
    (live.error instanceof Error ? cleanHubErrorMessage(live.error.message) : null) ??
    (live.isSuccess ? null : deployment.attention) ??
    null;
  const liveError =
    rawLiveError && rawLiveError !== reason && !(rolloutError && rolloutError.includes(rawLiveError))
      ? rawLiveError
      : null;
  const revisions = live.data?.revisions ?? [];
  const active = activeRevisionOf(revisions, deployment);
  const last = deploys[0];
  const lastAt = lastDeployAtOf(row, last?.startedAt, revisions);
  return (
    <div className="flex min-w-0 flex-col gap-6">
      {showRollout && (
        <DeploymentRolloutCard
          app={app}
          deployment={deployment}
          job={matchedJob}
          onDismiss={() => {
            dismissDeployJob(app);
            if (deployment.optimistic) onDismissOptimistic?.();
          }}
        />
      )}
      <div
        id={`${id}-facts-strip`}
        data-deployment-facts-strip=""
        className={cn(ACC_TEXT_INSET, 'border-b border-[color:var(--acc-card-edge)] pb-4')}
      >
        <FactList id={`${id}-facts`} data-deployment-facts="" layout="inline">
          <Fact label={LABEL_STATUS} labelHidden>
            <StateMark state={deployment.state} stateKind={deployment.stateKind} rawState={deployment.deployState ?? deployment.rawState} />
          </Fact>
          {row.tierUnset && (
            <Fact label={ACC_ENV_TIER_LABEL} data="tier-unset">
              <span data-tier-unset="">{ACC_ENV_TIER_UNSET}</span>
            </Fact>
          )}
          <Fact label={ACC_DEP_COL_RUNTIME} data="runtime">
            {TARGET_LABEL[deployment.target]}
          </Fact>
          <Fact label={ACC_DEP_COL_ENDPOINT} valueClassName="flex max-w-[380px] items-center gap-1">
            <EndpointValue id={id} deployment={deployment} liveUrl={live.data?.url} />
          </Fact>
          <Fact label={LABEL_REGION}>{deployment.region}</Fact>
          {showProject && deployment.project && (
            <Fact label={LABEL_PROJECT} data="project">
              {deployment.project}
            </Fact>
          )}
          {active && revisions.length === 0 && (
            <Fact label={ADK_DEPLOY_REVISION} data="revision">
              {active}
            </Fact>
          )}
          {(last || lastAt) && (
            <Fact label={ACC_AGENT_FACT_LAST_DEPLOY} fullWidth={Boolean(reason)}>
              {last ? (
                <span data-deploy-last="">
                  <DeployStatus status={last.status} />
                  <span className="text-ui-on-surface-variant">
                    {`, ${relativeTime(last.startedAt)}, ${deployLength(last)}`}
                    {last.source && ', '}
                    <DeploySource source={last.source} plain />
                  </span>
                </span>
              ) : (
                <span data-deploy-last="">{relativeTime(lastAt ?? undefined)}</span>
              )}
              {reason && (
                <p data-deploy-reason="" className={cn(ACC_CARD_MUTED, 'mt-1 [text-wrap:pretty]')}>
                  {reason}
                </p>
              )}
            </Fact>
          )}
          {chan && <Fact label={ACC_DEP_CHANNEL}>{chan}</Fact>}
          {liveError && (
            <Fact label={ADK_DEPLOY_FACT_LIVE} valueClassName="flex items-start gap-2" data="live-error" fullWidth>
              <span aria-hidden className="flex h-5 shrink-0 items-center">
                <Icon size={16} className="text-ui-error">
                  error
                </Icon>
              </span>
              <span data-deploy-live-error="" className="min-w-0 [text-wrap:pretty]">
                {liveError}
              </span>
            </Fact>
          )}
          {last?.evidence && (
            <Fact label={ACC_DEP_EVIDENCE} data="evidence" fullWidth>
              <span data-deploy-evidence="">
                {(last.evidence.releaseTag ?? last.evidence.versionTag) && `${last.evidence.releaseTag ?? last.evidence.versionTag}: `}
                {adkDeployEvidenceSummary(last.evidence.datasetName, last.evidence.passRateDelta, last.evidence.ci95, last.evidence.costDelta)}
              </span>
            </Fact>
          )}
        </FactList>
      </div>
      <DeploymentRevisionsSection
        deployment={deployment}
        revisions={revisions}
        loading={!deployment.optimistic && live.isLoading}
        onOpenLogs={onOpenLogs}
      />
      <DeploymentDeploysSection deployment={deployment} deploys={deploys} />
    </div>
  );
};

/**
 * The endpoint in Body M (accent link when HTTP(S)), cut with an ellipsis, and Copy beside it.
 */
const EndpointValue: React.FC<{ id: string; deployment: Deployment; liveUrl?: string | null }> = ({ id, deployment, liveUrl }) => {
  const endpointUrl = endpointUrlOf(deployment, liveUrl);
  if (deployment.optimistic && !endpointUrl) {
    return (
      <span id={`${id}-endpoint`} className="text-ui-on-surface-variant">
        {ACC_DEP_ROLLOUT_ENDPOINT_PENDING}
      </span>
    );
  }
  const full = endpointUrl ?? deployment.resourceName;
  const shown = endpointUrl ?? deploymentLocator(deployment);
  return (
    <CopyableValue
      id={`${id}-endpoint`}
      copyButtonId={`${id}-copy`}
      value={full}
      displayText={shown}
      href={endpointUrl ?? undefined}
      copyLabel={ACC_DEP_COPY_ENDPOINT}
      copiedLabel={ACC_DEP_ENDPOINT_COPIED}
    />
  );
};

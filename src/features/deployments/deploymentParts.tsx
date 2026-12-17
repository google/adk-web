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
 * Small parts the deployment canvas's tabs and cards share: code-type text, a deploy's status and source,
 * its duration, the live read's query, polling helper, and deploy history kept to one deployment, newest first.
 */
import React, { useEffect, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { cn } from '../../lib/utils.ts';
import { CODE_FONT_FAMILY } from '../../ui/code/codeFont.ts';
import { revisionsDocToDeploymentLive } from '../../platform/core/hubMappers.ts';
import { agentId, envFromDeploymentId } from '../../platform/core/runtimeScope.ts';
import { useHubClient, type HubClient } from '../../platform/query/index.ts';
import { duration, uncommittedLabel } from '../../platform/core/format.ts';
import type { DeployHistoryEntry, Deployment } from '../../platform/core/adkTypes.ts';
import { overviewRevisionsQuery } from '../../platform/fleet/agentOverviewQueries.ts';
import { PageStatusMark } from '../../platform/shared/PageFrame.tsx';
import { ADK_DEPLOY_STATUS_FAILED, ADK_DEPLOY_STATUS_SUCCEEDED } from '../../copy.ts';

export const DEPLOY_POLL_MS = {
  logs: 10_000,
  rollout: 10_000,
  deployments: 30_000,
} as const;

/** Runs `run` every `ms` while `enabled` and the tab shows. */
export function useDeployPoll(run: () => unknown, ms: number, enabled = true): void {
  const latest = useRef(run);
  useEffect(() => {
    latest.current = run;
  });
  useEffect(() => {
    if (!enabled) return;
    const t = setInterval(() => {
      if (document.visibilityState === 'visible') latest.current();
    }, ms);
    return () => clearInterval(t);
  }, [ms, enabled]);
}

/** Code-font text: 13/20 Google Sans Code. */
export const Mono: React.FC<{ children: React.ReactNode; className?: string; title?: string }> = ({ children, className, title }) => (
  <span className={cn('text-[13px] leading-5', className)} style={{ fontFamily: CODE_FONT_FAMILY }} title={title}>
    {children}
  </span>
);

/** The status of a deploy from here: the status mark and its word in ink. */
export const DeployStatus: React.FC<{ status: string }> = ({ status }) =>
  status === 'succeeded' ? <PageStatusMark tone="positive" label={ADK_DEPLOY_STATUS_SUCCEEDED} /> : <PageStatusMark tone="error" label={ADK_DEPLOY_STATUS_FAILED} />;

export const deployLength = (e: Pick<DeployHistoryEntry, 'startedAt' | 'finishedAt'>) => duration(Date.parse(e.finishedAt) - Date.parse(e.startedAt));

export const deployKey = (h: DeployHistoryEntry) => `${h.deploymentId}:${h.startedAt}`;

/**
 * A deploy's source in code type, then what it carried beyond the commit ("+ 1 uncommitted file") in muted Body M. In a
 * table cell (`plain`) the commit is Body M ink like every cell.
 */
export const DeploySource: React.FC<{ source: DeployHistoryEntry['source']; plain?: boolean }> = ({ source, plain }) =>
  source ? (
    <>
      {plain ? source.commit : <Mono>{source.commit}</Mono>}
      {source.uncommitted > 0 && ` ${uncommittedLabel(source.uncommitted)}`}
    </>
  ) : null;

/** Canonical resource path for an unlisted deployment, undefined for catalog-backed deployments. */
export const unlistedResourceOf = (d: Pick<Deployment, 'stateKind' | 'resourceName'>): string | undefined =>
  d.stateKind === 'unlisted' && d.resourceName ? d.resourceName : undefined;

/** Shared revisions query for Deployments table, Overview and Agent Overview (`hubKeys.revisions`). */
export const deploymentLiveQueryOptions = (client: HubClient, app: string, deploymentId: string, env?: string, resource?: string) => {
  const resolvedEnv = env || envFromDeploymentId(app, deploymentId);
  return {
    ...overviewRevisionsQuery(agentId(app), resolvedEnv, resource, client),
    select: revisionsDocToDeploymentLive,
  };
};

/** The live read of one deployment (revisions, traffic, its error): the table, Overview and its revisions share one cache entry. */
export const useDeploymentLive = (app: string, deploymentId: string, enabled = true, env?: string, resource?: string) => {
  const hub = useHubClient();
  return useQuery({ ...deploymentLiveQueryOptions(hub, app, deploymentId, env, resource), enabled });
};

/** This deployment's deploys from adk web, newest first whatever order they arrive in. */
export const deploysOf = (history: readonly DeployHistoryEntry[], deploymentId: string) =>
  history.filter((h) => h.deploymentId === deploymentId).sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));

/** The newest deploy's failure reason, when the newest deploy failed. */
export const failureReasonOf = (deployment: Deployment, deploys: readonly DeployHistoryEntry[]): string | null => {
  const last = deploys[0];
  if (deployment.lastDeployStatus === 'failed' && last?.status === 'failed' && last.message) {
    return last.message;
  }
  if (deployment.lastDeployStatus === 'failed' || deployment.deployState === 'failed') {
    return deployment.deployError ?? null;
  }
  return null;
};

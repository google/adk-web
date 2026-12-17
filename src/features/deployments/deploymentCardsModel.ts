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
 * The Deployments page's rows, pure: the agent's deployments in promotion order
 * (Production, Staging, Development, custom environments, then any that serves none), the service name and literal
 * environment tag pill each deployment wears, when it was last deployed, and the active revision a live read names.
 *
 * Strictly backed by `HubClient` / `Deployment` wire records — zero `fleetScale` or sample-data mocks.
 */
import type { Deployment, DeploymentRevision } from '../../platform/core/adkTypes.ts';
import { compareEnvServing, envKeyOf, envLabelOf, isCanonicalTier } from '../../platform/fleet/agentDeploymentsModel.ts';
import { deploymentName } from '../../platform/core/format.ts';

/** One deployment row: its service name, literal environment tag pill (null when untagged), and tier status. */
export interface DeploymentCardRow {
  deployment: Deployment;
  /** Canonical tier (`'prod' | 'staging' | 'dev'`) or raw environment id, null when unlisted. */
  envKey: string | null;
  /** Service/deployment display name shown as the primary row title and drill-in page title. */
  serviceName: string;
  /** Literal environment tag (`prod`, `prod-eu`, `staging`, `dev`) rendered in a neutral pill, or null when untagged. */
  envTag: string | null;
  /** True when the row has an environment name whose tier is explicitly unset (`tier === null`). */
  tierUnset: boolean;
}

/** Resolves a deployment's environment key and label solely from its wire fields (`env`, `labels.env`, `stage`). */
export function envForDeployment(d: Deployment): { envKey: string | null; envLabel: string | null } {
  const raw = d.env || d.labels?.env || '';
  if (raw) {
    const canonical = envKeyOf(raw);
    if (isCanonicalTier(canonical)) return { envKey: canonical, envLabel: envLabelOf(canonical) };
    return { envKey: raw, envLabel: envLabelOf(raw) };
  }
  if (d.stage && d.stage !== 'Build') {
    const canonical = envKeyOf(d.stage);
    return { envKey: canonical, envLabel: envLabelOf(canonical) };
  }
  return { envKey: null, envLabel: null };
}

export const toDeploymentCardRow = (deployment: Deployment): DeploymentCardRow => {
  const resolved = envForDeployment(deployment);
  const rawEnv = (deployment.env || deployment.labels?.env || '').trim();
  const envTag = rawEnv || (deployment.stage && deployment.stage !== 'Build' ? envKeyOf(deployment.stage) : null);
  return {
    deployment,
    envKey: resolved.envKey,
    serviceName: deploymentName(deployment),
    envTag,
    tierUnset: resolved.envKey !== null && deployment.tier === null,
  };
};

const rankInputOf = (r: DeploymentCardRow) => ({
  env: r.deployment.env ?? r.deployment.labels?.env ?? r.envKey,
  tier: r.deployment.tier,
  stage: r.deployment.stage,
  order: r.deployment.order,
});

/** Promotion order (Production first), reading `tier` then manifest `order`; deployments that serve no env last. */
export const sortCards = (rows: readonly DeploymentCardRow[]): DeploymentCardRow[] =>
  [...rows].sort((a, b) => compareEnvServing(rankInputOf(a), rankInputOf(b)));

/** The deployment's service name shown in the drill-in page header. */
export const cardTitleOf = (r: DeploymentCardRow) => r.serviceName;

/** The deployment's last change time. */
const lastDeployOf = (r: DeploymentCardRow): string | number | null | undefined => r.deployment.updateTime ?? r.deployment.createTime;

/**
 * When the deployment was last deployed: its newest deploy from here, else its own update time, else when its newest
 * revision was made (a deploy makes a revision, ready or not).
 */
export function lastDeployAtOf(
  r: DeploymentCardRow,
  newestDeployAt: string | null | undefined,
  revisions: readonly DeploymentRevision[] | undefined,
): string | number | null {
  const newestRevision = (revisions ?? []).reduce<number | null>((t, rev) => {
    const at = rev.createTime ? Date.parse(rev.createTime) : NaN;
    return Number.isNaN(at) ? t : Math.max(t ?? at, at);
  }, null);
  return newestDeployAt ?? lastDeployOf(r) ?? newestRevision;
}

/** Live HTTP endpoint URL from the deployment row or `revisions/v1`, or null when none is exposed. */
export const endpointUrlOf = (deployment: Deployment, liveUrl?: string | null): string | null =>
  deployment.serviceUrl || liveUrl || null;

/** The revisions that take traffic, most first. */
export const trafficSplitOf = (revisions: readonly DeploymentRevision[] | undefined): { name: string; percent: number }[] =>
  (revisions ?? [])
    .filter((r) => r.trafficPercent > 0)
    .sort((a, b) => b.trafficPercent - a.trafficPercent)
    .map((r) => ({ name: r.name, percent: r.trafficPercent }));

/** The revision serving most traffic, else the deployment's labeled revision, else none. */
export const activeRevisionOf = (revisions: readonly DeploymentRevision[] | undefined, deployment?: Deployment): string | null =>
  trafficSplitOf(revisions)[0]?.name ?? deployment?.labels?.revision ?? null;

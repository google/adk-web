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
 * Multi-project environment topology for logical agents (`1..N` configurable
 * environments per agent in `agents-cli-manifest.yaml`).
 *
 * A single logical agent (`billing_assistant`, `support_agent`, etc.) can be
 * deployed to `1..N` named environments (`dev`, `staging`, `prod`, `eu-prod`),
 * each backed by its own GCP project, region, and runtime target.
 */
import type { DeployTarget, Deployment } from './adkTypes.ts';
import type { AgentRow } from './types.ts';
import { INTERNAL_SAMPLE_ENVIRONMENTS } from './internalSamplesLoader.ts';
import { compareEnvServing, envTierRoleOf } from '../lib/environment.ts';

export interface EnvironmentDeployment {
  id: string;
  target: DeployTarget;
  state: Deployment['state'];
  variant: 'main' | 'canary' | 'eval';
  env?: string;
  tier?: EnvironmentTier | null;
  order?: number;
  project?: string;
  region?: string;
}

export type EnvironmentTier = 'dev' | 'staging' | 'prod';

/**
 * Declared vs observed, as `reconcile()` names it
 * (agents-cli `_project.py`, `eval/review/deployments.py`): the manifest declares an environment,
 * the control plane says what is there, and a disagreement is reported, never silently reconciled.
 */
type EnvironmentReconcile = 'ok' | 'drifted' | 'unverified' | 'not_found' | 'denied';

export interface AgentEnvironmentBinding {
  /** Configurable environment key (`dev`, `staging`, `prod`, `eu-prod`). */
  id: string;
  /** Tier used for fleet filtering. */
  tier: EnvironmentTier;
  /** Target GCP project ID for this environment. */
  gcpProjectId: string;
  region: string;
  target: DeployTarget | 'none';
  /** Live revision SHA or tag deployed to this environment. */
  revision: string | null;
  state: 'ready' | 'updating' | 'failed' | 'not-deployed';
  /** Matching deployment ID when present in the active workspace. */
  deploymentId?: string;
  /** Declared vs observed (unset: `ok` when deployed). */
  reconcile?: EnvironmentReconcile;
}

const DEFAULT_ENVIRONMENTS: Record<string, AgentEnvironmentBinding[]> = !__ACC_DEMO__ ? {} : {
  llm_assistant: [
    {
      id: 'dev',
      tier: 'dev',
      gcpProjectId: 'trailhead-sandbox',
      region: 'us-central1',
      target: 'cloud_run',
      revision: '2f4b6c8',
      state: 'ready',
    },
    {
      id: 'prod',
      tier: 'prod',
      gcpProjectId: 'trailhead-prod',
      region: 'us-central1',
      target: 'cloud_run',
      revision: '2f4b6c8',
      state: 'ready',
    },
  ],
  order_workflow: [
    {
      id: 'dev',
      tier: 'dev',
      gcpProjectId: 'trailhead-sandbox',
      region: 'us-central1',
      target: 'cloud_run',
      revision: '4c8e102',
      state: 'ready',
    },
    {
      id: 'prod',
      tier: 'prod',
      gcpProjectId: 'trailhead-prod',
      region: 'us-central1',
      target: 'cloud_run',
      revision: '4c8e102',
      state: 'ready',
    },
  ],
  ...INTERNAL_SAMPLE_ENVIRONMENTS,
  pr_reviewer: [
    {
      id: 'dev',
      tier: 'dev',
      gcpProjectId: 'trailhead-sec-sandbox',
      region: 'us-central1',
      target: 'cloud_run',
      revision: '36742c7',
      state: 'ready',
    },
    {
      id: 'prod',
      tier: 'prod',
      gcpProjectId: 'trailhead-sec-prod',
      region: 'us-central1',
      target: 'cloud_run',
      revision: '36742c7',
      state: 'ready',
    },
  ],
  incident_hybrid: [
    {
      id: 'dev',
      tier: 'dev',
      gcpProjectId: 'trailhead-sre-dev',
      region: 'us-central1',
      target: 'cloud_run',
      revision: '9a3d4f1',
      state: 'ready',
    },
    {
      id: 'prod',
      tier: 'prod',
      gcpProjectId: 'trailhead-sre-prod',
      region: 'us-central1',
      target: 'cloud_run',
      revision: '9a3d4f1',
      state: 'ready',
    },
  ],
  billing_assistant: [
    {
      id: 'dev',
      tier: 'dev',
      gcpProjectId: 'trailhead-sandbox',
      region: 'us-central1',
      target: 'cloud_run',
      revision: '3a7c1d5',
      state: 'ready',
    },
    {
      id: 'staging',
      tier: 'staging',
      gcpProjectId: 'trailhead-stg',
      region: 'us-central1',
      target: 'cloud_run',
      revision: '3a7c1d5',
      state: 'updating',
      reconcile: 'drifted',
    },
    {
      id: 'prod',
      tier: 'prod',
      gcpProjectId: 'trailhead-prod',
      region: 'us-central1',
      target: 'agent_runtime',
      revision: '2f4b6c8',
      state: 'ready',
    },
  ],
  support_agent: [
    {
      id: 'dev',
      tier: 'dev',
      gcpProjectId: 'trailhead-sandbox',
      region: 'us-central1',
      target: 'cloud_run',
      revision: '6a1f9e3',
      state: 'ready',
    },
    {
      id: 'staging',
      tier: 'staging',
      gcpProjectId: 'trailhead-stg',
      region: 'us-central1',
      target: 'cloud_run',
      revision: '9c2d1a0',
      state: 'failed',
    },
    {
      id: 'prod',
      tier: 'prod',
      gcpProjectId: 'trailhead-prod',
      region: 'us-central1',
      target: 'agent_runtime',
      revision: '6a1f9e3',
      state: 'ready',
    },
  ],
  gear_advisor: [
    {
      id: 'dev',
      tier: 'dev',
      gcpProjectId: 'trailhead-sandbox',
      region: 'us-central1',
      target: 'cloud_run',
      revision: null,
      state: 'not-deployed',
    },
  ],
  docs_qa_bot: [
    {
      id: 'staging',
      tier: 'staging',
      gcpProjectId: 'trailhead-stg',
      region: 'us-central1',
      target: 'agent_runtime',
      revision: '4e8a1b2',
      state: 'ready',
    },
    {
      id: 'prod',
      tier: 'prod',
      gcpProjectId: 'trailhead-prod',
      region: 'us-central1',
      target: 'agent_runtime',
      revision: '4e8a1b2',
      state: 'ready',
    },
  ],
  inventory_agent: [
    {
      id: 'dev',
      tier: 'dev',
      gcpProjectId: 'trailhead-sandbox',
      region: 'us-central1',
      target: 'cloud_run',
      revision: '7d1c4f9',
      state: 'ready',
    },
    {
      id: 'staging',
      tier: 'staging',
      gcpProjectId: 'trailhead-stg',
      region: 'us-central1',
      target: 'agent_runtime',
      revision: '7d1c4f9',
      state: 'ready',
    },
    {
      id: 'prod',
      tier: 'prod',
      gcpProjectId: 'trailhead-ops-prod',
      region: 'us-central1',
      target: 'agent_runtime',
      revision: '7d1c4f9',
      state: 'ready',
      reconcile: 'denied',
    },
  ],
};

/**
 * The environments the hub reports for a deployed agent, in Production-first promotion order: its project, region and
 * target are the hub's own, never a sample. Named custom environments (such as `canary-us` on a `-canary` service) stay
 * included whenever they declare an explicit `env` and project. Nothing deployed means no environment.
 */
export function deploymentEnvironments(deployments: readonly EnvironmentDeployment[]): AgentEnvironmentBinding[] {
  const ordered = [...deployments].sort((a, b) =>
    compareEnvServing(
      { env: a.env ?? a.target, tier: a.tier, order: a.order },
      { env: b.env ?? b.target, tier: b.tier, order: b.order },
    ),
  );
  const out: AgentEnvironmentBinding[] = [];
  for (const d of ordered) {
    if ((d.variant !== 'main' && !d.env) || !d.project) continue;
    // A row with no `env` is named by where it runs.
    const id = d.env ?? d.target;
    if (out.some((e) => e.id === id)) continue;
    out.push({
      id,
      tier: envTierRoleOf({ env: id, tier: d.tier }) ?? 'dev',
      gcpProjectId: d.project,
      region: d.region ?? '',
      target: d.target,
      revision: null,
      state: d.state === 'failed' ? 'failed' : d.state === 'updating' ? 'updating' : 'ready',
      deploymentId: d.id,
    });
  }
  return out;
}

/**
 * The one environment of an extension's agent row (a Substrate agent): its fleet's project and zone, `P/Z/C/N`, with the
 * row's own `env`. Substrate runs on GKE.
 */
export function extensionRowEnvironment(row: Pick<AgentRow, 'env' | 'where' | 'stage' | 'tier'>): AgentEnvironmentBinding {
  const [project = '', zone = ''] = row.where.split('/').map((p) => p.trim());
  const id = row.env ?? 'default';
  return {
    id,
    tier: envTierRoleOf({ env: id, tier: row.tier, stage: row.stage }) ?? 'dev',
    gcpProjectId: project,
    region: zone,
    target: 'gke',
    revision: null,
    state: 'ready',
  };
}

/**
 * Trace-reading environments for `target: 'none'` rows that carry `has_traces` and `env`.
 * A `none` row is never a deployment, so `deploymentEnvironments` omits it; Traces still reads its trajectories by `(agent, env)`.
 */
export function noneTraceEnvironments(rows: readonly AgentRow[], app: string): AgentEnvironmentBinding[] {
  const out: AgentEnvironmentBinding[] = [];
  for (const r of rows) {
    if (r.agent !== app || r.target !== 'none' || !r.has_traces || !r.env) continue;
    if (out.some((e) => e.id === r.env)) continue;
    out.push({
      id: r.env,
      tier: envTierRoleOf({ env: r.env, tier: r.tier }) ?? 'dev',
      gcpProjectId: r.project ?? r.where,
      region: '',
      target: 'none',
      revision: null,
      state: 'ready',
    });
  }
  return out;
}

/**
 * Resolves the `1..N` configured environments for a logical agent, syncing live
 * deployment states from the agent's current deployments when present.
 */
export function agentEnvironments(agent: { app: string; deployments: readonly EnvironmentDeployment[]; deployedRevision: string | null }, includeEuProd = false): AgentEnvironmentBinding[] {
  const base = !__ACC_DEMO__
    ? deploymentEnvironments(agent.deployments)
    : (DEFAULT_ENVIRONMENTS[agent.app] ?? [
        {
          id: 'dev',
          tier: 'dev' as const,
          gcpProjectId: 'trailhead-sandbox',
          region: 'us-central1',
          target: 'cloud_run' as const,
          revision: agent.deployedRevision,
          state: agent.deployments.length > 0 ? ('ready' as const) : ('not-deployed' as const),
        },
      ]);
  const synced = base.map((env) => {
    const mainReady = agent.deployments.find((d) => d.variant === 'main' && (d.state === 'ready' || d.state === null));
    const canaryOrFailed = agent.deployments.find((d) => d.variant === 'canary' || d.state === 'failed' || d.state === 'updating');
    if (env.tier === 'prod' && mainReady) {
      return { ...env, deploymentId: mainReady.id, target: mainReady.target };
    }
    if (env.tier === 'staging' && canaryOrFailed) {
      return {
        ...env,
        deploymentId: canaryOrFailed.id,
        state: canaryOrFailed.state === 'failed' ? ('failed' as const) : canaryOrFailed.state === 'updating' ? ('updating' as const) : env.state,
      };
    }
    return env;
  });
  if (__ACC_DEMO__ && includeEuProd && synced.some((e) => e.tier === 'prod')) {
    return [
      ...synced,
      {
        id: 'eu-prod',
        tier: 'prod',
        gcpProjectId: 'trailhead-eu-prod',
        region: 'europe-west1',
        target: 'cloud_run',
        revision: synced.find((e) => e.tier === 'prod')?.revision ?? '2f4b6c8',
        state: 'ready',
      },
    ];
  }
  return synced;
}

/**
 * Sample `agents-cli-manifest.yaml` showing configurable `1..N` project environments (`_project.py` `Environment`:
 * name → project, region, target, service; written by `infra cicd`, backfilled from tfvars by `upgrade`).
 */
export function manifestEnvironmentsYaml(includeEuProd: boolean): string {
  if (!__ACC_DEMO__) return '';
  const euBlock = includeEuProd
    ? `\n  eu-prod:\n    project: example-eu-prod\n    region: europe-west1\n    target: cloud_run\n    service: billing-assistant`
    : '';
  return `# agents-cli-manifest.yaml — 1..N named environments (any names, any count)
name: billing_assistant
language: python
agent_directory: app

environments:
  dev:
    project: trailhead-sandbox
    region: us-central1
    target: cloud_run
    service: billing-assistant
  staging:
    project: trailhead-stg
    region: us-central1
    target: cloud_run
    service: billing-assistant
  prod:
    project: trailhead-prod
    region: us-central1
    target: agent_runtime
    service: billing-assistant${euBlock}

# agents-cli deploy --environment prod        → project, region, target and service come from here
# agents-cli deployments list --all-envs --json → one status per environment (ok, drifted, denied, ...)`;
}

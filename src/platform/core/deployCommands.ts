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

import {
  HubError,
  targetSupportsDeployOption,
  type CloudRunIngress,
  type HubClient,
  type StartDeployOptions,
} from '../../hub/index.ts';
import type { DeployTarget } from './adkTypes.ts';
import { agentId } from './runtimeScope.ts';

const shellArg = (value: string): string =>
  /^[a-zA-Z0-9._/:=-]+$/.test(value) ? value : `'${value.replace(/'/g, `'\\''`)}'`;

export interface DeployCommandOptions {
  env?: string;
  project?: string;
  region?: string;
  displayName?: string;
  serviceName?: string;
  clusterName?: string;
  agentIdentity?: boolean;
  ingress?: CloudRunIngress;
  iap?: boolean;
  updateExisting?: boolean;
  commit?: string | null;
}

/** Maps dialog options to the `POST /api/v1/agents/{agent}/deploy` body. */
function toDeployRequestOptions(
  app: string,
  target: DeployTarget,
  opts: DeployCommandOptions,
): StartDeployOptions {
  const base = agentId(app);
  const dashed = base.replace(/_/g, '-');
  const display = opts.displayName?.trim();
  const service = opts.serviceName?.trim();
  const serviceName =
    target === 'agent_runtime'
      ? display && display !== base
        ? display
        : undefined
      : target === 'cloud_run'
        ? service && service !== dashed
          ? service
          : undefined
        : undefined;
  return {
    target,
    ...(opts.env?.trim() ? { env: opts.env.trim() } : {}),
    ...(opts.project?.trim() ? { project: opts.project.trim() } : {}),
    ...(opts.region?.trim() ? { region: opts.region.trim() } : {}),
    ...(serviceName && targetSupportsDeployOption(target, 'service_name') ? { service_name: serviceName } : {}),
    ...(targetSupportsDeployOption(target, 'cluster_name') && opts.clusterName?.trim()
      ? { cluster_name: opts.clusterName.trim() }
      : {}),
    ...(targetSupportsDeployOption(target, 'agent_identity') ? { agent_identity: opts.agentIdentity ?? true } : {}),
    ...(targetSupportsDeployOption(target, 'update_only') && opts.updateExisting ? { update_only: true } : {}),
    ...(targetSupportsDeployOption(target, 'ingress') && opts.ingress && opts.ingress !== 'all'
      ? { ingress: opts.ingress }
      : {}),
    ...(targetSupportsDeployOption(target, 'iap') && opts.iap ? { iap: true } : {}),
  };
}

/**
 * Builds the `agents-cli deploy` command preview matching `toDeployRequestOptions`. `--yes` is what the hub passes
 * too (route J2), so the command shown is the command run; the hub adds only `--events jsonl` for its job log.
 */
export function buildDeployCommand(app: string, target: DeployTarget, opts: DeployCommandOptions): string {
  const req = toDeployRequestOptions(app, target, opts);
  const args = ['agents-cli', 'deploy', '--yes', '--deployment-target', target];
  if (req.project) args.push('--project', shellArg(req.project));
  if (req.region) args.push('--region', shellArg(req.region));
  if (req.env) args.push('--environment', shellArg(req.env));
  if (req.service_name) args.push('--service-name', shellArg(req.service_name));
  if (targetSupportsDeployOption(target, 'agent_identity')) {
    args.push(req.agent_identity === false ? '--no-agent-identity' : '--agent-identity');
  }
  if (targetSupportsDeployOption(target, 'update_only') && req.update_only) {
    args.push('--update-only');
  }
  if (targetSupportsDeployOption(target, 'ingress') && req.ingress) {
    args.push('--ingress', shellArg(req.ingress));
  }
  if (targetSupportsDeployOption(target, 'iap') && req.iap) {
    args.push('--iap');
  }
  if (targetSupportsDeployOption(target, 'cluster_name') && req.cluster_name) {
    args.push('--cluster-name', shellArg(req.cluster_name));
  }
  const cmd = args.join(' ');
  return opts.commit ? `# Checkout ${opts.commit} before deploying\n${cmd}` : cmd;
}

/** Starts (or attaches to an already running) agent deploy job on the local hub. */
export async function startAgentDeploy(
  client: HubClient,
  app: string,
  target: DeployTarget,
  opts: DeployCommandOptions,
  signal?: AbortSignal,
): Promise<{ jobId: string; attached: boolean }> {
  const body = toDeployRequestOptions(app, target, opts);
  try {
    const started = await client.startDeploy(agentId(app), body, signal);
    return { jobId: started.job_id, attached: false };
  } catch (err) {
    if (err instanceof HubError && err.status === 409 && err.code === 'job_running' && typeof err.details.job_id === 'string') {
      return { jobId: err.details.job_id, attached: true };
    }
    throw err;
  }
}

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
 * Single UI owner for core deployment targets and their capabilities.
 *
 * Synced from `GET /api/v1/info` (`hub-info/v1` `targets` & `environments`) whenever a hub answers;
 * bootstrap defaults mirror `cli/src/google/agents/cli/_targets.py` for pre-handshake and offline renders.
 */
import type { DeployTarget } from './adkTypes.ts';
import type { AgentTarget, CoreAgentTarget, HubInfo, HubTargetCapability } from './types.ts';
import {
  applyHubEnvironments,
  getHubEnvironmentsVersion,
  resetHubEnvironments,
  subscribeHubEnvironments,
} from '../lib/environment.ts';
import {
  applyHubDefaults,
  getHubDefaultsVersion,
  resetHubDefaults,
  subscribeHubDefaults,
} from './hubDefaults.ts';

export type TargetBooleanCapability =
  | 'is_endpoint'
  | 'catalog_record'
  | 'user_selectable'
  | 'deployable'
  | 'live_status'
  | 'runtime_proxy'
  | 'logs'
  | 'revisions'
  | 'metrics'
  | 'alerts'
  | 'trace_series'
  | 'artifact_analysis'
  | 'url_resource'
  | 'live_streaming';

/** Bootstrap default target capability table matching `cli/src/google/agents/cli/_targets.py`. */
export const DEFAULT_HUB_TARGETS: readonly HubTargetCapability[] = [
  {
    id: 'local',
    label: 'Local',
    cli_slug: 'local',
    is_endpoint: false,
    catalog_record: false,
    user_selectable: false,
    deployable: false,
    live_status: false,
    runtime_proxy: false,
    logs: false,
    revisions: false,
    metrics: false,
    alerts: false,
    trace_series: false,
    artifact_analysis: false,
    url_resource: false,
    live_streaming: true,
    resource_collection: null,
    deploy_options: [],
  },
  {
    id: 'agent_runtime',
    label: 'Agent Runtime',
    cli_slug: 'agent-runtime',
    is_endpoint: true,
    catalog_record: true,
    user_selectable: true,
    deployable: true,
    live_status: true,
    runtime_proxy: true,
    logs: true,
    revisions: true,
    metrics: true,
    alerts: true,
    trace_series: true,
    artifact_analysis: false,
    url_resource: false,
    live_streaming: false,
    resource_collection: 'reasoningEngines',
    deploy_options: ['service_name', 'agent_identity', 'update_only'],
  },
  {
    id: 'cloud_run',
    label: 'Cloud Run',
    cli_slug: 'cloud-run',
    is_endpoint: true,
    catalog_record: true,
    user_selectable: true,
    deployable: true,
    live_status: true,
    runtime_proxy: true,
    logs: true,
    revisions: true,
    metrics: true,
    alerts: true,
    trace_series: true,
    artifact_analysis: true,
    url_resource: false,
    live_streaming: true,
    resource_collection: 'services',
    deploy_options: ['service_name', 'ingress', 'iap'],
  },
  {
    id: 'gke',
    label: 'GKE',
    cli_slug: 'gke',
    is_endpoint: true,
    catalog_record: true,
    user_selectable: true,
    deployable: true,
    live_status: false,
    runtime_proxy: false,
    logs: false,
    revisions: false,
    metrics: false,
    alerts: false,
    trace_series: true,
    artifact_analysis: false,
    url_resource: true,
    live_streaming: true,
    resource_collection: null,
    deploy_options: ['cluster_name'],
  },
  {
    id: 'other',
    label: 'Other',
    cli_slug: 'other',
    is_endpoint: true,
    catalog_record: true,
    user_selectable: true,
    deployable: false,
    live_status: false,
    runtime_proxy: false,
    logs: false,
    revisions: false,
    metrics: false,
    alerts: false,
    trace_series: false,
    artifact_analysis: false,
    url_resource: true,
    live_streaming: true,
    resource_collection: null,
    deploy_options: [],
  },
  {
    id: 'none',
    label: 'None',
    cli_slug: 'none',
    is_endpoint: false,
    catalog_record: true,
    user_selectable: false,
    deployable: false,
    live_status: false,
    runtime_proxy: false,
    logs: false,
    revisions: false,
    metrics: false,
    alerts: false,
    trace_series: false,
    artifact_analysis: false,
    url_resource: false,
    live_streaming: false,
    resource_collection: null,
    deploy_options: [],
  },
];

let activeTargets: readonly HubTargetCapability[] = DEFAULT_HUB_TARGETS;
let targetsById: ReadonlyMap<string, HubTargetCapability> = new Map(DEFAULT_HUB_TARGETS.map((t) => [t.id, t]));
let targetsVersion = 0;
const targetListeners = new Set<() => void>();

/** Active core target IDs (mutated in-place on `applyHubTargets` so exported `ReadonlySet` references stay current). */
const coreTargetSet = new Set<AgentTarget>(DEFAULT_HUB_TARGETS.map((t) => t.id));
export const CORE_TARGETS: ReadonlySet<AgentTarget> = coreTargetSet;

function notifyTargetListeners(): void {
  targetsVersion += 1;
  for (const listener of targetListeners) listener();
}

/** Subscribes to updates from `targets`, `environments`, `default_region`, or `trust_policy` (`hub-info/v1`). */
export function subscribeHubCapabilities(listener: () => void): () => void {
  targetListeners.add(listener);
  const unsubEnv = subscribeHubEnvironments(listener);
  const unsubDefaults = subscribeHubDefaults(listener);
  return () => {
    targetListeners.delete(listener);
    unsubEnv();
    unsubDefaults();
  };
}

/** Monotonic version incremented whenever hub target, environment, region, or trust policy tables change. */
export function getHubCapabilitiesVersion(): number {
  return targetsVersion + getHubEnvironmentsVersion() + getHubDefaultsVersion();
}

function sanitizeTargetEntry(raw: unknown): HubTargetCapability | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const entry = raw as Record<string, unknown>;
  const id = typeof entry.id === 'string' ? entry.id.trim() : '';
  const label = typeof entry.label === 'string' ? entry.label.trim() : '';
  if (!id || !label) return null;
  const cliSlug = typeof entry.cli_slug === 'string' && entry.cli_slug.trim() ? entry.cli_slug.trim() : id;
  const deployOptions = Array.isArray(entry.deploy_options)
    ? entry.deploy_options.filter((opt): opt is string => typeof opt === 'string' && opt.length > 0)
    : [];
  const resourceCollection =
    typeof entry.resource_collection === 'string' && entry.resource_collection.trim()
      ? entry.resource_collection.trim()
      : null;
  return {
    id: id as CoreAgentTarget,
    label,
    cli_slug: cliSlug,
    is_endpoint: Boolean(entry.is_endpoint),
    catalog_record: Boolean(entry.catalog_record),
    user_selectable: Boolean(entry.user_selectable),
    deployable: Boolean(entry.deployable),
    live_status: Boolean(entry.live_status),
    runtime_proxy: Boolean(entry.runtime_proxy),
    logs: Boolean(entry.logs),
    revisions: Boolean(entry.revisions),
    metrics: Boolean(entry.metrics),
    alerts: Boolean(entry.alerts),
    trace_series: Boolean(entry.trace_series),
    artifact_analysis: Boolean(entry.artifact_analysis),
    url_resource: Boolean(entry.url_resource),
    live_streaming: Boolean(entry.live_streaming),
    resource_collection: resourceCollection,
    deploy_options: deployOptions,
  };
}

function rebuildTargets(entries: readonly HubTargetCapability[]): void {
  activeTargets = entries;
  targetsById = new Map(entries.map((t) => [t.id, t]));
  coreTargetSet.clear();
  for (const t of entries) coreTargetSet.add(t.id);
  notifyTargetListeners();
}

/** Replaces the active core target capability table with validated entries served by `GET /api/v1/info`. */
export function applyHubTargets(targets: readonly HubTargetCapability[] | undefined): void {
  if (!Array.isArray(targets)) {
    rebuildTargets(DEFAULT_HUB_TARGETS);
    return;
  }
  const valid = targets.map(sanitizeTargetEntry).filter((t): t is HubTargetCapability => t !== null);
  rebuildTargets(valid.length > 0 ? valid : DEFAULT_HUB_TARGETS);
}

/** Resets the target capability table to bootstrap defaults (for test isolation and hubs omitting `targets`). */
export function resetHubTargets(): void {
  rebuildTargets(DEFAULT_HUB_TARGETS);
}

/** Applies `targets`, `environments`, `default_region`, and `trust_policy` from a `hub-info/v1` response. */
export function applyHubCapabilities(
  info: Pick<HubInfo, 'targets' | 'environments' | 'default_region' | 'trust_policy'>,
): void {
  if (info.targets !== undefined) applyHubTargets(info.targets);
  else resetHubTargets();
  if (info.environments !== undefined) applyHubEnvironments(info.environments);
  else resetHubEnvironments();
  if (info.default_region !== undefined || info.trust_policy !== undefined) applyHubDefaults(info);
  else resetHubDefaults();
}

/** Returns the capability record for a core target, or `undefined` for extension/unknown targets. */
export function getTargetCapability(target: string | null | undefined): HubTargetCapability | undefined {
  return target ? targetsById.get(target) : undefined;
}

/** Whether `target` is a core target owned by agents-cli (anything else belongs to an extension). */
export function isCoreTarget(target: string | null | undefined): boolean {
  return !!target && targetsById.has(target);
}

/** Whether `target` represents a deployed/runtime endpoint (core endpoint or any extension target). */
export function isEndpointTarget(target: string | null | undefined): boolean {
  if (!target) return false;
  const spec = targetsById.get(target);
  return spec ? spec.is_endpoint : true;
}

/** Whether `target` is a core target with boolean `capability` enabled. */
export function targetSupports(target: string | null | undefined, capability: TargetBooleanCapability): boolean {
  const spec = getTargetCapability(target);
  return spec ? spec[capability] : false;
}

/** Whether `target` is one of core's deployable targets (`agent_runtime`, `cloud_run`, `gke`). */
export function isDeployTarget(target: string | null | undefined): target is DeployTarget {
  return targetSupports(target, 'deployable');
}

/** Whether `target` is a core user-selectable target (`agent_runtime`, `cloud_run`, `gke`, `other`). */
export function isUserTarget(target: string | null | undefined): boolean {
  return targetSupports(target, 'user_selectable');
}

/** Ordered list of core deployable targets from the active table. */
export function deployableTargets(): DeployTarget[] {
  return activeTargets.filter((t) => t.deployable).map((t) => t.id as DeployTarget);
}

/** Whether hub deploy POST option `option` applies to `target`. */
export function targetSupportsDeployOption(target: string | null | undefined, option: string): boolean {
  const spec = getTargetCapability(target);
  return !!spec && spec.deploy_options.includes(option);
}

/** GCP resource collection segment (`reasoningEngines` / `services`) for `target`, or `null`. */
export function targetResourceCollection(target: string | null | undefined): string | null {
  return getTargetCapability(target)?.resource_collection ?? null;
}

/** Hyphenated runtime/CLI slug for Ask filters (`agent-runtime`, `cloud-run`, ...), else `target` unchanged. */
export function targetCliSlug(target: string): string {
  return getTargetCapability(target)?.cli_slug ?? target;
}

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
 * The fleet: every agent the builder works on, for Home and the nav.
 *
 * Owners, one per fact, so two surfaces never disagree:
 *   - Which agents exist: the local `adk web` (`listApps`, the same list the
 *     Playground reads) plus agents that only run in the cloud project.
 *   - Deployed or not, and where: each agent's own deployments in the project
 *     (`listDeployments(app)` marked `matchesApp`, the list the Deployments
 *     page reads for that agent). A failed one is an attention item.
 *   - Production health (error rate, its change, p95 latency, requests): the
 *     cloud project's metrics for the deployment Monitoring opens
 *     (`operateDeployment` with `ADK_MONITORING_DEFAULT`, the same cached
 *     query), so Home and Monitoring quote one number.
 *   - Eval pass rates of local agents: the hub's runs list (`fleet/useFleetEvals.tsx`, one `summarizeEvalRuns` read).
 *     This module carries no eval facts for local agents.
 *   - Recent local sessions: adk web (`useAdkSessionLists`, the Playground's
 *     list). Home reads them; this module carries none.
 *   - Tokens and cost: no backend serves them, so they are a labeled sample
 *     rate per agent times its measured requests. Cloud-only agents' CI eval
 *     rates and the deployed code revision are samples too.
 *   - Lifecycle stage and its gate (`fleetLifecycle`) and Home's work queue
 *     (`fleetWorkQueue`): derived here from the facts above, never seeded.
 */
import { groupRowsByAgent } from './allAgentsModel.ts';
import type { EvalScoreFormat, EvalVerdict } from '../evals/evalVerdict.ts';
import { compareEnvServing } from '../../lib/environment.ts';
import { useMemo, useState } from 'react';
import { keepPreviousData, useQueries, useQuery } from '@tanstack/react-query';
import { getMetrics, listDeployments } from '../core/hubMappers.ts';
import { listApps } from '../core/runtimeScope.ts';
import { useHubClient, useHubQueryClient, type HubClient } from '../query/index.ts';
import { useAgentRows } from './useHubAgents.ts';
import { agentsListQuery, hubDefaultRegion, isDeployTarget, isFixtureTransport, isPartialAgentsList, targetResourceCollection, type AgentRow, type AgentStage, staleFor } from '../../hub/index.ts';
import { CORE_TARGETS, extensionLabelOf, isDeployedRow, isExtensionAgentRow, isListedAgentRow, isUnlisted, unlistedRows } from '../core/extensionRowsModel.ts';
import { ADK_MONITORING_DEFAULT, AGENTS_LIST_STALE_MS, keys, operateDeployment } from '../core/state.ts';
import { classifyRowState, deploymentStateOf, isFailingRowState, type RowStateKind } from './rowState.ts';
import type { DeployTarget, Deployment, MetricsResponse } from '../core/adkTypes.ts';
import { fill } from '../shared/evalFormat.ts';
import { ADK_FLEET_ATTENTION_DEPLOY_FAILED } from '../../copy.ts';
import { FLEET_CLOUD_ONLY, FLEET_SEEDS, type FleetLanguage, type FleetSeed } from '../core/agentSeeds.ts';

export type { FleetLanguage };

export interface FleetDeployment {
  id: string;
  target: DeployTarget;
  state: Deployment['state'];
  /** Hub-owned closed row state classification (`agents-list/v1` `state_kind`). */
  stateKind?: RowStateKind;
  /** The resource or display name, as the Deployments page shows it. */
  name: string;
  /** A canary or eval service beside the main one. */
  variant: 'main' | 'canary' | 'eval';
  /** Raw hub row state (`missing`, `failed`, `serving`, etc.) when known. */
  rawState?: string | null;
  /** Last change, ms since the epoch (the deployment's `updateTime`); 0 when the list doesn't say. */
  updatedAt: number;
  /** Where the hub says it runs: the row's environment (`labels.env`), project and region. */
  env?: string;
  tier?: 'dev' | 'staging' | 'prod' | null;
  order?: number;
  project?: string;
  region?: string;
}

/** Where an attention item is fixed: the page its row opens. */
type FleetFix = 'deployments' | 'monitoring' | 'eval-runs';

export interface FleetAttention {
  level: 'error' | 'warning';
  /** Sample items carry their text; a failed deployment carries its name (`deployment`) and the UI words it. */
  text: string;
  /** The page that fixes it. None: the agent's panel is the way in. */
  fix?: FleetFix;
  /** A failed deployment's name, for an item derived from the project's deployments. */
  deployment?: string;
}

/** An attention item in words, for every surface that lists one: a failed deployment is worded here, a sample item carries its text. */
export const attentionText = (item: FleetAttention): string =>
  item.deployment ? fill(ADK_FLEET_ATTENTION_DEPLOY_FAILED, { deployment: item.deployment }) : item.text;

/** live: ready main deploy. updating: main rolling out. failing: main failed. stopped/unknown: deployed non-live. local: undeployed. */
type FleetStatus = 'live' | 'updating' | 'failing' | 'stopped' | 'unknown' | 'local';

export interface FleetAgent {
  app: string;
  /** Served by the local adk web, so it opens in the Playground. */
  local: boolean;
  language: FleetLanguage;
  description: string;
  team: string;
  deployments: FleetDeployment[];
  status: FleetStatus;
  /** Sample, cloud-only agents: their CI eval pass rate (0–1). Local agents' facts come from the hub's eval runs list. */
  remoteEvalPassRate: number | null;
  /** Failed deployments, from the deployments. */
  attention: FleetAttention[];
  /** Production traffic on the deployment Monitoring opens: measured, except tokens and cost. */
  production: FleetProduction;
  /** Sample, cloud-only agents: the CI eval set behind `remoteEvalPassRate`. */
  remoteEval: { dataset: string; cases: number } | null;
  /** Sample: the code revision the live deployment serves; a newer evaluated revision is waiting to ship. */
  deployedRevision: string | null;
  /** The labelling agents-list row's `state`, `stateKind`, `stage` and `where` (`fleetLabelRow`); null for a sample agent. */
  state: string | null;
  stateKind?: RowStateKind | null;
  stage: AgentStage | null;
  where: string | null;
  /** A local repo whose agent also has a deployed record: the label says Deployed with a local-repo badge. */
  localRepo: boolean;
  /** An agent only an extension serves: the extension's label (`extension_label`), shown as its tag. Null for ACC's own. */
  extension: string | null;
}

/**
 * One agent's production numbers. Measured ones come from the cloud project's
 * metrics for `deploymentId`, the deployment Monitoring opens, over Monitoring's
 * default range (the last 24 hours) and the 7 days for requests.
 */
export interface FleetProduction {
  /** The deployment the numbers describe; null when the agent has none serving. */
  deploymentId: string | null;
  /** The metrics have loaded. Until then (or if they fail) the numbers below are 0 and no surface shows them. */
  measured: boolean;
  /** Share of requests that ended in a server error over `errorWindow` (Monitoring's "Server errors"), and over the window before it. */
  errorRate: number;
  previousErrorRate: number;
  errorWindow: '24h';
  /** Monitoring's "p95 latency": the median of the range's p95 buckets, ms. */
  p95Ms: number;
  /** Requests over the last 7 days. */
  runs7d: number;
  /** When production last served a request: the end of the latest bucket with traffic. */
  lastRunAt: number;
  /** Measured 7-day tokens and spend (or demo seed under fixture transport); null when unmeasured. */
  tokens7d: number | null;
  cost7d: number | null;
  /** An alert policy on the error rate (sample), with when it started firing (measured; null while it holds). */
  alert: { threshold: number; window: string; firedAt: number | null } | null;
  /** The most frequent error (sample text and share) and how many of the window's server errors that is. */
  topError: { text: string; runs: number } | null;
  /** The error rate per bucket over the day, oldest first (no value where a bucket had no traffic): Home's sparkline. */
  errorSeries: (number | null)[];
}

/** Agents that only run in the cloud project (the mock seeds their deployments). */
export { FLEET_CLOUD_ONLY };

/** The seed for an agent with no sample: a new local agent, or every agent outside the fixture transport. */
const NO_SEED: FleetSeed = {
  language: 'Python',
  description: '',
  // No team: a placeholder would show beside every agent's name and match every search.
  team: '',
  remoteEvalPassRate: null,
  remoteEval: null,
  deployedRevision: null,
  production: { tokensPerRequest: null, usdPerMTokens: null, alert: null, topError: null },
};

/** An agent's seed; samples (eval rates, revisions, alerts) apply only under the fixture transport. */
const seedFor = (app: string, samples: boolean): FleetSeed =>
  isFixtureTransport({ transport: samples ? 'fixture' : 'http' }) ? (FLEET_SEEDS[app] ?? NO_SEED) : NO_SEED;

/** The fleet's agents: the local ones, the catalog's, the sample cloud-only ones under the fixture transport, then the extensions'. */
const fleetApps = (localApps: string[], samples: boolean, rows: readonly AgentRow[]): string[] => {
  const catalog = catalogAgents(rows);
  const apps = [...localApps, ...catalog.filter((a) => !localApps.includes(a))];
  const withSamples = samples ? [...apps, ...FLEET_CLOUD_ONLY.filter((a) => !apps.includes(a))] : apps;
  return [...withSamples, ...extensionAgents(rows).filter((a) => !withSamples.includes(a))];
};

/** The agents an extension runs, in the hub's order: listed with the rest, tagged with the extension's label. */
const extensionAgents = (rows: readonly AgentRow[]): string[] => [...new Set(rows.filter(isExtensionAgentRow).map((r) => r.agent))];

/** The label of the extension that alone serves `app`, or null when ACC's own views serve it. */
const extensionOf = (rows: readonly AgentRow[], app: string, local: boolean): string | null => {
  if (local || rows.some((r) => r.agent === app && (r.target === 'local' || isCatalogRow(r)))) return null;
  const row = rows.find((r) => r.agent === app && isExtensionAgentRow(r));
  return row ? extensionLabelOf(row) : null;
};

/** A catalog record's row: a core deploy target the hub read from a record (not local, not unlisted, not an extension's). */
const isCatalogRow = (row: AgentRow) => row.target !== 'local' && CORE_TARGETS.has(row.target) && !isUnlisted(row) && row.extension === undefined;

/** The agents with a catalog record, in the hub's order, by their exact `agent`. */
const catalogAgents = (rows: readonly AgentRow[]): string[] => [...new Set(rows.filter(isCatalogRow).map((r) => r.agent))];

/**
 * The row that labels an agent: a `deployed` record wins (its furthest stage), else the local repo's row, else its
 * first record. Every row keeps its own state; only the agent's label picks one.
 */
export function fleetLabelRow(rows: readonly AgentRow[], app: string): AgentRow | null {
  const mine = rows.filter((r) => r.agent === app && (r.target === 'local' || isCatalogRow(r)));
  const deployed = mine.filter((r) => classifyRowState(r) === 'serving').sort(compareEnvServing);
  // An agent only an extension serves: the extension's own row.
  return deployed[0] ?? mine.find((r) => r.target === 'local') ?? mine[0] ?? rows.find((r) => r.agent === app && isExtensionAgentRow(r)) ?? null;
}

/** The metrics behind one agent's production numbers: the deployment Monitoring opens, its last day and its last 7 days. */
export interface FleetMetrics {
  deploymentId: string;
  day?: MetricsResponse;
  week?: MetricsResponse;
}

/** Each bucket's total of a chart's series ("requests": 2xx + 4xx + 5xx). */
const bucketTotals = (m: MetricsResponse | undefined, chart: string, only?: string) => {
  const series = (m?.charts.find((c) => c.id === chart)?.series ?? []).filter((x) => !only || x.name === only);
  return (series[0]?.points ?? []).map((p, i) => ({ time: Date.parse(p.time), value: series.reduce((sum, x) => sum + (x.points[i]?.value ?? 0), 0) }));
};

/** 5xx over requests per bucket; null for a bucket with no traffic (A2UI data has no undefined). */
const errorSeriesOf = (day: MetricsResponse | undefined, totals: { value: number }[]) => {
  const server = bucketTotals(day, 'requests', '5xx');
  return totals.map((t, i) => (t.value > 0 ? (server[i]?.value ?? 0) / t.value : null));
};

/**
 * One agent's production numbers from its metrics (Monitoring's own response):
 * the error rate and p95 Monitoring's cards show, the change from the window
 * before, requests over 7 days, and the sample tokens and cost they imply.
 */
export function fleetProduction(seed: FleetSeed['production'], metrics: FleetMetrics | undefined, samples: boolean): FleetProduction {
  const day = metrics?.day;
  const summary = (id: string) => day?.summaries.find((x) => x.id === id);
  const errors = summary('errors');
  const requests = summary('requests')?.value ?? 0;
  const measured = !!day && requests > 0;
  const errorRate = measured ? (errors?.rate ?? (errors?.value ?? 0) / requests) : 0;
  const runs7d = metrics?.week?.summaries.find((x) => x.id === 'requests')?.value ?? 0;
  const seeded = isFixtureTransport({ transport: samples ? 'fixture' : 'http' });
  const tokens7d = seeded && seed.tokensPerRequest !== null ? Math.round(runs7d * seed.tokensPerRequest) : null;
  const cost7d =
    seeded && tokens7d !== null && seed.usdPerMTokens !== null
      ? Math.round((tokens7d / 1_000_000) * seed.usdPerMTokens * 100) / 100
      : null;
  const totals = bucketTotals(day, 'requests');
  const last = [...totals].reverse().find((b) => b.value > 0);
  return {
    deploymentId: metrics?.deploymentId ?? null,
    measured,
    errorRate,
    previousErrorRate: measured ? (errors?.previousRate ?? errorRate) : 0,
    errorWindow: '24h',
    p95Ms: measured ? (summary('latency')?.value ?? 0) : 0,
    runs7d,
    lastRunAt: last ? last.time : 0,
    tokens7d,
    cost7d,
    alert: seeded && seed.alert ? { ...seed.alert, firedAt: null } : null,
    topError: seeded && seed.topError && measured ? { text: seed.topError.text, runs: Math.round((errors?.value ?? 0) * seed.topError.share) } : null,
    errorSeries: measured ? errorSeriesOf(day, totals) : [],
  };
}

/**
 * `billing-assistant-eval`, `billing_assistant_canary`, `billing_assistant` → `billing_assistant` and its variant.
 * A deployment from an `agents-list/v1` row belongs to its exact `agent` (never normalized); only a deployment without
 * one falls back to its name.
 */
export function deploymentAgent(d: Pick<Deployment, 'resourceName' | 'displayName' | 'agent'>): { app: string; variant: FleetDeployment['variant'] } {
  const raw = (d.displayName || d.resourceName.split('/').pop() || '').toLowerCase().replace(/-/g, '_');
  const variant = raw.endsWith('_canary') ? 'canary' : raw.endsWith('_eval') ? 'eval' : 'main';
  if (d.agent) return { app: d.agent, variant: d.agent.toLowerCase().replace(/-/g, '_') === raw ? 'main' : variant };
  return { app: variant === 'main' ? raw : raw.slice(0, -`_${variant}`.length), variant };
}

/**
 * The agent's status from its main deployments; a canary or eval service beside
 * them doesn't change it (it shows in the agent's deployments and attention).
 */
export function fleetStatus(deployments: FleetDeployment[]): FleetStatus {
  const main = deployments.filter((d) => d.variant === 'main');
  if (main.length === 0) return deployments.some((d) => d.state === 'failed') ? 'failing' : 'local';
  if (main.some((d) => d.state === 'ready' || (d.state === null && (!d.stateKind || d.stateKind === 'serving')))) return 'live';
  if (main.some((d) => d.state === 'updating')) return 'updating';
  if (main.some((d) => d.state === 'failed')) return 'failing';
  if (main.some((d) => d.state === 'stopped' || d.stateKind === 'inactive')) return 'stopped';
  if (main.some((d) => d.state === 'unknown' || d.stateKind === 'unknown')) return 'unknown';
  return 'local';
}

/** A failed deployment needs attention where deployments are fixed. One owner: the project's deployments. */
const deploymentAttention = (deployments: FleetDeployment[]): FleetAttention[] =>
  deployments
    .filter((d) => d.state === 'failed')
    .map((d) => ({ level: d.variant === 'main' ? 'error' : 'warning', text: d.name, fix: 'deployments', deployment: d.name }));

/**
 * Builds the fleet from the local agents, the project's deployments and each agent's metrics (pure, for tests).
 * `samples` (the fixture transport) adds the sample cloud-only agents and the seeded eval rates and revisions.
 */
export function buildFleet(
  localApps: string[],
  deployments: Deployment[],
  metrics: Record<string, FleetMetrics | undefined> = {},
  { samples = true, rows = [] }: { samples?: boolean; rows?: readonly AgentRow[] } = {},
): FleetAgent[] {
  const byApp = new Map<string, FleetDeployment[]>();
  for (const d of deployments) {
    const { app, variant } = deploymentAgent(d);
    const list = byApp.get(app) ?? [];
    // The mock lists one Agent Engine resource once per lookup path; keep one row per resource.
    if (!list.some((x) => x.id === d.id))
      list.push({
        id: d.id,
        target: d.target,
        state: d.state ?? null,
        ...(d.stateKind ? { stateKind: d.stateKind } : {}),
        ...(d.rawState ? { rawState: d.rawState } : {}),
        name: d.displayName || d.resourceName,
        variant,
        updatedAt: Date.parse(d.updateTime ?? '') || 0,
        ...((d.env || d.labels?.env || (d.labels?.stage ? d.labels.stage.toLowerCase() : undefined))
          ? { env: d.env || d.labels?.env || (d.labels?.stage ? d.labels.stage.toLowerCase() : undefined) }
          : {}),
        ...('tier' in d ? { tier: d.tier } : {}),
        ...(typeof d.order === 'number' ? { order: d.order } : {}),
        project: d.project,
        region: d.region,
      });
    byApp.set(app, list);
  }
  // Group once: each agent reads its own rows, never the whole list per agent.
  const rowsOf = groupRowsByAgent(rows);
  const locals = new Set(localApps);
  return fleetApps(localApps, samples, rows).map((app) => {
    const seed = seedFor(app, samples);
    const mineRows = rowsOf.get(app) ?? [];
    const label = fleetLabelRow(mineRows, app);
    const local = locals.has(app);
    const mine = byApp.get(app) ?? [];
    return {
      app,
      local,
      language: seed.language,
      description: seed.description,
      team: seed.team,
      deployments: mine,
      status: fleetStatus(mine),
      remoteEvalPassRate: seed.remoteEvalPassRate,
      attention: deploymentAttention(mine),
      production: fleetProduction(seed.production, metrics[app], samples),
      remoteEval: seed.remoteEval,
      deployedRevision: seed.deployedRevision,
      state: label?.state ?? null,
      stateKind: label ? classifyRowState(label) : null,
      stage: label?.stage ?? null,
      where: label?.where ?? null,
      localRepo: local && (label ? classifyRowState(label) === 'serving' : false),
      extension: extensionOf(mineRows, app, local),
    };
  });
}

/** Fleet totals for a set of agents: deployed, live, measured requests and who needs attention. */
export function fleetSummary(agents: FleetAgent[]) {
  return {
    agents: agents.length,
    deployed: agents.filter((a) => a.status !== 'local').length,
    live: agents.filter((a) => a.status === 'live' || a.status === 'updating').length,
    runs7d: agents.reduce((sum, a) => sum + a.production.runs7d, 0),
    needsAttention: agents.filter((a) => a.attention.length > 0).length,
  };
}

/** The agents a scope reads: every agent, the pinned ones (in the fleet's order), or one. */
export function fleetInScope(agents: FleetAgent[], scope: { kind: 'all' } | { kind: 'pinned'; apps: string[] } | { kind: 'agent'; app: string }): FleetAgent[] {
  if (scope.kind === 'all') return agents;
  if (scope.kind === 'pinned') return agents.filter((a) => scope.apps.includes(a.app));
  return agents.filter((a) => a.app === scope.app);
}

/** Every attention item across agents, errors first, each with its agent. */
export function fleetAttention(agents: FleetAgent[]): { agent: FleetAgent; item: FleetAttention }[] {
  const items = agents.flatMap((agent) => agent.attention.map((item) => ({ agent, item })));
  return [...items.filter((x) => x.item.level === 'error'), ...items.filter((x) => x.item.level !== 'error')];
}

/** The deployment an agent's production numbers read: the one Monitoring opens, if it serves. */
export const fleetMetricsDeployment = (mine: Deployment[]): Deployment | null => {
  const d = operateDeployment(mine, ADK_MONITORING_DEFAULT.prefer);
  return d && d.state !== 'failed' ? d : null;
};

function rowToFleetDeployment(row: AgentRow, client?: HubClient): FleetDeployment | null {
  if (!isDeployTarget(row.target) || row.extension !== undefined) return null;
  if (!isDeployedRow(row) && !isFailingRowState(row)) return null;
  const extra = row as AgentRow & Record<string, unknown>;
  const target = row.target;
  const resolvedEnv = row.env || (row.stage && row.stage !== 'Build' ? row.stage.toLowerCase() : undefined);
  const suffix =
    typeof extra.id === 'string' && extra.id
      ? extra.id.replace(new RegExp(`^${row.agent}-`), '')
      : (resolvedEnv || row.target);
  const id = typeof extra.id === 'string' && extra.id ? extra.id : `${row.agent}-${suffix}`;
  const displayName =
    extra.display_name === null
      ? null
      : (typeof extra.display_name === 'string' && extra.display_name) || `${row.agent}_${suffix}`;
  const rawState = (row.state ?? '').toLowerCase();
  const stateKind = classifyRowState(row);
  const state: Deployment['state'] = deploymentStateOf(row);
  const [whereProject, whereRegion] = (row.where ?? '').split('/').map((s) => s.trim());
  const project = (typeof extra.project === 'string' && extra.project) || whereProject || 'default';
  const region = (typeof extra.region === 'string' && extra.region) || whereRegion || hubDefaultRegion(client);
  const resourceName =
    (typeof extra.resource === 'string' && extra.resource) ||
    `projects/${project}/locations/${region}/${targetResourceCollection(target) ?? 'services'}/${id}`;
  const { variant } = deploymentAgent({ resourceName, displayName, agent: row.agent });
  return {
    id,
    target,
    state,
    stateKind,
    ...(rawState ? { rawState } : {}),
    name: displayName || resourceName,
    variant,
    updatedAt: Date.parse(typeof extra.update_time === 'string' ? extra.update_time : '') || 0,
    ...(resolvedEnv ? { env: resolvedEnv } : {}),
    project,
    region,
  };
}

/**
 * Linear `O(rows)` conversion from `groupRowsByAgent(hubRows)` into `FleetAgent[]` without per-agent `listDeployments`
 * or `getMetrics` queries, for compose replies and scale-safe Home views when `useFleet` is gated off.
 */
export function fleetAgentsFromHubRows(
  byAgent: ReadonlyMap<string, readonly AgentRow[]>,
  client?: HubClient,
): FleetAgent[] {
  const out: FleetAgent[] = [];
  for (const [app, all] of byAgent) {
    const mineRows = all.filter(isListedAgentRow);
    if (!mineRows.length) continue;
    const local = mineRows.some((r) => r.target === 'local');
    const mine: FleetDeployment[] = [];
    const seen = new Set<string>();
    for (const r of mineRows) {
      const d = rowToFleetDeployment(r, client);
      if (d && !seen.has(d.id)) {
        seen.add(d.id);
        mine.push(d);
      }
    }
    const seed = seedFor(app, false);
    const label = fleetLabelRow(mineRows, app);
    out.push({
      app,
      local,
      language: seed.language,
      description: seed.description,
      team: seed.team,
      deployments: mine,
      status: fleetStatus(mine),
      remoteEvalPassRate: null,
      attention: deploymentAttention(mine),
      production: fleetProduction(seed.production, undefined, false),
      remoteEval: null,
      deployedRevision: null,
      state: label?.state ?? null,
      stateKind: label ? classifyRowState(label) : null,
      stage: label?.stage ?? null,
      where: label?.where ?? null,
      localRepo: local && (label ? classifyRowState(label) === 'serving' : false),
      extension: extensionOf(mineRows, app, local),
    });
  }
  return out;
}

/**
 * The fleet, live: local agents from adk web, each agent's own deployments
 * (the deployments its list marks `matchesApp`, from the same cached query the
 * Deployments page reads for that agent), and the metrics of the deployment
 * Monitoring opens (the same cached query as Monitoring), so every page
 * counts the same deployments and quotes the same numbers. Until the full
 * agents list arrives it shows the rows without extension rows (the team
 * instance answers those first), and `extensionsPending` says so.
 */
export function useFleet({
  enabled = true,
  includeMetrics = true,
  app: onlyApp,
}: {
  enabled?: boolean;
  /** False for callers that only need agent/deployment discovery (prevents N*2 `/agents/{agent}/metrics` fan-out). */
  includeMetrics?: boolean;
  /** Narrow deployment discovery to one agent when a view only renders that agent. */
  app?: string;
} = {}): {
  agents: FleetAgent[];
  unlisted: AgentRow[];
  /** Route 1's rows the fleet was built from. */
  rows: readonly AgentRow[];
  isLoading: boolean;
  extensionsPending: boolean;
  extensionsFailed: boolean;
} {
  const hub = useHubClient();
  const hubQc = useHubQueryClient();
  const apps = useQuery({ queryKey: keys.apps, queryFn: () => listApps(hub), staleTime: AGENTS_LIST_STALE_MS, refetchOnWindowFocus: false, enabled });
  const localApps = useMemo(() => (enabled ? (apps.data ?? []) : []), [enabled, apps.data]);
  const samples = isFixtureTransport(hub);
  // Route 1's rows (the same shared read as `listApps`): catalog-only agents, each agent's label, the unlisted rows.
  // Route 1's rows, drawn as each source arrives (a streaming hub); a read that fails part way leaves them on screen.
  const agentRows = useAgentRows({ enabled });
  const listed = useQuery({ ...agentsListQuery(hub), enabled: false }, hubQc);
  const full = agentRows.data !== undefined && !isPartialAgentsList(listed.data);
  const rows = useMemo(() => (enabled ? (agentRows.data ?? []) : []), [enabled, agentRows.data]);
  const allApps = useMemo(() => {
    if (!enabled) return [];
    const discovered = fleetApps(localApps, samples, rows);
    if (!onlyApp) return discovered;
    return discovered.filter((a) => a === onlyApp);
  }, [enabled, localApps, samples, rows, onlyApp]);
  // An extension's agent has no deployment core reads, so it asks for none.
  const extensionOnly = useMemo(() => {
    if (!enabled) return new Set<string>();
    const rowsOf = groupRowsByAgent(rows);
    const locals = new Set(localApps);
    return new Set(allApps.filter((app) => extensionOf(rowsOf.get(app) ?? [], app, locals.has(app)) !== null));
  }, [enabled, allApps, rows, localApps]);
  const unlisted = useMemo(() => (enabled ? unlistedRows(rows) : []), [enabled, rows]);
  const lists = useQueries({
    queries: allApps.map((app) => ({
      // From the rows so far under their own key until the full list lands, then the shared key every page reads.
      queryKey: full ? keys.deployments(app) : ([...keys.deployments(app), 'core'] as const),
      queryFn: () => listDeployments(hub, app, full ? undefined : { partial: true }),
      staleTime: AGENTS_LIST_STALE_MS,
      refetchOnWindowFocus: false,
      enabled: enabled && !apps.isLoading && !extensionOnly.has(app),
      placeholderData: keepPreviousData,
    })),
  });
  const stamp = lists.map((l) => l.dataUpdatedAt).join(',');
  const watched = useMemo(
    () =>
      enabled && includeMetrics
        ? allApps.flatMap((app, i) => {
            const d = fleetMetricsDeployment((lists[i]?.data?.deployments ?? []).filter((x) => x.matchesApp));
            return d ? [{ app, id: d.id }] : [];
          })
        : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps -- stamp stands for useQueries lists (new array each render).
    [enabled, includeMetrics, allApps, stamp],
  );
  const ranges = [ADK_MONITORING_DEFAULT.range, '7d'] as const;
  const metrics = useQueries({
    queries: watched.flatMap(({ app, id }) =>
      ranges.map((range) => ({
        queryKey: keys.metrics(app, id, range),
        queryFn: ({ signal }: { signal: AbortSignal }) => getMetrics(hub, app, id, range, signal),
        staleTime: staleFor('detail'),
        retry: false,
        enabled: enabled && includeMetrics,
      })),
    ),
  });
  const metricsStamp = metrics.map((m) => m.dataUpdatedAt).join(',');
  const agents = useMemo(
    () =>
      enabled
        ? buildFleet(
            localApps,
            lists.flatMap((l) => (l.data?.deployments ?? []).filter((d) => d.matchesApp)),
            Object.fromEntries(watched.map(({ app, id }, i) => [app, { deploymentId: id, day: metrics[i * 2]?.data, week: metrics[i * 2 + 1]?.data }])),
            { samples, rows },
          )
        : [],
    // `lists` and `metrics` are new arrays each render; their data changes only when a stamp does.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- stamp and metricsStamp stand for useQueries arrays.
    [enabled, localApps, stamp, metricsStamp, watched, samples, rows],
  );
  const rowsLoading = agentRows.data === undefined && agentRows.isLoading;
  // Once the fleet has painted, the apps the full list adds (and their metrics) load in place: never back to loading.
  const [painted, setPainted] = useState(false);
  const isLoading = enabled ? apps.isLoading || rowsLoading || (!painted && (lists.some((l) => l.isLoading) || metrics.some((m) => m.isLoading))) : false;
  // Kept in state, set during render: React re-renders at once, before any commit.
  if (enabled && !isLoading && !painted) setPainted(true);
  return {
    agents,
    unlisted,
    rows,
    isLoading,
    extensionsPending: enabled && !full && agentRows.data !== undefined && agentRows.isFetching,
    extensionsFailed: enabled && !full && agentRows.isError && agentRows.data !== undefined,
  };
}

// ── Eval facts, lifecycle and the work queue (Oct 20 Home) ──────────────────

/** One agent's eval facts, read from the hub's runs list (local agents) or the CI sample (cloud-only ones). */
export interface FleetEvalFact {
  source: 'hub' | 'sample' | 'none';
  /** Finished runs in the hub's list (0 for a cloud-only agent). */
  runs: number;
  /** The newest finished run and how it moved against its baseline (the Eval runs page's own comparison). */
  latest: {
    id: string;
    name: string;
    datasetId: string;
    /** Pass rate 0–1 (or raw metric score when `scoreFormat.kind === 'score'`). */
    passRate: number;
    scoreFormat?: EvalScoreFormat;
    passed: number;
    total: number;
    at: number;
    baselineId: string | null;
    /** Pass rate change from the baseline, in points (−17 = down 17 pts); null for a first run. */
    delta: number | null;
    /** Cases that passed in the baseline and fail now, and the reverse. */
    regressed: number;
    improved: number;
    /** The code revision the run evaluated ('' for a CI sample). */
    revision: string;
  } | null;
  /** The finished runs, newest first, for "what changed" (id, name, dataset, pass rate, time). */
  recent: { id: string; name: string; datasetId: string; passRate: number; at: number }[];
  /** Canonical eval verdict from `evalVerdictOf` (`passing`, `failing`, `regressed`, or `finished` when no verdict applies). */
  verdict?: EvalVerdict;
  /**
   * Why the eval verdict is Failing (`evalVerdictReason`): a failed gate or a run under
   * its bar, in the words Evaluations uses; absent unless the verdict is Failing.
   */
  failingReason?: string;
}

export const NO_EVAL: FleetEvalFact = { source: 'none', runs: 0, latest: null, recent: [] };

/** A cloud-only agent's CI sample as an eval fact: a rate, no runs here. */
export const remoteEvalFact = (agent: Pick<FleetAgent, 'remoteEvalPassRate' | 'remoteEval'>): FleetEvalFact =>
  agent.remoteEvalPassRate === null
    ? NO_EVAL
    : {
        source: 'sample',
        runs: 0,
        latest: {
          id: '',
          name: '',
          datasetId: agent.remoteEval?.dataset ?? '',
          passRate: agent.remoteEvalPassRate,
          passed: Math.round(agent.remoteEvalPassRate * (agent.remoteEval?.cases ?? 0)),
          total: agent.remoteEval?.cases ?? 0,
          at: 0,
          baselineId: null,
          delta: null,
          regressed: 0,
          improved: 0,
          revision: '',
        },
        recent: [],
      };

/** The agent pages a fact or a gate opens. */
export type FleetPage = 'overview' | 'playground' | 'capabilities' | 'eval-runs' | 'datasets' | 'deployments' | 'sessions' | 'logs' | 'monitoring' | 'instances';

/** Where a click goes: an agent page, with the query it opens on (`run`, `compare`, `session`). */
export interface FleetTarget {
  page: FleetPage;
  app: string;
  params?: Record<string, string>;
}

export type FleetStage = 'build' | 'evaluate' | 'ship' | 'operate';

/**
 * What stands between an agent and its next stage, as a kind the UI words:
 *   - no-eval: a local agent with no finished eval run (Build).
 *   - regressed: its newest run passes fewer cases than its baseline, or as many with a case that broke (Evaluate).
 *   - not-deployed / deploy-failed / rolling-out / revision-ahead: shipping is unfinished (Ship).
 *   - error-alert / serving: it serves traffic; the gate is production health (Operate).
 */
export type FleetGateKind = 'no-eval' | 'regressed' | 'not-deployed' | 'deploy-failed' | 'rolling-out' | 'revision-ahead' | 'error-alert' | 'stopped' | 'unknown' | 'serving';

export interface FleetGate {
  stage: FleetStage;
  kind: FleetGateKind;
  /** The page that clears the gate. */
  target: FleetTarget;
  /** The rolling-out or failed deployment, for the words. */
  deployment?: FleetDeployment;
}

/** The page an agent opens on from Home's rows: the Playground, or Deployments for a cloud-only agent (the nav's rule). */
export const fleetEntry = (agent: Pick<FleetAgent, 'app' | 'local'> & Partial<Pick<FleetAgent, 'extension'>>): FleetTarget => ({
  page: agent.local ? 'playground' : agent.extension ? 'overview' : 'deployments',
  app: agent.app,
});

/** Whether the agent's wire eval verdict (`eval_verdict`) is `regressed`. */
export const fleetEvalRegressed = (ev: FleetEvalFact) => ev.verdict === 'regressed';

/**
 * An agent's lifecycle stage: the earliest stage whose gate is still open, so
 * the stage answers "what is the next step". A cloud-only agent has no code
 * here to evaluate or ship (production is read only), so it is always Operate.
 */
export function fleetLifecycle(agent: FleetAgent, ev: FleetEvalFact): FleetGate {
  const app = agent.app;
  if (agent.local) {
    if (ev.runs === 0) return { stage: 'build', kind: 'no-eval', target: { page: 'eval-runs', app } };
    const latest = ev.latest;
    if (latest && fleetEvalRegressed(ev))
      return {
        stage: 'evaluate',
        kind: 'regressed',
        target: { page: 'eval-runs', app, params: latest.baselineId ? { compare: `${latest.baselineId},${latest.id}` } : { run: latest.id } },
      };
    if (agent.status === 'local') return { stage: 'ship', kind: 'not-deployed', target: { page: 'deployments', app } };
    // A failed main deployment holds the agent in Ship even while an older one still serves.
    const failed = agent.deployments.find((d) => d.variant === 'main' && d.state === 'failed');
    if (failed) return { stage: 'ship', kind: 'deploy-failed', target: { page: 'deployments', app }, deployment: failed };
    // A canary beside a live main deployment doesn't hold the agent in Ship, as it doesn't change its status.
    const rolling = agent.status === 'updating' ? agent.deployments.find((d) => d.variant === 'main' && d.state === 'updating') : undefined;
    if (rolling) return { stage: 'ship', kind: 'rolling-out', target: { page: 'deployments', app }, deployment: rolling };
    if (latest?.revision && agent.deployedRevision && latest.revision !== agent.deployedRevision) return { stage: 'ship', kind: 'revision-ahead', target: { page: 'deployments', app } };
  }
  if (agent.status === 'stopped') return { stage: 'operate', kind: 'stopped', target: { page: 'deployments', app } };
  if (agent.status === 'unknown') return { stage: 'operate', kind: 'unknown', target: { page: 'deployments', app } };
  return { stage: 'operate', kind: 'serving', target: { page: 'monitoring', app } };
}

/** Local agents ready to deploy: an eval that holds against its baseline. */
export const fleetReady = (agent: FleetAgent, ev: FleetEvalFact) => agent.local && ev.runs > 0 && !fleetEvalRegressed(ev);

type FleetWorkKind = 'error-alert' | 'deploy-failed' | 'eval-regressed' | 'side-deploy-failed';

/** One item in Home's work queue: what needs the developer, from its owner, with the page that fixes it. */
export interface FleetWorkItem {
  app: string;
  kind: FleetWorkKind;
  level: 'error' | 'warning';
  target: FleetTarget;
  deployment?: FleetDeployment;
  /** The eval fact for eval items. */
  eval?: FleetEvalFact['latest'];
}

const WORK_ORDER: FleetWorkKind[] = ['error-alert', 'deploy-failed', 'eval-regressed', 'side-deploy-failed'];

/**
 * Home's work queue, worst first: a failed main deployment, an eval that regressed, then a failed
 * canary or eval service. Unstarted evaluations (`no-eval`) are suggestions, not errors, so they stay out.
 */
export function fleetWorkQueue(agents: FleetAgent[], evals: Record<string, FleetEvalFact | undefined>): FleetWorkItem[] {
  const items: FleetWorkItem[] = [];
  for (const agent of agents) {
    const app = agent.app;
    const ev = evals[app] ?? (agent.local ? NO_EVAL : remoteEvalFact(agent));
    for (const d of agent.deployments.filter((x) => x.state === 'failed'))
      items.push({ app, kind: d.variant === 'main' ? 'deploy-failed' : 'side-deploy-failed', level: d.variant === 'main' ? 'error' : 'warning', target: { page: 'deployments', app }, deployment: d });
    const gate = fleetLifecycle(agent, ev);
    if (gate.kind === 'regressed') items.push({ app, kind: 'eval-regressed', level: 'error', target: gate.target, eval: ev.latest });
  }
  // Stable within a kind: newest failure first, else the fleet's order.
  return items
    .map((item, i) => ({ item, i }))
    .sort((a, b) => WORK_ORDER.indexOf(a.item.kind) - WORK_ORDER.indexOf(b.item.kind) || (b.item.deployment?.updatedAt ?? 0) - (a.item.deployment?.updatedAt ?? 0) || a.i - b.i)
    .map(({ item }) => item);
}

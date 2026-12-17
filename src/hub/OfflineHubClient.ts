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

// The single compile-time-checked offline `HubClient` adapter. Offline fixtures and test harnesses configure
// `OfflineHubClient` via `OfflineHubSeed` (optionally over a `hybridBase` client for `?hybrid=1`). Every `HubClient`
// method is implemented directly on this class so TypeScript catches missing routes at compile time, and no fixture
// data is imported here.
import { DEFAULT_HUB_ENVIRONMENTS } from '../lib/environment.ts';
import type { AdkEvent, AdkSession } from './adkTypes.ts';
import { appInfoToAgentGraphDoc } from './dataAdapterGraphs.ts';
import {
  HubError,
  type HubClient,
  type HubTransport,
  type ListAgentsOptions,
  type SetProjectsInput,
} from './HubClient.ts';
import {
  getRuntimeAgentCard,
  getRuntimeAppInfo,
  getRuntimeDebugTrace,
  getRuntimeSession,
  listRuntimeApps,
  listRuntimeSessions,
  runRuntimeSse,
  targetOf as runtimeTargetOf,
  type RuntimeClient,
  type RuntimeTarget,
} from './runtime.ts';
import { DEFAULT_HUB_TARGETS, applyHubCapabilities } from './targets.ts';
import type {
  A2aAgentCard,
  AgentActionQuery,
  AgentActionResult,
  AgentActionsDoc,
  AgentGraphDoc,
  AgentGraphQuery,
  AgentPanelQuery,
  AgentPanelsDoc,
  AgentTabsDoc,
  AgentsList,
  AppInfo,
  DeploymentMetricsDoc,
  DeploymentMetricsRange,
  EvalDatasetDoc,
  EvalDatasetListDoc,
  EvalAnnotateDoc,
  EvalExperimentInput,
  EvalExperimentListDoc,
  EvalExperimentDeleteDoc,
  EvalExperimentRecord,
  EvalExperimentUpdateInput,
  EvalLabelInput,
  EvalLabelsListDoc,
  EvalLabelsQuery,
  CreateEvalDatasetInput,
  EvalDatasetCreateDoc,
  AddEvalDatasetCaseInput,
  EvalDatasetAddCaseDoc,
  EvalDatasetRemoveCaseDoc,
  EvalMetricListDoc,
  EvalRunDoc,
  EvalRunListDoc,
  EvalRunSummaryDoc,
  EvalTrajectoryDoc,
  ExtensionBindingsDoc,
  ExtensionBindingsQuery,
  ExtensionListDoc,
  ExtensionPanelsDoc,
  ExtensionSettingWrite,
  ExtensionSettingsDoc,
  ExtensionSettingsQuery,
  ExtensionStatusDoc,
  ExtensionStatusQuery,
  FleetMetricsDoc,
  FleetMetricsQuery,
  FleetMetricsRange,
  HubInfo,
  HubProjects,
  HubSession,
  JobCancelled,
  JobEvent,
  JobStarted,
  LogsDoc,
  LogsListQuery,
  MetricsDoc,
  MetricsWindow,
  ReadQuery,
  RevisionsDoc,
  RuntimeRunRequest,
  SecurityIncidentsDoc,
  SignalDetailDoc,
  SignalDetailQuery,
  SignalStateUpdate,
  SignalsDoc,
  SignalsQuery,
  SourceCatalogDoc,
  SourceCatalogQuery,
  SourceQueryDoc,
  SourceQueryParams,
  SourceStatusDoc,
  SourcesQuery,
  StartActionJobBody,
  StartDeployOptions,
  StartEvalRunOptions,
  StarterPromptsDoc,
  TabQuery,
  TabStartDoc,
  TraceListDoc,
  TraceOutlineDoc,
  TraceSeriesDoc,
  TraceStepsDoc,
  TracesListQuery,
  TrajectoryDoc,
} from './types.ts';

type OfflineSeedMethods = Omit<
  HubClient,
  | 'transport'
  | 'openLive'
  | 'listAgents'
  | 'runtime'
  | 'listApps'
  | 'listRuntimeApps'
  | 'listSessions'
  | 'getRuntimeSession'
  | 'runSse'
  | 'getDebugTrace'
  | 'getAppInfo'
  | 'getAgentCard'
  | 'streamJobEvents'
  | 'cancelJob'
>;

/**
 * Configuration seed for `OfflineHubClient`. Method types derive from `HubClient` so interface changes propagate at
 * compile time. Any unset method delegates to `hybridBase` (when set and the agent is not owned by the offline fleet)
 * or falls back to a schema-valid empty/error offline answer.
 */
export interface OfflineHubSeed extends Partial<OfflineSeedMethods> {
  readonly transport: HubTransport;
  /** Optional live hub underneath in hybrid mode (`?hybrid=1`). */
  readonly hybridBase?: HubClient;
  /** True when `agent` is answered by this offline seed rather than `hybridBase`. */
  readonly ownsAgent?: (agent: string) => boolean;
  /** Normalized `listAgents` taking parsed options and an optional AbortSignal. */
  listAgents?: (options?: ListAgentsOptions, signal?: AbortSignal) => Promise<AgentsList>;
  /** Returns a runtime for `target`, or null to fall through to `hybridBase` / default unavailable runtime. */
  runtime?: (target: RuntimeTarget) => RuntimeClient | null;
  /** Returns a job event stream for `id`, or null to fall through to `hybridBase`. */
  streamJobEvents?: (id: string, offset?: number, signal?: AbortSignal) => AsyncIterable<JobEvent> | null;
  /** Cancels `id`, or returns null to fall through to `hybridBase`. */
  cancelJob?: (id: string, signal?: AbortSignal) => Promise<JobCancelled> | null;
}

const EMPTY_METRICS_END_MS = Date.parse('2026-11-02T00:00:00Z');
const METRICS_WINDOWS: Record<DeploymentMetricsRange, { spanSeconds: number; bucketSeconds: number }> = {
  '1h': { spanSeconds: 3600, bucketSeconds: 60 },
  '6h': { spanSeconds: 6 * 3600, bucketSeconds: 300 },
  '1d': { spanSeconds: 86_400, bucketSeconds: 900 },
  '7d': { spanSeconds: 7 * 86_400, bucketSeconds: 3600 },
  '30d': { spanSeconds: 30 * 86_400, bucketSeconds: 14_400 },
};

const unavailableRuntime = (target: RuntimeTarget): RuntimeClient => {
  const { agent, env } = runtimeTargetOf(target);
  return {
    agent,
    env,
    request: async () => {
      throw new HubError(`No offline runtime is configured for ${agent}.`, 503, 'not_available');
    },
    sse: <T = unknown>(): AsyncIterable<T> => ({
      [Symbol.asyncIterator]: () => ({
        next: async () => {
          throw new HubError(`No offline runtime is configured for ${agent}.`, 503, 'not_available');
        },
      }),
    }),
  };
};

export class OfflineHubClient implements HubClient {
  readonly transport: HubTransport;
  readonly openLive?: HubClient['openLive'];
  private readonly seed: OfflineHubSeed;
  private readonly hybridBase?: HubClient;
  private jobCount = 0;

  constructor(seed: OfflineHubSeed) {
    this.seed = seed;
    this.transport = seed.transport;
    this.hybridBase = seed.hybridBase;
    if (this.hybridBase?.openLive) {
      const base = this.hybridBase;
      this.openLive = (target, query) => base.openLive!(target, query);
    }
  }

  private owns(agent: string): boolean {
    return this.seed.ownsAgent ? this.seed.ownsAgent(agent) : true;
  }

  private delegateFor(agent: string): HubClient | undefined {
    return this.hybridBase && !this.owns(agent) ? this.hybridBase : undefined;
  }

  async getInfo(signal?: AbortSignal): Promise<HubInfo> {
    const info: HubInfo = this.seed.getInfo
      ? await this.seed.getInfo(signal)
      : this.hybridBase
        ? await this.hybridBase.getInfo(signal)
        : {
            schema: 'hub-info/v1',
            api_version: 'v1',
            contract_version: '1.0',
            min_contract_version: '1.0',
            default_region: 'us-east1',
            cli: { cli_version: '2.0.0.dev0', project_name: null, extensions: [] },
            targets: DEFAULT_HUB_TARGETS.map((t) => ({ ...t, deploy_options: [...t.deploy_options] })),
            environments: {
              tiers: [...DEFAULT_HUB_ENVIRONMENTS.tiers],
              promotion_order: [...DEFAULT_HUB_ENVIRONMENTS.promotion_order],
              serving_order: [...DEFAULT_HUB_ENVIRONMENTS.serving_order],
              aliases: { ...DEFAULT_HUB_ENVIRONMENTS.aliases },
            },
          };
    applyHubCapabilities(info);
    return info;
  }

  async listAgents(options?: ListAgentsOptions | AbortSignal, signal?: AbortSignal): Promise<AgentsList> {
    const opts = options instanceof AbortSignal ? undefined : options;
    const sig = options instanceof AbortSignal ? options : signal;
    if (this.seed.listAgents) return this.seed.listAgents(opts, sig);
    if (this.hybridBase) return this.hybridBase.listAgents(opts, sig);
    return { schema: 'agents-list/v1', rows: [], notes: [] };
  }

  async getSession(signal?: AbortSignal, options?: { refresh?: boolean }): Promise<HubSession> {
    if (this.seed.getSession) return this.seed.getSession(signal, options);
    if (this.hybridBase) return this.hybridBase.getSession(signal, options);
    return {
      schema: 'hub-session/v1',
      host: 'local',
      signed_in: true,
      credential_source: 'adc_user',
      email: 'you@example.com',
      catalog_projects: [],
      capabilities: { cloud_writes: true },
      notes: [],
    };
  }

  async searchAgents(query: string, signal?: AbortSignal): Promise<AgentsList> {
    if (this.seed.searchAgents) return this.seed.searchAgents(query, signal);
    if (this.hybridBase) return this.hybridBase.searchAgents(query, signal);
    const needle = query.trim().toLowerCase();
    const list = await this.listAgents(undefined, signal);
    return { ...list, rows: needle ? list.rows.filter((r) => r.agent.toLowerCase().includes(needle)) : [] };
  }

  async listProjects(query: string, signal?: AbortSignal): Promise<HubProjects> {
    if (this.seed.listProjects) return this.seed.listProjects(query, signal);
    if (this.hybridBase) return this.hybridBase.listProjects(query, signal);
    const needle = query.trim().toLowerCase();
    const { catalog_projects = [], pinned_projects = [], recent_projects = [] } = await this.getSession(signal);
    const activeSet = new Set(catalog_projects);
    const pinnedSet = new Set(pinned_projects);
    const recentSet = new Set(recent_projects);
    const seen = new Set<string>();
    const ordered: string[] = [];
    for (const id of [...catalog_projects, ...pinned_projects, ...recent_projects]) {
      if (!seen.has(id)) {
        seen.add(id);
        ordered.push(id);
      }
    }
    const projects = ordered
      .filter((p) => !needle || p.toLowerCase().includes(needle))
      .map((p) => ({
        project_id: p,
        name: p,
        saved: activeSet.has(p),
        ...(pinnedSet.has(p) ? { pinned: true } : {}),
        ...(recentSet.has(p) ? { recent: true } : {}),
      }));
    return { schema: 'hub-projects/v1', query, projects, truncated: false, notes: [] };
  }

  async setProject(project: string, signal?: AbortSignal): Promise<HubSession> {
    if (this.seed.setProject) return this.seed.setProject(project, signal);
    if (this.hybridBase) return this.hybridBase.setProject(project, signal);
    const session = await this.getSession(signal);
    const catalogProjects = session.catalog_projects ?? [];
    return { ...session, catalog_projects: [project, ...catalogProjects.filter((p) => p !== project)] };
  }

  async setProjects(input: SetProjectsInput, signal?: AbortSignal): Promise<HubSession> {
    if (this.seed.setProjects) return this.seed.setProjects(input, signal);
    if (this.hybridBase) return this.hybridBase.setProjects(input, signal);
    const session = await this.getSession(signal);
    let catalogProjects = session.catalog_projects ?? [];
    let recentProjects = session.recent_projects ?? [];
    if (input.projects !== undefined) {
      const nextSet = new Set(input.projects);
      const superseded = catalogProjects.filter((p) => !nextSet.has(p));
      recentProjects = [
        ...superseded,
        ...recentProjects.filter((p) => !nextSet.has(p) && !superseded.includes(p)),
      ].slice(0, 10);
      catalogProjects = [...input.projects];
    }
    const pinnedProjects = input.pinnedProjects !== undefined ? [...input.pinnedProjects] : session.pinned_projects;
    return {
      ...session,
      catalog_projects: catalogProjects,
      ...(recentProjects.length > 0 ? { recent_projects: recentProjects } : {}),
      ...(pinnedProjects && pinnedProjects.length > 0 ? { pinned_projects: pinnedProjects } : {}),
    };
  }

  async setOnboarding(signal?: AbortSignal): Promise<void> {
    if (this.seed.setOnboarding) return this.seed.setOnboarding(signal);
    if (this.hybridBase) return this.hybridBase.setOnboarding(signal);
  }

  async clearOnboarding(signal?: AbortSignal): Promise<void> {
    if (this.seed.clearOnboarding) return this.seed.clearOnboarding(signal);
    if (this.hybridBase) return this.hybridBase.clearOnboarding(signal);
  }

  async listRevisions(agent: string, query?: ReadQuery, signal?: AbortSignal): Promise<RevisionsDoc> {
    const base = this.delegateFor(agent);
    if (base) return base.listRevisions(agent, query, signal);
    if (this.seed.listRevisions) return this.seed.listRevisions(agent, query, signal);
    return {
      schema: 'revisions/v1',
      agent,
      env: query?.env ?? 'local',
      target: 'cloud_run',
      resource: `projects/offline/locations/us-central1/services/${agent}`,
      traffic: [],
      revisions: [],
    };
  }

  async getAgentGraph(agent: string, query?: AgentGraphQuery, signal?: AbortSignal): Promise<AgentGraphDoc> {
    const base = this.delegateFor(agent);
    if (base) return base.getAgentGraph(agent, query, signal);
    if (this.seed.getAgentGraph) return this.seed.getAgentGraph(agent, query, signal);
    const env = query?.env && query.env.toLowerCase() !== 'local' ? query.env : undefined;
    const target: RuntimeTarget = env
      ? query?.resource
        ? { agent, env, resource: query.resource }
        : { agent, env }
      : query?.repo
        ? { agent, repo: query.repo }
        : agent;
    const info = await (signal !== undefined ? this.getAppInfo(target, agent, signal) : this.getAppInfo(target, agent));
    return appInfoToAgentGraphDoc(info);
  }

  async listTraces(agent: string, query?: TracesListQuery, signal?: AbortSignal): Promise<TraceListDoc> {
    const base = this.delegateFor(agent);
    if (base) return base.listTraces(agent, query, signal);
    if (this.seed.listTraces) return this.seed.listTraces(agent, query, signal);
    return { schema: 'trace-list/v1', agent, source: 'cloud_trace', content_captured: false, bigquery_provisioned: false, traces: [] };
  }

  async getTraceSeries(agent: string, query?: ReadQuery, signal?: AbortSignal): Promise<TraceSeriesDoc> {
    const base = this.delegateFor(agent);
    if (base) return base.getTraceSeries(agent, query, signal);
    if (this.seed.getTraceSeries) return this.seed.getTraceSeries(agent, query, signal);
    return {
      schema: 'trace-series/v1',
      agent,
      env: query?.env ?? 'local',
      source: 'local',
      since: '2026-11-01T00:00:00Z',
      until: '2026-11-02T00:00:00Z',
      bucket_seconds: 3600,
      tokens: false,
      complete: true,
      buckets: [],
    };
  }

  async getTrace(agent: string, id: string, query?: ReadQuery, signal?: AbortSignal): Promise<TrajectoryDoc> {
    const base = this.delegateFor(agent);
    if (base) return base.getTrace(agent, id, query, signal);
    if (this.seed.getTrace) return this.seed.getTrace(agent, id, query, signal);
    throw new HubError(`agents-cli deployments trace ${id}: no such trace`, 502, 'command_failed');
  }

  /** The sample hub has no outline route: the viewer reads route 8, as it does from a hub that predates 8b. */
  async getTraceOutline(agent: string, id: string, query?: ReadQuery, signal?: AbortSignal): Promise<TraceOutlineDoc> {
    const base = this.delegateFor(agent);
    if (base) return base.getTraceOutline(agent, id, query, signal);
    if (this.seed.getTraceOutline) return this.seed.getTraceOutline(agent, id, query, signal);
    throw new HubError('No outline route in the sample hub', 404, 'not_found');
  }

  async getTraceSteps(agent: string, id: string, first: number, last: number, query?: ReadQuery, signal?: AbortSignal): Promise<TraceStepsDoc> {
    const base = this.delegateFor(agent);
    if (base) return base.getTraceSteps(agent, id, first, last, query, signal);
    if (this.seed.getTraceSteps) return this.seed.getTraceSteps(agent, id, first, last, query, signal);
    throw new HubError('No steps route in the sample hub', 404, 'not_found');
  }

  async listLogs(agent: string, query?: LogsListQuery, signal?: AbortSignal): Promise<LogsDoc> {
    const base = this.delegateFor(agent);
    if (base) return base.listLogs(agent, query, signal);
    if (this.seed.listLogs) return this.seed.listLogs(agent, query, signal);
    return {
      schema: 'deployments-logs/v1',
      project: 'offline',
      target: 'cloud_run',
      resource: `projects/offline/locations/us-central1/services/${agent}`,
      entries: [],
      filter: 'resource.type="cloud_run_revision"',
      consoleUrl: 'https://console.cloud.google.com/logs',
    };
  }

  /** As the hub's: nothing reports security incidents unless the seed supplies them. */
  async listSecurityIncidents(agent: string, query?: ReadQuery, signal?: AbortSignal): Promise<SecurityIncidentsDoc> {
    const base = this.delegateFor(agent);
    if (base) return base.listSecurityIncidents(agent, query, signal);
    if (this.seed.listSecurityIncidents) return this.seed.listSecurityIncidents(agent, query, signal);
    return { schema: 'security-incidents/v1', agent, env: query?.env ?? null, reported: false, incidents: [] };
  }

  async getAgentMetrics(agent: string, query?: ReadQuery, signal?: AbortSignal): Promise<DeploymentMetricsDoc> {
    const base = this.delegateFor(agent);
    if (base) return base.getAgentMetrics(agent, query, signal);
    if (this.seed.getAgentMetrics) return this.seed.getAgentMetrics(agent, query, signal);
    const range: DeploymentMetricsRange = query?.range && query.range in METRICS_WINDOWS ? query.range : '1d';
    const win = METRICS_WINDOWS[range];
    return {
      schema: 'deployment-metrics/v1',
      agent,
      ...(query?.env ? { env: query.env } : {}),
      range,
      start: new Date(EMPTY_METRICS_END_MS - win.spanSeconds * 1000).toISOString(),
      end: new Date(EMPTY_METRICS_END_MS).toISOString(),
      bucket_seconds: win.bucketSeconds,
      summaries: [],
      charts: [],
    };
  }

  /** As the hub's: nothing reports example prompts unless the seed supplies them. */
  async listStarterPrompts(agent: string, signal?: AbortSignal): Promise<StarterPromptsDoc> {
    const base = this.delegateFor(agent);
    if (base) return base.listStarterPrompts(agent, signal);
    if (this.seed.listStarterPrompts) return this.seed.listStarterPrompts(agent, signal);
    return { schema: 'starter-prompts/v1', agent, reported: false, prompts: [] };
  }

  async listEvalDatasets(agent: string, signal?: AbortSignal): Promise<EvalDatasetListDoc> {
    const base = this.delegateFor(agent);
    if (base) return base.listEvalDatasets(agent, signal);
    if (this.seed.listEvalDatasets) return this.seed.listEvalDatasets(agent, signal);
    return { schema: 'eval-dataset-list/v1', agent, datasets: [], notes: [] };
  }

  async getEvalDataset(agent: string, id: string, signal?: AbortSignal): Promise<EvalDatasetDoc> {
    const base = this.delegateFor(agent);
    if (base) return base.getEvalDataset(agent, id, signal);
    if (this.seed.getEvalDataset) return this.seed.getEvalDataset(agent, id, signal);
    throw new HubError(`agents-cli eval dataset show ${id}: no such dataset`, 502, 'command_failed');
  }

  async listEvalRuns(agent: string, query?: ReadQuery, signal?: AbortSignal): Promise<EvalRunListDoc> {
    const base = this.delegateFor(agent);
    if (base) return base.listEvalRuns(agent, query, signal);
    if (this.seed.listEvalRuns) return this.seed.listEvalRuns(agent, query, signal);
    return { schema: 'eval-runs-list/v1', agent, runs: [], notes: [] };
  }

  async summarizeEvalRuns(agents: readonly string[], signal?: AbortSignal): Promise<EvalRunSummaryDoc> {
    if (this.seed.summarizeEvalRuns) return this.seed.summarizeEvalRuns(agents, signal);
    const settled = await Promise.allSettled(agents.map((agent) => this.listEvalRuns(agent, undefined, signal)));
    const doc: EvalRunSummaryDoc = { schema: 'eval-runs-summary/v1', agents: [], errors: [] };
    settled.forEach((result, i) => {
      if (result.status === 'fulfilled') doc.agents.push(result.value);
      else doc.errors.push({ agent: agents[i], message: String(result.reason) });
    });
    return doc;
  }

  async getEvalRun(agent: string, runId: string, query?: ReadQuery, signal?: AbortSignal): Promise<EvalRunDoc> {
    const base = this.delegateFor(agent);
    if (base) return base.getEvalRun(agent, runId, query, signal);
    if (this.seed.getEvalRun) return this.seed.getEvalRun(agent, runId, query, signal);
    throw new HubError(`agents-cli eval runs show ${runId}: no such run`, 502, 'command_failed');
  }

  async getEvalTrajectory(agent: string, runId: string, trajectoryId: string, query?: ReadQuery, signal?: AbortSignal): Promise<EvalTrajectoryDoc> {
    const base = this.delegateFor(agent);
    if (base) return base.getEvalTrajectory(agent, runId, trajectoryId, query, signal);
    if (this.seed.getEvalTrajectory) return this.seed.getEvalTrajectory(agent, runId, trajectoryId, query, signal);
    // The sample trials carry their trimmed steps inline; no sample run stores a trajectory file.
    throw new HubError(`agents-cli eval runs trajectory ${runId} ${trajectoryId}: no sample trajectory`, 404, 'not_available');
  }

  async listEvalLabels(agent: string, runId: string, query?: EvalLabelsQuery, signal?: AbortSignal): Promise<EvalLabelsListDoc> {
    const base = this.delegateFor(agent);
    if (base) {
      if (base.listEvalLabels) return base.listEvalLabels(agent, runId, query, signal);
      return {
        schema: 'eval-labels-list/v1',
        run_id: runId,
        labels: [],
        label_sources: {},
        superseded_ids: [],
        total_count: 0,
        active_count: 0,
        sources: [],
        notes: [],
      };
    }
    if (this.seed.listEvalLabels) return this.seed.listEvalLabels(agent, runId, query, signal);
    return {
      schema: 'eval-labels-list/v1',
      run_id: runId,
      labels: [],
      label_sources: {},
      superseded_ids: [],
      total_count: 0,
      active_count: 0,
      sources: [],
      notes: [],
    };
  }

  canCreateEvalLabel(agent: string): boolean {
    if (this.seed.canCreateEvalLabel) return this.seed.canCreateEvalLabel(agent);
    return Boolean(this.delegateFor(agent)?.canCreateEvalLabel?.(agent));
  }

  async createEvalLabel(agent: string, runId: string, input: EvalLabelInput, signal?: AbortSignal): Promise<EvalAnnotateDoc> {
    const base = this.delegateFor(agent);
    if (base) {
      if (base.createEvalLabel) return base.createEvalLabel(agent, runId, input, signal);
      throw new HubError('Adding trajectory labels is not available on this hub yet.', 501, 'not_implemented');
    }
    if (this.seed.createEvalLabel) return this.seed.createEvalLabel(agent, runId, input, signal);
    throw new HubError('Adding trajectory labels is not available on this hub yet.', 501, 'not_implemented');
  }

  // ─── Saved experiments ───
  /** As the hub's: no route lists saved experiments unless the seed supplies them. */
  async listEvalExperiments(agent: string, signal?: AbortSignal): Promise<EvalExperimentListDoc> {
    const base = this.delegateFor(agent);
    if (base) return base.listEvalExperiments(agent, signal);
    if (this.seed.listEvalExperiments) return this.seed.listEvalExperiments(agent, signal);
    return { schema: 'eval-experiments-list/v1', agent, experiments: [], notes: [] };
  }

  async getEvalExperiment(agent: string, experimentId: string, signal?: AbortSignal): Promise<EvalExperimentRecord> {
    const base = this.delegateFor(agent);
    if (base) {
      if (base.getEvalExperiment) return base.getEvalExperiment(agent, experimentId, signal);
      throw new HubError(`Experiment '${experimentId}' was not found.`, 404, 'not_found');
    }
    if (this.seed.getEvalExperiment) return this.seed.getEvalExperiment(agent, experimentId, signal);
    throw new HubError(`Experiment '${experimentId}' was not found.`, 404, 'not_found');
  }

  canSaveEvalExperiment(agent: string): boolean {
    if (this.seed.canSaveEvalExperiment) return this.seed.canSaveEvalExperiment(agent);
    return Boolean(this.delegateFor(agent)?.canSaveEvalExperiment?.(agent));
  }

  async createEvalDataset(agent: string, input: CreateEvalDatasetInput, signal?: AbortSignal): Promise<EvalDatasetCreateDoc> {
    const base = this.delegateFor(agent);
    if (base) {
      if (base.createEvalDataset) return base.createEvalDataset(agent, input, signal);
      throw new HubError('Creating datasets is not available on this hub yet.', 501, 'not_implemented');
    }
    if (this.seed.createEvalDataset) return this.seed.createEvalDataset(agent, input, signal);
    throw new HubError('Creating datasets is not available on this hub yet.', 501, 'not_implemented');
  }

  async addEvalDatasetCase(
    agent: string,
    datasetId: string,
    input: AddEvalDatasetCaseInput,
    signal?: AbortSignal,
  ): Promise<EvalDatasetAddCaseDoc> {
    const base = this.delegateFor(agent);
    if (base) {
      if (base.addEvalDatasetCase) return base.addEvalDatasetCase(agent, datasetId, input, signal);
      throw new HubError('Adding dataset cases is not available on this hub yet.', 501, 'not_implemented');
    }
    if (this.seed.addEvalDatasetCase) return this.seed.addEvalDatasetCase(agent, datasetId, input, signal);
    throw new HubError('Adding dataset cases is not available on this hub yet.', 501, 'not_implemented');
  }

  async removeEvalDatasetCase(
    agent: string,
    datasetId: string,
    caseId: string,
    signal?: AbortSignal,
  ): Promise<EvalDatasetRemoveCaseDoc> {
    const base = this.delegateFor(agent);
    if (base) {
      if (base.removeEvalDatasetCase) return base.removeEvalDatasetCase(agent, datasetId, caseId, signal);
      throw new HubError('Removing dataset cases is not available on this hub yet.', 501, 'not_implemented');
    }
    if (this.seed.removeEvalDatasetCase) return this.seed.removeEvalDatasetCase(agent, datasetId, caseId, signal);
    throw new HubError('Removing dataset cases is not available on this hub yet.', 501, 'not_implemented');
  }

  async saveEvalExperiment(agent: string, input: EvalExperimentInput, signal?: AbortSignal): Promise<EvalExperimentRecord> {
    const base = this.delegateFor(agent);
    if (base) {
      if (base.saveEvalExperiment) return base.saveEvalExperiment(agent, input, signal);
      throw new HubError('Saving experiments is not available on this hub yet.', 501, 'not_implemented');
    }
    if (this.seed.saveEvalExperiment) return this.seed.saveEvalExperiment(agent, input, signal);
    throw new HubError('Saving experiments is not available on this hub yet.', 501, 'not_implemented');
  }

  async updateEvalExperiment(agent: string, experimentId: string, input: EvalExperimentUpdateInput, signal?: AbortSignal): Promise<EvalExperimentRecord> {
    const base = this.delegateFor(agent);
    if (base) {
      if (base.updateEvalExperiment) return base.updateEvalExperiment(agent, experimentId, input, signal);
      throw new HubError('Updating experiments is not available on this hub yet.', 501, 'not_implemented');
    }
    if (this.seed.updateEvalExperiment) return this.seed.updateEvalExperiment(agent, experimentId, input, signal);
    throw new HubError('Updating experiments is not available on this hub yet.', 501, 'not_implemented');
  }

  async deleteEvalExperiment(agent: string, experimentId: string, signal?: AbortSignal): Promise<EvalExperimentDeleteDoc> {
    const base = this.delegateFor(agent);
    if (base) {
      if (base.deleteEvalExperiment) return base.deleteEvalExperiment(agent, experimentId, signal);
      throw new HubError('Deleting experiments is not available on this hub yet.', 501, 'not_implemented');
    }
    if (this.seed.deleteEvalExperiment) return this.seed.deleteEvalExperiment(agent, experimentId, signal);
    throw new HubError('Deleting experiments is not available on this hub yet.', 501, 'not_implemented');
  }
  // ─── end saved experiments ───

  async listExtensions(signal?: AbortSignal): Promise<ExtensionListDoc> {
    if (this.seed.listExtensions) return this.seed.listExtensions(signal);
    if (this.hybridBase) return this.hybridBase.listExtensions(signal);
    return { schema: 'extension-list/v1', extensions: [], conflicts: [], incompatible: [] };
  }

  async getExtensionStatus(extension: string, query?: ExtensionStatusQuery, signal?: AbortSignal): Promise<ExtensionStatusDoc> {
    if (this.seed.getExtensionStatus) return this.seed.getExtensionStatus(extension, query, signal);
    if (this.hybridBase) return this.hybridBase.getExtensionStatus(extension, query, signal);
    return { schema: 'extension-status/v1', extension, items: [], notes: [] };
  }

  async listExtensionBindings(extension: string, query?: ExtensionBindingsQuery, signal?: AbortSignal): Promise<ExtensionBindingsDoc> {
    if (this.seed.listExtensionBindings) return this.seed.listExtensionBindings(extension, query, signal);
    if (this.hybridBase) return this.hybridBase.listExtensionBindings(extension, query, signal);
    return { schema: 'extension-bindings/v1', extension, applies_to: 'all', bindings: [], notes: [] };
  }

  async getExtensionSettings(extension: string, query?: ExtensionSettingsQuery, signal?: AbortSignal): Promise<ExtensionSettingsDoc> {
    if (this.seed.getExtensionSettings) return this.seed.getExtensionSettings(extension, query, signal);
    if (this.hybridBase) return this.hybridBase.getExtensionSettings(extension, query, signal);
    return { schema: 'extension-settings/v1', extension, settings: [], notes: [] };
  }

  async putExtensionSetting(extension: string, write: ExtensionSettingWrite, signal?: AbortSignal): Promise<ExtensionSettingsDoc> {
    if (this.seed.putExtensionSetting) return this.seed.putExtensionSetting(extension, write, signal);
    if (this.hybridBase) return this.hybridBase.putExtensionSetting(extension, write, signal);
    return this.getExtensionSettings(extension, undefined, signal);
  }

  async listAgentTabs(agent: string, query?: TabQuery, signal?: AbortSignal): Promise<AgentTabsDoc> {
    const base = this.delegateFor(agent);
    if (base) return base.listAgentTabs(agent, query, signal);
    if (this.seed.listAgentTabs) return this.seed.listAgentTabs(agent, query, signal);
    // No sample extension serves the fleet's agents, so every agent keeps ACC's own tabs.
    return { schema: 'agent-tabs/v1', agent, serving: null, replaced: [], tabs: [], notes: [] };
  }

  async startAgentTab(agent: string, extension: string, tab: string, query?: TabQuery, signal?: AbortSignal): Promise<TabStartDoc> {
    const base = this.delegateFor(agent);
    if (base) return base.startAgentTab(agent, extension, tab, query, signal);
    if (this.seed.startAgentTab) return this.seed.startAgentTab(agent, extension, tab, query, signal);
    throw new HubError(`agents-cli hub tabs start ${extension}/${tab}: agent ${agent} has no such tab`, 502, 'command_failed');
  }

  async listAgentActions(agent: string, query?: AgentActionQuery, signal?: AbortSignal): Promise<AgentActionsDoc> {
    const base = this.delegateFor(agent);
    if (base) return base.listAgentActions(agent, query, signal);
    if (this.seed.listAgentActions) return this.seed.listAgentActions(agent, query, signal);
    // The samples have no extension that offers actions.
    return { schema: 'agent-actions/v1', agent, actions: [], notes: [] };
  }

  async runAgentAction(
    agent: string,
    action: string,
    params?: Record<string, string>,
    query?: AgentActionQuery,
    signal?: AbortSignal,
    options?: { confirmed?: boolean },
  ): Promise<AgentActionResult> {
    const base = this.delegateFor(agent);
    if (base) return base.runAgentAction(agent, action, params, query, signal, options);
    if (this.seed.runAgentAction) return this.seed.runAgentAction(agent, action, params, query, signal, options);
    throw new HubError(`agents-cli hub actions run ${action}: agent ${agent} offers no such action`, 400, 'unknown_action');
  }

  async listAgentPanels(agent: string, query?: AgentPanelQuery, signal?: AbortSignal): Promise<AgentPanelsDoc> {
    const base = this.delegateFor(agent);
    if (base) return base.listAgentPanels(agent, query, signal);
    if (this.seed.listAgentPanels) return this.seed.listAgentPanels(agent, query, signal);
    // The samples have no extension that lists panels.
    return { schema: 'agent-panels/v1', agent, extension: null, panels: [], panel: null, notes: [] };
  }

  async getAgentPanel(agent: string, panelId: string, query?: AgentPanelQuery, signal?: AbortSignal): Promise<AgentPanelsDoc> {
    const base = this.delegateFor(agent);
    if (base) return base.getAgentPanel(agent, panelId, query, signal);
    if (this.seed.getAgentPanel) return this.seed.getAgentPanel(agent, panelId, query, signal);
    return { schema: 'agent-panels/v1', agent, extension: null, panels: [], panel: null, notes: [`Agent ${agent} has no panel ${panelId}.`] };
  }

  async listExtensionPanels(extension: string, signal?: AbortSignal): Promise<ExtensionPanelsDoc> {
    if (this.seed.listExtensionPanels) return this.seed.listExtensionPanels(extension, signal);
    if (this.hybridBase) return this.hybridBase.listExtensionPanels(extension, signal);
    return { schema: 'extension-panels/v1', extension, panels: [], panel: null, notes: [] };
  }

  async getExtensionPanel(
    extension: string,
    panelId: string,
    signal?: AbortSignal,
    options?: { refresh?: boolean },
  ): Promise<ExtensionPanelsDoc> {
    if (this.seed.getExtensionPanel) return this.seed.getExtensionPanel(extension, panelId, signal, options);
    if (this.hybridBase) return this.hybridBase.getExtensionPanel(extension, panelId, signal, options);
    return { schema: 'extension-panels/v1', extension, panels: [], panel: null, notes: [`Extension ${extension} has no page ${panelId}.`] };
  }

  async listExtensionActions(extension: string, signal?: AbortSignal): Promise<AgentActionsDoc> {
    if (this.seed.listExtensionActions) return this.seed.listExtensionActions(extension, signal);
    if (this.hybridBase) return this.hybridBase.listExtensionActions(extension, signal);
    return { schema: 'agent-actions/v1', agent: '', actions: [], notes: [] };
  }

  async runExtensionAction(
    extension: string,
    action: string,
    params?: Record<string, string>,
    signal?: AbortSignal,
    options?: { confirmed?: boolean },
  ): Promise<AgentActionResult> {
    if (this.seed.runExtensionAction) return this.seed.runExtensionAction(extension, action, params, signal, options);
    if (this.hybridBase) return this.hybridBase.runExtensionAction(extension, action, params, signal, options);
    throw new HubError(`agents-cli hub actions run ${action}: extension ${extension} offers no such action`, 400, 'unknown_action');
  }

  async getMetrics(window: MetricsWindow, options?: { refresh?: boolean }, signal?: AbortSignal): Promise<MetricsDoc> {
    if (this.seed.getMetrics) return this.seed.getMetrics(window, options, signal);
    if (this.hybridBase) return this.hybridBase.getMetrics(window, options, signal);
    // The samples have no extension that measures anything.
    return { schema: 'metrics/v1', window, metrics: [], rows: [], notes: [] };
  }

  async getFleetMetrics(query?: FleetMetricsQuery, signal?: AbortSignal): Promise<FleetMetricsDoc> {
    if (this.seed.getFleetMetrics) return this.seed.getFleetMetrics(query, signal);
    if (this.hybridBase) return this.hybridBase.getFleetMetrics(query, signal);
    const range: FleetMetricsRange = query?.range && query.range in METRICS_WINDOWS ? query.range : '7d';
    const win = METRICS_WINDOWS[range];
    return {
      schema: 'fleet-metrics/v1',
      range,
      start: new Date(EMPTY_METRICS_END_MS - win.spanSeconds * 1000).toISOString(),
      end: new Date(EMPTY_METRICS_END_MS).toISOString(),
      metrics: [],
      agents: [],
      notes: [],
    };
  }

  async listSignals(query?: SignalsQuery, signal?: AbortSignal): Promise<SignalsDoc> {
    if (this.seed.listSignals) return this.seed.listSignals(query, signal);
    if (this.hybridBase) return this.hybridBase.listSignals(query, signal);
    return { schema: 'signals/v1', signals: [], sources: [], notes: [] };
  }

  async getSignalDetail(query: SignalDetailQuery, signal?: AbortSignal): Promise<SignalDetailDoc> {
    if (this.seed.getSignalDetail) return this.seed.getSignalDetail(query, signal);
    if (this.hybridBase?.getSignalDetail) return this.hybridBase.getSignalDetail(query, signal);
    return { schema: 'signal-detail/v1', signal_id: query.id, vulnerabilities: [], notes: [] };
  }

  async setSignalState(signalId: string, body: SignalStateUpdate, signal?: AbortSignal): Promise<SignalsDoc> {
    if (this.seed.setSignalState) return this.seed.setSignalState(signalId, body, signal);
    if (this.hybridBase) return this.hybridBase.setSignalState(signalId, body, signal);
    return { schema: 'signals/v1', signals: [], sources: [], notes: [] };
  }

  async listSources(query?: SourcesQuery, signal?: AbortSignal): Promise<SourceStatusDoc> {
    if (this.seed.listSources) return this.seed.listSources(query, signal);
    if (this.hybridBase) return this.hybridBase.listSources(query, signal);
    return { schema: 'source-status/v1', project: query?.project ?? null, sources: [], notes: [] };
  }

  async getSourceCatalog(source: string, query?: SourceCatalogQuery, signal?: AbortSignal): Promise<SourceCatalogDoc> {
    if (this.seed.getSourceCatalog) return this.seed.getSourceCatalog(source, query, signal);
    if (this.hybridBase) return this.hybridBase.getSourceCatalog(source, query, signal);
    return { schema: 'source-catalog/v1', source, measures: [], cached_at: null, notes: [] };
  }

  async querySource(source: string, query?: SourceQueryParams, signal?: AbortSignal): Promise<SourceQueryDoc> {
    if (this.seed.querySource) return this.seed.querySource(source, query, signal);
    if (this.hybridBase) return this.hybridBase.querySource(source, query, signal);
    const range: FleetMetricsRange = query?.range && query.range in METRICS_WINDOWS ? query.range : '7d';
    const win = METRICS_WINDOWS[range];
    return {
      schema: 'source-query/v1',
      source,
      range,
      start: new Date(EMPTY_METRICS_END_MS - win.spanSeconds * 1000).toISOString(),
      end: new Date(EMPTY_METRICS_END_MS).toISOString(),
      ...(query?.group_by && query.group_by !== 'none' ? { group_by: query.group_by } : {}),
      measures: [],
      notes: [],
    };
  }

  private ownsRuntime(target: RuntimeTarget): boolean {
    return this.owns(runtimeTargetOf(target).agent);
  }

  runtime(target: RuntimeTarget): RuntimeClient {
    const base = this.delegateFor(runtimeTargetOf(target).agent);
    if (base) return base.runtime(target);
    return this.seed.runtime?.(target) ?? unavailableRuntime(target);
  }

  listApps(target: RuntimeTarget, signal?: AbortSignal): Promise<string[]> {
    if (this.hybridBase && !this.ownsRuntime(target)) return this.hybridBase.listApps(target, signal);
    return listRuntimeApps(this.runtime(target), signal);
  }

  listRuntimeApps(target: RuntimeTarget, signal?: AbortSignal): Promise<string[]> {
    return this.listApps(target, signal);
  }

  listSessions(target: RuntimeTarget, app: string, signal?: AbortSignal): Promise<AdkSession[]> {
    if (this.hybridBase && !this.ownsRuntime(target)) return this.hybridBase.listSessions(target, app, signal);
    return listRuntimeSessions(this.runtime(target), app, signal);
  }

  getRuntimeSession(target: RuntimeTarget, app: string, id: string, signal?: AbortSignal): Promise<AdkSession> {
    if (this.hybridBase && !this.ownsRuntime(target)) return this.hybridBase.getRuntimeSession(target, app, id, signal);
    return getRuntimeSession(this.runtime(target), app, id, signal);
  }

  runSse(target: RuntimeTarget, app: string, body: RuntimeRunRequest, signal?: AbortSignal): AsyncIterable<AdkEvent> {
    if (this.hybridBase && !this.ownsRuntime(target)) return this.hybridBase.runSse(target, app, body, signal);
    return runRuntimeSse(this.runtime(target), app, body, signal);
  }

  getDebugTrace(target: RuntimeTarget, eventId: string, signal?: AbortSignal): Promise<Record<string, unknown>> {
    if (this.hybridBase && !this.ownsRuntime(target)) return this.hybridBase.getDebugTrace(target, eventId, signal);
    return getRuntimeDebugTrace(this.runtime(target), eventId, signal);
  }

  getAppInfo(target: RuntimeTarget, app: string, signal?: AbortSignal): Promise<AppInfo> {
    if (this.hybridBase && !this.ownsRuntime(target)) return this.hybridBase.getAppInfo(target, app, signal);
    return getRuntimeAppInfo(this.runtime(target), app, signal);
  }

  getAgentCard(target: RuntimeTarget, app: string, signal?: AbortSignal): Promise<A2aAgentCard | null> {
    if (this.hybridBase && !this.ownsRuntime(target)) return this.hybridBase.getAgentCard(target, app, signal);
    return getRuntimeAgentCard(this.runtime(target), app, signal);
  }

  async startDeploy(agent: string, options?: StartDeployOptions, signal?: AbortSignal): Promise<JobStarted> {
    const base = this.delegateFor(agent);
    if (base) return base.startDeploy(agent, options, signal);
    if (this.seed.startDeploy) return this.seed.startDeploy(agent, options, signal);
    signal?.throwIfAborted();
    return { job_id: `deploy-${agent}-${++this.jobCount}` };
  }

  async startActionJob(agent: string, action: string, body?: StartActionJobBody, query?: AgentActionQuery, signal?: AbortSignal): Promise<JobStarted> {
    const base = this.delegateFor(agent);
    if (base) return base.startActionJob(agent, action, body, query, signal);
    if (this.seed.startActionJob) return this.seed.startActionJob(agent, action, body, query, signal);
    throw new HubError(`agents-cli hub actions run ${action}: agent ${agent} offers no such action`, 400, 'unknown_action');
  }

  async startEvalRun(agent: string, options?: StartEvalRunOptions, signal?: AbortSignal): Promise<JobStarted> {
    const base = this.delegateFor(agent);
    if (base) return base.startEvalRun(agent, options, signal);
    if (this.seed.startEvalRun) return this.seed.startEvalRun(agent, options, signal);
    signal?.throwIfAborted();
    return { job_id: `eval-${agent}-${++this.jobCount}` };
  }

  async listEvalMetrics(signal?: AbortSignal, agent?: string): Promise<EvalMetricListDoc> {
    if (this.seed.listEvalMetrics) return this.seed.listEvalMetrics(signal, agent);
    if (this.hybridBase) return this.hybridBase.listEvalMetrics(signal, agent);
    return { schema: 'eval-metric-list/v1', metrics: [] };
  }

  streamJobEvents(id: string, offset = 0, signal?: AbortSignal): AsyncIterable<JobEvent> {
    const seeded = this.seed.streamJobEvents?.(id, offset, signal);
    if (seeded) return seeded;
    if (this.hybridBase) return this.hybridBase.streamJobEvents(id, offset, signal);
    return {
      [Symbol.asyncIterator]: () => ({
        next: async () => {
          signal?.throwIfAborted();
          return { done: true as const, value: undefined };
        },
      }),
    };
  }

  async cancelJob(id: string, signal?: AbortSignal): Promise<JobCancelled> {
    const seeded = await this.seed.cancelJob?.(id, signal);
    if (seeded) return seeded;
    if (this.hybridBase) return this.hybridBase.cancelJob(id, signal);
    return { job_id: id, state: 'cancelled' };
  }
}

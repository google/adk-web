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

// The transport seam between ACC views and the agents-cli hub. Views code against `HubClient`; which transport
// answers (fixtures or HTTP) is picked once by `createHubClient()` in config.ts. See README.md.
import type { AdkEvent, AdkSession } from './adkTypes.ts';
import type { RuntimeClient, RuntimeTarget } from './runtime.ts';
import type {
  A2aAgentCard,
  AgentActionQuery,
  AgentActionResult,
  AgentActionsDoc,
  AgentGraphDoc,
  AgentGraphQuery,
  AgentPanelQuery,
  AgentPanelsDoc,
  ExtensionPanelsDoc,
  StartActionJobBody,
  AppInfo,
  AgentRow,
  AgentTabsDoc,
  AgentsList,
  DeploymentMetricsDoc,
  EvalDatasetDoc,
  EvalDatasetListDoc,
  EvalMetricListDoc,
  EvalRunDoc,
  EvalTrajectoryDoc,
  EvalAnnotateDoc,
  EvalLabelInput,
  EvalLabelsListDoc,
  EvalLabelsQuery,
  EvalRunListDoc,
  EvalExperimentInput,
  EvalExperimentListDoc,
  EvalExperimentDeleteDoc,
  EvalExperimentRecord,
  EvalExperimentUpdateInput,
  CreateEvalDatasetInput,
  EvalDatasetCreateDoc,
  AddEvalDatasetCaseInput,
  EvalDatasetAddCaseDoc,
  EvalDatasetRemoveCaseDoc,
  EvalRunSummaryDoc,
  ExtensionBindingsDoc,
  ExtensionBindingsQuery,
  ExtensionListDoc,
  ExtensionSettingsDoc,
  ExtensionSettingsQuery,
  ExtensionSettingWrite,
  ExtensionStatusDoc,
  ExtensionStatusQuery,
  FleetMetricsDoc,
  FleetMetricsQuery,
  HubInfo,
  HubProjects,
  HubSession,
  JobCancelled,
  JobEvent,
  JobStarted,
  LiveQuery,
  LiveSocket,
  LogsDoc,
  LogsListQuery,
  MetricsDoc,
  MetricsWindow,
  ReadQuery,
  SignalDetailDoc,
  SignalDetailQuery,
  SignalsDoc,
  SignalsQuery,
  SignalStateUpdate,
  SourceCatalogDoc,
  SourceCatalogQuery,
  SourceQueryDoc,
  SourceQueryParams,
  SourcesQuery,
  SourceStatusDoc,
  StartDeployOptions,
  StartEvalRunOptions,
  TabQuery,
  TabStartDoc,
  RevisionsDoc,
  RuntimeRunRequest,
  SecurityIncidentsDoc,
  StarterPromptsDoc,
  TraceListDoc,
  TraceSeriesDoc,
  TraceOutlineDoc,
  TraceStepsDoc,
  TracesListQuery,
  TrajectoryDoc,
} from './types.ts';

export type HubTransport = 'fixture' | 'http';

/** Options for `HubClient.listAgents()`. */
export interface ListAgentsOptions {
  /** When true, includes the project's other (non-agent-like) services (`GET /api/v1/agents?all=1`). */
  all?: boolean;
  /** When false, leaves out the extension rows (`?extensions=0`): faster, for a first paint before the full list. */
  extensions?: boolean;
  /** Agents found in every location that no record lists (`?unlisted=1`): the unregistered agents, read after the list. */
  unlisted?: boolean;
  /** When true, attaches each managed agent's canonical `lifecycle` block (`?lifecycle=1`). */
  lifecycle?: boolean;
  /** When true, bypasses the hub's server-side cache (`?refresh=1`). */
  refresh?: boolean;
  /**
   * Told every row known so far as each source finishes (`?stream=1`, agents-list-events/v1), before the final list
   * resolves. A hub that answers with one JSON document (an older hub, a cache hit) never calls it.
   */
  onRows?: (rows: AgentRow[], event: AgentsListRowsEvent) => void;
  signal?: AbortSignal;
}

/** One `rows` line of `GET /api/v1/agents?stream=1` (agents-list-events/v1), without its rows. */
interface AgentsListRowsEvent {
  /** `local`, `registry`, `status`, `cloud_run` or `extension:<name>`; new sources may appear. */
  source: string;
  status: 'ok' | 'error';
  /** The notes this source added; the final list carries every note. */
  notes: string[];
}

/** Progress metadata on one `signals` line of `GET /api/v1/signals?stream=1`. */
export interface SignalsStreamProgress {
  source: string;
  pending: number;
  attentionPending: number;
}

/** Optional streaming callbacks for `HubClient.listSignals()`. */
export interface ListSignalsOptions {
  /**
   * Told the cumulative `signals/v1` document as each producer finishes (`?stream=1`), before the final document
   * resolves. A hub that answers with one JSON document (a cache hit or older hub) never calls it.
   */
  onSignals?: (doc: SignalsDoc, progress: SignalsStreamProgress) => void;
}

export interface SetProjectsInput {
  projects?: string[];
  pinnedProjects?: string[];
}

export interface HubClient {
  readonly transport: HubTransport;
  /** True on transports that stream `GET /api/v1/signals?stream=1` as NDJSON. */
  readonly supportsSignalsStream?: boolean;
  /** `GET /api/v1/info`: the handshake, from `agents-cli info --json`. */
  getInfo(signal?: AbortSignal): Promise<HubInfo>;
  /** `GET /api/v1/agents`: every agent row the viewer can see (`all: true` includes other services). */
  listAgents(options?: ListAgentsOptions | AbortSignal, signal?: AbortSignal): Promise<AgentsList>;
  /** `GET /api/v1/session`: where ACC runs, who it reads as, and whether the host allows cloud writes. `refresh` skips the hub's 30 s cache (`?refresh=1`). */
  getSession(signal?: AbortSignal, options?: { refresh?: boolean }): Promise<HubSession>;
  /** `GET /api/v1/agents/search?q=`: agents in ACC that match (Agent Registry search), plus local repos by name. */
  searchAgents(query: string, signal?: AbortSignal): Promise<AgentsList>;
  /** `GET /api/v1/projects?query=`: the Google Cloud projects the person can choose, hub.yaml's first. */
  listProjects(query: string, signal?: AbortSignal): Promise<HubProjects>;
  /** `PUT /api/v1/settings/project`: makes `project` the one ACC reads (first in hub.yaml), and answers the session. */
  setProject(project: string, signal?: AbortSignal): Promise<HubSession>;
  /** `PUT /api/v1/settings/projects`: sets active and/or pinned projects in hub.yaml, and answers the session. */
  setProjects(input: SetProjectsInput, signal?: AbortSignal): Promise<HubSession>;
  /** `PUT /api/v1/settings/onboarding`: records onboarding completion on disk (local hub only). */
  setOnboarding(signal?: AbortSignal): Promise<void>;
  /** `DELETE /api/v1/settings/onboarding`: clears the on-disk onboarding marker (local hub only). */
  clearOnboarding(signal?: AbortSignal): Promise<void>;

  // Reads over agents-cli commands (route table rows 6 to 11; rows 4 and 5, facts and graph, are gone). Each answers
  // the command's `--json` output.
  /** `GET /api/v1/agents/{agent}/revisions` (`agents-cli deployments revisions`). */
  listRevisions(agent: string, query?: ReadQuery, signal?: AbortSignal): Promise<RevisionsDoc>;
  /** `GET /api/v1/agents/{agent}/graph`: canonical framework-agnostic topology (`agent-graph/v1`). */
  getAgentGraph(agent: string, query?: AgentGraphQuery, signal?: AbortSignal): Promise<AgentGraphDoc>;
  /** `GET /api/v1/agents/{agent}/traces` (`agents-cli deployments traces`). */
  listTraces(agent: string, query?: TracesListQuery, signal?: AbortSignal): Promise<TraceListDoc>;
  /** `GET /api/v1/agents/{agent}/traces/series` (`agents-cli deployments trace-series`): turns per time bucket. */
  getTraceSeries(agent: string, query?: ReadQuery, signal?: AbortSignal): Promise<TraceSeriesDoc>;
  /** `GET /api/v1/agents/{agent}/traces/{id}` (`agents-cli deployments trace`): the ATIF document. */
  getTrace(agent: string, id: string, query?: ReadQuery, signal?: AbortSignal): Promise<TrajectoryDoc>;
  /** `GET /api/v1/agents/{agent}/traces/{id}/outline` (`deployments trace --outline`): every step with light fields only. A hub without the route answers 404 or 400. */
  getTraceOutline(agent: string, id: string, query?: ReadQuery, signal?: AbortSignal): Promise<TraceOutlineDoc>;
  /** `GET /api/v1/agents/{agent}/traces/{id}/steps/{first}-{last}` (`deployments trace --steps`): the full steps of up to 100 step ids. */
  getTraceSteps(agent: string, id: string, first: number, last: number, query?: ReadQuery, signal?: AbortSignal): Promise<TraceStepsDoc>;
  /** `GET /api/v1/agents/{agent}/logs` (`agents-cli deployments logs`). */
  listLogs(agent: string, query?: LogsListQuery, signal?: AbortSignal): Promise<LogsDoc>;
  /**
   * The agent's open security incidents in `query.env` (`security-incidents/v1`). No hub route reads a source yet
   * so the HTTP and fixture clients answer `reported: false` without a call; the sample fleet lists its own.
   */
  listSecurityIncidents(agent: string, query?: ReadQuery, signal?: AbortSignal): Promise<SecurityIncidentsDoc>;
  /** `GET /api/v1/agents/{agent}/metrics` (`agents-cli deployments metrics`): Cloud Monitoring series and scorecards. */
  getAgentMetrics(agent: string, query?: ReadQuery, signal?: AbortSignal): Promise<DeploymentMetricsDoc>;
  /**
   * Example prompts for the agent's Playground (`starter-prompts/v1`). No hub route reads a source yet, so the
   * HTTP and fixture clients answer `reported: false` without a call; the sample fleet lists each agent's own asks.
   */
  listStarterPrompts(agent: string, signal?: AbortSignal): Promise<StarterPromptsDoc>;
  /** `GET /api/v1/agents/{agent}/evals/datasets` (`agents-cli eval dataset list`). */
  listEvalDatasets(agent: string, signal?: AbortSignal): Promise<EvalDatasetListDoc>;
  /** `GET /api/v1/agents/{agent}/evals/datasets/{id}` (`agents-cli eval dataset show`). */
  getEvalDataset(agent: string, id: string, signal?: AbortSignal): Promise<EvalDatasetDoc>;
  /** `POST /api/v1/agents/{agent}/evals/datasets` (`agents-cli eval dataset create`, local hub only). */
  createEvalDataset?(agent: string, input: CreateEvalDatasetInput, signal?: AbortSignal): Promise<EvalDatasetCreateDoc>;
  /** `POST /api/v1/agents/{agent}/evals/datasets/{id}/cases` (`agents-cli eval dataset add-case`, local hub only). */
  addEvalDatasetCase?(agent: string, datasetId: string, input: AddEvalDatasetCaseInput, signal?: AbortSignal): Promise<EvalDatasetAddCaseDoc>;
  /** `DELETE /api/v1/agents/{agent}/evals/datasets/{id}/cases/{caseId}` (`agents-cli eval dataset remove-case`, local hub only). */
  removeEvalDatasetCase?(agent: string, datasetId: string, caseId: string, signal?: AbortSignal): Promise<EvalDatasetRemoveCaseDoc>;
  /** `GET /api/v1/agents/{agent}/evals/runs` (`agents-cli eval runs list`). */
  listEvalRuns(agent: string, query?: ReadQuery, signal?: AbortSignal): Promise<EvalRunListDoc>;
  /** `GET /api/v1/evals/summary?agent=A&agent=B` (`agents-cli eval runs summary`): `listEvalRuns` for many agents in one read. */
  summarizeEvalRuns(agents: readonly string[], signal?: AbortSignal): Promise<EvalRunSummaryDoc>;
  /** `GET /api/v1/agents/{agent}/evals/runs/{id}` (`agents-cli eval runs show`). */
  getEvalRun(agent: string, runId: string, query?: ReadQuery, signal?: AbortSignal): Promise<EvalRunDoc>;
  /** `GET /api/v1/agents/{agent}/evals/runs/{id}/trajectories/{trajectory_id}` (`agents-cli eval runs trajectory`): one case's ATIF. */
  getEvalTrajectory(agent: string, runId: string, trajectoryId: string, query?: ReadQuery, signal?: AbortSignal): Promise<EvalTrajectoryDoc>;
  /** `GET /api/v1/agents/{agent}/evals/runs/{id}/labels` (`agents-cli eval labels list`): human and external trajectory labels. */
  listEvalLabels?(agent: string, runId: string, query?: EvalLabelsQuery, signal?: AbortSignal): Promise<EvalLabelsListDoc>;
  /** Whether this client can append a human trajectory label for `agent` (sample agents, or writable local hub). */
  canCreateEvalLabel?(agent: string): boolean;
  /** `POST /api/v1/agents/{agent}/evals/runs/{id}/labels` (`agents-cli eval annotate`, local hub only). */
  createEvalLabel?(agent: string, runId: string, input: EvalLabelInput, signal?: AbortSignal): Promise<EvalAnnotateDoc>;

  // ─── Saved experiments ───
  /** `GET /api/v1/agents/{agent}/evals/experiments` (`agents-cli eval experiment list`, eval-runs spec section 8). */
  listEvalExperiments(agent: string, signal?: AbortSignal): Promise<EvalExperimentListDoc>;
  /** `GET /api/v1/agents/{agent}/evals/experiments/{experiment_id}` (`agents-cli eval experiment show`). */
  getEvalExperiment?(agent: string, experimentId: string, signal?: AbortSignal): Promise<EvalExperimentRecord>;
  /** Whether this client can persist a saved experiment for `agent` (sample agents, or writable local hub). */
  canSaveEvalExperiment?(agent: string): boolean;
  /** `POST /api/v1/agents/{agent}/evals/experiments` (`agents-cli eval experiment save`, local hub only). */
  saveEvalExperiment?(agent: string, input: EvalExperimentInput, signal?: AbortSignal): Promise<EvalExperimentRecord>;
  /** `PATCH /api/v1/agents/{agent}/evals/experiments/{experiment_id}` (`agents-cli eval experiment update`, local hub only). */
  updateEvalExperiment?(agent: string, experimentId: string, input: EvalExperimentUpdateInput, signal?: AbortSignal): Promise<EvalExperimentRecord>;
  /** `DELETE /api/v1/agents/{agent}/evals/experiments/{experiment_id}` (`agents-cli eval experiment delete`, local hub only). Never deletes Run Bundles. */
  deleteEvalExperiment?(agent: string, experimentId: string, signal?: AbortSignal): Promise<EvalExperimentDeleteDoc>;
  // ─── end saved experiments ───

  /** `GET /api/v1/extensions` (`agents-cli extension list`). */
  listExtensions(signal?: AbortSignal): Promise<ExtensionListDoc>;
  /** `GET /api/v1/extensions/{extension}/status` (`hub.<ext>.status`): cached popup status. */
  getExtensionStatus(extension: string, query?: ExtensionStatusQuery, signal?: AbortSignal): Promise<ExtensionStatusDoc>;
  /** `GET /api/v1/extensions/{extension}/bindings` (`hub.<ext>.bindings`): shape and bound agents. */
  listExtensionBindings(extension: string, query?: ExtensionBindingsQuery, signal?: AbortSignal): Promise<ExtensionBindingsDoc>;
  /** `GET /api/v1/extensions/{extension}/settings` (`agents-cli extension config list`). */
  getExtensionSettings(extension: string, query?: ExtensionSettingsQuery, signal?: AbortSignal): Promise<ExtensionSettingsDoc>;
  /** `PUT /api/v1/extensions/{extension}/settings` (`agents-cli extension config set`). */
  putExtensionSetting(extension: string, write: ExtensionSettingWrite, signal?: AbortSignal): Promise<ExtensionSettingsDoc>;
  /** `GET /api/v1/agents/{agent}/tabs` (`agents-cli hub tabs`): extension tabs with `replaces` resolved. */
  listAgentTabs(agent: string, query?: TabQuery, signal?: AbortSignal): Promise<AgentTabsDoc>;
  /** `POST /api/v1/agents/{agent}/tabs/{extension}/{tab}/start` (`agents-cli hub tabs start`). Local only. */
  startAgentTab(agent: string, extension: string, tab: string, query?: TabQuery, signal?: AbortSignal): Promise<TabStartDoc>;
  /** `GET /api/v1/agents/{agent}/actions` (`agents-cli hub actions`): what the extensions let this person do to the row now. */
  listAgentActions(agent: string, query?: AgentActionQuery, signal?: AbortSignal): Promise<AgentActionsDoc>;
  /**
   * `POST /api/v1/agents/{agent}/actions/{action}` (`agents-cli hub actions run`). The route never asks, so the caller
   * confirms a destructive action first and passes `confirmed`, which the team instance requires. On `remote` it runs only
   * for the extensions the session's `capabilities.extension_actions` names. A refusal or failure is a `HubError`.
   */
  runAgentAction(
    agent: string,
    action: string,
    params?: Record<string, string>,
    query?: AgentActionQuery,
    signal?: AbortSignal,
    options?: { confirmed?: boolean },
  ): Promise<AgentActionResult>;

  /** `GET /api/v1/agents/{agent}/panels` (`agents-cli hub panels`): the read pages the row's extension lists. */
  listAgentPanels(agent: string, query?: AgentPanelQuery, signal?: AbortSignal): Promise<AgentPanelsDoc>;
  /** `GET /api/v1/agents/{agent}/panels/{panel_id}`: one panel's body, as blocks ACC draws. */
  getAgentPanel(agent: string, panelId: string, query?: AgentPanelQuery, signal?: AbortSignal): Promise<AgentPanelsDoc>;
  /** `GET /api/v1/extensions/{extension}/panels` (route 19x): the extension's own pages, with no agent behind them. */
  listExtensionPanels(extension: string, signal?: AbortSignal): Promise<ExtensionPanelsDoc>;
  /** `GET /api/v1/extensions/{extension}/panels/{panel_id}` (route 20x): one of those pages' body. */
  getExtensionPanel(
    extension: string,
    panelId: string,
    signal?: AbortSignal,
    options?: { refresh?: boolean },
  ): Promise<ExtensionPanelsDoc>;
  /** `GET /api/v1/extensions/{extension}/actions` (route 17x): local-only extension-scoped actions. */
  listExtensionActions(extension: string, signal?: AbortSignal): Promise<AgentActionsDoc>;
  /** `POST /api/v1/extensions/{extension}/actions/{action}` (route 18x): run one local-only extension-scoped action. */
  runExtensionAction(
    extension: string,
    action: string,
    params?: Record<string, string>,
    signal?: AbortSignal,
    options?: { confirmed?: boolean },
  ): Promise<AgentActionResult>;

  /**
   * `GET /api/v1/metrics?window=` (`agents-cli hub metrics`): every extension's metrics for the window, merged, as the
   * signed-in person. `refresh` reads past the hub's 30 s cache.
   */
  getMetrics(window: MetricsWindow, options?: { refresh?: boolean }, signal?: AbortSignal): Promise<MetricsDoc>;

  /** `GET /api/v1/fleet/metrics` (`agents-cli hub fleet-metrics`, route 26): dictionary-defined fleet rollups and per-agent readings. */
  getFleetMetrics(query?: FleetMetricsQuery, signal?: AbortSignal): Promise<FleetMetricsDoc>;
  /** `GET /api/v1/signals` (`agents-cli hub signals`, route 27): source-agnostic feed of structured attention items. */
  listSignals(query?: SignalsQuery, signal?: AbortSignal, options?: ListSignalsOptions): Promise<SignalsDoc>;
  /** `GET /api/v1/signals/detail` (`agents-cli hub signals show`, route 27b): on-demand vulnerability details for one signal. */
  getSignalDetail?(query: SignalDetailQuery, signal?: AbortSignal): Promise<SignalDetailDoc>;
  /** `POST /api/v1/signals/{id}/state` (`agents-cli hub signals set-state`, route 28): persist signal acknowledgement, snooze or resolution. */
  setSignalState(signalId: string, body: SignalStateUpdate, signal?: AbortSignal): Promise<SignalsDoc>;
  /** `GET /api/v1/sources` (`agents-cli sources status`, route 29): per-source readiness and setup requirements. */
  listSources(query?: SourcesQuery, signal?: AbortSignal): Promise<SourceStatusDoc>;
  /** `GET /api/v1/sources/{source}/catalog` (`agents-cli sources catalog`, route 29b): lazy measure discovery. */
  getSourceCatalog(source: string, query?: SourceCatalogQuery, signal?: AbortSignal): Promise<SourceCatalogDoc>;
  /** `GET /api/v1/sources/{source}/query` (`agents-cli sources query`, route 29c): batched per-source telemetry query. */
  querySource(source: string, query?: SourceQueryParams, signal?: AbortSignal): Promise<SourceQueryDoc>;

  // Runtime passthrough: an agent's runtime API server behind the hub's proxy, local (`'my-agent'`, at
  // /api/v1/agents/{agent}/runtime) or deployed (`{ agent, env }`, at /api/v1/agents/{agent}/envs/{env}/runtime).
  /** Any runtime call: `runtime('a').request('/list-apps')`, `runtime({ agent: 'a', env: 'prod' }).sse('/run_sse', body)`. */
  runtime(target: RuntimeTarget): RuntimeClient;
  /** `GET <runtime>/list-apps`. */
  listApps(target: RuntimeTarget, signal?: AbortSignal): Promise<string[]>;
  /** Alias for `listApps`. */
  listRuntimeApps?(target: RuntimeTarget, signal?: AbortSignal): Promise<string[]>;
  /** `GET <runtime>/apps/{app}/users/{RUNTIME_USER_ID}/sessions`. */
  listSessions(target: RuntimeTarget, app: string, signal?: AbortSignal): Promise<AdkSession[]>;
  /** `GET <runtime>/apps/{app}/users/{RUNTIME_USER_ID}/sessions/{id}`. Not `getSession`, which is the hub's. */
  getRuntimeSession(target: RuntimeTarget, app: string, id: string, signal?: AbortSignal): Promise<AdkSession>;
  /** `POST <runtime>/run_sse`: the turn's events as they stream. Ends when the runtime closes the stream. */
  runSse(target: RuntimeTarget, app: string, body: RuntimeRunRequest, signal?: AbortSignal): AsyncIterable<AdkEvent>;
  /**
   * `WS <runtime>/run_live`: ADK's bidi socket for a Live model, through the hub. Absent on a transport that has no
   * sockets (fixtures). The hub answers `acc.live` and closes with `4000 + status` when it refuses after the upgrade.
   */
  openLive?(target: RuntimeTarget, query: LiveQuery): LiveSocket;
  /** `GET <runtime>/debug/trace/{eventId}`: the live span attributes for one event. */
  getDebugTrace(target: RuntimeTarget, eventId: string, signal?: AbortSignal): Promise<Record<string, unknown>>;
  /** `GET <runtime>/apps/{app}/app-info`: the app's LLM agent tree, from the runtime itself. */
  getAppInfo(target: RuntimeTarget, app: string, signal?: AbortSignal): Promise<AppInfo>;
  /** `GET <runtime>/a2a/{app}/.well-known/agent-card.json`: the app's A2A card, or null when the runtime serves none. */
  getAgentCard(target: RuntimeTarget, app: string, signal?: AbortSignal): Promise<A2aAgentCard | null>;

  // Jobs: long agents-cli actions with a replayable event log.
  /** `POST /api/v1/agents/{agent}/deploy`: start a deploy job for a local agent repo. */
  startDeploy(agent: string, options?: StartDeployOptions, signal?: AbortSignal): Promise<JobStarted>;
  /**
   * `POST /api/v1/agents/{agent}/actions/{action}/jobs` (route 18j): start a job action (`result: job`) on the local hub.
   * `inputs` (what the person typed into a step) reach the job only in its environment. The team instance answers
   * 403 `writes_refused`; a second start while one runs is 409 `job_running` with `details.job_id`.
   */
  startActionJob(agent: string, action: string, body?: StartActionJobBody, query?: AgentActionQuery, signal?: AbortSignal): Promise<JobStarted>;
  /**
   * `POST /api/v1/agents/{agent}/evals/run`: start `agents-cli eval run` as a job in the agent's local repo. A second run
   * of the agent while one runs is `HubError` 409 `job_running` with `details.job_id`; the team instance answers 403
   * `writes_refused`, an agent with no local repo 404 `not_found`.
   */
  startEvalRun(agent: string, options?: StartEvalRunOptions, signal?: AbortSignal): Promise<JobStarted>;
  /** `GET /api/v1/eval/metrics` (`agents-cli eval metric list`, route 12): the metric names `startEvalRun` takes (including an agent's custom config metrics when `agent` is given). */
  listEvalMetrics(signal?: AbortSignal, agent?: string): Promise<EvalMetricListDoc>;
  /** `GET /api/v1/jobs/{id}/events?offset=`: the job's events from line `offset`, until its `job_end` line. */
  streamJobEvents(id: string, offset?: number, signal?: AbortSignal): AsyncIterable<JobEvent>;
  /** `POST /api/v1/jobs/{id}/cancel`. */
  cancelJob(id: string, signal?: AbortSignal): Promise<JobCancelled>;
}

/**
 * A failed hub call. `code` is the route's `error.code`, `runtime_error` for a runtime's own error, or `network` /
 * `bad_response` / `bad_path` from the client itself. `details` holds any other fields of the error body, such as
 * `job_id` on `job_running`.
 */
export class HubError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = 'HubError';
  }
}

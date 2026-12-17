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

// Wire types for the ADK prototype: what `adk web` (google-adk 2.11) and the
// command center mock (adk-web/prototype/mock-cloud) return. Field names follow
// the servers, camelCase for ADK's pydantic models and snake_case for spans.

/** Closed machine-readable state classification for an `agents-list/v1` row, owned by the hub. */
export type AgentRowStateKind =
  | 'serving'
  | 'updating'
  | 'failed'
  | 'missing'
  | 'inactive'
  | 'not-deployed'
  | 'local'
  | 'unlisted'
  | 'unknown';

export const AGENT_ROW_STATE_KINDS: readonly AgentRowStateKind[] = [
  'serving',
  'updating',
  'failed',
  'missing',
  'inactive',
  'not-deployed',
  'local',
  'unlisted',
  'unknown',
];

export interface AdkFunctionCall {
  id?: string;
  name: string;
  args?: Record<string, unknown>;
}

export interface AdkFunctionResponse {
  id?: string;
  name: string;
  response?: unknown;
}

export interface AdkPart {
  text?: string;
  /** A thought summary rather than an answer. */
  thought?: boolean;
  functionCall?: AdkFunctionCall;
  functionResponse?: AdkFunctionResponse;
  inlineData?: { mimeType?: string; data?: string; displayName?: string };
  executableCode?: { code?: string; language?: string };
  codeExecutionResult?: { outcome?: string; output?: string };
}

export interface AdkContent {
  role?: string;
  parts?: AdkPart[];
}

interface AdkUsage {
  promptTokenCount?: number;
  candidatesTokenCount?: number;
  thoughtsTokenCount?: number;
  totalTokenCount?: number;
}

interface AdkEventActions {
  stateDelta?: Record<string, unknown>;
  artifactDelta?: Record<string, number>;
  transferToAgent?: string;
  route?: unknown;
  escalate?: boolean;
  requestedToolConfirmations?: Record<string, unknown>;
}

export interface AdkEvent {
  id: string;
  invocationId?: string;
  author?: string;
  /** Seconds since the epoch. */
  timestamp?: number;
  content?: AdkContent;
  /** Structured or text output emitted by an ADK 2.x workflow node. */
  output?: unknown;
  actions?: AdkEventActions;
  /** A streamed chunk of a reply that a later, complete event replaces. */
  partial?: boolean;
  turnComplete?: boolean;
  errorCode?: string;
  errorMessage?: string;
  usageMetadata?: AdkUsage;
  modelVersion?: string;
  finishReason?: string;
  longRunningToolIds?: string[];
  /** Custom metadata written by ADK plugins and runtimes. */
  customMetadata?: Record<string, unknown>;
  /** ADK 2.x graph/workflow execution path (e.g. `support_router@2/orders_agent@1`). */
  nodeInfo?: { path?: string };
  /**
   * Which thread turn the event belongs to, set by ACC when it differs from `invocationId`: a live session is one
   * invocation, so its turns are cut by message (`LiveThread`). Never sent to or read from a runtime.
   */
  turnKey?: string;
}

export interface AdkSession {
  id: string;
  appName: string;
  userId: string;
  state: Record<string, unknown>;
  events: AdkEvent[];
  /** Seconds since the epoch. */
  lastUpdateTime: number;
  /** The trajectory's `final_metrics`, only the fields it carries. */
  finalMetrics?: { tokens?: number; costUsd?: number };
}

/** One OpenTelemetry span event attached to an `AdkSpan` (e.g., `adk.experimental.prompt_cache.break`). */
interface AdkSpanEvent {
  name: string;
  timestamp?: number;
  attributes?: Record<string, unknown>;
}

/** One OpenTelemetry span from `/debug/trace/session/{id}` on the runtime ApiServer. Ids arrive as strings (see runtimeScope). */
export interface AdkSpan {
  name: string;
  span_id: string;
  trace_id: string;
  parent_span_id: string | null;
  /** Nanoseconds since the epoch. */
  start_time: number;
  end_time: number;
  attributes: Record<string, unknown>;
  events?: AdkSpanEvent[];
}

export interface AdkGraphTool {
  name: string;
  type?: string;
  description?: string;
}

/** A node in an ADK 2.x Workflow graph (`agent-graph/v1` via `toAdkAppGraph`). */
export interface AdkWorkflowGraphNode {
  name: string;
  type?: 'start' | 'function' | 'join' | 'agent' | string;
  description?: string;
  model?: string;
  instruction?: string;
  tools?: AdkGraphTool[];
  sub_agents?: AdkGraphAgent[];
  parameter_binding?: string;
  rerun_on_resume?: boolean;
  wait_for_output?: boolean;
}

/** An edge in an ADK 2.x Workflow graph. */
export interface AdkWorkflowGraphEdge {
  from_node: { name: string; type?: string } | string;
  to_node: { name: string; type?: string } | string;
  route?: string | number | boolean | null;
}

export interface AdkWorkflowGraph {
  nodes: AdkWorkflowGraphNode[];
  edges: AdkWorkflowGraphEdge[];
}

/** An agent node in `AdkAppGraph`. */
export interface AdkGraphAgent {
  name: string;
  type?: string;
  description?: string;
  model?: string;
  instruction?: string;
  tools?: AdkGraphTool[];
  sub_agents?: AdkGraphAgent[];
  graph?: AdkWorkflowGraph;
  edges?: unknown[];
}

export type GraphNoteCause =
  | 'non-llm-root'
  | 'partial-workflow-tree'
  | 'unavailable'
  | 'iap'
  | 'legacy-engine'
  | 'not-adk-server'
  | 'not-adk-runtime'
  /** A sample-fleet agent (`HubError` code `sample_agent`): it has no runtime at all. */
  | 'sample-agent'
  | 'team-cloud-run'
  | 'server-error'
  | 'runtime-unreachable'
  | 'not-signed-in'
  | 'instance-not-authorized'
  | 'permission-denied'
  | 'no-deployment';

export interface AdkAppGraph {
  name: string;
  root_agent: AdkGraphAgent;
  /** `app-info`: an agent tree from the runtime's app-info (parent-to-child links, no flow edges). */
  source?: 'app-info';
  /** Why the tree holds the root alone or omits non-LLM workflow nodes. */
  note?: GraphNoteCause;
  /** Completeness reported by `agent-graph/v1` provenance. */
  completeness?: 'full' | 'partial' | 'root_only';
}

export interface AdkRunRequest {
  appName: string;
  userId: string;
  sessionId: string;
  newMessage: AdkContent;
  streaming?: boolean;
}

// ─── Evaluation (`eval-dataset-*/v1` and `eval-runs-*/v1` mapped shapes) ─────

// ─── Command center (mock-cloud) ─────────────────────────────────────────────

export interface CloudStatus {
  provider: 'gcp';
  connected: boolean;
  credentialsFound: boolean;
  credentialType?: 'user' | 'service_account' | null;
  account?: string | null;
  project?: string | null;
  projects?: string[];
  pinnedProjects?: string[];
  recentProjects?: string[];
  region?: string | null;
  message?: string | null;
  host?: 'local' | 'remote' | null;
  /** The only user ID chat may use on a `remote` host (`HubSession.chat_user_id`). */
  chatUserId?: string | null;
  /** On a `remote` host once signed in: when the sign-in lapses, in Unix seconds (`HubSession.signed_in_until`). */
  signedInUntil?: number | null;
  credentialSource?: 'adc_user' | 'adc_not_user' | 'adc_missing' | 'adc_invalid' | 'iap_user' | null;
}

export interface CloudProject {
  projectId: string;
  name?: string | null;
  saved?: boolean;
  pinned?: boolean;
  recent?: boolean;
  suggested?: boolean;
}

export type DeployTarget = 'agent_runtime' | 'cloud_run' | 'gke';

export interface Deployment {
  id: string;
  /** Stable deployment identifier within `(agent, env)` when catalog-backed (`registry/<agent>~<env>[~<id>].json`). */
  deploymentId?: string;
  target: DeployTarget;
  region: string;
  project: string;
  resourceName: string;
  displayName?: string | null;
  serviceUrl?: string | null;
  consoleUrl?: string | null;
  createTime?: string | null;
  updateTime?: string | null;
  state?: 'ready' | 'updating' | 'failed' | 'stopped' | 'unknown' | null;
  /** Hub-owned closed row state classification (`agents-list/v1` `state_kind`). */
  stateKind?: AgentRowStateKind;
  /** Raw hub row state (`missing`, `failed`, `serving`, etc.) when known. */
  rawState?: string | null;
  /** Hub-reported attention reason on the deployment row (e.g. "Deployment missing in Cloud Run"). */
  attention?: string | null;
  labels: Record<string, string>;
  matchesApp: boolean;
  matchReason?: 'history' | 'label' | 'name' | null;
  lastDeployStatus?: string | null;
  deployState?: 'deploying' | 'ready' | 'failed';
  deployStartedAt?: string;
  deployError?: string;
  /** Client-only marker for a synthetic row added when a deploy job is accepted before the server row lands. */
  optimistic?: boolean;
  /** The `agents-list/v1` row's `agent`, an exact key (never normalized). */
  agent?: string;
  /** The row's own `env`; absent on unlisted rows. */
  env?: string;
  /** The row's `stage` (`AgentStage`), which the hub derives from its resolved tier. */
  stage?: 'Build' | 'Dev' | 'Staging' | 'Prod';
  /** The row's resolved environment tier (`dev` | `staging` | `prod`), or `null` when unset. */
  tier?: 'dev' | 'staging' | 'prod' | null;
  /** Zero-based manifest position from `create_params.environments`, when declared. */
  order?: number;
}

interface DeployReleaseEvidence {
  evalRunId: string;
  baselineRunId?: string;
  datasetName: string;
  releaseTag?: string;
  versionTag?: string;
  passRateDelta?: string;
  ci95?: string;
  costDelta?: string;
  evalRunName?: string;
  passRate?: number;
  passDeltaPts?: number;
  ciLowPts?: number;
  ciHighPts?: number;
  costDeltaPct?: number;
  fingerprint?: string;
  channel?: 'release' | 'daily';
}

export interface DeployHistoryEntry {
  target: DeployTarget;
  status: string;
  startedAt: string;
  finishedAt: string;
  region: string;
  project?: string | null;
  exitCode?: number | null;
  resourceName?: string | null;
  displayName?: string | null;
  serviceName?: string | null;
  consoleUrl?: string | null;
  serviceUrl?: string | null;
  message?: string | null;
  logPath?: string | null;
  deploymentId?: string | null;
  /** The commit the deploy packaged; null when the agent folder isn't in git. */
  source?: DeployedSource | null;
  /** Optional eval comparison evidence that justified cutting or deploying this revision. */
  evidence?: DeployReleaseEvidence | null;
}

/** What a deploy packaged: a commit, plus any changed files that weren't committed. */
interface DeployedSource {
  commit: string;
  uncommitted: number;
}

/** The git state of an agent's folder: its branch, last commit and the files changed since. */
export interface AgentSource {
  branch: string;
  commit: string;
  subject: string;
  changed: string[];
}

export interface DeploymentsResponse {
  project: string;
  region: string;
  deployments: Deployment[];
  history: DeployHistoryEntry[];
  deployInProgress: boolean;
  errors: { target: DeployTarget; region: string; message: string }[];
}

export interface DeploymentRevision {
  name: string;
  createTime?: string | null;
  image?: string | null;
  ready?: boolean | null;
  state?: 'serving' | 'ready' | 'pending' | 'failed' | 'retired' | 'unknown';
  trafficPercent: number;
  deployedBy?: string | null;
  cpu?: string | null;
  memory?: string | null;
  minInstances?: number | null;
  maxInstances?: number | null;
  concurrency?: number | null;
  timeout?: string | null;
  port?: number | null;
  serviceAccount?: string | null;
  identityType?: string | null;
  ingress?: string | null;
  framework?: string | null;
  envKeys?: string[];
  secretKeys?: string[];
}

export interface DeploymentLive {
  supported: boolean;
  state?: 'ready' | 'updating' | 'failed' | 'not_found' | null;
  url?: string | null;
  latestRevision?: string | null;
  revisions: DeploymentRevision[];
  error?: string | null;
}

export interface DeployDefaults {
  project?: string | null;
  region?: string | null;
  /** The region in the agent's `agents-cli-manifest.yaml`: New deploy opens on it. */
  manifestRegion?: string;
  displayName?: string | null;
  description?: string | null;
  serviceName?: string | null;
  /** The agent folder's git state; null outside git. */
  source?: AgentSource | null;
  /** The agent identity the deployment runs as. */
  identity?: string | null;
  /** The project's gateway policy, which every deployment there goes through. */
  gatewayPolicy?: string | null;
  /** Labels from the agent's agents-list row. */
  framework?: string;
  ref?: string;
  harness?: string;
}

/** One session of a deployment: the list's traces (`trace-list/v1`) grouped by `session_id`, newest first. */
export interface CloudSessionSummary {
  /** The `session_id`, or the trace's own id when the hub sent none. */
  id: string;
  /** Trace ids to open with `getTrace`; never the session id. */
  traceIds: string[];
  /** Seconds since the epoch, from the newest trace's `start`; unset when no trace has one. */
  startedAt?: number;
  /** Sum of the traces' `steps`; unset when none reports it. */
  eventCount?: number;
  /** Sum of the traces' `duration_ms`; unset when none reports it. */
  durationMs?: number;
  /** The oldest trace's list `title`. */
  title?: string;
  /** `error` when any trace failed. */
  status: 'ok' | 'error' | 'unknown';
}

export interface CloudSessionsResponse {
  sessions: CloudSessionSummary[];
  truncated: boolean;
}

export interface LogEntry {
  id: string;
  timestamp: string;
  severity: string;
  severityInferred?: boolean;
  message: string;
  log?: string;
  revision?: string;
  instance?: string;
  trace?: string;
  httpRequest?: { method?: string; path?: string; status?: number; latencyMs?: number };
  payload?: unknown;
  labels?: Record<string, string>;
}

import type { WireCommandsDeploymentsLogs_Telemetry } from './wireTypes.generated.ts';

export interface LogsResponse {
  entries: LogEntry[];
  nextPageToken?: string;
  filter: string;
  consoleUrl: string;
  telemetry?: WireCommandsDeploymentsLogs_Telemetry;
}

export interface LogsQuery {
  start?: string;
  /** The window's end, the hub's `until` (the header's time range ends at the page's anchor). */
  end?: string;
  after?: string;
  severity?: string;
  query?: string;
  pageToken?: string;
  resource?: string;
}

export type MetricsRange = '1h' | '6h' | '1d' | '7d' | '30d';

interface MetricSeries {
  name: string;
  /** A theme role from the mock: primary, success, warning, error, tertiary… */
  color: string;
  points: { time: string; value?: number }[];
}

export interface MetricChart {
  id: string;
  title: string;
  unit: string;
  kind: 'bars' | 'lines';
  series: MetricSeries[];
  error?: string;
}

export interface MetricSummary {
  id: string;
  label: string;
  value?: number;
  unit: string;
  detail?: string;
  /** Server errors only: the share of the range's requests (0–1), and the share in the range before it. */
  rate?: number;
  previousRate?: number;
}

export interface MetricsResponse {
  start: string;
  end: string;
  bucketSeconds: number;
  summaries: MetricSummary[];
  charts: MetricChart[];
  consoleUrl?: string;
}

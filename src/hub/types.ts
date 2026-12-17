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

// Types for the agents-cli hub's /api/v1 responses and requests.
// Wire response shapes are generated from schemas/*.schema.json into wireTypes.generated.ts
// (`npm run generate:hub-wire-types`); this file re-exports them under stable names and keeps only UI-side,
// request-option, and runtime-passthrough types.
import { AGENT_ROW_STATE_KINDS, type AdkRunRequest, type AdkWorkflowGraph, type AgentRowStateKind } from './adkTypes.ts';
import type {
  WireAgentActionResultV1,
  WireAgentActionsV1,
  WireAgentGraphV1,
  WireAgentGraphV1_Edge,
  WireAgentGraphV1_Node,
  WireAgentGraphV1_Provenance,
  WireAgentGraphV1_Tool,
  WireAgentPanelsV1,
  WireAgentPanelsV1_IdentityGrant,
  WireAgentPanelsV1_IdentityPanel,
  WireAgentPanelsV1_NewAgentPanel,
  WireAgentPanelsV1_PresetSpec,
  WireAgentTabsV1,
  WireAgentsListV1,
  WireCommandsDeploymentsLogs,
  WireCommandsDeploymentsLogs_Entry,
  WireCommandsDeploymentsTrace,
  WireCommandsDeploymentsTraces,
  WireCommandsDeploymentsTraces_Trace,
  WireCommandsEvalAnnotate,
  WireCommandsEvalDatasetList,
  WireCommandsEvalDatasetList_DatasetSummary,
  WireCommandsEvalDatasetShow,
  WireCommandsEvalExperimentsList,
  WireCommandsEvalExperimentsList_ExperimentRecord,
  WireCommandsEvalExperimentDelete,
  WireCommandsEvalLabelsList,
  WireCommandsEvalRunsList,
  WireCommandsEvalRunsList_RunRecord,
  WireCommandsEvalRunsShow,
  WireCommandsEvalRunsSummary,
  WireCommandsEvalRunsTrajectory,
  WireDeploymentMetricsV1,
  WireDeploymentMetricsV1_Chart,
  WireDeploymentMetricsV1_Summary,
  WireEvalMetricListV1,
  WireExtensionBindingsV1,
  WireExtensionBindingsV1_Binding,
  WireExtensionBindingsV1_MetricColumn,
  WireExtensionListV1,
  WireExtensionPanelsV1,
  WireExtensionSettingsV1,
  WireExtensionSettingsV1_SettingSpec,
  WireExtensionSettingsV1_SettingValue,
  WireExtensionStatusV1,
  WireExtensionStatusV1_StatusItem,
  WireFleetMetricsV1,
  WireFleetMetricsV1_AgentMetricValue,
  WireFleetMetricsV1_AgentMetrics,
  WireFleetMetricsV1_Basis,
  WireFleetMetricsV1_BreakdownRow,
  WireFleetMetricsV1_Coverage,
  WireFleetMetricsV1_FleetMetric,
  WireFleetMetricsV1_MetricUnit,
  WireFleetMetricsV1_SeriesPoint,
  WireHubInfoV1,
  WireHubProjectsV1,
  WireHubSessionV1,
  WireMetricsV1,
  WirePanelsHook_ActionRef,
  WirePanelsHook_Block,
  WirePanelsHook_Cell,
  WirePanelsHook_Chart,
  WirePanelsHook_ChartPoint,
  WirePanelsHook_ChartSeries,
  WirePanelsHook_ChartView,
  WirePanelsHook_ConnectionEdge,
  WirePanelsHook_ConnectionNode,
  WirePanelsHook_ConnectionState,
  WirePanelsHook_Link,
  WirePanelsHook_PanelIcon,
  WirePanelsHook_RowLink,
  WirePanelsHook_Scorecards,
  WirePanelsHook_ScorecardSegment,
  WirePanelsHook_ScorecardSegmentTone,
  WirePanelsHook_Table,
  WirePanelsHook_TableChildRow,
  WirePanelsHook_Tone,
  WireRevisionsV1,
  WireRevisionsV1_Revision,
  WireSignalsV1,
  WireSignalsV1_Category,
  WireSignalsV1_SecurityClass,
  WireSignalsV1_Severity,
  WireSignalsV1_Signal,
  WireSignalsV1_SignalState,
  WireSignalsV1_SourceSummary,
  WireSourceCatalogV1,
  WireSourceCatalogV1_MeasureDef,
  WireSourceCatalogV1_MetricKind,
  WireSourceCatalogV1_MetricUnit,
  WireSourceCatalogV1_Unread,
  WireSourceQueryV1,
  WireSourceQueryV1_Basis,
  WireSourceQueryV1_BucketRow,
  WireSourceQueryV1_MeasureResult,
  WireSourceQueryV1_SeriesPoint,
  WireSourceStatusV1,
  WireSourceStatusV1_Requirement,
  WireSourceStatusV1_SourceKind,
  WireSourceStatusV1_SourceStatusEntry,
  WireTabStartV1,
  WireTraceOutlineV1_Outline,
  WireTraceOutlineV1_Steps,
  WireTraceSeriesV1,
  WireTraceSeriesV1_Bucket,
} from './wireTypes.generated.ts';

export { AGENT_ROW_STATE_KINDS, type AgentRowStateKind };

// ─── Wire types (re-exported from schemas/*.schema.json via wireTypes.generated.ts) ───

/** The targets core checks itself (`target` in schemas/agents-list-v1.schema.json). */
export type CoreAgentTarget = 'local' | 'agent_runtime' | 'cloud_run' | 'gke' | 'other' | 'none';
/** Where an agent row lives: a core target, or the target of the extension that returned the row. */
export type AgentTarget = CoreAgentTarget | (string & {});

export type AgentsList = Omit<WireAgentsListV1, 'rows'> & { rows: AgentRow[] };
export type AgentRow = Omit<WireAgentsListV1['rows'][number], 'capabilities' | 'cli_hints'> & {
  capabilities?: readonly string[];
  cli_hints?: Readonly<Record<string, string>>;
};
export type AgentRowDetail = NonNullable<AgentRow['details']>[number];
export type AgentAction = AgentRow['you_can'][number];
/** @deprecated Use `AgentRow.tier` and `AgentRow.lifecycle?.stage`. */
export type AgentStage = AgentRow['stage'];
export type AgentProtocol = NonNullable<AgentRow['protocols']>[number];
export type AgentRowLifecycle = NonNullable<AgentRow['lifecycle']>;
export type LifecycleStage = Exclude<AgentRowLifecycle['stage'], null>;
export type LifecycleGate = AgentRowLifecycle['gates'][number];
export type LifecycleNextAction = NonNullable<AgentRowLifecycle['next_action']>;
export type HubUnread = NonNullable<WireAgentsListV1['unread']>[number];

export type HubProjects = WireHubProjectsV1;

// Flatten the JSON Schema `oneOf` cross-field constraint so object spreads keep every generated field (including `mode`).
export type HubSession = { [K in keyof WireHubSessionV1]: WireHubSessionV1[K] } & {
  /** Static `acc.panels` metadata declared by installed user-scope extensions (additive optional field). */
  extension_panels?: Record<string, AgentPanelEntry[]>;
};
export type HubHost = WireHubSessionV1['host'];
export type HubExtensionEntry = NonNullable<WireHubSessionV1['extension_entries']>[number];

export type HubInfo = WireHubInfoV1;
type HubTrustPolicy = NonNullable<WireHubInfoV1['trust_policy']>;
export type HubTrustRule = HubTrustPolicy['rules'][number];
export type HubTrustTier = HubTrustRule['tier'] | 'unverified';
export type HubTargetCapability = NonNullable<WireHubInfoV1['targets']>[number];
export type RuntimeInfo = NonNullable<WireHubInfoV1['runtimes']>[number];

export type EvalMetricListDoc = WireEvalMetricListV1;
export type EvalMetricItem = WireEvalMetricListV1['metrics'][number];
export type EvalMetricKind = NonNullable<EvalMetricItem['kind']>;
export type EvalMetricExecution = NonNullable<EvalMetricItem['execution']>;
export type EvalMetricDirection = NonNullable<EvalMetricItem['direction']>;

export type RevisionsDoc = WireRevisionsV1;
export type RevisionEntry = WireRevisionsV1_Revision;
export type RevisionTraffic = WireRevisionsV1['traffic'][number];

export type TraceListDoc = WireCommandsDeploymentsTraces;
export type TraceListEntry = WireCommandsDeploymentsTraces_Trace;
export type TelemetryStatus = NonNullable<WireCommandsDeploymentsTraces['telemetry']>;
export type ObservabilityStatus = NonNullable<WireCommandsDeploymentsTraces['observability']>;

export type TraceSeriesDoc = WireTraceSeriesV1;
export type TraceSeriesBucket = WireTraceSeriesV1_Bucket;
export type TraceSeriesTotals = NonNullable<WireTraceSeriesV1['totals']>;

export type TrajectoryDoc = WireCommandsDeploymentsTrace;
export type TraceOutlineDoc = WireTraceOutlineV1_Outline;
export type TraceOutlineStep = WireTraceOutlineV1_Outline['steps'][number];
export type TraceStepsDoc = WireTraceOutlineV1_Steps;

export type LogsDoc = WireCommandsDeploymentsLogs;
export type WireLogEntry = WireCommandsDeploymentsLogs_Entry;

export type EvalDatasetListDoc = WireCommandsEvalDatasetList;
export type EvalDatasetSummary = WireCommandsEvalDatasetList_DatasetSummary;
export type EvalDatasetDoc = WireCommandsEvalDatasetShow;
export type EvalRunListDoc = WireCommandsEvalRunsList;
export type EvalRunRecord = WireCommandsEvalRunsList_RunRecord;
export type EvalExperimentRecord = WireCommandsEvalExperimentsList_ExperimentRecord;
export type EvalExperimentListDoc = WireCommandsEvalExperimentsList;
/** `DELETE /api/v1/agents/{agent}/evals/experiments/{experiment_id}` (`eval-experiment-delete/v1`). */
export type EvalExperimentDeleteDoc = WireCommandsEvalExperimentDelete;
// eval-runs-summary.schema.json types `agents[]` loosely; refine to typed EvalRunListDoc[].
export type EvalRunSummaryDoc = Omit<WireCommandsEvalRunsSummary, 'agents'> & { agents: EvalRunListDoc[] };
export type EvalRunScoringMode = NonNullable<WireCommandsEvalRunsList_RunRecord['scoring_mode']>;
export type EvalRunVerdict = NonNullable<WireCommandsEvalRunsList_RunRecord['verdict']>;
export type EvalRunWireVerdict = NonNullable<WireCommandsEvalRunsList_RunRecord['eval_verdict']>;
export type EvalRunDoc = WireCommandsEvalRunsShow;
export type EvalTrajectoryDoc = WireCommandsEvalRunsTrajectory;

export type EvalLabelVerdict = NonNullable<WireCommandsEvalLabelsList['labels'][number]['verdict']>;
export type EvalLabelRole = WireCommandsEvalAnnotate['label']['data']['role'];
export type EvalLabelProducerType = WireCommandsEvalLabelsList['labels'][number]['producer']['type'];

/** One validated human or external trajectory label row (`commands/eval-labels-list.schema.json`). */
export interface EvalTrajectoryLabel {
  annotation_id: string;
  trajectory_id: string;
  trajectory_version?: string;
  step_number?: number;
  step_number_end?: number;
  action_id?: string;
  key: string;
  producer: {
    type: EvalLabelProducerType;
    identifier: string;
  };
  score?: number;
  verdict?: EvalLabelVerdict;
  comment?: string;
  metrics?: Record<string, unknown>;
  data?: {
    role?: EvalLabelRole;
    judge_visible?: boolean;
    child_trajectory_id?: string;
    [field: string]: unknown;
  };
  references?: {
    run_id?: string;
    case_id?: string;
    supersedes?: string;
    [field: string]: unknown;
  };
  tags?: string[];
  create_time?: string;
}

export type EvalLabelsListDoc = Omit<WireCommandsEvalLabelsList, 'labels'> & {
  labels: EvalTrajectoryLabel[];
};

export type EvalAnnotateDoc = Omit<WireCommandsEvalAnnotate, 'label'> & {
  label: EvalTrajectoryLabel;
};

export type ExtensionSummary = WireExtensionListV1['extensions'][number];
// extension-list-v1.schema.json leaves repo `extensions` untyped and omits optional `notes`.
type ExtensionRepoEntry = Omit<NonNullable<WireExtensionListV1['repos']>[number], 'extensions'> & {
  extensions?: ExtensionSummary[];
};
export type ExtensionListDoc = Omit<WireExtensionListV1, 'repos'> & {
  repos?: ExtensionRepoEntry[];
  notes?: string[];
};

export type ExtensionStatusDoc = WireExtensionStatusV1;
export type ExtensionStatusItem = WireExtensionStatusV1_StatusItem;
export type ExtensionStatusLevel = ExtensionStatusItem['level'];

export type ExtensionBindingsDoc = WireExtensionBindingsV1;
export type ExtensionBinding = WireExtensionBindingsV1_Binding;
/** One extension-specific metric column on a binding extension's Agents tab (`extension-bindings/v1`). */
export type ExtensionBindingMetricColumn = WireExtensionBindingsV1_MetricColumn;

export type ExtensionSettingsDoc = WireExtensionSettingsV1;
export type ExtensionSettingSpec = WireExtensionSettingsV1_SettingSpec;
export type ExtensionSettingValue = WireExtensionSettingsV1_SettingValue;
export type ExtensionSettingScope = ExtensionSettingSpec['scope'];
export type ExtensionSettingSource = NonNullable<ExtensionSettingSpec['effective_from']>;

export type AgentTabsDoc = WireAgentTabsV1;
export type AgentTab = WireAgentTabsV1['tabs'][number];
export type TabStartDoc = WireTabStartV1;

export type AgentGraphDoc = WireAgentGraphV1;
export type AgentGraphNode = WireAgentGraphV1_Node;
export type AgentGraphEdge = WireAgentGraphV1_Edge;
export type AgentGraphTool = WireAgentGraphV1_Tool;
export type AgentGraphProvenance = WireAgentGraphV1_Provenance;

export type AgentActionsDoc = WireAgentActionsV1;
export type AgentActionSpec = WireAgentActionsV1['actions'][number];
export type AgentActionParam = AgentActionSpec['params'][number];
export type AgentActionInfo = NonNullable<AgentActionSpec['info']>;
export type WaitingApproval = NonNullable<AgentActionSpec['waiting']>[number];
export type AgentActionResult = WireAgentActionResultV1;

export type PanelTone = WirePanelsHook_Tone;
export type PanelLink = WirePanelsHook_Link;
export type PanelCell = WirePanelsHook_Cell;
export type PanelIcon = WirePanelsHook_PanelIcon;
export type PanelConnectionState = WirePanelsHook_ConnectionState;
export type PanelConnectionNode = WirePanelsHook_ConnectionNode;
/** One explicit edge in a `connections` panel block (0-based indices into `sources` and `targets`). */
export type PanelConnectionEdge = WirePanelsHook_ConnectionEdge;
export type PanelScorecard = WirePanelsHook_Scorecards['items'][number];
export type PanelScorecardComparison = NonNullable<PanelScorecard['comparison']>;
export type PanelScorecardSegment = WirePanelsHook_ScorecardSegment;
export type PanelScorecardSegmentTone = WirePanelsHook_ScorecardSegmentTone;
export type PanelNoticeItem = NonNullable<Extract<PanelBlock, { type: 'notice' }>['items']>[number];
export type PanelTableChildRow = WirePanelsHook_TableChildRow;
export type PanelChartPoint = WirePanelsHook_ChartPoint;
export type PanelChartSeries = WirePanelsHook_ChartSeries;
export type PanelChartView = WirePanelsHook_ChartView;
export type PanelChartBlock = WirePanelsHook_Chart;
export type PanelRangeOption = NonNullable<NonNullable<WireAgentPanelsV1['panel']>['ranges']>[number];
export type PanelRangeStyle = NonNullable<NonNullable<WireAgentPanelsV1['panel']>['range_style']>;
export type PanelRangePlacement = NonNullable<NonNullable<WireAgentPanelsV1['panel']>['range_placement']>;
export type PanelBlock = WirePanelsHook_Block;
export type PanelRowLink = WirePanelsHook_RowLink;
export type PanelActionRef = WirePanelsHook_ActionRef;
export type PanelRowAction = NonNullable<WirePanelsHook_Table['action']>;
export type AgentPanelEntry = WireAgentPanelsV1['panels'][number];
export type PanelPlacement = AgentPanelEntry['placement'];
export type PresetSpec = WireAgentPanelsV1_PresetSpec;
export type IdentityGrantSummary = WireAgentPanelsV1_IdentityGrant;
export type AgentIdentityData = WireAgentPanelsV1_IdentityPanel;
export type NewAgentPanelData = WireAgentPanelsV1_NewAgentPanel;
// agent-panels-v1 and extension-panels-v1 reference panels-hook.schema.json blocks by prose rather than $ref.
export type AgentPanelBody = Omit<NonNullable<WireAgentPanelsV1['panel']>, 'blocks'> & { blocks: PanelBlock[] };
export type AgentPanelsDoc = Omit<WireAgentPanelsV1, 'panel'> & { panel: AgentPanelBody | null };
export type ExtensionPanelsDoc = Omit<WireExtensionPanelsV1, 'panel' | 'panels'> & {
  panels: AgentPanelEntry[];
  panel: AgentPanelBody | null;
};

export type MetricsDoc = WireMetricsV1;
export type MetricsWindow = WireMetricsV1['window'];
export type MetricEntry = WireMetricsV1['metrics'][number];
export type MetricUnit = MetricEntry['unit'];
export type MetricAggregate = MetricEntry['aggregate'];
export type MetricSource = MetricEntry['sources'][number];
export type MetricRow = WireMetricsV1['rows'][number];

export type DeploymentMetricsDoc = WireDeploymentMetricsV1;
export type DeploymentMetricsRange = WireDeploymentMetricsV1['range'];
export type DeploymentMetricChart = WireDeploymentMetricsV1_Chart;
export type DeploymentMetricSummary = WireDeploymentMetricsV1_Summary;

export type FleetMetricsDoc = WireFleetMetricsV1;
export type FleetMetricsRange = WireFleetMetricsV1['range'];
export type FleetMetricUnit = WireFleetMetricsV1_MetricUnit;
export type MetricBasis = WireFleetMetricsV1_Basis;
export type MetricBasisKind = MetricBasis['kind'];
export type MetricCoverage = WireFleetMetricsV1_Coverage;
export type FleetMetricBreakdownRow = WireFleetMetricsV1_BreakdownRow;
export type FleetMetricSeriesPoint = WireFleetMetricsV1_SeriesPoint;
export type FleetMetric = WireFleetMetricsV1_FleetMetric;
export type FleetAgentMetricValue = WireFleetMetricsV1_AgentMetricValue;
export type DisplayLatencyMetricId = NonNullable<WireFleetMetricsV1['display_latency_id']>;
export type FleetAgentMetrics = WireFleetMetricsV1_AgentMetrics;

export type SignalsDoc = WireSignalsV1;
export type SignalCategory = WireSignalsV1_Category;
export type SignalSecurityClass = WireSignalsV1_SecurityClass;
export type SignalSeverity = WireSignalsV1_Severity;
export type SignalState = WireSignalsV1_SignalState;
export type SignalRecord = WireSignalsV1_Signal;
export type SignalSourceSummary = WireSignalsV1_SourceSummary;

export type SourceStatusDoc = WireSourceStatusV1;
export type SourceCategory = WireSourceStatusV1_SourceStatusEntry['category'];
export type SourceKind = WireSourceStatusV1_SourceKind;
export type SourceRequirement = WireSourceStatusV1_Requirement;
export type SourceStatusEntry = WireSourceStatusV1_SourceStatusEntry;
export type SourceMetricUnit = WireSourceCatalogV1_MetricUnit;
export type SourceMetricKind = WireSourceCatalogV1_MetricKind;
export type SourceMeasureDef = WireSourceCatalogV1_MeasureDef;
export type SourceCatalogDoc = WireSourceCatalogV1;
export type SourceQueryDoc = WireSourceQueryV1;
export type SourceQueryMeasureResult = WireSourceQueryV1_MeasureResult;
export type SourceQueryBasis = WireSourceQueryV1_Basis;
export type SourceQueryBucketRow = WireSourceQueryV1_BucketRow;
export type SourceQuerySeriesPoint = WireSourceQueryV1_SeriesPoint;
export type SourceQueryUnread = WireSourceCatalogV1_Unread;

// ─── UI-side, request-parameter, runtime-passthrough, and unschematized types ───

/** One command's `--json` document, named by its `schema` value. */
export interface CommandDoc<S extends string> {
  schema: S;
}

/** The error body every /api/v1 route returns with a non-2xx status. */
export interface HubErrorBody {
  error: { code: string; message: string; [field: string]: unknown };
}

/** One turn sent to the runtime's `run_sse`. `appName` comes from the call; `userId` defaults to `RUNTIME_USER_ID`. */
export type RuntimeRunRequest = Omit<AdkRunRequest, 'appName' | 'userId'> & { userId?: string };

/** The query of a runtime's `/run_live` socket: whose session, and how the agent answers. */
export interface LiveQuery {
  app_name: string;
  user_id: string;
  session_id: string;
  modalities: Array<'TEXT' | 'AUDIO' | 'VIDEO'>;
}

/** The part of a browser `WebSocket` a live session uses, so tests can hand in a fake. */
export interface LiveSocket {
  readonly readyState: number;
  onopen: ((event: Event) => void) | null;
  onmessage: ((event: MessageEvent) => void) | null;
  onclose: ((event: CloseEvent) => void) | null;
  onerror: ((event: Event) => void) | null;
  send(data: string): void;
  close(code?: number, reason?: string): void;
}

/** One function a tool declares, as ADK's `types.Tool.functionDeclarations[]` serializes it. */
export interface FunctionDeclaration {
  name: string;
  description?: string;
  [key: string]: unknown;
}

/** One LLM agent in `<runtime>/apps/{app}/app-info`. */
export interface AppInfoAgent {
  name: string;
  description?: string;
  instruction?: string;
  tools?: { functionDeclarations?: FunctionDeclaration[] }[];
  sub_agents?: string[];
  subAgents?: string[];
  graph?: AdkWorkflowGraph;
}

/** `GET <runtime>/apps/{app}/app-info`: the app's LLM agents by name. */
export interface AppInfo {
  name: string;
  rootAgentName: string;
  description?: string;
  language?: string;
  isComputerUse?: boolean;
  agents?: Record<string, AppInfoAgent>;
}

/** One skill on an A2A agent card (`<runtime>/a2a/{app}/.well-known/agent-card.json`). */
interface A2aAgentSkill {
  id: string;
  name: string;
  description?: string;
  tags?: string[];
  examples?: string[];
  inputModes?: string[];
  outputModes?: string[];
}

/** An A2A agent card as the runtime serves it. */
export interface A2aAgentCard {
  name: string;
  description?: string;
  url?: string;
  version?: string;
  protocolVersion?: string;
  defaultInputModes?: string[];
  defaultOutputModes?: string[];
  capabilities?: Record<string, unknown>;
  skills?: A2aAgentSkill[];
  [field: string]: unknown;
}

export type JobState = 'running' | 'succeeded' | 'failed' | 'cancelled';

/** One line of a job's SSE event log (`GET /api/v1/jobs/{id}/events`), with its SSE `id:` parsed as `offset`. */
export interface JobEvent {
  offset: number;
  type: string;
  [field: string]: unknown;
}

export interface JobStarted {
  job_id: string;
}

export interface JobCancelled {
  job_id: string;
  state: JobState;
}

export type CloudRunIngress = 'all' | 'internal' | 'internal-and-cloud-load-balancing';

/** `POST /api/v1/agents/{agent}/deploy`. */
export interface StartDeployOptions {
  target?: 'agent_runtime' | 'cloud_run' | 'gke';
  env?: string;
  project?: string;
  region?: string;
  service_name?: string;
  cluster_name?: string;
  agent_identity?: boolean;
  update_only?: boolean;
  ingress?: CloudRunIngress;
  iap?: boolean;
}

/** `POST /api/v1/agents/{agent}/evals/run`. */
export interface StartEvalRunOptions {
  dataset?: string;
  metrics?: string[];
  trials?: number;
  config?: string;
  case?: string | string[];
  experiment?: string;
}

/** `POST /api/v1/agents/{agent}/actions/{action}/jobs`. */
export interface StartActionJobBody {
  params?: Record<string, string>;
  inputs?: Record<string, Record<string, string>>;
}

/** Request payload for `POST /api/v1/agents/{agent}/evals/experiments`. */
export interface EvalExperimentInput {
  display_name: string;
  description?: string | null;
  dataset_id?: string;
  dataset_version?: string;
  baseline_run_id?: string | null;
  run_ids: string[];
  force?: boolean;
}

/** Request payload for `PATCH /api/v1/agents/{agent}/evals/experiments/{experiment_id}`. */
export interface EvalExperimentUpdateInput {
  display_name?: string;
  description?: string | null;
  run_ids?: string[];
  baseline_run_id?: string | null;
}

/** Query keys for `GET /api/v1/agents/{agent}/evals/runs/{run_id}/labels`. */
export interface EvalLabelsQuery {
  case?: string;
  trial?: number;
  include_superseded?: boolean;
  project?: string;
  catalog_project?: string;
  refresh?: boolean;
}

/** Request body for `POST /api/v1/agents/{agent}/evals/runs/{run_id}/labels` (`agents-cli eval annotate`). */
export interface EvalLabelInput {
  case_id: string;
  trial_index?: number;
  metric?: string;
  key?: string;
  score?: number;
  verdict?: EvalLabelVerdict;
  reason?: string;
  tags?: string[];
  step_number?: number;
  step_number_end?: number;
  action_id?: string;
  child_trajectory_id?: string;
  supersedes?: string;
  reviewer?: string;
  role?: EvalLabelRole;
  blind?: boolean;
  project?: string;
  catalog_project?: string;
  no_publish?: boolean;
}

/** Query keys the read routes pass on as flags. */
export interface ReadQuery {
  env?: string;
  target?: string;
  fleet?: string;
  project?: string;
  region?: string;
  /** Canonical Cloud Run service or Agent Runtime engine resource path for unlisted deployments. */
  resource?: string;
  catalog_project?: string;
  billing_project?: string;
  limit?: number;
  since?: string;
  until?: string;
  page_token?: string;
  /** Route 7 (`listTraces`): matches opening message, agent, user or session id prefix (BigQuery only). */
  search?: string;
  /** Route 7 (`listTraces`): filter traces to one session id across all telemetry backends. */
  session?: string;
  atif?: '1' | '2';
  priority?: boolean;
  bucket?: string;
  align?: 'since';
  range?: DeploymentMetricsRange;
  revision?: string;
  severity?: string;
  query?: string;
  cases?: boolean;
  /** Route 11c (`getEvalTrajectory`): also return the trial's ADK events (`adk_events`). */
  events?: boolean;
  refresh?: boolean;
  trajectory?: string;
}

/** Allowed query params for route 7 (`GET /api/v1/agents/{agent}/traces`). */
export type TracesListQuery = Pick<
  ReadQuery,
  | 'env'
  | 'target'
  | 'fleet'
  | 'project'
  | 'region'
  | 'resource'
  | 'catalog_project'
  | 'billing_project'
  | 'limit'
  | 'since'
  | 'until'
  | 'page_token'
  | 'search'
  | 'session'
  | 'atif'
  | 'priority'
  | 'refresh'
>;

/** Allowed query params for route 9 (`GET /api/v1/agents/{agent}/logs`). */
export type LogsListQuery = Pick<
  ReadQuery,
  | 'env'
  | 'project'
  | 'region'
  | 'catalog_project'
  | 'resource'
  | 'revision'
  | 'severity'
  | 'limit'
  | 'since'
  | 'until'
  | 'query'
  | 'page_token'
  | 'refresh'
>;

export interface TabQuery {
  target?: string;
  driver?: string;
  fleet?: string;
}

export interface AgentGraphQuery {
  env?: string;
  repo?: string;
  project?: string;
  region?: string;
  catalog_project?: string;
  resource?: string;
  refresh?: boolean;
}

export type AgentActionQuery = Pick<TabQuery, 'fleet' | 'target'>;
/** `item` asks for the page of one item of the panel (route 20's `?item=`). */
export type AgentPanelQuery = AgentActionQuery & Pick<ReadQuery, 'refresh'> & { item?: string };

export interface ExtensionStatusQuery {
  fleet?: string;
  refresh?: boolean;
}

export interface ExtensionBindingsQuery {
  agent?: string;
  fleet?: string;
  refresh?: boolean;
}

export interface ExtensionSettingsQuery {
  agent?: string;
  fleet?: string;
}

export interface ExtensionSettingWrite {
  key: string;
  value: ExtensionSettingValue;
  scope: ExtensionSettingScope;
  agent?: string;
}

export interface FleetMetricsQuery {
  range?: FleetMetricsRange;
  agent?: string | readonly string[];
  project?: string;
  catalog_project?: string;
}

type SignalsView = 'attention' | 'issues' | 'alerts' | 'limits' | 'security' | 'all';

export interface SignalsQuery {
  view?: SignalsView;
  agent?: string;
  category?: SignalCategory;
  state?: SignalState;
  project?: string;
  catalog_project?: string;
}

export interface SignalStateUpdate {
  state: SignalState;
  snooze_until?: string;
}

export interface SignalVulnerability {
  id: string;
  severity: SignalSeverity;
  package: string;
  installed_version?: string;
  fixed_version?: string;
  package_type?: string;
  cvss?: number;
  location?: string;
  summary?: string;
  advisory_url?: string;
}

export type SignalDetailDoc = CommandDoc<'signal-detail/v1'> & {
  signal_id: string;
  vulnerabilities: SignalVulnerability[];
  notes: string[];
};

export interface SignalDetailQuery {
  id: string;
  agent?: string;
  project?: string;
  catalog_project?: string;
}

export interface SourcesQuery {
  project?: string;
  catalog_project?: string;
}

export interface SourceCatalogQuery {
  project?: string;
  catalog_project?: string;
  refresh?: boolean;
}

export interface SourceQueryParams {
  measure?: string | readonly string[];
  group_by?: string;
  range?: FleetMetricsRange;
  agent?: string | readonly string[];
  env?: string;
  project?: string;
  catalog_project?: string;
  refresh?: boolean;
}

/**
 * One open security finding on an agent's deployment (`security-incidents/v1`). On a live HTTP hub, mapped from
 * `/api/v1/signals?view=all` (`class: 'threat'` from SCC / Agent Anomaly Detection); the sample fleet lists synthetic
 * findings; fixture clients answer `reported: false`.
 */
export interface SecurityIncident {
  id: string;
  title: string;
  category:
    | 'prompt_injection'
    | 'jailbreak'
    | 'sensitive_data'
    | 'exposed_credential'
    | 'overprivileged_identity'
    | 'threat';
  source: 'model_armor' | 'security_command_center' | 'sensitive_data_protection';
  severity: 'critical' | 'high' | 'medium' | 'low';
  env: string;
  detected_at: string;
}

export type SecurityIncidentsDoc = CommandDoc<'security-incidents/v1'> & {
  agent: string;
  env: string | null;
  /** False when no incident source (SCC or Agent Anomaly Detection) is ready or reporting threat findings. */
  reported: boolean;
  incidents: SecurityIncident[];
};

/** Sample-fleet starter prompts (no hub route or contract schema yet). */
export type StarterPromptsDoc = CommandDoc<'starter-prompts/v1'> & {
  agent: string;
  reported: boolean;
  prompts: string[];
};

export type EvalDatasetWriteFormat = 'agents-cli' | 'adk-evalset';

export interface CreateEvalDatasetInput {
  dataset_id: string;
  format?: EvalDatasetWriteFormat;
  name?: string;
  description?: string;
  overwrite?: boolean;
}

interface EvalDatasetWriteSummary {
  id: string;
  name: string;
  format: string;
  path: string;
  version: string;
  case_count: number;
}

export type EvalDatasetCreateDoc = CommandDoc<'eval-dataset-create/v1'> & {
  agent: string;
  dataset: EvalDatasetWriteSummary;
};

export interface AddEvalDatasetCaseInput {
  session_id?: string;
  session_data?: unknown;
  prompt?: string;
  expected_response?: string;
  user_id?: string;
  app_name?: string;
  case_id?: string;
  turns?: number[];
  tags?: string[];
  create?: boolean;
  format?: EvalDatasetWriteFormat;
  overwrite?: boolean;
}

export type EvalDatasetAddCaseDoc = CommandDoc<'eval-dataset-add-case/v1'> & {
  agent: string;
  dataset: EvalDatasetWriteSummary;
  case: {
    eval_case_id: string;
    case_version: string | null;
    turn_count: number;
    tool_call_count: number;
    replaced: boolean;
  };
  source: {
    kind: string;
    session_id: string | null;
    ref: string | null;
  };
  created_dataset: boolean;
};

export type EvalDatasetRemoveCaseDoc = CommandDoc<'eval-dataset-remove-case/v1'> & {
  agent: string;
  dataset: EvalDatasetWriteSummary;
  removed_case_id: string;
  notes?: string[];
};

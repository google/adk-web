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

// AUTO-GENERATED FILE: DO NOT EDIT.
// Generated from schemas/*.schema.json and schemas/commands/*.schema.json
// by `npm run generate:hub-wire-types` (json-schema-to-typescript).

// ─── acc-record-v1.schema.json ───
export interface WireAccRecordV1 {
  schema: 'acc-record/v1';
  agent: string;
  env: string;
  deployment_id?: string;
  display_name?: string;
  tier?: 'dev' | 'staging' | 'prod';
  order?: number;
  target: (('agent_runtime' | 'cloud_run' | 'gke' | 'other' | 'none') | string) & string;
  resource: string;
  entry?: string;
  project?: string;
  fleet?: string;
  repo?: string;
  ref?: string;
  written_by: 'deploy' | 'link' | 'add';
  written_at: string;
  deployed_by?: string;
  agents_cli_version?: string;
  framework?: string;
  framework_version?: string;
  harness?: string;
  manifest_path?: string;
  language?: string;
  identity?: string;
  model?: string;
  protocols?: ('adk' | 'a2a')[];
  url?: string;
  deploy_state?: 'deploying' | 'ready' | 'failed';
  deploy_started_at?: string;
  deploy_error?: string;
  deploy_operation?: string;
  trajectories?: string;
  run_url?: string;
  owners?: string[];
  eval_sources?: {
    [k: string]: string;
  };
}

// ─── actions-hook.schema.json ───
export type WireActionsHook = {
  id: string;
  title: string;
  destructive?: boolean;
  confirm?: string;
  result?: 'state' | 'url' | 'info' | 'job';
  same_tab?: boolean;
  remote?: boolean;
  primary?: boolean;
  entry?: 'builder' | 'manager';
  mark?: string;
  icon?: 'open' | 'add' | 'start' | 'pause' | 'stop' | 'update' | 'end' | 'edit' | 'approve' | 'note';
  kind?: 'action' | 'approval';
  /**
   * @minItems 1
   * @maxItems 50
   */
  waiting?: {
    id: string;
    title: string;
    since: number;
    detail?: string;
    truncated?: boolean;
    started_by?: string;
  }[];
  params?: {
    name: string;
    required?: boolean;
    choices?: string[];
    text?: boolean;
    max_length?: number;
    pattern?: string;
    placeholder?: string;
    hint?: string;
    label?: string;
    labels?: {
      [k: string]: string;
    };
    multi?: boolean;
    default?: string | string[];
    warnings?: {
      [k: string]: string;
    };
    enabled_when?: {
      /**
       * @minItems 1
       */
      [k: string]: string[];
    };
    disabled_hint?: string;
  }[];
  info?: {
    title: string;
    body?: string;
    /**
     * @minItems 1
     * @maxItems 8
     */
    blocks: {
      label: string;
      text: string;
      note?: string;
    }[];
    /**
     * @maxItems 8
     */
    notes?: string[];
  };
  bulk?: {
    confirm: string;
    doing?: string;
    spent_usd?: number;
    budget_usd?: number;
  };
  presentation?:
    | {
        kind: 'dialog';
      }
    | {
        kind: 'route';
        route: string;
        param_map?: {
          [k: string]: string;
        };
      };
}[];

// ─── agent-action-result-v1.schema.json ───
export interface WireAgentActionResultV1 {
  schema: 'agent-action-result/v1';
  agent: string;
  extension: string | null;
  action: string;
  outcome:
    | 'ok'
    | 'refused'
    | 'not_found'
    | 'conflict'
    | 'needs_update'
    | 'unknown_action'
    | 'bad_params'
    | 'failed'
    | 'timeout';
  message: string;
  state?: string;
  url?: string;
  one_time?: boolean;
  same_tab?: boolean;
  notice?: string;
  callback?: {
    agent?: string;
    params?: {
      [k: string]: string;
    };
  };
}

// ─── agent-actions-v1.schema.json ───
export interface WireAgentActionsV1 {
  schema: 'agent-actions/v1';
  agent: string;
  actions: {
    extension: string;
    id: string;
    title: string;
    destructive: boolean;
    confirm?: string;
    result: 'state' | 'url' | 'info' | 'job';
    same_tab?: true;
    primary?: true;
    entry?: 'builder' | 'manager';
    mark?: string;
    icon?: 'open' | 'add' | 'start' | 'pause' | 'stop' | 'update' | 'end' | 'edit' | 'approve' | 'note';
    kind?: 'approval';
    /**
     * @minItems 1
     * @maxItems 50
     */
    waiting?: {
      id: string;
      title: string;
      since: number;
      detail?: string;
      truncated?: boolean;
      started_by?: string;
    }[];
    params: {
      name: string;
      required?: boolean;
      choices?: string[];
      text?: boolean;
      max_length?: number;
      pattern?: string;
      placeholder?: string;
      hint?: string;
      label?: string;
      labels?: {
        [k: string]: string;
      };
      multi?: boolean;
      default?: string | string[];
      warnings?: {
        [k: string]: string;
      };
      enabled_when?: {
        /**
         * @minItems 1
         */
        [k: string]: string[];
      };
      disabled_hint?: string;
    }[];
    info?: {
      title: string;
      body?: string;
      /**
       * @minItems 1
       * @maxItems 8
       */
      blocks: {
        label: string;
        text: string;
        note?: string;
      }[];
      /**
       * @maxItems 8
       */
      notes?: string[];
    };
    bulk?: {
      confirm: string;
      doing?: string;
      spent_usd?: number;
      budget_usd?: number;
    };
    presentation?:
      | {
          kind: 'dialog';
        }
      | {
          kind: 'route';
          route: string;
          param_map?: {
            [k: string]: string;
          };
        };
  }[];
  notes: string[];
}

// ─── agent-graph-v1.schema.json ───
export interface WireAgentGraphV1 {
  schema_version: 'agent-graph/v1';
  app: string;
  root_name: string;
  description?: string;
  framework?: string;
  layout: 'dag' | 'tree';
  entry: string;
  nodes: WireAgentGraphV1_Node[];
  edges: WireAgentGraphV1_Edge[];
  provenance: WireAgentGraphV1_Provenance;
}
export interface WireAgentGraphV1_Node {
  id: string;
  kind: string;
  description?: string;
  model?: string;
  instruction?: string;
  tools?: WireAgentGraphV1_Tool[];
  parameter_binding?: string;
  rerun_on_resume?: boolean;
  wait_for_output?: boolean;
}
export interface WireAgentGraphV1_Tool {
  name: string;
  description?: string;
  type?: string;
}
export interface WireAgentGraphV1_Edge {
  source: string;
  target: string;
  kind?: 'direct' | 'conditional' | 'hierarchy';
  label?: string | number | boolean | null;
}
export interface WireAgentGraphV1_Provenance {
  source: 'introspection' | 'runtime_api' | 'manifest_only';
  completeness: 'full' | 'partial' | 'root_only';
  note_cause?: string;
  note?: string;
}

// ─── agent-panels-v1.schema.json ───
export interface WireAgentPanelsV1 {
  schema: 'agent-panels/v1';
  agent: string;
  extension: string | null;
  panels: {
    extension: string;
    id: string;
    title: string;
    placement: {
      mode: 'builder' | 'manager' | 'agent';
      group?: string;
      after?: string;
    };
    overview?: true;
    icon?: string;
  }[];
  panel: null | {
    extension: string;
    id: string;
    title: string;
    updated?: string;
    reorderable?: boolean;
    ranges?: {
      id: string;
      label: string;
      timeframe?: string;
    }[];
    default_range?: string;
    range_style?: 'dropdown' | 'pills';
    range_placement?: 'right' | 'left';
    blocks: {
      type: 'kv' | 'table' | 'timeline' | 'meter' | 'notice' | 'scorecards' | 'connections' | 'chart';
      [k: string]: unknown;
    }[];
    identity?: WireAgentPanelsV1_IdentityPanel;
    new_agent?: WireAgentPanelsV1_NewAgentPanel;
  };
  notes: string[];
  unread?: {
    source: string;
    label?: string;
    fleet?: string | null;
    reason: string;
  }[];
}
export interface WireAgentPanelsV1_IdentityPanel {
  kind: 'personal' | 'team' | 'task';
  runs_as: {
    mode: 'none' | 'person' | 'team';
    email: string | null;
    label: string;
  };
  /**
   * @maxItems 16
   */
  presets: string[];
  /**
   * @maxItems 10
   */
  buckets: string[];
  /**
   * @maxItems 32
   */
  scopes: string[];
  /**
   * @maxItems 32
   */
  hosts: string[];
  who: string;
  is_owner: boolean;
  blocked: null | {
    code: string;
    reason: string;
  };
  grant: null | WireAgentPanelsV1_IdentityGrant;
  preset_map?: WireAgentPanelsV1_PresetMap;
  /**
   * @maxItems 50
   */
  token_events: {
    time: string;
    kind: 'google_token_minted' | 'google_token_refused';
    title: string;
    detail: string;
    tone: 'neutral' | 'positive' | 'warning' | 'error';
  }[];
}
export interface WireAgentPanelsV1_IdentityGrant {
  configured: boolean;
  granted: boolean;
  email: string | null;
  granted_at: number | null;
  /**
   * @maxItems 16
   */
  presets: string[];
  /**
   * @maxItems 32
   */
  scopes: string[];
  broken_reason: string | null;
  broken_at: number | null;
  not_configured_reason?: string | null;
  unreadable_reason?: string | null;
}
export interface WireAgentPanelsV1_PresetMap {
  [k: string]: WireAgentPanelsV1_PresetSpec;
}
export interface WireAgentPanelsV1_PresetSpec {
  scope: string;
  /**
   * @maxItems 16
   */
  hosts: string[];
  label: string;
}
export interface WireAgentPanelsV1_NewAgentPanel {
  fleet: string;
  email: string | null;
  default_name: string | null;
  owned: number | null;
  max_agents: number | null;
  budget_usd: number | null;
  /**
   * @maxItems 50
   */
  templates: {
    name: string;
    label: string;
    /**
     * @maxItems 16
     */
    sandboxes: string[];
    workspace?: 'optional' | 'volume';
    volume_size?: string;
    /**
     * @minItems 1
     * @maxItems 8
     */
    volume_sizes?: string[];
  }[];
  /**
   * @maxItems 16
   */
  runtimes: {
    id: string;
    label: string;
  }[];
  /**
   * @maxItems 500
   */
  taken_names: string[];
  grant: WireAgentPanelsV1_IdentityGrant;
  preset_map?: WireAgentPanelsV1_PresetMap;
}

// ─── agent-tabs-v1.schema.json ───
export interface WireAgentTabsV1 {
  schema: 'agent-tabs/v1';
  agent: string;
  serving: string | null;
  replaced: 'playground'[];
  tabs: ({
    [k: string]: unknown;
  } & {
    extension: string;
    scope: 'user' | 'project';
    id: string;
    title: string;
    group: 'build' | 'evaluate' | 'ship' | 'operate';
    url?: string;
    action?: string;
    embed: boolean;
    icon?: string;
    startable: boolean;
    replaces?: 'playground';
  })[];
  notes: string[];
}

// ─── agents-list-events-v1.schema.json ───
export type WireAgentsListEventsV1 = {
  type: string;
  [k: string]: unknown;
};

// ─── agents-list-v1.schema.json ───
export interface WireAgentsListV1 {
  schema: 'agents-list/v1';
  rows: {
    agent: string;
    env?: string;
    deployment_id?: string;
    display_name?: string;
    target: (('local' | 'agent_runtime' | 'cloud_run' | 'gke' | 'other' | 'none') | string) & string;
    extension?: string;
    extension_label?: string;
    where: string;
    repo?: string;
    project?: string;
    state: string;
    state_kind?:
      'serving' | 'updating' | 'failed' | 'missing' | 'inactive' | 'not-deployed' | 'local' | 'unlisted' | 'unknown';
    you_can: ('view' | 'chat' | 'build' | 'eval' | 'deploy' | 'clone')[];
    /**
     * @deprecated
     */
    stage: 'Build' | 'Dev' | 'Staging' | 'Prod';
    tier?: 'dev' | 'staging' | 'prod' | null;
    tier_guessed?: boolean;
    order?: number;
    identity?: string;
    registered?: boolean;
    model?: string;
    lifecycle?: {
      stage: 'Build' | 'Evaluate' | 'Ship' | 'Operate' | null;
      entered_at?: string | null;
      gates: {
        stage: 'Build' | 'Evaluate' | 'Ship' | 'Operate';
        env?: string | null;
        passed: boolean;
        blocker?: 'no-eval' | 'not-deployed' | 'eval.regression' | 'eval.below_gate' | 'eval.inconclusive' | null;
        evidence?: {
          [k: string]: unknown;
        } | null;
      }[];
      blockers: {
        kind: string;
        signal_id?: string | null;
        reason: string;
      }[];
      next_action: {
        label: string;
        route: string;
        env?: string | null;
      } | null;
      loop: {
        closes: {
          done: boolean;
          evidence?: {
            [k: string]: unknown;
          } | null;
        };
        lap: number;
      };
    };
    attention?: boolean | string;
    approvals_waiting?: number;
    missing_role_hint?: string;
    framework?: string;
    harness?: string;
    region?: string;
    environments?: {
      name: string;
      tier: 'dev' | 'staging' | 'prod' | null;
    }[];
    protocols?: ('adk' | 'a2a')[];
    ref?: string;
    url?: string;
    service_url?: string;
    console_url?: string;
    create_time?: string;
    update_time?: string;
    active_revision?: string;
    deploy_state?: 'deploying' | 'ready' | 'failed';
    deploy_started_at?: string;
    deploy_error?: string;
    last_deploy_status?: 'succeeded' | 'failed';
    other_service?: boolean;
    has_evals?: boolean;
    has_traces?: boolean;
    fleet?: string;
    kind?: 'group' | 'agent' | 'team' | 'fleet' | 'actor';
    /**
     * @maxItems 8
     */
    details?: {
      label: string;
      value: string;
      tone?: 'neutral' | 'positive' | 'warning' | 'error';
    }[];
    /**
     * @maxItems 32
     */
    capabilities?: string[];
    cli_hints?: {
      [k: string]: string;
    };
  }[];
  notes?: string[];
  unread?: {
    source: string;
    label?: string;
    fleet?: string | null;
    reason: string;
  }[];
  project_ids?: {
    [k: string]: string;
  };
}

// ─── cli-activity-v1.schema.json ───
export type WireCliActivityV1 = {
  type: 'start' | 'end';
  invocation_id: string;
  ts: string;
  [k: string]: unknown;
} & (
  | {
      type?: 'start';
      invocation_id?: unknown;
      ts?: unknown;
      command: string;
      command_path: string | null;
      repo: string | null;
      cwd: string | null;
      agent: string | null;
      extension: string | null;
      caller: string;
      pid: number;
      agents_cli_version: string;
      job_id?: string;
    }
  | {
      type?: 'end';
      invocation_id?: unknown;
      ts?: unknown;
      exit_code: number;
      error_class: string | null;
      duration_ms: number;
      affects?: ('fleet' | 'lifecycle' | 'evals' | 'signals' | 'fleet_metrics' | 'session' | 'traces' | 'info')[];
    }
);

// ─── commands/deploy.schema.json ───
export type WireCommandsDeploy =
  | WireCommandsDeploy_DeployResult
  | WireCommandsDeploy_ErrorDocument
  | WireCommandsDeploy_ProgressEvent
  | WireCommandsDeploy_LogEvent
  | WireCommandsDeploy_ResultEvent
  | WireCommandsDeploy_ErrorEvent;
export type WireCommandsDeploy_NullableString = string | null;
export type WireCommandsDeploy_Timestamp = string;

export interface WireCommandsDeploy_DeployResult {
  schema: 'deploy/v1';
  agent: string;
  env: WireCommandsDeploy_NullableString;
  target: 'agent_runtime' | 'cloud_run' | 'gke';
  project: string;
  region: string;
  service_name: string;
  status: 'deployed' | 'started' | 'dry_run' | 'ready' | 'in_progress' | 'cleared';
  resource: WireCommandsDeploy_NullableString;
  url: WireCommandsDeploy_NullableString;
  console_url: WireCommandsDeploy_NullableString;
  operation: WireCommandsDeploy_NullableString;
  record: WireCommandsDeploy_NullableString;
  trajectories: WireCommandsDeploy_NullableString;
  record_warning?: WireCommandsDeploy_NullableString;
  observability?: 'off' | 'waiting' | 'on' | null;
}
export interface WireCommandsDeploy_ErrorDocument {
  error: WireCommandsDeploy_Error;
}
export interface WireCommandsDeploy_Error {
  code: string;
  message: string;
  exit_code: number;
  step?: string;
}
export interface WireCommandsDeploy_ProgressEvent {
  type: 'progress';
  ts: WireCommandsDeploy_Timestamp;
  step: 'validate' | 'register_start' | 'deploy' | 'write_record';
  message: string;
  current?: number;
  total?: number;
  data?: {
    [k: string]: unknown;
  };
}
export interface WireCommandsDeploy_LogEvent {
  type: 'log';
  ts: WireCommandsDeploy_Timestamp;
  level: 'debug' | 'info' | 'warning' | 'error';
  source: string;
  message: string;
}
export interface WireCommandsDeploy_ResultEvent {
  type: 'result';
  ts: WireCommandsDeploy_Timestamp;
  data: WireCommandsDeploy_DeployResult;
}
export interface WireCommandsDeploy_ErrorEvent {
  type: 'error';
  ts: WireCommandsDeploy_Timestamp;
  error: WireCommandsDeploy_Error;
}

// ─── commands/deployments-alerts.schema.json ───
export type WireCommandsDeploymentsAlerts_Preset = 'error-rate' | 'latency-p95' | null;

export interface WireCommandsDeploymentsAlerts {
  schema: 'deployments-alerts/v1';
  action: 'list' | 'create' | 'sync';
  agent: string;
  env?: string | null;
  project?: string | null;
  region?: string | null;
  target?: 'cloud_run' | 'agent_runtime' | 'gke' | 'other' | null;
  console_url?: string | null;
  policies: WireCommandsDeploymentsAlerts_Policy[];
  changes?: WireCommandsDeploymentsAlerts_Change[];
  notes: string[];
}
export interface WireCommandsDeploymentsAlerts_Policy {
  name: string;
  display_name: string;
  preset?: WireCommandsDeploymentsAlerts_Preset;
  managed: boolean;
  enabled: boolean;
  threshold?: number | null;
  unit?: string | null;
  console_url?: string | null;
  open_alerts?: number;
}
export interface WireCommandsDeploymentsAlerts_Change {
  policy_name: string;
  preset?: WireCommandsDeploymentsAlerts_Preset;
  operation: 'created' | 'updated' | 'unchanged' | 'skipped_unmanaged';
  reason?: string;
}

// ─── commands/deployments-list.schema.json ───
export interface WireCommandsDeploymentsList {
  schema: 'deployments-list/v1';
  project: string;
  region?: string | null;
  agent_filter?: string | null;
  deployments: WireCommandsDeploymentsList_Deployment[];
  notes: string[];
}
export interface WireCommandsDeploymentsList_Deployment {
  id: string;
  agent?: string | null;
  env?: string | null;
  target: (('agent_runtime' | 'cloud_run' | 'gke' | 'other') | string) & string;
  project: string;
  region: string;
  resource: string;
  display_name?: string | null;
  service_url?: string | null;
  console_url?: string | null;
  create_time?: string | null;
  update_time?: string | null;
  state: 'serving' | 'updating' | 'failed' | 'missing' | 'no access' | 'unlisted' | 'unknown';
  live_state?: 'serving' | 'updating' | 'failed' | 'missing' | 'no access' | 'unknown' | null;
  you_can: ('view' | 'chat' | 'build' | 'eval' | 'deploy' | 'clone')[];
  missing_role_hint?: string;
  match_source?: 'catalog' | 'deployment_metadata' | 'label_or_name' | null;
  local_path?: string | null;
  ref?: string | null;
  framework?: string | null;
  identity?: string | null;
  labels?: {
    [k: string]: string;
  };
  onboarding_hint?: string | null;
}

// ─── commands/deployments-logs.schema.json ───
export interface WireCommandsDeploymentsLogs {
  schema: 'deployments-logs/v1';
  project?: string;
  agent?: string | null;
  env?: string | null;
  target?: 'agent_runtime' | 'cloud_run';
  resource?: string;
  entries: WireCommandsDeploymentsLogs_Entry[];
  nextPageToken?: string;
  next_page_token?: string;
  filter?: string;
  consoleUrl?: string;
  telemetry?: WireCommandsDeploymentsLogs_Telemetry;
  notes?: string[];
}
export interface WireCommandsDeploymentsLogs_Entry {
  id: string;
  timestamp: string;
  severity: string;
  message: string;
  log: string;
  revision?: string;
  instance?: string;
  trace?: string;
  httpRequest?: {
    method?: string;
    path?: string;
    status?: number;
    latencyMs?: number;
  };
  payload?: {
    [k: string]: unknown;
  };
  labels?: {
    [k: string]: string;
  };
}
export interface WireCommandsDeploymentsLogs_Telemetry {
  state: 'enabled' | 'off' | 'unknown';
  reason?: 'none' | 'api_disabled' | 'agent_telemetry_disabled' | 'otel_sdk_disabled' | 'unknown';
  api?: string;
  project?: string;
  enable_command?: string;
}

// ─── commands/deployments-revisions.schema.json ───
export interface WireCommandsDeploymentsRevisions {
  schema: 'revisions/v1';
  agent: string;
  env: string;
  target?: 'agent_runtime' | 'cloud_run' | 'gke' | 'other';
  resource?: string;
  endpoint?: string;
  endpoint_source?: 'service_uri' | 'record';
  protocols?: ('adk' | 'a2a')[];
  app_name?: string;
  current?: string;
  traffic: {
    revision: string;
    percent: number;
    tag?: string;
  }[];
  /**
   * @maxItems 10
   */
  revisions: WireCommandsDeploymentsRevisions_Revision[];
  notes?: string[];
}
export interface WireCommandsDeploymentsRevisions_Revision {
  id: string;
  created: string;
  state: 'serving' | 'ready' | 'pending' | 'failed' | 'retired' | 'unknown';
  ref?: string;
  image?: string;
  deployed_by?: string;
  cpu?: string;
  memory?: string;
  min_instances?: number;
  max_instances?: number;
  concurrency?: number;
  timeout?: string;
  port?: number;
  service_account?: string;
  identity_type?: string;
  ingress?: string;
  framework?: string;
  env_keys?: string[];
  secret_keys?: string[];
}

// ─── commands/deployments-trace.schema.json ───
export type WireCommandsDeploymentsTrace =
  | WireCommandsDeploymentsTrace_Atif1
  | WireCommandsDeploymentsTrace_Atif2Trajectory
  | WireCommandsDeploymentsTrace_Atif2Bundle;

export interface WireCommandsDeploymentsTrace_Atif1 {
  schema_version: string;
  session_id: string;
  agent: {
    name: string;
    version?: string;
    model_name?: string;
    extra?: {
      [k: string]: unknown;
    };
    [k: string]: unknown;
  };
  steps: WireCommandsDeploymentsTrace_Step[];
  final_metrics?: {
    total_prompt_tokens?: number;
    total_completion_tokens?: number;
    total_cached_tokens?: number;
    total_cost_usd?: number;
    total_steps?: number;
    [k: string]: unknown;
  };
  notes?: string;
  extra?: {
    source?: (('cloud_trace' | 'bigquery' | 'gcs' | 'file' | 'local') | string) & string;
    content_captured?: boolean;
    bigquery_provisioned?: boolean;
    losses?: string[];
    reader_notes?: string[];
    [k: string]: unknown;
  };
  [k: string]: unknown;
}
export interface WireCommandsDeploymentsTrace_Step {
  step_id: number;
  timestamp?: string;
  source: 'system' | 'user' | 'agent';
  model_name?: string;
  message:
    | string
    | {
        [k: string]: unknown;
      }[];
  reasoning_content?: string;
  tool_calls?: {
    tool_call_id: string;
    function_name: string;
    arguments: {
      [k: string]: unknown;
    };
    [k: string]: unknown;
  }[];
  observation?: {
    results?: {
      source_call_id?: string;
      content?:
        | string
        | {
            [k: string]: unknown;
          }[];
      extra?: {
        [k: string]: unknown;
      };
      [k: string]: unknown;
    }[];
    [k: string]: unknown;
  };
  metrics?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    cached_tokens?: number;
    cost_usd?: number;
    [k: string]: unknown;
  };
  extra?: {
    [k: string]: unknown;
  };
  [k: string]: unknown;
}
export interface WireCommandsDeploymentsTrace_Atif2Trajectory {
  schema_version: string;
  schema_kind: 'trajectory';
  session_id: string;
  trajectory_id: string;
  parent_trajectory_id?: string;
  parent_reason?: string;
  parent_action_id?: string;
  parent_step_id?: number;
  ancestor_trajectory_ids?: string[];
  child_trajectory_ids?: string[];
  trajectory_depth?: number;
  start_time?: string;
  end_time?: string;
  agent: {
    name: string;
    version?: string;
    model?: {
      [k: string]: unknown;
    };
    [k: string]: unknown;
  };
  steps: WireCommandsDeploymentsTrace_Atif2Step[];
  step_count?: number;
  final_metrics?: {
    total_input_tokens?: number;
    total_output_tokens?: number;
    total_cache_read_tokens?: number;
    total_reasoning_tokens?: number;
    total_cost_usd?: number;
    cost_source?: string;
    total_steps?: number;
    total_llm_calls?: number;
    total_duration_ms?: number;
    extensions?: WireCommandsDeploymentsTrace_Ext;
    [k: string]: unknown;
  };
  notes?: string;
  extensions?: WireCommandsDeploymentsTrace_Ext;
  [k: string]: unknown;
}
export interface WireCommandsDeploymentsTrace_Atif2Step {
  step_id: number;
  source: 'system' | 'user' | 'agent';
  start_time?: string;
  end_time?: string;
  model?: {
    name?: string;
    [k: string]: unknown;
  };
  content?: WireCommandsDeploymentsTrace_Atif2Part[];
  actions?: WireCommandsDeploymentsTrace_Atif2Action[];
  stop_reason?: string;
  error?: string;
  metrics?: WireCommandsDeploymentsTrace_Atif2Metrics;
  extensions?: WireCommandsDeploymentsTrace_Ext;
  [k: string]: unknown;
}
export interface WireCommandsDeploymentsTrace_Atif2Part {
  type: 'text' | 'reasoning' | 'data' | 'image' | 'audio' | 'video' | 'document' | 'action';
  text?: string;
  reasoning?: {
    [k: string]: unknown;
  };
  data?: {
    [k: string]: unknown;
  };
  source?: {
    [k: string]: unknown;
  };
  action_id?: string;
  [k: string]: unknown;
}
export interface WireCommandsDeploymentsTrace_Atif2Action {
  action_id: string;
  type?: string;
  name?: string;
  arguments?: {
    [k: string]: unknown;
  };
  output?: WireCommandsDeploymentsTrace_Atif2Part[];
  errored?: boolean;
  start_time?: string;
  end_time?: string;
  canonical?: {
    [k: string]: unknown;
  };
  extensions?: WireCommandsDeploymentsTrace_Ext;
  [k: string]: unknown;
}
export interface WireCommandsDeploymentsTrace_Ext {
  [k: string]: {
    [k: string]: unknown;
  };
}
export interface WireCommandsDeploymentsTrace_Atif2Metrics {
  input_tokens?: number;
  output_tokens?: number;
  cache_read_tokens?: number;
  cache_write_tokens?: number;
  reasoning_tokens?: number;
  cost_usd?: number;
  cost_source?: string;
  [k: string]: unknown;
}
export interface WireCommandsDeploymentsTrace_Atif2Bundle {
  schema_version: string;
  schema_kind: 'bundle';
  session_id: string;
  /**
   * @minItems 1
   */
  trajectories: WireCommandsDeploymentsTrace_Atif2Trajectory[];
  final_metrics?: {
    [k: string]: unknown;
  };
  start_time?: string;
  end_time?: string;
  extensions?: WireCommandsDeploymentsTrace_Ext;
  [k: string]: unknown;
}

// ─── commands/deployments-traces.schema.json ───
export interface WireCommandsDeploymentsTraces {
  schema: 'trace-list/v1';
  agent: string;
  env?: string;
  source: (('cloud_trace' | 'bigquery' | 'gcs' | 'file' | 'local') | string) & string;
  content_captured: boolean;
  bigquery_provisioned: boolean;
  location?: {
    kind: 'cloud_trace' | 'bigquery' | 'gcs' | 'local';
    uri: string;
  };
  traces: WireCommandsDeploymentsTraces_Trace[];
  next_page_token?: string;
  telemetry?: WireCommandsDeploymentsTraces_Telemetry;
  observability?: WireCommandsDeploymentsTraces_Observability;
  notes?: string[];
}
export interface WireCommandsDeploymentsTraces_Trace {
  id: string;
  start: string;
  duration_ms?: number;
  status: 'ok' | 'error' | 'unknown';
  source: 'deployed' | 'eval' | 'local';
  title?: string;
  session_id?: string;
  steps?: number;
  turns?: number;
  errors?: number;
  input_tokens?: number;
  output_tokens?: number;
  cost_usd?: number;
  model?: string;
  schema_version?: string;
}
export interface WireCommandsDeploymentsTraces_Telemetry {
  state: 'enabled' | 'off' | 'unknown';
  reason?: 'none' | 'api_disabled' | 'agent_telemetry_disabled' | 'otel_sdk_disabled' | 'unknown';
  api?: string;
  project?: string;
  enable_command?: string;
}
export interface WireCommandsDeploymentsTraces_Observability {
  state: 'off' | 'waiting' | 'on';
  backend?: string;
  dataset?: string;
  reason?: string;
  action_command?: string;
}

// ─── commands/eval-annotate.schema.json ───
export interface WireCommandsEvalAnnotate {
  schema: 'eval-annotate/v1';
  run_id: string;
  labels_file: string;
  synced_uri?: string;
  label: {
    annotation_id: string;
    trajectory_id: string;
    trajectory_version?: string;
    step_number?: number;
    step_number_end?: number;
    action_id?: string;
    key: string;
    producer: {
      type: 'HUMAN';
      identifier: string;
    };
    score?: number;
    verdict?: 'POSITIVE' | 'NEGATIVE' | 'INFORMATIONAL' | 'NEEDS_REVIEW';
    comment?: string;
    data: {
      role: 'ANNOTATOR' | 'ADJUDICATOR';
      judge_visible: boolean;
      child_trajectory_id?: string;
    };
    references: {
      run_id: string;
      case_id: string;
      supersedes?: string;
    };
    /**
     * @minItems 1
     */
    tags?: string[];
    create_time: string;
  };
}

// ─── commands/eval-dataset-list.schema.json ───
export interface WireCommandsEvalDatasetList {
  schema: 'eval-dataset-list/v1';
  agent: string | null;
  datasets: WireCommandsEvalDatasetList_DatasetSummary[];
  notes: string[];
}
export interface WireCommandsEvalDatasetList_DatasetSummary {
  id: string;
  name: string;
  format: 'adk-evalset' | 'agents-cli' | 'eval-rfc';
  path: string;
  version: string;
  case_count: number;
  description?: string | null;
  tags: string[];
  aliases?: string[];
  updated_at?: string | null;
}

// ─── commands/eval-dataset-show.schema.json ───
export interface WireCommandsEvalDatasetShow {
  schema: 'eval-dataset-show/v1';
  agent: string | null;
  dataset: WireCommandsEvalDatasetShow_DatasetDetail;
  notes: string[];
}
export interface WireCommandsEvalDatasetShow_DatasetDetail {
  id: string;
  name: string;
  format: 'adk-evalset' | 'agents-cli' | 'eval-rfc';
  path: string;
  version: string;
  case_count: number;
  aliases?: string[];
  metadata: {
    format_version?: number;
    name?: string;
    description?: string;
    owners?: string[];
    [k: string]: unknown;
  };
  cases: WireCommandsEvalDatasetShow_EvalCase[];
}
export interface WireCommandsEvalDatasetShow_EvalCase {
  eval_case_id: string;
  case_version: string;
  prompt?: string | null;
  agent_data?: {
    [k: string]: unknown;
  } | null;
  reference?: WireCommandsEvalDatasetShow_Reference;
  rubric_groups?: {
    [k: string]: unknown;
  };
  session?: {
    [k: string]: unknown;
  } | null;
  user_scenario?: {
    [k: string]: unknown;
  } | null;
  metadata: {
    tags?: string[];
    split?: string;
    source?: string;
    adk?: {
      [k: string]: unknown;
    };
    [k: string]: unknown;
  };
}
export interface WireCommandsEvalDatasetShow_Reference {
  response?: string | null;
  tool_calls?: WireCommandsEvalDatasetShow_ToolCall[];
  turns?: WireCommandsEvalDatasetShow_ReferenceTurn[];
  final_state?: {
    [k: string]: unknown;
  };
}
export interface WireCommandsEvalDatasetShow_ToolCall {
  name: string;
  args: {
    [k: string]: unknown;
  };
}
export interface WireCommandsEvalDatasetShow_ReferenceTurn {
  user: string;
  response?: string | null;
  tool_calls?: WireCommandsEvalDatasetShow_ToolCall[];
  rubrics?: {
    [k: string]: unknown;
  }[];
}

// ─── commands/eval-experiment-delete.schema.json ───
export interface WireCommandsEvalExperimentDelete {
  schema: 'eval-experiment-delete/v1';
  experiment_id: string;
  deleted: true;
}

// ─── commands/eval-experiment.schema.json ───
export interface WireCommandsEvalExperiment {
  schema: 'eval-experiment/v1';
  experiment_id: string;
  display_name: string | null;
  description?: string | null;
  dataset_id: string;
  dataset_version: string | null;
  baseline_run_id: string | null;
  /**
   * @minItems 1
   */
  run_ids: string[];
  created_at: string | null;
  updated_at: string | null;
  acc_url?: string | null;
  team_url?: string | null;
}

// ─── commands/eval-experiments-list.schema.json ───
export interface WireCommandsEvalExperimentsList {
  schema: 'eval-experiments-list/v1';
  agent: string | null;
  experiments: WireCommandsEvalExperimentsList_ExperimentRecord[];
  notes: string[];
}
export interface WireCommandsEvalExperimentsList_ExperimentRecord {
  experiment_id: string;
  display_name: string | null;
  description?: string | null;
  dataset_id: string;
  dataset_version: string | null;
  baseline_run_id: string | null;
  /**
   * @minItems 1
   */
  run_ids: string[];
  created_at: string | null;
  updated_at: string | null;
}

// ─── commands/eval-export.schema.json ───
export interface WireCommandsEvalExport {
  schema: 'eval-export/v1';
  home_project: string;
  published: {
    run_id: string;
    agent: string;
    uri: string;
    skipped: string[];
    unpushed_commit: string | null;
  }[];
  failed: {
    run_id: string;
    bundle_dir: string;
    error: string;
  }[];
  labels_synced?: {
    file: string;
    agent: string;
    uri: string;
    appended_count: number;
  }[];
  labels_failed?: {
    file: string;
    error: string;
  }[];
  notes: string[];
}

// ─── commands/eval-generate.schema.json ───
export type WireCommandsEvalGenerate = WireCommandsEvalGenerate_GenerateResult | WireCommandsEvalGenerate_ErrorDocument;

export interface WireCommandsEvalGenerate_GenerateResult {
  schema: 'eval-generate/v1';
  format: 'atif' | 'agentdata' | 'legacy';
  replay: 'turns' | 'history';
  batch_id: string | null;
  runs: WireCommandsEvalGenerate_GeneratedRun[];
  traces_path: string | null;
}
export interface WireCommandsEvalGenerate_GeneratedRun {
  run_id: string;
  bundle_dir: string;
  dataset_id: string;
  dataset_path: string;
  trajectory_format: 'atif' | 'agentdata';
  replay: 'turns' | 'history';
  total_trials: number;
  ok_trials: number;
  agent_errors: number;
}
export interface WireCommandsEvalGenerate_ErrorDocument {
  error: WireCommandsEvalGenerate_Error;
}
export interface WireCommandsEvalGenerate_Error {
  code: string;
  message: string;
  exit_code: number;
  step?: string;
}

// ─── commands/eval-grade.schema.json ───
export interface WireCommandsEvalGrade {
  schema: 'eval-grade/v1';
  run_id: string;
  bundle_dir: string;
  revision: number;
  status: 'PASS' | 'FAIL' | 'INCONCLUSIVE' | null;
  exit_code: 0 | 1 | 2;
  verdict_line: string;
  counts: {
    cases: number;
    passed_cases: number;
    failed_cases: number;
    not_evaluated_cases: number;
    crashed_trials: number;
    judge_errors: number;
  };
  metrics: {
    key: string;
    trials: number;
    mean?: number;
    pass_rate?: number;
  }[];
  reasons: string[];
}

// ─── commands/eval-labels-list.schema.json ───
export interface WireCommandsEvalLabelsList {
  schema: 'eval-labels-list/v1';
  run_id: string;
  labels: {
    annotation_id: string;
    trajectory_id: string;
    trajectory_version?: string;
    step_number?: number;
    step_number_end?: number;
    action_id?: string;
    key: string;
    producer: {
      type: 'HUMAN' | 'EXTERNAL';
      identifier: string;
      [k: string]: unknown;
    };
    score?: number;
    verdict?: 'POSITIVE' | 'NEGATIVE' | 'INFORMATIONAL' | 'NEEDS_REVIEW';
    comment?: string;
    metrics?: {
      [k: string]: unknown;
    };
    data?: {
      [k: string]: unknown;
    };
    references?: {
      [k: string]: unknown;
    };
    tags?: string[];
    create_time?: string;
    [k: string]: unknown;
  }[];
  label_sources: {
    /**
     * @minItems 1
     */
    [k: string]: string[];
  };
  superseded_ids: string[];
  total_count: number;
  active_count: number;
  sources: string[];
  notes: string[];
}

// ─── commands/eval-run-labels.schema.json ───
export interface WireCommandsEvalRunLabels {
  schema: 'eval-run-labels/v1';
  run_id: string;
  labels: {
    [k: string]: string;
  };
}

// ─── commands/eval-run.schema.json ───
export type WireCommandsEvalRun =
  | WireCommandsEvalRun_EvalRunSummary
  | WireCommandsEvalRun_ErrorDocument
  | WireCommandsEvalRun_ProgressEvent
  | WireCommandsEvalRun_LogEvent
  | WireCommandsEvalRun_ResultEvent
  | WireCommandsEvalRun_ErrorEvent;
export type WireCommandsEvalRun_Timestamp = string;

export interface WireCommandsEvalRun_EvalRunSummary {
  schema: 'eval-run/v1';
  status: 'completed';
  verdict?: 'PASS' | 'FAIL' | 'INCONCLUSIVE' | null;
  traces_path: string | null;
  result_path: string | null;
  published_uri?: string | null;
  team_url?: string | null;
  run: WireCommandsEvalRun_RunRecord | null;
  cases: WireCommandsEvalRun_CaseResult[];
  error: null;
}
export interface WireCommandsEvalRun_RunRecord {
  run_id: string;
  kind: 'inference' | 'inference_and_grade' | 'grade' | 'convert';
  state: 'RUNNING' | 'COMPLETED' | 'FAILED' | 'STOPPED';
  verdict?: 'PASS' | 'FAIL' | 'INCONCLUSIVE';
  engine: string;
  engine_version?: string | null;
  trajectory_format: 'atif' | 'agentdata';
  experiment?: string | null;
  batch_id?: string | null;
  display_name?: string | null;
  created_at?: string | null;
  finished_at?: string | null;
  source_path?: string | null;
  revision?: number;
  n_retries?: number;
  updated_at?: string | null;
  error_rate?: number | null;
  error?: string | null;
  inference?: {
    model?: string | null;
    configured_model?: string | null;
    trials_per_case?: number;
  };
  agent: {
    name: string;
    framework?: string | null;
    model?: string | null;
    definition_version?: string | null;
    definition_scope?: {
      [k: string]: unknown;
    } | null;
    config?: {
      [k: string]: unknown;
    } | null;
  };
  code: {
    repository?: string | null;
    commit: string | null;
    branch?: string | null;
    dirty: boolean | null;
    changed_files?: string[] | null;
  };
  dataset: {
    id: string;
    name: string;
    version?: string | null;
    case_count?: number | null;
  };
  metrics: WireCommandsEvalRun_MetricSummary[];
  counts: {
    total: number;
    passed: number;
    failed: number;
    errored: number;
    infra_excluded: number;
    scored?: number;
    scheduled?: number;
    trajectories?: number;
    agent_errors?: number;
    graded?: number;
    judge_errors?: number;
    cases_total?: number;
    cases_passed?: number;
    cases_failed?: number;
  };
  usage: {
    input_tokens?: number | null;
    cache_tokens?: number | null;
    output_tokens?: number | null;
    retry_input_tokens?: number | null;
    retry_cache_tokens?: number | null;
    retry_output_tokens?: number | null;
    retry_seconds?: number | null;
    cost_usd?: number | null;
    duration_seconds?: number | null;
    timed_trials?: number | null;
  };
  labels: {
    [k: string]: string;
  };
}
export interface WireCommandsEvalRun_MetricSummary {
  name: string;
  producer: 'EVALUATOR_MODEL' | 'DETERMINISTIC_RULE' | 'BENCHMARK_ORACLE';
  threshold?: number | null;
  mean?: number | null;
  pass_rate?: number | null;
  kind?: string;
  version?: string;
  direction?: 'higher' | 'lower';
  unit?: string;
  /**
   * @minItems 2
   * @maxItems 2
   */
  scale?: number[];
  config?: {
    [k: string]: unknown;
  } | null;
}
export interface WireCommandsEvalRun_CaseResult {
  case_id: string;
  sample_index: number;
  outcome: 'pass' | 'fail' | 'error' | 'infra' | 'scored';
  status: 'OK' | 'AGENT_ERROR' | 'JUDGE_ERROR' | 'INFRA_EXCLUDED';
  trajectory_id: string;
  excluded_reason?: string | null;
  error?: string | null;
  duration_seconds?: number | null;
  n_attempts?: number | null;
  usage?: {
    input_tokens?: number | null;
    cache_tokens?: number | null;
    output_tokens?: number | null;
    retry_input_tokens?: number | null;
    retry_cache_tokens?: number | null;
    retry_output_tokens?: number | null;
    retry_seconds?: number | null;
    cost_usd?: number | null;
    cost_split?: {
      uncached: number;
      cached: number;
      output: number;
    } | null;
    calls?: number | null;
    reasoning_tokens?: number | null;
  };
  annotations: WireCommandsEvalRun_Annotation[];
}
export interface WireCommandsEvalRun_Annotation {
  key: string;
  producer: 'EVALUATOR_MODEL' | 'DETERMINISTIC_RULE' | 'BENCHMARK_ORACLE' | 'HUMAN' | 'EXTERNAL';
  verdict: 'POSITIVE' | 'NEGATIVE' | 'INFORMATIONAL' | 'NEEDS_REVIEW';
  score?: number | null;
  threshold?: number | null;
  passed?: boolean | null;
  comment?: string | null;
}
export interface WireCommandsEvalRun_ErrorDocument {
  error: WireCommandsEvalRun_Error;
}
export interface WireCommandsEvalRun_Error {
  code: string;
  message: string;
  exit_code: number;
  step?: string;
}
export interface WireCommandsEvalRun_ProgressEvent {
  type: 'progress';
  ts: WireCommandsEvalRun_Timestamp;
  step: 'generate' | 'grade';
  message: string;
  current?: number;
  total?: number;
}
export interface WireCommandsEvalRun_LogEvent {
  type: 'log';
  ts: WireCommandsEvalRun_Timestamp;
  level: 'debug' | 'info' | 'warning' | 'error';
  source: string;
  message: string;
}
export interface WireCommandsEvalRun_ResultEvent {
  type: 'result';
  ts: WireCommandsEvalRun_Timestamp;
  data: WireCommandsEvalRun_EvalRunSummary;
}
export interface WireCommandsEvalRun_ErrorEvent {
  type: 'error';
  ts: WireCommandsEvalRun_Timestamp;
  error: WireCommandsEvalRun_Error;
}

// ─── commands/eval-runs-list.schema.json ───
export interface WireCommandsEvalRunsList {
  schema: 'eval-runs-list/v1';
  agent: string | null;
  runs: WireCommandsEvalRunsList_RunRecord[];
  notes: string[];
  cases?: {
    [k: string]: WireCommandsEvalRunsList_CaseResult[];
  };
}
export interface WireCommandsEvalRunsList_RunRecord {
  run_id: string;
  kind: 'inference' | 'inference_and_grade' | 'grade' | 'convert';
  state: 'RUNNING' | 'COMPLETED' | 'FAILED' | 'STOPPED';
  verdict?: 'PASS' | 'FAIL' | 'INCONCLUSIVE' | null;
  eval_verdict?: {
    verdict: 'passing' | 'regressed' | 'below_gate';
    baseline_run_id: string | null;
    dataset_changed: boolean;
    all_crashed: boolean;
  } | null;
  engine: string;
  engine_version?: string | null;
  trajectory_format: 'atif' | 'agentdata';
  experiment?: string | null;
  batch_id?: string | null;
  display_name?: string | null;
  created_at?: string | null;
  finished_at?: string | null;
  source_path?: string | null;
  revision?: number;
  n_retries?: number;
  updated_at?: string | null;
  error_rate?: number | null;
  error?: string | null;
  inference?: {
    model?: string | null;
    configured_model?: string | null;
    trials_per_case?: number;
  };
  agent: {
    name: string;
    framework?: string | null;
    model?: string | null;
    definition_version?: string | null;
    definition_scope?: {
      [k: string]: unknown;
    } | null;
    config?: {
      [k: string]: unknown;
    } | null;
  };
  code: {
    repository?: string | null;
    commit: string | null;
    branch?: string | null;
    dirty: boolean | null;
    changed_files?: string[] | null;
  };
  dataset: {
    id: string;
    name: string;
    version?: string | null;
    case_count?: number | null;
  };
  metrics: WireCommandsEvalRunsList_MetricSummary[];
  counts: {
    total: number;
    passed: number;
    failed: number;
    errored: number;
    infra_excluded: number;
    scored?: number;
    scheduled?: number;
    trajectories?: number;
    agent_errors?: number;
    graded?: number;
    judge_errors?: number;
    cases_total?: number;
    cases_passed?: number;
    cases_failed?: number;
  };
  usage: {
    input_tokens?: number | null;
    cache_tokens?: number | null;
    output_tokens?: number | null;
    retry_input_tokens?: number | null;
    retry_cache_tokens?: number | null;
    retry_output_tokens?: number | null;
    retry_seconds?: number | null;
    cost_usd?: number | null;
    duration_seconds?: number | null;
    timed_trials?: number | null;
  };
  labels: {
    [k: string]: string;
  };
  conversion_incomplete?: boolean;
  conversion_notes?: string[];
  scoring_mode?: 'binary' | 'graded';
  runnable_locally?: boolean;
  is_control?: boolean;
  job_id?: string;
}
export interface WireCommandsEvalRunsList_MetricSummary {
  name: string;
  producer: 'EVALUATOR_MODEL' | 'DETERMINISTIC_RULE' | 'BENCHMARK_ORACLE';
  threshold?: number | null;
  mean?: number | null;
  pass_rate?: number | null;
  kind?: string;
  version?: string;
  direction?: 'higher' | 'lower';
  unit?: string;
  /**
   * @minItems 2
   * @maxItems 2
   */
  scale?: number[];
  config?: {
    [k: string]: unknown;
  } | null;
}
export interface WireCommandsEvalRunsList_CaseResult {
  case_id: string;
  sample_index: number;
  outcome: 'pass' | 'fail' | 'error' | 'infra' | 'scored';
  status: 'OK' | 'AGENT_ERROR' | 'JUDGE_ERROR' | 'INFRA_EXCLUDED';
  trajectory_id: string;
  excluded_reason?: string | null;
  error?: string | null;
  duration_seconds?: number | null;
  n_attempts?: number | null;
  usage?: {
    input_tokens?: number | null;
    cache_tokens?: number | null;
    output_tokens?: number | null;
    retry_input_tokens?: number | null;
    retry_cache_tokens?: number | null;
    retry_output_tokens?: number | null;
    retry_seconds?: number | null;
    cost_usd?: number | null;
    duration_seconds?: number | null;
    timed_trials?: number | null;
    cost_split?: {
      uncached: number;
      cached: number;
      output: number;
    } | null;
    calls?: number | null;
    reasoning_tokens?: number | null;
  };
  annotations: WireCommandsEvalRunsList_Annotation[];
}
export interface WireCommandsEvalRunsList_Annotation {
  key: string;
  producer: 'EVALUATOR_MODEL' | 'DETERMINISTIC_RULE' | 'BENCHMARK_ORACLE' | 'HUMAN' | 'EXTERNAL';
  verdict: 'POSITIVE' | 'NEGATIVE' | 'INFORMATIONAL' | 'NEEDS_REVIEW';
  score?: number | null;
  threshold?: number | null;
  passed?: boolean | null;
  comment?: string | null;
}

// ─── commands/eval-runs-show.schema.json ───
export interface WireCommandsEvalRunsShow {
  schema: 'eval-runs-show/v1';
  run: WireCommandsEvalRunsShow_RunRecord;
  cases: WireCommandsEvalRunsShow_CaseResult[];
  notes: string[];
}
export interface WireCommandsEvalRunsShow_RunRecord {
  run_id: string;
  kind: 'inference' | 'inference_and_grade' | 'grade' | 'convert';
  state: 'RUNNING' | 'COMPLETED' | 'FAILED' | 'STOPPED';
  verdict?: 'PASS' | 'FAIL' | 'INCONCLUSIVE' | null;
  eval_verdict?: {
    verdict: 'passing' | 'regressed' | 'below_gate';
    baseline_run_id: string | null;
    dataset_changed: boolean;
    all_crashed: boolean;
  } | null;
  engine: string;
  engine_version?: string | null;
  trajectory_format: 'atif' | 'agentdata';
  experiment?: string | null;
  batch_id?: string | null;
  display_name?: string | null;
  created_at?: string | null;
  finished_at?: string | null;
  source_path?: string | null;
  revision?: number;
  n_retries?: number;
  updated_at?: string | null;
  error_rate?: number | null;
  error?: string | null;
  inference?: {
    model?: string | null;
    configured_model?: string | null;
    trials_per_case?: number;
  };
  agent: {
    name: string;
    framework?: string | null;
    model?: string | null;
    definition_version?: string | null;
    definition_scope?: {
      [k: string]: unknown;
    } | null;
    config?: {
      [k: string]: unknown;
    } | null;
  };
  code: {
    repository?: string | null;
    commit: string | null;
    branch?: string | null;
    dirty: boolean | null;
    changed_files?: string[] | null;
  };
  dataset: {
    id: string;
    name: string;
    version?: string | null;
    case_count?: number | null;
  };
  metrics: WireCommandsEvalRunsShow_MetricSummary[];
  counts: {
    total: number;
    passed: number;
    failed: number;
    errored: number;
    infra_excluded: number;
    scored?: number;
    scheduled?: number;
    trajectories?: number;
    agent_errors?: number;
    graded?: number;
    judge_errors?: number;
    cases_total?: number;
    cases_passed?: number;
    cases_failed?: number;
  };
  usage: {
    input_tokens?: number | null;
    cache_tokens?: number | null;
    output_tokens?: number | null;
    retry_input_tokens?: number | null;
    retry_cache_tokens?: number | null;
    retry_output_tokens?: number | null;
    retry_seconds?: number | null;
    cost_usd?: number | null;
    duration_seconds?: number | null;
    timed_trials?: number | null;
  };
  labels: {
    [k: string]: string;
  };
  conversion_incomplete?: boolean;
  conversion_notes?: string[];
  scoring_mode?: 'binary' | 'graded';
  runnable_locally?: boolean;
  is_control?: boolean;
  job_id?: string;
}
export interface WireCommandsEvalRunsShow_MetricSummary {
  name: string;
  producer: 'EVALUATOR_MODEL' | 'DETERMINISTIC_RULE' | 'BENCHMARK_ORACLE';
  threshold?: number | null;
  mean?: number | null;
  pass_rate?: number | null;
  kind?: string;
  version?: string;
  direction?: 'higher' | 'lower';
  unit?: string;
  /**
   * @minItems 2
   * @maxItems 2
   */
  scale?: number[];
  config?: {
    [k: string]: unknown;
  } | null;
}
export interface WireCommandsEvalRunsShow_CaseResult {
  case_id: string;
  sample_index: number;
  outcome: 'pass' | 'fail' | 'error' | 'infra' | 'scored';
  status: 'OK' | 'AGENT_ERROR' | 'JUDGE_ERROR' | 'INFRA_EXCLUDED';
  trajectory_id: string;
  excluded_reason?: string | null;
  error?: string | null;
  duration_seconds?: number | null;
  n_attempts?: number | null;
  usage?: {
    input_tokens?: number | null;
    cache_tokens?: number | null;
    output_tokens?: number | null;
    retry_input_tokens?: number | null;
    retry_cache_tokens?: number | null;
    retry_output_tokens?: number | null;
    retry_seconds?: number | null;
    cost_usd?: number | null;
    duration_seconds?: number | null;
    timed_trials?: number | null;
    cost_split?: {
      uncached: number;
      cached: number;
      output: number;
    } | null;
    calls?: number | null;
    reasoning_tokens?: number | null;
  };
  annotations: WireCommandsEvalRunsShow_Annotation[];
}
export interface WireCommandsEvalRunsShow_Annotation {
  key: string;
  producer: 'EVALUATOR_MODEL' | 'DETERMINISTIC_RULE' | 'BENCHMARK_ORACLE' | 'HUMAN' | 'EXTERNAL';
  verdict: 'POSITIVE' | 'NEGATIVE' | 'INFORMATIONAL' | 'NEEDS_REVIEW';
  score?: number | null;
  threshold?: number | null;
  passed?: boolean | null;
  comment?: string | null;
}

// ─── commands/eval-runs-summary.schema.json ───
export interface WireCommandsEvalRunsSummary {
  schema: 'eval-runs-summary/v1';
  agents: {
    schema: 'eval-runs-list/v1';
    agent: string | null;
    runs: unknown[];
    notes: string[];
    [k: string]: unknown;
  }[];
  errors: {
    agent: string;
    message: string;
  }[];
  unread?: {
    source: string;
    label?: string;
    fleet?: string | null;
    reason: string;
  }[];
}

// ─── commands/eval-runs-trajectory.schema.json ───
export interface WireCommandsEvalRunsTrajectory {
  schema: 'eval-trajectory/v1';
  run_id: string;
  trajectory_id: string;
  format: string | null;
  trajectory: {
    [k: string]: unknown;
  } | null;
  source_path?: string | null;
  details?: {
    rewards?: {
      [k: string]: number;
    } | null;
    comments?: {
      [k: string]: string;
    } | null;
    exception?: string | null;
    exception_message?: string | null;
    langfuse_trace_id?: string | null;
  };
  adk_events_available?: boolean;
  adk_events?:
    | {
        [k: string]: unknown;
      }[]
    | null;
  notes: string[];
}

// ─── deployment-metrics-v1.schema.json ───
export interface WireDeploymentMetricsV1 {
  schema: 'deployment-metrics/v1';
  agent: string;
  env?: string;
  project?: string;
  region?: string;
  target?: 'cloud_run' | 'agent_runtime' | 'gke' | 'other';
  resource?: string;
  revision?: string;
  range: '1h' | '6h' | '1d' | '7d' | '30d';
  start: string;
  end: string;
  bucket_seconds: number;
  console_url?: string;
  summaries: WireDeploymentMetricsV1_Summary[];
  charts: WireDeploymentMetricsV1_Chart[];
  notes?: string[];
}
export interface WireDeploymentMetricsV1_Summary {
  id: string;
  label: string;
  value: number | null;
  unit: string;
  detail?: string | null;
  rate?: number | null;
  previous_rate?: number | null;
}
export interface WireDeploymentMetricsV1_Chart {
  id: string;
  title: string;
  unit: string;
  kind: 'bars' | 'lines';
  series: WireDeploymentMetricsV1_Series[];
  error?: string | null;
}
export interface WireDeploymentMetricsV1_Series {
  name: string;
  color: string;
  points: WireDeploymentMetricsV1_Point[];
}
export interface WireDeploymentMetricsV1_Point {
  time: string;
  value: number | null;
}

// ─── eval-metric-list-v1.schema.json ───
export interface WireEvalMetricListV1 {
  schema: 'eval-metric-list/v1';
  default_metrics?: string[];
  config_source?: string | null;
  default_trials?: number | null;
  metrics: {
    name: string;
    kind?: 'code' | 'efficiency' | 'judge' | 'llm_judge' | 'hosted' | 'custom';
    custom?: boolean;
    execution?: 'local' | 'vertex';
    direction?: 'higher' | 'lower';
    unit?: string | null;
    /**
     * @minItems 2
     * @maxItems 2
     */
    scale?: number[] | null;
    default_threshold?: number | null;
    judge_model?: string | null;
    custom_function_file?: string | null;
    aliases?: string[];
    description?: string;
  }[];
}

// ─── extension-bindings-v1.schema.json ───
export interface WireExtensionBindingsV1 {
  schema: 'extension-bindings/v1';
  extension: string;
  applies_to: 'owns' | 'binds' | 'overlays' | 'all';
  column?: {
    title: string;
    /**
     * @maxItems 16
     */
    order?: string[];
  };
  bind?: {
    title: string;
    ready: string;
    bound?: string;
    command?: string;
    /**
     * @maxItems 16
     */
    targets?: string[];
    pick_label?: string;
  };
  /**
   * @maxItems 6
   */
  metric_columns?: WireExtensionBindingsV1_MetricColumn[];
  bindings: WireExtensionBindingsV1_Binding[];
  notes: string[];
  unread?: WireExtensionBindingsV1_UnreadEntry[];
}
export interface WireExtensionBindingsV1_MetricColumn {
  key: string;
  label: string;
  numeric?: boolean;
}
export interface WireExtensionBindingsV1_Binding {
  agent: string;
  target?: string;
  fleet?: string;
  summary: string;
  status?: string;
  panel?: string;
  /**
   * @maxItems 8
   */
  items?: WireExtensionBindingsV1_BindingItem[];
  label?: string;
  metrics?: {
    [k: string]: number | string | null;
  };
}
export interface WireExtensionBindingsV1_BindingItem {
  id?: string;
  label: string;
  icon?: string;
}
export interface WireExtensionBindingsV1_UnreadEntry {
  source: string;
  label?: string;
  fleet?: string | null;
  reason: string;
}

// ─── extension-list-v1.schema.json ───
export interface WireExtensionListV1 {
  schema: 'extension-list/v1';
  extensions: {
    name: string;
    description: string;
    scope: 'user' | 'project';
    requires: string | null;
    tier?: '1p' | 'partner' | 'enterprise' | 'unverified';
    version?: string;
    skills?: string[];
    logo?: string;
    about?: string;
    commands: {
      name: string;
      kind: 'add' | 'override';
      description: string;
    }[];
  }[];
  conflicts: string[];
  repos?: {
    agent: string;
    repo: string;
    extensions?: {
      [k: string]: unknown;
    }[];
    error?: string;
    [k: string]: unknown;
  }[];
  incompatible: {
    extension: string;
    scope: string;
    requires: string | null;
    running: string;
    mode: 'warn' | 'error';
    [k: string]: unknown;
  }[];
}

// ─── extension-panels-v1.schema.json ───
export interface WireExtensionPanelsV1 {
  schema: 'extension-panels/v1';
  extension: string;
  panels: {
    extension: string;
    id: string;
    title: string;
    placement: {
      mode: 'builder' | 'manager';
    };
    overview?: true;
    icon?: string;
  }[];
  panel: {
    [k: string]: unknown;
  } | null;
  notes: string[];
  unread?: {
    source: string;
    label?: string;
    fleet?: string | null;
    reason: string;
  }[];
}

// ─── extension-settings-v1.schema.json ───
export type WireExtensionSettingsV1_SettingValue = string | number | boolean | string[] | null;
export type WireExtensionSettingsV1_SettingScope = 'user' | 'project' | 'agent' | 'fleet';
export type WireExtensionSettingsV1_SettingSource = 'default' | 'user' | 'project' | 'agent' | 'fleet';

export interface WireExtensionSettingsV1 {
  schema: 'extension-settings/v1';
  extension: string;
  settings: WireExtensionSettingsV1_SettingSpec[];
  notes: string[];
}
export interface WireExtensionSettingsV1_SettingSpec {
  id: string;
  label: string;
  description?: string;
  type: 'enum' | 'bool' | 'number' | 'string' | 'agents' | 'secret_ref';
  options?: WireExtensionSettingsV1_SettingOption[];
  unit?: string;
  default?: WireExtensionSettingsV1_SettingValue;
  scope: WireExtensionSettingsV1_SettingScope;
  quick?: boolean;
  value?: WireExtensionSettingsV1_SettingValue;
  effective_from?: WireExtensionSettingsV1_SettingSource;
}
export interface WireExtensionSettingsV1_SettingOption {
  value: string;
  label: string;
}

// ─── extension-status-v1.schema.json ───
export interface WireExtensionStatusV1 {
  schema: 'extension-status/v1';
  extension: string;
  items: WireExtensionStatusV1_StatusItem[];
  notes: string[];
  unread?: WireExtensionStatusV1_UnreadEntry[];
}
export interface WireExtensionStatusV1_StatusItem {
  id: string;
  label: string;
  fleet?: string;
  level: 'ok' | 'warn' | 'error' | 'off';
  headline: string;
  badge?: string;
  panel?: string;
}
export interface WireExtensionStatusV1_UnreadEntry {
  source: string;
  label?: string;
  fleet?: string | null;
  reason: string;
}

// ─── fleet-metrics-v1.schema.json ───
export type WireFleetMetricsV1_MetricId = string;
export type WireFleetMetricsV1_MetricUnit = 'count' | 'ratio' | 'ms' | 'tokens' | 'usd' | 'agents';
export type WireFleetMetricsV1_MetricKind = 'count' | 'ratio' | 'percentile' | 'flow' | 'stock';

export interface WireFleetMetricsV1 {
  schema: 'fleet-metrics/v1';
  range: '1h' | '6h' | '1d' | '7d' | '30d';
  start: string;
  end: string;
  display_latency_id?: 'turn_latency_p95' | 'latency_p95';
  metrics: WireFleetMetricsV1_FleetMetric[];
  agents: WireFleetMetricsV1_AgentMetrics[];
  notes: string[];
  unread?: WireFleetMetricsV1_Unread[];
  stale?: boolean;
}
export interface WireFleetMetricsV1_FleetMetric {
  id: WireFleetMetricsV1_MetricId;
  label: string;
  unit: WireFleetMetricsV1_MetricUnit;
  kind: WireFleetMetricsV1_MetricKind;
  value: number | null;
  previous_value?: number | null;
  delta?: number | null;
  basis: WireFleetMetricsV1_Basis;
  coverage: WireFleetMetricsV1_Coverage;
  breakdown?: WireFleetMetricsV1_BreakdownRow[];
  by_model?: WireFleetMetricsV1_BreakdownRow[];
  series?: WireFleetMetricsV1_SeriesPoint[];
  source_id?: string;
}
export interface WireFleetMetricsV1_Basis {
  kind: 'measured' | 'estimated' | 'reported' | 'unmeasured';
  source: string;
  label?: string;
  caveats?: string[];
}
export interface WireFleetMetricsV1_Coverage {
  measured: number;
  in_scope: number;
}
export interface WireFleetMetricsV1_BreakdownRow {
  key: string;
  label: string;
  value: number | null;
  share?: number | null;
  basis?: WireFleetMetricsV1_Basis;
}
export interface WireFleetMetricsV1_SeriesPoint {
  start: string;
  value: number | null;
}
export interface WireFleetMetricsV1_AgentMetrics {
  agent: string;
  env?: string | null;
  tier?: 'dev' | 'staging' | 'prod' | null;
  order?: number;
  target?: string | null;
  display_latency_id?: 'turn_latency_p95' | 'latency_p95';
  values: {
    [k: string]: WireFleetMetricsV1_AgentMetricValue;
  };
}
export interface WireFleetMetricsV1_AgentMetricValue {
  value: number | null;
  previous_value?: number | null;
  basis: WireFleetMetricsV1_Basis;
  series?: WireFleetMetricsV1_SeriesPoint[];
  by_model?: WireFleetMetricsV1_BreakdownRow[];
  breakdown?: WireFleetMetricsV1_BreakdownRow[];
}
export interface WireFleetMetricsV1_Unread {
  source: string;
  label?: string;
  fleet?: string | null;
  reason: string;
}

// ─── hub-info-v1.schema.json ───
export interface WireHubInfoV1 {
  schema: 'hub-info/v1';
  api_version: 'v1';
  contract_version: string;
  min_contract_version: string;
  default_region?: string;
  trust_policy?: {
    rules: {
      match: string;
      tier: '1p' | 'partner' | 'enterprise';
    }[];
  };
  cli: {
    cli_version: string;
    project_name?: string | null;
    extensions: {
      command: string;
      extension: string;
      scope: string;
      kind: string;
      run: string[];
      requires?: string | null;
      blocked: boolean;
      [k: string]: unknown;
    }[];
    [k: string]: unknown;
  };
  runtimes?: {
    agent: string;
    env?: string;
    repo?: string;
    reachable: boolean;
    pending?: boolean;
    adk_version?: string;
    routes: string[];
    harness: boolean;
    debug_trace: boolean;
    local_traces?: boolean;
    local_runtime_supported?: boolean;
    language?: string;
  }[];
  targets?: {
    id: string;
    label: string;
    cli_slug: string;
    is_endpoint: boolean;
    catalog_record: boolean;
    user_selectable: boolean;
    deployable: boolean;
    live_status: boolean;
    runtime_proxy: boolean;
    logs: boolean;
    revisions: boolean;
    metrics: boolean;
    alerts: boolean;
    trace_series: boolean;
    artifact_analysis: boolean;
    url_resource: boolean;
    live_streaming: boolean;
    resource_collection?: string | null;
    deploy_options: string[];
  }[];
  environments?: {
    tiers: string[];
    promotion_order: string[];
    serving_order: string[];
    aliases: {
      [k: string]: string;
    };
  };
}

// ─── hub-projects-v1.schema.json ───
export interface WireHubProjectsV1 {
  schema: 'hub-projects/v1';
  query: string;
  projects: {
    project_id: string;
    name: string;
    saved: boolean;
    pinned?: boolean;
    recent?: boolean;
    suggested?: boolean;
  }[];
  truncated: boolean;
  notes: string[];
}

// ─── hub-session-v1.schema.json ───
export type WireHubSessionV1 = {
  schema: 'hub-session/v1';
  host: 'local' | 'remote';
  signed_in: boolean;
  credential_source: 'adc_user' | 'adc_not_user' | 'adc_missing' | 'adc_invalid' | 'iap_user';
  email?: string;
  chat_user_id?: string;
  signed_in_until?: number;
  /**
   * @deprecated
   */
  mode?: 'manager';
  catalog_projects: string[];
  pinned_projects?: string[];
  recent_projects?: string[];
  capabilities: {
    cloud_writes: boolean;
    extension_actions?: string[];
  };
  activity?: {
    auto_start: boolean;
  };
  extension_entries?: {
    extension: string;
    label: string;
    mode: 'builder' | 'manager';
    placement: {
      group: string;
      after?: string;
    };
  }[];
  extension_hooks?: {
    [k: string]: string[];
  };
  extension_panels?: {
    [k: string]: {
      extension: string;
      id: string;
      title: string;
      placement: {
        mode: 'builder' | 'manager' | 'agent';
        group?: string;
        after?: string;
      };
      overview?: boolean;
      icon?: string;
    }[];
  };
  brand?: {
    logo: string;
  };
  notes?: string[];
} & (
  | {
      host?: 'local';
      credential_source?: 'adc_user' | 'adc_not_user' | 'adc_missing' | 'adc_invalid';
      [k: string]: unknown;
    }
  | {
      host?: 'remote';
      credential_source?: 'iap_user';
      capabilities?: {
        cloud_writes?: false;
        [k: string]: unknown;
      };
      [k: string]: unknown;
    }
);

// ─── job-event-v1.schema.json ───
export interface WireJobEventV1 {
  type: string;
  phases?: string[];
  id?: string;
  title?: string;
  phase?: string;
  state?: string;
  message?: string;
  action?: string;
  url?: string;
  values?: {
    [k: string]: string;
  };
  fields?: {
    name: string;
    label: string;
    secret?: boolean;
    choices?: {
      value: string;
      label: string;
      detail?: string;
      [k: string]: unknown;
    }[];
    [k: string]: unknown;
  }[];
  resume?: string;
  guides?: {
    title: string;
    detail?: string;
    url?: string;
    link_label?: string;
    [k: string]: unknown;
  }[];
  ok?: boolean;
  data?: unknown;
  [k: string]: unknown;
}

// ─── metrics-hook.schema.json ───
export type WireMetricsHook = WireMetricsHook_NothingHere | WireMetricsHook_Answer;
export type WireMetricsHook_MetricId = string;
export type WireMetricsHook_Value = number;

export interface WireMetricsHook_NothingHere {}
export interface WireMetricsHook_Answer {
  window: '1h' | '6h' | '1d' | '24h' | '7d' | '30d';
  basis?: WireMetricsHook_Basis;
  /**
   * @maxItems 8
   */
  metrics: {
    id: WireMetricsHook_MetricId;
    label: string;
    unit: 'usd' | 'tokens' | 'count' | 'seconds' | 'ms' | 'ratio' | 'agents' | 'bytes' | 'custom';
    unit_label?: string;
    kind?: 'count' | 'ratio' | 'percentile' | 'flow' | 'stock';
    aggregate: 'sum' | 'latest' | 'avg';
    /**
     * @maxItems 16
     */
    dimensions?: string[];
    /**
     * @maxItems 8
     */
    caveats?: string[];
  }[];
  /**
   * @maxItems 500
   */
  rows: {
    agent?: string;
    env?: string;
    label?: string;
    dimensions?: {
      [k: string]: string;
    };
    values: {
      [k: string]: WireMetricsHook_Value;
    };
  }[];
  totals?: {
    [k: string]: WireMetricsHook_Value;
  };
  /**
   * @maxItems 5
   */
  notes?: string[];
}
export interface WireMetricsHook_Basis {
  kind: 'measured' | 'reported' | 'estimated' | 'unmeasured';
  source?: string;
  /**
   * @maxItems 8
   */
  caveats?: string[];
}

// ─── metrics-v1.schema.json ───
export interface WireMetricsV1 {
  schema: 'metrics/v1';
  window: '24h' | '7d';
  metrics: {
    id: string;
    label: string;
    unit: 'usd' | 'tokens' | 'count' | 'seconds';
    aggregate: 'sum' | 'latest' | 'avg';
    total: number | null;
    /**
     * @minItems 1
     */
    sources: {
      extension: string;
      label: string;
      fleet: string | null;
      total: number | null;
    }[];
  }[];
  rows: {
    agent: string;
    env: string | null;
    extension: string;
    fleet: string | null;
    values: {
      [k: string]: number;
    };
  }[];
  notes: string[];
  unread?: {
    source: string;
    label?: string;
    fleet?: string | null;
    reason: string;
  }[];
}

// ─── panels-hook.schema.json ───
export type WirePanelsHook =
  WirePanelsHook_PanelList | WirePanelsHook_NotThisExtensionSPanel | WirePanelsHook_PanelBody;
export type WirePanelsHook_PanelId = string;
export type WirePanelsHook_ShortText = string;
export type WirePanelsHook_MaterialSymbol = string;
/**
 * @maxItems 12
 */
export type WirePanelsHook_PanelList = WirePanelsHook_PanelEntry[];
export type WirePanelsHook_Time = string;
export type WirePanelsHook_Block =
  | WirePanelsHook_Kv
  | WirePanelsHook_Table
  | WirePanelsHook_Timeline
  | WirePanelsHook_Meter
  | WirePanelsHook_Notice
  | WirePanelsHook_Scorecards
  | WirePanelsHook_Connections
  | WirePanelsHook_Chart;
export type WirePanelsHook_Cell = string | number;
export type WirePanelsHook_PanelIcon = string;
export type WirePanelsHook_Tone = 'neutral' | 'positive' | 'warning' | 'error';
export type WirePanelsHook_LongText = string;
export type WirePanelsHook_ScorecardSegmentTone = 'positive' | 'accent' | 'neutral' | 'warning' | 'error';
export type WirePanelsHook_ConnectionState = 'connected' | 'available' | 'warning' | 'error';

export interface WirePanelsHook_PanelEntry {
  id: WirePanelsHook_PanelId;
  title: WirePanelsHook_ShortText;
  placement: WirePanelsHook_Placement;
  overview?: boolean;
  icon?: WirePanelsHook_MaterialSymbol;
}
export interface WirePanelsHook_Placement {
  mode: 'builder' | 'manager' | 'agent';
  group?: string;
  after?: string;
}
export interface WirePanelsHook_NotThisExtensionSPanel {}
export interface WirePanelsHook_PanelBody {
  id: WirePanelsHook_PanelId;
  title: string;
  updated?: WirePanelsHook_Time;
  reorderable?: boolean;
  /**
   * @minItems 2
   * @maxItems 8
   */
  ranges?: {
    id: WirePanelsHook_PanelId;
    label: WirePanelsHook_ShortText;
    timeframe?: WirePanelsHook_ShortText;
  }[];
  default_range?: WirePanelsHook_PanelId;
  range_style?: 'dropdown' | 'pills';
  range_placement?: 'right' | 'left';
  /**
   * @maxItems 20
   */
  blocks: WirePanelsHook_Block[];
  /**
   * @maxItems 5
   */
  notes?: WirePanelsHook_LongText[];
  identity?: WirePanelsHook_IdentityPanel;
  new_agent?: WirePanelsHook_NewAgentPanel;
}
export interface WirePanelsHook_Kv {
  type: 'kv';
  title?: WirePanelsHook_ShortText;
  /**
   * @minItems 1
   * @maxItems 24
   */
  items: {
    label: WirePanelsHook_ShortText;
    value: WirePanelsHook_Cell;
    link?: WirePanelsHook_Link;
    action?: WirePanelsHook_ActionRef;
  }[];
}
export interface WirePanelsHook_Link {
  label: WirePanelsHook_ShortText;
  url: string;
}
export interface WirePanelsHook_ActionRef {
  id: string;
  label?: WirePanelsHook_ShortText;
  params?: {
    [k: string]: string;
  };
  variant?: 'primary' | 'secondary';
}
export interface WirePanelsHook_Table {
  type: 'table';
  title?: WirePanelsHook_ShortText;
  /**
   * @minItems 1
   * @maxItems 8
   */
  columns: WirePanelsHook_ShortText[];
  /**
   * @maxItems 50
   */
  rows: WirePanelsHook_Cell[][];
  /**
   * @maxItems 50
   */
  row_keys?: string[];
  /**
   * @maxItems 50
   */
  row_links?: (null | WirePanelsHook_RowLink)[];
  /**
   * @maxItems 50
   */
  row_icons?: (null | WirePanelsHook_PanelIcon)[];
  /**
   * @maxItems 50
   */
  row_tones?: (null | WirePanelsHook_Tone)[];
  /**
   * @maxItems 50
   */
  row_badges?: (null | WirePanelsHook_ShortText)[];
  /**
   * @maxItems 50
   */
  row_children?: (null | WirePanelsHook_TableChildRow[])[];
  sortable?: boolean;
  action?: {
    id: string;
    param: string;
  };
  page_size?: number;
  default_view?: WirePanelsHook_ShortText;
  /**
   * @minItems 1
   * @maxItems 8
   */
  views?: WirePanelsHook_TableView[];
}
export interface WirePanelsHook_RowLink {
  agent: string;
  page?:
    | 'overview'
    | 'playground'
    | 'eval-runs'
    | 'datasets'
    | 'deployments'
    | 'sessions'
    | 'traces'
    | 'logs'
    | 'monitoring';
  trace?: string;
  panel?: WirePanelsHook_PanelId;
  item?: string;
}
export interface WirePanelsHook_TableChildRow {
  cells: WirePanelsHook_Cell[];
  tone?: WirePanelsHook_Tone;
  icon?: WirePanelsHook_PanelIcon;
  depth?: number;
}
export interface WirePanelsHook_TableView {
  id: WirePanelsHook_ShortText;
  label: WirePanelsHook_ShortText;
  /**
   * @maxItems 50
   */
  rows: WirePanelsHook_Cell[][];
  /**
   * @maxItems 50
   */
  row_keys?: string[];
  /**
   * @maxItems 50
   */
  row_links?: (null | WirePanelsHook_RowLink)[];
  /**
   * @maxItems 50
   */
  row_icons?: (null | WirePanelsHook_PanelIcon)[];
  /**
   * @maxItems 50
   */
  row_tones?: (null | WirePanelsHook_Tone)[];
}
export interface WirePanelsHook_Timeline {
  type: 'timeline';
  title?: WirePanelsHook_ShortText;
  /**
   * @maxItems 100
   */
  items: {
    time: WirePanelsHook_Time;
    title: WirePanelsHook_ShortText;
    detail?: WirePanelsHook_LongText;
    tone?: WirePanelsHook_Tone;
    icon?: WirePanelsHook_PanelIcon;
    link?: WirePanelsHook_Link;
  }[];
}
export interface WirePanelsHook_Meter {
  type: 'meter';
  title?: WirePanelsHook_ShortText;
  label: WirePanelsHook_ShortText;
  value: number;
  max: number;
  unit?: string;
  tone?: WirePanelsHook_Tone;
  detail?: WirePanelsHook_LongText;
  tab?: WirePanelsHook_PanelId;
  layout?: 'tile' | 'row';
  section_title?: WirePanelsHook_ShortText;
}
export interface WirePanelsHook_Notice {
  type: 'notice';
  title?: WirePanelsHook_ShortText;
  tone: WirePanelsHook_Tone;
  text: WirePanelsHook_LongText;
  link?: WirePanelsHook_Link;
  action?: WirePanelsHook_ActionRef;
  /**
   * @maxItems 10
   */
  items?: WirePanelsHook_NoticeItem[];
}
export interface WirePanelsHook_NoticeItem {
  title: WirePanelsHook_ShortText;
  detail?: WirePanelsHook_LongText;
  action?: WirePanelsHook_ActionRef;
}
export interface WirePanelsHook_Scorecards {
  type: 'scorecards';
  title?: WirePanelsHook_ShortText;
  /**
   * @minItems 1
   * @maxItems 4
   */
  items: {
    label: WirePanelsHook_ShortText;
    value: WirePanelsHook_Cell;
    unit?: WirePanelsHook_ShortText;
    detail?: WirePanelsHook_LongText;
    tone?: WirePanelsHook_Tone;
    /**
     * @minItems 2
     * @maxItems 48
     */
    sparkline?: number[];
    /**
     * @minItems 2
     * @maxItems 48
     */
    points?: WirePanelsHook_ShortText[];
    tab?: WirePanelsHook_PanelId;
    /**
     * @minItems 1
     * @maxItems 4
     */
    segments?: WirePanelsHook_ScorecardSegment[];
    comparison?: WirePanelsHook_ScorecardComparison;
  }[];
}
export interface WirePanelsHook_ScorecardSegment {
  label: WirePanelsHook_ShortText;
  value: number;
  detail?: WirePanelsHook_ShortText;
  tone?: WirePanelsHook_ScorecardSegmentTone;
}
export interface WirePanelsHook_ScorecardComparison {
  label: WirePanelsHook_ShortText;
  value: number;
  reference: number;
  detail?: WirePanelsHook_ShortText;
}
export interface WirePanelsHook_Connections {
  type: 'connections';
  title?: WirePanelsHook_ShortText;
  /**
   * @minItems 1
   * @maxItems 12
   */
  sources: WirePanelsHook_ConnectionNode[];
  via?: WirePanelsHook_ConnectionNode;
  /**
   * @minItems 1
   * @maxItems 12
   */
  targets: WirePanelsHook_ConnectionNode[];
  /**
   * @maxItems 72
   */
  edges?: WirePanelsHook_ConnectionEdge[];
}
export interface WirePanelsHook_ConnectionNode {
  label: WirePanelsHook_ShortText;
  detail?: WirePanelsHook_ShortText;
  icon?: WirePanelsHook_PanelIcon;
  state?: WirePanelsHook_ConnectionState;
  metric?: WirePanelsHook_ShortText;
  link?: WirePanelsHook_Link;
  action?: WirePanelsHook_ActionRef;
}
export interface WirePanelsHook_ConnectionEdge {
  source: number;
  target: number;
  state?: WirePanelsHook_ConnectionState;
}
export interface WirePanelsHook_Chart {
  type: 'chart';
  id?: string;
  title?: WirePanelsHook_ShortText;
  section_title?: WirePanelsHook_ShortText;
  customizable?: boolean;
  kind?: 'line';
  unit?: WirePanelsHook_ShortText;
  summary?: WirePanelsHook_LongText;
  /**
   * @minItems 1
   * @maxItems 6
   */
  series?: WirePanelsHook_ChartSeries[];
  default_view?: WirePanelsHook_PanelId;
  /**
   * @minItems 1
   * @maxItems 8
   */
  views?: WirePanelsHook_ChartView[];
}
export interface WirePanelsHook_ChartSeries {
  name: WirePanelsHook_ShortText;
  tone?: 'accent' | 'positive' | 'neutral' | 'warning' | 'error';
  /**
   * @maxItems 100
   */
  points: WirePanelsHook_ChartPoint[];
}
export interface WirePanelsHook_ChartPoint {
  t?: WirePanelsHook_ShortText;
  label: WirePanelsHook_ShortText;
  v: number;
}
export interface WirePanelsHook_ChartView {
  id: WirePanelsHook_PanelId;
  label: WirePanelsHook_ShortText;
  bucket?: 'hour' | 'day';
  summary?: WirePanelsHook_LongText;
  /**
   * @minItems 1
   * @maxItems 6
   */
  series: WirePanelsHook_ChartSeries[];
}
export interface WirePanelsHook_IdentityPanel {
  kind: 'personal' | 'team' | 'task';
  runs_as: {
    mode: 'none' | 'person' | 'team';
    email: string | null;
    label: WirePanelsHook_LongText;
  };
  /**
   * @maxItems 16
   */
  presets: WirePanelsHook_ShortText[];
  /**
   * @maxItems 10
   */
  buckets: WirePanelsHook_LongText[];
  /**
   * @maxItems 32
   */
  scopes: WirePanelsHook_LongText[];
  /**
   * @maxItems 32
   */
  hosts: WirePanelsHook_LongText[];
  who: WirePanelsHook_LongText;
  is_owner: boolean;
  blocked: null | {
    code: WirePanelsHook_ShortText;
    reason: WirePanelsHook_LongText;
  };
  grant: null | WirePanelsHook_IdentityGrant;
  preset_map?: WirePanelsHook_PresetMap;
  /**
   * @maxItems 50
   */
  token_events: {
    time: WirePanelsHook_Time;
    kind: 'google_token_minted' | 'google_token_refused';
    title: WirePanelsHook_ShortText;
    detail: string;
    tone: WirePanelsHook_Tone;
  }[];
}
export interface WirePanelsHook_IdentityGrant {
  configured: boolean;
  granted: boolean;
  email: string | null;
  granted_at: number | null;
  /**
   * @maxItems 16
   */
  presets: WirePanelsHook_ShortText[];
  /**
   * @maxItems 32
   */
  scopes: WirePanelsHook_LongText[];
  broken_reason: string | null;
  broken_at: number | null;
  not_configured_reason?: string | null;
  unreadable_reason?: string | null;
}
export interface WirePanelsHook_PresetMap {
  [k: string]: WirePanelsHook_PresetSpec;
}
export interface WirePanelsHook_PresetSpec {
  scope: WirePanelsHook_LongText;
  /**
   * @maxItems 16
   */
  hosts: WirePanelsHook_LongText[];
  label: WirePanelsHook_ShortText;
}
export interface WirePanelsHook_NewAgentPanel {
  fleet: WirePanelsHook_ShortText;
  email: string | null;
  default_name: string | null;
  owned: number | null;
  max_agents: number | null;
  budget_usd: number | null;
  /**
   * @maxItems 50
   */
  templates: {
    name: WirePanelsHook_ShortText;
    label: WirePanelsHook_LongText;
    /**
     * @maxItems 16
     */
    sandboxes: WirePanelsHook_ShortText[];
    workspace?: 'optional' | 'volume';
    volume_size?: WirePanelsHook_ShortText;
    /**
     * @minItems 1
     * @maxItems 8
     */
    volume_sizes?: WirePanelsHook_ShortText[];
  }[];
  /**
   * @maxItems 16
   */
  runtimes: {
    id: WirePanelsHook_ShortText;
    label: WirePanelsHook_ShortText;
  }[];
  /**
   * @maxItems 500
   */
  taken_names: WirePanelsHook_ShortText[];
  grant: WirePanelsHook_IdentityGrant;
  preset_map?: WirePanelsHook_PresetMap;
}

// ─── revisions-v1.schema.json ───
export interface WireRevisionsV1 {
  schema: 'revisions/v1';
  agent: string;
  env: string;
  target?: 'agent_runtime' | 'cloud_run' | 'gke' | 'other';
  resource?: string;
  endpoint?: string;
  endpoint_source?: 'service_uri' | 'record';
  protocols?: ('adk' | 'a2a')[];
  app_name?: string;
  current?: string;
  traffic: {
    revision: string;
    percent: number;
    tag?: string;
  }[];
  /**
   * @maxItems 10
   */
  revisions: WireRevisionsV1_Revision[];
  notes?: string[];
}
export interface WireRevisionsV1_Revision {
  id: string;
  created: string;
  state: 'serving' | 'ready' | 'pending' | 'failed' | 'retired' | 'unknown';
  ref?: string;
  image?: string;
  deployed_by?: string;
  cpu?: string;
  memory?: string;
  min_instances?: number;
  max_instances?: number;
  concurrency?: number;
  timeout?: string;
  port?: number;
  service_account?: string;
  identity_type?: string;
  ingress?: string;
  framework?: string;
  env_keys?: string[];
  secret_keys?: string[];
}

// ─── signals-hook.schema.json ───
export type WireSignalsHook = WireSignalsHook_NothingHere | WireSignalsHook_Answer;
export type WireSignalsHook_HookSignal = {
  id: string;
  agent: string;
  env?: string | null;
  category: 'reliability' | 'quality' | 'cost' | 'security' | 'governance' | 'deploy';
  kind: string;
  class?: 'threat' | 'vulnerability' | 'secret' | 'misconfiguration' | 'content_safety';
  severity: 'critical' | 'high' | 'medium' | 'low' | 'info';
  title: string;
  reason: string;
  evidence?: {
    metric?: string;
    value?: number | string | null;
    threshold?: number | string | null;
    detail?: string;
  };
  links?: {
    fix_route?: string;
    console_url?: string;
    docs_url?: string;
  };
  first_seen?: string;
  last_seen?: string;
};

export interface WireSignalsHook_NothingHere {}
export interface WireSignalsHook_Answer {
  /**
   * @maxItems 200
   */
  signals: WireSignalsHook_HookSignal[];
  /**
   * @maxItems 5
   */
  notes?: string[];
}

// ─── signals-v1.schema.json ───
export type WireSignalsV1_Signal = {
  id: string;
  agent: string;
  env?: string | null;
  category: WireSignalsV1_Category;
  kind: string;
  class?: WireSignalsV1_SecurityClass;
  severity: WireSignalsV1_Severity;
  title: string;
  reason: string;
  evidence?: WireSignalsV1_Evidence;
  links: WireSignalsV1_Links;
  source: string;
  first_seen: string;
  last_seen: string;
  state: WireSignalsV1_SignalState;
  state_by?: string | null;
  state_at?: string | null;
  snooze_until?: string | null;
  admitted_to_attention: boolean;
};
export type WireSignalsV1_Category = 'reliability' | 'quality' | 'cost' | 'security' | 'governance' | 'deploy';
export type WireSignalsV1_SecurityClass = 'threat' | 'vulnerability' | 'secret' | 'misconfiguration' | 'content_safety';
export type WireSignalsV1_Severity = 'critical' | 'high' | 'medium' | 'low' | 'info';
export type WireSignalsV1_SignalState = 'open' | 'acknowledged' | 'snoozed' | 'resolved';
export type WireSignalsV1_SourceStatus = 'ready' | 'needs_setup' | 'no_access' | 'unavailable' | 'off';

export interface WireSignalsV1 {
  schema: 'signals/v1';
  signals: WireSignalsV1_Signal[];
  sources: WireSignalsV1_SourceSummary[];
  notes: string[];
  unread?: {
    source: string;
    label?: string;
    fleet?: string | null;
    reason: string;
  }[];
}
export interface WireSignalsV1_Evidence {
  metric?: string;
  value?: number | string | null;
  threshold?: number | string | null;
  detail?: string;
}
export interface WireSignalsV1_Links {
  fix_route?: string;
  console_url?: string;
  docs_url?: string;
}
export interface WireSignalsV1_SourceSummary {
  source: string;
  category?: WireSignalsV1_Category;
  status: WireSignalsV1_SourceStatus;
  count: number;
  note?: string;
}

// ─── source-catalog-v1.schema.json ───
export type WireSourceCatalogV1_MetricUnit =
  'count' | 'ratio' | 'ms' | 'seconds' | 'tokens' | 'usd' | 'agents' | 'bytes' | 'custom';
export type WireSourceCatalogV1_MetricKind = 'count' | 'ratio' | 'percentile' | 'flow' | 'stock';

export interface WireSourceCatalogV1 {
  schema: 'source-catalog/v1';
  source: string;
  measures: WireSourceCatalogV1_MeasureDef[];
  cached_at?: string | null;
  notes: string[];
  unread?: WireSourceCatalogV1_Unread[];
}
export interface WireSourceCatalogV1_MeasureDef {
  id: string;
  label: string;
  unit: WireSourceCatalogV1_MetricUnit;
  unit_label?: string;
  kind: WireSourceCatalogV1_MetricKind;
  dimensions?: string[];
  caveats?: string[];
}
export interface WireSourceCatalogV1_Unread {
  source: string;
  label?: string;
  fleet?: string | null;
  reason: string;
}

// ─── source-query-v1.schema.json ───
export type WireSourceQueryV1_MetricUnit =
  'count' | 'ratio' | 'ms' | 'seconds' | 'tokens' | 'usd' | 'agents' | 'bytes' | 'custom';
export type WireSourceQueryV1_MetricKind = 'count' | 'ratio' | 'percentile' | 'flow' | 'stock';

export interface WireSourceQueryV1 {
  schema: 'source-query/v1';
  source: string;
  range: '1h' | '6h' | '1d' | '7d' | '30d';
  start: string;
  end: string;
  group_by?: string | null;
  measures: WireSourceQueryV1_MeasureResult[];
  notes: string[];
  unread?: WireSourceQueryV1_Unread[];
  stale?: boolean;
}
export interface WireSourceQueryV1_MeasureResult {
  id: string;
  label: string;
  unit: WireSourceQueryV1_MetricUnit;
  unit_label?: string;
  kind: WireSourceQueryV1_MetricKind;
  value: number | null;
  previous_value?: number | null;
  delta?: number | null;
  basis: WireSourceQueryV1_Basis;
  coverage?: WireSourceQueryV1_Coverage;
  series?: WireSourceQueryV1_SeriesPoint[];
  buckets?: WireSourceQueryV1_BucketRow[];
}
export interface WireSourceQueryV1_Basis {
  kind: 'measured' | 'estimated' | 'reported' | 'unmeasured';
  source: string;
  label?: string;
  caveats?: string[];
}
export interface WireSourceQueryV1_Coverage {
  measured: number;
  in_scope: number;
}
export interface WireSourceQueryV1_SeriesPoint {
  start: string;
  value: number | null;
}
export interface WireSourceQueryV1_BucketRow {
  key: string;
  label: string;
  value: number | null;
  share?: number | null;
  agent?: string;
  env?: string;
  basis?: WireSourceQueryV1_Basis;
}
export interface WireSourceQueryV1_Unread {
  source: string;
  label?: string;
  fleet?: string | null;
  reason: string;
}

// ─── source-setup-v1.schema.json ───
export type WireSourceSetupV1_Status = 'ready' | 'needs_setup' | 'no_access' | 'unavailable' | 'off';
export type WireSourceSetupV1_RequirementKind = 'api' | 'iam_role' | 'tier' | 'billing' | 'allowlist' | 'config';
export type WireSourceSetupV1_Who = 'self' | 'project_admin' | 'org_admin' | 'billing_admin';
export type WireSourceSetupV1_SourceKind = 'builtin' | 'extension' | 'external';
export type WireSourceSetupV1_MetricUnit =
  'count' | 'ratio' | 'ms' | 'seconds' | 'tokens' | 'usd' | 'agents' | 'bytes' | 'custom';
export type WireSourceSetupV1_MetricKind = 'count' | 'ratio' | 'percentile' | 'flow' | 'stock';

export interface WireSourceSetupV1 {
  schema: 'source-setup/v1';
  source: string;
  project: string | null;
  status: WireSourceSetupV1_Status;
  applied: string[];
  remaining: WireSourceSetupV1_Requirement[];
  entry: WireSourceSetupV1_SourceStatusEntry;
}
export interface WireSourceSetupV1_Requirement {
  kind: WireSourceSetupV1_RequirementKind;
  id: string;
  label: string;
  satisfied: boolean;
  who: WireSourceSetupV1_Who;
  self_serve?: boolean;
  cost_note?: string;
  how: WireSourceSetupV1_How;
}
export interface WireSourceSetupV1_How {
  command?: string;
  console_url?: string;
  docs_url?: string;
}
export interface WireSourceSetupV1_SourceStatusEntry {
  id: string;
  label: string;
  kind?: WireSourceSetupV1_SourceKind;
  category: 'reliability' | 'quality' | 'cost' | 'security' | 'governance' | 'deploy' | 'state';
  status: WireSourceSetupV1_Status;
  feeds: string[];
  dynamic_catalog?: boolean;
  measures?: WireSourceSetupV1_MeasureDef[];
  requirements: WireSourceSetupV1_Requirement[];
  note?: string;
}
export interface WireSourceSetupV1_MeasureDef {
  id: string;
  label: string;
  unit: WireSourceSetupV1_MetricUnit;
  unit_label?: string;
  kind: WireSourceSetupV1_MetricKind;
  dimensions?: string[];
  caveats?: string[];
}

// ─── source-status-v1.schema.json ───
export type WireSourceStatusV1_SourceKind = 'builtin' | 'extension' | 'external';
export type WireSourceStatusV1_Status = 'ready' | 'needs_setup' | 'no_access' | 'unavailable' | 'off';
export type WireSourceStatusV1_MetricUnit =
  'count' | 'ratio' | 'ms' | 'seconds' | 'tokens' | 'usd' | 'agents' | 'bytes' | 'custom';
export type WireSourceStatusV1_MetricKind = 'count' | 'ratio' | 'percentile' | 'flow' | 'stock';
export type WireSourceStatusV1_RequirementKind = 'api' | 'iam_role' | 'tier' | 'billing' | 'allowlist' | 'config';
export type WireSourceStatusV1_Who = 'self' | 'project_admin' | 'org_admin' | 'billing_admin';

export interface WireSourceStatusV1 {
  schema: 'source-status/v1';
  project?: string | null;
  sources: WireSourceStatusV1_SourceStatusEntry[];
  notes: string[];
}
export interface WireSourceStatusV1_SourceStatusEntry {
  id: string;
  label: string;
  kind?: WireSourceStatusV1_SourceKind;
  category: 'reliability' | 'quality' | 'cost' | 'security' | 'governance' | 'deploy' | 'state';
  status: WireSourceStatusV1_Status;
  feeds: string[];
  dynamic_catalog?: boolean;
  measures?: WireSourceStatusV1_MeasureDef[];
  requirements: WireSourceStatusV1_Requirement[];
  note?: string;
}
export interface WireSourceStatusV1_MeasureDef {
  id: string;
  label: string;
  unit: WireSourceStatusV1_MetricUnit;
  unit_label?: string;
  kind: WireSourceStatusV1_MetricKind;
  dimensions?: string[];
  caveats?: string[];
}
export interface WireSourceStatusV1_Requirement {
  kind: WireSourceStatusV1_RequirementKind;
  id: string;
  label: string;
  satisfied: boolean;
  who: WireSourceStatusV1_Who;
  self_serve?: boolean;
  cost_note?: string;
  how: WireSourceStatusV1_How;
}
export interface WireSourceStatusV1_How {
  command?: string;
  console_url?: string;
  docs_url?: string;
}

// ─── tab-start-v1.schema.json ───
export interface WireTabStartV1 {
  tab: string;
  url: string;
  started: boolean;
}

// ─── tabs-hook.schema.json ───
export type WireTabsHook = ((
  | {
      [k: string]: unknown;
    }
  | {
      embed?: false;
      [k: string]: unknown;
    }
) & {
  id: string;
  title: string;
  group: 'build' | 'evaluate' | 'ship' | 'operate';
  url?: string;
  action?: string;
  embed?: boolean;
  icon?: string;
  start?: string;
  replaces?: 'playground';
})[];

// ─── trace-list-v1.schema.json ───
export interface WireTraceListV1 {
  schema: 'trace-list/v1';
  agent: string;
  env?: string;
  source?: (('cloud_trace' | 'bigquery' | 'gcs' | 'file' | 'local') | string) & string;
  content_captured?: boolean;
  bigquery_provisioned?: boolean;
  location?: {
    kind: 'cloud_trace' | 'gcs' | 'bigquery' | 'local';
    uri: string;
  };
  traces: WireTraceListV1_Trace[];
  next_page_token?: string;
  telemetry?: WireTraceListV1_Telemetry;
  observability?: WireTraceListV1_Observability;
  notes?: string[];
}
export interface WireTraceListV1_Trace {
  id: string;
  start: string;
  duration_ms?: number;
  status: 'ok' | 'error' | 'unknown';
  source: 'deployed' | 'eval' | 'local';
  title?: string;
  session_id?: string;
  steps?: number;
  turns?: number;
  errors?: number;
  input_tokens?: number;
  output_tokens?: number;
  cost_usd?: number;
  model?: string;
  schema_version?: string;
}
export interface WireTraceListV1_Telemetry {
  state: 'enabled' | 'off' | 'unknown';
  reason?: 'none' | 'api_disabled' | 'agent_telemetry_disabled' | 'otel_sdk_disabled' | 'unknown';
  api?: string;
  project?: string;
  enable_command?: string;
}
export interface WireTraceListV1_Observability {
  state: 'off' | 'waiting' | 'on';
  backend?: string;
  dataset?: string;
  reason?: string;
  action_command?: string;
}

// ─── trace-outline-v1.schema.json ───
export type WireTraceOutlineV1 = WireTraceOutlineV1_Outline | WireTraceOutlineV1_Steps;

export interface WireTraceOutlineV1_Outline {
  schema: 'trace-outline/v1';
  schema_version: string;
  trajectories?: {
    [k: string]: unknown;
  }[];
  session_id: string;
  agent: {
    [k: string]: unknown;
  };
  final_metrics?: {
    [k: string]: unknown;
  };
  extra?: {
    [k: string]: unknown;
  };
  steps: {
    step_id: number;
    source: 'system' | 'user' | 'agent';
    timestamp?: string;
    model_name?: string;
    tool_names: string[];
    error: boolean;
    metrics?: {
      [k: string]: unknown;
    };
    node?: string;
    node_path?: string;
    node_run?: number;
    invocation_id?: string;
    content_chars?: number;
    out_chars?: number;
    span_archetype?: string;
    span_driver?: string;
    span_agent?: string;
    started_at?: string;
    ended_at?: string;
    duration_ms?: number;
    stop_reason?: string;
    subagent_trajectory_ids?: string[];
    route?: {
      [k: string]: unknown;
    };
    tool_times?: {
      started_at?: string;
      ended_at?: string;
      duration_ms?: number;
      [k: string]: unknown;
    }[];
    has_message?: true;
    preview: string;
  }[];
  [k: string]: unknown;
}
export interface WireTraceOutlineV1_Steps {
  schema: 'trace-steps/v1';
  schema_version?: string;
  trajectory_id?: string;
  session_id: string;
  total_steps: number;
  request_shared?: {
    [k: string]: unknown;
  };
  /**
   * @maxItems 100
   */
  steps: {
    [k: string]: unknown;
  }[];
  [k: string]: unknown;
}

// ─── trace-series-v1.schema.json ───
export interface WireTraceSeriesV1 {
  schema: 'trace-series/v1';
  agent: string;
  env?: string;
  source: (('bigquery' | 'cloud_trace' | 'gcs' | 'file' | 'local') | string) & string;
  since: string;
  until: string;
  bucket_seconds: number;
  tokens: boolean;
  complete: boolean;
  location?: {
    kind: 'bigquery' | 'cloud_trace' | 'gcs' | 'local';
    uri: string;
  };
  /**
   * @maxItems 1440
   */
  buckets: WireTraceSeriesV1_Bucket[];
  totals?: {
    p95_ms: number | null;
    previous_p95_ms?: number | null;
    current_p95_ms?: number | null;
  };
  cost?: {
    source?: string;
    snapshot?: string;
    assumptions?: string;
    fallback?: boolean;
    priced_turns: number;
    unpriced_turns: number;
    unpriced_models?: string[];
  };
  notes?: string[];
}
export interface WireTraceSeriesV1_Bucket {
  start: string;
  turns: number;
  errors: number;
  p50_ms: number | null;
  p95_ms: number | null;
  input_tokens: number | null;
  output_tokens: number | null;
  cached_tokens?: number | null;
  cost_usd?: number | null;
  cost_by_model?: {
    [k: string]: number;
  };
  tokens_by_model?: {
    [k: string]: number;
  };
  sessions?: number;
  latency_histogram?: {
    /**
     * @minItems 1
     */
    bounds_ms: number[];
    /**
     * @minItems 2
     */
    counts: number[];
  } | null;
}

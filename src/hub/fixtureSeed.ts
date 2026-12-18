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

// The default fixture seed for `OfflineHubClient`, used by Vitest and `npm run dev` without a hub.
// It maps the samples the fleet already shows (`agentSeeds.ts`, `fixtureEnvironments.ts`) onto the hub's contracts,
// kept separate from `OfflineHubClient.ts` so `--mode research` bundles only the scenario seed without fixture data.
import {
  ADK_METRICS_OUTPUT_TOKENS,
  ADK_METRICS_PROMPT_TOKENS,
  ADK_METRICS_SPEND_DETAIL,
  ADK_METRICS_SPEND_LABEL,
  ADK_METRICS_TOKENS_DETAIL,
  ADK_METRICS_TOKENS_LABEL,
  ADK_METRICS_TOKEN_VOLUME,
} from '../copy.ts';
import { DEFAULT_HUB_ENVIRONMENTS } from '../lib/environment.ts';
import type { AdkContent, AdkEvent, AdkSession, AdkWorkflowGraph } from './adkTypes.ts';
import { demoTokenSeedFor } from './agentSeeds.ts';
import { dataAdapterAppInfo } from './dataAdapterGraphs.ts';
import { HubError, type ListAgentsOptions } from './HubClient.ts';
import { OfflineHubClient, type OfflineHubSeed } from './OfflineHubClient.ts';
import {
  RUNTIME_USER_ID,
  agentCardPath,
  checkRuntimePath,
  targetOf as runtimeTargetOf,
  type RuntimeClient,
  type RuntimeRequestInit,
  type RuntimeTarget,
} from './runtime.ts';
import { DEFAULT_HUB_TARGETS } from './targets.ts';
import type {
  AgentAction,
  AgentRow,
  AgentRowLifecycle,
  AgentStage,
  AgentTarget,
  AgentsList,
  AppInfo,
  DeploymentMetricsDoc,
  DeploymentMetricsRange,
  EvalDatasetDoc,
  EvalDatasetListDoc,
  EvalMetricItem,
  EvalRunDoc,
  EvalRunListDoc,
  ExtensionListDoc,
  HubInfo,
  HubSession,
  JobEvent,
  LogsDoc,
  RevisionsDoc,
  RuntimeInfo,
  SignalRecord,
  SignalStateUpdate,
  SignalsDoc,
  SignalsQuery,
  TraceListDoc,
  TraceSeriesDoc,
  TrajectoryDoc,
} from './types.ts';

type Environment = {
  id: string;
  tier: 'dev' | 'staging' | 'prod';
  gcpProjectId: string;
  region: string;
  target: string;
  revision: string | null;
  state: 'ready' | 'updating' | 'failed' | 'not-deployed';
};

const STAGE_BY_TIER: Record<Environment['tier'], AgentStage> = { dev: 'Dev', staging: 'Staging', prod: 'Prod' };
const STAGE_ORDER: AgentStage[] = ['Build', 'Dev', 'Staging', 'Prod'];
const LOCAL_ACTIONS: AgentAction[] = ['build', 'eval', 'deploy'];

/** The UI's `agent_engine` is the contract's `agent_runtime` (map item C9). */
const targetOf = (target: string): AgentTarget => (target === 'agent_engine' ? 'agent_runtime' : (target as AgentTarget));

/** STATE as the hub derives it from a live `get` (agents-cli 2.0 section 4.2.1). `state` is a wire value, not UI copy. */
function stateOf(env: Environment, target: AgentTarget): Pick<AgentRow, 'state' | 'state_kind' | 'attention'> {
  if (env.state === 'failed') return { state: 'not ready', state_kind: 'failed', attention: true };
  if (env.state === 'updating') return { state: 'updating', state_kind: 'updating' };
  return { state: target === 'cloud_run' ? 'serving' : 'deployed', state_kind: 'serving' };
}

const UNSTAGED_LIFECYCLE: AgentRowLifecycle = {
  stage: null,
  entered_at: null,
  gates: [],
  blockers: [],
  next_action: null,
  loop: { closes: { done: false, evidence: null }, lap: 0 },
};

const FLEET_WHERE = 'trailhead-prod / us-central1-a / acli / platform-fleet';
// What the hub stamps on a hook's rows: the extension's name and its manifest's display name.
const BY_EXTENSION = { target: 'substrate', extension: 'substrate', extension_label: 'Substrate' } as const;

const FIXTURE_EXTENSION_ROWS: readonly AgentRow[] = [
  { agent: 'platform-fleet', ...BY_EXTENSION, where: FLEET_WHERE, state: '3 agents (1 awake)', state_kind: 'serving', you_can: ['view'], stage: 'Prod', lifecycle: UNSTAGED_LIFECYCLE },
  {
    agent: 'pr-triage',
    ...BY_EXTENSION,
    where: FLEET_WHERE,
    state: 'awake',
    state_kind: 'serving',
    you_can: ['view', 'chat'],
    stage: 'Prod',
    harness: 'claude-code',
    attention: 'Waiting for approval: push to main',
    lifecycle: UNSTAGED_LIFECYCLE,
  },
  { agent: 'release-notes', ...BY_EXTENSION, where: FLEET_WHERE, state: 'asleep', state_kind: 'inactive', you_can: ['view', 'chat'], stage: 'Prod', harness: 'adk', protocols: ['adk'], lifecycle: UNSTAGED_LIFECYCLE },
  {
    agent: 'dep-bumper',
    ...BY_EXTENSION,
    where: FLEET_WHERE,
    state: 'suspended',
    state_kind: 'inactive',
    you_can: ['view'],
    stage: 'Prod',
    harness: 'claude-code',
    attention: true,
    missing_role_hint: 'roles/example.operator',
    lifecycle: UNSTAGED_LIFECYCLE,
  },
];

const FIXTURE_UNLISTED_ROWS: readonly AgentRow[] = [
  {
    agent: 'faq-responder',
    target: 'cloud_run',
    where: 'trailhead-sandbox / us-central1',
    state: 'unlisted',
    state_kind: 'unlisted',
    you_can: ['view', 'chat'],
    stage: 'Dev',
    url: 'projects/trailhead-sandbox/locations/us-central1/services/faq-responder',
    // The hub may still flag it; unlisted rows never count toward attention.
    attention: 'Cloud Run reports not ready',
    lifecycle: UNSTAGED_LIFECYCLE,
  },
  {
    agent: 'intake-router',
    target: 'agent_runtime',
    where: 'trailhead-sandbox / us-central1',
    state: 'unlisted',
    state_kind: 'unlisted',
    you_can: ['view'],
    stage: 'Dev',
    url: 'projects/trailhead-sandbox/locations/us-central1/reasoningEngines/4417',
    lifecycle: UNSTAGED_LIFECYCLE,
  },
];

const copyRows = (rows: readonly AgentRow[]): AgentRow[] => JSON.parse(JSON.stringify(rows)) as AgentRow[];

function fixtureLifecycleFor(app: string, deployed: readonly Environment[], local: boolean): AgentRowLifecycle {
  const hasFailed = deployed.some((e) => e.state === 'failed');
  const hasUpdating = deployed.some((e) => e.state === 'updating');
  const prodEnv = deployed.find((e) => e.tier === 'prod' && e.state !== 'failed');
  const stage = !deployed.length ? 'Evaluate' : hasFailed || hasUpdating ? 'Ship' : 'Operate';
  const nextEnv = prodEnv ? null : deployed.some((e) => e.tier === 'staging' && e.state !== 'failed') ? 'prod' : deployed.length ? 'staging' : 'dev';
  return {
    stage,
    entered_at: null,
    gates: [
      { stage: 'Build', env: null, passed: true, evidence: local ? { repo: `./agents/${app}` } : { record: deployed[0]?.id ?? null } },
      { stage: 'Evaluate', env: deployed.length ? null : 'dev', passed: deployed.length > 0, ...(deployed.length ? {} : { blocker: 'no-eval' as const }), evidence: null },
      { stage: 'Ship', env: deployed[0]?.id ?? 'dev', passed: deployed.some((e) => e.state !== 'failed'), ...(deployed.some((e) => e.state !== 'failed') ? {} : { blocker: 'not-deployed' as const }), evidence: null },
      { stage: 'Operate', env: prodEnv?.id ?? 'prod', passed: Boolean(prodEnv), ...(prodEnv ? {} : { blocker: 'not-deployed' as const }), evidence: null },
    ],
    blockers: [],
    next_action: !deployed.length
      ? { label: 'Run an eval', route: 'eval-runs' }
      : nextEnv
        ? { label: 'Deploy the agent', route: 'deployments', env: nextEnv }
        : { label: 'Turn failed traces into eval cases', route: 'traces', env: prodEnv?.id ?? 'prod' },
    loop: { closes: { done: Boolean(prodEnv && !hasFailed && !hasUpdating), evidence: null }, lap: prodEnv ? 1 : 0 },
  };
}

export async function fixtureAgentsList(options?: ListAgentsOptions): Promise<AgentsList> {
  if (options?.unlisted) {
    return { schema: 'agents-list/v1', rows: __ACC_DEMO__ ? copyRows(FIXTURE_UNLISTED_ROWS) : [], notes: [] };
  }
  const [{ FLEET_SEEDS, FLEET_CLOUD_ONLY }, { agentEnvironments }] = await Promise.all([
    import('./agentSeeds.ts'),
    import('./fixtureEnvironments.ts'),
  ]);
  const cloudOnly = new Set<string>(FLEET_CLOUD_ONLY);
  const rows: AgentRow[] = [];
  for (const [app, seed] of Object.entries(FLEET_SEEDS)) {
    const local = !cloudOnly.has(app);
    // A declared environment with nothing deployed has no catalog record, so no row.
    const deployed = (agentEnvironments({ app, deployments: [], deployedRevision: seed.deployedRevision }) as Environment[]).filter(
      (env) => env.state !== 'not-deployed',
    );
    const stage = deployed.reduce<AgentStage>(
      (best, env) => (STAGE_ORDER.indexOf(STAGE_BY_TIER[env.tier]) > STAGE_ORDER.indexOf(best) ? STAGE_BY_TIER[env.tier] : best),
      'Build',
    );
    const lifecycle = fixtureLifecycleFor(app, deployed, local);
    if (local) {
      rows.push({ agent: app, target: 'local', where: `./agents/${app}`, state: deployed.length ? 'linked' : 'not deployed', state_kind: 'local', you_can: LOCAL_ACTIONS, stage, lifecycle });
    }
    for (const env of deployed) {
      const target = targetOf(env.target);
      rows.push({
        agent: app,
        env: env.id,
        target,
        where: `${env.gcpProjectId} / ${env.region}`,
        ...stateOf(env, target),
        you_can: local ? ['view', 'chat', 'eval'] : ['view', 'chat'],
        stage,
        ...(env.revision ? { ref: env.revision } : {}),
        lifecycle,
      });
    }
  }
  if (__ACC_DEMO__ && options?.extensions !== false) {
    rows.push(...copyRows(FIXTURE_EXTENSION_ROWS));
  }
  if (options?.all) {
    rows.push(
      {
        agent: 'billing-api',
        target: 'cloud_run',
        where: 'trailhead-sandbox / us-central1',
        state: 'unlisted',
        state_kind: 'unlisted',
        you_can: ['view'],
        stage: 'Dev',
        other_service: true,
        url: 'projects/trailhead-sandbox/locations/us-central1/services/billing-api',
        lifecycle: UNSTAGED_LIFECYCLE,
      },
      {
        agent: 'auth-gateway',
        target: 'cloud_run',
        where: 'trailhead-sandbox / us-central1',
        state: 'unlisted',
        state_kind: 'unlisted',
        you_can: ['view'],
        stage: 'Dev',
        other_service: true,
        url: 'projects/trailhead-sandbox/locations/us-central1/services/auth-gateway',
        lifecycle: UNSTAGED_LIFECYCLE,
      },
    );
  }
  rows.sort((a, b) => a.agent.localeCompare(b.agent) || a.target.localeCompare(b.target) || a.where.localeCompare(b.where));
  return { schema: 'agents-list/v1', rows, notes: [] };
}

/** The fixture hub's signed-in account. A wire value, not UI copy. */
const FIXTURE_EMAIL = 'you@example.com';

/** A signed-in local hub, as `agents-cli hub serve` answers with user ADC. Catalog projects are the fleet samples' own. */
export async function fixtureSession(): Promise<HubSession> {
  const { rows } = await fixtureAgentsList({ extensions: false });
  const projects = new Set(rows.filter((r) => r.target !== 'local').map((r) => r.where.split(' / ')[0]));
  return {
    schema: 'hub-session/v1',
    host: 'local',
    signed_in: true,
    credential_source: 'adc_user',
    email: FIXTURE_EMAIL,
    catalog_projects: [...projects].sort(),
    capabilities: { cloud_writes: true },
    notes: [],
  };
}

/** The fixture hub's API versions and CLI version. Wire values, not UI copy. */
const FIXTURE_CONTRACT_VERSION = '1.0';
const FIXTURE_CLI_VERSION = '2.0.0.dev0';
const FIXTURE_ADK_VERSION = '2.11.0';

/** What a local fixture runtime lists, as the hub reports it in `hub-info/v1` `runtimes`. */
function fixtureRuntimeInfo(agent: string): RuntimeInfo {
  const routes = Object.entries(FIXTURE_ADK_PATHS).flatMap(([path, item]) => Object.keys(item).map((m) => `${m.toUpperCase()} ${path}`));
  return { agent, reachable: true, adk_version: FIXTURE_ADK_VERSION, routes: routes.sort(), harness: false, debug_trace: true };
}

/** A local hub with the Harbor and Substrate extensions installed, as `agents-cli info --json` reports them. */
export async function fixtureInfo(): Promise<HubInfo> {
  return {
    schema: 'hub-info/v1',
    api_version: 'v1',
    contract_version: FIXTURE_CONTRACT_VERSION,
    min_contract_version: FIXTURE_CONTRACT_VERSION,
    default_region: 'us-east1',
    trust_policy: {
      rules: [{ match: 'github.com/google/*', tier: '1p' }],
    },
    cli: {
      cli_version: FIXTURE_CLI_VERSION,
      project_name: null,
      extensions: [
        { command: 'hub.harbor', extension: 'harbor', scope: 'user', kind: 'group', run: ['agents-cli-harbor'], requires: '>=2.0', blocked: false },
        { command: 'hub.substrate', extension: 'substrate', scope: 'user', kind: 'group', run: ['agents-cli-substrate'], requires: '>=2.0', blocked: false },
      ],
    },
    runtimes: [
      fixtureRuntimeInfo('support_agent'),
      { agent: 'support_agent', env: 'prod', reachable: true, adk_version: FIXTURE_ADK_VERSION, routes: ['GET /list-apps', 'POST /run_sse'], harness: false, debug_trace: false },
    ],
    targets: DEFAULT_HUB_TARGETS.map((t) => ({ ...t, deploy_options: [...t.deploy_options] })),
    environments: {
      tiers: [...DEFAULT_HUB_ENVIRONMENTS.tiers],
      promotion_order: [...DEFAULT_HUB_ENVIRONMENTS.promotion_order],
      serving_order: [...DEFAULT_HUB_ENVIRONMENTS.serving_order],
      aliases: { ...DEFAULT_HUB_ENVIRONMENTS.aliases },
    },
  };
}

const FIXTURE_SESSION_TIME = 1_793_000_000;

function fixtureRuntimeSession(app: string, id = `${app}-session-1`): AdkSession {
  return {
    id,
    appName: app,
    userId: RUNTIME_USER_ID,
    state: {},
    events: [
      { id: `${id}-e1`, author: 'user', timestamp: FIXTURE_SESSION_TIME, content: { role: 'user', parts: [{ text: 'hello' }] } },
      { id: `${id}-e2`, author: app, timestamp: FIXTURE_SESSION_TIME + 1, content: { role: 'model', parts: [{ text: 'Hi. How can I help?' }] } },
    ],
    lastUpdateTime: FIXTURE_SESSION_TIME + 1,
  };
}

/** The `--events jsonl` lines a fixture eval run writes, then the hub's `job_end`. */
const FIXTURE_EVAL_EVENTS: Omit<JobEvent, 'offset'>[] = [
  { type: 'started', command: ['agents-cli', 'eval', 'run', '--events', 'jsonl'] },
  { type: 'progress', step: 'generate', done: 2, total: 2 },
  { type: 'progress', step: 'grade', done: 2, total: 2 },
  { type: 'result', passed: 2, failed: 0 },
  { type: 'job_end', state: 'succeeded', exit_code: 0 },
];

/** What `agents-cli eval metric list --json` names: the SDK's predefined metrics, upper-cased without versions. */
const FIXTURE_EVAL_METRICS: readonly EvalMetricItem[] = [
  { name: 'rouge_1', kind: 'code', execution: 'local', direction: 'higher', default_threshold: null, aliases: ['response_match_score'], description: 'ROUGE-1 F-measure of the final response.' },
  { name: 'tool_trajectory', kind: 'code', execution: 'local', direction: 'higher', default_threshold: null, aliases: ['tool_trajectory_avg_score'], description: 'Whether the tool calls match the expected ones.' },
  { name: 'token_usage', kind: 'efficiency', execution: 'local', direction: 'lower', default_threshold: null, aliases: ['token_count'], description: 'Tokens per turn.' },
  { name: 'FINAL_RESPONSE_MATCH', kind: 'hosted', execution: 'vertex', direction: 'higher', default_threshold: null },
  { name: 'FINAL_RESPONSE_QUALITY', kind: 'hosted', execution: 'vertex', direction: 'higher', default_threshold: null },
  { name: 'HALLUCINATION', kind: 'hosted', execution: 'vertex', direction: 'higher', default_threshold: null },
  { name: 'SAFETY', kind: 'hosted', execution: 'vertex', direction: 'higher', default_threshold: null },
  { name: 'TOOL_USE_QUALITY', kind: 'hosted', execution: 'vertex', direction: 'higher', default_threshold: null },
];

/** The lines a fixture deploy job writes (`agents-cli deploy --events jsonl`, deploy/v1), then the hub's `job_end`. */
const FIXTURE_DEPLOY_EVENTS: Omit<JobEvent, 'offset'>[] = [
  { type: 'progress', ts: '2026-11-20T10:00:00.000Z', step: 'validate', message: 'Checking the project and flags' },
  { type: 'progress', ts: '2026-11-20T10:00:01.000Z', step: 'deploy', message: 'Deploying billing-assistant to Cloud Run' },
  { type: 'log', ts: '2026-11-20T10:00:05.000Z', level: 'info', source: 'gcloud', message: 'Building Container...done' },
  { type: 'progress', ts: '2026-11-20T10:01:30.000Z', step: 'write_record', message: 'Writing the catalog record' },
  {
    type: 'result',
    ts: '2026-11-20T10:01:31.000Z',
    data: {
      schema: 'deploy/v1',
      agent: 'billing-assistant',
      env: 'dev',
      target: 'cloud_run',
      project: 'fixture-project',
      region: 'us-central1',
      service_name: 'billing-assistant',
      status: 'deployed',
      resource: 'projects/fixture-project/locations/us-central1/services/billing-assistant',
      url: 'https://billing-assistant-123456789.us-central1.run.app',
      console_url: 'https://console.cloud.google.com/run/detail/us-central1/billing-assistant/metrics?project=fixture-project',
      operation: null,
      record: 'gs://fixture-project-agents-cli/registry/billing-assistant~dev.json',
      trajectories: null,
    },
  },
  { type: 'job_end', state: 'succeeded', exit_code: 0 },
];

/** Waits a tick between streamed items so a consumer sees them arrive one by one, and honours `signal`. */
async function* paced<T>(items: readonly T[], signal?: AbortSignal): AsyncGenerator<T> {
  for (const item of items) {
    signal?.throwIfAborted();
    await Promise.resolve();
    yield item;
  }
}

/** The ADK runtime routes every fixture runtime lists in its `/openapi.json`. */
const FIXTURE_ADK_PATHS: Record<string, Record<string, object>> = {
  '/list-apps': { get: {} },
  '/apps/{app_name}/users/{user_id}/sessions': { get: {}, post: {} },
  '/apps/{app_name}/users/{user_id}/sessions/{session_id}': { get: {}, delete: {} },
  '/run_sse': { post: {} },
  '/debug/trace/session/{session_id}': { get: {} },
  '/debug/trace/{event_id}': { get: {} },
  '/apps/{app_name}/app-info': { get: {} },
};

/**
 * What one agent's fixture runtime serves beyond a plain ADK runtime. Core holds no archetype samples (archetype
 * boundaries), so a module or test that has extra runtime routes passes them in via `FixtureRuntimeData`.
 */
export interface FixtureRuntimeData {
  /** Apps `/list-apps` returns. Defaults to one app named after the agent. */
  apps?: string[];
  /** Extra paths its `/openapi.json` lists beyond standard ADK routes. */
  paths?: Record<string, Record<string, object>>;
  /** Sessions by app. Apps not listed get one sample session. */
  sessions?: Record<string, AdkSession[]>;
  /** Answers by `"<METHOD> <path>"`, the runtime path without its query. */
  responses?: Record<string, unknown>;
}

const WORKFLOW_GRAPHS: Record<string, AdkWorkflowGraph> = {
  order_workflow: {
    nodes: [
      { name: '__START__', type: 'start' },
      { name: 'intake_classifier', type: 'function' },
      { name: 'order_lookup', type: 'agent', description: 'Looks up customer orders and transaction line items.' },
      { name: 'fraud_check', type: 'function' },
      { name: 'join_verification', type: 'join' },
      { name: 'refund_policy_critic', type: 'agent', description: 'Evaluates refund exceptions against merchant policy.' },
      { name: 'issue_refund', type: 'function' },
    ],
    edges: [
      { from_node: '__START__', to_node: 'intake_classifier' },
      { from_node: 'intake_classifier', to_node: 'order_lookup' },
      { from_node: 'intake_classifier', to_node: 'fraud_check' },
      { from_node: 'order_lookup', to_node: 'join_verification' },
      { from_node: 'fraud_check', to_node: 'join_verification' },
      { from_node: 'join_verification', to_node: 'refund_policy_critic' },
      { from_node: 'refund_policy_critic', to_node: 'issue_refund' },
    ],
  },
  incident_hybrid: {
    nodes: [
      { name: '__START__', type: 'start' },
      { name: 'check_slo_metrics', type: 'function' },
      { name: 'triage_analyst', type: 'agent', description: 'Analyzes error logs and metrics spikes to isolate offending service.' },
      {
        name: 'coding_assistant',
        type: 'agent',
        description: 'Coding sub-node for automated codebase investigation and patch application.',
        tools: [
          { name: 'bash', description: 'Executes non-blocking shell commands in isolated sandbox container.' },
          { name: 'read_file', description: 'Reads files from target repository.' },
          { name: 'edit_file', description: 'Applies diff patches to repo source files.' },
        ],
      },
      { name: 'verify_rollout', type: 'function' },
    ],
    edges: [
      { from_node: '__START__', to_node: 'check_slo_metrics' },
      { from_node: 'check_slo_metrics', to_node: 'triage_analyst' },
      { from_node: 'triage_analyst', to_node: 'coding_assistant' },
      { from_node: 'coding_assistant', to_node: 'verify_rollout' },
    ],
  },
  incident_responder: {
    nodes: [
      { name: '__START__', type: 'start' },
      { name: 'check_slo_metrics', type: 'function' },
      { name: 'triage_analyst', type: 'agent', description: 'Analyzes error logs and metrics spikes to isolate offending service.' },
      {
        name: 'coding_assistant',
        type: 'agent',
        description: 'Coding assistant sub-node for automated codebase investigation and patch application.',
        tools: [
          { name: 'bash', description: 'Executes non-blocking shell commands in isolated sandbox container.' },
          { name: 'read_file', description: 'Reads files from target repository.' },
          { name: 'edit_file', description: 'Applies diff patches to repo source files.' },
        ],
      },
      { name: 'verify_rollout', type: 'function' },
    ],
    edges: [
      { from_node: '__START__', to_node: 'check_slo_metrics' },
      { from_node: 'check_slo_metrics', to_node: 'triage_analyst' },
      { from_node: 'triage_analyst', to_node: 'coding_assistant' },
      { from_node: 'coding_assistant', to_node: 'verify_rollout' },
    ],
  },
};

const FIXTURE_APP_INFOS: Record<string, AppInfo> = {
  billing_assistant: {
    name: 'billing_assistant',
    rootAgentName: 'billing_assistant',
    description: 'Answers billing questions: invoices, charges and refunds.',
    language: 'python',
    agents: {
      billing_assistant: {
        name: 'billing_assistant',
        description: 'Answers billing questions: invoices, charges and refunds.',
        tools: [
          { functionDeclarations: [{ name: 'get_invoice_history', description: 'Fetches recent customer invoices and payment history.' }] },
          { functionDeclarations: [{ name: 'check_charge_status', description: 'Checks pending or completed charge status.' }] },
          { functionDeclarations: [{ name: 'lookup_tax_rate', description: 'Calculates applicable state and local sales tax.' }] },
        ],
        sub_agents: ['refund_specialist'],
      },
      refund_specialist: {
        name: 'refund_specialist',
        description: 'Calculates refund eligibility and issues credit memo.',
        tools: [
          { functionDeclarations: [{ name: 'calculate_refund_amount', description: 'Calculates pro-rated refund amount based on cancellation date.' }] },
          { functionDeclarations: [{ name: 'issue_credit_memo', description: 'Issues credit memo to original payment method.' }] },
        ],
      },
    },
  },
  support_agent: {
    name: 'support_agent',
    rootAgentName: 'support_agent',
    description: 'Customer support coordinator with tier-2 escalation.',
    language: 'python',
    agents: {
      support_agent: {
        name: 'support_agent',
        description: 'Customer support coordinator with tier-2 escalation.',
        tools: [
          { functionDeclarations: [{ name: 'search_knowledge_base', description: 'Searches public and internal help center articles.' }] },
          { functionDeclarations: [{ name: 'verify_customer_identity', description: 'Validates customer authentication token.' }] },
        ],
        sub_agents: ['account_specialist', 'technical_support'],
      },
      account_specialist: {
        name: 'account_specialist',
        description: 'Manages subscription tier and payment method updates.',
        tools: [
          { functionDeclarations: [{ name: 'update_subscription_plan', description: 'Upgrades or downgrades subscription plan tier.' }] },
        ],
      },
      technical_support: {
        name: 'technical_support',
        description: 'Diagnoses connectivity and system integration issues.',
        tools: [
          { functionDeclarations: [{ name: 'run_diagnostic_ping', description: 'Checks system reachability and health endpoint status.' }] },
        ],
      },
    },
  },
  coding_assistant: {
    name: 'coding_assistant',
    rootAgentName: 'coding_assistant',
    description: 'Coding assistant for codebase investigation, patch creation, and review.',
    language: 'python',
    agents: {
      coding_assistant: {
        name: 'coding_assistant',
        description: 'Coding assistant for codebase investigation, patch creation, and review.',
        tools: [
          { functionDeclarations: [{ name: 'read_file', description: 'Reads file contents from target repository.' }] },
          { functionDeclarations: [{ name: 'edit_file', description: 'Applies diff patches to repo source files.' }] },
          { functionDeclarations: [{ name: 'run_tests', description: 'Executes repository test runner.' }] },
          { functionDeclarations: [{ name: 'git_diff', description: 'Shows uncommitted changes in current working tree.' }] },
        ],
        sub_agents: ['linter_agent', 'test_runner'],
      },
      linter_agent: {
        name: 'linter_agent',
        description: 'Runs static analysis and syntax checks.',
        tools: [
          { functionDeclarations: [{ name: 'check_style', description: 'Runs configured style linter.' }] },
        ],
      },
      test_runner: {
        name: 'test_runner',
        description: 'Executes unit and integration test suites.',
        tools: [
          { functionDeclarations: [{ name: 'pytest_runner', description: 'Runs pytest on test target paths.' }] },
        ],
      },
    },
  },
  gear_advisor: {
    name: 'gear_advisor',
    rootAgentName: 'gear_advisor',
    description: 'Recommends outdoor gear and verifies current warehouse inventory.',
    language: 'python',
    agents: {
      gear_advisor: {
        name: 'gear_advisor',
        description: 'Recommends outdoor gear and verifies current warehouse inventory.',
        tools: [
          { functionDeclarations: [{ name: 'search_catalog', description: 'Searches product catalog by category and specifications.' }] },
          { functionDeclarations: [{ name: 'compare_specs', description: 'Compares specifications across two or more products.' }] },
        ],
        sub_agents: ['inventory_checker', 'shipping_estimator'],
      },
      inventory_checker: {
        name: 'inventory_checker',
        description: 'Checks regional warehouse stock levels.',
        tools: [
          { functionDeclarations: [{ name: 'query_stock', description: 'Queries inventory database by SKU and fulfillment center.' }] },
        ],
      },
      shipping_estimator: {
        name: 'shipping_estimator',
        description: 'Calculates delivery transit times and shipping rates.',
        tools: [
          { functionDeclarations: [{ name: 'estimate_delivery', description: 'Calculates estimated delivery arrival dates.' }] },
        ],
      },
    },
  },
  order_workflow: {
    name: 'order_workflow',
    rootAgentName: 'order_workflow',
    description: 'Autonomous refund orchestration workflow with parallel order lookup, fraud verification, and policy review.',
    language: 'python',
    agents: {
      order_workflow: {
        name: 'order_workflow',
        description: 'Autonomous refund orchestration workflow with parallel order lookup, fraud verification, and policy review.',
        sub_agents: ['intake_classifier', 'order_lookup', 'fraud_check', 'refund_policy_critic'],
        graph: WORKFLOW_GRAPHS.order_workflow,
      },
      intake_classifier: {
        name: 'intake_classifier',
        description: 'Classifies order inquiry type and priority.',
        tools: [
          { functionDeclarations: [{ name: 'classify_intent', description: 'Classifies user message into support intent category.' }] },
        ],
      },
      order_lookup: {
        name: 'order_lookup',
        description: 'Looks up customer orders and transaction line items.',
        tools: [
          { functionDeclarations: [{ name: 'query_orders_db', description: 'Queries order database by order ID or customer email.' }] },
        ],
      },
      fraud_check: {
        name: 'fraud_check',
        description: 'Evaluates anomaly and fraud risk scoring.',
        tools: [
          { functionDeclarations: [{ name: 'evaluate_fraud_score', description: 'Calculates fraud risk score based on transaction velocity.' }] },
        ],
      },
      refund_policy_critic: {
        name: 'refund_policy_critic',
        description: 'Evaluates refund exceptions against merchant policy.',
        tools: [
          { functionDeclarations: [{ name: 'validate_policy', description: 'Validates return window and restocking fee policy.' }] },
        ],
      },
    },
  },
  incident_responder: {
    name: 'incident_responder',
    rootAgentName: 'incident_responder',
    description: 'Hybrid multi-agent workflow combining SLO telemetry, triage analyst, coding harness, and canary verification.',
    language: 'python',
    agents: {
      incident_responder: {
        name: 'incident_responder',
        description: 'Hybrid multi-agent workflow combining SLO telemetry, triage analyst, coding harness, and canary verification.',
        sub_agents: ['triage_analyst', 'coding_assistant', 'canary_verifier'],
        graph: WORKFLOW_GRAPHS.incident_responder,
      },
      triage_analyst: {
        name: 'triage_analyst',
        description: 'Analyzes error logs and metrics spikes to isolate offending service.',
        tools: [
          { functionDeclarations: [{ name: 'query_slo_metrics', description: 'Queries Prometheus/Cloud Monitoring for latency and error budget burn.' }] },
          { functionDeclarations: [{ name: 'read_stacktrace', description: 'Retrieves top application crash stacktraces from Cloud Error Reporting.' }] },
        ],
      },
      coding_assistant: {
        name: 'coding_assistant',
        description: 'Coding assistant sub-node for automated codebase investigation and patch application.',
        tools: [
          { functionDeclarations: [{ name: 'bash', description: 'Executes non-blocking shell commands in isolated sandbox container.' }] },
          { functionDeclarations: [{ name: 'read_file', description: 'Reads files from target repository.' }] },
          { functionDeclarations: [{ name: 'edit_file', description: 'Applies diff patches to repo source files.' }] },
        ],
      },
      canary_verifier: {
        name: 'canary_verifier',
        description: 'Verifies canary rollout health against production baselines.',
        tools: [
          { functionDeclarations: [{ name: 'check_canary_health', description: 'Evaluates error rate diff between canary and baseline deployments.' }] },
        ],
      },
    },
  },
  incident_hybrid: {
    name: 'incident_hybrid',
    rootAgentName: 'incident_hybrid',
    description: 'Hybrid multi-agent workflow combining SLO telemetry, triage analyst, coding harness, and canary verification.',
    language: 'python',
    agents: {
      incident_hybrid: {
        name: 'incident_hybrid',
        description: 'Hybrid multi-agent workflow combining SLO telemetry, triage analyst, coding harness, and canary verification.',
        sub_agents: ['triage_analyst', 'coding_assistant', 'canary_verifier'],
        graph: WORKFLOW_GRAPHS.incident_hybrid,
      },
      triage_analyst: {
        name: 'triage_analyst',
        description: 'Analyzes error logs and metrics spikes to isolate offending service.',
        tools: [
          { functionDeclarations: [{ name: 'query_slo_metrics', description: 'Queries Prometheus/Cloud Monitoring for latency and error budget burn.' }] },
        ],
      },
      coding_assistant: {
        name: 'coding_assistant',
        description: 'Coding sub-node for automated codebase investigation and patch application.',
        tools: [
          { functionDeclarations: [{ name: 'bash', description: 'Executes non-blocking shell commands in isolated sandbox container.' }] },
          { functionDeclarations: [{ name: 'read_file', description: 'Reads files from target repository.' }] },
          { functionDeclarations: [{ name: 'edit_file', description: 'Applies diff patches to repo source files.' }] },
        ],
      },
      canary_verifier: {
        name: 'canary_verifier',
        description: 'Verifies canary rollout health.',
        tools: [
          { functionDeclarations: [{ name: 'check_canary_health', description: 'Evaluates error rate diff between canary and baseline deployments.' }] },
        ],
      },
    },
  },
};

/** What a Python runtime's `app-info` answers for an agent. */
export function fixtureAppInfo(app: string): AppInfo {
  if (FIXTURE_APP_INFOS[app]) return FIXTURE_APP_INFOS[app];
  const tier2 = dataAdapterAppInfo(app);
  if (tier2) return tier2;
  return {
    name: app,
    rootAgentName: app,
    description: '',
    language: 'python',
    agents: { [app]: { name: app, description: '', instruction: '', tools: [], sub_agents: [] } },
  };
}

/** A runtime that answers from samples: a plain ADK runtime, plus whatever its `FixtureRuntimeData` adds. */
class FixtureRuntime implements RuntimeClient {
  constructor(
    readonly agent: string,
    readonly env: string | undefined,
    private readonly data: FixtureRuntimeData,
  ) {}

  async request<T = unknown>(path: string, init: RuntimeRequestInit = {}): Promise<T> {
    checkRuntimePath(path);
    init.signal?.throwIfAborted();
    const method = init.method ?? 'GET';
    const url = path.split('?')[0];
    const answer = (value: unknown) => value as T;
    const key = `${method} ${url}`;
    if (this.data.responses && key in this.data.responses) return answer(this.data.responses[key]);

    if (method === 'GET' && url === '/list-apps') return answer(this.data.apps ?? [this.agent]);
    if (method === 'GET' && url === '/openapi.json') {
      const paths = { ...FIXTURE_ADK_PATHS, ...this.data.paths };
      return answer({ openapi: '3.1.0', info: { title: 'ADK runtime (fixture)', version: '0' }, paths });
    }
    const trace = /^\/debug\/trace\/([^/]+)$/.exec(url);
    if (method === 'GET' && trace) {
      return answer({ 'gcp.vertex.agent.event_id': decodeURIComponent(trace[1]), 'gcp.vertex.agent.app_name': this.agent, name: 'call_llm' });
    }
    if (method === 'GET' && url === '/version') return answer({ version: FIXTURE_ADK_VERSION, language: 'python' });
    const appInfo = /^\/apps\/([^/]+)\/app-info$/.exec(url);
    if (method === 'GET' && appInfo) return answer(fixtureAppInfo(decodeURIComponent(appInfo[1])));
    // A plain `adk api_server` mounts no A2A routes: a card answers only from `responses`.
    const card = /^\/a2a\/([^/]+)\/\.well-known\/agent-card\.json$/.exec(url);
    if (method === 'GET' && card) throw new HubError(`${agentCardPath(decodeURIComponent(card[1]))} not found`, 404, 'runtime_error');
    const sessions = /^\/apps\/([^/]+)\/users\/([^/]+)\/sessions(?:\/([^/]+))?(\/artifacts)?$/.exec(url);
    if (sessions) {
      const app = decodeURIComponent(sessions[1]);
      const all = this.data.sessions?.[app] ?? [fixtureRuntimeSession(app)];
      const id = sessions[3] && decodeURIComponent(sessions[3]);
      if (method === 'GET' && sessions[4]) return answer([]);
      if (method === 'GET' && !id) return answer(all);
      if (method === 'POST' && !id) return answer({ ...fixtureRuntimeSession(app, `${app}-session-${Date.now()}`), events: [], userId: decodeURIComponent(sessions[2]) });
      if (method === 'DELETE' && id) return answer(undefined);
      const found = method === 'GET' && all.find((s) => s.id === id);
      if (found) return answer(found);
      if (method === 'GET') throw new HubError('Session not found', 404, 'runtime_error');
    }
    // Anything else is not sampled: callers with their own samples (the harness module) fall back to them.
    throw new HubError(`The fixture runtime does not sample ${method} ${url}.`, 503, 'not_available');
  }

  async *sse<T = unknown>(path: string, body: unknown, signal?: AbortSignal): AsyncIterable<T> {
    checkRuntimePath(path);
    if (path !== '/run_sse') throw new HubError(`The fixture runtime has no stream at ${path}.`, 404, 'runtime_error');
    const turn = body as { appName: string; sessionId: string; newMessage?: AdkContent };
    const asked = turn.newMessage?.parts?.map((p) => p.text ?? '').join('') ?? '';
    const id = `${turn.sessionId}-${Date.now()}`;
    const events: AdkEvent[] = [
      { id: `${id}-partial`, author: turn.appName, partial: true, content: { role: 'model', parts: [{ text: 'You said: ' }] } },
      { id, author: turn.appName, turnComplete: true, content: { role: 'model', parts: [{ text: `You said: ${asked}` }] } },
    ];
    yield* paced(events as T[], signal);
  }
}

/**
 * What the read commands print for an agent with nothing deployed or recorded yet: valid documents with empty lists,
 * plus one sample dataset, run and trajectory so detail views have something to open. Views with richer samples keep
 * using them until a lane moves them here.
 */
const FIXTURE_VERSION = '0123456789ab';
const FIXTURE_METRICS_END_MS = Date.parse('2026-11-02T00:00:00Z');
const FIXTURE_METRICS_WINDOWS: Record<DeploymentMetricsRange, { spanSeconds: number; bucketSeconds: number }> = {
  '1h': { spanSeconds: 3600, bucketSeconds: 60 },
  '6h': { spanSeconds: 6 * 3600, bucketSeconds: 300 },
  '1d': { spanSeconds: 86_400, bucketSeconds: 900 },
  '7d': { spanSeconds: 7 * 86_400, bucketSeconds: 3600 },
  '30d': { spanSeconds: 30 * 86_400, bucketSeconds: 14_400 },
};

interface SampleMetricSeed {
  requests: number;
  errorRate: number;
  previousRate: number;
  p95Ms: number;
  firing?: number;
}

const SAMPLE_METRICS: Record<string, SampleMetricSeed> = !__ACC_DEMO__
  ? {}
  : {
      billing_assistant: { requests: 1480, errorRate: 0.012, previousRate: 0.008, p95Ms: 3000 },
      support_agent: { requests: 1180, errorRate: 0.009, previousRate: 0.013, p95Ms: 3700 },
      docs_qa_bot: { requests: 10_460, errorRate: 0.004, previousRate: 0.005, p95Ms: 2100 },
      inventory_agent: { requests: 9600, errorRate: 0.062, previousRate: 0.031, p95Ms: 4700, firing: 16 },
    };

const DEFAULT_METRIC_SEED: SampleMetricSeed = {
  requests: 480,
  errorRate: 0.008,
  previousRate: 0.01,
  p95Ms: 2200,
};

const RANGE_SCALE: Record<DeploymentMetricsRange, number> = {
  '1h': 1 / 24,
  '6h': 0.25,
  '1d': 1,
  '7d': 7,
  '30d': 30,
};

const formatCompact = (n: number) =>
  new Intl.NumberFormat('en-US', { notation: n >= 10_000 ? 'compact' : 'standard', maximumFractionDigits: 1 }).format(n);

const fillTemplate = (template: string, values: Record<string, string>) =>
  template.replace(/\{(\w+)\}/g, (_, k: string) => values[k] ?? '');

function buildFixtureAgentMetrics(agent: string, env: string | undefined, range: DeploymentMetricsRange): DeploymentMetricsDoc {
  const win = FIXTURE_METRICS_WINDOWS[range] ?? FIXTURE_METRICS_WINDOWS['1d'];
  const bucketSeconds = win.bucketSeconds;
  const buckets = Math.max(1, Math.round(win.spanSeconds / bucketSeconds));
  if (!__ACC_DEMO__) {
    return {
      schema: 'deployment-metrics/v1',
      agent,
      ...(env ? { env } : {}),
      range,
      start: new Date(FIXTURE_METRICS_END_MS - win.spanSeconds * 1000).toISOString(),
      end: new Date(FIXTURE_METRICS_END_MS).toISOString(),
      bucket_seconds: bucketSeconds,
      summaries: [],
      charts: [],
    };
  }
  const seed = SAMPLE_METRICS[agent] ?? DEFAULT_METRIC_SEED;
  const tokenSeed = demoTokenSeedFor(agent);
  const scale = RANGE_SCALE[range] ?? 1;
  const requests = Math.max(1, Math.round(seed.requests * scale));
  const firing = seed.firing ? Math.min(buckets, Math.max(1, Math.round((seed.firing / 96) * buckets))) : 0;
  const stepMs = bucketSeconds * 1000;
  const end = Math.floor(Date.now() / stepMs) * stepMs;
  const per = Math.max(1, Math.round(requests / buckets));
  const errors = Math.round(requests * seed.errorRate);
  const hot = Math.min(errors, Math.round(per * 0.25) * firing);
  const cold = buckets - firing;
  const timeAt = (i: number) => new Date(end - (buckets - 1 - i) * stepMs).toISOString();
  const points = (value: (i: number) => number) =>
    Array.from({ length: buckets }, (_, i) => ({ time: timeAt(i), value: value(i) }));
  const server = (i: number) => (i >= cold ? Math.round(hot / Math.max(1, firing)) : i < errors - hot ? 1 : 0);
  const actualRate = errors / requests;
  const totalTokens = Math.round(requests * tokenSeed.tokensPerRequest);
  const totalSpend = Math.round((totalTokens / 1_000_000) * tokenSeed.usdPerMTokens * 100) / 100;
  return {
    schema: 'deployment-metrics/v1',
    agent,
    ...(env ? { env } : {}),
    range,
    start: new Date(end - win.spanSeconds * 1000).toISOString(),
    end: new Date(end).toISOString(),
    bucket_seconds: bucketSeconds,
    summaries: [
      { id: 'requests', label: 'Requests', value: requests, unit: 'requests' },
      {
        id: 'errors',
        label: 'Server errors',
        value: errors,
        unit: 'requests',
        rate: actualRate,
        previous_rate: seed.previousRate,
        detail: `${(actualRate * 100).toFixed(1)}% of requests, last 24 hours`,
      },
      { id: 'latency', label: 'p95 latency', value: seed.p95Ms, unit: 'ms', detail: 'median of buckets, last 24 hours' },
      {
        id: 'tokens',
        label: ADK_METRICS_TOKENS_LABEL,
        value: totalTokens,
        unit: 'count',
        detail: fillTemplate(ADK_METRICS_TOKENS_DETAIL, { rate: formatCompact(tokenSeed.tokensPerRequest) }),
      },
      {
        id: 'spend',
        label: ADK_METRICS_SPEND_LABEL,
        value: totalSpend,
        unit: 'usd',
        detail: fillTemplate(ADK_METRICS_SPEND_DETAIL, { price: tokenSeed.usdPerMTokens.toFixed(2) }),
      },
    ],
    charts: [
      {
        id: 'requests',
        title: 'Requests',
        unit: 'requests',
        kind: 'bars',
        series: [
          { name: '2xx', color: 'success', points: points((i) => Math.max(0, per - server(i))) },
          { name: '4xx', color: 'warning', points: points(() => 0) },
          { name: '5xx', color: 'error', points: points(server) },
        ],
      },
      {
        id: 'token-volume',
        title: ADK_METRICS_TOKEN_VOLUME,
        unit: 'count',
        kind: 'bars',
        series: [
          {
            name: ADK_METRICS_PROMPT_TOKENS,
            color: 'primary',
            points: points((i) => Math.round((Math.max(0, per - server(i)) + server(i)) * tokenSeed.tokensPerRequest * 0.72)),
          },
          {
            name: ADK_METRICS_OUTPUT_TOKENS,
            color: 'tertiary',
            points: points((i) => Math.round((Math.max(0, per - server(i)) + server(i)) * tokenSeed.tokensPerRequest * 0.28)),
          },
        ],
      },
    ],
  };
}

function createFixtureSignals(): SignalRecord[] {
  if (!__ACC_DEMO__) return [];
  const nowIso = new Date(FIXTURE_METRICS_END_MS).toISOString();
  const seenIso = new Date(FIXTURE_METRICS_END_MS - 4 * 3600 * 1000).toISOString();
  return [
    {
      id: 'cm-alert:inventory_agent:prod:error-rate',
      agent: 'inventory_agent',
      env: 'prod',
      category: 'reliability',
      kind: 'cloud-monitoring.alert',
      severity: 'high',
      title: 'Error rate 6.2% exceeds 5% alert',
      reason: '5xx responses elevated on prod: get_stock_level timeout',
      evidence: {
        metric: 'error_rate',
        value: 0.062,
        threshold: 0.05,
        detail: 'Top failing tool: get_stock_level timeout',
      },
      links: {
        fix_route: '/agents/inventory_agent/monitoring',
        console_url: 'https://console.cloud.google.com/monitoring/alerting?project=trailhead-prod',
      },
      source: 'cloud_monitoring',
      first_seen: seenIso,
      last_seen: nowIso,
      state: 'open',
      admitted_to_attention: false,
    },
    {
      id: 'cm-alert:docs_qa_bot:prod:error-rate',
      agent: 'docs_qa_bot',
      env: 'prod',
      category: 'reliability',
      kind: 'cloud-monitoring.alert',
      severity: 'low',
      title: 'Error rate alert policy (5% threshold)',
      reason: 'Error rate 0.4% is under the 5% alert threshold',
      evidence: {
        metric: 'error_rate',
        value: 0.004,
        threshold: 0.05,
      },
      links: {
        fix_route: '/agents/docs_qa_bot/monitoring',
        console_url: 'https://console.cloud.google.com/monitoring/alerting?project=trailhead-prod',
      },
      source: 'cloud_monitoring',
      first_seen: seenIso,
      last_seen: nowIso,
      state: 'open',
      admitted_to_attention: false,
    },
  ];
}

export function fixtureReads(agent: string, env = 'local', range: DeploymentMetricsRange = '1d') {
  const revisions: RevisionsDoc = {
    schema: 'revisions/v1',
    agent,
    env,
    target: 'cloud_run',
    resource: `projects/fixture/locations/us-central1/services/${agent}`,
    traffic: [],
    revisions: [],
  };
  const traces: TraceListDoc = {
    schema: 'trace-list/v1',
    agent,
    source: 'cloud_trace',
    content_captured: false,
    bigquery_provisioned: false,
    traces: [],
  };
  // Nothing deployed: the command's not-deployed answer, an empty series.
  const series: TraceSeriesDoc = {
    schema: 'trace-series/v1',
    agent,
    env,
    source: 'local',
    since: '2026-11-01T00:00:00Z',
    until: '2026-11-02T00:00:00Z',
    bucket_seconds: 3600,
    tokens: false,
    complete: true,
    buckets: [],
  };
  const trajectory: TrajectoryDoc = {
    schema_version: 'ATIF-v2.0',
    schema_kind: 'trajectory',
    trajectory_id: `${agent}-session-1`,
    session_id: `${agent}-session-1`,
    agent: { name: agent },
    steps: [{ step_id: 1, source: 'user', content: [{ type: 'text', text: 'hello' }] }],
  };
  const logs: LogsDoc = {
    schema: 'deployments-logs/v1',
    project: 'fixture',
    target: 'cloud_run',
    resource: revisions.resource as string,
    entries: [],
    filter: 'resource.type="cloud_run_revision"',
    consoleUrl: 'https://console.cloud.google.com/logs',
  };
  const agentMetrics = buildFixtureAgentMetrics(agent, env, range);
  const datasets: EvalDatasetListDoc = { schema: 'eval-dataset-list/v1', agent, datasets: [], notes: [] };
  // The two show docs carry the contract's whole `dataset` and `run` records (the schema tests read them); the
  // `EvalDatasetDoc` and `EvalRunDoc` types name only the fields the clients read.
  const datasetDetail: EvalDatasetDoc['dataset'] = { id: 'basic', name: 'basic', format: 'agents-cli', path: 'evals/basic.json', version: FIXTURE_VERSION, case_count: 0, metadata: {}, cases: [] };
  const dataset: EvalDatasetDoc = { schema: 'eval-dataset-show/v1', agent, dataset: datasetDetail, notes: [] };
  const runs: EvalRunListDoc = { schema: 'eval-runs-list/v1', agent, runs: [], notes: [] };
  const runRecord: EvalRunDoc['run'] = {
    run_id: 'run-1',
    kind: 'inference_and_grade',
    state: 'COMPLETED',
    engine: 'agents-cli',
    trajectory_format: 'atif',
    agent: { name: agent },
    code: { commit: null, dirty: null },
    dataset: { id: 'basic', name: 'basic' },
    metrics: [],
    counts: { total: 0, passed: 0, failed: 0, errored: 0, infra_excluded: 0 },
    usage: {},
    labels: {},
  };
  const run: EvalRunDoc = { schema: 'eval-runs-show/v1', run: runRecord, cases: [], notes: [] };
  return { revisions, traces, series, trajectory, logs, agentMetrics, datasets, dataset, runs, run };
}

/** The Harbor and Substrate extensions `fixtureInfo` reports, as `agents-cli extension list --json` lists them. */
export function fixtureExtensions(): ExtensionListDoc {
  const hook = (ext: string, name: string) => ({ name: `hub.${ext}.${name}`, kind: 'add' as const, description: '' });
  return {
    schema: 'extension-list/v1',
    extensions: [
      { name: 'harbor', description: 'Harbor evals for agents-cli.', scope: 'user', requires: '>=2.0', tier: '1p', commands: [hook('harbor', 'init')] },
      {
        name: 'substrate',
        description: 'Substrate agents in ACC.',
        scope: 'user',
        requires: '>=2.0',
        tier: '1p',
        commands: [hook('substrate', 'agents.list'), hook('substrate', 'tabs')],
      },
    ],
    conflicts: [],
    incompatible: [],
  };
}

/**
 * Builds the default demo/test `OfflineHubSeed`. `runtimes` adds samples to named agents' runtimes; every other agent
 * is a plain ADK runtime.
 */
function createFixtureSeed(runtimes: Record<string, FixtureRuntimeData> = {}): OfflineHubSeed {
  let signals = createFixtureSignals();
  const filterSignals = (query?: SignalsQuery): SignalsDoc => {
    const filtered = signals.filter((s) => {
      if (query?.agent && s.agent !== query.agent) return false;
      if (query?.view === 'attention' && (!s.admitted_to_attention || s.state !== 'open')) return false;
      if (query?.view === 'alerts' && s.kind !== 'cloud-monitoring.alert') return false;
      return true;
    });
    return {
      schema: 'signals/v1',
      signals: filtered.map((s) => ({ ...s, evidence: s.evidence ? { ...s.evidence } : undefined, links: { ...s.links } })),
      sources: signals.length ? [{ source: 'cloud_monitoring', category: 'reliability', status: 'ready', count: signals.filter((s) => s.state === 'open').length }] : [],
      notes: [],
    };
  };

  return {
    transport: 'fixture',
    getInfo: () => fixtureInfo(),
    listAgents: (options) => fixtureAgentsList(options),
    getSession: () => fixtureSession(),
    listRevisions: async (agent, query) => fixtureReads(agent, query?.env).revisions,
    listTraces: async (agent) => fixtureReads(agent).traces,
    getTraceSeries: async (agent, query) => fixtureReads(agent, query?.env).series,
    getTrace: async (agent, id) => {
      const doc = fixtureReads(agent).trajectory;
      if (doc.session_id !== id) throw new HubError(`agents-cli deployments trace ${id}: no such trace`, 502, 'command_failed');
      return doc;
    },
    listLogs: async (agent) => fixtureReads(agent).logs,
    getAgentMetrics: async (agent, query) => buildFixtureAgentMetrics(agent, query?.env, query?.range ?? '1d'),
    listEvalDatasets: async (agent) => fixtureReads(agent).datasets,
    getEvalDataset: async (agent, id) => {
      const doc = fixtureReads(agent).dataset;
      if (doc.dataset.id !== id) throw new HubError(`agents-cli eval dataset show ${id}: no such dataset`, 502, 'command_failed');
      return doc;
    },
    listEvalRuns: async (agent) => fixtureReads(agent).runs,
    getEvalRun: async (agent, runId) => {
      const doc = fixtureReads(agent).run;
      if (doc.run.run_id !== runId) throw new HubError(`agents-cli eval runs show ${runId}: no such run`, 502, 'command_failed');
      return doc;
    },
    listExtensions: async () => fixtureExtensions(),
    listSignals: async (query) => filterSignals(query),
    setSignalState: async (signalId: string, body: SignalStateUpdate) => {
      signals = signals.map((s) => (s.id === signalId ? { ...s, state: body.state } : s));
      return filterSignals();
    },
    // A deployed environment answers like the local runtime: the samples have no per-environment runtimes.
    runtime: (target: RuntimeTarget) => {
      const { agent, env } = runtimeTargetOf(target);
      return new FixtureRuntime(agent, env, runtimes[agent] ?? {});
    },
    listEvalMetrics: async () => ({ schema: 'eval-metric-list/v1', metrics: FIXTURE_EVAL_METRICS.map((m) => ({ ...m })) }),
    streamJobEvents: (id, offset = 0, signal) => {
      const source = id.startsWith('deploy-') ? FIXTURE_DEPLOY_EVENTS : FIXTURE_EVAL_EVENTS;
      const events = source.map((event, index) => ({ ...event, offset: index }) as JobEvent);
      return paced(events.slice(offset), signal);
    },
  };
}

/** Creates an `OfflineHubClient` configured with the default demo/test fixture seed. */
export function createFixtureHubClient(runtimes?: Record<string, FixtureRuntimeData>): OfflineHubClient {
  return new OfflineHubClient(createFixtureSeed(runtimes));
}

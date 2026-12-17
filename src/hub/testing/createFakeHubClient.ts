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

// Test helpers creating complete `HubClient` test doubles backed by `OfflineHubClient`.
import {
  ACC_SCALE_DETAIL_ADK,
  ACC_SCALE_DETAIL_CHECK_IN,
  ACC_SCALE_DETAIL_DATA,
  ACC_SCALE_DETAIL_DATA_SAMPLE,
  ACC_SCALE_DETAIL_DESCRIPTION,
  ACC_SCALE_DETAIL_IDENTITY,
  ACC_SCALE_DETAIL_INCIDENTS,
  ACC_SCALE_DETAIL_MODEL,
  ACC_SCALE_DETAIL_OWNER,
  ACC_SCALE_DETAIL_SPEND,
  ACC_SCALE_DETAIL_TEAM,
} from '../../copy/scale.ts';
import { DEFAULT_HUB_ENVIRONMENTS } from '../../lib/environment.ts';
import { createFixtureHubClient, fixtureAgentsList } from '../fixtureSeed.ts';
import type { HubClient } from '../HubClient.ts';
import { OfflineHubClient } from '../OfflineHubClient.ts';
import { withHubOverrides } from '../overrides.ts';
import { DEFAULT_HUB_TARGETS } from '../targets.ts';
import type {
  AgentRow,
  AgentRowDetail,
  AgentRowLifecycle,
  AgentStage,
  AgentTarget,
  AgentsList,
  DeploymentMetricsDoc,
  DeploymentMetricsRange,
  EvalDatasetDoc,
  EvalDatasetListDoc,
  EvalRunListDoc,
  EvalRunSummaryDoc,
  FleetAgentMetrics,
  FleetMetric,
  FleetMetricBreakdownRow,
  FleetMetricsDoc,
  FleetMetricsRange,
  HubInfo,
  HubSession,
  LifecycleGate,
  LifecycleNextAction,
  LifecycleStage,
  LogsDoc,
  MetricBasis,
  MetricsDoc,
  MetricsWindow,
  ReadQuery,
  RevisionsDoc,
  SecurityIncidentsDoc,
  SignalDetailDoc,
  SignalRecord,
  SignalsDoc,
  SourceStatusDoc,
  StarterPromptsDoc,
  TraceListDoc,
  TraceSeriesDoc,
} from '../types.ts';

// The fixture imports the sample fleet on its first read (`fixtureAgentsList`, which `fixtureSession` calls): about a
// second cold, more on a busy machine, and a test's first `waitFor` gives up after one. Load it here, while the test
// file is still importing, so no test waits on it.
await fixtureAgentsList();

/**
 * Creates a complete `HubClient` test double backed by `OfflineHubClient`.
 * Every method defaults to `createFixtureHubClient()`, with any provided `overrides` applied on top. A fixture method
 * that calls another method on `this` (for example `listApps` calling `runtime`) sees the override.
 */
export function createFakeHubClient(overrides: Partial<HubClient> = {}): HubClient {
  return withHubOverrides(createFixtureHubClient(), overrides);
}

export type FakeFleetPreset = 'one' | 'small' | 'growing' | 'enterprise' | 'global';

export interface FakeFleetAgentEnv {
  env: 'dev' | 'staging' | 'prod';
  stage: AgentStage;
  state: 'serving' | 'updating' | 'failed' | 'unlisted';
  project: string;
  region: string;
  target: 'cloud_run' | 'agent_runtime' | 'gke';
  revision: string;
  identity: string | null;
  telemetry: 'cloud_trace' | 'bigquery' | 'cloud_monitoring' | null;
}

export interface FakeFleetAgent {
  name: string;
  mine: boolean;
  owner: { email: string; team: string };
  description: string;
  model: string;
  adkVersion: string;
  target: 'cloud_run' | 'agent_runtime' | 'gke';
  envs: FakeFleetAgentEnv[];
  local: boolean;
  telemetry: 'cloud_trace' | 'bigquery' | 'cloud_monitoring' | null;
  p95Ms: number;
  spendMonth: number;
  turnsPerDay: number;
  errorRate: number;
  datasets: number;
  runs: readonly { engine: string; dataset: string; passRate: number; state: string; regressed?: boolean }[];
  incidents: number;
  registered: boolean;
  attention: string | null;
}

export interface FakeFleetHubClientOptions {
  /** Number of synthetic agents, or preset size (`one`=1, `small`=24, `growing`=120, `enterprise`=360, `global`=2400). */
  scenario?: FakeFleetPreset;
  count?: number;
  /** Number of agents owned by `you@example.com` (default 12). */
  owned?: number | string;
  /** Pin clock (epoch ms) for deterministic series and timestamps. */
  now?: number;
  /** Underlying client for pass-through / runtime calls (default `createFakeHubClient(overrides)`). */
  base?: HubClient;
  /** Overrides applied to the returned `HubClient`. */
  overrides?: Partial<HubClient>;
}

const PRESET_COUNT: Record<FakeFleetPreset, number> = {
  one: 1,
  small: 24,
  growing: 120,
  enterprise: 360,
  global: 2400,
};

const FLEET_MODELS = [
  'gemini-2.5-pro',
  'gemini-2.5-flash',
  'gemini-2.0-flash',
  'gemini-2.5-flash-lite',
  'claude-sonnet-4',
] as const;

const FLEET_TEAMS = ['Billing', 'Support', 'Developer', 'Platform'] as const;
const FLEET_ADK = ['2.12.0', '2.11.2', '2.10.4'] as const;
const FLEET_REGIONS = ['us-central1', 'us-east1', 'europe-west1'] as const;
const FLEET_TARGETS: readonly ('cloud_run' | 'agent_runtime' | 'gke')[] = ['cloud_run', 'agent_runtime', 'cloud_run', 'gke'];

const NAMED_FLEET_AGENTS = [
  'billing_assistant',
  'support_agent',
  'order_workflow',
  'pr_reviewer',
  'coding_assistant',
  'incident_responder',
] as const;

const STAGE_FOR_ENV: Record<'dev' | 'staging' | 'prod', AgentStage> = {
  dev: 'Dev',
  staging: 'Staging',
  prod: 'Prod',
};

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const round2 = (n: number) => Math.round(n * 100) / 100;
const round4 = (n: number) => Math.round(n * 10_000) / 10_000;

const BASIS_REQUESTS: MetricBasis = { kind: 'measured', source: 'cloud_monitoring', label: 'Requests · Cloud Monitoring' };
const BASIS_ERRORS: MetricBasis = { kind: 'measured', source: 'cloud_monitoring', label: '5xx / requests · Cloud Monitoring' };
const BASIS_LATENCY: MetricBasis = { kind: 'measured', source: 'cloud_monitoring', label: 'Request latency · Cloud Monitoring' };
const BASIS_TURNS: MetricBasis = { kind: 'measured', source: 'cloud_trace', label: 'Turns · Cloud Trace' };
const BASIS_BQ_TURNS: MetricBasis = { kind: 'measured', source: 'bigquery', label: 'Turns · BigQuery' };
const BASIS_BQ_UNMEASURED: MetricBasis = {
  kind: 'unmeasured',
  source: 'cloud_trace',
  label: 'Turns · Cloud Trace',
  caveats: ['Its trace source records no turn durations.'],
};
const BASIS_TOKENS: MetricBasis = { kind: 'measured', source: 'cloud_trace', label: 'Tokens · Cloud Trace' };
const BASIS_SPEND: MetricBasis = { kind: 'estimated', source: 'catalog', label: 'Estimated · list price' };
const BASIS_SPEND_MTD: MetricBasis = { kind: 'estimated', source: 'catalog', label: 'Estimated · month to date' };
const BASIS_ACTIVE: MetricBasis = { kind: 'measured', source: 'catalog', label: 'Deployments · Catalog' };
const BASIS_EVAL: MetricBasis = { kind: 'measured', source: 'eval', label: 'Passing eval <= 30d · Eval' };

function buildFakeFleetAgents(count: number, ownedLimit: number): FakeFleetAgent[] {
  const agents: FakeFleetAgent[] = [];
  for (let i = 0; i < count; i += 1) {
    const name =
      i < NAMED_FLEET_AGENTS.length
        ? NAMED_FLEET_AGENTS[i]
        : `synth_agent_${String(i + 1).padStart(4, '0')}`;
    const mine = i < ownedLimit;
    const team = FLEET_TEAMS[i % FLEET_TEAMS.length];
    const ownerEmail = mine ? 'you@example.com' : `owner_${(i % 8) + 1}@example.com`;
    const model = FLEET_MODELS[i % FLEET_MODELS.length];
    const target = i < NAMED_FLEET_AGENTS.length ? 'cloud_run' : FLEET_TARGETS[i % FLEET_TARGETS.length];
    const region = FLEET_REGIONS[i % FLEET_REGIONS.length];
    const unlisted = count >= 12 && i >= Math.max(NAMED_FLEET_AGENTS.length, ownedLimit) && i % 20 === 19;
    const failedEnv = i >= NAMED_FLEET_AGENTS.length && !unlisted && i % 13 === 7;
    const updatingEnv = i >= NAMED_FLEET_AGENTS.length && !unlisted && !failedEnv && i % 17 === 11;

    let envList: ('dev' | 'staging' | 'prod')[];
    if (unlisted) {
      envList = ['prod'];
    } else if (name === 'support_agent') {
      envList = [];
    } else if (name === 'order_workflow') {
      envList = ['dev', 'staging'];
    } else if (!mine && i % 3 === 1) {
      envList = ['dev', 'staging', 'prod'];
    } else if (i % 4 === 2 && i >= NAMED_FLEET_AGENTS.length) {
      envList = ['dev', 'staging'];
    } else {
      envList = ['dev', 'staging', 'prod'];
    }

    const telemetry: 'cloud_trace' | 'bigquery' | 'cloud_monitoring' | null = unlisted || envList.length === 0
      ? null
      : name === 'coding_assistant'
        ? 'bigquery'
        : target === 'gke'
          ? 'cloud_monitoring'
          : 'cloud_trace';
    const identityGap = !unlisted && envList.length > 0 && i % 9 === 4;
    const envs: FakeFleetAgentEnv[] = envList.map((env, idx) => {
      const state = unlisted
        ? 'unlisted'
        : failedEnv && idx === envList.length - 1
          ? 'failed'
          : updatingEnv && idx === envList.length - 1
            ? 'updating'
            : 'serving';
      return {
        env,
        stage: STAGE_FOR_ENV[env],
        state,
        project: `acc-${team.toLowerCase()}-${env}`,
        region,
        target,
        revision: `rev-${String(100 + i)}-${env}`,
        identity:
          identityGap && env === 'prod'
            ? '123456789012-compute@developer.gserviceaccount.com'
            : `${name}-sa@acc-${team.toLowerCase()}-${env}.iam.gserviceaccount.com`,
        telemetry,
      };
    });

    const isErrAlert = name === 'order_workflow' || (i >= NAMED_FLEET_AGENTS.length && i % 15 === 5);
    const attention = failedEnv
      ? 'Deploy failed on latest revision'
      : isErrAlert
        ? 'Error rate 6.2% is over the 5% alert'
        : i >= NAMED_FLEET_AGENTS.length && i % 21 === 8
          ? 'p95 latency above 3.0s threshold'
          : null;
    const incidents = name === 'order_workflow' || (!unlisted && i >= NAMED_FLEET_AGENTS.length && i % 10 === 2) ? 2 : 0;
    const spendMonth = unlisted ? 18 + (i % 7) * 5 : 42 + ((i * 19) % 480);
    const turnsPerDay = unlisted ? 120 : envList.length === 0 ? 0 : 600 + ((i * 137) % 3400);
    const p95Ms = unlisted || envList.length === 0 || telemetry === 'bigquery' ? 0 : 480 + ((i * 89) % 2400);
    const errorRate = isErrAlert ? 0.062 : 0.004 + (i % 5) * 0.002;
    const hasNoEval = unlisted || name === 'support_agent' || name === 'pr_reviewer';
    const regressedEval = name === 'incident_responder';
    const failingEval = !hasNoEval && (i === 6 || (i >= NAMED_FLEET_AGENTS.length && i % 11 === 6) || failedEnv);
    const passRate = failingEval ? 0.65 : regressedEval ? 0.72 : 0.9 + (i % 9) * 0.01;
    agents.push({
      name,
      mine,
      owner: { email: ownerEmail, team },
      description: `Synthetic agent ${name} in ${team}.`,
      model,
      adkVersion: FLEET_ADK[i % FLEET_ADK.length],
      target,
      envs,
      local: name === 'support_agent' || name === 'order_workflow' || (mine && !unlisted),
      telemetry,
      p95Ms,
      spendMonth,
      turnsPerDay,
      errorRate,
      datasets: hasNoEval ? 0 : 1,
      runs: hasNoEval ? [] : [{ engine: 'agents-cli', dataset: 'golden', passRate, state: 'COMPLETED', regressed: regressedEval }],
      incidents,
      registered: !unlisted,
      attention,
    });
  }
  return agents;
}

function lifecycleForAgent(a: FakeFleetAgent): AgentRowLifecycle {
  const envs = a.envs.filter((e) => e.state !== 'unlisted');
  const passingRun = a.runs.find((r) => r.passRate >= 0.8 && !r.regressed);
  const latestRun = a.runs[0];
  const hasFailedDeploy = envs.some((e) => e.state === 'failed');
  const hasUpdatingDeploy = envs.some((e) => e.state === 'updating');
  const prodLive = envs.find((e) => e.env === 'prod' && e.state !== 'failed');
  const stagingLive = envs.find((e) => e.env === 'staging' && e.state !== 'failed');
  const devLive = envs.find((e) => e.env === 'dev' && e.state !== 'failed');

  let stage: LifecycleStage;
  if (!envs.length) {
    stage = passingRun ? 'Ship' : 'Evaluate';
  } else if (hasFailedDeploy || hasUpdatingDeploy || !prodLive) {
    stage = 'Ship';
  } else {
    stage = 'Operate';
  }

  const evalGate: LifecycleGate = passingRun
    ? { stage: 'Evaluate', env: null, passed: true, evidence: { run_id: `${a.name}-run-2`, dataset: passingRun.dataset } }
    : {
        stage: 'Evaluate',
        env: envs[envs.length - 1]?.env ?? 'dev',
        passed: false,
        blocker: 'no-eval',
        evidence: latestRun ? { run_id: `${a.name}-run-2`, dataset: latestRun.dataset } : null,
      };
  const shipGates: LifecycleGate[] = envs.length
    ? envs.map((e) => ({
        stage: 'Ship',
        env: e.env,
        passed: e.state !== 'failed',
        ...(e.state === 'failed' ? { blocker: 'not-deployed' as const } : {}),
        evidence: null,
      }))
    : [{ stage: 'Ship', env: 'dev', passed: false, blocker: 'not-deployed', evidence: null }];
  const operatePassed = Boolean(prodLive);
  const operateGate: LifecycleGate = {
    stage: 'Operate',
    env: 'prod',
    passed: operatePassed,
    ...(operatePassed ? {} : { blocker: 'not-deployed' as const }),
    evidence: null,
  };
  const nextAction: LifecycleNextAction = !a.runs.length
    ? a.datasets === 0
      ? { label: 'Create an eval dataset', route: 'datasets' }
      : { label: 'Run an eval', route: 'eval-runs' }
    : !passingRun
      ? { label: 'Run an eval', route: 'eval-runs' }
      : !prodLive
        ? { label: `Deploy to ${stagingLive ? 'Production' : devLive ? 'Staging' : 'Development'}`, route: 'deployments' }
        : { label: 'Turn failed traces into eval cases', route: 'traces', env: 'prod' };
  const loopClosed = !hasFailedDeploy && !hasUpdatingDeploy && !a.attention && Boolean(prodLive) && Boolean(passingRun);
  return {
    stage,
    entered_at: null,
    gates: [
      { stage: 'Build', env: null, passed: true, evidence: a.local ? { repo: `~/code/${a.name}` } : { record: envs[0]?.env ?? null } },
      evalGate,
      ...shipGates,
      operateGate,
    ],
    blockers: [],
    next_action: nextAction,
    loop: {
      closes: { done: loopClosed, evidence: loopClosed && passingRun ? { run_id: `${a.name}-run-2` } : null },
      lap: loopClosed ? 1 : 0,
    },
  };
}

/**
 * Builds a fast, deterministic multi-agent `HubClient` fake backed by `OfflineHubClient` with zero `_internal`
 * imports, covering `listAgents`, `getFleetMetrics`, `getMetrics`, `listSignals`, `listSources`, `summarizeEvalRuns`,
 * `listEvalRuns`, `getTraceSeries`, `listEvalDatasets`, `listStarterPrompts`, and per-agent details.
 */
export function createFakeFleetHubClient(
  options: FakeFleetHubClientOptions = {},
): HubClient & { fleet: { agents: FakeFleetAgent[]; now: number } } {
  const count = options.count ?? PRESET_COUNT[options.scenario ?? 'growing'];
  const ownedCount = Math.min(Number(options.owned ?? 12), count);
  const now = options.now ?? Date.now();
  const agents = buildFakeFleetAgents(count, ownedCount);
  const byName = new Map(agents.map((a) => [a.name, a]));
  const base = options.base ?? createFakeHubClient(options.overrides);

  const detailsFor = (a: FakeFleetAgent): AgentRowDetail[] => [
    { label: ACC_SCALE_DETAIL_DATA, value: ACC_SCALE_DETAIL_DATA_SAMPLE },
    { label: ACC_SCALE_DETAIL_OWNER, value: a.owner.email },
    { label: ACC_SCALE_DETAIL_TEAM, value: a.owner.team },
    { label: ACC_SCALE_DETAIL_DESCRIPTION, value: a.description },
    { label: ACC_SCALE_DETAIL_ADK, value: a.adkVersion },
    { label: ACC_SCALE_DETAIL_MODEL, value: a.model },
    { label: ACC_SCALE_DETAIL_IDENTITY, value: a.envs[0]?.identity ?? '' },
    { label: ACC_SCALE_DETAIL_SPEND, value: `$${a.spendMonth}` },
    { label: ACC_SCALE_DETAIL_INCIDENTS, value: String(a.incidents) },
    { label: ACC_SCALE_DETAIL_CHECK_IN, value: '2 min ago' },
  ];

  const rowsFor = (): AgentRow[] => {
    const rows: AgentRow[] = [];
    for (const a of agents) {
      const details = detailsFor(a);
      const unlisted = a.envs.some((e) => e.state === 'unlisted');
      const lifecycle = unlisted ? undefined : lifecycleForAgent(a);
      const flaggedEnv = a.envs.find((e) => e.state === 'failed') ?? a.envs[a.envs.length - 1];
      if (a.local) {
        rows.push({
          agent: a.name,
          kind: 'agent',
          target: 'local',
          where: `~/code/${a.name}`,
          state: 'linked',
          state_kind: 'local',
          you_can: ['view', 'chat', 'eval', 'deploy'],
          stage: a.envs.length > 0 ? 'Prod' : 'Build',
          model: a.model,
          registered: a.registered,
          ...(lifecycle ? { lifecycle } : {}),
          details,
        });
      }
      for (const e of a.envs) {
        const isUnlisted = e.state === 'unlisted';
        rows.push({
          agent: a.name,
          kind: 'agent',
          env: e.env,
          target: e.target as AgentTarget,
          where: `${e.project} / ${e.region}`,
          state: e.state,
          state_kind: e.state,
          you_can: e.state === 'failed' ? ['view'] : a.mine ? ['view', 'chat', 'eval', 'deploy'] : ['view', 'chat'],
          stage: e.stage,
          model: a.model,
          registered: a.registered,
          identity: e.identity ?? undefined,
          ...(e.telemetry ? { trace_source: e.telemetry } : {}),
          ...(lifecycle && !isUnlisted ? { lifecycle } : {}),
          ...(a.attention && flaggedEnv === e && !isUnlisted ? { attention: a.attention } : {}),
          details,
        });
      }
    }
    return rows;
  };

  const cachedRows = rowsFor();
  const buildSession = (): HubSession => ({
    schema: 'hub-session/v1',
    signed_in: true,
    credential_source: 'adc_user',
    user: 'you@example.com',
    email: 'you@example.com',
    host: 'local',
    catalog_projects: ['acc-billing-dev'],
    capabilities: { cloud_writes: true },
  });

  const buildInfo = (): HubInfo => ({
    schema: 'hub-info/v1',
    api_version: 'v1',
    contract_version: '1.0',
    min_contract_version: '1.0',
    default_region: 'us-east1',
    cli: { cli_version: '2.0.0.dev0', project_name: 'fake-fleet', extensions: [] },
    targets: DEFAULT_HUB_TARGETS.map((t) => ({ ...t, deploy_options: [...t.deploy_options] })),
    environments: {
      tiers: [...DEFAULT_HUB_ENVIRONMENTS.tiers],
      promotion_order: [...DEFAULT_HUB_ENVIRONMENTS.promotion_order],
      serving_order: [...DEFAULT_HUB_ENVIRONMENTS.serving_order],
      aliases: { ...DEFAULT_HUB_ENVIRONMENTS.aliases },
    },
  });

  const buildTraceSeries = (agentName: string, query?: ReadQuery): TraceSeriesDoc => {
    const a = byName.get(agentName);
    const isBq = a?.telemetry === 'bigquery';
    const days = 7;
    const until = now;
    const since = until - days * DAY;
    const errRate = a?.errorRate ?? 0.01;
    const exact1000 = errRate === 0.062;
    const turnsBase = exact1000 ? 1000 : Math.max(20, Math.round((a?.turnsPerDay ?? 400) * 0.4));
    const p95 = isBq ? null : a && a.p95Ms > 0 ? a.p95Ms : 650;
    const buckets = Array.from({ length: days }, (_, idx) => {
      const start = new Date(since + idx * DAY).toISOString();
      const turns = exact1000 ? 1000 : turnsBase + (idx % 3) * 15;
      const errors = Math.round(turns * errRate);
      return {
        start,
        turns,
        errors,
        p50_ms: p95 === null ? null : Math.round(p95 * 0.45),
        p95_ms: p95,
        input_tokens: turns * 850,
        output_tokens: turns * 320,
      };
    });
    return {
      schema: 'trace-series/v1',
      agent: agentName,
      env: query?.env ?? a?.envs[a.envs.length - 1]?.env ?? 'prod',
      source: isBq ? 'bigquery' : 'cloud_trace',
      since: new Date(since).toISOString(),
      until: new Date(until).toISOString(),
      bucket_seconds: 86_400,
      tokens: true,
      complete: true,
      ...(p95 !== null ? { totals: { p95_ms: p95 } } : {}),
      buckets,
    };
  };

  const buildFleetMetrics = (range: FleetMetricsRange = '7d'): FleetMetricsDoc => {
    const days = range === '1h' ? 1 / 24 : range === '6h' ? 0.25 : range === '1d' ? 1 : range === '30d' ? 30 : 7;
    const endMs = now;
    const startMs = endMs - Math.round(days * DAY);
    const listed = agents.filter((a) => !a.envs.some((e) => e.state === 'unlisted'));
    const envSets = new Map<string, Set<string>>();
    const agentMetrics: FleetAgentMetrics[] = [];
    let totalReq = 0;
    let totalErr = 0;
    let totalTok = 0;
    let totalSpend = 0;
    let totalSpendMtd = 0;
    let activeCount = 0;
    let evalPassCount = 0;

    for (const a of listed) {
      const servingEnvs = a.envs.filter((e) => e.state === 'serving' || e.state === 'updating');
      const furthest = servingEnvs[servingEnvs.length - 1];
      for (const e of servingEnvs) {
        const set = envSets.get(e.env) ?? new Set<string>();
        set.add(a.name);
        envSets.set(e.env, set);
      }
      const values: Record<string, { value: number | null; previous_value: number | null; basis: MetricBasis }> = {};
      if (furthest) {
        activeCount += 1;
        const isBq = a.telemetry === 'bigquery';
        const reqs = Math.round(a.turnsPerDay * days);
        const errs = Math.round(reqs * a.errorRate);
        const toks = reqs * 1170;
        const spend = round2((a.spendMonth / 30) * days);
        totalReq += reqs;
        totalErr += errs;
        totalTok += toks;
        totalSpend += spend;
        totalSpendMtd += a.spendMonth;
        values.requests = { value: reqs, previous_value: Math.round(reqs * 0.92), basis: BASIS_REQUESTS };
        values.error_rate = { value: round4(a.errorRate), previous_value: round4(a.errorRate * 0.9), basis: BASIS_ERRORS };
        values.turns = { value: reqs, previous_value: Math.round(reqs * 0.92), basis: isBq ? BASIS_BQ_TURNS : BASIS_TURNS };
        values.turn_error_rate = { value: round4(a.errorRate), previous_value: round4(a.errorRate * 0.9), basis: isBq ? BASIS_BQ_TURNS : BASIS_TURNS };
        if (isBq) {
          values.turn_latency_p95 = { value: null, previous_value: null, basis: BASIS_BQ_UNMEASURED };
        } else if (a.p95Ms > 0) {
          values.latency_p95 = { value: a.p95Ms, previous_value: Math.round(a.p95Ms * 0.95), basis: BASIS_LATENCY };
          values.turn_latency_p95 = { value: a.p95Ms, previous_value: Math.round(a.p95Ms * 0.95), basis: BASIS_TURNS };
        }
        values.tokens = { value: toks, previous_value: Math.round(toks * 0.92), basis: BASIS_TOKENS };
        values.spend = { value: spend, previous_value: round2(spend * 0.92), basis: BASIS_SPEND };
        values.spend_mtd = { value: a.spendMonth, previous_value: null, basis: BASIS_SPEND_MTD };
      }
      const latestRun = a.runs[0];
      if (latestRun) {
        const passed = latestRun.passRate >= 0.8 ? 1 : 0;
        evalPassCount += passed;
        values.eval_coverage = { value: passed, previous_value: null, basis: BASIS_EVAL };
      }
      values.active_deployments = { value: furthest ? 1 : 0, previous_value: null, basis: BASIS_ACTIVE };
      agentMetrics.push({
        agent: a.name,
        env: furthest?.env ?? null,
        target: a.target,
        display_latency_id: 'turn_latency_p95',
        values,
      });
    }

    const activeBreakdown: FleetMetricBreakdownRow[] = [...envSets]
      .sort(([a, x], [b, y]) => y.size - x.size || a.localeCompare(b))
      .map(([env, set]) => ({
        key: env,
        label: env,
        value: set.size,
        share: activeCount > 0 ? round4(set.size / activeCount) : null,
      }));
    const reqTop: FleetMetricBreakdownRow[] = listed
      .filter((a) => a.envs.some((e) => e.state === 'serving' || e.state === 'updating'))
      .slice(0, 5)
      .map((a) => {
        const val = Math.round(a.turnsPerDay * days);
        return { key: a.name, label: a.name, value: val, share: totalReq > 0 ? round4(val / totalReq) : null };
      });
    const avgP95 = Math.round(listed.reduce((n, a) => n + (a.p95Ms || 700), 0) / Math.max(1, listed.length));
    const fleetErr = totalReq > 0 ? round4(totalErr / totalReq) : 0;
    const evalCov = listed.length > 0 ? round4(evalPassCount / listed.length) : null;
    const covServing = { measured: activeCount, in_scope: activeCount };
    const covListed = { measured: listed.length, in_scope: listed.length };

    const metrics: FleetMetric[] = [
      { id: 'active_deployments', label: 'Active deployments', unit: 'agents', kind: 'stock', value: activeCount, previous_value: activeCount, delta: 0, basis: BASIS_ACTIVE, coverage: covListed, breakdown: activeBreakdown, source_id: 'catalog' },
      { id: 'requests', label: 'Requests', unit: 'count', kind: 'count', value: totalReq, previous_value: Math.round(totalReq * 0.92), delta: Math.round(totalReq * 0.08), basis: BASIS_REQUESTS, coverage: covServing, breakdown: reqTop, source_id: 'cloud_monitoring' },
      { id: 'error_rate', label: 'Error rate', unit: 'ratio', kind: 'ratio', value: fleetErr, previous_value: round4(fleetErr * 0.9), delta: round4(fleetErr * 0.1), basis: BASIS_ERRORS, coverage: covServing, source_id: 'cloud_monitoring' },
      { id: 'latency_p95', label: 'p95 latency', unit: 'ms', kind: 'percentile', value: avgP95, previous_value: Math.round(avgP95 * 0.95), delta: Math.round(avgP95 * 0.05), basis: BASIS_LATENCY, coverage: covServing, source_id: 'cloud_monitoring' },
      { id: 'turns', label: 'Turns', unit: 'count', kind: 'count', value: totalReq, previous_value: Math.round(totalReq * 0.92), delta: Math.round(totalReq * 0.08), basis: BASIS_TURNS, coverage: covServing, source_id: 'cloud_trace' },
      { id: 'turn_error_rate', label: 'Turn error rate', unit: 'ratio', kind: 'ratio', value: fleetErr, previous_value: round4(fleetErr * 0.9), delta: round4(fleetErr * 0.1), basis: BASIS_TURNS, coverage: covServing, source_id: 'cloud_trace' },
      { id: 'turn_latency_p95', label: 'Turn p95 latency', unit: 'ms', kind: 'percentile', value: avgP95, previous_value: Math.round(avgP95 * 0.95), delta: Math.round(avgP95 * 0.05), basis: BASIS_TURNS, coverage: covServing, source_id: 'cloud_trace' },
      { id: 'tokens', label: 'Tokens', unit: 'tokens', kind: 'flow', value: totalTok, previous_value: Math.round(totalTok * 0.92), delta: Math.round(totalTok * 0.08), basis: BASIS_TOKENS, coverage: covServing, source_id: 'cloud_trace' },
      { id: 'spend', label: 'Estimated spend', unit: 'usd', kind: 'flow', value: round2(totalSpend), previous_value: round2(totalSpend * 0.92), delta: round2(totalSpend * 0.08), basis: BASIS_SPEND, coverage: covServing, source_id: 'catalog' },
      { id: 'spend_mtd', label: 'Spend this month', unit: 'usd', kind: 'flow', value: round2(totalSpendMtd), previous_value: null, delta: null, basis: BASIS_SPEND_MTD, coverage: covServing, source_id: 'catalog' },
      { id: 'eval_coverage', label: 'Eval coverage', unit: 'ratio', kind: 'ratio', value: evalCov, previous_value: null, delta: null, basis: BASIS_EVAL, coverage: covListed, source_id: 'eval' },
    ];
    return {
      schema: 'fleet-metrics/v1',
      range,
      start: new Date(startMs).toISOString(),
      end: new Date(endMs).toISOString(),
      metrics,
      agents: agentMetrics,
      notes: [],
    };
  };

  const buildMetricsDoc = (window: MetricsWindow = '7d'): MetricsDoc => {
    const days = window === '24h' ? 1 : 7;
    const rows = agents.map((a) => ({
      extension: 'adk',
      extension_label: 'ADK',
      agent: a.name,
      env: a.envs[a.envs.length - 1]?.env ?? 'prod',
      fleet: null,
      values: {
        spend: round2((a.spendMonth / 30) * days),
        tokens: Math.round(a.turnsPerDay * days * 1170),
      },
    }));
    const spendTotal = round2(rows.reduce((n, r) => n + r.values.spend, 0));
    const tokTotal = rows.reduce((n, r) => n + r.values.tokens, 0);
    return {
      schema: 'metrics/v1',
      window,
      metrics: [
        {
          id: 'spend',
          label: 'Estimated spend',
          unit: 'usd',
          aggregate: 'sum',
          total: spendTotal,
          sources: [{ extension: 'adk', label: 'ADK', fleet: null, total: spendTotal }],
        },
        {
          id: 'tokens',
          label: 'Tokens',
          unit: 'tokens',
          aggregate: 'sum',
          total: tokTotal,
          sources: [{ extension: 'adk', label: 'ADK', fleet: null, total: tokTotal }],
        },
      ],
      rows,
      unread: [],
      notes: [],
    };
  };

  const buildSignalsDoc = (): SignalsDoc => {
    const signals: SignalRecord[] = [];
    for (let i = 0; i < agents.length; i += 1) {
      const a = agents[i];
      const env = a.envs[a.envs.length - 1]?.env ?? 'prod';
      const ts = new Date(now - 2 * HOUR).toISOString();
      if (a.envs.some((e) => e.state === 'failed')) {
        signals.push({
          id: `deploy:${a.name}:${env}`,
          agent: a.name,
          env,
          category: 'deploy',
          kind: 'deploy.failed',
          severity: 'high',
          title: 'Deploy failed on latest revision',
          reason: 'Latest rollout failed health checks.',
          evidence: { metric: 'deploy_state', value: 'failed' },
          links: { fix_route: `/agents/${a.name}/deployments` },
          source: 'catalog',
          first_seen: ts,
          last_seen: ts,
          state: 'open',
          admitted_to_attention: true,
        });
      }
      if (a.errorRate > 0.05) {
        signals.push({
          id: `err:${a.name}:${env}`,
          agent: a.name,
          env,
          category: 'reliability',
          kind: 'cloud-monitoring.alert',
          severity: 'high',
          title: 'Error rate above alert threshold',
          reason: 'Error rate 6.2% is over the 5% alert',
          evidence: { metric: 'error_rate', value: 0.062, threshold: 0.05 },
          links: { fix_route: `/agents/${a.name}/monitoring` },
          source: 'cloud_monitoring',
          first_seen: ts,
          last_seen: ts,
          state: 'open',
          admitted_to_attention: true,
        });
      }
      if (i % 14 === 3) {
        signals.push({
          id: `spike:${a.name}:${env}`,
          agent: a.name,
          env,
          category: 'cost',
          kind: 'spend.spike',
          severity: 'high',
          title: '24h spend spike',
          reason: 'Daily spend exceeded 3x 7-day baseline.',
          evidence: { metric: 'spend_24h', value: 42, threshold: 14 },
          links: { fix_route: `/agents/${a.name}/monitoring` },
          source: 'spend_spike',
          first_seen: ts,
          last_seen: ts,
          state: 'open',
          admitted_to_attention: i < 12,
        });
      }
      if (i % 16 === 6) {
        signals.push({
          id: `budget:${a.name}:${env}`,
          agent: a.name,
          env,
          category: 'cost',
          kind: 'budget.breach',
          severity: 'medium',
          title: 'Monthly budget exceeded',
          reason: 'Projected spend is above the team budget.',
          evidence: { metric: 'spend_mtd', value: a.spendMonth, threshold: 200 },
          links: { fix_route: `/agents/${a.name}/monitoring` },
          source: 'spend_spike',
          first_seen: ts,
          last_seen: ts,
          state: 'open',
          admitted_to_attention: false,
        });
      }
      if (a.model === 'claude-sonnet-4') {
        signals.push({
          id: `gov-model:${a.name}:${env}`,
          agent: a.name,
          env,
          category: 'governance',
          kind: 'model.unapproved',
          severity: 'medium',
          title: 'Unapproved model claude-sonnet-4',
          reason: 'Model is outside the team allowlist.',
          evidence: { metric: 'model', value: a.model },
          links: { fix_route: `/agents/${a.name}` },
          source: 'governance',
          first_seen: ts,
          last_seen: ts,
          state: 'open',
          admitted_to_attention: false,
        });
      }
      if (a.incidents > 0) {
        signals.push({
          id: `sec:${a.name}:${env}`,
          agent: a.name,
          env,
          category: 'security',
          kind: 'security.incident',
          severity: 'high',
          title: 'Prompt injection blocked',
          reason: 'Model Armor blocked an injection attempt.',
          evidence: { metric: 'incidents', value: a.incidents },
          links: { fix_route: `/agents/${a.name}/monitoring?spot=monitoring:incidents` },
          source: 'scc',
          first_seen: ts,
          last_seen: ts,
          state: 'open',
          admitted_to_attention: true,
        });
      }
    }
    return {
      schema: 'signals/v1',
      signals,
      sources: [
        { source: 'cloud_monitoring', category: 'reliability', status: 'ready', count: signals.filter((s) => s.source === 'cloud_monitoring').length },
        { source: 'spend_spike', category: 'cost', status: 'ready', count: signals.filter((s) => s.source === 'spend_spike').length },
        { source: 'scc', category: 'security', status: 'ready', count: signals.filter((s) => s.source === 'scc').length },
      ],
      notes: [],
    };
  };

  const buildSourcesDoc = (): SourceStatusDoc => ({
    schema: 'source-status/v1',
    sources: [
      { id: 'cloud_monitoring', label: 'Cloud Monitoring', category: 'reliability', status: 'ready', feeds: ['requests', 'error_rate'], requirements: [] },
      { id: 'spend_spike', label: 'Cost telemetry', category: 'cost', status: 'ready', feeds: ['spend'], requirements: [] },
      { id: 'scc', label: 'Security Command Center', category: 'security', status: 'ready', feeds: ['security_incidents'], requirements: [] },
    ],
    notes: [],
  });

  const buildEvalRunSummary = (agentName: string): EvalRunListDoc => {
    const a = byName.get(agentName);
    if (!a || a.runs.length === 0) {
      return { schema: 'eval-runs-list/v1', agent: agentName, runs: [], notes: [] };
    }
    const r = a.runs[0];
    const total = 20;
    const passed = Math.round(r.passRate * total);
    const failed = total - passed;
    const verdict = r.regressed ? 'regressed' : r.passRate < 0.8 ? 'below_gate' : 'passing';
    return {
      schema: 'eval-runs-list/v1',
      agent: agentName,
      runs: [
        {
          run_id: `${agentName}-run-2`,
          kind: 'inference_and_grade',
          state: 'COMPLETED',
          engine: 'agents-cli',
          trajectory_format: 'atif',
          dataset: { id: 'golden', name: 'Golden set', case_count: total },
          agent: { name: agentName, model: a.model },
          code: { branch: 'main', commit: 'abc1234', dirty: false },
          created_at: new Date(now - 3 * HOUR).toISOString(),
          finished_at: new Date(now - 2 * HOUR).toISOString(),
          counts: { total, passed, failed, errored: 0, infra_excluded: 0, scheduled: total, trajectories: total, agent_errors: 0, graded: total, judge_errors: 0 },
          eval_verdict: { verdict, baseline_run_id: r.regressed ? `${agentName}-run-1` : null, dataset_changed: false, all_crashed: false },
          metrics: [
            { name: 'final_response_match', kind: 'llm_judge', producer: 'EVALUATOR_MODEL', version: 'v2', direction: 'higher', threshold: 0.8, mean: r.passRate, pass_rate: r.passRate },
          ],
          usage: { input_tokens: 12_000, cache_tokens: 0, output_tokens: 3_000, cost_usd: 0.05 },
          labels: { fingerprint: 'fp-run-2' },
        },
        {
          run_id: `${agentName}-run-1`,
          kind: 'inference_and_grade',
          state: 'COMPLETED',
          engine: 'agents-cli',
          trajectory_format: 'atif',
          dataset: { id: 'golden', name: 'Golden set', case_count: total },
          agent: { name: agentName, model: a.model },
          code: { branch: 'main', commit: 'abc1230', dirty: false },
          created_at: new Date(now - 28 * HOUR).toISOString(),
          finished_at: new Date(now - 27 * HOUR).toISOString(),
          counts: { total, passed: Math.min(total, passed + 4), failed: Math.max(0, failed - 4), errored: 0, infra_excluded: 0, scheduled: total, trajectories: total, agent_errors: 0, graded: total, judge_errors: 0 },
          eval_verdict: { verdict: 'passing', baseline_run_id: null, dataset_changed: false, all_crashed: false },
          metrics: [
            { name: 'final_response_match', kind: 'llm_judge', producer: 'EVALUATOR_MODEL', version: 'v2', direction: 'higher', threshold: 0.8, mean: Math.min(1, r.passRate + 0.16), pass_rate: Math.min(1, r.passRate + 0.16) },
          ],
          usage: { input_tokens: 11_500, cache_tokens: 0, output_tokens: 2_900, cost_usd: 0.048 },
          labels: { fingerprint: 'fp-run-1', baseline: 'true' },
        },
      ],
      notes: [],
    };
  };

  const buildDatasetList = (agentName: string): EvalDatasetListDoc => {
    const a = byName.get(agentName);
    if (!a || a.datasets === 0) return { schema: 'eval-dataset-list/v1', agent: agentName, datasets: [], notes: [] };
    return {
      schema: 'eval-dataset-list/v1',
      agent: agentName,
      datasets: [
        {
          id: 'golden',
          name: 'Golden set',
          format: 'agents-cli',
          path: 'evals/golden.json',
          version: 'deadbeef1234',
          case_count: 2,
          description: `Core regression prompts for ${agentName}.`,
          tags: ['golden'],
          updated_at: new Date(now - DAY).toISOString(),
        },
      ],
      notes: [],
    };
  };

  const buildDatasetDetail = (agentName: string, id: string): EvalDatasetDoc => ({
    schema: 'eval-dataset-show/v1',
    agent: agentName,
    dataset: {
      id,
      name: 'Golden set',
      format: 'agents-cli',
      path: `evals/${id}.json`,
      version: 'deadbeef1234',
      case_count: 2,
      metadata: { format_version: 1, name: 'Golden set' },
      cases: [
        {
          eval_case_id: 'case-1',
          case_version: 'aaaa11112222',
          prompt: `Check recent order status for ${agentName}.`,
          agent_data: null,
          reference: { response: 'Order status checked.', tool_calls: [] },
          rubric_groups: {},
          session: null,
          user_scenario: null,
          metadata: { tags: ['golden'], source: 'agents-cli' },
        },
        {
          eval_case_id: 'case-2',
          case_version: 'bbbb33334444',
          prompt: `Explain refund policy for ${agentName}.`,
          agent_data: null,
          reference: { response: 'Refund policy explained.', tool_calls: [] },
          rubric_groups: {},
          session: null,
          user_scenario: null,
          metadata: { tags: ['golden'], source: 'agents-cli' },
        },
      ],
    },
    notes: [],
  });

  const buildStarterPrompts = (agentName: string): StarterPromptsDoc => {
    const a = byName.get(agentName);
    if (!a || a.datasets === 0) return { schema: 'starter-prompts/v1', agent: agentName, reported: true, prompts: [] };
    return {
      schema: 'starter-prompts/v1',
      agent: agentName,
      reported: true,
      prompts: [
        `Check recent order status for ${agentName}.`,
        `Explain refund policy for ${agentName}.`,
      ],
    };
  };

  const cachedSignals = buildSignalsDoc();

  const fleetClient = new OfflineHubClient({
    transport: 'http',
    hybridBase: base,
    ownsAgent: (agent) => byName.has(agent),
    getInfo: async () => buildInfo(),
    getSession: async () => buildSession(),
    listAgents: async () => ({ schema: 'agents-list/v1', rows: cachedRows, notes: [] }) satisfies AgentsList,
    searchAgents: async (query) => {
      if (query === '') {
        const { HubError } = await import('../HubClient.ts');
        throw new HubError('search query must not be empty', 400, 'bad_param');
      }
      const q = query.toLowerCase();
      return {
        schema: 'agents-list/v1',
        rows: cachedRows.filter((r) => r.agent.toLowerCase().includes(q) || (r.where ?? '').toLowerCase().includes(q)),
        notes: [],
      } satisfies AgentsList;
    },
    getFleetMetrics: async (q) => buildFleetMetrics(q?.range),
    getMetrics: async (w) => buildMetricsDoc(w),
    listSignals: async (q) => {
      if (!q?.view || q.view === 'all') return cachedSignals;
      return {
        ...cachedSignals,
        signals: q.view === 'attention' ? cachedSignals.signals.filter((s) => s.admitted_to_attention) : cachedSignals.signals,
      };
    },
    getSignalDetail: async (q): Promise<SignalDetailDoc> => {
      const sig = cachedSignals.signals.find((s) => s.id === q.id);
      return {
        schema: 'signal-detail/v1',
        signal_id: q.id,
        ...(sig ? { signal: sig } : {}),
        vulnerabilities: sig?.category === 'security'
          ? [
              {
                id: 'CVE-2026-114612',
                severity: 'high',
                cvss: 9.9,
                package: 'litellm',
                installed_version: '1.96.2',
                fixed_version: '1.100.4',
                package_type: 'PYPI',
                location: 'uv.lock',
                advisory_url: 'https://osv.dev/vulnerability/CVE-2026-114612',
              },
            ]
          : [],
        notes: [],
      };
    },
    listSources: async () => buildSourcesDoc(),
    listEvalDatasets: async (agent) => buildDatasetList(agent),
    getEvalDataset: async (agent, id) => buildDatasetDetail(agent, id),
    listStarterPrompts: async (agent) => buildStarterPrompts(agent),
    summarizeEvalRuns: async (names): Promise<EvalRunSummaryDoc> => ({
      schema: 'eval-runs-summary/v1',
      agents: names.map((name) => buildEvalRunSummary(name)),
      errors: [],
    }),
    listEvalRuns: async (agent) => buildEvalRunSummary(agent),
    getTraceSeries: async (agent, q) => buildTraceSeries(agent, q),
    getAgentMetrics: async (agent, q): Promise<DeploymentMetricsDoc> => {
      const a = byName.get(agent);
      const range: DeploymentMetricsRange = q?.range && ['1h', '6h', '1d', '7d', '30d'].includes(q.range) ? (q.range as DeploymentMetricsRange) : '1d';
      const ts = new Date(now - HOUR).toISOString();
      const ts2 = new Date(now).toISOString();
      const rate = a?.errorRate ?? 0.01;
      const p95 = a?.p95Ms || 650;
      const reqs = Math.round(a?.turnsPerDay ?? 500);
      const halfReq = Math.round(reqs * 0.5);
      const half5xx = Math.max(1, Math.round(halfReq * rate));
      const half4xx = Math.max(1, Math.round(halfReq * 0.01));
      const half2xx = Math.max(1, halfReq - half5xx - half4xx);
      return {
        schema: 'deployment-metrics/v1',
        agent,
        env: q?.env ?? a?.envs[a.envs.length - 1]?.env ?? 'prod',
        range,
        start: ts,
        end: ts2,
        bucket_seconds: 900,
        summaries: [
          { id: 'requests', label: 'Requests', unit: 'count', value: reqs, detail: `${reqs} requests, last 24 hours` },
          { id: 'errors', label: 'Server errors', unit: 'requests', value: Math.max(1, Math.round(reqs * rate)), rate, previous_rate: round4(rate * 0.9), detail: `${(rate * 100).toFixed(1)}% of requests, last 24 hours` },
          { id: 'latency', label: 'p95 latency', unit: 'ms', value: p95, detail: 'median of buckets, last 24 hours' },
        ],
        charts: [
          {
            id: 'requests',
            title: 'Requests',
            kind: 'bars',
            unit: 'count',
            series: [
              { name: '2xx', color: 'var(--acc-viz-1)', points: [{ time: ts, value: half2xx }, { time: ts2, value: half2xx }] },
              { name: '4xx', color: 'var(--acc-viz-3)', points: [{ time: ts, value: half4xx }, { time: ts2, value: half4xx }] },
              { name: '5xx', color: 'var(--acc-viz-2)', points: [{ time: ts, value: half5xx }, { time: ts2, value: half5xx }] },
            ],
          },
          { id: 'latency', title: 'Latency', kind: 'lines', unit: 'ms', series: [{ name: 'p95', color: 'var(--acc-viz-1)', points: [{ time: ts, value: p95 }, { time: ts2, value: p95 }] }] },
          { id: 'instances', title: 'Instances', kind: 'lines', unit: 'count', series: [{ name: 'active', color: 'var(--acc-viz-1)', points: [{ time: ts, value: 2 }, { time: ts2, value: 3 }] }] },
        ],
        notes: [],
      };
    },
    listSecurityIncidents: async (agent, q): Promise<SecurityIncidentsDoc> => {
      const a = byName.get(agent);
      const countInc = a?.incidents ?? 0;
      const env = q?.env ?? 'prod';
      return {
        schema: 'security-incidents/v1',
        agent,
        env,
        reported: true,
        incidents:
          countInc > 0
            ? [
                { id: 'inc-1', title: 'Prompt injection attempt', category: 'prompt_injection' as const, source: 'model_armor' as const, severity: 'high' as const, env, detected_at: new Date(now - 2 * HOUR).toISOString() },
                { id: 'inc-2', title: 'Policy override blocked', category: 'prompt_injection' as const, source: 'model_armor' as const, severity: 'high' as const, env, detected_at: new Date(now - 5 * HOUR).toISOString() },
              ].slice(0, countInc)
            : [],
      };
    },
    listRevisions: async (agent, q): Promise<RevisionsDoc> => {
      const a = byName.get(agent);
      const env = q?.env ?? a?.envs[a.envs.length - 1]?.env ?? 'prod';
      const e = a?.envs.find((x) => x.env === env) ?? a?.envs[0];
      return {
        schema: 'revisions/v1',
        agent,
        env,
        traffic: e ? [{ revision: e.revision, percent: 100 }] : [],
        revisions: e ? [{ id: e.revision, created: new Date(now - DAY).toISOString(), state: e.state === 'failed' ? 'failed' : 'serving' }] : [],
      };
    },
    listTraces: async (agent): Promise<TraceListDoc> => ({ schema: 'trace-list/v1', agent, source: 'cloud_trace', content_captured: false, bigquery_provisioned: false, traces: [], notes: [] }),
    listLogs: async (agent): Promise<LogsDoc> => ({ schema: 'deployments-logs/v1', agent, entries: [], notes: [] }),
  });

  const wrapped = options.overrides ? withHubOverrides(fleetClient, options.overrides) : fleetClient;
  return Object.assign(Object.create(wrapped) as HubClient, {
    fleet: { agents, now },
  }) as HubClient & { fleet: { agents: FakeFleetAgent[]; now: number } };
}

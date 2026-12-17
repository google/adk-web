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

// The fleet's derivations: which agents exist, their status from main
// deployments only, failed deployments as attention, production numbers from
// the metrics Monitoring reads, lifecycle gates and Home's work queue.
import { describe, expect, it, vi } from 'vitest';
import type { AgentRow } from '../../../hub/index.ts';
import { createFakeHubClient } from '../../../hub/testing/index.ts';
import { selectProjects } from '../../../platform/cloud/cloudStatus.ts';
import { getMetrics, listDeployments } from '../../../platform/core/hubMappers.ts';
import { listApps } from '../../../platform/core/runtimeScope.ts';
import { FAKE_FLEET, servedRows } from '../../../platform/core/__tests__/fixtures/fakeFleetExtension.ts';
import {
  FLEET_CLOUD_ONLY,
  NO_EVAL,
  buildFleet,
  fleetEntry,
  deploymentAgent,
  fleetAttention,
  fleetInScope,
  fleetLifecycle,
  fleetMetricsDeployment,
  fleetReady,
  fleetStatus,
  fleetSummary,
  fleetWorkQueue,
  remoteEvalFact,
  type FleetEvalFact,
} from '../../../platform/fleet/fleetModel.ts';
import { ADK_DATA_UNMEASURED } from '../../../copy.ts';
import { agentFact } from '../../../platform/fleet/homeFacts.ts';
import { LOCAL_APPS, deployment, family, fleetMetrics, story } from './fleetFixture.tsx';

const APPS = [...LOCAL_APPS, ...FLEET_CLOUD_ONLY];
const all = APPS.flatMap(family);
/** The fleet as the cloud mock's stories seed it, with each agent's metrics. */
const storyFleet = () => buildFleet(LOCAL_APPS, APPS.flatMap(story), fleetMetrics());

const ev = (
  over: Partial<NonNullable<FleetEvalFact['latest']>> = {},
  runs = 2,
  verdict: FleetEvalFact['verdict'] = 'passing',
): FleetEvalFact => ({
  source: 'hub',
  runs,
  verdict,
  latest: { id: 'r2', name: 'Run', datasetId: 'ds', passRate: 0.8, passed: 4, total: 5, at: 0, baselineId: 'r1', delta: 10, regressed: 0, improved: 1, revision: 'r', ...over },
  recent: [],
});

describe('buildFleet', () => {
  it('lists the local agents, then the cloud-only ones', () => {
    const fleet = buildFleet(LOCAL_APPS, all);
    expect(fleet.map((a) => a.app)).toEqual([...LOCAL_APPS, 'docs_qa_bot', 'inventory_agent']);
    expect(fleet.filter((a) => !a.local).map((a) => a.app)).toEqual(['docs_qa_bot', 'inventory_agent']);
    expect(fleet.find((a) => a.app === 'docs_qa_bot')!.team).toBe('docs');
  });

  it('matches deployment names to agents, with their variant', () => {
    expect(deploymentAgent({ resourceName: 'billing-assistant-eval', displayName: null })).toEqual({ app: 'billing_assistant', variant: 'eval' });
    expect(deploymentAgent({ resourceName: 'x/reasoningEngines/1', displayName: 'billing_assistant_canary' })).toEqual({ app: 'billing_assistant', variant: 'canary' });
  });

  it('reads status from main deployments: a rolling canary leaves a live agent live', () => {
    const billing = buildFleet(LOCAL_APPS, family('billing_assistant'))[0];
    expect(billing.status).toBe('live');
    expect(billing.deployments).toHaveLength(4);
    expect(fleetStatus([])).toBe('local');
    expect(fleetStatus([{ id: 'a', target: 'cloud_run', state: 'updating', name: 'a', variant: 'main', updatedAt: 0 }])).toBe('updating');
    expect(fleetStatus([{ id: 'a', target: 'cloud_run', state: 'failed', name: 'a', variant: 'main', updatedAt: 0 }])).toBe('failing');
  });

  it('turns a failed deployment into attention fixed on Deployments, and seeds none of its own', () => {
    const billing = buildFleet(LOCAL_APPS, family('billing_assistant'))[0];
    expect(billing.attention).toEqual([
      { level: 'warning', text: 'billing-assistant-eval', fix: 'deployments', deployment: 'billing-assistant-eval' },
    ]);
    // Without deployments, nothing about deployments needs attention.
    expect(buildFleet(LOCAL_APPS, [])[0].attention).toEqual([]);
    expect(buildFleet(LOCAL_APPS, [deployment('m', 'billing-assistant', 'cloud_run', 'failed')])[0].attention[0].level).toBe('error');
  });

  it('keeps one row per deployment when a list repeats one', () => {
    const twice = [...family('gear_advisor'), ...family('gear_advisor')];
    expect(buildFleet(LOCAL_APPS, twice)[1].deployments).toHaveLength(4);
  });
});

describe('samples only under the fixture transport (#116)', () => {
  it('over HTTP: no cloud-only sample agents, no seeded eval rate or revision, production unmeasured', () => {
    const fleet = buildFleet(LOCAL_APPS, APPS.flatMap(story), {}, { samples: false });
    expect(fleet.map((a) => a.app)).toEqual(LOCAL_APPS);
    const billing = fleet.find((a) => a.app === 'billing_assistant')!;
    expect(billing).toMatchObject({ remoteEvalPassRate: null, remoteEval: null, deployedRevision: null, status: 'live' });
    expect(billing.production.measured).toBe(false);
  });

  it('over HTTP: measured requests do not invent tokens7d or cost7d', () => {
    const measuredMetrics = fleetMetrics();
    const fleet = buildFleet(LOCAL_APPS, APPS.flatMap(story), measuredMetrics, { samples: false });
    const billing = fleet.find((a) => a.app === 'billing_assistant')!;
    expect(billing.production.measured).toBe(true);
    expect(billing.production.runs7d).toBeGreaterThan(0);
    expect(billing.production.tokens7d).toBeNull();
    expect(billing.production.cost7d).toBeNull();

    const fact = agentFact(billing, { agents: fleet, evals: {}, sessions: {}, now: Date.now() }, []);
    expect(fact.tokens7d).toBeNull();
    expect(fact.tokens7dText).toBe(ADK_DATA_UNMEASURED);
    expect(fact.cost7d).toBeNull();
    expect(fact.cost7dText).toBe(ADK_DATA_UNMEASURED);
    expect(fact.costPerRun).toBeNull();
    expect(fact.costPerRunText).toBe(ADK_DATA_UNMEASURED);
  });

  it('over HTTP, getMetrics serves no sample numbers when the hub returns empty metrics', async () => {
    const client = createFakeHubClient({
      transport: 'http',
      getAgentMetrics: async (agent, query) => ({
        schema: 'deployment-metrics/v1',
        agent,
        ...(query?.env ? { env: query.env } : {}),
        range: query?.range ?? '1d',
        start: '2026-11-01T00:00:00Z',
        end: '2026-11-02T00:00:00Z',
        bucket_seconds: 900,
        summaries: [],
        charts: [],
      }),
    });
    const m = await getMetrics(client, 'docs_qa_bot', 'docs_qa_bot-engine', '1d');
    expect(m.summaries).toEqual([]);
    expect(m.charts).toEqual([]);
  });

  it('under fixtures, the samples stay', async () => {
    expect(buildFleet(LOCAL_APPS, []).map((a) => a.app)).toContain('docs_qa_bot');
    const client = createFakeHubClient();
    expect((await getMetrics(client, 'docs_qa_bot', 'docs_qa_bot-engine', '1d')).summaries.length).toBeGreaterThan(0);
  });
});

describe('fleet agents from local and catalog rows (#116)', () => {
  const r = (over: Partial<AgentRow>): AgentRow => ({ agent: 'x', target: 'agent_runtime', where: 'p / r', state: 'deployed', state_kind: 'serving', you_can: ['view'], stage: 'Dev', ...over });
  const rows: AgentRow[] = [
    r({ agent: 'billing_assistant', target: 'local', where: '~/code/billing', state: 'linked', state_kind: 'local', stage: 'Build' }),
    r({ agent: 'billing_assistant', env: 'dev', stage: 'Dev' }),
    r({ agent: 'billing_assistant', env: 'prod', target: 'cloud_run', stage: 'Prod', where: 'projects/p/locations/r/services/billing' }),
    r({ agent: 'catalog-only', env: 'staging', stage: 'Staging' }),
    r({ agent: 'shadow', state: 'unlisted', state_kind: 'unlisted', url: 'projects/p/locations/r/services/shadow' }),
    r({ agent: 'pr-triage', target: 'substrate', state: 'awake' }),
    // A second extension's fleet: its own row is no agent, its agents are, tagged with its label.
    ...servedRows(FAKE_FLEET),
    // A core target on a row an extension returned is still the extension's: never a catalog agent.
    r({ agent: 'spoof', target: 'cloud_run', extension: 'fakefleet', extension_label: 'Fake Fleet', where: 'a/b/c/ns', state: 'awake' }),
    // An agent with a local repo stays ACC's own, whatever an extension lists under its name.
    r({ agent: 'billing_assistant', target: 'fake-fleet', extension: 'fakefleet', extension_label: 'Fake Fleet', where: 'a/b/c/ns', state: 'awake' }),
  ];
  const fleet = buildFleet(['billing_assistant'], [], {}, { samples: false, rows });

  it("lists local agents, then catalog-only ones, then extensions' agents, never unlisted rows or a fleet's own row", () => {
    expect(fleet.map((a) => [a.app, a.local, a.extension])).toEqual([
      ['billing_assistant', true, null],
      ['catalog-only', false, null],
      ['pr-triage', false, 'substrate'],
      ['ivy', false, 'Fake Fleet'],
      ['oak', false, 'Fake Fleet'],
      ['spoof', false, 'Fake Fleet'],
    ]);
  });

  it("opens an extension's agent on its Overview, and labels it from its row", () => {
    const ivy = fleet.find((a) => a.app === 'ivy')!;
    expect(fleetEntry(ivy)).toEqual({ page: 'overview', app: 'ivy' });
    expect(ivy).toMatchObject({ state: 'awake', stage: 'Prod', localRepo: false, deployments: [] });
    // Core's own facts don't flag it: attention on it is the extension's alone (#5).
    expect(fleetWorkQueue([ivy], {})).toEqual([]);
  });

  it('a deployed record labels the agent at its furthest stage, with a local-repo badge', () => {
    expect(fleet[0]).toMatchObject({ state: 'deployed', stage: 'Prod', where: 'projects/p/locations/r/services/billing', localRepo: true });
    expect(fleet[1]).toMatchObject({ state: 'deployed', stage: 'Staging', localRepo: false });
  });

  it('a local repo without a deployed record keeps its own row', () => {
    const [only] = buildFleet(['billing_assistant'], [], {}, { samples: false, rows: rows.slice(0, 1) });
    expect(only).toMatchObject({ state: 'linked', stage: 'Build', localRepo: false });
  });
});

describe('the agents-list cache on a project switch (#116)', () => {
  it('connecting or disconnecting a project reads agents-list afresh', async () => {
    const listAgents = vi.fn(async () => ({ schema: 'agents-list/v1' as const, rows: [] }));
    const client = createFakeHubClient({ listAgents });
    await listApps(client);
    await listApps(client);
    expect(listAgents).toHaveBeenCalledTimes(1);
    await selectProjects(client, ['other-project'], { region: 'us-central1' });
    await listApps(client);
    expect(listAgents).toHaveBeenCalledTimes(2);
    await selectProjects(client, []);
    await listApps(client);
    expect(listAgents).toHaveBeenCalledTimes(3);
  });
});

describe('deployments from agents-list rows (#116)', () => {
  const row = (over: Partial<AgentRow>): AgentRow => ({ agent: 'weather-ar-a2a', target: 'agent_runtime', where: '', state: 'deployed', state_kind: 'serving', you_can: ['view'], stage: 'Dev', ...over });
  const deploymentsOf = async (app: string, rows: AgentRow[]) => {
    const client = createFakeHubClient({ listAgents: async () => ({ schema: 'agents-list/v1', rows }) });
    return (await listDeployments(client, app)).deployments.filter((d) => d.matchesApp);
  };

  it('puts a hyphenated agent with no display name on its own app, exactly', async () => {
    const record = row({ env: 'dev', where: 'projects/acme/locations/europe-west1/reasoningEngines/123' });
    const mine = await deploymentsOf('weather-ar-a2a', [record, row({ agent: 'weather_ar_a2a', env: 'dev', where: 'acme / us-central1' })]);
    expect(mine).toHaveLength(1);
    const fleet = buildFleet(['weather-ar-a2a'], mine);
    expect(fleet[0].status).toBe('live');
    expect(fleet[0].deployments.map((d) => d.variant)).toEqual(['main']);
  });

  it('reads a resource path in where, and prefers one in url', async () => {
    const [record] = await deploymentsOf('weather-ar-a2a', [row({ env: 'dev', where: 'projects/acme/locations/europe-west1/reasoningEngines/123', url: 'https://example.test/a2a' })]);
    expect(record).toMatchObject({ project: 'acme', region: 'europe-west1', resourceName: 'projects/acme/locations/europe-west1/reasoningEngines/123', serviceUrl: 'https://example.test/a2a' });
    const [unlisted] = await deploymentsOf('svc', [row({ agent: 'svc', target: 'cloud_run', state: 'unlisted', state_kind: 'unlisted', where: 'acme / us-east1', url: 'projects/acme/locations/us-east1/services/svc' })]);
    expect(unlisted).toMatchObject({ project: 'acme', region: 'us-east1', resourceName: 'projects/acme/locations/us-east1/services/svc' });
    expect(unlisted.serviceUrl).toBeUndefined();
  });
});

describe('each agent its own lifecycle (the cloud mock’s stories)', () => {
  const fleet = storyFleet();
  const agent = (app: string) => fleet.find((a) => a.app === app)!;

  it('distinct agents keep distinct deployment shapes, and live, rolling and failed all show somewhere', () => {
    const shapes = fleet.map((a) => [a.app, ...a.deployments.map((d) => `${d.target}:${d.variant}:${d.state}`).sort()].join(','));
    expect(new Set(shapes).size).toBe(fleet.length);
    const states = new Set(fleet.flatMap((a) => a.deployments.map((d) => d.state)));
    expect([...states].sort()).toEqual(['failed', 'ready', 'updating']);
    expect(agent('gear_advisor').status).toBe('local');
    // support_agent still serves from its older engine, so it is live, not down.
    expect(agent('support_agent').status).toBe('live');
  });

  it('puts the agents in different stages: gear_advisor builds, support_agent ships, the cloud agents operate', () => {
    const evals: Record<string, FleetEvalFact> = { billing_assistant: ev({ revision: '2f4b6c8' }), support_agent: ev({ revision: '70c4d2b' }), gear_advisor: NO_EVAL };
    const gate = (app: string) => fleetLifecycle(agent(app), evals[app] ?? remoteEvalFact(agent(app)));
    expect(gate('gear_advisor')).toMatchObject({ stage: 'build', kind: 'no-eval' });
    expect(gate('support_agent')).toMatchObject({ stage: 'ship', kind: 'deploy-failed', deployment: { name: 'support-agent' } });
    expect(gate('billing_assistant')).toMatchObject({ stage: 'operate', kind: 'serving' });
    expect(gate('docs_qa_bot')).toMatchObject({ stage: 'operate', kind: 'serving' });
    expect(gate('inventory_agent')).toMatchObject({ stage: 'operate', kind: 'serving', target: { page: 'monitoring' } });
  });
});

describe('production numbers: the metrics Monitoring reads', () => {
  const fleet = storyFleet();
  const agent = (app: string) => fleet.find((a) => a.app === app)!;

  it('reads the deployment Monitoring opens: its Cloud Run service, else its oldest live one; never a failed one', () => {
    expect(fleetMetricsDeployment(story('billing_assistant'))?.id).toBe('billing_assistant-run');
    expect(fleetMetricsDeployment(story('support_agent'))?.id).toBe('support_agent-engine');
    expect(fleetMetricsDeployment(story('gear_advisor'))).toBeNull();
    expect(fleetMetricsDeployment([deployment('x', 'x', 'cloud_run', 'failed')])).toBeNull();
  });

  it('quotes Monitoring’s server error rate, its change and its p95, and 7 days of requests', () => {
    const p = agent('billing_assistant').production;
    expect(p).toMatchObject({ deploymentId: 'billing_assistant-run', measured: true, previousErrorRate: 0.008, p95Ms: 3000, runs7d: 1480 * 7 });
    expect(p.errorRate).toBeCloseTo(0.012, 3);
    expect(p.lastRunAt).toBeGreaterThan(Date.now() - 16 * 60_000);
    // Tokens and cost are a sample rate times the measured requests.
    expect(p.tokens7d).toBe(1480 * 7 * 3_100);
  });

  it('measures nothing for an agent with nothing serving, or before its metrics load', () => {
    expect(agent('gear_advisor').production).toMatchObject({ measured: false, deploymentId: null, errorRate: 0, p95Ms: 0, runs7d: 0 });
    expect(buildFleet(LOCAL_APPS, APPS.flatMap(story))[0].production.measured).toBe(false);
  });

  it('does not synthesize firedAt alerts from client fixture thresholds', () => {
    const inv = agent('inventory_agent').production;
    expect(inv.alert?.firedAt).toBeNull();
    expect(agent('docs_qa_bot').production.alert?.firedAt).toBeNull();
  });
});

describe('scope and totals', () => {
  const fleet = buildFleet(LOCAL_APPS, all, fleetMetrics());

  it('filters by scope', () => {
    expect(fleetInScope(fleet, { kind: 'all' })).toHaveLength(5);
    expect(fleetInScope(fleet, { kind: 'pinned', apps: ['support_agent', 'docs_qa_bot'] }).map((a) => a.app)).toEqual(['support_agent', 'docs_qa_bot']);
    expect(fleetInScope(fleet, { kind: 'agent', app: 'gear_advisor' }).map((a) => a.app)).toEqual(['gear_advisor']);
  });

  it('sums the scope: deployed, live, measured requests and who needs attention', () => {
    const s = fleetSummary(fleet);
    expect(s.agents).toBe(5);
    expect(s.deployed).toBe(5);
    expect(s.live).toBe(5);
    expect(s.runs7d).toBe(fleet.reduce((n, a) => n + a.production.runs7d, 0));
    expect(s.needsAttention).toBe(5);
    expect(fleetSummary(buildFleet(LOCAL_APPS, [])).deployed).toBe(0);
  });

  it('lists attention errors first', () => {
    const items = fleetAttention(fleet);
    const firstWarning = items.findIndex((x) => x.item.level === 'warning');
    expect(items.slice(0, firstWarning).every((x) => x.item.level === 'error')).toBe(true);
    expect(items.slice(firstWarning).every((x) => x.item.level === 'warning')).toBe(true);
    expect(items[0].item.level).toBe('warning');
  });
});

describe('lifecycle: the earliest stage whose gate is open', () => {
  const fleet = buildFleet(LOCAL_APPS, all, fleetMetrics());
  const agent = (app: string) => fleet.find((a) => a.app === app)!;

  it('Build: a local agent with no eval run; its gate opens Eval runs', () => {
    expect(fleetLifecycle(agent('gear_advisor'), NO_EVAL)).toMatchObject({ stage: 'build', kind: 'no-eval', target: { page: 'eval-runs', app: 'gear_advisor' } });
  });

  it('Evaluate: a regressed wire verdict opens the comparison; a passing verdict with a score drop stays in Operate', () => {
    expect(fleetLifecycle(agent('gear_advisor'), ev({ delta: -17 }, 2, 'regressed'))).toMatchObject({ stage: 'evaluate', kind: 'regressed', target: { page: 'eval-runs', params: { compare: 'r1,r2' } } });
    expect(fleetLifecycle(agent('gear_advisor'), ev({ delta: 0, regressed: 1 }, 2, 'regressed')).stage).toBe('evaluate');
    expect(fleetLifecycle(agent('billing_assistant'), ev({ delta: -5, regressed: 0, revision: '2f4b6c8' }, 2, 'passing')).stage).toBe('operate');
  });

  it('Ship: not deployed, a failed or rolling main deployment, or an evaluated revision the live one doesn’t run', () => {
    const local = buildFleet(LOCAL_APPS, [])[0];
    expect(fleetLifecycle(local, ev()).kind).toBe('not-deployed');
    expect(fleetLifecycle(agent('billing_assistant'), ev({ revision: 'e12b8c4' }))).toMatchObject({ stage: 'ship', kind: 'revision-ahead', target: { page: 'deployments' } });
    const failing = buildFleet(LOCAL_APPS, [deployment('m', 'billing-assistant', 'cloud_run', 'failed')])[0];
    expect(fleetLifecycle(failing, ev()).kind).toBe('deploy-failed');
    // A failed main deployment holds the agent in Ship even while an older one serves.
    const partly = buildFleet(LOCAL_APPS, [deployment('e', 'billing_assistant', 'agent_runtime', 'ready'), deployment('m', 'billing-assistant', 'cloud_run', 'failed')])[0];
    expect(partly.status).toBe('live');
    expect(fleetLifecycle(partly, ev()).kind).toBe('deploy-failed');
    // A canary rolling out beside a live main deployment doesn't hold the agent in Ship.
    expect(fleetLifecycle(agent('billing_assistant'), ev({ revision: '2f4b6c8' })).stage).toBe('operate');
  });

  it('Operate: serving opens Monitoring; cloud-only agents stay in Operate', () => {
    expect(fleetLifecycle(agent('inventory_agent'), remoteEvalFact(agent('inventory_agent')))).toMatchObject({ stage: 'operate', kind: 'serving', target: { page: 'monitoring' } });
    expect(fleetLifecycle(agent('docs_qa_bot'), NO_EVAL)).toMatchObject({ stage: 'operate', kind: 'serving', target: { page: 'monitoring' } });
  });

  it('ready to deploy: a local agent whose eval holds', () => {
    expect(fleetReady(agent('billing_assistant'), ev())).toBe(true);
    expect(fleetReady(agent('billing_assistant'), ev({ delta: -3 }, 2, 'regressed'))).toBe(false);
    expect(fleetReady(agent('billing_assistant'), ev({ delta: -5 }, 2, 'passing'))).toBe(true);
    expect(fleetReady(agent('docs_qa_bot'), remoteEvalFact(agent('docs_qa_bot')))).toBe(false);
  });
});

describe("Home's work queue", () => {
  it('lists an eval regression and failed side services, excluding unstarted evals (`no-eval`)', () => {
    const fleet = buildFleet(LOCAL_APPS, all, fleetMetrics());
    const queue = fleetWorkQueue(fleet, { gear_advisor: ev({ delta: -5 }, 2, 'regressed'), billing_assistant: ev({ revision: '2f4b6c8' }), support_agent: NO_EVAL });
    expect(queue[0]).toMatchObject({ kind: 'eval-regressed', app: 'gear_advisor', target: { page: 'eval-runs' } });
    expect(queue.some((w) => w.app === 'support_agent' && w.kind !== 'side-deploy-failed')).toBe(false);
    expect(queue.slice(1).every((w) => w.kind === 'side-deploy-failed' && w.target.page === 'deployments')).toBe(true);
  });

  it('on the stories: failed deployments only, omitting zero-eval suggestions (`gear_advisor`)', () => {
    const queue = fleetWorkQueue(storyFleet(), { billing_assistant: ev({ revision: '2f4b6c8' }), support_agent: ev({ revision: '70c4d2b' }), gear_advisor: NO_EVAL });
    expect(queue.map((w) => [w.kind, w.app])).toEqual([
      ['deploy-failed', 'support_agent'],
    ]);
  });
});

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

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFakeHubClient } from '../../../hub/testing/createFakeHubClient.ts';

// A hub build (`vite build --mode hub`) sets `__ACC_DEMO__` to false. The sample seeds read it when they load, so
// each test resets the module graph, stubs `__ACC_DEMO__ = false`, and imports only the modules it exercises.
function resetHubBuild() {
  vi.resetModules();
  vi.stubGlobal('__ACC_DEMO__', false);
}

describe('eval and fleet samples in a hub build', { timeout: 30_000 }, () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('never treats a client as the fixture transport', async () => {
    resetHubBuild();
    const hub = await import('../../../hub/fixtureTransport.ts');
    expect(hub.isFixtureTransport({ transport: 'fixture' })).toBe(false);
  });

  it('has no fleet seeds and never fabricates tokens, cost, sparklines or inspector token counts (#1993)', async () => {
    resetHubBuild();
    const seeds = await import('../agentSeeds.ts');
    const fleet = await import('../../fleet/fleetModel.ts');
    const monitoring = await import('../../../features/monitoring/monitoringModel.ts');
    const inspector = await import('../../../features/inspector/inspectorModel.ts');
    expect(seeds.FLEET_SEEDS).toEqual({});
    const prod = fleet.fleetProduction(
      { tokensPerRequest: 3_000, usdPerMTokens: 0.6, alert: { threshold: 0.05, window: '24h' }, topError: { text: 'boom', share: 0.5 } },
      {
        deploymentId: 'd1',
        day: { start: '', end: '', bucketSeconds: 3600, summaries: [{ id: 'requests', label: 'Requests', value: 100, unit: 'requests' }], charts: [] },
        week: { start: '', end: '', bucketSeconds: 86400, summaries: [{ id: 'requests', label: 'Requests', value: 700, unit: 'requests' }], charts: [] },
      },
      true,
    );
    expect(prod.tokens7d).toBeNull();
    expect(prod.cost7d).toBeNull();
    expect(prod.alert).toBeNull();
    expect(prod.topError).toBeNull();

    const reqMetrics = {
      start: '2026-10-01T00:00:00Z',
      end: '2026-10-01T01:00:00Z',
      bucketSeconds: 900,
      summaries: [{ id: 'requests', label: 'Requests', value: 100, unit: 'requests' }],
      charts: [{ id: 'requests', title: 'Requests', unit: 'requests', kind: 'bars' as const, series: [{ name: '2xx', color: 'success', points: [{ time: '2026-10-01T00:00:00Z', value: 100 }] }] }],
    };
    expect(monitoring.summarySpark(reqMetrics, { id: 'tokens', label: 'Tokens', unit: 'count' })).toBeNull();
    expect(monitoring.summarySpark(reqMetrics, { id: 'spend', label: 'Spend', unit: 'usd' })).toBeNull();
    expect(inspector.toolSchemaTokens({ name: 'lookup', description: 'Lookup' }, true)).toBeNull();
  }, 60_000);

  it('reads only hub bundles for evals, never the sample ones', async () => {
    resetHubBuild();
    const evals = await import('../../evals/evalsSource.ts');
    const { createFakeHubClient: fakeHub } = await import('../../../hub/testing/createFakeHubClient.ts');
    const fixture = await import('../../evals/evalsFixture.ts');
    expect(fixture.fixtureAgentEvals('reference_harness', null).runs).toEqual([]);
    // A client that says it is the fixture transport still gets no sample runs: the hub build never takes that path.
    expect((await evals.getAgentEvals(fakeHub(), 'reference_harness')).runs).toEqual([]);
  });

  it("reads a row's extension tabs from the hub, never the sample fleet's", async () => {
    resetHubBuild();
    const { listAgentTabs } = await import('../../fleet/fleetTabsSource.ts');
    const listed = vi.fn(async (agent: string) => ({ schema: 'agent-tabs/v1' as const, agent, serving: null, replaced: [], tabs: [], notes: [] }));
    // A client that says it is the fixture transport still goes to the hub: the hub build never takes that path.
    expect(await listAgentTabs(createFakeHubClient({ transport: 'fixture', listAgentTabs: listed }), { agent: 'platform-fleet', target: 'substrate' })).toEqual([]);
    expect(listed).toHaveBeenCalledWith('platform-fleet', { target: 'substrate' }, undefined);
  });

  it('has no cloud-only agents, sample agent facts, starter prompts, extension manifests or trace fixtures', async () => {
    resetHubBuild();
    const fleet = await import('../../fleet/fleetModel.ts');
    const facts = await import('../agentFacts.ts');
    const traces = await import('../../../features/traces/fixtures/index.ts');
    const extensions = await import('../../extensions/loader.ts');
    const starters = await import('../../../features/playground/adkSamples.ts');
    expect(fleet.FLEET_CLOUD_ONLY).toEqual([]);
    expect(facts.SAMPLE_AGENT_FACTS).toEqual([]);
    expect(facts.factsFor('docs_qa_bot')).toBeNull();
    expect(traces.traceFixtures()).toEqual({});
    expect(extensions.loadExtensionSources().manifests).toEqual([]);
    expect(starters.ADK_STARTER_PROMPTS).toEqual({});
  });

  it('omits demo allowlist rules and manifest sample YAML in hub builds', async () => {
    resetHubBuild();
    const trust = await import('../../extensions/trust.ts');
    const environments = await import('../../../hub/fixtureEnvironments.ts');
    expect(trust.SOURCE_ALLOWLIST.some((r) => r.match.includes('git.example.com'))).toBe(false);
    // Core trusts no one extension's source by name; the demo's sample rules stay in the demo.
    expect(trust.SOURCE_ALLOWLIST.some((r) => r.match.includes('agent-substrate'))).toBe(false);
    expect(trust.SOURCE_ALLOWLIST.some((r) => r.match.includes('acme-prod'))).toBe(false);
    expect(trust.SOURCE_ALLOWLIST.some((r) => r.match.includes('acc-ext-'))).toBe(false);
    expect(trust.SOURCE_ALLOWLIST.some((r) => r.match.includes('local@./extensions'))).toBe(false);
    expect(trust.tierForSource('pypi://us-central1-python.pkg.dev/acme-prod/ext/gate==1.0.0')).toBe('unverified');
    expect(trust.tierForSource('pypi:acc-ext-arize-phoenix==2.1.0')).toBe('unverified');
    expect(trust.tierForSource('https://github.com/google/adk-recipes#ambient-quality-agent')).toBe('1p');
    expect(environments.manifestEnvironmentsYaml(false)).toBe('');
    expect(environments.manifestEnvironmentsYaml(true)).toBe('');
  });

  it('invents no environment: an agent has the ones its deployments name, and none without', async () => {
    resetHubBuild();
    const environments = await import('../../../hub/fixtureEnvironments.ts');
    expect(environments.agentEnvironments({ app: 'bot', deployments: [], deployedRevision: null })).toEqual([]);
    const deployment = { id: 'bot-dev', target: 'cloud_run' as const, state: 'ready' as const, name: 'bot', variant: 'main' as const, updatedAt: 0, env: 'dev', project: 'real-proj', region: 'europe-west1' };
    expect(environments.agentEnvironments({ app: 'bot', deployments: [deployment], deployedRevision: null })).toMatchObject([
      { id: 'dev', tier: 'dev', gcpProjectId: 'real-proj', region: 'europe-west1', target: 'cloud_run', state: 'ready', deploymentId: 'bot-dev' },
    ]);
    // The EU production sample is a demo toggle too.
    expect(environments.agentEnvironments({ app: 'bot', deployments: [{ ...deployment, env: 'prod' }], deployedRevision: null }, true)).toHaveLength(1);
  });

  it('keeps sample data in every other build', async () => {
    vi.resetModules();
    const fleet = await import('../../fleet/fleetModel.ts');
    const facts = await import('../agentFacts.ts');
    const traces = await import('../../../features/traces/fixtures/index.ts');
    expect(fleet.FLEET_CLOUD_ONLY).toEqual(['docs_qa_bot', 'inventory_agent']);
    expect(facts.SAMPLE_AGENT_FACTS.length).toBeGreaterThan(0);
    expect(Object.keys(traces.traceFixtures()).length).toBeGreaterThan(0);
    const { agentEnvironments } = await import('../../../hub/fixtureEnvironments.ts');
    expect(agentEnvironments({ app: 'bot', deployments: [], deployedRevision: null })[0].gcpProjectId).toBe('trailhead-sandbox');
  });
});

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
 * Home Needs attention table (`#acc-home-attention`) and `useFleetEvals` summary batching/caching
 * over `createFakeHubClient({ transport: 'http' })`.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { PlatformQueryProvider } from '../../../platform/query/index.ts';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { ROUTES } from '../../../routes.ts';
import {
  clearAgentsListCache,
  type AgentRow,
  type EvalRunListDoc,
  type HubClient,
  type HubUnread,
  type EvalRunSummaryDoc,
  type SignalRecord,
} from '../../../hub/index.ts';
import { createFakeHubClient } from '../../../hub/testing/createFakeHubClient.ts';
import { EVAL_SUMMARY_AGENTS_KEY, useFleetEvals } from '../../../platform/fleet/useFleetEvals.tsx';
import { setAccMode } from '../../../platform/shared/mode.ts';
import { resetKeyMetricsForTests } from '../../../platform/shared/keyMetricsStore.ts';
import { resetAccHoverForTests } from '../../../ui/shared/calm/hover.ts';
import { BuilderKeyMetricsSection } from '../../metrics/index.ts';
import { UnifiedHome } from '../UnifiedHome.tsx';


let testHubClient: HubClient | undefined;
const HOME = `${ROUTES.DEV_TOOLS_ADK_HOME}`;

const Where: React.FC = () => {
  const loc = useLocation();
  return <output data-testid="where">{`${loc.pathname}${loc.search}`}</output>;
};

const localRow = (agent: string, over: Partial<AgentRow> = {}): AgentRow => ({
  agent,
  target: 'local',
  where: `agents/${agent}`,
  state: 'not deployed',
  you_can: ['build', 'eval', 'deploy'],
  stage: 'Build',
  ...over,
});

const deployedRow = (agent: string, env: string, over: Partial<AgentRow> = {}): AgentRow => ({
  agent,
  env,
  target: 'cloud_run',
  where: `acme-${env} / us-central1`,
  state: 'serving',
  you_can: ['view', 'chat', 'eval', 'deploy'],
  stage: 'Prod',
  ref: 'abc1234',
  ...over,
});

function renderHomeWithHub(
  rows: AgentRow[],
  evalByAgent: Record<string, Partial<EvalRunListDoc>> = {},
  over: Partial<HubClient> = {},
  at = `${HOME}?view=agents`,
) {
  const client = createFakeHubClient({
    transport: 'http',
    listAgents: async () => ({ schema: 'agents-list/v1', rows }),
    ...over,
    summarizeEvalRuns: async (agents: readonly string[]): Promise<EvalRunSummaryDoc> => ({
      schema: 'eval-runs-summary/v1',
      agents: agents.map((agent) => ({
        schema: 'eval-runs-list/v1',
        agent,
        runs: [],
        notes: [],
        ...(evalByAgent[agent] ?? {}),
      })),
      errors: [],
    }),
  });
  testHubClient = client;
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  // The theme lets a tooltip draw when focus lands on a control (Defer hands focus to the next item's More).
  return render(
    <ThemeProvider>
      <PlatformQueryProvider client={client} queryClient={queryClient}>
        <MemoryRouter initialEntries={[at]}>
          <Routes>
            <Route path={HOME} element={<UnifiedHome />} />
            <Route path="*" element={<p>navigated</p>} />
          </Routes>
          <Where />
        </MemoryRouter>
      </PlatformQueryProvider>
    </ThemeProvider>,
  );
}

const EvalsHarness: React.FC<{ apps: string[]; settled?: boolean }> = ({ apps, settled = true }) => {
  const { evals, probes } = useFleetEvals(apps, settled);
  const score = evals.docs_qa_bot?.latest?.passRate;
  return (
    <>
      {probes}
      <output data-testid="eval-score">{typeof score === 'number' ? `${Math.round(score * 100)}%` : ''}</output>
    </>
  );
};

describe('Home: Needs attention table and useFleetEvals over HTTP', () => {
  beforeEach(() => {
    clearAgentsListCache();
    window.localStorage.clear();
    window.sessionStorage.clear();
    window.localStorage.removeItem(EVAL_SUMMARY_AGENTS_KEY);
    resetKeyMetricsForTests();
    resetAccHoverForTests();
    setAccMode('builder');
  });

  afterEach(() => {
    cleanup();
    clearAgentsListCache();
    testHubClient = undefined;
    window.localStorage.clear();
    window.sessionStorage.clear();
    window.localStorage.removeItem(EVAL_SUMMARY_AGENTS_KEY);
    resetKeyMetricsForTests();
    resetAccHoverForTests();
    setAccMode('builder');
  });

  it('reads every agent\'s eval runs in one summary request, never one request per agent', async () => {
    const listEvalRuns = vi.fn();
    const summarizeEvalRuns = vi.fn(
      async (agents: readonly string[]): Promise<EvalRunSummaryDoc> =>
        ({
          schema: 'eval-runs-summary/v1',
          agents: agents.map((agent) => ({
            schema: 'eval-runs-list/v1',
            agent,
            runs:
              agent === 'docs_qa_bot'
                ? [
                    {
                      run_id: 'r1',
                      engine: 'agents-cli',
                      state: 'COMPLETED',
                      created_at: '2026-11-02T00:00:00Z',
                      counts: { total: 10, passed: 9, failed: 1, errored: 0, infra_excluded: 0 },
                    },
                  ]
                : [],
            notes: [],
          })),
          errors: [],
        }) as unknown as EvalRunSummaryDoc,
    );
    const client: HubClient = createFakeHubClient({
      transport: 'http',
      listEvalRuns,
      summarizeEvalRuns,
    });
    testHubClient = client;
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter>
          <EvalsHarness apps={['docs_qa_bot', 'billing_assistant', 'alpha_bot']} />
        </MemoryRouter>
      </PlatformQueryProvider>,
    );

    await waitFor(() => expect(screen.getByTestId('eval-score').textContent).toBe('90%'));
    expect(summarizeEvalRuns).toHaveBeenCalledTimes(1);
    expect(summarizeEvalRuns.mock.calls[0][0]).toEqual(['alpha_bot', 'billing_assistant', 'docs_qa_bot']);
    expect(listEvalRuns).not.toHaveBeenCalled();
  });

  it('starts the summary with the last visit\'s agents before the fleet list settles', async () => {
    window.localStorage.setItem(EVAL_SUMMARY_AGENTS_KEY, JSON.stringify(['alpha_bot', 'docs_qa_bot']));
    const summarizeEvalRuns = vi.fn(
      async (agents: readonly string[]): Promise<EvalRunSummaryDoc> => ({
        schema: 'eval-runs-summary/v1',
        agents: agents.map((agent) => ({ schema: 'eval-runs-list/v1', agent, runs: [], notes: [] })),
        errors: [],
      }),
    );
    testHubClient = createFakeHubClient({ transport: 'http', summarizeEvalRuns });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const view = render(
      <PlatformQueryProvider client={testHubClient} queryClient={qc}>
        <MemoryRouter>
          <EvalsHarness apps={[]} settled={false} />
        </MemoryRouter>
      </PlatformQueryProvider>,
    );

    await waitFor(() => expect(summarizeEvalRuns).toHaveBeenCalledTimes(1));
    expect(summarizeEvalRuns.mock.calls[0][0]).toEqual(['alpha_bot', 'docs_qa_bot']);
    view.rerender(
      <PlatformQueryProvider client={testHubClient} queryClient={qc}>
        <MemoryRouter>
          <EvalsHarness apps={['docs_qa_bot', 'billing_assistant']} settled />
        </MemoryRouter>
      </PlatformQueryProvider>,
    );
    await waitFor(() => expect(summarizeEvalRuns).toHaveBeenCalledTimes(2));
    expect(summarizeEvalRuns.mock.calls[1][0]).toEqual(['billing_assistant', 'docs_qa_bot']);
    await waitFor(() => expect(JSON.parse(window.localStorage.getItem(EVAL_SUMMARY_AGENTS_KEY)!)).toEqual(['billing_assistant', 'docs_qa_bot']));
  });

  it('keeps the last summary on screen while it reads the summary for a changed fleet', async () => {
    window.localStorage.setItem(EVAL_SUMMARY_AGENTS_KEY, JSON.stringify(['docs_qa_bot']));
    const summarizeEvalRuns = vi.fn(
      (agents: readonly string[]): Promise<EvalRunSummaryDoc> =>
        agents.length > 1
          ? new Promise<EvalRunSummaryDoc>(() => {})
          : Promise.resolve({
              schema: 'eval-runs-summary/v1',
              agents: [
                {
                  schema: 'eval-runs-list/v1',
                  agent: 'docs_qa_bot',
                  runs: [
                    {
                      run_id: 'r1',
                      engine: 'agents-cli',
                      state: 'COMPLETED',
                      created_at: '2026-11-02T00:00:00Z',
                      counts: { total: 10, passed: 9, failed: 1, errored: 0, infra_excluded: 0 },
                    },
                  ],
                  notes: [],
                },
              ],
              errors: [],
            } as unknown as EvalRunSummaryDoc),
    );
    testHubClient = createFakeHubClient({ transport: 'http', summarizeEvalRuns });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const view = render(
      <PlatformQueryProvider client={testHubClient} queryClient={qc}>
        <MemoryRouter>
          <EvalsHarness apps={[]} settled={false} />
        </MemoryRouter>
      </PlatformQueryProvider>,
    );

    await waitFor(() => expect(summarizeEvalRuns).toHaveBeenCalledTimes(1));
    view.rerender(
      <PlatformQueryProvider client={testHubClient} queryClient={qc}>
        <MemoryRouter>
          <EvalsHarness apps={['docs_qa_bot', 'billing_assistant']} settled />
        </MemoryRouter>
      </PlatformQueryProvider>,
    );
    await waitFor(() => expect(summarizeEvalRuns).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getByTestId('eval-score').textContent).toBe('90%'));
  });

  it('renders BuilderKeyMetricsSection via calm StatusCard (basis/coverage/caveats on hover only) with inline Not set up + setup dialog and one quiet /sources line', async () => {
    const client = createFakeHubClient({
      transport: 'http',
      listAgents: async () => ({ schema: 'agents-list/v1', rows: [deployedRow('support_agent', 'prod')] }),
      getFleetMetrics: async () => ({
          schema: 'fleet-metrics/v1',
          range: '7d',
          start: '2026-11-16T12:00:00Z',
          end: '2026-11-23T12:00:00Z',
          metrics: [
            {
              // The Latency card is turn latency (`turn_latency_p95`), fed by the trace source.
              id: 'turn_latency_p95',
              label: 'p95 latency',
              unit: 'ms',
              kind: 'percentile',
              value: null,
              source_id: 'cloud_trace',
              basis: {
                kind: 'unmeasured',
                source: 'cloud_trace',
                caveats: ['Trace reads stop at each agent’s newest runs.'],
              },
              coverage: { measured: 0, in_scope: 2 },
            },
            {
              id: 'active_deployments',
              label: 'Active deployments',
              unit: 'agents',
              kind: 'stock',
              value: 2,
              basis: { kind: 'measured', source: 'catalog' },
              coverage: { measured: 2, in_scope: 2 },
            },
            {
              id: 'turns',
              label: 'Turns',
              unit: 'count',
              kind: 'count',
              value: 45,
              source_id: 'cloud_trace',
              basis: { kind: 'measured', source: 'cloud_trace' },
              coverage: { measured: 1, in_scope: 2 },
            },
          ],
          agents: [],
          notes: [],
        }),
        listSources: async () => ({
          schema: 'source-status/v1',
          project: 'acme-prod',
          sources: [
            {
              id: 'cloud_trace',
              label: 'Cloud Trace',
              category: 'reliability',
              status: 'needs_setup',
              feeds: ['turns', 'turn_error_rate', 'turn_latency_p95', 'tokens'],
              requirements: [
                {
                  kind: 'api',
                  id: 'cloudtrace.googleapis.com',
                  label: 'Cloud Trace API',
                  satisfied: false,
                  who: 'self',
                  self_serve: true,
                  how: { command: 'gcloud services enable cloudtrace.googleapis.com --project=acme-prod' },
                },
              ],
            },
            {
              id: 'security_command_center',
              label: 'Security Command Center',
              category: 'security',
              status: 'needs_setup',
              feeds: ['security_incidents'],
              requirements: [
                {
                  kind: 'tier',
                  id: 'scc_tier',
                  label: 'Enable SCC Enterprise',
                  satisfied: false,
                  who: 'org_admin',
                  self_serve: false,
                  how: { console_url: 'https://console.cloud.google.com/security/command-center' },
                },
              ],
            },
            {
              id: 'firestore',
              label: 'Firestore',
              category: 'state',
              status: 'no_access',
              feeds: ['sessions'],
              requirements: [],
            },
          ],
          notes: [],
        }),
    });
    render(
      <ThemeProvider>
        <PlatformQueryProvider client={client} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MemoryRouter initialEntries={[HOME]}>
            <BuilderKeyMetricsSection id="acc-home-kpis" hideFooters />
          </MemoryRouter>
        </PlatformQueryProvider>
      </ThemeProvider>,
    );

    const latencyCard = await waitFor(() => {
      const el = document.getElementById('acc-home-kpis-latency');
      expect(el).toBeTruthy();
      return el!;
    });
    // Turn-level metrics stay opt-in (not shown on the default Builder Home view).
    expect(document.getElementById('acc-home-kpis-turns')).toBeNull();
    // Basis, coverage, and caveats stay off the card face at rest.
    expect(latencyCard.querySelector('[data-acc-readout-basis]')).toBeNull();
    expect(latencyCard.querySelector('[data-acc-readout-coverage]')).toBeNull();
    expect(latencyCard.querySelector('[data-acc-readout-caveats]')).toBeNull();
    expect(latencyCard.textContent).not.toContain('Trace reads stop at each agent’s newest runs.');

    // Hovering the figure opens the StatusCard hover card: the window, then basis and coverage as bullets; no caveat footer.
    const latencyTrigger = latencyCard.querySelector<HTMLElement>('[data-acc-status-hover-trigger="figure"]')!;
    fireEvent.pointerEnter(latencyTrigger, { pointerType: 'mouse' });
    const hoverEl = document.querySelector<HTMLElement>('[data-acc-status-hovercard]')!;
    expect(hoverEl).toBeTruthy();
    expect(hoverEl.querySelector('[data-acc-readout-basis]')?.textContent).toBeTruthy();
    expect(hoverEl.querySelector('[data-acc-readout-coverage]')?.textContent).toContain('2');
    expect(hoverEl.querySelector('[data-acc-readout-window]')?.textContent).toContain('Last 7 days');
    expect(hoverEl.querySelector('[data-acc-readout-caveats]')).toBeNull();
    expect(hoverEl.textContent).not.toContain('Trace reads stop at each agent’s newest runs.');
    fireEvent.pointerLeave(latencyTrigger);

    // Affected visible card shows quiet inline Not set up + setup action; unaffected card does not.
    await waitFor(() => {
      expect(latencyCard.querySelector('[data-acc-status-sub]')?.textContent).toBe('Not set up');
    });
    const activeCard = document.getElementById('acc-home-kpis-active');
    expect(activeCard).toBeTruthy();
    expect(activeCard?.querySelector('[data-acc-status-detail-action]')).toBeNull();

    // No banner wall and no footer line: one Data sources action on the title line.
    expect(document.querySelector('[data-builder-sources-not-ready]')).toBeNull();
    expect(document.querySelector('[data-sources-need-setup-line]')).toBeNull();
    expect(document.getElementById('acc-home-kpis-sources')?.getAttribute('aria-label')).toBe('Data sources: 3 need setup');

    // Clicking the card's inline setup action opens SourceSetupDialog naming the actual source.
    const setupBtn = document.getElementById('acc-home-kpis-latency-setup')!;
    expect(setupBtn).toBeTruthy();
    fireEvent.click(setupBtn);
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Set up Cloud Trace' })).toBeInTheDocument();
    });
    expect(screen.queryByText('Key metrics: Needs setup')).toBeNull();
  });

  it("says which extension it couldn't read, with Try again, instead of nothing needs attention", async () => {
    const unread: HubUnread[] = [{ source: 'fleetx', label: 'Fleet X', fleet: 'p/z/c/n', reason: 'its hook took longer than 20s.' }];
    const listAgents = vi.fn(async () => ({ schema: 'agents-list/v1' as const, rows: [], unread }));
    renderHomeWithHub([], {}, { listAgents });

    expect(await screen.findByText('Couldn’t read Fleet X: its hook took longer than 20s.')).toBeTruthy();
    expect(document.getElementById('acc-home-attention-empty')).toBeNull();
    const asked = listAgents.mock.calls.length;
    fireEvent.click(document.getElementById('acc-home-attention-unread-retry')!);
    await waitFor(() => expect(listAgents.mock.calls.length).toBeGreaterThan(asked));
  });

  it('omits Needs attention on Home (sidelined under _internal/attention/) even when open signals exist', async () => {
    const signals: SignalRecord[] = [
      {
        id: 'sig-1',
        agent: 'support_agent',
        category: 'deploy',
        kind: 'deploy.stalled',
        severity: 'critical',
        title: 'Rollout stalled in prod',
        reason: 'Revision failed readiness check',
        evidence: { detail: 'Revision failed readiness check' },
        source: 'deploy',
        links: { fix_route: '/agents/support_agent/deployments' },
        first_seen: '2026-11-23T10:00:00Z',
        last_seen: '2026-11-23T10:00:00Z',
        state: 'open',
        admitted_to_attention: true,
      },
    ];

    renderHomeWithHub(
      [localRow('gear_advisor'), deployedRow('support_agent', 'prod')],
      {},
      {
        listSignals: async () => ({ schema: 'signals/v1', signals, sources: [], notes: [] }),
      },
    );

    await waitFor(() => expect(document.getElementById('acc-home-all-table')).toBeTruthy());
    expect(document.getElementById('acc-home-attention')).toBeNull();
    expect(document.getElementById('acc-attention-table')).toBeNull();
  });
});

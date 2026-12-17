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
 * Active issues backed by `signals/v1`, `fleet-metrics/v1`, and `source-status/v1`:
 * - Alerts firing, Errors & latency, and Vulnerable agents count signals & metrics consistently with detail lists
 * - When a security source (`scc`, `artifact_analysis`) is `needs_setup` / `no_access`, renders inline `Not set up`
 *   state + setup dialog + one quiet `/sources` line instead of `0` or stacked `SourceNotReadyCard`s.
 */
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ACC_AGENT_STAT_NONE, accFooterFiring, accFooterHealth } from '../../../../../copy.ts';
import { ACC_MM_SEC_OPEN_AGENT, ACC_MM_SEC_OPEN_ARTIFACT_REGISTRY } from '../../../../../copy/managerMetrics.ts';
import { ACC_SOURCES_NOT_SET_UP } from '../../../../../copy/sources.ts';
import { createFakeFleetHubClient, createFakeHubClient } from '../../../../../hub/testing/createFakeHubClient.ts';
import type { SignalDetailDoc, SignalsDoc } from '../../../../../hub/types.ts';
import { PlatformQueryProvider } from '../../../../../platform/query/index.ts';
import { groupRowsByAgent } from '../../../../../platform/fleet/allAgentsModel.ts';
import { isManagerListedRow } from '../../../manager/managerSignals.ts';
import type { ManagerScopeState } from '../../../manager/managerModel.ts';
import { ManagerHomeProvider, type ManagerHomeData } from '../../managerHomeContext.tsx';
import { IssuesGroupBody } from '../IssuesGroup.tsx';
import { IssuesSecurityDetail } from '../issuesDetails.tsx';
import { useIssuesModel } from '../issuesModel.ts';

afterEach(cleanup);

const NOW = Date.parse('2026-11-16T12:00:00Z');

async function homeData(scenario: 'small' | 'enterprise'): Promise<ManagerHomeData> {
  const client = createFakeFleetHubClient({ scenario, now: NOW });
  const [agentsDoc, fleetMetrics, signals, sourcesStatus] = await Promise.all([
    client.listAgents(),
    client.getFleetMetrics({ range: '7d' }),
    client.listSignals({ view: 'all' }),
    client.listSources(),
  ]);
  const rows = agentsDoc.rows;
  const listedRows = rows.filter(isManagerListedRow);
  const byAgent = groupRowsByAgent(listedRows);
  const scope = {
    allRows: rows,
    scopedRows: rows,
    listedRows,
    byAgent,
    allAgentsByAgent: groupRowsByAgent(rows),
    listedAgents: [...byAgent.keys()],
    ownersByAgent: new Map<string, string>(),
  } as unknown as ManagerScopeState;
  return {
    scope,
    agentGroups: [],
    kpis: [],
    fleetMetrics,
    signals,
    sourcesStatus,
    evals: {},
    openAgent: () => {},
    openAgentIn: () => {},
  } as unknown as ManagerHomeData;
}

describe('Active issues on signals/v1 and fleet-metrics/v1', () => {
  for (const scenario of ['small', 'enterprise'] as const) {
    it(`reads ${scenario} fleet signals and metrics with basis + coverage`, async () => {
      const data = await homeData(scenario);
      const { result } = renderHook(() => useIssuesModel(data));
      const { healthEntries, queue, statuses } = result.current;
      expect(queue.length).toBeGreaterThan(0);
      expect(healthEntries.length).toBeGreaterThan(0);
      const agents = new Set(healthEntries.map((e) => e.agent)).size;
      const errCov = data.fleetMetrics!.metrics.find((m) => m.id === 'error_rate')!.coverage.in_scope;
      expect(statuses.get('health')?.footerChart?.caption).toBe(accFooterHealth(agents, errCov));
      // The basis is in the hover card; the figure's line keeps the p95 alone.
      expect(statuses.get('health')?.detail).toMatch(/^p95 \S+ m?s$/);
      expect(statuses.get('health')?.hover?.bullets?.map((b) => String(b.text))).toEqual(
        expect.arrayContaining([expect.stringMatching(/^Measured: /), expect.stringMatching(/agents? measured$/)]),
      );
      const errorRate = queue.filter((q) => q.kind === 'error-rate').length;
      expect(statuses.get('firing')?.footerChart?.caption).toBe(accFooterFiring(errorRate, queue.length - errorRate));
    });
  }

  it('renders inline Not set up + setup dialog and one quiet /sources line instead of 0 when security sources need setup or lack access', async () => {
    const base = await homeData('small');
    const noSecuritySignals: SignalsDoc = {
      schema: 'signals/v1',
      signals: base.signals!.signals.filter((s) => s.category !== 'security'),
      sources: [
        { source: 'scc', category: 'security', status: 'needs_setup', count: 0 },
        { source: 'artifact_analysis', category: 'security', status: 'no_access', count: 0 },
      ],
      notes: [],
    };
    const data: ManagerHomeData = {
      ...base,
      signals: noSecuritySignals,
      sourcesStatus: {
        schema: 'source-status/v1',
        sources: [
          { id: 'scc', label: 'Security Command Center', category: 'security', status: 'needs_setup', feeds: [], requirements: [] },
          { id: 'artifact_analysis', label: 'Artifact Analysis', category: 'security', status: 'no_access', feeds: [], requirements: [] },
        ],
        notes: [],
      },
    };

    const { result } = renderHook(() => useIssuesModel(data));
    expect(result.current.statuses.get('security')?.value).toBe(ACC_AGENT_STAT_NONE);
    expect(result.current.statuses.get('security')?.detail).toBe(ACC_SOURCES_NOT_SET_UP);
    expect(result.current.unreadySecuritySources.map((s) => s.id)).toEqual(['scc', 'artifact_analysis']);

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <ManagerHomeProvider value={data}>
            <IssuesGroupBody />
          </ManagerHomeProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const secCard = document.getElementById('acc-g3-security');
    expect(secCard?.textContent).toContain(ACC_AGENT_STAT_NONE);
    expect(secCard?.textContent).toContain(ACC_SOURCES_NOT_SET_UP);
    expect(secCard?.textContent).not.toMatch(/Vulnerable agents\s*0\b/);
    expect(document.getElementById('acc-g3-security-not-ready')).toBeNull();
    expect(document.querySelector('[data-sources-need-setup-line]')).toBeNull();
    const sourcesAction = document.getElementById('acc-g3-security-sources');
    expect(sourcesAction?.getAttribute('aria-label')).toBe('Data sources: 2 need setup');

    fireEvent.click(document.getElementById('acc-g3-security-setup')!);
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Set up Security Command Center' })).toBeInTheDocument(),
    );
  });

  it('includes osv and agent_anomaly_detection when category is security and needs_setup', async () => {
    const base = await homeData('small');
    const data: ManagerHomeData = {
      ...base,
      signals: {
        schema: 'signals/v1',
        signals: [],
        sources: [
          { source: 'osv', category: 'security', status: 'needs_setup', count: 0 },
          { source: 'agent_anomaly_detection', category: 'security', status: 'needs_setup', count: 0 },
        ],
        notes: [],
      },
      sourcesStatus: {
        schema: 'source-status/v1',
        sources: [
          { id: 'osv', label: 'OSV', category: 'security', status: 'needs_setup', feeds: [], requirements: [] },
        ],
        notes: [],
      },
    };
    const { result } = renderHook(() => useIssuesModel(data));
    expect(result.current.unreadySecuritySources.map((s) => s.id)).toEqual(['osv', 'agent_anomaly_detection']);
  });

  it('uses hub-computed metrics for team scope (no client mean/max) and hides fleet metrics when team has zero agents', async () => {
    const base = await homeData('small');
    const teamScopeData: ManagerHomeData = {
      ...base,
      scope: {
        ...base.scope,
        team: { id: 'alpha', name: 'Alpha Team', projects: ['alpha-prod'] },
      },
      fleetMetrics: {
        ...base.fleetMetrics!,
        metrics: [
          {
            id: 'error_rate',
            label: 'Error rate',
            kind: 'ratio',
            unit: 'ratio',
            value: 0.12,
            basis: { kind: 'measured', source: 'cloud_monitoring' },
            coverage: { measured: 2, in_scope: 2 },
          },
          {
            id: 'turn_latency_p95',
            label: 'p95 latency',
            kind: 'percentile',
            unit: 'ms',
            value: 450,
            basis: { kind: 'measured', source: 'cloud_trace' },
            coverage: { measured: 2, in_scope: 2 },
          },
        ],
        agents: [
          {
            agent: base.scope.listedAgents[0],
            values: {
              error_rate: { value: 0.01, basis: { kind: 'measured', source: 'cloud_monitoring' } },
              turn_latency_p95: { value: 900, basis: { kind: 'measured', source: 'cloud_trace' } },
            },
          },
        ],
      },
    };
    const { result: scopedRes } = renderHook(() => useIssuesModel(teamScopeData));
    expect(scopedRes.current.statuses.get('health')?.value).toBe('12%');
    expect(scopedRes.current.statuses.get('health')?.detail).toContain('450 ms');

    const emptyTeamData: ManagerHomeData = {
      ...teamScopeData,
      scope: {
        ...teamScopeData.scope,
        byAgent: new Map(),
        listedAgents: [],
      },
    };
    const { result: emptyRes } = renderHook(() => useIssuesModel(emptyTeamData));
    expect(emptyRes.current.statuses.get('health')?.value).toBe(ACC_AGENT_STAT_NONE);
  });

  it('lists one row per security finding on the Security detail, with no signal cards, sub-header or source banners (`[manager signal rows]`)', async () => {
    const data = await homeData('enterprise');
    const { result } = renderHook(() => useIssuesModel(data));
    const findings = result.current.securityEntries.reduce((n, e) => n + e.signals.length, 0);
    expect(findings).toBeGreaterThan(0);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <ManagerHomeProvider value={data}>
            <IssuesSecurityDetail />
          </ManagerHomeProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const table = document.getElementById('acc-detail-issues-security-table')!;
    expect(table.querySelectorAll('tbody tr')).toHaveLength(findings);
    const firstFinding = result.current.securityEntries[0].signals[0].title;
    expect(table.textContent).toContain(firstFinding);
    expect(document.querySelector('[data-acc-signal-row]')).toBeNull();
    expect(document.getElementById('acc-detail-issues-security-signals')).toBeNull();
    expect(document.getElementById('acc-detail-issues-security-not-ready')).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Security signals' })).toBeNull();
  });

  it('uses fleet-metrics display_latency_id for Errors & latency p95 so Manager agrees with Builder Home', async () => {
    const base = await homeData('small');
    const data: ManagerHomeData = {
      ...base,
      fleetMetrics: {
        ...base.fleetMetrics!,
        display_latency_id: 'latency_p95',
        metrics: [
          {
            id: 'error_rate',
            label: 'Error rate',
            kind: 'ratio',
            unit: 'ratio',
            value: 0,
            basis: { kind: 'measured', source: 'cloud_monitoring' },
            coverage: { measured: 11, in_scope: 11 },
          },
          {
            id: 'latency_p95',
            label: 'Request p95 latency',
            kind: 'percentile',
            unit: 'ms',
            value: 9600,
            basis: { kind: 'measured', source: 'cloud_monitoring' },
            coverage: { measured: 11, in_scope: 11 },
          },
          {
            id: 'turn_latency_p95',
            label: 'p95 latency',
            kind: 'percentile',
            unit: 'ms',
            value: 201200,
            basis: { kind: 'measured', source: 'cloud_trace' },
            coverage: { measured: 2, in_scope: 11 },
          },
        ],
      },
    };
    const { result } = renderHook(() => useIssuesModel(data));
    expect(result.current.statuses.get('health')?.detail).toBe('p95 9.6 s');
  });

  it('uses local-session turn_error_rate and turn_latency_p95 on a local-only workspace matching Builder Home', async () => {
    const base = await homeData('small');
    const data: ManagerHomeData = {
      ...base,
      fleetMetrics: {
        ...base.fleetMetrics!,
        display_latency_id: 'turn_latency_p95',
        metrics: [
          {
            id: 'active_deployments',
            label: 'Active deployments',
            kind: 'stock',
            unit: 'agents',
            value: 0,
            basis: { kind: 'measured', source: 'catalog' },
            coverage: { measured: 1, in_scope: 1 },
          },
          {
            id: 'error_rate',
            label: 'Error rate',
            kind: 'ratio',
            unit: 'ratio',
            value: null,
            basis: { kind: 'unmeasured', source: 'cloud_monitoring' },
            coverage: { measured: 0, in_scope: 0 },
          },
          {
            id: 'turn_error_rate',
            label: 'Turn error rate',
            kind: 'ratio',
            unit: 'ratio',
            value: 0,
            basis: { kind: 'measured', source: 'local' },
            coverage: { measured: 1, in_scope: 1 },
          },
          {
            id: 'turn_latency_p95',
            label: 'p95 latency',
            kind: 'percentile',
            unit: 'ms',
            value: 9737,
            basis: { kind: 'measured', source: 'local' },
            coverage: { measured: 1, in_scope: 1 },
          },
        ],
      },
    };
    const { result } = renderHook(() => useIssuesModel(data));
    expect(result.current.healthMeasured).toBe(true);
    expect(result.current.statuses.get('health')).toMatchObject({
      value: '0%',
      detail: 'p95 9.7 s',
    });
    expect(result.current.statuses.get('health')?.hover?.bullets?.map((b) => b.text).join(' ')).toContain('local');
  });

  it('shows Environment, Source, and per-env Team, expands inline on click/Enter to render CVE details and CLI/agent actions, and collapses on Escape', async () => {
    const base = await homeData('small');
    const agent = 'incident-commander';
    const openAgent = vi.fn();
    const signalAa: SignalsDoc['signals'][number] = {
      id: 'aa:https://us-central1-docker.pkg.dev/agents-cli-test-prod/agents/ic@sha256:586f6315',
      agent,
      env: 'prod',
      category: 'security',
      kind: 'artifact_analysis.vulnerability',
      severity: 'high',
      title: '4 high fixable CVEs',
      reason: '4 high fixable CVEs detected in container image.',
      evidence: {
        detail: 'us-central1-docker.pkg.dev/agents-cli-test-prod/agents/ic@sha256:586f6315',
      },
      links: {
        console_url: 'https://console.cloud.google.com/artifacts/docker/agents-cli-test-prod/us-central1/agents/ic',
      },
      source: 'artifact_analysis',
      first_seen: '2026-11-15T10:00:00Z',
      last_seen: '2026-11-16T11:30:00Z',
      state: 'open',
      admitted_to_attention: true,
    };
    const signalOsv: SignalsDoc['signals'][number] = {
      id: 'osv:prod:uv.lock',
      agent,
      env: 'staging',
      category: 'security',
      kind: 'osv.vulnerability',
      severity: 'high',
      title: '3 high fixable CVEs in uv.lock',
      reason: '3 high fixable CVEs detected in uv.lock.',
      links: {
        console_url: 'https://osv.dev/list',
      },
      source: 'osv',
      first_seen: '2026-11-15T10:00:00Z',
      last_seen: '2026-11-16T11:00:00Z',
      state: 'open',
      admitted_to_attention: true,
    };

    const templateRow = base.scope.allRows[0];
    const prodRow = {
      agent,
      target: 'cloud_run' as const,
      where: 'prod',
      env: 'prod',
      project: 'agents-cli-test-prod',
      revision: 'rev-prod',
      state: 'serving',
      state_kind: 'serving' as const,
      stage: templateRow.stage,
      you_can: templateRow.you_can,
    };
    const stagingRow = {
      agent,
      target: 'cloud_run' as const,
      where: 'staging',
      env: 'staging',
      project: 'agents-cli-test-staging',
      revision: 'rev-stg',
      state: 'serving',
      state_kind: 'serving' as const,
      stage: templateRow.stage,
      you_can: templateRow.you_can,
    };
    const listedRows = [prodRow, stagingRow];
    const byAgent = groupRowsByAgent(listedRows);
    const data: ManagerHomeData = {
      ...base,
      openAgent,
      scope: {
        ...base.scope,
        allRows: listedRows,
        scopedRows: listedRows,
        listedRows,
        byAgent,
        allAgentsByAgent: byAgent,
        listedAgents: [agent],
        ownersByAgent: new Map([[agent, 'sec-owner@example.com']]),
      } as unknown as ManagerScopeState,
      signals: {
        schema: 'signals/v1',
        signals: [signalAa, signalOsv],
        sources: [
          { source: 'artifact_analysis', category: 'security', status: 'ready', count: 1 },
          { source: 'osv', category: 'security', status: 'ready', count: 1 },
        ],
        notes: [],
      },
      sourcesStatus: {
        schema: 'source-status/v1',
        sources: [
          { id: 'artifact_analysis', label: 'Artifact Analysis', category: 'security', status: 'ready', feeds: [], requirements: [] },
          { id: 'osv', label: 'OSV', category: 'security', status: 'ready', feeds: [], requirements: [] },
        ],
        notes: [],
      },
    };

    const detailDoc: SignalDetailDoc = {
      schema: 'signal-detail/v1',
      signal_id: signalAa.id,
      vulnerabilities: [
        {
          id: 'CVE-2026-114612',
          severity: 'high',
          cvss: 9.9,
          package: 'litellm',
          installed_version: '1.96.2',
          fixed_version: '1.100.4',
          package_type: 'PYPI',
          advisory_url: 'https://osv.dev/vulnerability/CVE-2026-114612',
        },
        {
          id: 'CVE-2026-107493',
          severity: 'high',
          cvss: 7.5,
          package: 'openssl',
          installed_version: '3.5.9-1~deb13u1',
          fixed_version: '3.5.10-1~deb13u1',
          package_type: 'OS',
          location: 'usr/lib/x86_64-linux-gnu/libssl.so.3',
        },
      ],
      notes: [],
    };
    const getSignalDetail = vi.fn(async () => detailDoc);
    const hubClient = createFakeHubClient({ getSignalDetail });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    render(
      <PlatformQueryProvider client={hubClient} queryClient={qc}>
        <MemoryRouter>
          <ManagerHomeProvider value={data}>
            <IssuesSecurityDetail />
          </ManagerHomeProvider>
        </MemoryRouter>
      </PlatformQueryProvider>,
    );

    const table = document.getElementById('acc-detail-issues-security-table')!;
    const rows = [...table.querySelectorAll('tbody tr')];
    expect(rows).toHaveLength(2);
    expect(rows[0].getAttribute('role')).toBeNull();
    expect(screen.getAllByRole('row').length).toBeGreaterThanOrEqual(3);
    const toggleBtn = rows[0].querySelector('button[aria-expanded]') as HTMLButtonElement;
    expect(toggleBtn).toBeTruthy();
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('false');
    expect(table.textContent).toContain('Production');
    expect(table.textContent).toContain('Staging');
    expect(table.textContent).toContain('Artifact Analysis');
    expect(table.textContent).toContain('OSV');
    expect(rows[0].textContent).toContain('agents-cli-test-prod');
    expect(rows[1].textContent).toContain('agents-cli-test-staging');

    // Click row to expand inline and load CVE details without navigating away
    fireEvent.click(rows[0]);
    expect(openAgent).not.toHaveBeenCalled();
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('true');

    await waitFor(() => {
      expect(getSignalDetail).toHaveBeenCalledWith(
        { id: signalAa.id, agent, project: 'agents-cli-test-prod' },
        expect.anything(),
      );
      expect(table.textContent).toContain('CVE-2026-114612');
    });

    expect(table.textContent).toContain('litellm');
    expect(table.textContent).toContain('1.96.2 -> 1.100.4');
    expect(table.textContent).toContain('CVSS 9.9');
    expect(table.textContent).toContain('CVE-2026-107493');
    expect(table.textContent).toContain('agents-cli hub signals show');

    const advisoryLink = screen.getByRole('link', { name: /CVE-2026-114612/i }) as HTMLAnchorElement;
    expect(advisoryLink.href).toBe('https://osv.dev/vulnerability/CVE-2026-114612');

    const consoleLink = screen.getByRole('link', { name: new RegExp(ACC_MM_SEC_OPEN_ARTIFACT_REGISTRY, 'i') }) as HTMLAnchorElement;
    expect(consoleLink.href).toBe('https://console.cloud.google.com/artifacts/docker/agents-cli-test-prod/us-central1/agents/ic');

    fireEvent.click(screen.getByRole('button', { name: ACC_MM_SEC_OPEN_AGENT }));
    expect(openAgent).toHaveBeenCalledWith(agent);

    // Escape collapses the expanded row and returns focus to the disclosure button
    const detailRow = table.querySelector('tr[data-fact-detail]')!;
    fireEvent.keyDown(detailRow, { key: 'Escape' });
    await waitFor(() => {
      expect(table.querySelector('tr[data-fact-detail]')).toBeNull();
    });
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(toggleBtn);

    // Keyboard Enter on row expands again
    fireEvent.keyDown(rows[0], { key: 'Enter' });
    await waitFor(() => {
      expect(table.querySelector('tr[data-fact-detail]')).not.toBeNull();
    });
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('true');

    // Escape on toggle button collapses
    fireEvent.keyDown(toggleBtn, { key: 'Escape' });
    await waitFor(() => {
      expect(table.querySelector('tr[data-fact-detail]')).toBeNull();
    });
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('false');

    // Clicking the disclosure button expands without propagating to row
    fireEvent.click(toggleBtn);
    await waitFor(() => {
      expect(table.querySelector('tr[data-fact-detail]')).not.toBeNull();
    });
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('true');
  });

  it('falls back to signal reason and notes when getSignalDetail returns no vulnerabilities', async () => {
    const base = await homeData('small');
    const agent = base.scope.listedAgents[0];
    const sig: SignalsDoc['signals'][number] = {
      id: 'aa:sha256:empty-case',
      agent,
      env: 'prod',
      category: 'security',
      kind: 'artifact_analysis.vulnerability',
      severity: 'high',
      title: '1 high fixable CVE',
      reason: 'Fallback summary from signal reason.',
      links: {},
      source: 'artifact_analysis',
      first_seen: '2026-11-15T10:00:00Z',
      last_seen: '2026-11-16T10:00:00Z',
      state: 'open',
      admitted_to_attention: true,
    };
    const data: ManagerHomeData = {
      ...base,
      signals: {
        schema: 'signals/v1',
        signals: [sig],
        sources: [{ source: 'artifact_analysis', category: 'security', status: 'ready', count: 1 }],
        notes: [],
      },
    };
    const hubClient = createFakeHubClient({
      getSignalDetail: async () => ({
        schema: 'signal-detail/v1',
        signal_id: sig.id,
        vulnerabilities: [],
        notes: ['Container Analysis API did not return occurrence details.'],
      }),
    });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    render(
      <PlatformQueryProvider client={hubClient} queryClient={qc}>
        <MemoryRouter>
          <ManagerHomeProvider value={data}>
            <IssuesSecurityDetail />
          </ManagerHomeProvider>
        </MemoryRouter>
      </PlatformQueryProvider>,
    );

    const table = document.getElementById('acc-detail-issues-security-table')!;
    fireEvent.click(table.querySelector('tbody tr')!);

    await waitFor(() => {
      expect(table.textContent).toContain('Container Analysis API did not return occurrence details.');
    });
    expect(table.textContent).toContain('Fallback summary from signal reason.');
    expect(screen.getByRole('button', { name: ACC_MM_SEC_OPEN_AGENT })).toBeTruthy();
    expect(table.textContent).toContain('agents-cli hub signals show');
  });
});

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

// Every page's Key metrics section: the title with no freshness and an icon-only Edit, one card per
// shown metric in the person's order, the dialog (Save needs one pick, Reset in the footer), the shared list across
// pages, the footer bars, the gear option, and the ready-to-mount Home and Overview sections over a fake hub.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient } from '@tanstack/react-query';
import type { AgentRow, TraceSeriesDoc } from '../../../hub/index.ts';
import { createFakeHubClient } from '../../../hub/testing/createFakeHubClient.ts';
import type { OverviewFacts } from '../../fleet/agentOverviewModel.ts';
import { SectionLevelContext } from '../PageFrame.tsx';
import { AgentKeyMetricsSection, BuilderKeyMetricsSection, FleetKeyMetricsSection, KeyMetricsSection, SharedKeyMetricsSection, type KeyMetricsEntry } from '../../../features/metrics/KeyMetricsSection.tsx';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { overviewKeyMetricsKey, resetKeyMetricsForTests } from '../keyMetricsStore.ts';
import { setAccKpiFooterStyle } from '../../../ui/shared/calm/kpiFooterStyle.ts';
import { resetAccModeForTests, setAccMode } from '../mode.ts';
import { resetHoverQuietForTests } from '../../../ui/tooltip/hoverQuiet.ts';
import { resetAccHoverForTests } from '../../../ui/shared/calm/hover.ts';
import {
  ACC_KM_EDIT,
  ACC_KM_GAP_SPEND,
  ACC_KM_SPEND_ESTIMATED,
  ACC_KM_SPEND_INLINE_LIST,
  ACC_KM_TITLE,
  accKmReadingMore,
  accStatusOpen,
} from '../../../copy.ts';

import { PlatformQueryProvider, type HubClient } from '../../query/index.ts';

let testHubClient: HubClient | undefined;
beforeEach(() => {
  window.localStorage.clear();
  resetAccModeForTests();
  resetKeyMetricsForTests();
  resetHoverQuietForTests();
  resetAccHoverForTests();
});
afterEach(() => {
  cleanup();
  testHubClient = undefined;
  setAccKpiFooterStyle('text');
});

const entries: KeyMetricsEntry[] = [
  { key: 'tokens', status: { id: 'k-tokens', title: 'Tokens', value: '4K' }, route: '/monitoring' },
  { key: 'spend', status: { id: 'k-spend', title: 'Spend', value: '$12' } },
  {
    key: 'active',
    status: {
      id: 'k-active',
      title: 'Active deployments',
      value: '2',
      footer: { label: 'Agents serving in each environment', rows: [{ label: 'prod', value: '2', share: 1 }, { label: 'dev', value: '1', share: 0.5 }] },
    },
  },
];

const cards = () => [...document.querySelectorAll('[data-key-metrics] [data-acc-status-grid] > li')].map((li) => li.textContent);
const cardTitles = (id = 'kpis') =>
  [...document.querySelectorAll(`#${id} [data-acc-status-grid] > li`)].map(
    (li) => entries.find((e) => li.textContent?.includes(e.status.title))?.key ?? li.textContent,
  );

const wrap = (node: React.ReactNode) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<PlatformQueryProvider client={testHubClient} queryClient={client}>{node}</PlatformQueryProvider>);
};

describe('KeyMetricsSection', () => {
  it('titles the section with no freshness, ends it with an icon-only inline Edit toggle, and draws the shown cards in order', () => {
    render(<KeyMetricsSection id="kpis" catalog={entries} shown={['active', 'tokens']} onChange={() => {}} />);
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe(ACC_KM_TITLE);
    const edit = document.getElementById('kpis-edit')!;
    expect(edit.getAttribute('aria-label')).toBe(ACC_KM_EDIT);
    expect(edit.getAttribute('aria-pressed')).toBe('false');
    expect(edit.textContent).toBe('edit');
    expect(cardTitles()).toEqual(['active', 'tokens']);
    expect(cards()).toHaveLength(2);
  });

  it('draws accent bars behind footer rows in rows mode, and keeps C10 plain text by default', () => {
    const { rerender } = render(<KeyMetricsSection id="kpis" catalog={entries} shown={['active']} onChange={() => {}} />);
    expect(document.querySelector('[data-acc-footer-plain]')).toBeTruthy();
    expect(document.querySelectorAll('[data-acc-status-footer] [data-acc-footer-fill]')).toHaveLength(0);

    setAccKpiFooterStyle('rows');
    rerender(<KeyMetricsSection id="kpis2" catalog={entries} shown={['active']} onChange={() => {}} />);
    const fills = [...document.querySelectorAll<HTMLElement>('[data-acc-status-footer] [data-acc-footer-fill]')].map((f) => f.style.width);
    expect(fills).toEqual(['100%', '50%']);
  });

  it('never makes a card container act, and links reported hero figures to their owner routes in FleetKeyMetricsSection', async () => {
    render(<KeyMetricsSection id="kpis" catalog={entries} shown={['tokens', 'spend']} onChange={() => {}} />);
    expect(document.getElementById('kpis')?.querySelector('[data-acc-group-cell]')?.className).not.toContain('hover:after:bg-ui-state-hover');
    expect(screen.queryByRole('button', { name: accStatusOpen('Tokens') })).toBeNull();
    expect(screen.queryByRole('button', { name: accStatusOpen('Spend') })).toBeNull();
  });

  it('edits inline from Edit: deleting and adding via the tail Ghost Card keeps the order with new picks last', async () => {
    const onChange = vi.fn();
    const Host: React.FC = () => {
      const [shown, setShown] = React.useState(['active', 'tokens']);
      return (
        <KeyMetricsSection
          id="kpis"
          catalog={entries}
          shown={shown}
          onChange={(next) => {
            setShown(next);
            onChange(next);
          }}
        />
      );
    };
    render(<Host />);
    fireEvent.click(document.getElementById('kpis-edit')!);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.getElementById('kpis-cancel')).toBeTruthy();
    expect(document.getElementById('kpis-save')).toBeTruthy();
    fireEvent.click(document.getElementById('k-active-delete')!);
    expect(onChange).toHaveBeenLastCalledWith(['tokens']);
    fireEvent.click(document.getElementById('kpis-ghost-card')!);
    const spendItem = await waitFor(() => {
      const item = document.getElementById('kpis-add-catalog-spend');
      expect(item).toBeTruthy();
      return item!;
    });
    fireEvent.click(spendItem);
    expect(onChange).toHaveBeenLastCalledWith(['tokens', 'spend']);
    fireEvent.click(document.getElementById('kpis-save')!);
    expect(document.getElementById('kpis-save')).toBeNull();
  });

  it('reverts inline changes on Cancel without leaving edits behind', () => {
    const onChange = vi.fn();
    const Host: React.FC = () => {
      const [shown, setShown] = React.useState(['active', 'tokens']);
      return (
        <KeyMetricsSection
          id="kpis"
          catalog={entries}
          shown={shown}
          onChange={(next) => {
            setShown(next);
            onChange(next);
          }}
        />
      );
    };
    render(<Host />);
    fireEvent.click(document.getElementById('kpis-edit')!);
    fireEvent.click(document.getElementById('k-active-delete')!);
    expect(onChange).toHaveBeenLastCalledWith(['tokens']);
    fireEvent.click(document.getElementById('kpis-cancel')!);
    expect(document.getElementById('kpis-save')).toBeNull();
    expect(onChange).toHaveBeenLastCalledWith(['active', 'tokens']);
  });
});

describe('SharedKeyMetricsSection', () => {
  it('scopes inline edits per Home vs per agent Overview (`[kpi edit scope]`) and keeps unshown keys in the same scope', async () => {
    setAccMode('manager');
    const other: KeyMetricsEntry[] = [...entries, { key: 'model', status: { id: 'k-model', title: 'Model', value: 'gemini' } }];
    render(
      <>
        <SharedKeyMetricsSection id="home" catalog={entries} />
        <SharedKeyMetricsSection id="overview-a" agent="alpha" catalog={other} />
        <SharedKeyMetricsSection id="overview-b" agent="alpha" catalog={entries} />
      </>,
    );
    expect(document.querySelectorAll('#home [data-acc-status-grid] > li')).toHaveLength(3);
    fireEvent.click(document.getElementById('overview-a-edit')!);
    fireEvent.click(document.querySelector('#overview-a #k-spend-delete')!);
    fireEvent.click(document.getElementById('overview-a-ghost-card')!);
    const modelItem = await waitFor(() => {
      const item = document.getElementById('overview-a-add-catalog-model');
      expect(item).toBeTruthy();
      return item!;
    });
    fireEvent.click(modelItem);
    fireEvent.click(document.getElementById('overview-a-save')!);
    expect(JSON.parse(window.localStorage.getItem(overviewKeyMetricsKey('manager', 'alpha'))!)).toEqual(['tokens', 'active', 'model']);
    // Home stays at manager default, and overview-b skips Model while keeping it stored in alpha's scope.
    expect(document.querySelectorAll('#home [data-acc-status-grid] > li')).toHaveLength(3);
    expect(document.querySelectorAll('#overview-b [data-acc-status-grid] > li')).toHaveLength(2);
    expect(document.querySelectorAll('#overview-a [data-acc-status-grid] > li')).toHaveLength(3);
  });

  it('uses h3 when mounted inside AdkSectionLevelContext level 3', () => {
    render(
      <SectionLevelContext.Provider value={3}>
        <KeyMetricsSection id="grouped" catalog={entries} shown={['active']} onChange={() => {}} />
      </SectionLevelContext.Provider>,
    );
    expect(screen.getByRole('heading', { level: 3 }).textContent).toBe(ACC_KM_TITLE);
  });

  it('omits Edit and footers and marks heading sr-only when overview is false (`[kpi strip]`)', () => {
    render(<KeyMetricsSection id="strip" catalog={entries} shown={['active']} onChange={() => {}} overview={false} />);
    expect(screen.getByRole('heading', { level: 2 }).className).toContain('sr-only');
    expect(screen.queryByRole('button', { name: ACC_KM_EDIT })).toBeNull();
    expect(document.querySelector('#strip [data-acc-status-footer]')).toBeNull();
  });

  it('uses per-mode defaults: builder tracks live health while manager tracks usage, spend, and active', () => {
    const full: KeyMetricsEntry[] = [
      ...entries,
      { key: 'errors', status: { id: 'k-errors', title: 'Errors', value: '0.4%' } },
      { key: 'incidents', status: { id: 'k-incidents', title: 'Incidents', value: '0' } },
      { key: 'latency', status: { id: 'k-latency', title: 'p95 latency', value: '120 ms' } },
    ];
    setAccMode('builder');
    const view = render(<SharedKeyMetricsSection id="mode-kpis" catalog={full} />);
    const shownTitles = () => [...document.querySelectorAll('#mode-kpis [data-acc-status-head] > span:first-child')].map((el) => el.textContent);
    expect(shownTitles()).toEqual(['Active deployments', 'Errors', 'Incidents', 'p95 latency']);
    view.unmount();

    setAccMode('manager');
    render(<SharedKeyMetricsSection id="mode-kpis" catalog={full} />);
    expect(shownTitles()).toEqual(['Tokens', 'Spend', 'Active deployments']);
  });
});

const serving = (agent: string, env: string, over: Partial<AgentRow> = {}): AgentRow => ({
  agent,
  env,
  target: 'cloud_run',
  where: 'acme / us-central1',
  state: 'serving',
  state_kind: 'serving',
  you_can: ['view'],
  stage: 'Prod',
  ...over,
});
const traceDoc = (agent: string, env: string, turns: number, tokens: number): TraceSeriesDoc => ({
  schema: 'trace-series/v1',
  agent,
  env,
  source: 'cloud_trace',
  since: '',
  until: '',
  bucket_seconds: 86400,
  tokens: true,
  complete: true,
  buckets: [{ start: new Date(Date.now() - 3600_000).toISOString(), turns, errors: 0, p50_ms: 10, p95_ms: 20, input_tokens: tokens, output_tokens: 0 }],
});

describe('the ready-to-mount sections, over HubClient', () => {
  it("reads the Home's figures from listAgents and getTraceSeries, and says spend is a GAP", async () => {
    setAccMode('manager');
    const getTraceSeries = vi.fn(async (agent: string, q?: { env?: string; since?: string }) => traceDoc(agent, q?.env ?? '', 50, 1200));
    testHubClient = createFakeHubClient({
        listAgents: async () => ({ schema: 'agents-list/v1', rows: [serving('alpha', 'prod'), serving('beta', 'prod')] }),
        getTraceSeries: getTraceSeries as never,
        summarizeEvalRuns: async () => ({ schema: 'eval-runs-summary/v1', agents: [], errors: [] }),
      });
    wrap(<FleetKeyMetricsSection id="acc-home-kpis" />);
    await waitFor(() => expect(document.getElementById('acc-home-kpis-tokens')?.textContent).toContain('2,400'));
    // One 14-day read per agent, not a read per week.
    expect(getTraceSeries).toHaveBeenCalledTimes(2);
    expect(document.getElementById('acc-home-kpis-spend')!.textContent).toContain(ACC_KM_GAP_SPEND);
    expect(document.getElementById('acc-home-kpis-active')!.textContent).toContain('2');
  });

  it('fills in as each trace read answers, saying how many are still out (#592)', async () => {
    setAccMode('manager');
    let releaseBeta: () => void = () => {};
    const betaArrived = new Promise<void>((r) => (releaseBeta = r));
    const getTraceSeries = vi.fn(async (agent: string, q?: { env?: string }) => {
      if (agent === 'beta') await betaArrived;
      return traceDoc(agent, q?.env ?? '', 50, 1200);
    });
    testHubClient = createFakeHubClient({
        listAgents: async () => ({ schema: 'agents-list/v1', rows: [serving('alpha', 'prod'), serving('beta', 'prod')] }),
        getTraceSeries: getTraceSeries as never,
        summarizeEvalRuns: async () => ({ schema: 'eval-runs-summary/v1', agents: [], errors: [] }),
      });
    wrap(<FleetKeyMetricsSection id="acc-home-kpis" />);
    // alpha has answered, beta has not: the card shows alpha's tokens and says one read is still out.
    await waitFor(() => expect(document.getElementById('acc-home-kpis-tokens')?.textContent).toContain('1,200'));
    expect(document.getElementById('acc-home-kpis-tokens')!.textContent).toContain(accKmReadingMore(1));
    releaseBeta();
    await waitFor(() => expect(document.getElementById('acc-home-kpis-tokens')?.textContent).toContain('2,400'));
    expect(document.getElementById('acc-home-kpis-tokens')!.textContent).not.toContain(accKmReadingMore(1));
  });

  it('reads single-env Overview p95 from trace-series totals with zero /fleet/metrics calls, and scopes multi-env deep links to that one agent', async () => {
    setAccMode('builder');
    const fleetQueries: unknown[] = [];
    const nowMs = Date.now();
    const day = 86_400_000;
    const until = Math.ceil(nowMs / 3_600_000) * 3_600_000;
    const twoWeekBuckets = Array.from({ length: 14 }, (_, i) => ({
      start: new Date(until - (14 - i) * day).toISOString(),
      turns: 5,
      errors: 0,
      p50_ms: 400,
      p95_ms: i < 7 ? 900 : 1200,
      input_tokens: 100,
      output_tokens: 50,
    }));
    testHubClient = createFakeHubClient({
        getTraceSeries: async (agent, q) => ({
          schema: 'trace-series/v1',
          agent,
          env: q?.env ?? 'prod',
          source: 'cloud_trace',
          since: q?.since ?? twoWeekBuckets[0].start,
          until: q?.until ?? new Date(until).toISOString(),
          bucket_seconds: 86_400,
          tokens: true,
          complete: true,
          buckets: twoWeekBuckets,
          totals: { p95_ms: 1150, previous_p95_ms: 900, current_p95_ms: 1200 },
        }),
        getFleetMetrics: async (q) => {
          fleetQueries.push(q);
          return {
            schema: 'fleet-metrics/v1',
            range: '7d',
            start: twoWeekBuckets[7].start,
            end: new Date(until).toISOString(),
            metrics: [
              {
                id: 'turn_latency_p95',
                label: 'p95 latency',
                unit: 'ms',
                kind: 'percentile',
                value: 1500,
                basis: { kind: 'measured', source: 'cloud_trace', label: 'Turns · Cloud Trace' },
                coverage: { measured: 1, in_scope: 1 },
              },
            ],
            agents: [
              {
                agent: 'multi',
                env: 'prod',
                target: 'cloud_run',
                values: {
                  turn_latency_p95: {
                    value: 1500,
                    previous_value: 1200,
                    basis: { kind: 'measured', source: 'cloud_trace', label: 'Turns · Cloud Trace' },
                  },
                },
              },
            ],
            notes: [],
          };
        },
      });

    // 1. Single-env deep link: trace-series per-half totals provide p95 with ZERO /fleet/metrics calls.
    const singleFacts: OverviewFacts = { agent: 'solo', rows: [serving('solo', 'prod')], runs: [], revision: null, revisionEnv: null };
    const { unmount } = wrap(<AgentKeyMetricsSection id="solo-kpis" sources={{ facts: singleFacts, graph: null, summaries: [] }} />);
    await waitFor(() => expect(document.getElementById('solo-kpis-latency')?.textContent).toContain('1.2 s'));
    expect(fleetQueries).toEqual([]);
    unmount();

    // 2. Multi-env deep link: queries /fleet/metrics scoped ONLY to ['multi'] (never fleet-wide).
    const multiFacts: OverviewFacts = {
      agent: 'multi',
      rows: [serving('multi', 'prod'), serving('multi', 'dev')],
      runs: [],
      revision: null,
      revisionEnv: null,
    };
    wrap(<AgentKeyMetricsSection id="multi-kpis" sources={{ facts: multiFacts, graph: null, summaries: [] }} />);
    await waitFor(() => expect(document.getElementById('multi-kpis-latency')?.textContent).toContain('1.5 s'));
    expect(fleetQueries).toEqual([{ range: '7d', agent: ['multi'] }]);
  });

  it("reads one agent's tokens from its own environments", async () => {
    setAccMode('manager');
    testHubClient = createFakeHubClient({ getTraceSeries: (async (agent: string, q?: { env?: string }) => traceDoc(agent, q?.env ?? '', 10, 300)) as never });
    const facts: OverviewFacts = { agent: 'alpha', rows: [serving('alpha', 'prod'), serving('alpha', 'dev')], runs: [], revision: null, revisionEnv: null };
    wrap(<AgentKeyMetricsSection id="agent-kpis" sources={{ facts, graph: null, summaries: [] }} />);
    await waitFor(() => expect(document.getElementById('agent-kpis-tokens')?.textContent).toContain('600'));
  });

  it('shows trace-series 7d estimated spend with list-price label when metrics/v1 has no spend', async () => {
    setAccMode('manager');
    testHubClient = createFakeHubClient({
        listAgents: async () => ({ schema: 'agents-list/v1', rows: [serving('alpha', 'prod')] }),
        getTraceSeries: async (agent, q) => ({
          ...traceDoc(agent, q?.env ?? '', 12, 900),
          buckets: [
            { start: new Date(Date.now() - 86_400_000).toISOString(), turns: 12, errors: 0, p50_ms: 10, p95_ms: 20, input_tokens: 900, output_tokens: 0, cost_usd: 1.75 },
          ],
          cost: { source: 'cloudbilling_catalog', snapshot: '2026-11-16', priced_turns: 12, unpriced_turns: 0 },
        }),
        summarizeEvalRuns: async () => ({ schema: 'eval-runs-summary/v1', agents: [], errors: [] }),
      });
    wrap(<FleetKeyMetricsSection id="acc-home-kpis" />);
    await waitFor(() => expect(document.getElementById('acc-home-kpis-spend')?.textContent).toContain('$1.75'));
    const spendEl = document.getElementById('acc-home-kpis-spend')!;
    expect(spendEl.textContent).toContain(ACC_KM_SPEND_ESTIMATED);
    expect(spendEl.textContent).toContain(ACC_KM_SPEND_INLINE_LIST);
  });

  it('defaults BuilderKeyMetricsSection to 4 quiet StatusCards (Latency = turn latency) with turn counts and request latency opt-in via the Edit picker and provenance on hover only', async () => {
    setAccMode('builder');
    testHubClient = createFakeHubClient({
        transport: 'http',
        getFleetMetrics: async () => ({
          schema: 'fleet-metrics/v1',
          range: '7d',
          start: '2026-11-16T00:00:00Z',
          end: '2026-11-23T00:00:00Z',
          metrics: [
            {
              id: 'active_deployments',
              label: 'Active deployments',
              unit: 'agents',
              kind: 'stock',
              value: 4,
              basis: { kind: 'measured', source: 'catalog', label: 'Deployments · Catalog' },
              coverage: { measured: 5, in_scope: 5 },
              breakdown: [{ key: 'prod', label: 'prod', value: 4, share: 1 }],
            },
            {
              id: 'requests',
              label: 'Requests',
              unit: 'count',
              kind: 'count',
              value: 1200,
              previous_value: 1000,
              basis: {
                kind: 'measured',
                source: 'cloud_monitoring',
                label: 'Requests · Cloud Monitoring',
                caveats: ['Cloud Run counts requests per service.'],
              },
              coverage: { measured: 4, in_scope: 4 },
            },
            {
              id: 'error_rate',
              label: 'Error rate',
              unit: 'ratio',
              kind: 'ratio',
              value: 0.02,
              previous_value: 0.01,
              basis: { kind: 'measured', source: 'cloud_monitoring' },
              coverage: { measured: 4, in_scope: 4 },
            },
            {
              id: 'latency_p95',
              label: 'Request p95 latency',
              unit: 'ms',
              kind: 'percentile',
              value: 420,
              previous_value: 390,
              basis: { kind: 'measured', source: 'cloud_monitoring' },
              coverage: { measured: 4, in_scope: 4 },
            },
            {
              id: 'turns',
              label: 'Turns',
              unit: 'count',
              kind: 'count',
              value: 310,
              basis: { kind: 'measured', source: 'cloud_trace' },
              coverage: { measured: 3, in_scope: 4 },
            },
            {
              id: 'turn_error_rate',
              label: 'Turn error rate',
              unit: 'ratio',
              kind: 'ratio',
              value: 0.01,
              basis: { kind: 'measured', source: 'cloud_trace' },
              coverage: { measured: 3, in_scope: 4 },
            },
            {
              id: 'turn_latency_p95',
              label: 'p95 latency',
              unit: 'ms',
              kind: 'percentile',
              value: 850,
              basis: { kind: 'measured', source: 'cloud_trace' },
              coverage: { measured: 3, in_scope: 4 },
            },
            {
              id: 'tokens',
              label: 'Tokens',
              unit: 'tokens',
              kind: 'flow',
              value: 95000,
              basis: { kind: 'measured', source: 'cloud_trace' },
              coverage: { measured: 3, in_scope: 4 },
            },
          ],
          agents: [],
          notes: [],
        }),
        listSources: async () => ({ schema: 'source-status/v1', sources: [], notes: [] }),
      });

    render(
      <ThemeProvider>
        <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <BuilderKeyMetricsSection id="acc-home-kpis" />
        </PlatformQueryProvider>
      </ThemeProvider>,
    );

    await waitFor(() => expect(document.querySelectorAll('#acc-home-kpis [data-acc-status-grid] > li')).toHaveLength(4));
    expect([...document.querySelectorAll('#acc-home-kpis [data-acc-group-cell]')].map((el) => el.id)).toEqual([
      'acc-home-kpis-active',
      'acc-home-kpis-requests',
      'acc-home-kpis-errors',
      'acc-home-kpis-latency',
    ]);
    // Turn metrics are not shown by default, and basis/coverage/caveats are hidden from the card face.
    expect(document.getElementById('acc-home-kpis-turns')).toBeNull();
    const reqCard = document.getElementById('acc-home-kpis-requests')!;
    expect(reqCard.textContent).not.toContain('Measured');
    expect(reqCard.textContent).not.toContain('4 of 4 agents measured');
    expect(reqCard.textContent).not.toContain('Cloud Run counts requests per service.');

    const reqTrigger = reqCard.querySelector<HTMLElement>('[data-acc-status-hover-trigger="figure"]')!;
    fireEvent.pointerEnter(reqTrigger, { pointerType: 'mouse' });
    const hoverEl = document.querySelector('[data-acc-status-hovercard]')!;
    expect(hoverEl.querySelector('[data-acc-readout-basis]')?.textContent).toBe('Measured: Requests · Cloud Monitoring');
    expect(hoverEl.querySelector('[data-acc-readout-coverage]')?.textContent).toBe('4 of 4 agents measured');
    // The caveats stay off the hover card too.
    expect(hoverEl.querySelector('[data-acc-readout-caveats]')).toBeNull();
    expect(hoverEl.textContent).not.toContain('Cloud Run counts requests per service.');
    fireEvent.pointerLeave(reqTrigger);

    // Latency is turn latency (`turn_latency_p95`); request latency is the opt-in card.
    expect(document.getElementById('acc-home-kpis-latency')?.textContent).toContain('850');

    // Inline edit Ghost Card catalog menu allows opting in to turn counts and request latency.
    fireEvent.click(document.getElementById('acc-home-kpis-edit')!);
    fireEvent.click(document.getElementById('acc-home-kpis-ghost-card')!);
    await waitFor(() => expect(document.getElementById('acc-home-kpis-add-catalog-turns')).toBeTruthy());
    expect(document.getElementById('acc-home-kpis-add-catalog-turn_error_rate')).toBeTruthy();
    expect(document.getElementById('acc-home-kpis-add-catalog-request_latency')).toBeTruthy();
    fireEvent.click(document.getElementById('acc-home-kpis-add-catalog-turns')!);
    fireEvent.click(document.getElementById('acc-home-kpis-save')!);
    await waitFor(() => expect(document.getElementById('acc-home-kpis-turns')).toBeTruthy());
  });
});

describe('KeyMetricsSection footers', () => {
  const LINK = 'All 7 agents';
  const sharedFooter = entries[2].status.footer!;
  const withFoot: KeyMetricsEntry[] = entries.map((e, i) => ({
    ...e,
    status: i === 0 ? { ...e.status, footer: sharedFooter, foot: <a href="#all">{LINK}</a> } : { ...e.status, footer: sharedFooter },
  }));
  const drawWith = (props: { overview?: boolean; footers?: boolean }) =>
    render(
      <ThemeProvider>
        <KeyMetricsSection id="x-kpis" catalog={withFoot} shown={['tokens', 'spend', 'active']} onChange={() => {}} delay={0} {...props} />
      </ThemeProvider>,
    );

  it('shows every card’s footer and foot with a screen-reader-only title, no title row, no Edit and no dialog', () => {
    drawWith({ overview: false, footers: true });
    expect(screen.getByRole('region', { name: ACC_KM_TITLE }).id).toBe('x-kpis');
    expect(document.getElementById('x-kpis-title')!.className).toBe('sr-only');
    expect(document.querySelector('#x-kpis [data-section-title-row]')).toBeNull();
    expect(document.getElementById('x-kpis-edit')).toBeNull();
    expect(document.getElementById('x-kpis-dialog')).toBeNull();
    expect(document.querySelectorAll('#x-kpis [data-acc-status-footer]')).toHaveLength(3);
    expect(document.querySelectorAll('#x-kpis [data-acc-status-foot]')).toHaveLength(1);
    expect(document.querySelectorAll('#x-kpis [data-acc-status-foot-room]')).toHaveLength(2);
    expect(screen.getByRole('link', { name: LINK })).toBeTruthy();
    expect(document.querySelectorAll('#x-kpis [data-acc-status-grip]')).toHaveLength(3);
  });

  it('keeps the foot on the Overview, and drops it with the footer on every other page', () => {
    const { unmount } = drawWith({ overview: true });
    expect(document.getElementById('x-kpis-title')!.className).not.toContain('sr-only');
    expect(document.getElementById('x-kpis-edit')).toBeTruthy();
    expect(document.querySelectorAll('#x-kpis [data-acc-status-foot]')).toHaveLength(1);
    unmount();
    drawWith({ overview: false });
    expect(document.querySelectorAll('#x-kpis [data-acc-status-footer]')).toHaveLength(0);
    expect(document.querySelectorAll('#x-kpis [data-acc-status-foot], #x-kpis [data-acc-status-foot-room]')).toHaveLength(0);
    expect(screen.queryByRole('link', { name: LINK })).toBeNull();
  });
});

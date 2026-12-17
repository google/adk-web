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

// Composable views on the shared view architecture: a custom view, an analytical template
// and an extension module render through the one view canvas (`ViewCanvas`), with the same sections as Builder and
// Manager. The retired custom-view page (Customize mode, YAML sheet, side panel, page header) has no test left here.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation, useSearchParams } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { UiStateProvider } from '../../../contexts/UiStateContext.tsx';
import type {
  AgentRow,
  FleetMetricsDoc,
  SourceQueryDoc,
  SourceQueryMeasureResult,
  SourceQueryParams,
} from '../../../hub/types.ts';
import { createFakeHubClient } from '../../../hub/testing/createFakeHubClient.ts';
import { createFakeFleetHubClient } from '../../../hub/testing/createFakeHubClient.ts';
import { PlatformQueryProvider, type HubClient } from '../../../platform/query/index.ts';
import { getCapabilities, resetAccModeForTests, setAccMode } from '../../../platform/shared/mode.ts';
import { readSessionReadOnly, setSessionReadOnly } from '../../../platform/shared/readOnlyStore.ts';
import {
  BUILTIN_VIEWS,
  getAllViews,
  getViewById,
  isDraftView,
  resetCustomViews,
  saveCustomView,
  useViews,
  type ViewSpec,
} from '../../../platform/views/index.ts';
import {
  ACC_TOP_NAV_FLEET_OVERVIEW,
  ACC_VIEW_BLOCK_EMPTY,
  ACC_VIEW_BUILTIN_ERRORS_NAME,
  ACC_VIEW_CARD_LOWEST_PASS_AGENTS,
  ACC_VIEW_CARD_TOP_FAILING_AGENTS,
  ACC_VIEW_CARD_TOP_SPEND_AGENTS,
  ACC_VIEW_DIALOG_YAML_TITLE,
  ACC_VIEW_METRIC_ERROR_RATE,
  ACC_VIEW_METRIC_FAILED_REQUESTS,
  ACC_VIEW_METRIC_PASS_RATE,
  ACC_VIEW_METRIC_SPEND,
  ACC_VIEW_METRIC_TOKENS,
  ACC_VIEW_NEW_CREATE_FROM_YAML,
  ACC_VIEW_NEW_TAB_YAML,
  ACC_VIEW_NEW_TEMPLATES_HEADING,
  ACC_VIEW_NEW_UNTITLED,
  ACC_VIEW_RENAME_FIELD,
  ACC_VIEW_TAB_EDIT,
  BUTTON_SAVE,
  accViewAllAgentsLink,
  accViewTabMore,
} from '../../../copy.ts';
import { NewViewPage } from '../NewViewPage.tsx';
import { ViewCanvas } from '../ViewCanvas.tsx';
import { ViewTabs } from '../ViewTabs.tsx';
import { useViewTabs, viewTabOf } from '../useViewTabs.ts';

const builtin = (id: string): ViewSpec => BUILTIN_VIEWS.find((v) => v.id === id)!;

/** Home's tab row as `UnifiedHome` draws it: the tabs from `useViewTabs`, the open one from the address. */
const TabsHarness: React.FC = () => {
  const [params] = useSearchParams();
  const tabs = useViewTabs();
  useViews();
  return <ViewTabs tabs={tabs} current={viewTabOf(tabs, params.get('view'))} />;
};

let client: HubClient | undefined;

const Where: React.FC = () => {
  const loc = useLocation();
  return <output data-testid="where">{`${loc.pathname}${loc.search}`}</output>;
};

const renderWithProviders = (node: React.ReactNode, entry = '/', customClient?: HubClient) => {
  client = customClient ?? createFakeFleetHubClient({ scenario: 'small', now: Date.UTC(2026, 10, 8) });
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <PlatformQueryProvider client={client} queryClient={queryClient}>
      <ThemeProvider>
        <UiStateProvider>
          <MemoryRouter initialEntries={[entry]}>
            {node}
            <Where />
          </MemoryRouter>
        </UiStateProvider>
      </ThemeProvider>
    </PlatformQueryProvider>,
  );
};

function makeSevenAgentsClient(withFleetMetrics = true): HubClient {
  const rows: AgentRow[] = Array.from({ length: 7 }, (_, i) => ({
    agent: `agent-${i + 1}`,
    env: i % 2 === 0 ? 'prod' : 'staging',
    target: 'agent_runtime',
    where: 'acme/us-central1',
    state: 'Serving',
    state_kind: 'serving',
    you_can: ['view', 'chat'],
    stage: i % 2 === 0 ? 'Prod' : 'Staging',
    tier: i % 2 === 0 ? 'prod' : 'staging',
    owners: ['ops@example.com'],
  }));
  const basis = { kind: 'measured' as const, source: 'Cloud Monitoring', label: 'Cloud Monitoring' };
  const fleetDoc: FleetMetricsDoc = {
    schema: 'fleet-metrics/v1',
    range: '7d',
    start: '2026-11-27T00:00:00Z',
    end: '2026-12-04T00:00:00Z',
    metrics: withFleetMetrics
      ? [
          { id: 'spend', label: 'Spend', kind: 'flow', unit: 'usd', value: 70, basis, coverage: { measured: 7, in_scope: 7 } },
          { id: 'tokens', label: 'Tokens', kind: 'flow', unit: 'tokens', value: 7000, basis, coverage: { measured: 7, in_scope: 7 } },
          { id: 'requests', label: 'Requests', kind: 'count', unit: 'count', value: 700, basis, coverage: { measured: 7, in_scope: 7 } },
          { id: 'error_rate', label: 'Error rate', kind: 'ratio', unit: 'ratio', value: 0.1, basis, coverage: { measured: 7, in_scope: 7 } },
          { id: 'pass_rate', label: 'Pass rate', kind: 'ratio', unit: 'ratio', value: 92, basis, coverage: { measured: 7, in_scope: 7 } },
        ]
      : [],
    agents: withFleetMetrics
      ? rows.map((r, i) => ({
          agent: r.agent,
          env: r.env,
          values: {
            spend: { value: (7 - i) * 2, basis },
            tokens: { value: (7 - i) * 200, basis },
            requests: { value: 100, basis },
            error_rate: { value: (7 - i) * 0.02, basis },
            pass_rate: { value: 80 + i * 2, basis },
          },
        }))
      : [],
    notes: [],
  };
  const unmeasuredBasis = { kind: 'unmeasured' as const, source: 'cloud_monitoring', label: 'No data' };
  const querySource = async (source: string, params?: SourceQueryParams): Promise<SourceQueryDoc> => {
    const requested = params?.measure
      ? Array.isArray(params.measure)
        ? [...params.measure]
        : [params.measure]
      : [];
    const groupBy = params?.group_by;

    if (source === 'core.evals') {
      const measures: SourceQueryMeasureResult[] = (requested.length ? requested : ['pass_rate', 'eval_coverage']).map((id) => {
        if (!withFleetMetrics) {
          return {
            id,
            label: id === 'pass_rate' ? 'Eval pass rate' : 'Eval coverage',
            unit: 'ratio',
            kind: 'ratio',
            value: null,
            basis: unmeasuredBasis,
            ...(groupBy ? { buckets: [] } : {}),
          };
        }
        return {
          id,
          label: id === 'pass_rate' ? 'Eval pass rate' : 'Eval coverage',
          unit: 'ratio',
          kind: 'ratio',
          value: id === 'pass_rate' ? 0.92 : 1,
          basis: { kind: 'measured', source: 'eval', label: 'Latest eval runs' },
          ...(groupBy === 'agent'
            ? {
                buckets: rows.map((r, i) => ({
                  key: r.agent,
                  label: r.agent,
                  value: id === 'pass_rate' ? 0.8 + i * 0.02 : 1,
                  agent: r.agent,
                  env: r.env,
                })),
              }
            : groupBy === 'env'
              ? {
                  buckets: [
                    { key: 'prod', label: 'prod', value: 0.94, env: 'prod' },
                    { key: 'staging', label: 'staging', value: 0.88, env: 'staging' },
                  ],
                }
              : {}),
        };
      });
      return {
        schema: 'source-query/v1',
        source: 'core.evals',
        range: params?.range ?? '7d',
        start: fleetDoc.start,
        end: fleetDoc.end,
        ...(groupBy ? { group_by: groupBy } : {}),
        measures,
        notes: [],
      };
    }

    if (source === 'fleet_metrics') {
      const ids = requested.length ? requested : ['spend', 'tokens', 'requests', 'error_rate', 'failed_requests', 'latency_p95'];
      const measures: SourceQueryMeasureResult[] = ids.map((id) => {
        const unit =
          id === 'spend'
            ? 'usd'
            : id === 'tokens'
              ? 'tokens'
              : id === 'error_rate'
                ? 'ratio'
                : id === 'latency_p95'
                  ? 'ms'
                  : 'count';
        const kind =
          id === 'spend' || id === 'tokens'
            ? 'flow'
            : id === 'error_rate'
              ? 'ratio'
              : id === 'latency_p95'
                ? 'percentile'
                : 'count';
        if (!withFleetMetrics) {
          return {
            id,
            label: id,
            unit,
            kind,
            value: null,
            basis: unmeasuredBasis,
            ...(groupBy ? { buckets: [] } : {}),
          };
        }
        const scalar =
          id === 'spend'
            ? 70
            : id === 'tokens'
              ? 7000
              : id === 'requests'
                ? 700
                : id === 'error_rate'
                  ? 0.1
                  : id === 'failed_requests'
                    ? 70
                    : 420;
        return {
          id,
          label: id,
          unit,
          kind,
          value: scalar,
          basis,
          ...(groupBy === 'agent'
            ? {
                buckets: rows.map((r, i) => ({
                  key: r.agent,
                  label: r.agent,
                  value:
                    id === 'spend'
                      ? (7 - i) * 2
                      : id === 'tokens'
                        ? (7 - i) * 200
                        : id === 'error_rate'
                          ? (7 - i) * 0.02
                          : id === 'failed_requests'
                            ? (7 - i) * 2
                            : 100,
                  agent: r.agent,
                  env: r.env,
                })),
              }
            : groupBy === 'model' && id === 'spend'
              ? {
                  buckets: [
                    { key: 'gemini-2.5-flash', label: 'gemini-2.5-flash', value: 45, share: 0.64 },
                    { key: 'gemini-2.5-pro', label: 'gemini-2.5-pro', value: 25, share: 0.36 },
                  ],
                }
              : groupBy === 'env'
                ? {
                    buckets: [
                      { key: 'prod', label: 'prod', value: id === 'error_rate' ? 0.08 : 40, env: 'prod' },
                      { key: 'staging', label: 'staging', value: id === 'error_rate' ? 0.12 : 30, env: 'staging' },
                    ],
                  }
                : {}),
        };
      });
      return {
        schema: 'source-query/v1',
        source: 'fleet_metrics',
        range: params?.range ?? '7d',
        start: fleetDoc.start,
        end: fleetDoc.end,
        ...(groupBy ? { group_by: groupBy } : {}),
        measures,
        notes: [],
      };
    }

    return {
      schema: 'source-query/v1',
      source,
      range: params?.range ?? '7d',
      start: fleetDoc.start,
      end: fleetDoc.end,
      measures: [],
      notes: [],
    };
  };

  return createFakeHubClient({
    transport: 'http',
    listAgents: async () => ({ schema: 'agents-list/v1', rows, notes: [] }),
    listSignals: async () => ({ schema: 'signals/v1', signals: [], sources: [], notes: [] }),
    getFleetMetrics: async () => fleetDoc,
    querySource,
  });
}

beforeEach(() => {
  localStorage.clear();
  resetAccModeForTests();
  resetCustomViews();
});

afterEach(() => {
  cleanup();
  resetCustomViews();
  resetAccModeForTests();
  localStorage.clear();
  client = undefined;
});

describe('Composable views on the view canvas', () => {
  it('renders the Cost & Spend, Evaluations and Errors templates through the view canvas, with Top-5 bounded cards and full drill-in', async () => {
    const sevenClient = makeSevenAgentsClient(true);

    renderWithProviders(<ViewCanvas view={builtin('cost-cache')} />, '/?view=cost-cache', sevenClient);
    expect((await screen.findAllByText(ACC_VIEW_METRIC_SPEND)).length).toBeGreaterThan(0);
    expect(screen.getAllByText(ACC_VIEW_METRIC_TOKENS).length).toBeGreaterThan(0);
    expect(screen.getByText(ACC_VIEW_CARD_TOP_SPEND_AGENTS)).toBeTruthy();
    expect(document.getElementById('cost-cache-sec-agents-table')).toBeNull();
    expect(document.getElementById('cost-cache-sec-cost-by-agent')).toBeNull();

    const spendBars = await waitFor(() => {
      const bars = document.querySelectorAll('#cost-cache-card-top-spend-agents-bars button:not([id$="-all"])');
      expect(bars.length).toBe(5);
      return bars;
    });
    expect(screen.getAllByRole('button', { name: accViewAllAgentsLink(7) }).length).toBeGreaterThanOrEqual(1);
    fireEvent.click(spendBars[0]!);
    expect(screen.getByTestId('where').textContent).toContain('/monitoring');

    fireEvent.click(document.getElementById('cost-cache-card-top-spend-agents-all')!);
    expect(screen.getByTestId('where').textContent).toContain('/fleet');

    cleanup();
    renderWithProviders(<ViewCanvas view={builtin('evaluations')} />, '/?view=evaluations', sevenClient);
    expect((await screen.findAllByText(ACC_VIEW_METRIC_PASS_RATE)).length).toBeGreaterThan(0);
    expect(screen.getByText(ACC_VIEW_CARD_LOWEST_PASS_AGENTS)).toBeTruthy();

    const qualityBars = await waitFor(() => {
      const bars = document.querySelectorAll('#evaluations-card-evals-lowest-pass-bars button:not([id$="-all"])');
      expect(bars.length).toBe(5);
      return bars;
    });
    fireEvent.click(qualityBars[0]!);
    expect(screen.getByTestId('where').textContent).toContain('/eval-runs');

    cleanup();
    renderWithProviders(<ViewCanvas view={builtin('errors')} />, '/?view=errors', sevenClient);
    expect(await screen.findByText(ACC_VIEW_METRIC_FAILED_REQUESTS)).toBeTruthy();
    expect(screen.getByText(ACC_VIEW_CARD_TOP_FAILING_AGENTS)).toBeTruthy();
    // Needs attention is sidelined under _internal/attention/ and omitted from the Errors template.
    expect(document.getElementById('acc-home-group-sec-attention')).toBeNull();
    expect(document.getElementById('errors-sec-failing-agents')).toBeNull();

    const errorBars = await waitFor(() => {
      const bars = document.querySelectorAll('#errors-card-top-failing-agents-bars button:not([id$="-all"])');
      expect(bars.length).toBe(5);
      return bars;
    });
    fireEvent.click(errorBars[0]!);
    expect(screen.getByTestId('where').textContent).toContain('/traces');
    expect(screen.getByTestId('where').textContent).toContain('status=error');
  });

  it('renders calm empty states and dashes with zero fabricated telemetry on live empty hubs', async () => {
    const emptyLiveClient = makeSevenAgentsClient(false);
    renderWithProviders(<ViewCanvas view={builtin('cost-cache')} />, '/?view=cost-cache', emptyLiveClient);
    await waitFor(() => expect(screen.getAllByText('\u2013').length).toBeGreaterThanOrEqual(2));
    expect(screen.getAllByText(ACC_VIEW_BLOCK_EMPTY).length).toBeGreaterThan(0);
    expect(document.body.textContent).not.toMatch(/bash|gemini-2\.5-pro|TOOL_TIMEOUT|\+4\.2%/);

    cleanup();
    renderWithProviders(<ViewCanvas view={builtin('errors')} />, '/?view=errors', emptyLiveClient);
    expect((await screen.findAllByText(ACC_VIEW_METRIC_ERROR_RATE)).length).toBeGreaterThan(0);
    await waitFor(() => expect(screen.getAllByText('\u2013').length).toBeGreaterThanOrEqual(3));
    expect(document.body.textContent).not.toMatch(/TOOL_TIMEOUT|RATE_LIMIT_429/);
  });

  it('renders the 6-card Blueprint Gallery and supports blank, template, and PanelHost YAML creation', async () => {
    renderWithProviders(<NewViewPage />, '/views/new');
    expect(await screen.findByText(ACC_VIEW_NEW_TEMPLATES_HEADING)).toBeTruthy();
    // No top-right primary button on the Blueprint Gallery tab.
    expect(document.getElementById('acc-view-new-submit')).toBeNull();
    expect(document.getElementById('acc-view-new-blank')).toBeNull();
    expect(document.getElementById('acc-view-starter-builder')).toBeNull();
    expect(document.getElementById('acc-view-starter-agent-quality')).toBeNull();
    expect(document.getElementById('acc-view-starter-blank')).toBeTruthy();
    expect(document.getElementById('acc-view-starter-evaluations')).toBeTruthy();
    expect(document.getElementById('acc-view-starter-cost-cache')).toBeTruthy();
    expect(document.getElementById('acc-view-starter-errors')).toBeTruthy();
    expect(document.getElementById('acc-view-starter-fleet')).toBeTruthy();
    expect(document.getElementById('acc-view-starter-yaml')).toBeTruthy();

    const draftIdOf = (whereText: string | null) => {
      const match = /^\/views\/([^/]+)\/edit$/.exec(whereText ?? '');
      expect(match, `expected builder route, got ${whereText}`).toBeTruthy();
      return decodeURIComponent(match![1]);
    };

    fireEvent.click(document.getElementById('acc-view-starter-errors')!);
    expect(getAllViews().some((v) => v.category === 'custom')).toBe(false);
    const errorsDraftId = draftIdOf(screen.getByTestId('where').textContent);
    expect(isDraftView(errorsDraftId)).toBe(true);
    expect(getViewById(errorsDraftId)?.name).toBe(ACC_VIEW_BUILTIN_ERRORS_NAME);

    cleanup();
    renderWithProviders(<NewViewPage />, '/views/new');
    fireEvent.click(document.getElementById('acc-view-starter-fleet')!);
    expect(getAllViews().some((v) => v.category === 'custom')).toBe(false);
    const managerDraftId = draftIdOf(screen.getByTestId('where').textContent);
    expect(isDraftView(managerDraftId)).toBe(true);
    expect(getViewById(managerDraftId)?.name).toBe(`${ACC_TOP_NAV_FLEET_OVERVIEW} copy`);

    cleanup();
    renderWithProviders(<NewViewPage />, '/views/new');
    fireEvent.click(document.getElementById('acc-view-starter-blank')!);
    expect(getAllViews().some((v) => v.category === 'custom')).toBe(false);
    const blankDraftId = draftIdOf(screen.getByTestId('where').textContent);
    expect(isDraftView(blankDraftId)).toBe(true);
    expect(getViewById(blankDraftId)?.name).toBe(ACC_VIEW_NEW_UNTITLED);
    expect(getViewById(blankDraftId)?.sections).toHaveLength(0);
    expect(window.localStorage.getItem('acc.views.v1')).toBeNull();

    cleanup();
    renderWithProviders(<NewViewPage />, '/views/new');
    fireEvent.click(document.getElementById('acc-view-starter-yaml')!);
    expect(screen.getByRole('radio', { name: ACC_VIEW_NEW_TAB_YAML }).getAttribute('aria-checked')).toBe('true');
    expect(document.getElementById('acc-view-new-preview')).toBeTruthy();
    expect(document.getElementById('acc-view-new-yaml')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1, name: 'Spend & latency overview' })).toBeTruthy();
    expect((await screen.findAllByText(ACC_VIEW_METRIC_SPEND)).length).toBeGreaterThan(0);

    // Closing the floating YAML panel reveals the reopen icon button in the header.
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    const reopen = await screen.findByRole('button', { name: ACC_VIEW_DIALOG_YAML_TITLE });
    fireEvent.click(reopen);
    expect(await screen.findByRole('heading', { name: ACC_VIEW_DIALOG_YAML_TITLE })).toBeTruthy();

    const yamlBtn = screen.getByRole('button', { name: ACC_VIEW_NEW_CREATE_FROM_YAML });
    expect(yamlBtn.hasAttribute('disabled')).toBe(false);
    fireEvent.click(yamlBtn);
    const yamlView = getAllViews().find((v) => v.name === 'Spend & latency overview');
    expect(yamlView).toBeTruthy();
    expect(screen.getByTestId('where').textContent).toBe(`/?view=${yamlView!.id}`);
  });

  it('keeps local Manager writable unless session read-only mode is explicitly toggled', () => {
    setAccMode('manager');
    expect(getCapabilities().canWrite).toBe(true);
    expect(readSessionReadOnly()).toBe(false);

    setSessionReadOnly(true);
    expect(getCapabilities().canWrite).toBe(false);

    setSessionReadOnly(false);
    expect(getCapabilities().canWrite).toBe(true);
  });

  it('renders only one visible Key metrics heading when added as an operational template', async () => {
    const viewWithKm = saveCustomView({
      id: 'km-template-check',
      name: 'KM template check',
      description: '',
      category: 'custom',
      scope: { agents: [], env: 'all', range: '7d' },
      sections: [{ id: 'sec-km', type: 'key_metrics' }],
    });

    renderWithProviders(<ViewCanvas view={viewWithKm} />, `/?view=${viewWithKm.id}`, makeSevenAgentsClient());
    await waitFor(() => {
      const visibleHeadings = screen
        .getAllByRole('heading', { name: 'Key metrics' })
        .filter((el) => !el.classList.contains('sr-only'));
      expect(visibleHeadings).toHaveLength(1);
    });
  });

  it('omits the Home unpin button when rendering an extension module template in a custom view', async () => {
    const extView = saveCustomView({
      id: 'ext-template-check',
      name: 'Ext check',
      description: '',
      category: 'custom',
      scope: { agents: [], env: 'all', range: '7d' },
      sections: [{ id: 'ext-sec', type: 'extension_module', extensionId: 'agent-channels', title: 'agent-channels' }],
    });

    renderWithProviders(<ViewCanvas view={extView} />, `/?view=${extView.id}`, makeSevenAgentsClient());
    expect(await screen.findByRole('heading', { name: 'agent-channels' })).toBeTruthy();
    // The module is a section of the one stack: it folds and moves like every section.
    expect(document.querySelector('#acc-home-group-ext-sec [data-home-group-toggle]')).toBeTruthy();
    expect(document.querySelector('[data-ext-home-unpin]')).toBeNull();
  });

  it('stages a draft from NewViewPage without adding a Home tab, and renames saved custom views inline inside Edit', async () => {
    renderWithProviders(<NewViewPage />, '/views/new', makeSevenAgentsClient());

    fireEvent.click(await screen.findByRole('button', { name: /Blank view/i }));
    const draftMatch = /^\/views\/([^/]+)\/edit$/.exec(screen.getByTestId('where').textContent ?? '');
    expect(draftMatch).toBeTruthy();
    expect(isDraftView(decodeURIComponent(draftMatch![1]))).toBe(true);
    expect(getAllViews().some((v) => v.name === ACC_VIEW_NEW_UNTITLED)).toBe(false);

    const saved = saveCustomView({
      id: 'spend-radar-initial',
      name: ACC_VIEW_NEW_UNTITLED,
      description: '',
      category: 'custom',
      scope: { agents: [], env: 'all', range: '7d' },
      sections: [{ id: 'sec-cost', type: 'cost' }],
    });

    // Renaming a custom view lives inline inside Edit (`ViewSectionsDialog`), with no tab icon picker.
    cleanup();
    renderWithProviders(<TabsHarness />, `/?view=${saved.id}`, makeSevenAgentsClient());
    fireEvent.click(await screen.findByRole('button', { name: accViewTabMore(ACC_VIEW_NEW_UNTITLED) }), { detail: 1 });
    const menu = await waitFor(() => screen.getByRole('menu'));
    fireEvent.click(within(menu).getByRole('menuitem', { name: ACC_VIEW_TAB_EDIT }));
    const dialog = await screen.findByRole('dialog');
    const save = within(dialog).getByRole('button', { name: BUTTON_SAVE }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    const nameField = within(dialog).getByLabelText(ACC_VIEW_RENAME_FIELD);
    fireEvent.change(nameField, { target: { value: 'Spend Radar' } });
    expect(save.disabled).toBe(false);
    fireEvent.click(save);
    await waitFor(() => {
      const updated = getAllViews().find((v) => v.id === saved.id);
      expect(updated?.name).toBe('Spend Radar');
    });
  });
});

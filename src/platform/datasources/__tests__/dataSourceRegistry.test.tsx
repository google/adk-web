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

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { QueryClient } from '@tanstack/react-query';
import {
  clearAgentsListCache,
  type AgentRow,
  type ListAgentsOptions,
  type MetricsDoc,
  type SignalsDoc,
  type SourceCatalogDoc,
  type SourceQueryDoc,
  type SourceQueryParams,
  type SourceStatusDoc,
} from '../../../hub/index.ts';
import { createFakeHubClient } from '../../../hub/testing/createFakeHubClient.ts';
import { createTestQueryWrapper } from '../../query/index.ts';
import {
  createA2uiSurfaceStore,
  type A2uiCreateSurfaceMessage,
  type A2uiMessage,
  type DataSourceReading,
  type ExtractedSurfaceQuery,
} from '../../a2ui/index.ts';
import { ExtensionHostProvider } from '../../extensions/index.ts';
import { DEFAULT_VIEW_SCOPE } from '../../views/builtinViews.ts';
import {
  SWR_MAX_ENTRIES,
  SWR_STORAGE_KEY,
  SWR_TTL_MS,
  buildDataSourceDescriptors,
  clearSwrCache,
  getSwrReadings,
  prefetchSurfaceSources,
  queryReadingKey,
  registerDataSourceProvider,
  setSwrReadings,
  useSurfaceDataBinding,
} from '../index.ts';

const SAMPLE_ROWS: AgentRow[] = [
  {
    agent: 'alpha_agent',
    env: 'prod',
    target: 'agent_runtime',
    where: 'acme/us-central1',
    state: 'Serving',
    state_kind: 'serving',
    you_can: ['view', 'chat'],
    stage: 'Prod',
    tier: 'prod',
  },
  {
    agent: 'beta_agent',
    env: 'staging',
    target: 'cloud_run',
    where: 'acme/us-central1',
    state: 'Serving',
    state_kind: 'serving',
    you_can: ['view', 'chat'],
    stage: 'Staging',
    tier: 'staging',
  },
];

function makeFleetQueryDoc(groupBy?: string): SourceQueryDoc {
  return {
    schema: 'source-query/v1',
    source: 'fleet_metrics',
    range: '7d',
    start: '2026-11-27T00:00:00Z',
    end: '2026-12-04T00:00:00Z',
    ...(groupBy ? { group_by: groupBy } : {}),
    measures: [
      {
        id: 'spend',
        label: 'Spend',
        kind: 'flow',
        unit: 'usd',
        value: 18.4,
        previous_value: 15.0,
        delta: 3.4,
        basis: { kind: 'measured', source: 'cloud_monitoring', label: 'Cloud Monitoring' },
        coverage: { measured: 2, in_scope: 2 },
        ...(groupBy === 'agent'
          ? {
              buckets: [
                { key: 'alpha_agent', label: 'alpha_agent', value: 12.4, share: 0.674, agent: 'alpha_agent', env: 'prod' },
                { key: 'beta_agent', label: 'beta_agent', value: 6.0, share: 0.326, agent: 'beta_agent', env: 'staging' },
              ],
            }
          : {}),
      },
    ],
    notes: [],
  };
}

function makeWrapper(client: ReturnType<typeof createFakeHubClient>, queryClient?: QueryClient) {
  const qc =
    queryClient ??
    new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
  const BaseWrapper = createTestQueryWrapper(client, qc);
  const Wrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => (
    <BaseWrapper>
      <ExtensionHostProvider>{children}</ExtensionHostProvider>
    </BaseWrapper>
  );
  return { Wrapper, queryClient: qc };
}

describe('platform/datasources', () => {
  beforeEach(() => {
    clearAgentsListCache();
    clearSwrCache();
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    clearAgentsListCache();
    clearSwrCache();
    localStorage.clear();
  });

  it('builds core descriptors with fleet_metrics, core.evals, core.signals, core.agents and readiness mapping', () => {
    const statusDoc: SourceStatusDoc = {
      schema: 'source-status/v1',
      project: 'acme-prod',
      sources: [
        {
          id: 'cloud_monitoring',
          label: 'Cloud Monitoring',
          category: 'cost',
          status: 'needs_setup',
          feeds: ['spend'],
          requirements: [],
        },
      ],
      notes: [],
    };
    const descriptors = buildDataSourceDescriptors(statusDoc);
    expect(descriptors.map((d) => d.id)).toEqual([
      'fleet_metrics',
      'core.evals',
      'core.signals',
      'core.agents',
      'extension_panels',
    ]);

    const fleet = descriptors.find((d) => d.id === 'fleet_metrics')!;
    const visible = fleet.measures.filter((m) => !m.hiddenInPicker);
    const hidden = fleet.measures.filter((m) => m.hiddenInPicker);
    expect(visible).toHaveLength(6);
    expect(hidden.map((m) => m.id)).toEqual(['active_deployments']);
    expect(fleet.readiness).toBe('needs_setup');
    expect(fleet.setupSourceLabel).toBe('Cloud Monitoring');

    const evals = descriptors.find((d) => d.id === 'core.evals')!;
    expect(evals.measures.map((m) => m.id)).toEqual(['pass_rate', 'eval_coverage']);
  });

  it('routes core fleet_metrics exclusively through querySource with 0 legacy getFleetMetrics/getMetrics/listSignals calls', async () => {
    const querySource = vi.fn(async (source: string, params?: SourceQueryParams) =>
      makeFleetQueryDoc(params?.group_by),
    );
    const getFleetMetrics = vi.fn();
    const getMetrics = vi.fn(async (): Promise<MetricsDoc> => ({
      schema: 'metrics/v1',
      window: '7d',
      metrics: [],
      rows: [],
      notes: [],
    }));
    const listSignals = vi.fn(async (): Promise<SignalsDoc> => ({
      schema: 'signals/v1',
      signals: [],
      sources: [],
      notes: [],
    }));
    const listAgents = vi.fn(async (_opts?: ListAgentsOptions) => ({
      schema: 'agents-list/v1' as const,
      rows: SAMPLE_ROWS,
      notes: [],
    }));

    const client = createFakeHubClient({
      transport: 'http',
      querySource,
      getFleetMetrics,
      getMetrics,
      listSignals,
      listAgents,
    });
    const { Wrapper } = makeWrapper(client);

    const dispatched: A2uiMessage[] = [];
    const queries: ExtractedSurfaceQuery[] = [
      {
        componentId: 'card-spend',
        binding: {
          '@call': 'acc.query',
          args: {
            source: 'fleet_metrics',
            measure: 'spend',
            groupBy: 'none',
            scope: { '@path': '/scope' },
          },
        },
      },
    ];

    renderHook(
      () =>
        useSurfaceDataBinding({
          surfaceId: 'surface-fleet-only',
          dispatch: (msg) => dispatched.push(msg),
          queries,
          scope: DEFAULT_VIEW_SCOPE,
        }),
      { wrapper: Wrapper },
    );

    await waitFor(() => {
      expect(dispatched.some((m) => 'updateDataModel' in m && m.updateDataModel.path === '/data/card-spend')).toBe(
        true,
      );
    });

    expect(querySource).toHaveBeenCalledTimes(1);
    expect(querySource).toHaveBeenCalledWith(
      'fleet_metrics',
      expect.objectContaining({ measure: ['spend'], range: '7d' }),
      expect.anything(),
    );
    expect(getFleetMetrics).not.toHaveBeenCalled();
    expect(getMetrics).not.toHaveBeenCalled();
    expect(listSignals).not.toHaveBeenCalled();
    expect(listAgents).toHaveBeenCalled();
    for (const call of listAgents.mock.calls) {
      expect(call[0]?.unlisted).not.toBe(true);
    }

    const spendMsg = [...dispatched]
      .reverse()
      .find((m) => 'updateDataModel' in m && m.updateDataModel.path === '/data/card-spend');
    expect(spendMsg && 'updateDataModel' in spendMsg).toBe(true);
    if (spendMsg && 'updateDataModel' in spendMsg) {
      const reading = spendMsg.updateDataModel.value as DataSourceReading;
      expect(reading.source).toBe('fleet_metrics');
      expect(reading.measureId).toBe('spend');
      expect(reading.value).toBe(18.4);
      expect(reading.displayValue).toBe('$18.40');
      expect(reading.hasValue).toBe(true);
    }
  });

  it('progressively dispatches /data/<componentId> as soon as fleet_metrics settles while core.signals is still pending', async () => {
    let resolveSignals!: (doc: SourceQueryDoc) => void;
    const signalsPromise = new Promise<SourceQueryDoc>((resolve) => {
      resolveSignals = resolve;
    });

    const querySource = vi.fn(async (source: string) => {
      if (source === 'core.signals') return signalsPromise;
      return makeFleetQueryDoc();
    });

    const client = createFakeHubClient({
      transport: 'http',
      querySource,
      listAgents: async () => ({ schema: 'agents-list/v1', rows: SAMPLE_ROWS, notes: [] }),
    });
    const { Wrapper } = makeWrapper(client);

    const dispatched: A2uiMessage[] = [];
    const queries: ExtractedSurfaceQuery[] = [
      {
        componentId: 'card-spend',
        binding: {
          '@call': 'acc.query',
          args: { source: 'fleet_metrics', measure: 'spend', groupBy: 'none', scope: { '@path': '/scope' } },
        },
      },
      {
        componentId: 'card-signals',
        binding: {
          '@call': 'acc.query',
          args: { source: 'signals', measure: 'open_signals', groupBy: 'none', scope: { '@path': '/scope' } },
        },
      },
    ];

    const { result } = renderHook(
      () =>
        useSurfaceDataBinding({
          surfaceId: 'surface-progressive',
          dispatch: (msg) => dispatched.push(msg),
          queries,
          scope: DEFAULT_VIEW_SCOPE,
        }),
      { wrapper: Wrapper },
    );

    await waitFor(() => {
      expect(dispatched.some((m) => 'updateDataModel' in m && m.updateDataModel.path === '/data/card-spend')).toBe(
        true,
      );
    });

    // signals is still pending while fleet_metrics already dispatched!
    expect(dispatched.some((m) => 'updateDataModel' in m && m.updateDataModel.path === '/data/card-signals')).toBe(
      false,
    );
    expect(result.current.loadingSources.has('signals')).toBe(true);
    expect(result.current.loadingSources.has('core.signals')).toBe(true);
    expect(result.current.loadingSources.has('fleet_metrics')).toBe(false);

    await act(async () => {
      resolveSignals({
        schema: 'source-query/v1',
        source: 'core.signals',
        range: '7d',
        start: '2026-11-27T00:00:00Z',
        end: '2026-12-04T00:00:00Z',
        measures: [
          {
            id: 'active_issues',
            label: 'Active issues',
            unit: 'count',
            kind: 'stock',
            value: 1,
            basis: { kind: 'measured', source: 'signals', label: 'Signals feed' },
          },
        ],
        notes: [],
      });
    });

    await waitFor(() => {
      expect(dispatched.some((m) => 'updateDataModel' in m && m.updateDataModel.path === '/data/card-signals')).toBe(
        true,
      );
    });
    expect(result.current.loadingSources.size).toBe(0);
    const sigMsg = dispatched.find((m) => 'updateDataModel' in m && m.updateDataModel.path === '/data/card-signals');
    if (sigMsg && 'updateDataModel' in sigMsg) {
      const reading = sigMsg.updateDataModel.value as DataSourceReading;
      expect(reading.value).toBe(1);
      expect(reading.displayValue).toBe('1');
    }
  });

  it('does not poison SWR cache on unread/unmeasured responses or query errors, and prunes removed cards in surfaceStore', async () => {
    const querySource = vi.fn(async (source: string): Promise<SourceQueryDoc> => {
      if (source === 'ext.broken') {
        throw new Error('upstream 503');
      }
      return {
        schema: 'source-query/v1',
        source,
        range: '7d',
        start: '2026-11-27T00:00:00Z',
        end: '2026-12-04T00:00:00Z',
        measures: [
          {
            id: 'tokens',
            label: 'Tokens',
            unit: 'tokens',
            kind: 'flow',
            value: null,
            basis: { kind: 'unmeasured', source: 'cloud_trace', label: 'Cloud Trace unavailable' },
          },
        ],
        unread: [{ source: 'cloud_trace', reason: 'Cloud Trace API disabled' }],
        notes: [],
      };
    });

    const client = createFakeHubClient({
      transport: 'http',
      querySource,
      listAgents: async () => ({ schema: 'agents-list/v1', rows: SAMPLE_ROWS, notes: [] }),
    });
    const { Wrapper } = makeWrapper(client);

    const dispatched: A2uiMessage[] = [];
    const queries: ExtractedSurfaceQuery[] = [
      {
        componentId: 'c-unmeasured',
        binding: { '@call': 'acc.query', args: { source: 'fleet_metrics', measure: 'tokens', scope: { '@path': '/scope' } } },
      },
      {
        componentId: 'c-errored',
        binding: { '@call': 'acc.query', args: { source: 'ext.broken', measure: 'latency', scope: { '@path': '/scope' } } },
      },
    ];

    renderHook(
      () =>
        useSurfaceDataBinding({
          surfaceId: 'surface-errors',
          dispatch: (msg) => dispatched.push(msg),
          queries,
          scope: DEFAULT_VIEW_SCOPE,
        }),
      { wrapper: Wrapper },
    );

    await waitFor(() => {
      expect(dispatched.some((m) => 'updateDataModel' in m && m.updateDataModel.path === '/data/c-unmeasured')).toBe(true);
      expect(dispatched.some((m) => 'updateDataModel' in m && m.updateDataModel.path === '/data/c-errored')).toBe(true);
    });

    const errMsg = dispatched.find((m) => 'updateDataModel' in m && m.updateDataModel.path === '/data/c-errored');
    if (errMsg && 'updateDataModel' in errMsg) {
      const reading = errMsg.updateDataModel.value as DataSourceReading;
      expect(reading.displayValue).toBe('\u2013');
      expect(reading.unreadReason).toContain('upstream 503');
    }

    // Neither unread/null nor errored readings should be persisted into SWR cache.
    expect(getSwrReadings('fleet_metrics', DEFAULT_VIEW_SCOPE)).toBeNull();
    expect(getSwrReadings('ext.broken', DEFAULT_VIEW_SCOPE)).toBeNull();

    // Verify A2uiSurfaceStore prunes deleted cards on full root replacement.
    const store = createA2uiSurfaceStore({
      createSurface: {
        surfaceId: 'view:prune-test',
        catalogId: 'https://acc.dev/catalog/v1',
        components: [
          { id: 'root', component: 'Section', children: ['board-1'] },
          { id: 'board-1', component: 'Board', children: ['c1', 'c2'] },
          { id: 'c1', component: 'Scorecard', binding: { '@call': 'acc.query', args: { source: 'fleet_metrics', measure: 'spend', scope: { '@path': '/scope' } } } },
          { id: 'c2', component: 'Scorecard', binding: { '@call': 'acc.query', args: { source: 'fleet_metrics', measure: 'tokens', scope: { '@path': '/scope' } } } },
        ],
      },
    });
    expect(store.extractSurfaceQueries().map((q) => q.componentId)).toEqual(['c1', 'c2']);
    store.dispatch({
      updateComponents: {
        surfaceId: 'view:prune-test',
        components: [
          { id: 'root', component: 'Section', children: ['board-1'] },
          { id: 'board-1', component: 'Board', children: ['c1'] },
          { id: 'c1', component: 'Scorecard', binding: { '@call': 'acc.query', args: { source: 'fleet_metrics', measure: 'spend', scope: { '@path': '/scope' } } } },
        ],
      },
    });
    expect(store.extractSurfaceQueries().map((q) => q.componentId)).toEqual(['c1']);
  });

  it('supports pluggable custom DataSourceProviders through registerDataSourceProvider', async () => {
    const unregister = registerDataSourceProvider({
      id: 'gcp.monitoring',
      matches: (sourceId) => sourceId === 'gcp.monitoring',
      describe: () => [
        {
          id: 'gcp.monitoring',
          label: 'Cloud Monitoring Custom',
          description: 'Custom GCP Cloud Monitoring metrics',
          kind: 'external',
          readiness: 'ready',
          measures: [
            {
              id: 'container_cpu',
              label: 'Container CPU',
              description: 'Mean container CPU utilization',
              category: 'reliability',
              supportedKinds: ['kpi', 'time_series'],
              defaultKind: 'kpi',
              supportedGroupBy: ['none', 'agent'],
              defaultGroupBy: 'none',
              defaultWidth: 'third',
              provenance: 'live',
              unit: '%',
            },
          ],
          dimensions: [
            { id: 'none', label: 'None (overall)' },
            { id: 'agent', label: 'Agent' },
          ],
        },
      ],
      resolve: (args) => ({
        reading: {
          measureId: args.measure,
          source: args.source,
          provenance: 'live',
          value: 63.2,
          displayValue: '63.2%',
          unit: '%',
          basisLabel: 'Cloud Monitoring Custom',
        },
        shouldPersist: false,
      }),
    });

    try {
      const descriptors = buildDataSourceDescriptors(null);
      const customDesc = descriptors.find((d) => d.id === 'gcp.monitoring');
      expect(customDesc?.label).toBe('Cloud Monitoring Custom');
      expect(customDesc?.measures.map((m) => m.id)).toEqual(['container_cpu']);

      const client = createFakeHubClient({ transport: 'http' });
      const { Wrapper } = makeWrapper(client);
      const dispatched: A2uiMessage[] = [];

      renderHook(
        () =>
          useSurfaceDataBinding({
            surfaceId: 'surface-custom-provider',
            dispatch: (msg) => dispatched.push(msg),
            queries: [
              {
                componentId: 'card-cpu',
                binding: {
                  '@call': 'acc.query',
                  args: { source: 'gcp.monitoring', measure: 'container_cpu', scope: { '@path': '/scope' } },
                },
              },
            ],
            scope: DEFAULT_VIEW_SCOPE,
          }),
        { wrapper: Wrapper },
      );

      await waitFor(() => {
        expect(dispatched.some((m) => 'updateDataModel' in m && m.updateDataModel.path === '/data/card-cpu')).toBe(
          true,
        );
      });

      const cpuMsg = dispatched.find((m) => 'updateDataModel' in m && m.updateDataModel.path === '/data/card-cpu');
      if (cpuMsg && 'updateDataModel' in cpuMsg) {
        const reading = cpuMsg.updateDataModel.value as DataSourceReading;
        expect(reading.source).toBe('gcp.monitoring');
        expect(reading.displayValue).toBe('63.2%');
      }
    } finally {
      unregister();
    }
    expect(buildDataSourceDescriptors(null).some((d) => d.id === 'gcp.monitoring')).toBe(false);
  });

  it('prefetchSurfaceSources prefetches canonical source-query batches without waking legacy endpoints', async () => {
    const querySource = vi.fn(async (source: string): Promise<SourceQueryDoc> => ({
      schema: 'source-query/v1',
      source,
      range: '1d',
      start: '2026-12-03T00:00:00Z',
      end: '2026-12-04T00:00:00Z',
      measures: [],
      notes: [],
    }));
    const getFleetMetrics = vi.fn();
    const getMetrics = vi.fn();
    const listSignals = vi.fn();
    const listAgents = vi.fn(async () => ({
      schema: 'agents-list/v1' as const,
      rows: SAMPLE_ROWS,
      notes: [],
    }));

    const client = createFakeHubClient({
      transport: 'http',
      querySource,
      getFleetMetrics,
      getMetrics,
      listSignals,
      listAgents,
    });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    const signalsOnlySurface: A2uiCreateSurfaceMessage = {
      createSurface: {
        surfaceId: 'view:signals-only',
        catalogId: 'https://acc.dev/catalog/v1',
        dataModel: { scope: { agents: [], env: 'all', range: '1d' } },
        components: [
          {
            id: 'card-sig',
            component: 'Scorecard',
            binding: {
              '@call': 'acc.query',
              args: { source: 'signals', measure: 'open_signals', groupBy: 'none', scope: { '@path': '/scope' } },
            },
          },
        ],
      },
    };

    prefetchSurfaceSources(signalsOnlySurface, qc, client);

    await waitFor(() => expect(querySource).toHaveBeenCalledTimes(1));
    expect(querySource).toHaveBeenCalledWith(
      'core.signals',
      expect.objectContaining({ measure: ['active_issues'], range: '1d' }),
      expect.anything(),
    );
    expect(getFleetMetrics).not.toHaveBeenCalled();
    expect(getMetrics).not.toHaveBeenCalled();
    expect(listSignals).not.toHaveBeenCalled();
    expect(listAgents).not.toHaveBeenCalled();
  });

  it('persists SWR readings with 5-minute TTL and 32-entry LRU bound without raw storage access', () => {
    const reading: DataSourceReading = {
      measureId: 'spend',
      source: 'fleet_metrics',
      provenance: 'live',
      value: 10,
      displayValue: '$10.00',
      basisLabel: 'Cloud Monitoring',
    };
    const key = queryReadingKey({ measure: 'spend', groupBy: 'none' });
    const t0 = 1_700_000_000_000;

    setSwrReadings('fleet_metrics', DEFAULT_VIEW_SCOPE, { [key]: reading }, t0);
    expect(localStorage.getItem(SWR_STORAGE_KEY)).toBeTruthy();
    expect(getSwrReadings('fleet_metrics', DEFAULT_VIEW_SCOPE, t0 + 1000)?.[key]?.value).toBe(10);
    expect(getSwrReadings('fleet_metrics', DEFAULT_VIEW_SCOPE, t0 + SWR_TTL_MS + 1)).toBeNull();

    // Verify 32-entry LRU eviction.
    for (let i = 0; i < SWR_MAX_ENTRIES + 5; i += 1) {
      setSwrReadings('fleet_metrics', { agents: [`agent-${i}`], env: 'all', range: '7d' }, { [key]: reading }, t0 + i);
    }
    expect(getSwrReadings('fleet_metrics', { agents: ['agent-0'], env: 'all', range: '7d' }, t0 + 100)).toBeNull();
    expect(
      getSwrReadings('fleet_metrics', { agents: [`agent-${SWR_MAX_ENTRIES + 4}`], env: 'all', range: '7d' }, t0 + 100)?.[
        key
      ]?.value,
    ).toBe(10);
  });

  it('discovers static measures from source-status/v1 even outside edit mode without waking /metrics or /catalog', async () => {
    const getMetrics = vi.fn(async (): Promise<MetricsDoc> => ({
      schema: 'metrics/v1',
      window: '7d',
      metrics: [],
      rows: [],
      notes: [],
    }));
    const getSourceCatalog = vi.fn(async (source: string): Promise<SourceCatalogDoc> => ({
      schema: 'source-catalog/v1',
      source,
      measures: [],
      notes: [],
    }));
    const listSources = vi.fn(async (): Promise<SourceStatusDoc> => ({
      schema: 'source-status/v1',
      project: 'acme-prod',
      sources: [
        {
          id: 'cloud_monitoring',
          label: 'Cloud Monitoring',
          kind: 'builtin',
          category: 'reliability',
          status: 'ready',
          feeds: ['requests'],
          dynamic_catalog: false,
          measures: [{ id: 'requests', label: 'Requests', unit: 'count', kind: 'count', dimensions: ['agent', 'env'] }],
          requirements: [],
        },
        {
          id: 'ext.substrate',
          label: 'Substrate',
          kind: 'extension',
          category: 'cost',
          status: 'ready',
          feeds: ['run_spend'],
          dynamic_catalog: false,
          measures: [{ id: 'run_spend', label: 'Run spend', unit: 'usd', kind: 'flow', dimensions: ['agent'] }],
          requirements: [],
        },
      ],
      notes: [],
    }));

    const client = createFakeHubClient({
      transport: 'http',
      listSources,
      getMetrics,
      getSourceCatalog,
    });
    const { Wrapper } = makeWrapper(client);

    const { result } = renderHook(
      () =>
        useSurfaceDataBinding({
          surfaceId: 'surface-static-catalog',
          dispatch: vi.fn(),
          queries: [],
          scope: DEFAULT_VIEW_SCOPE,
          catalogActive: false,
        }),
      { wrapper: Wrapper },
    );

    await waitFor(() => {
      const sub = result.current.descriptors.find((d) => d.id === 'ext.substrate');
      expect(sub?.measures.map((m) => m.id)).toEqual(['run_spend']);
      expect(sub?.kind).toBe('extension');
      expect(sub?.dynamicCatalog).toBe(false);
    });

    expect(getMetrics).not.toHaveBeenCalled();
    expect(getSourceCatalog).not.toHaveBeenCalled();
  });

  it('lazily fetches /catalog only when discoverDynamicCatalogs or refreshDynamicCatalogs is invoked', async () => {
    const listSources = vi.fn(async (): Promise<SourceStatusDoc> => ({
      schema: 'source-status/v1',
      project: 'acme-prod',
      sources: [
        {
          id: 'ext.datadog',
          label: 'Datadog',
          kind: 'extension',
          category: 'reliability',
          status: 'ready',
          feeds: [],
          dynamic_catalog: true,
          measures: [],
          requirements: [],
        },
      ],
      notes: [],
    }));
    const getSourceCatalog = vi.fn(async (source: string): Promise<SourceCatalogDoc> => ({
      schema: 'source-catalog/v1',
      source,
      measures: [
        {
          id: 'request_rate',
          label: 'Request rate',
          unit: 'custom',
          unit_label: 'req/s',
          kind: 'flow',
          dimensions: ['service', 'region'],
          caveats: ['Sampled at 1m intervals'],
        },
      ],
      cached_at: '2026-12-07T00:00:00Z',
      notes: [],
    }));

    const client = createFakeHubClient({
      transport: 'http',
      listSources,
      getSourceCatalog,
    });
    const { Wrapper } = makeWrapper(client);

    const { result } = renderHook(
      () =>
        useSurfaceDataBinding({
          surfaceId: 'surface-dynamic-catalog',
          dispatch: vi.fn(),
          queries: [],
          scope: DEFAULT_VIEW_SCOPE,
          catalogActive: true,
        }),
      { wrapper: Wrapper },
    );

    await waitFor(() => {
      expect(result.current.hasDynamicCatalogSources).toBe(true);
      const dd = result.current.descriptors.find((d) => d.id === 'ext.datadog');
      expect(dd?.dynamicCatalog).toBe(true);
      expect(dd?.measures).toEqual([]);
    });

    expect(getSourceCatalog).not.toHaveBeenCalled();

    act(() => {
      result.current.discoverDynamicCatalogs?.();
    });

    await waitFor(() => {
      const dd = result.current.descriptors.find((d) => d.id === 'ext.datadog');
      expect(dd?.measures.map((m) => m.id)).toEqual(['request_rate']);
      expect(dd?.measures[0]?.unit).toBe('req/s');
      expect(dd?.dimensions.map((d) => d.id)).toEqual(['none', 'service', 'region']);
    });
    expect(getSourceCatalog).toHaveBeenCalledTimes(1);
    expect(getSourceCatalog).toHaveBeenCalledWith('ext.datadog', undefined, expect.anything());

    act(() => {
      result.current.refreshDynamicCatalogs?.();
    });

    await waitFor(() => {
      expect(getSourceCatalog).toHaveBeenCalledTimes(2);
    });
    expect(getSourceCatalog).toHaveBeenLastCalledWith('ext.datadog', { refresh: true }, expect.anything());
  });

  it('batches /query by (source, groupBy, scope), renders custom unit_label + open buckets, and prefetches open sources', async () => {
    const querySource = vi.fn(async (source: string, query?: SourceQueryParams): Promise<SourceQueryDoc> => {
      if (query?.group_by === 'service') {
        return {
          schema: 'source-query/v1',
          source,
          range: '7d',
          start: '2026-11-30T00:00:00Z',
          end: '2026-12-07T00:00:00Z',
          group_by: 'service',
          measures: [
            {
              id: 'request_rate',
              label: 'Request rate',
              unit: 'custom',
              unit_label: 'req/s',
              kind: 'flow',
              value: 142,
              basis: { kind: 'reported', source: 'ext.datadog', label: 'Datadog APM', caveats: ['1m rollup'] },
              buckets: [
                { key: 'checkout-api', label: 'checkout-api', value: 98, share: 0.69 },
                { key: 'search-api', label: 'search-api', value: 44, share: 0.31 },
              ],
            },
          ],
          notes: [],
        };
      }
      return {
        schema: 'source-query/v1',
        source,
        range: '7d',
        start: '2026-11-30T00:00:00Z',
        end: '2026-12-07T00:00:00Z',
        measures: [
          {
            id: 'error_rate',
            label: 'Error rate',
            unit: 'ratio',
            kind: 'ratio',
            value: null,
            basis: { kind: 'unmeasured', source: 'ext.datadog', label: 'Datadog APM' },
          },
          {
            id: 'request_rate',
            label: 'Request rate',
            unit: 'custom',
            unit_label: 'req/s',
            kind: 'flow',
            value: 142,
            basis: { kind: 'reported', source: 'ext.datadog', label: 'Datadog APM' },
          },
        ],
        unread: [{ source: 'ext.datadog', reason: 'API rate limit on error_rate' }],
        notes: [],
      };
    });
    const listAgents = vi.fn(async () => ({ schema: 'agents-list/v1' as const, rows: SAMPLE_ROWS, notes: [] }));

    const client = createFakeHubClient({
      transport: 'http',
      querySource,
      listAgents,
    });
    const { Wrapper, queryClient } = makeWrapper(client);

    const dispatched: A2uiMessage[] = [];
    const queries: ExtractedSurfaceQuery[] = [
      {
        componentId: 'c1',
        binding: { '@call': 'acc.query', args: { source: 'ext.datadog', measure: 'request_rate', groupBy: 'none', scope: { '@path': '/scope' } } },
      },
      {
        componentId: 'c2',
        binding: { '@call': 'acc.query', args: { source: 'ext.datadog', measure: 'error_rate', groupBy: 'none', scope: { '@path': '/scope' } } },
      },
      {
        componentId: 'c3',
        binding: { '@call': 'acc.query', args: { source: 'ext.datadog', measure: 'request_rate', groupBy: 'service', scope: { '@path': '/scope' } } },
      },
    ];

    renderHook(
      () =>
        useSurfaceDataBinding({
          surfaceId: 'surface-batched-open',
          dispatch: (msg) => dispatched.push(msg),
          queries,
          scope: DEFAULT_VIEW_SCOPE,
        }),
      { wrapper: Wrapper },
    );

    await waitFor(() => {
      expect(dispatched.some((m) => 'updateDataModel' in m && m.updateDataModel.path === '/data/c1')).toBe(true);
      expect(dispatched.some((m) => 'updateDataModel' in m && m.updateDataModel.path === '/data/c2')).toBe(true);
      expect(dispatched.some((m) => 'updateDataModel' in m && m.updateDataModel.path === '/data/c3')).toBe(true);
    });

    // Two distinct (source, groupBy) groups => exactly 2 batched calls for 3 widgets, and 0 listAgents calls.
    expect(querySource).toHaveBeenCalledTimes(2);
    expect(querySource).toHaveBeenCalledWith(
      'ext.datadog',
      expect.objectContaining({ measure: ['error_rate', 'request_rate'], range: '7d' }),
      expect.anything(),
    );
    expect(querySource).toHaveBeenCalledWith(
      'ext.datadog',
      expect.objectContaining({ measure: ['request_rate'], group_by: 'service', range: '7d' }),
      expect.anything(),
    );
    expect(listAgents).not.toHaveBeenCalled();

    const c1Msg = dispatched.find((m) => 'updateDataModel' in m && m.updateDataModel.path === '/data/c1');
    if (c1Msg && 'updateDataModel' in c1Msg) {
      const reading = c1Msg.updateDataModel.value as DataSourceReading;
      expect(reading.displayValue).toBe('142 req/s');
      expect(reading.unit).toBe('req/s');
    }

    const c2Msg = dispatched.find((m) => 'updateDataModel' in m && m.updateDataModel.path === '/data/c2');
    if (c2Msg && 'updateDataModel' in c2Msg) {
      const reading = c2Msg.updateDataModel.value as DataSourceReading;
      expect(reading.displayValue).toBe('\u2013');
      expect(reading.basisLabel).toContain('API rate limit on error_rate');
    }

    const c3Msg = dispatched.find((m) => 'updateDataModel' in m && m.updateDataModel.path === '/data/c3');
    if (c3Msg && 'updateDataModel' in c3Msg) {
      const reading = c3Msg.updateDataModel.value as DataSourceReading;
      expect(reading.breakdown?.map((b) => [b.label, b.displayValue])).toEqual([
        ['checkout-api', '98 req/s'],
        ['search-api', '44 req/s'],
      ]);
      expect(reading.basisLabel).toContain('1m rollup');
    }

    // Verify prefetchSurfaceSources also batches open-source queries without calling listAgents.
    querySource.mockClear();
    queryClient.clear();
    const openSurface: A2uiCreateSurfaceMessage = {
      createSurface: {
        surfaceId: 'view:open-prefetch',
        catalogId: 'https://acc.dev/catalog/v1',
        dataModel: { scope: { agents: [], env: 'all', range: '1d' } },
        components: [
          {
            id: 'c-pf-1',
            component: 'Scorecard',
            binding: { '@call': 'acc.query', args: { source: 'ext.datadog', measure: 'request_rate', groupBy: 'none', scope: { '@path': '/scope' } } },
          },
          {
            id: 'c-pf-2',
            component: 'Scorecard',
            binding: { '@call': 'acc.query', args: { source: 'ext.datadog', measure: 'error_rate', groupBy: 'none', scope: { '@path': '/scope' } } },
          },
        ],
      },
    };
    prefetchSurfaceSources(openSurface, queryClient, client);
    await waitFor(() => expect(querySource).toHaveBeenCalledTimes(1));
    expect(querySource).toHaveBeenCalledWith(
      'ext.datadog',
      expect.objectContaining({ measure: ['error_rate', 'request_rate'], range: '1d' }),
      expect.anything(),
    );
  });
});

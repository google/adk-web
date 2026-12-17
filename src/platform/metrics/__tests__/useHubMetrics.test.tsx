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

// The merged metrics the views read (`useHubMetrics`): all of them in a hub build, which bundles no extension manifests
// to switch off, and without an extension's share once the person turns that extension off, as its rows go.
import React from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import { QueryClient } from '@tanstack/react-query';
import type { MetricsDoc } from '../../../hub/index.ts';
import { HAS_OPTIONAL_MODULES } from '../../../hub/testing/index.ts';

const FLEET = 'acme/us-central1-a/c/acli-substrate';
const DOC: MetricsDoc = {
  schema: 'metrics/v1',
  window: '7d',
  metrics: [
    {
      id: 'spend',
      label: 'Spend',
      unit: 'usd',
      aggregate: 'sum',
      total: 30,
      sources: [
        { extension: 'substrate', label: 'Substrate', fleet: FLEET, total: 1.6 },
        { extension: 'billing', label: 'Billing', fleet: null, total: 28.4 },
      ],
    },
  ],
  rows: [
    { agent: 'ivy', env: null, extension: 'substrate', fleet: FLEET, values: { spend: 1.6 } },
    { agent: 'web', env: null, extension: 'billing', fleet: null, values: { spend: 28.4 } },
  ],
  notes: [],
};

async function readMetrics(demo: boolean, turnOff?: string): Promise<MetricsDoc | null> {
  vi.resetModules();
  vi.stubGlobal('__ACC_DEMO__', demo);
  const { createFakeHubClient } = await import('../../../hub/testing/index.ts');
  const { PlatformQueryProvider } = await import('../../query/index.ts');
  const { useHubMetrics } = await import('../useHubMetrics.ts');
  const { ExtensionHostProvider, createExtensionHost } = await import('../../extensions/index.ts');
  const host = createExtensionHost();
  if (turnOff) host.toggleExtension(turnOff, false);
  const hub = createFakeHubClient({ transport: 'http', getMetrics: async () => DOC });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <PlatformQueryProvider client={hub} queryClient={client}>
      <ExtensionHostProvider host={host}>{children}</ExtensionHostProvider>
    </PlatformQueryProvider>
  );
  const { result } = renderHook(() => useHubMetrics(), { wrapper });
  await waitFor(() => expect(result.current).not.toBeNull());
  return result.current;
}

// Warm Vite's module transform cache outside per-test 5s timeouts; tests call vi.resetModules() before re-importing.
beforeAll(async () => {
  await Promise.all([
    import('../../../hub/testing/index.ts'),
    import('../../query/index.ts'),
    import('../useHubMetrics.ts'),
    import('../../extensions/index.ts'),
  ]);
}, 20_000);

describe('metrics of an extension the person turned off', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('keeps every share in a hub build, which bundles no extension to switch off', async () => {
    const doc = await readMetrics(false);
    expect(doc!.metrics[0].total).toBe(30);
    expect(doc!.rows.map((r) => r.agent)).toEqual(['ivy', 'web']);
  });

  it.skipIf(!HAS_OPTIONAL_MODULES)("drops the extension's share, total and rows once it is off", async () => {
    const doc = await readMetrics(true, 'ax-substrate');
    expect(doc!.metrics[0].sources.map((s) => s.label)).toEqual(['Billing']);
    expect(doc!.metrics[0].total).toBe(28.4);
    expect(doc!.rows.map((r) => r.agent)).toEqual(['web']);
  });
});

describe('useHubMetricsPending', () => {
  afterEach(() => {
    cleanup();
    vi.resetModules();
  });

  it('is true while the first read is out, false once it lands, and false for a disabled read', async () => {
    const { createFakeHubClient } = await import('../../../hub/testing/index.ts');
    const { PlatformQueryProvider } = await import('../../query/index.ts');
    const { useHubMetricsPending } = await import('../useHubMetrics.ts');
    let release!: () => void;
    const hub = createFakeHubClient({ transport: 'http', getMetrics: () => new Promise<MetricsDoc>((r) => (release = () => r(DOC))) });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <PlatformQueryProvider client={hub} queryClient={client}>{children}</PlatformQueryProvider>
    );
    const on = renderHook(() => useHubMetricsPending(), { wrapper });
    const other = new QueryClient();
    const off = renderHook(() => useHubMetricsPending('7d', false), {
      wrapper: ({ children }) => <PlatformQueryProvider client={hub} queryClient={other}>{children}</PlatformQueryProvider>,
    });
    await waitFor(() => expect(on.result.current).toBe(true));
    expect(off.result.current).toBe(false);
    release();
    await waitFor(() => expect(on.result.current).toBe(false));
  });
});

describe('useMetricColumns', () => {
  afterEach(() => {
    cleanup();
    localStorage.clear();
  });

  it("keeps the last read's columns while the next first read is out, then the read's own", async () => {
    const { useMetricColumns } = await import('../useHubMetrics.ts');
    const { result, rerender } = renderHook(({ doc, pending }: { doc: MetricsDoc | null; pending: boolean }) => useMetricColumns(doc, pending), {
      initialProps: { doc: null as MetricsDoc | null, pending: true },
    });
    expect(result.current).toEqual([]);
    rerender({ doc: DOC, pending: false });
    expect(result.current.map((c) => c.unit)).toEqual(['usd']);
    // A fresh page: the read is out again, and the table keeps the Spend column it had.
    const next = renderHook(() => useMetricColumns(null, true));
    expect(next.result.current.map((c) => c.unit)).toEqual(['usd']);
    // A failed read (null) shows no columns but keeps the remembered shape; a fleet's narrower page records nothing.
    rerender({ doc: null, pending: false });
    expect(result.current).toEqual([]);
    renderHook(() => useMetricColumns({ ...DOC, rows: [] }, false, false));
    expect(renderHook(() => useMetricColumns(null, true)).result.current.map((c) => c.unit)).toEqual(['usd']);
    // A read with nothing measured forgets it.
    renderHook(() => useMetricColumns({ ...DOC, rows: [] }, false));
    expect(renderHook(() => useMetricColumns(null, true)).result.current).toEqual([]);
  });
});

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

import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ListSignalsOptions, SignalRecord, SignalsDoc, SignalsQuery } from '../../../hub/index.ts';
import { createFakeHubClient } from '../../../hub/testing/index.ts';
import { createTestQueryWrapper } from '../../query/index.ts';
import { useSignals } from '../index.ts';

afterEach(() => {
  cleanup();
});

const SAMPLE_SIGNAL: SignalRecord = {
  id: 'ext:acme-scanner:drift-42',
  agent: 'checkout_assistant',
  env: 'prod',
  category: 'governance',
  kind: 'acme-scanner.prompt_drift.v2',
  severity: 'high',
  title: 'System prompt hash drifted from signed release',
  reason: 'Deployed revision serves an unreviewed prompt override.',
  evidence: {
    metric: 'drift_score',
    value: 0.92,
    threshold: 0.1,
    detail: 'Detected on rev-0042',
  },
  links: {
    fix_route: '/agents/checkout_assistant/deployments',
    console_url: 'https://console.cloud.google.com/run',
    docs_url: 'https://cloud.google.com/docs/security',
  },
  source: 'acme-scanner',
  first_seen: '2026-11-23T08:00:00Z',
  last_seen: '2026-11-23T11:00:00Z',
  state: 'open',
  admitted_to_attention: true,
};

describe('useSignals', () => {
  it('lists signals through HubClient', async () => {
    const docOf = (): SignalsDoc => ({
      schema: 'signals/v1',
      signals: [SAMPLE_SIGNAL],
      sources: [{ source: 'acme-scanner', category: 'governance', status: 'ready', count: 1 }],
      notes: [],
    });
    const client = createFakeHubClient({
      transport: 'http',
      listSignals: async () => docOf(),
    });
    const wrapper = createTestQueryWrapper(client);
    const { result } = renderHook(() => useSignals({ view: 'all' }), { wrapper });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.signals[0].state).toBe('open');
  });

  it('shares one view=all request across unfiltered views and filters each view client-side', async () => {
    const alertSignal: SignalRecord = {
      ...SAMPLE_SIGNAL,
      id: 'alert:checkout:prod',
      category: 'reliability',
      kind: 'cloud-monitoring.alert',
      admitted_to_attention: false,
      state: 'open',
    };
    const resolvedAlert: SignalRecord = {
      ...alertSignal,
      id: 'alert:checkout:resolved',
      state: 'resolved',
    };
    const listSignals = vi.fn(
      async (_query?: SignalsQuery): Promise<SignalsDoc> => ({
        schema: 'signals/v1',
        signals: [SAMPLE_SIGNAL, alertSignal, resolvedAlert],
        sources: [{ source: 'acme-scanner', category: 'governance', status: 'ready', count: 1 }],
        notes: [],
      }),
    );
    const client = createFakeHubClient({ transport: 'http', listSignals });
    const wrapper = createTestQueryWrapper(client);

    const { result } = renderHook(
      () => ({
        all: useSignals({ view: 'all' }),
        alerts: useSignals({ view: 'alerts' }),
        attention: useSignals({ view: 'attention' }),
      }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.all.isSuccess).toBe(true));
    expect(listSignals).toHaveBeenCalledTimes(1);
    expect(listSignals).toHaveBeenCalledWith({ view: 'all' }, expect.anything());
    expect(result.current.all.data?.signals.map((s) => s.id)).toEqual([
      SAMPLE_SIGNAL.id,
      alertSignal.id,
      resolvedAlert.id,
    ]);
    expect(result.current.alerts.data?.signals.map((s) => s.id)).toEqual([alertSignal.id]);
    expect(result.current.attention.data?.signals.map((s) => s.id)).toEqual([SAMPLE_SIGNAL.id]);

    const { result: scoped } = renderHook(
      () => useSignals({ view: 'alerts', agent: 'checkout_assistant' }),
      { wrapper },
    );
    await waitFor(() => expect(scoped.current.isSuccess).toBe(true));
    expect(listSignals).toHaveBeenCalledTimes(2);
    expect(listSignals).toHaveBeenLastCalledWith(
      { view: 'alerts', agent: 'checkout_assistant' },
      expect.anything(),
    );
  });

  it('streams progressive signals and marks attentionSettled when attentionPending hits zero', async () => {
    let emit: ListSignalsOptions['onSignals'];
    let resolveFinal!: (doc: SignalsDoc) => void;
    const finalPromise = new Promise<SignalsDoc>((resolve) => {
      resolveFinal = resolve;
    });
    const listSignals = vi.fn(
      (_query?: SignalsQuery, _signal?: AbortSignal, options?: ListSignalsOptions): Promise<SignalsDoc> => {
        emit = options?.onSignals;
        return finalPromise;
      },
    );
    const client = createFakeHubClient({
      transport: 'http',
      supportsSignalsStream: true,
      listSignals,
    });
    const wrapper = createTestQueryWrapper(client);

    const { result } = renderHook(
      () => ({
        all: useSignals({ view: 'all' }),
        attention: useSignals({ view: 'attention' }),
      }),
      { wrapper },
    );

    await waitFor(() => expect(emit).toBeDefined());
    expect(result.current.attention.attentionSettled).toBe(false);
    expect(result.current.all.isStreaming).toBe(true);

    // Frame 1: fast non-empty/empty producer finishes, but attention producers are still pending.
    act(() => {
      emit?.(
        { schema: 'signals/v1', signals: [], sources: [{ source: 'deploy', category: 'deploy', status: 'ready', count: 0 }], notes: [] },
        { source: 'deploy', pending: 2, attentionPending: 1 },
      );
    });
    await waitFor(() => expect(result.current.attention.isPending).toBe(false));
    expect(result.current.attention.attentionSettled).toBe(false);
    expect(result.current.all.isStreaming).toBe(true);

    // Frame 2: last attention-eligible producer finishes while slow non-attention source (e.g. osv) is still pending.
    act(() => {
      emit?.(
        {
          schema: 'signals/v1',
          signals: [SAMPLE_SIGNAL],
          sources: [
            { source: 'deploy', category: 'deploy', status: 'ready', count: 0 },
            { source: 'acme-scanner', category: 'governance', status: 'ready', count: 1 },
          ],
          notes: [],
        },
        { source: 'acme-scanner', pending: 1, attentionPending: 0 },
      );
    });
    await waitFor(() => expect(result.current.attention.attentionSettled).toBe(true));
    expect(result.current.attention.data?.signals.map((s) => s.id)).toEqual([SAMPLE_SIGNAL.id]);
    expect(result.current.all.isStreaming).toBe(true);

    // Final result arrives: both streams finish cleanly.
    const osvSignal: SignalRecord = {
      ...SAMPLE_SIGNAL,
      id: 'osv:checkout:cve-1',
      category: 'security',
      kind: 'osv.cve',
      admitted_to_attention: false,
    };
    act(() => {
      resolveFinal({
        schema: 'signals/v1',
        signals: [SAMPLE_SIGNAL, osvSignal],
        sources: [
          { source: 'deploy', category: 'deploy', status: 'ready', count: 0 },
          { source: 'acme-scanner', category: 'governance', status: 'ready', count: 1 },
          { source: 'osv', category: 'security', status: 'ready', count: 1 },
        ],
        notes: [],
      });
    });
    await waitFor(() => expect(result.current.all.isStreaming).toBe(false));
    expect(result.current.attention.attentionSettled).toBe(true);
    expect(result.current.all.data?.signals.map((s) => s.id)).toEqual([SAMPLE_SIGNAL.id, osvSignal.id]);
    expect(result.current.attention.data?.signals.map((s) => s.id)).toEqual([SAMPLE_SIGNAL.id]);
  });
});

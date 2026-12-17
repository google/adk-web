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

import { cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FleetMetric, FleetMetricsDoc } from '../../../../hub/index.ts';
import { createFakeHubClient } from '../../../../hub/testing/index.ts';
import { resetAccHoverForTests } from '../../../../ui/shared/calm/hover.ts';
import { expectHoverAnatomy } from '../../../../ui/shared/calm/__tests__/hoverAnatomy.ts';
import { createTestQueryWrapper } from '../../../query/index.ts';
import { MetricReadout, formatReadoutValue, useFleetMetrics } from '../index.ts';

beforeEach(() => {
  resetAccHoverForTests();
});

afterEach(() => {
  cleanup();
  resetAccHoverForTests();
});

const SAMPLE_METRIC: FleetMetric = {
  id: 'latency_p95',
  label: 'p95 latency',
  unit: 'ms',
  kind: 'percentile',
  value: 1480,
  previous_value: 1320,
  delta: 130,
  basis: {
    kind: 'measured',
    source: 'cloud_monitoring',
    label: 'Request latency · Cloud Monitoring',
    caveats: ['Streaming responses reflect time to stream close.'],
  },
  coverage: { measured: 31, in_scope: 40 },
};

describe('MetricReadout', () => {
  it('keeps the card face calm at rest and shows the window, then basis, coverage and the prior figure as bullets, on hover only', () => {
    const { container } = render(<MetricReadout metric={SAMPLE_METRIC} range="7d" />);

    expect(screen.getByText('p95 latency')).toBeInTheDocument();
    expect(screen.getByText('1.5 s')).toBeInTheDocument();
    // Basis, coverage, window, and caveats are omitted from the card face at rest.
    expect(container.querySelector('[data-acc-readout-basis]')).toBeNull();
    expect(container.querySelector('[data-acc-readout-coverage]')).toBeNull();
    expect(container.querySelector('[data-acc-readout-caveats]')).toBeNull();
    expect(screen.queryByText('Measured: Request latency · Cloud Monitoring')).toBeNull();
    expect(screen.queryByText('31 of 40 agents measured')).toBeNull();
    expect(screen.queryByText('Streaming responses reflect time to stream close.')).toBeNull();

    const card = container.querySelector<HTMLElement>('#acc-metric-readout-latency_p95')!;
    fireEvent.pointerEnter(card.querySelector<HTMLElement>('[data-acc-status-hover-trigger="figure"]')!, { pointerType: 'mouse' });

    const hoverEl = document.querySelector<HTMLElement>('[data-acc-readout-hovercard]')!;
    expect(hoverEl).toBeTruthy();
    expectHoverAnatomy(hoverEl.firstElementChild as HTMLElement);
    expect(hoverEl.querySelector('[data-acc-readout-basis]')?.textContent).toBe('Measured: Request latency · Cloud Monitoring');
    expect(hoverEl.querySelector('[data-acc-readout-coverage]')?.textContent).toBe('31 of 40 agents measured');
    expect(hoverEl.querySelector('[data-acc-readout-window]')?.textContent).toBe('Last 7 days');
    expect(hoverEl.querySelector('[data-acc-readout-prior]')?.textContent).toBe('1.3 s in the prior 7 days');
    // Bullets, not label | value rows; the caveats stay off the card.
    expect(hoverEl.querySelectorAll('[data-hover-bullet]')).toHaveLength(3);
    expect(hoverEl.querySelector('dl, [data-hover-rows], [data-acc-readout-caveats]')).toBeNull();
    expect(hoverEl.textContent).not.toContain('Streaming responses reflect time to stream close.');
  });

  it('renders unmeasured dash at rest with explicit unmeasured basis in the hover card', () => {
    const { container } = render(
      <MetricReadout
        metric={{
          id: 'spend_mtd',
          label: 'Month to date',
          unit: 'usd',
          kind: 'stock',
          value: null,
          basis: { kind: 'unmeasured', source: 'billing', label: 'Billing export not enabled' },
          coverage: { measured: 0, in_scope: 12 },
        }}
        range="30d"
      />,
    );

    expect(screen.getByText('\u2013')).toBeInTheDocument();
    expect(container.querySelector('[data-acc-readout-basis]')).toBeNull();

    const card = container.querySelector<HTMLElement>('#acc-metric-readout-spend_mtd')!;
    fireEvent.pointerEnter(card.querySelector<HTMLElement>('[data-acc-status-hover-trigger="figure"]')!, { pointerType: 'mouse' });

    const hoverEl = document.querySelector<HTMLElement>('[data-acc-readout-hovercard]')!;
    expect(hoverEl.querySelector('[data-acc-readout-basis]')?.textContent).toBe('Unmeasured: Billing export not enabled');
    expect(hoverEl.querySelector('[data-acc-readout-coverage]')?.textContent).toBe('0 of 12 agents measured');
    expect(hoverEl.querySelector('[data-acc-readout-window]')?.textContent).toBe('Last 30 days');
  });
});

describe('useFleetMetrics', () => {
  it('reads fleet-metrics/v1 through the HubClient seam', async () => {
    const doc: FleetMetricsDoc = {
      schema: 'fleet-metrics/v1',
      range: '7d',
      start: '2026-11-16T00:00:00Z',
      end: '2026-11-23T00:00:00Z',
      metrics: [SAMPLE_METRIC],
      agents: [],
      notes: [],
    };
    const client = createFakeHubClient({
      transport: 'http',
      getFleetMetrics: async () => doc,
    });
    const wrapper = createTestQueryWrapper(client);
    const { result } = renderHook(() => useFleetMetrics({ range: '7d' }), { wrapper });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual(doc);
  });
});

describe('formatReadoutValue usd', () => {
  it('formats positive, zero, and negative USD amounts with consistent decimals and a leading minus sign', () => {
    expect(formatReadoutValue(0, 'usd')).toBe('$0.00');
    expect(formatReadoutValue(-0, 'usd')).toBe('$0.00');
    expect(formatReadoutValue(0.0042, 'usd')).toBe('$0.0042');
    expect(formatReadoutValue(-0.0042, 'usd')).toBe('-$0.0042');
    expect(formatReadoutValue(0.015, 'usd')).toBe('$0.015');
    expect(formatReadoutValue(-0.015, 'usd')).toBe('-$0.015');
    expect(formatReadoutValue(1, 'usd')).toBe('$1.00');
    expect(formatReadoutValue(-5, 'usd')).toBe('-$5.00');
    expect(formatReadoutValue(-150, 'usd')).toBe('-$150');
    expect(formatReadoutValue(-15_000, 'usd')).toBe('-$15K');
  });
});

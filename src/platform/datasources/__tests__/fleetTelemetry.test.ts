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

// A view's telemetry (the board's cards, a custom module's fallback) reads and writes every measure as the Manager
// sections do: a walk-through found a Cost & Cache board printing "$11521", "6530.99M" and a made-up
// gemini-2.5 split beside Cost & usage's "$11.5K", "6.5B" and the fleet's own models.
import { describe, expect, it } from 'vitest';
import { createFakeFleetHubClient } from '../../../hub/testing/createFakeHubClient.ts';
import { DEFAULT_VIEW_SCOPE } from '../../views/builtinViews.ts';
import { buildFleetTelemetryState, compactCount, fleetModelSplit, formatUsd } from '../../views/viewTelemetry.ts';

describe('the view telemetry writes figures as the sections do', () => {
  it('compacts large counts and dollars, and keeps cents on small dollars', () => {
    expect(compactCount(6_530_990_000)).toBe('6.5B');
    expect(compactCount(144_200)).toBe('144.2K');
    expect(compactCount(1_234)).toBe('1,234');
    expect(compactCount(12)).toBe('12');
    expect(formatUsd(11_521)).toBe('$11.5K');
    expect(formatUsd(1_898.4)).toBe('$1,898');
    expect(formatUsd(18.4)).toBe('$18.4');
    expect(formatUsd(3.08)).toBe('$3.08');
  });

  it('splits spend and tokens by the models the fleet names, never the preview weights', async () => {
    const client = createFakeFleetHubClient({ scenario: 'enterprise', now: Date.UTC(2026, 10, 8) });
    const [{ rows }, fleetDoc] = await Promise.all([client.listAgents(), client.getFleetMetrics({ range: '7d' })]);
    const state = buildFleetTelemetryState({
      allRows: rows,
      agentsLoading: false,
      isScenario: true,
      fleetDoc,
      metricsLoading: false,
      scope: DEFAULT_VIEW_SCOPE,
    });
    const spend = fleetModelSplit(state, 'spend');
    const tokens = fleetModelSplit(state, 'tokens');
    expect(spend?.length).toBeGreaterThan(0);
    expect(tokens?.length).toBeGreaterThan(0);
    // The rows' own models, largest first, each written like the section's figures.
    const models = new Set(rows.map((r) => r.model?.trim()).filter(Boolean));
    for (const item of spend!) {
      expect(models.has(item.label)).toBe(true);
      expect(item.displayValue).toBe(formatUsd(item.value));
    }
    const values = spend!.map((i) => i.value);
    expect([...values].sort((a, b) => b - a)).toEqual(values);
    // The headline figures use the same writing.
    expect(state.metrics.spend.displayValue).toBe(formatUsd(state.metrics.spend.value));
    expect(state.metrics.tokens.displayValue).toBe(compactCount(state.metrics.tokens.value));
  });
});

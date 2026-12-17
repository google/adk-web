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

// `ManagerHomeSlot` scopes the fleet reads below it to Manager Home's query only when that query asks for another read:
// a query equal to the scope above keeps the scope above, so a Builder add of a first Manager section does not render
// every fleet read on the page again.
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import {
  DEFAULT_FLEET_METRICS_QUERY,
  sameFleetMetricsQuery,
  useFleetMetricsScope,
} from '../../../../platform/metrics/readout/index.ts';
import type { FleetMetricsScope } from '../../../../platform/metrics/readout/fleetMetricsScope.tsx';
import { ManagerHomeSlot, type ManagerHomeData } from '../managerHomeContext.tsx';

afterEach(cleanup);

const seen: FleetMetricsScope[] = [];
const Reader: React.FC = () => {
  seen.push(useFleetMetricsScope());
  return null;
};
const dataWith = (query: ManagerHomeData['fleetMetricsScope']) => ({ fleetMetricsScope: query, fleetMetricsEnabled: true }) as unknown as ManagerHomeData;

describe('ManagerHomeSlot and the fleet metrics scope', () => {
  it('keeps the scope above when Manager Home asks for the same read (no team: 7 days, every agent)', () => {
    seen.length = 0;
    const { rerender } = render(
      <ManagerHomeSlot value={null} scopesMetrics={false}>
        <Reader />
      </ManagerHomeSlot>,
    );
    rerender(
      <ManagerHomeSlot value={dataWith({ range: '7d' })} scopesMetrics>
        <Reader />
      </ManagerHomeSlot>,
    );
    expect(seen.at(-1)!.query).toBe(DEFAULT_FLEET_METRICS_QUERY);
    // One scope object throughout: a reader under it sees no change.
    expect(seen.at(-1)).toBe(seen[0]);
  });

  it('takes Manager Home’s query when it narrows the read (a team’s agents)', () => {
    seen.length = 0;
    const team = { range: '7d' as const, agent: ['a', 'b'] };
    render(
      <ManagerHomeSlot value={dataWith(team)} scopesMetrics>
        <Reader />
      </ManagerHomeSlot>,
    );
    expect(seen.at(-1)!.query).toBe(team);
  });

  it('compares queries by what they ask for', () => {
    expect(sameFleetMetricsQuery({ range: '7d' }, { range: '7d' })).toBe(true);
    expect(sameFleetMetricsQuery({ range: '7d', agent: ['a'] }, { range: '7d', agent: ['a'] })).toBe(true);
    expect(sameFleetMetricsQuery({ range: '7d', agent: ['a'] }, { range: '7d' })).toBe(false);
    expect(sameFleetMetricsQuery({ range: '7d', project: 'p' }, { range: '7d' })).toBe(false);
    expect(sameFleetMetricsQuery({ range: '7d' }, { range: '30d' })).toBe(false);
  });
});

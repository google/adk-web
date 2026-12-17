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

// Tests for per-view pins, visit recency tracking, and recent-first ordering.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  ACC_VIEW_PINS_KEY,
  ACC_VISIT_TIMES_KEY,
  clearAccRecentVisits,
  clearAccViewPins,
  getAccViewPins,
  getAccVisitTimes,
  recordAccRecent,
  recordAccVisit,
  reloadAccNavLists,
  toggleAccViewPin,
} from '../pins.ts';
import { recencyOf, agentLastChangeOf, parseRowTimestamp, recentFirst } from '../recent.ts';
import type { AgentRow } from '../../../hub/types.ts';
import { ACC_SCALE_DETAIL_CHECK_IN } from '../../../copy.ts';

const row = (over: Partial<AgentRow> & { updated_at?: string } = {}): AgentRow => ({
  agent: 'alpha',
  target: 'cloud_run',
  where: 'p / r',
  state: 'serving',
  you_can: ['view'],
  stage: 'Prod',
  ...over,
});

describe('accRecent & per-view pins', () => {
  beforeEach(() => {
    window.localStorage.clear();
    clearAccViewPins();
    clearAccRecentVisits();
    reloadAccNavLists();
  });

  afterEach(() => {
    window.localStorage.clear();
    clearAccViewPins();
    clearAccRecentVisits();
    reloadAccNavLists();
  });

  it('stores per-view pins in acc.viewPins isolated by view id with newest pin first', () => {
    toggleAccViewPin('acc-home-all', 'alpha');
    toggleAccViewPin('acc-home-all', 'beta');
    toggleAccViewPin('acc-fleet-all', 'gamma');

    expect(getAccViewPins('acc-home-all')).toEqual(['beta', 'alpha']);
    expect(getAccViewPins('acc-fleet-all')).toEqual(['gamma']);
    expect(JSON.parse(window.localStorage.getItem(ACC_VIEW_PINS_KEY)!)).toEqual({
      'acc-home-all': ['beta', 'alpha'],
      'acc-fleet-all': ['gamma'],
    });

    toggleAccViewPin('acc-home-all', 'beta');
    expect(getAccViewPins('acc-home-all')).toEqual(['alpha']);
  });

  it('records visit timestamps in acc.visitAt (including via recordAccRecent) and sorts recentFirst', () => {
    recordAccVisit('gamma', 1_000);
    recordAccRecent('delta');

    const visits = getAccVisitTimes();
    expect(visits.gamma).toBe(1_000);
    expect(visits.delta).toBeGreaterThan(1_000);
    expect(window.localStorage.getItem(ACC_VISIT_TIMES_KEY)).toBeTruthy();

    const ordered = recentFirst(
      [
        { agent: 'beta', recentAt: 2_000 },
        { agent: 'alpha', recentAt: 2_000 },
        { agent: 'gamma', recentAt: 500 },
        { agent: 'delta', recentAt: 100 },
      ],
      visits,
    );
    expect(ordered.map((x) => x.agent)).toEqual(['delta', 'alpha', 'beta', 'gamma']);
    expect(recencyOf({ agent: 'gamma', recentAt: 500 }, visits)).toBe(1_000);
  });

  it('parses Hub updated_at and Last check-in detail timestamps cleanly', () => {
    const t1 = Date.parse('2026-11-10T12:00:00Z');
    const t2 = Date.parse('2026-11-11T08:30:00Z');
    expect(parseRowTimestamp(row({ updated_at: '2026-11-10T12:00:00Z' }))).toBe(t1);
    expect(
      agentLastChangeOf({
        agent: 'alpha',
        rows: [row({ details: [{ label: ACC_SCALE_DETAIL_CHECK_IN, value: '2026-11-11 08:30 UTC' }] })],
      }),
    ).toBe(t2);
  });
});

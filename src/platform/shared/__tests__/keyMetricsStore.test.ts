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

// Key metrics persistence and one-time legacy migration:
// scoped lists per mode Home, per mode+agent Overview, and per page/agent, with safe one-time migration from
// `acc.kpis*`, `acc.kpis.*`, and `acc.overview.metrics.v1`.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import {
  KEY_METRICS_DEFAULT,
  KEY_METRICS_DEFAULTS_BY_MODE,
  KEY_METRICS_STORE_KEY,
  OVERVIEW_PICKS_LEGACY_KEY,
  keyMetricsStore,
  legacyKeyOf,
  overviewKeyMetricsKey,
  overviewKeyMetricsStore,
  pageKeyMetricsKey,
  pageKeyMetricsStore,
  readKeyMetrics,
  resetKeyMetricsForTests,
  resetPageKeyMetrics,
  sharedKeyMetrics,
  shownKeysOf,
  useKeyMetricList,
  usePageKeyMetrics,
  withUnshown,
} from '../keyMetricsStore.ts';

beforeEach(() => {
  window.localStorage.clear();
  resetKeyMetricsForTests();
});
afterEach(() => {
  vi.restoreAllMocks();
  window.history.replaceState(null, '', '/');
});

describe('reading and combining lists', () => {
  it('keeps each valid key once, in order, and reads junk as nothing', () => {
    expect(readKeyMetrics('["tokens","spend","tokens",3,"no spaces"]')).toEqual(['tokens', 'spend']);
    expect(readKeyMetrics('{}')).toBeNull();
    expect(readKeyMetrics('not json')).toBeNull();
    expect(readKeyMetrics('[]')).toBeNull();
    expect(readKeyMetrics(null)).toBeNull();
  });

  it('shows the stored keys the catalog holds, else the default, never nothing', () => {
    const catalog = ['tokens', 'spend', 'active', 'model'];
    expect(shownKeysOf(['model', 'savings', 'tokens'], catalog, KEY_METRICS_DEFAULT)).toEqual(['model', 'tokens']);
    expect(shownKeysOf(['savings'], catalog, KEY_METRICS_DEFAULT)).toEqual(['tokens', 'spend', 'active']);
    expect(shownKeysOf(null, ['model'], KEY_METRICS_DEFAULT)).toEqual(['model']);
  });

  it('skips, never drops: a page write keeps the stored keys its catalog lacks', () => {
    expect(withUnshown(['savings', 'tokens', 'model'], ['tokens', 'spend'], ['spend', 'tokens'])).toEqual(['spend', 'tokens', 'savings', 'model']);
    expect(withUnshown(null, ['tokens'], ['tokens'])).toEqual(['tokens']);
  });
});

describe('scoped Home & Agent Overview stores + one-time migration (`[kpi edit scope]`)', () => {
  it('names legacy keys and per-mode defaults', () => {
    expect(KEY_METRICS_STORE_KEY).toBe('acc.kpis');
    expect(OVERVIEW_PICKS_LEGACY_KEY).toBe('acc.overview.metrics.v1');
    expect(KEY_METRICS_DEFAULT).toEqual(['tokens', 'spend', 'active']);
    expect(KEY_METRICS_DEFAULTS_BY_MODE).toEqual({
      builder: ['active', 'errors', 'incidents', 'latency'],
      manager: ['tokens', 'spend', 'active'],
    });
    expect(overviewKeyMetricsKey('builder')).toBe('acc.kpis.builder.home');
    expect(overviewKeyMetricsKey('manager')).toBe('acc.kpis.manager.home');
    expect(overviewKeyMetricsKey('builder', 'alpha')).toBe('acc.kpis.builder.agent.alpha');
  });

  it('isolates Builder Home, Manager Home, and per-agent Overview picks', () => {
    const bHome = overviewKeyMetricsStore('builder');
    const mHome = overviewKeyMetricsStore('manager');
    const bAlpha = overviewKeyMetricsStore('builder', 'alpha');
    const mAlpha = overviewKeyMetricsStore('manager', 'alpha');
    const bBeta = overviewKeyMetricsStore('builder', 'beta');

    act(() => bHome.set(['latency']));
    act(() => bAlpha.set(['tokens', 'spend']));
    expect(bHome.get()).toEqual(['latency']);
    expect(mHome.get()).toBeNull();
    expect(bAlpha.get()).toEqual(['tokens', 'spend']);
    expect(mAlpha.get()).toBeNull();
    expect(bBeta.get()).toBeNull();

    act(() => bAlpha.reset());
    expect(bAlpha.get()).toBeNull();
    expect(bHome.get()).toEqual(['latency']);
    expect(window.localStorage.getItem('acc.kpis.builder.agent.alpha')).toBeNull();
  });

  it('copies `acc.kpis` once into `acc.kpis.<mode>.home` and deletes old shared legacy keys', () => {
    window.localStorage.setItem(KEY_METRICS_STORE_KEY, JSON.stringify(['requests', 'errors']));
    window.localStorage.setItem('acc.kpis.mine', JSON.stringify(['tokens']));
    window.localStorage.setItem(OVERVIEW_PICKS_LEGACY_KEY, JSON.stringify(['operate.latency']));

    const builderHome = overviewKeyMetricsStore('builder');
    expect(builderHome.get()).toEqual(['requests', 'errors']);
    // Manager Home received its migrated copy before the legacy keys were deleted.
    expect(overviewKeyMetricsStore('manager').get()).toEqual(['requests', 'errors']);
    expect(JSON.parse(window.localStorage.getItem('acc.kpis.builder.home')!)).toEqual(['requests', 'errors']);
    expect(JSON.parse(window.localStorage.getItem('acc.kpis.manager.home')!)).toEqual(['requests', 'errors']);
    expect(window.localStorage.getItem(KEY_METRICS_STORE_KEY)).toBeNull();
    expect(window.localStorage.getItem('acc.kpis.mine')).toBeNull();
    expect(window.localStorage.getItem(OVERVIEW_PICKS_LEGACY_KEY)).toBeNull();

    // Resetting never resurrects deleted legacy keys.
    act(() => builderHome.reset());
    resetKeyMetricsForTests();
    expect(overviewKeyMetricsStore('builder').get()).toBeNull();
  });

  it('prefers `acc.kpis.mode.<mode>` per Home and translates `acc.overview.metrics.v1` when newer keys are absent', () => {
    window.localStorage.setItem('acc.kpis.mode.builder', JSON.stringify(['latency']));
    window.localStorage.setItem('acc.kpis.mode.manager', JSON.stringify(['spend', 'active']));
    expect(overviewKeyMetricsStore('builder').get()).toEqual(['latency']);
    expect(overviewKeyMetricsStore('manager').get()).toEqual(['spend', 'active']);
    expect(window.localStorage.getItem('acc.kpis.mode.builder')).toBeNull();
    expect(window.localStorage.getItem('acc.kpis.mode.manager')).toBeNull();

    window.localStorage.clear();
    resetKeyMetricsForTests();
    window.localStorage.setItem(OVERVIEW_PICKS_LEGACY_KEY, JSON.stringify(['operate.requests', 'ship.deployments', 'build.model']));
    expect(overviewKeyMetricsStore('builder').get()).toEqual(['requests', 'active', 'model']);
    expect(window.localStorage.getItem(OVERVIEW_PICKS_LEGACY_KEY)).toBeNull();
  });

  it('keeps old legacy keys intact if storage writes fail (`QuotaExceededError`)', () => {
    window.localStorage.setItem(KEY_METRICS_STORE_KEY, '["errors"]');
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    try {
      expect(overviewKeyMetricsStore('builder').get()).toEqual(['errors']);
    } finally {
      setItem.mockRestore();
    }
    expect(window.localStorage.getItem(KEY_METRICS_STORE_KEY)).toBe('["errors"]');
    expect(window.localStorage.getItem('acc.kpis.builder.home')).toBeNull();
    resetKeyMetricsForTests();
    expect(overviewKeyMetricsStore('builder').get()).toEqual(['errors']);
    expect(window.localStorage.getItem(KEY_METRICS_STORE_KEY)).toBeNull();
  });

  it('maps an old Overview pick to its scope-neutral key', () => {
    expect(legacyKeyOf('operate.requests')).toBe('requests');
    expect(legacyKeyOf('ship.deployments')).toBe('active');
    expect(legacyKeyOf('evaluate.pass-rate')).toBe('pass-rate');
    expect(legacyKeyOf('operate.savings')).toBe('savings');
    expect(legacyKeyOf('tokens')).toBe('tokens');
  });

  it('keeps keyMetricsStore legacy migration + skip-not-drop hook behavior', () => {
    window.localStorage.setItem('old.a', '["spend"]');
    const store = keyMetricsStore('new.key', { legacy: [{ key: 'old.a' }] });
    expect(store.get()).toEqual(['spend']);
    expect(window.localStorage.getItem('old.a')).toBeNull();

    window.localStorage.setItem(KEY_METRICS_STORE_KEY, '["savings","tokens"]');
    const a = renderHook(() => useKeyMetricList(['tokens', 'spend', 'active', 'requests']));
    const b = renderHook(() => useKeyMetricList(['tokens', 'spend', 'active', 'requests', 'savings']));
    expect(a.result.current.shown).toEqual(['tokens']);
    expect(b.result.current.shown).toEqual(['savings', 'tokens']);
    act(() => a.result.current.change(['requests', 'tokens']));
    expect(JSON.parse(window.localStorage.getItem(KEY_METRICS_STORE_KEY)!)).toEqual(['requests', 'tokens', 'savings']);
    act(() => b.result.current.reset());
    expect(sharedKeyMetrics().get()).toBeNull();
  });
});

describe("a page's own list (`pageKeyMetricsStore`, `usePageKeyMetrics`)", () => {
  it('stores under `acc.kpis.<page>` for page lists and `acc.kpis.<page>.agent.<agent>` per agent', () => {
    const evalAll = pageKeyMetricsStore('eval-runs-agents');
    expect(pageKeyMetricsStore('eval-runs-agents')).toBe(evalAll);
    expect(evalAll.storageKey).toBe(pageKeyMetricsKey('eval-runs-agents'));

    const page = renderHook(() => useKeyMetricList(['pass', 'cases', 'cost'], { store: evalAll }));
    expect(page.result.current.shown).toEqual(['pass', 'cases', 'cost']);
    act(() => page.result.current.change(['cost']));
    expect(window.localStorage.getItem('acc.kpis.eval-runs-agents')).toBe('["cost"]');

    const billing = pageKeyMetricsStore('eval-runs', 'billing_assistant');
    expect(billing.storageKey).toBe('acc.kpis.eval-runs.agent.billing_assistant');
    const hook = renderHook(() => usePageKeyMetrics('eval-runs', 'billing_assistant'));
    act(() => hook.result.current[1](['cost', 'score']));
    expect(hook.result.current[0]).toEqual(['cost', 'score']);
    expect(pageKeyMetricsStore('eval-runs', 'support_agent').get()).toBeNull();

    act(() => resetPageKeyMetrics());
    expect(billing.get()).toBeNull();
    expect(window.localStorage.getItem('acc.kpis.eval-runs.agent.billing_assistant')).toBeNull();
  });

  it('migrates legacy `acc.kpis.eval-runs` once into the agent-scoped store and removes old key', () => {
    window.localStorage.setItem('acc.kpis.eval-runs', '["cost","duration"]');
    const billing = pageKeyMetricsStore('eval-runs', 'billing_assistant');
    expect(billing.get()).toEqual(['cost', 'duration']);
    expect(JSON.parse(window.localStorage.getItem('acc.kpis.eval-runs.agent.billing_assistant')!)).toEqual(['cost', 'duration']);
    expect(window.localStorage.getItem('acc.kpis.eval-runs')).toBeNull();
  });
});

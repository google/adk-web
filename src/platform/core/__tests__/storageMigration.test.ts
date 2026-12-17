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

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  LEGACY_LOCAL_STORAGE_KEY_MAP,
  LEGACY_SESSION_STORAGE_KEY_MAP,
  RETIRED_LOCAL_STORAGE_KEYS,
  migrateLegacyStorageKeys,
} from '../storageMigration.ts';

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('migrateLegacyStorageKeys', () => {
  it('migrates exact localStorage and sessionStorage dated keys and removes old keys', () => {
    window.localStorage.setItem('acc.nov11.managerHome.order', '["fleet"]');
    window.localStorage.setItem('acc.nov10.viewPins', '["a"]');
    window.localStorage.setItem('acc.nov13.managerHome.g2', 'open');
    window.localStorage.setItem('acc.nov17.traces.cols', '["status","latency"]');
    window.localStorage.setItem('acc.nov6.kpis', '["tokens","spend"]');
    window.sessionStorage.setItem('acc.nov9.cameFrom', '{"k1":{"panel":true}}');

    migrateLegacyStorageKeys();

    expect(window.localStorage.getItem('acc.views.layout.fleet.order')).toBe('["fleet"]');
    expect(window.localStorage.getItem('acc.nov11.managerHome.order')).toBeNull();
    expect(window.localStorage.getItem('acc.viewPins')).toBe('["a"]');
    expect(window.localStorage.getItem('acc.nov10.viewPins')).toBeNull();
    expect(window.localStorage.getItem('acc.managerHome.g2')).toBe('open');
    expect(window.localStorage.getItem('acc.nov13.managerHome.g2')).toBeNull();
    expect(window.localStorage.getItem('acc.traces.cols')).toBe('["status","latency"]');
    expect(window.localStorage.getItem('acc.nov17.traces.cols')).toBeNull();
    expect(window.localStorage.getItem('acc.kpis')).toBe('["tokens","spend"]');
    expect(window.localStorage.getItem('acc.nov6.kpis')).toBeNull();
    expect(window.sessionStorage.getItem('acc.cameFrom')).toBe('{"k1":{"panel":true}}');
    expect(window.sessionStorage.getItem('acc.nov9.cameFrom')).toBeNull();
  });

  it('migrates dynamic prefix keys and prefers newer prefixes over older ones', () => {
    window.localStorage.setItem('acc.nov13.agentsTable.cols.home', '["agent","status"]');
    window.localStorage.setItem('acc.nov15.columns.page', '["a","b"]');
    window.localStorage.setItem('acc.nov11.kpis.builder.home', '["latency"]');
    window.localStorage.setItem('acc.nov6.kpis.builder.home', '["tokens"]');
    window.localStorage.setItem('acc.nov6.kpis.eval-runs', '["cost"]');
    window.localStorage.setItem('acc.nov5.kpis.mine', '["errors"]');

    migrateLegacyStorageKeys();

    expect(window.localStorage.getItem('acc.agentsTable.cols.home')).toBe('["agent","status"]');
    expect(window.localStorage.getItem('acc.nov13.agentsTable.cols.home')).toBeNull();
    expect(window.localStorage.getItem('acc.columns.page')).toBe('["a","b"]');
    expect(window.localStorage.getItem('acc.nov15.columns.page')).toBeNull();
    expect(window.localStorage.getItem('acc.kpis.builder.home')).toBe('["latency"]');
    expect(window.localStorage.getItem('acc.nov11.kpis.builder.home')).toBeNull();
    expect(window.localStorage.getItem('acc.nov6.kpis.builder.home')).toBeNull();
    expect(window.localStorage.getItem('acc.kpis.eval-runs')).toBe('["cost"]');
    expect(window.localStorage.getItem('acc.nov6.kpis.eval-runs')).toBeNull();
    expect(window.localStorage.getItem('acc.kpis.mine')).toBe('["errors"]');
    expect(window.localStorage.getItem('acc.nov5.kpis.mine')).toBeNull();
  });

  it('migrates legacy layout, board, and view-id JSON map keys to fleet/agents', () => {
    window.localStorage.setItem('acc.managerHome.order', '["cost","fleet"]');
    window.localStorage.setItem('acc.nov11.managerHome.order', '["stale"]');
    window.localStorage.setItem('acc.views.layout.manager.folded', '["cost"]');
    window.localStorage.setItem('acc.views.layout.builder.hidden', '["agents"]');
    window.localStorage.setItem('acc.views.board.manager.sec1', '["card1"]');
    window.localStorage.setItem('acc.views.board.builder.sec2', '["card2"]');
    window.localStorage.setItem('acc.views.env.v1', '{"manager":"prod","builder":"local","custom":"dev"}');
    window.localStorage.setItem('acc.views.added.v1', '{"builder":[{"id":"cost-2","type":"cost"}]}');
    window.localStorage.setItem('acc.views.titles.v1', '{"manager":{"cost":"Spend"}}');

    migrateLegacyStorageKeys();

    expect(window.localStorage.getItem('acc.views.layout.fleet.order')).toBe('["cost","fleet"]');
    expect(window.localStorage.getItem('acc.managerHome.order')).toBeNull();
    expect(window.localStorage.getItem('acc.nov11.managerHome.order')).toBeNull();
    expect(window.localStorage.getItem('acc.views.layout.fleet.folded')).toBe('["cost"]');
    expect(window.localStorage.getItem('acc.views.layout.manager.folded')).toBeNull();
    expect(window.localStorage.getItem('acc.views.layout.agents.hidden')).toBe('["agents"]');
    expect(window.localStorage.getItem('acc.views.layout.builder.hidden')).toBeNull();
    expect(window.localStorage.getItem('acc.views.board.fleet.sec1')).toBe('["card1"]');
    expect(window.localStorage.getItem('acc.views.board.manager.sec1')).toBeNull();
    expect(window.localStorage.getItem('acc.views.board.agents.sec2')).toBe('["card2"]');
    expect(window.localStorage.getItem('acc.views.board.builder.sec2')).toBeNull();
    expect(JSON.parse(window.localStorage.getItem('acc.views.env.v1') ?? '{}')).toEqual({
      fleet: 'prod',
      agents: 'local',
      custom: 'dev',
    });
    expect(JSON.parse(window.localStorage.getItem('acc.views.added.v1') ?? '{}')).toEqual({
      agents: [{ id: 'cost-2', type: 'cost' }],
    });
    expect(JSON.parse(window.localStorage.getItem('acc.views.titles.v1') ?? '{}')).toEqual({
      fleet: { cost: 'Spend' },
    });
  });

  it('ignores malformed JSON when migrating view-id JSON maps and stays idempotent', () => {
    window.localStorage.setItem('acc.views.env.v1', '{not-json');
    window.localStorage.setItem('acc.views.added.v1', '{"fleet":[{"id":"a"}],"manager":[{"id":"b"}]}');

    expect(() => migrateLegacyStorageKeys()).not.toThrow();
    expect(window.localStorage.getItem('acc.views.env.v1')).toBe('{not-json');
    expect(JSON.parse(window.localStorage.getItem('acc.views.added.v1') ?? '{}')).toEqual({
      fleet: [{ id: 'a' }],
    });

    const setSpy = vi.spyOn(Storage.prototype, 'setItem');
    const removeSpy = vi.spyOn(Storage.prototype, 'removeItem');
    migrateLegacyStorageKeys();
    expect(setSpy).not.toHaveBeenCalled();
    expect(removeSpy).not.toHaveBeenCalled();
  });

  it('does not overwrite existing values at new keys with stale old keys', () => {
    window.localStorage.setItem('acc.views.layout.fleet.order', '["kpis"]');
    window.localStorage.setItem('acc.nov11.managerHome.order', '["fleet"]');
    window.localStorage.setItem('acc.columns.page', '["x"]');
    window.localStorage.setItem('acc.nov15.columns.page', '["y"]');
    window.sessionStorage.setItem('acc.cameFrom', '{"fresh":{}}');
    window.sessionStorage.setItem('acc.nov9.cameFrom', '{"stale":{}}');

    migrateLegacyStorageKeys();

    expect(window.localStorage.getItem('acc.views.layout.fleet.order')).toBe('["kpis"]');
    expect(window.localStorage.getItem('acc.nov11.managerHome.order')).toBeNull();
    expect(window.localStorage.getItem('acc.columns.page')).toBe('["x"]');
    expect(window.localStorage.getItem('acc.nov15.columns.page')).toBeNull();
    expect(window.sessionStorage.getItem('acc.cameFrom')).toBe('{"fresh":{}}');
    expect(window.sessionStorage.getItem('acc.nov9.cameFrom')).toBeNull();
  });

  it('removes retired legacy keys', () => {
    for (const key of RETIRED_LOCAL_STORAGE_KEYS) {
      window.localStorage.setItem(key, '48');
    }

    migrateLegacyStorageKeys();

    for (const key of RETIRED_LOCAL_STORAGE_KEYS) {
      expect(window.localStorage.getItem(key)).toBeNull();
    }
  });

  it('is idempotent when called twice', () => {
    window.localStorage.setItem('acc.nov10.viewPins', '["a"]');
    window.localStorage.setItem('acc.nov15.columns.page', '["a"]');
    window.sessionStorage.setItem('acc.nov9.cameFrom', '{}');

    migrateLegacyStorageKeys();

    const setSpy = vi.spyOn(Storage.prototype, 'setItem');
    const removeSpy = vi.spyOn(Storage.prototype, 'removeItem');

    migrateLegacyStorageKeys();

    expect(setSpy).not.toHaveBeenCalled();
    expect(removeSpy).not.toHaveBeenCalled();
    expect(window.localStorage.getItem('acc.viewPins')).toBe('["a"]');
    expect(window.localStorage.getItem('acc.columns.page')).toBe('["a"]');
    expect(window.sessionStorage.getItem('acc.cameFrom')).toBe('{}');
  });

  it('keeps the old key intact if setItem throws (e.g. QuotaExceededError)', () => {
    window.localStorage.setItem('acc.nov11.managerHome.order', '["fleet"]');
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });

    expect(() => migrateLegacyStorageKeys()).not.toThrow();
    expect(window.localStorage.getItem('acc.nov11.managerHome.order')).toBe('["fleet"]');
    expect(window.localStorage.getItem('acc.views.layout.fleet.order')).toBeNull();
  });

  it('maps every legacy key to a distinct date-free target key', () => {
    for (const [oldKey, newKey] of [...LEGACY_LOCAL_STORAGE_KEY_MAP, ...LEGACY_SESSION_STORAGE_KEY_MAP]) {
      expect(oldKey).not.toBe(newKey);
      expect(newKey).not.toMatch(/\.(?:nov|oct)\d+\./i);
    }
  });
});

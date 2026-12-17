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

import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createStoredState, resetAllStoredStates } from '../index.ts';

/**
 * A cross-tab `storage` event. jsdom's constructor accepts only its own Storage as `storageArea`, and on Node 26 the
 * test setup swaps in a stand-in Storage (`test/setup.ts`), so the area is set after construction: the store under test
 * reads `event.storageArea` exactly as it reads a browser's.
 */
function storageEvent(init: { key: string | null; newValue: string | null; storageArea?: Storage }): StorageEvent {
  const { storageArea, ...rest } = init;
  const event = new StorageEvent('storage', rest);
  if (storageArea) Object.defineProperty(event, 'storageArea', { value: storageArea });
  return event;
}

describe('platform/storage createStoredState', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    resetAllStoredStates();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    window.localStorage.clear();
    window.sessionStorage.clear();
    resetAllStoredStates();
  });

  it('returns default value when unset, persists value and updater-fn writes, and resets', () => {
    const counter = createStoredState<number>({
      key: 'test.storage.counter',
      defaultValue: 1,
    });

    expect(counter.key).toBe('test.storage.counter');
    expect(counter.get()).toBe(1);
    expect(window.localStorage.getItem(counter.key)).toBeNull();

    counter.set(5);
    expect(counter.get()).toBe(5);
    expect(window.localStorage.getItem(counter.key)).toBe('5');

    counter.set((prev) => prev + 3);
    expect(counter.get()).toBe(8);
    expect(window.localStorage.getItem(counter.key)).toBe('8');

    counter.reset();
    expect(counter.get()).toBe(1);
    expect(window.localStorage.getItem(counter.key)).toBeNull();
  });

  it('resets every created store with resetAllStoredStates()', () => {
    const first = createStoredState<string>({
      key: 'test.storage.resetAll.a',
      defaultValue: 'alpha',
    });
    const second = createStoredState<boolean>({
      key: 'test.storage.resetAll.b',
      defaultValue: false,
      storage: 'session',
    });

    first.set('changed');
    second.set(true);
    expect(first.get()).toBe('changed');
    expect(second.get()).toBe(true);

    resetAllStoredStates();

    expect(first.get()).toBe('alpha');
    expect(second.get()).toBe(false);
    expect(window.localStorage.getItem(first.key)).toBeNull();
    expect(window.sessionStorage.getItem(second.key)).toBeNull();
  });

  it('falls back to defaultValue on invalid JSON or failed validation', () => {
    const mode = createStoredState<'compact' | 'expanded'>({
      key: 'test.storage.validated',
      defaultValue: 'compact',
      validate: (value): value is 'compact' | 'expanded' => value === 'compact' || value === 'expanded',
    });

    window.localStorage.setItem(mode.key, '{not valid json');
    expect(mode.get()).toBe('compact');

    window.localStorage.setItem(mode.key, JSON.stringify('invalid-mode'));
    expect(mode.get()).toBe('compact');

    window.localStorage.setItem(mode.key, JSON.stringify('expanded'));
    expect(mode.get()).toBe('expanded');
  });

  it('supports custom parse and serialize (removing key when serialize returns null)', () => {
    const tag = createStoredState<string | null>({
      key: 'test.storage.custom',
      defaultValue: null,
      parse: (raw) => (raw.startsWith('v:') ? raw.slice(2) : undefined),
      serialize: (value) => (value ? `v:${value}` : null),
    });

    expect(tag.get()).toBeNull();

    tag.set('canary');
    expect(window.localStorage.getItem(tag.key)).toBe('v:canary');
    expect(tag.get()).toBe('canary');

    tag.set(null);
    expect(window.localStorage.getItem(tag.key)).toBeNull();
    expect(tag.get()).toBeNull();

    window.localStorage.setItem(tag.key, 'unprefixed');
    expect(tag.get()).toBeNull();
  });

  it('survives QuotaExceededError and throwing storage safely while keeping in-memory state', () => {
    const pref = createStoredState<string>({
      key: 'test.storage.quota',
      defaultValue: 'default',
    });

    const quotaError = new DOMException('Quota exceeded', 'QuotaExceededError');
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw quotaError;
    });

    expect(() => pref.set('in-memory-value')).not.toThrow();
    expect(pref.get()).toBe('in-memory-value');
    expect(window.localStorage.getItem(pref.key)).toBeNull();

    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    expect(pref.get()).toBe('in-memory-value');

    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    expect(() => pref.reset()).not.toThrow();
    expect(pref.get()).toBe('default');
  });

  it('notifies React useValue() subscribers on set, reset, and reload', () => {
    const items = createStoredState<readonly string[]>({
      key: 'test.storage.react',
      defaultValue: [],
    });

    const { result } = renderHook(() => items.useValue());
    expect(result.current).toEqual([]);

    act(() => {
      items.set(['a', 'b']);
    });
    expect(result.current).toEqual(['a', 'b']);

    act(() => {
      items.set((prev) => [...prev, 'c']);
    });
    expect(result.current).toEqual(['a', 'b', 'c']);

    act(() => {
      items.reset();
    });
    expect(result.current).toEqual([]);

    window.localStorage.setItem(items.key, JSON.stringify(['seeded']));
    act(() => {
      items.reload();
    });
    expect(result.current).toEqual(['seeded']);
  });

  it('syncs React useValue() subscribers on cross-tab storage events and ignores unrelated keys', () => {
    const theme = createStoredState<string>({
      key: 'test.storage.crosstab',
      defaultValue: 'system',
    });

    const listener = vi.fn();
    const unsub = theme.subscribe(listener);
    const { result } = renderHook(() => theme.useValue());
    expect(result.current).toBe('system');

    act(() => {
      window.dispatchEvent(
        storageEvent({
          key: 'test.storage.unrelated',
          newValue: JSON.stringify('other'),
        }),
      );
    });
    expect(result.current).toBe('system');
    expect(listener).not.toHaveBeenCalled();

    act(() => {
      window.localStorage.setItem(theme.key, JSON.stringify('dark'));
      window.dispatchEvent(
        storageEvent({
          key: theme.key,
          newValue: JSON.stringify('dark'),
          storageArea: window.localStorage,
        }),
      );
    });
    expect(result.current).toBe('dark');
    expect(listener).toHaveBeenCalledTimes(1);

    act(() => {
      window.localStorage.clear();
      window.dispatchEvent(
        storageEvent({
          key: null,
          newValue: null,
          storageArea: window.localStorage,
        }),
      );
    });
    expect(result.current).toBe('system');

    unsub();
  });

  it('supports session storage mode isolated from localStorage', () => {
    const tabFilter = createStoredState<string>({
      key: 'test.storage.sessionOnly',
      defaultValue: 'all',
      storage: 'session',
    });

    const { result } = renderHook(() => tabFilter.useValue());
    expect(result.current).toBe('all');

    act(() => {
      tabFilter.set('errors');
    });

    expect(result.current).toBe('errors');
    expect(window.sessionStorage.getItem(tabFilter.key)).toBe(JSON.stringify('errors'));
    expect(window.localStorage.getItem(tabFilter.key)).toBeNull();

    // LocalStorage cross-tab events must not overwrite session-scoped state.
    act(() => {
      window.dispatchEvent(
        storageEvent({
          key: tabFilter.key,
          newValue: JSON.stringify('from-local'),
          storageArea: window.localStorage,
        }),
      );
    });
    expect(result.current).toBe('errors');
  });
});

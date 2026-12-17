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

// persistedChoice as an adapter over the SDK's createPreference: the same keys, first-visit defaults, shipped
// defaults, migration and hook as before, plus guarded storage and same-page and cross-tab sync.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { createPreference } from '../../../sdk/core/preferences/preference.ts';
import { createLocalStorage } from '../../../sdk/core/preferences/storage.ts';
import { persistedChoice } from '../persistedChoice.ts';

const original = Object.getOwnPropertyDescriptor(window, 'localStorage');
let n = 0;
const fresh = () => `acc.test.choice${++n}`;

beforeEach(() => localStorage.clear());
afterEach(() => {
  if (original) Object.defineProperty(window, 'localStorage', original);
  vi.restoreAllMocks();
});

describe('persistedChoice', () => {
  it('reads the stored pick once at load, else the fallback; an unknown value reads the fallback', () => {
    const key = fresh();
    localStorage.setItem(key, 'b');
    expect(persistedChoice(key, 'a', ['a', 'b']).get()).toBe('b');
    const other = fresh();
    localStorage.setItem(other, 'zzz');
    expect(persistedChoice(other, 'a', ['a', 'b']).get()).toBe('a');
  });

  it('writes the same readable key and notifies; the same value writes nothing', () => {
    const key = fresh();
    const choice = persistedChoice(key, 'a', ['a', 'b']);
    const { result } = renderHook(() => choice.use());
    expect(result.current[0]).toBe('a');
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    act(() => result.current[1]('a'));
    expect(setItem).not.toHaveBeenCalled();
    act(() => result.current[1]('b'));
    expect(result.current[0]).toBe('b');
    expect(localStorage.getItem(key)).toBe('b');
  });

  it('never throws with storage blocked: the pick lasts for the visit', () => {
    const key = fresh();
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get() {
        throw new Error('blocked');
      },
    });
    const choice = persistedChoice(key, 'a', ['a', 'b']);
    expect(choice.get()).toBe('a');
    expect(() => choice.set('b')).not.toThrow();
    expect(choice.get()).toBe('b');
  });

  it('runs migrate on the raw stored value first (gesture sound on to crisp-card)', () => {
    const key = fresh();
    localStorage.setItem(key, 'on');
    const choice = persistedChoice(key, 'crisp-card', ['crisp-card', 'off'], (raw) => (raw === 'on' ? 'crisp-card' : undefined));
    expect(choice.get()).toBe('crisp-card');
  });

  it('stays in step with an SDK preference on the same key, so the sound tier reads the kit choice', () => {
    const key = fresh();
    const choice = persistedChoice(key, 'a', ['a', 'b']);
    const tier = createPreference({ values: ['a', 'b'], defaultValue: 'a', storage: createLocalStorage(key) });
    const heard = vi.fn();
    const stop = tier.subscribe(heard);
    choice.set('b');
    expect(tier.get().value).toBe('b');
    expect(heard).toHaveBeenCalledTimes(1);
    stop();
  });

  it('follows another tab while something listens', () => {
    const key = fresh();
    const choice = persistedChoice(key, 'a', ['a', 'b']);
    const { result } = renderHook(() => choice.use());
    act(() => {
      localStorage.setItem(key, 'b');
      const event = new StorageEvent('storage', { key, newValue: 'b' });
      Object.defineProperty(event, 'storageArea', { value: localStorage });
      window.dispatchEvent(event);
    });
    expect(result.current[0]).toBe('b');
  });
});

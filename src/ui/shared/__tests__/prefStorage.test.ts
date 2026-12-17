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
import { expireLegacyPrefCookies, prefsPersist, readPref, writePref } from '../prefStorage.ts';

const original = Object.getOwnPropertyDescriptor(window, 'localStorage');
const blockLocalStorage = () =>
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    get() {
      throw new Error('blocked');
    },
  });

beforeEach(() => {
  window.localStorage.clear();
});
afterEach(() => {
  if (original) Object.defineProperty(window, 'localStorage', original);
  vi.restoreAllMocks();
});

describe('prefStorage', () => {
  it('stores in localStorage and writes no cookie', () => {
    const cookie = vi.spyOn(document, 'cookie', 'set');
    writePref('acc.mode', 'manager');
    expect(window.localStorage.getItem('acc.mode')).toBe('manager');
    expect(readPref('acc.mode')).toBe('manager');
    expect(cookie).not.toHaveBeenCalled();
    expect(document.cookie).toBe('');
  });

  it('removes a key on null', () => {
    writePref('k', '1');
    writePref('k', null);
    expect(readPref('k')).toBeNull();
  });

  it('never throws with localStorage blocked', () => {
    blockLocalStorage();
    expect(() => writePref('k', '1')).not.toThrow();
    // The SDK storage keeps a refused pick in page memory: it lasts for the visit, as the module promises.
    expect(readPref('k')).toBe('1');
    expect(prefsPersist()).toBe(false);
    expect(() => writePref('k', null)).not.toThrow();
    expect(readPref('k')).toBeNull();
  });

  it('prefsPersist is false when a write throws', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });
    expect(prefsPersist()).toBe(false);
  });

  it('prefsPersist is true with working storage and leaves no probe', () => {
    expect(prefsPersist()).toBe(true);
    expect(window.localStorage.length).toBe(0);
  });

  it('expires old preference cookies and leaves the rest, server cookies included', () => {
    document.cookie = 'acc_acc_mode=manager; Path=/';
    document.cookie = 'acc_acc_onboard_mode=builder; Path=/';
    document.cookie = 'other=x; Path=/';
    const server = ['acc_session', 'acc_oauth', 'acc_tried'];
    for (const name of server) document.cookie = `${name}=1; Path=/`;
    expireLegacyPrefCookies();
    const left = document.cookie.split('; ').sort();
    expect(left).toEqual(['acc_oauth=1', 'acc_session=1', 'acc_tried=1', 'other=x']);
    for (const name of [...server, 'other']) document.cookie = `${name}=; Path=/; Max-Age=0`;
  });

  it('expires old cookies once on load', async () => {
    document.cookie = 'acc_acc_mode=manager; Path=/';
    vi.resetModules();
    await import('../prefStorage.ts');
    expect(document.cookie).toBe('');
  });
});

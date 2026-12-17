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

// The storages on real jsdom Web Storage and cookies: guarded IO, page memory after a failed write, one report per
// outage, same-page and cross-tab listeners, cookie attributes, and the pre-paint seed script.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createCookieStorage,
  createLocalStorage,
  createMemoryStorage,
  createSessionStorage,
  type StorageFailure,
} from '../storage.ts';
import { blockLocalStorage, otherTabWrites, storageEvent } from './mediaHarness.ts';

let unblock: (() => void) | null = null;
const stops: (() => void)[] = [];
/** Subscribes for this test only. */
const hear = (storage: { subscribe(listener: (value: string | null) => void): () => void }, listener: (value: string | null) => void) => {
  const stop = storage.subscribe(listener);
  stops.push(stop);
  return stop;
};
const block = () => {
  unblock = blockLocalStorage();
};

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(() => {
  stops.splice(0).forEach((stop) => stop());
  unblock?.();
  unblock = null;
  vi.restoreAllMocks();
  for (const pair of document.cookie.split(';')) {
    const name = pair.split('=')[0]?.trim();
    if (name) document.cookie = `${name}=; path=/; max-age=0`;
  }
  delete (window as { cookieStore?: unknown }).cookieStore;
  document.body.innerHTML = '';
});

describe('createLocalStorage', () => {
  it('keeps a value under a readable acc.* key and removes it', () => {
    const storage = createLocalStorage('acc.test.read');
    expect(storage).toMatchObject({ id: 'acc.test.read', kind: 'local', readsOnServer: false });
    expect(storage.get()).toBeNull();
    expect(storage.set('dark')).toBe(true);
    expect(localStorage.getItem('acc.test.read')).toBe('dark');
    expect(storage.get()).toBe('dark');
    expect(storage.remove()).toBe(true);
    expect(localStorage.getItem('acc.test.read')).toBeNull();
    expect(storage.available()).toBe(true);
    expect(localStorage.length).toBe(0);
  });

  it('never throws with storage blocked: a failed write reports unavailable once and keeps the in-memory value', () => {
    const failures: StorageFailure[] = [];
    const storage = createLocalStorage('acc.test.blocked', { onUnavailable: (failure) => failures.push(failure) });
    block();
    expect(() => storage.get()).not.toThrow();
    expect(storage.get()).toBeNull();
    expect(storage.available()).toBe(false);
    expect(storage.set('dark')).toBe(false);
    expect(storage.get()).toBe('dark');
    expect(storage.status()).toBe('unavailable');
    expect(storage.set('light')).toBe(false);
    expect(storage.get()).toBe('light');
    expect(failures).toHaveLength(1);
    expect(failures[0]).toMatchObject({ id: 'acc.test.blocked', kind: 'local', operation: 'read' });
  });

  it('reports a full store (quota) once, then recovers when a write goes through again', () => {
    const failures: StorageFailure[] = [];
    const storage = createLocalStorage('acc.test.quota', { onUnavailable: (failure) => failures.push(failure) });
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    expect(storage.set('a')).toBe(false);
    expect(storage.set('b')).toBe(false);
    expect(failures.map((failure) => failure.operation)).toEqual(['write']);
    expect(storage.get()).toBe('b');
    setItem.mockRestore();
    expect(storage.set('c')).toBe(true);
    expect(storage.status()).toBe('ok');
    expect(localStorage.getItem('acc.test.quota')).toBe('c');
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full again');
    });
    storage.set('d');
    expect(failures).toHaveLength(2);
  });

  it('a throwing onUnavailable never turns a guarded write into a thrown one', () => {
    const storage = createLocalStorage('acc.test.report', {
      onUnavailable: () => {
        throw new Error('report broke');
      },
    });
    block();
    expect(() => storage.set('x')).not.toThrow();
  });

  it('tells other storages with the same kind and id on the page, which the storage event never does', () => {
    const a = createLocalStorage('acc.test.page');
    const b = createLocalStorage('acc.test.page');
    const other = createSessionStorage('acc.test.page');
    const heard = vi.fn();
    const otherHeard = vi.fn();
    hear(b, heard);
    hear(other, otherHeard);
    a.set('dark');
    a.remove();
    expect(heard.mock.calls).toEqual([['dark'], [null]]);
    expect(otherHeard).not.toHaveBeenCalled();
  });

  it('tells same-page storages even when the write failed, so the page agrees for the visit', () => {
    const a = createLocalStorage('acc.test.agree');
    const b = createLocalStorage('acc.test.agree');
    const heard = vi.fn();
    hear(b, heard);
    block();
    a.set('dark');
    expect(heard).toHaveBeenCalledWith('dark');
    expect(b.get()).toBe('dark');
  });

  it('hears another tab through the storage event, for its key and area only; the later write wins over page memory', () => {
    const storage = createLocalStorage('acc.test.tab');
    const heard = vi.fn();
    hear(storage, heard);
    otherTabWrites('acc.test.other', 'x');
    otherTabWrites('acc.test.tab', 'x', sessionStorage);
    expect(heard).not.toHaveBeenCalled();
    otherTabWrites('acc.test.tab', 'dark');
    expect(heard).toHaveBeenLastCalledWith('dark');
    window.dispatchEvent(storageEvent(null, null, null));
    expect(heard).toHaveBeenCalledTimes(2);
  });

  it('adds one storage listener per window however many storages subscribe, and removes it with the last', () => {
    const add = vi.spyOn(window, 'addEventListener');
    const remove = vi.spyOn(window, 'removeEventListener');
    const stops = Array.from({ length: 200 }, (_, index) => createLocalStorage(`acc.test.many.${index}`).subscribe(() => {}));
    const session = createSessionStorage('acc.test.many.session').subscribe(() => {});
    expect(add.mock.calls.filter(([type]) => type === 'storage')).toHaveLength(1);
    stops.forEach((stop) => stop());
    expect(remove.mock.calls.filter(([type]) => type === 'storage')).toHaveLength(0);
    session();
    expect(remove.mock.calls.filter(([type]) => type === 'storage')).toHaveLength(1);
  });

  it('stops each subscription of the same listener separately', () => {
    const storage = createLocalStorage('acc.test.twice');
    const listener = vi.fn();
    const first = hear(storage, listener);
    hear(storage, listener);
    first();
    createLocalStorage('acc.test.twice').set('x');
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('treats an empty id as unavailable instead of throwing', () => {
    const storage = createLocalStorage('');
    expect(storage.available()).toBe(false);
    expect(storage.set('x')).toBe(false);
    expect(storage.get()).toBe('x');
  });
});

describe('createSessionStorage', () => {
  it('keeps its value in sessionStorage, apart from localStorage', () => {
    const storage = createSessionStorage('acc.test.session');
    storage.set('1');
    expect(sessionStorage.getItem('acc.test.session')).toBe('1');
    expect(localStorage.getItem('acc.test.session')).toBeNull();
    expect(storage.kind).toBe('session');
  });
});

describe('createMemoryStorage', () => {
  it('keeps a value for the page only', () => {
    const storage = createMemoryStorage('acc.test.memory');
    expect(storage.set('a')).toBe(true);
    expect(storage.get()).toBe('a');
    expect(localStorage.length).toBe(0);
  });
});

describe('createCookieStorage', () => {
  it('writes an encoded cookie with path, max-age and SameSite, reads it back, and removes it with max-age 0', () => {
    const writes: string[] = [];
    const descriptor = Object.getOwnPropertyDescriptor(Document.prototype, 'cookie')!;
    vi.spyOn(document, 'cookie', 'set').mockImplementation((value: string) => {
      writes.push(value);
      descriptor.set!.call(document, value);
    });
    const storage = createCookieStorage('acc pref', { maxAge: 60, sameSite: 'strict' });
    expect(storage.set('a;b')).toBe(true);
    expect(writes[0]).toBe('acc%20pref=a%3Bb; path=/; max-age=60; samesite=strict');
    expect(storage.get()).toBe('a;b');
    expect(storage.remove()).toBe(true);
    expect(writes[1]).toBe('acc%20pref=; path=/; max-age=0; samesite=strict');
    expect(storage.get()).toBeNull();
  });

  it('adds secure for SameSite none and a domain when given', () => {
    const writes: string[] = [];
    vi.spyOn(document, 'cookie', 'set').mockImplementation((value: string) => {
      writes.push(value);
    });
    createCookieStorage('acc.x', { sameSite: 'none', domain: 'example.test' }).set('1');
    expect(writes[0]).toBe('acc.x=1; path=/; max-age=31536000; samesite=none; domain=example.test; secure');
  });

  it('falls back without throwing when a third-party frame drops the cookie or the setter throws', () => {
    vi.spyOn(document, 'cookie', 'set').mockImplementation(() => {});
    const failures: StorageFailure[] = [];
    const dropped = createCookieStorage('acc.dropped', { onUnavailable: (failure) => failures.push(failure) });
    expect(dropped.set('dark')).toBe(false);
    expect(dropped.get()).toBe('dark');
    expect(dropped.status()).toBe('unavailable');
    expect(failures).toHaveLength(1);
    vi.spyOn(document, 'cookie', 'set').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    const throwing = createCookieStorage('acc.throwing');
    expect(() => throwing.set('x')).not.toThrow();
    expect(throwing.set('x')).toBe(false);
  });

  it('returns null for malformed percent-encoding and reads the first cookie of a name', () => {
    vi.spyOn(document, 'cookie', 'get').mockReturnValue('acc.bad=%E0%A4%A; acc.dup=first; acc.dup=second');
    expect(createCookieStorage('acc.bad').get()).toBeNull();
    expect(createCookieStorage('acc.dup').get()).toBe('first');
  });

  it('hears other tabs through cookieStore where the browser has it', () => {
    const cookieStore = new EventTarget();
    Object.defineProperty(window, 'cookieStore', { configurable: true, value: cookieStore });
    const storage = createCookieStorage('acc.tabbed');
    const heard = vi.fn();
    const stop = hear(storage, heard);
    const change = Object.assign(new Event('change'), { changed: [{ name: 'acc.tabbed' }], deleted: [] });
    cookieStore.dispatchEvent(change);
    cookieStore.dispatchEvent(Object.assign(new Event('change'), { changed: [{ name: 'other' }], deleted: [] }));
    expect(heard).toHaveBeenCalledTimes(1);
    stop();
    cookieStore.dispatchEvent(change);
    expect(heard).toHaveBeenCalledTimes(1);
  });
});

describe('script', () => {
  function run(script: string, saved?: string) {
    const root = document.createElement('div');
    const tag = document.createElement('script');
    document.body.append(root, tag);
    if (saved !== undefined) localStorage.setItem('acc.test.seed', saved);
    delete (window as { __accSdkSaved?: unknown }).__accSdkSaved;
    Object.defineProperty(document, 'currentScript', { configurable: true, get: () => tag });
    try {
      new Function(script)();
    } finally {
      delete (document as { currentScript?: unknown }).currentScript;
    }
    return root;
  }

  it('puts an allowed saved value on the element before the script, before any bundle', () => {
    const storage = createLocalStorage('acc.test.seed');
    const script = storage.script({ attribute: 'data-color-scheme', values: ['light', 'dark'] });
    expect(run(script, 'dark').getAttribute('data-color-scheme')).toBe('dark');
    expect(run(script, 'purple').hasAttribute('data-color-scheme')).toBe(false);
  });

  it('escapes < so a value cannot close the script element, and writes only data-* attributes', () => {
    const storage = createLocalStorage('</script><b>');
    expect(storage.script({ attribute: 'data-x', values: ['<'] })).not.toContain('</script>');
    expect(storage.script({ attribute: 'onclick' as `data-${string}`, values: [] })).toBe('');
  });

  it('swallows a storage error inside the script', () => {
    const script = createLocalStorage('acc.test.seed').script({ attribute: 'data-x', values: ['1'] });
    block();
    expect(() => run(script)).not.toThrow();
  });
});

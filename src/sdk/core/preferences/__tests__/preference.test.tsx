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

// createPreference on real jsdom storage: reading, picking, canceling, controlled values, versions and migration,
// failed writes, other tabs, hydration, and the pre-paint script, apply and bind helpers.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAccColorScheme } from '../colorScheme.ts';
import { applyPreferences, bindPreferences, createPreference, preferencesScript, urlParamOf, type PreferenceLike } from '../preference.ts';
import { createCookieStorage, createLocalStorage, createMemoryStorage, createSessionStorage } from '../storage.ts';
import { blockLocalStorage, installMatchMedia, otherTabWrites, type FakeMedia } from './mediaHarness.ts';

const SOUNDS = ['crisp-card', 'paper-sheet', 'paper-flick', 'off'] as const;
const stops: (() => void)[] = [];
let unblock: (() => void) | null = null;
let media: FakeMedia | null = null;

const sound = (options: Partial<Parameters<typeof createPreference<(typeof SOUNDS)[number]>>[0]> = {}) =>
  createPreference({ values: SOUNDS, defaultValue: 'crisp-card', storage: createLocalStorage('demo.sound'), ...options });

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(() => {
  stops.splice(0).forEach((stop) => stop());
  unblock?.();
  unblock = null;
  media?.restore();
  media = null;
  vi.restoreAllMocks();
  window.history.replaceState(null, '', '/');
  document.body.innerHTML = '';
  for (const name of ['data-theme', 'data-color-scheme', 'data-density', 'style', 'class']) document.documentElement.removeAttribute(name);
  document.head.querySelector('meta[name="theme-color"]')?.remove();
});

describe('createPreference: reading and picking', () => {
  it('reads its storage when made, so every reader agrees from the first render (ACC rule)', () => {
    localStorage.setItem('demo.sound', 'paper-sheet');
    const preference = sound();
    expect(preference.get()).toEqual({ value: 'paper-sheet' });
    expect(preference.initialState).toEqual({ value: 'paper-sheet' });
    expect(preference.saved()).toBe(true);
  });

  it('starts on the default, and ignores a saved value off the list', () => {
    expect(sound().get().value).toBe('crisp-card');
    localStorage.setItem('demo.sound', 'trumpet');
    expect(sound().get().value).toBe('crisp-card');
  });

  it('takes a default that can change, and follows it while nothing is saved (refresh)', () => {
    let shipped: (typeof SOUNDS)[number] = 'crisp-card';
    const preference = sound({ defaultValue: () => shipped });
    const heard = vi.fn();
    stops.push(preference.subscribe(heard));
    shipped = 'paper-flick';
    preference.refresh();
    expect(preference.get().value).toBe('paper-flick');
    expect(heard).toHaveBeenCalledTimes(1);
    preference.set('off');
    shipped = 'paper-sheet';
    preference.refresh();
    expect(preference.get().value).toBe('off');
  });

  it('saves a pick, notifies once, and keeps the same state object until the value changes', () => {
    const preference = sound();
    const heard = vi.fn();
    stops.push(preference.subscribe(heard));
    const before = preference.get();
    expect(preference.get()).toBe(before);
    expect(preference.set('off')).toBe(true);
    expect(localStorage.getItem('demo.sound')).toBe('off');
    expect(heard).toHaveBeenCalledTimes(1);
    expect(heard).toHaveBeenCalledWith({ value: 'off' });
    expect(preference.set('off')).toBe(false);
    expect(preference.set('trumpet' as 'off')).toBe(false);
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it('lets onValueChange cancel a pick, with its reason and source', () => {
    const onValueChange = vi.fn((_value: string, details: { cancel(): void }) => details.cancel());
    const preference = sound({ onValueChange });
    expect(preference.set('off', { reason: 'item-press', source: 'agent' })).toBe(false);
    expect(preference.get().value).toBe('crisp-card');
    expect(localStorage.getItem('demo.sound')).toBeNull();
    expect(onValueChange.mock.calls[0]?.[1]).toMatchObject({ reason: 'item-press', source: 'agent', canceled: true });
  });

  it('reads the source of a pick from its event', () => {
    const onValueChange = vi.fn();
    sound({ onValueChange }).set('off', { event: new KeyboardEvent('keydown', { key: 'Enter' }) });
    expect(onValueChange.mock.calls[0]?.[1]).toMatchObject({ reason: 'imperative', source: 'keyboard' });
  });

  it('shows a controlled value and only reports a pick while controlled', () => {
    let controlled: (typeof SOUNDS)[number] | undefined = 'paper-sheet';
    const onValueChange = vi.fn();
    const preference = sound({ value: () => controlled, onValueChange });
    expect(preference.get().value).toBe('paper-sheet');
    expect(preference.set('off')).toBe(true);
    expect(onValueChange).toHaveBeenCalledWith('off', expect.anything());
    expect(preference.get().value).toBe('paper-sheet');
    expect(localStorage.getItem('demo.sound')).toBeNull();
    controlled = undefined;
    expect(preference.get().value).toBe('crisp-card');
  });

  it('resets: removes the saved pick and goes back to the default', () => {
    const preference = sound();
    preference.set('off');
    expect(preference.reset()).toBe(true);
    expect(localStorage.getItem('demo.sound')).toBeNull();
    expect(preference.get().value).toBe('crisp-card');
    expect(preference.saved()).toBe(false);
  });

  it('keeps a value for the page without a storage', () => {
    const preference = createPreference({ values: ['a', 'b'], defaultValue: 'a' });
    preference.set('b');
    expect(preference.get().value).toBe('b');
    expect(preference.status()).toBe('ok');
  });
});

describe('createPreference: versions and migration', () => {
  it('migrates a saved value of an old shape through the version field and saves it back in the new shape', () => {
    localStorage.setItem('acc.density', 'v1:cozy');
    const migrate = vi.fn((raw: string | null, { version }: { version: number | undefined }) => (version === 1 && raw === 'cozy' ? 'roomy' : null));
    const preference = createPreference({ values: ['compact', 'roomy'], defaultValue: 'compact', storage: createLocalStorage('acc.density'), version: 2, migrate });
    expect(preference.get().value).toBe('roomy');
    expect(migrate).toHaveBeenCalledWith('cozy', { version: 1 });
    expect(localStorage.getItem('acc.density')).toBe('v2:roomy');
    preference.set('compact');
    expect(localStorage.getItem('acc.density')).toBe('v2:compact');
  });

  it('migrates an unversioned legacy value (version undefined) and drops one migrate rejects', () => {
    localStorage.setItem('acc.density', 'cozy');
    const preference = createPreference({ values: ['compact', 'roomy'], defaultValue: 'compact', storage: createLocalStorage('acc.density'), version: 1, migrate: (raw) => (raw === 'cozy' ? 'roomy' : null) });
    expect(preference.get().value).toBe('roomy');
    localStorage.setItem('acc.density', 'spacious');
    const dropped = createPreference({ values: ['compact', 'roomy'], defaultValue: 'compact', storage: createLocalStorage('acc.density'), version: 1, migrate: () => null });
    expect(dropped.get().value).toBe('compact');
  });

  it('drops a value saved by a newer version and leaves it in storage for that build', () => {
    localStorage.setItem('acc.density', 'v3:dense');
    const migrate = vi.fn();
    const preference = createPreference({ values: ['compact', 'roomy'], defaultValue: 'compact', storage: createLocalStorage('acc.density'), version: 2, migrate });
    expect(preference.get().value).toBe('compact');
    expect(migrate).not.toHaveBeenCalled();
    expect(localStorage.getItem('acc.density')).toBe('v3:dense');
  });

  it('runs an unversioned migrate first on every read, with the raw value or null (persistedChoice rule)', () => {
    localStorage.setItem('demo.sound', 'on');
    const migrate = vi.fn((raw: string | null) => (raw === 'on' ? ('crisp-card' as const) : undefined));
    expect(sound({ migrate }).get().value).toBe('crisp-card');
    localStorage.removeItem('demo.sound');
    sound({ migrate });
    expect(migrate).toHaveBeenLastCalledWith(null, { version: undefined });
  });
});

describe('createPreference: failed writes and other tabs', () => {
  it('a write that fails (blocked) reports status unavailable and keeps the in-memory value', () => {
    const preference = sound();
    const heard = vi.fn();
    stops.push(preference.subscribe(heard));
    unblock = blockLocalStorage();
    expect(() => preference.set('off')).not.toThrow();
    expect(preference.get().value).toBe('off');
    expect(preference.status()).toBe('unavailable');
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it('keeps two preferences on one key in step on the page (the kit store and the sound tier)', () => {
    const kit = sound();
    const tier = sound();
    const heard = vi.fn();
    stops.push(tier.subscribe(heard));
    kit.set('paper-flick');
    expect(tier.get().value).toBe('paper-flick');
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it('two tabs writing the same preference converge to the later write and both tabs notify once', () => {
    const tab = sound();
    const heard = vi.fn();
    stops.push(tab.subscribe(heard));
    tab.set('paper-sheet');
    otherTabWrites('demo.sound', 'off');
    expect(tab.get().value).toBe('off');
    expect(heard.mock.calls.map(([state]) => state.value)).toEqual(['paper-sheet', 'off']);
    otherTabWrites('demo.sound', 'off');
    expect(heard).toHaveBeenCalledTimes(2);
  });

  it('goes back to the default when another tab removes the value, with reason storage-sync', () => {
    const onValueChange = vi.fn();
    const preference = sound({ onValueChange });
    stops.push(preference.subscribe(() => {}));
    preference.set('off');
    otherTabWrites('demo.sound', null);
    expect(preference.get().value).toBe('crisp-card');
    expect(onValueChange.mock.calls.at(-1)?.[1]).toMatchObject({ reason: 'storage-sync' });
  });

  it('reads once when made: a raw write or a clear on this page while nothing listened leaves the value (persistedChoice rule)', () => {
    const preference = sound();
    preference.set('off');
    localStorage.clear();
    localStorage.setItem('demo.sound', 'paper-sheet');
    stops.push(preference.subscribe(() => {}));
    expect(preference.get().value).toBe('off');
  });

  it('a migrate that coerces values never undoes a pick through the echo of its own write', () => {
    const migrate = (raw: string | null) => {
      if (raw && raw !== 'crisp-card') {
        localStorage.setItem('demo.sound', 'crisp-card');
        return 'crisp-card' as const;
      }
      return undefined;
    };
    const preference = sound({ migrate });
    stops.push(preference.subscribe(() => {}));
    expect(preference.set('off')).toBe(true);
    expect(preference.get().value).toBe('off');
  });

  it('attaches its storage watcher on the first subscriber and removes it with the last (no listener left)', () => {
    const add = vi.spyOn(window, 'addEventListener');
    const remove = vi.spyOn(window, 'removeEventListener');
    const preference = sound();
    const a = preference.subscribe(() => {});
    const b = preference.subscribe(() => {});
    expect(add.mock.calls.filter(([type]) => type === 'storage')).toHaveLength(1);
    a();
    expect(remove.mock.calls.filter(([type]) => type === 'storage')).toHaveLength(0);
    b();
    expect(remove.mock.calls.filter(([type]) => type === 'storage')).toHaveLength(1);
  });

  it('hydration of 200 preferences adds one storage listener per window, not 200 (count gate)', () => {
    const add = vi.spyOn(window, 'addEventListener');
    for (let index = 0; index < 200; index++) {
      const storage = index % 2 ? createLocalStorage(`acc.many.${index}`) : createSessionStorage(`acc.many.${index}`);
      const preference = createPreference({ values: ['a', 'b'], defaultValue: 'a', storage, hydrate: true });
      stops.push(preference.subscribe(() => {}));
    }
    expect(add.mock.calls.filter(([type]) => type === 'storage')).toHaveLength(1);
  });
});

describe('createPreference: hydration, URL and follow', () => {
  it('hydrate: starts on the default and catches up with the saved value on first subscribe (reason restore)', () => {
    localStorage.setItem('demo.sound', 'off');
    const onValueChange = vi.fn();
    const preference = sound({ hydrate: true, onValueChange });
    expect(preference.initialState.value).toBe('crisp-card');
    expect(preference.get().value).toBe('crisp-card');
    stops.push(preference.subscribe(() => {}));
    expect(preference.get().value).toBe('off');
    expect(onValueChange.mock.calls[0]?.[1]).toMatchObject({ reason: 'restore' });
    expect(localStorage.getItem('demo.sound')).toBe('off');
  });

  it('hydrate: a cookie, which the server reads too, starts the value on both sides', () => {
    document.cookie = 'acc.scheme=dark; path=/';
    const preference = createPreference({ values: ['light', 'dark'], defaultValue: 'light', storage: createCookieStorage('acc.scheme'), hydrate: true });
    expect(preference.initialState.value).toBe('dark');
    document.cookie = 'acc.scheme=; path=/; max-age=0';
  });

  it('takes a URL parameter anywhere in the href, the hash route included, and saves it', () => {
    window.history.replaceState(null, '', '/#/agents/x?theme=dark');
    const preference = createPreference({ values: ['system', 'light', 'dark'], defaultValue: 'system', storage: createLocalStorage('acc.theme.mode'), urlParam: 'theme' });
    expect(preference.get().value).toBe('dark');
    expect(localStorage.getItem('acc.theme.mode')).toBe('dark');
    expect(urlParamOf('theme', '/?theme=%E0')).toBeNull();
    window.history.replaceState(null, '', '/?theme=purple');
    expect(createPreference({ values: ['light', 'dark'], defaultValue: 'light', urlParam: 'theme' }).get().value).toBe('light');
  });

  it('follow writes a store at once, or a microtask later with hydrate, and stops at cleanup', async () => {
    const preference = sound();
    type Sound = (typeof SOUNDS)[number];
    let state = { sound: { value: 'off' } as { value: Sound } };
    const store = { get: () => state, set: (patch: typeof state) => (state = { ...state, ...patch }) };
    const stop = preference.follow(store, 'sound');
    expect(state.sound.value).toBe('crisp-card');
    preference.set('off');
    expect(state.sound.value).toBe('off');
    stop();
    preference.set('paper-sheet');
    expect(state.sound.value).toBe('off');
    const later = sound({ hydrate: true });
    const stopLater = later.follow(store, 'sound');
    expect(state.sound.value).toBe('off');
    await Promise.resolve();
    expect(state.sound.value).toBe('paper-sheet');
    stopLater();
  });
});

describe('painting preferences', () => {
  /** Runs a pre-paint script the way a page does, with `currentScript` inside `parent`. */
  function runScript(script: string, parent: HTMLElement = document.body) {
    const tag = document.createElement('script');
    parent.append(tag);
    delete (window as { __accSdkSaved?: unknown }).__accSdkSaved;
    Object.defineProperty(document, 'currentScript', { configurable: true, get: () => tag });
    try {
      new Function(script)();
    } finally {
      delete (document as { currentScript?: unknown }).currentScript;
    }
  }

  const density = (storage = createLocalStorage('acc.density')) =>
    createPreference({ values: ['compact', 'roomy'], defaultValue: 'compact', attribute: 'data-density', storage, version: 2 });
  const meta = () => {
    const tag = document.createElement('meta');
    tag.setAttribute('name', 'theme-color');
    tag.setAttribute('content', '#fcfbfa');
    document.head.append(tag);
    return tag;
  };

  it('preferencesScript puts a global value on <html> and the rest on the script parent; an unknown value is never written', () => {
    localStorage.setItem('acc.density', 'v2:roomy');
    localStorage.setItem('acc.flag', 'purple');
    const flag = createPreference({ values: ['on', 'off'], defaultValue: 'off', attribute: 'data-flag', storage: createLocalStorage('acc.flag'), global: true });
    const section = document.createElement('section');
    document.body.append(section);
    runScript(preferencesScript([density(), flag]), section);
    expect(section.getAttribute('data-density')).toBe('roomy');
    expect(document.documentElement.getAttribute('data-flag')).toBe('off');
    document.documentElement.removeAttribute('data-flag');
  });

  it('preferencesScript paints ACC theme like ui/index.html: saved pick, ?theme=, system fallback, dark where unknown', () => {
    const tag = meta();
    const scheme = createAccColorScheme();
    localStorage.setItem('acc.theme.mode', 'light');
    runScript(preferencesScript([scheme]));
    const html = document.documentElement;
    expect(html.getAttribute('data-theme')).toBe('light');
    expect(html.classList.contains('dark')).toBe(false);
    expect(html.style.colorScheme).toBe('light');
    expect(tag.getAttribute('content')).toBe('#fcfbfa');
    window.history.replaceState(null, '', '/#/x?theme=dark');
    runScript(preferencesScript([scheme]));
    expect(html.getAttribute('data-theme')).toBe('dark');
    expect(html.classList.contains('dark')).toBe(true);
    expect(tag.getAttribute('content')).toBe('#191919');
    window.history.replaceState(null, '', '/');
    localStorage.setItem('acc.theme.mode', 'system');
    media = installMatchMedia({ '(prefers-color-scheme: dark)': false });
    runScript(preferencesScript([scheme]));
    expect(html.getAttribute('data-theme')).toBe('light');
    media.restore();
    media = null;
    // No matchMedia (jsdom, an old browser): ACC's old default, dark.
    runScript(preferencesScript([scheme]));
    expect(html.getAttribute('data-theme')).toBe('dark');
  });

  it('preferencesScript swallows storage errors and escapes <', () => {
    const odd = createPreference({ values: ['</script>'], defaultValue: '</script>', attribute: 'data-x', storage: createLocalStorage('acc.x') });
    const script = preferencesScript([odd]);
    expect(script).not.toContain('</script>');
    unblock = blockLocalStorage();
    expect(() => runScript(script)).not.toThrow();
  });

  it('applyPreferences paints the same as the script from a module: the strict-CSP route with no inline code', () => {
    const tag = meta();
    localStorage.setItem('acc.theme.mode', 'dark');
    localStorage.setItem('acc.density', 'v2:roomy');
    const root = document.createElement('div');
    document.body.append(root);
    applyPreferences([createAccColorScheme(), density()], { root });
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(document.documentElement.getAttribute('data-color-scheme')).toBe('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(tag.getAttribute('content')).toBe('#191919');
    expect(root.getAttribute('data-density')).toBe('roomy');
  });

  it('bindPreferences follows changes and re-applies the attribute when <html> is replaced (hot reload, view transition)', async () => {
    const preference = density(createMemoryStorage('acc.density'));
    const scheme = createAccColorScheme({ storage: createMemoryStorage('acc.theme.mode') });
    const root = document.createElement('div');
    document.body.append(root);
    const stop = bindPreferences(root, [preference, scheme]);
    expect(root.getAttribute('data-density')).toBe('compact');
    preference.set('roomy');
    expect(root.getAttribute('data-density')).toBe('roomy');
    scheme.set('light');
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    const old = document.documentElement;
    const fresh = document.createElement('html');
    fresh.append(document.createElement('head'), document.createElement('body'));
    document.replaceChild(fresh, old);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    expect(document.documentElement.getAttribute('data-color-scheme')).toBe('light');
    stop();
    scheme.set('dark');
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    document.replaceChild(old, fresh);
  });

  it('ignores an attribute that is not a lower-case data-* name', () => {
    const preference = createPreference({ values: ['a'], defaultValue: 'a', attribute: 'data-Bad' as `data-${string}` });
    expect(preference.attribute).toBeUndefined();
    const like: PreferenceLike = preference;
    expect(preferencesScript([like])).toContain('null');
  });
});

describe('review wave 1: versions keep legacy values (M5)', () => {
  /** Runs a pre-paint script the way a page does, with `currentScript` in the body. */
  function runScript(script: string) {
    const tag = document.createElement('script');
    document.body.append(tag);
    delete (window as { __accSdkSaved?: unknown }).__accSdkSaved;
    Object.defineProperty(document, 'currentScript', { configurable: true, get: () => tag });
    try {
      new Function(script)();
    } finally {
      delete (document as { currentScript?: unknown }).currentScript;
    }
  }
  const theme = () =>
    createPreference({ values: ['light', 'dark', 'system'], defaultValue: 'system', attribute: 'data-theme-mode', global: true, storage: createLocalStorage('rv.theme'), version: 1 });

  it('M5a: adding `version` without `migrate` keeps a plain saved value on the list and saves it back versioned', () => {
    localStorage.setItem('rv.theme', 'dark');
    expect(theme().get().value).toBe('dark');
    expect(localStorage.getItem('rv.theme')).toBe('v1:dark');
    // A plain value off the list still falls back to the default.
    localStorage.setItem('rv.theme', 'purple');
    expect(theme().get().value).toBe('system');
  });

  it('M5a: a migrate that returns null still drops a plain value; undefined leaves it to the plain reading', () => {
    localStorage.setItem('rv.theme', 'dark');
    const dropped = createPreference({ values: ['light', 'dark'], defaultValue: 'light', storage: createLocalStorage('rv.theme'), version: 1, migrate: () => null });
    expect(dropped.get().value).toBe('light');
    localStorage.setItem('rv.theme', 'dark');
    const kept = createPreference({ values: ['light', 'dark'], defaultValue: 'light', storage: createLocalStorage('rv.theme'), version: 1, migrate: () => undefined });
    expect(kept.get().value).toBe('dark');
  });

  it('M5b: without `version`, a migrated value off the list is refused', () => {
    localStorage.setItem('rv.theme', 'whatever');
    const preference = createPreference({ values: ['light', 'dark'], defaultValue: 'light', storage: createLocalStorage('rv.theme'), migrate: () => 'purple' as 'light' });
    expect(preference.get().value).toBe('light');
  });

  it('M5c: the pre-paint script and applyPreferences paint a plain legacy value as createPreference reads it', () => {
    localStorage.setItem('rv.theme', 'dark');
    const preference = createPreference({ values: ['light', 'dark', 'system'], defaultValue: 'system', attribute: 'data-theme-mode', global: true, storage: createMemoryStorage('rv.theme.memory'), version: 1 });
    // Same key, read by the script before the bundle runs.
    const onDisk: PreferenceLike = { ...preference, storage: createLocalStorage('rv.theme'), get: preference.get, subscribe: preference.subscribe, global: true, values: preference.values, defaultValue: 'system', version: 1, attribute: 'data-theme-mode' };
    runScript(preferencesScript([onDisk]));
    expect(document.documentElement.getAttribute('data-theme-mode')).toBe('dark');
    document.documentElement.removeAttribute('data-theme-mode');
    applyPreferences([onDisk]);
    expect(document.documentElement.getAttribute('data-theme-mode')).toBe('dark');
    // An older version's value needs migrate, which these paths can't run: they paint the default.
    localStorage.setItem('rv.theme', 'v0:dark');
    runScript(preferencesScript([onDisk]));
    expect(document.documentElement.getAttribute('data-theme-mode')).toBe('system');
    document.documentElement.removeAttribute('data-theme-mode');
  });
});

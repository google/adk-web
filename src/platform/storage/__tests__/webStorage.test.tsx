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

// Product storage reads and writes go through the SDK storage family. The keys and stored strings are
// the ones the product wrote before (a saved setting survives the move), and a read or write that throws (private
// mode, a full store) never breaks the page: the click, the render and the save go on, the value lasting for the visit.
import { act, cleanup, renderHook } from '@testing-library/react';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearWebStorage, readStored, storedKeys, writeStored } from '../webStorage.ts';
import { createStoredState, resetAllStoredStates } from '../index.ts';
import { openActionTab, takeActionTabRequest, type ActionTabRequest } from '../../fleet/actionTab.ts';
import { readRemoteUserSettings, userSettingsStorageKey, writeRemoteUserSetting } from '../../../features/extensions/settings/settingModel.ts';
import { useExtensionsDrawerWidth } from '../../extensions/drawerStore.ts';
import { MODE_STORAGE_KEY } from '../../../contexts/themeMode.ts';
import { NAV_EXPANDED_STORAGE_KEY, UiStateProvider, useUiState } from '../../../contexts/UiStateContext.tsx';

const original = Object.getOwnPropertyDescriptor(window, 'localStorage');
const blockLocalStorage = () =>
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    get() {
      throw new Error('blocked');
    },
  });
const fillLocalStorage = () =>
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('full', 'QuotaExceededError');
  });

const request = (): ActionTabRequest => ({
  agent: 'elia',
  action: 'open',
  title: 'Open',
  params: {},
  target: 'elia',
  fleet: 'default',
  confirmed: true,
  group: false,
});

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  if (original) Object.defineProperty(window, 'localStorage', original);
  window.localStorage.clear();
  window.sessionStorage.clear();
  resetAllStoredStates();
});

describe('webStorage: the product door to Web Storage', () => {
  it('reads and writes raw strings under the given key, in either store', () => {
    expect(writeStored('acc.extensions.drawerWidth', '480')).toBe(true);
    expect(window.localStorage.getItem('acc.extensions.drawerWidth')).toBe('480');
    expect(readStored('acc.extensions.drawerWidth')).toBe('480');
    writeStored('acc.session.thing', '{"a":1}', 'session');
    expect(window.sessionStorage.getItem('acc.session.thing')).toBe('{"a":1}');
    expect(window.localStorage.getItem('acc.session.thing')).toBeNull();
    expect(storedKeys()).toEqual(['acc.extensions.drawerWidth']);
    writeStored('acc.extensions.drawerWidth', null);
    expect(window.localStorage.getItem('acc.extensions.drawerWidth')).toBeNull();
  });

  it('never throws with storage blocked; a write lasts for the visit', () => {
    blockLocalStorage();
    expect(readStored('acc.blocked')).toBeNull();
    expect(writeStored('acc.blocked', 'kept')).toBe(false);
    expect(readStored('acc.blocked')).toBe('kept');
    expect(storedKeys()).toEqual([]);
    expect(() => clearWebStorage()).not.toThrow();
    writeStored('acc.blocked', null);
  });

  it('never throws with storage full', () => {
    fillLocalStorage();
    expect(writeStored('acc.full', 'kept')).toBe(false);
    expect(readStored('acc.full')).toBe('kept');
    writeStored('acc.full', null);
  });
});

describe('moved sites keep their keys and values and survive throwing storage', () => {
  it('UiStateProvider: nav expanded is "true" or "false"', () => {
    const { result } = renderHook(() => useUiState(), { wrapper: UiStateProvider });
    act(() => result.current.toggleNav());
    expect(window.localStorage.getItem(NAV_EXPANDED_STORAGE_KEY)).toBe(String(result.current.isNavExpanded));
  });

  it('UiStateProvider: another tab collapsing the rail reaches this one', () => {
    const { result } = renderHook(() => useUiState(), { wrapper: UiStateProvider });
    const before = result.current.isNavExpanded;
    act(() => {
      window.localStorage.setItem(NAV_EXPANDED_STORAGE_KEY, 'false');
      window.dispatchEvent(new StorageEvent('storage', { key: NAV_EXPANDED_STORAGE_KEY, newValue: 'false' }));
    });
    expect(result.current.isNavExpanded).toBe(false);
    expect(typeof before).toBe('boolean');
  });

  it('UiStateProvider mounts and toggles with storage blocked', () => {
    blockLocalStorage();
    const { result } = renderHook(() => useUiState(), { wrapper: UiStateProvider });
    expect(() => act(() => result.current.toggleNav())).not.toThrow();
  });

  it('action tab: the click opens nothing and throws nothing when storage refuses the hand-off', () => {
    const open = vi.fn(() => ({ closed: false, opener: {} }) as unknown as Window);
    vi.stubGlobal('open', open);
    fillLocalStorage();
    expect(() => openActionTab(request())).not.toThrow();
    expect(openActionTab(request())).toBeNull();
    expect(open).not.toHaveBeenCalled();
    blockLocalStorage();
    expect(() => takeActionTabRequest('nothing')).not.toThrow();
  });

  it('action tab: the hand-off key and value are unchanged, and taken once', () => {
    const open = vi.fn(() => ({ closed: false, opener: {} }) as unknown as Window);
    vi.stubGlobal('open', open);
    const tab = openActionTab(request())!;
    const raw = window.localStorage.getItem(`acc-action-tab:${tab.key}`)!;
    expect(JSON.parse(raw)).toMatchObject({ agent: 'elia', action: 'open', confirmed: true });
    expect(takeActionTabRequest(tab.key)).toMatchObject({ agent: 'elia' });
    expect(window.localStorage.getItem(`acc-action-tab:${tab.key}`)).toBeNull();
    expect(takeActionTabRequest(tab.key)).toBeNull();
  });

  it('extension user settings: same key and JSON, and a full store does not break the save', () => {
    writeRemoteUserSetting('Ada@Example.com', 'notes', 'tone', 'brief');
    expect(window.localStorage.getItem(userSettingsStorageKey('ada@example.com', 'notes'))).toBe('{"tone":"brief"}');
    writeRemoteUserSetting('ada@example.com', 'notes', 'tone', null);
    expect(window.localStorage.getItem(userSettingsStorageKey('ada@example.com', 'notes'))).toBeNull();
    fillLocalStorage();
    expect(() => writeRemoteUserSetting('ada@example.com', 'notes', 'tone', 'long')).not.toThrow();
    expect(readRemoteUserSettings('ada@example.com', 'notes')).toEqual({ tone: 'long' });
    writeRemoteUserSetting('ada@example.com', 'notes', 'tone', null);
  });

  it('extensions drawer: the width is a rounded number under the same key; blocked storage renders', () => {
    window.localStorage.setItem('acc.extensions.drawerWidth', '512');
    const { result, unmount } = renderHook(() => useExtensionsDrawerWidth());
    expect(result.current.width).toBeLessThanOrEqual(512);
    expect(window.localStorage.getItem('acc.extensions.drawerWidth')).toBe('512');
    unmount();
    blockLocalStorage();
    expect(() => renderHook(() => useExtensionsDrawerWidth())).not.toThrow();
  });

  it('createStoredState: a full store keeps the value for the visit; the key holds JSON as before', () => {
    const store = createStoredState<string>({ key: 'acc.test.stored', defaultValue: 'a' });
    store.set('b');
    expect(window.localStorage.getItem('acc.test.stored')).toBe('"b"');
    fillLocalStorage();
    expect(() => store.set('c')).not.toThrow();
    expect(store.get()).toBe('c');
  });

  it('createStoredState: two stores on one key hear each other on the page', () => {
    const one = createStoredState<string>({ key: 'acc.test.shared', defaultValue: 'a' });
    const two = createStoredState<string>({ key: 'acc.test.shared', defaultValue: 'a' });
    const { result } = renderHook(() => two.useValue());
    act(() => one.set('b'));
    expect(result.current).toBe('b');
  });

  it('theme: the key stays acc.theme.mode', () => {
    expect(MODE_STORAGE_KEY).toBe('acc.theme.mode');
  });
});

// The moved files reach Web Storage only through the SDK family: a raw call must not come back.
describe('guard: moved storage sites hold no raw Web Storage call', () => {
  const SITES = [
    'contexts/UiStateContext.tsx',
    'contexts/themeMode.ts',
    'platform/fleet/actionTab.ts',
    'platform/extensions/drawerStore.ts',
    'features/extensions/settings/settingModel.ts',
    'ui/shared/prefStorage.ts',
    'ui/navigation-rail/navRailWidth.ts',
    'ui/shared/PanelResize.tsx',
  ];
  const src = path.resolve(__dirname, '../../..');
  it.each(SITES)('%s', (file) => {
    const text = fs.readFileSync(path.join(src, file), 'utf8');
    expect(text).not.toMatch(/(localStorage|sessionStorage)\.(getItem|setItem|removeItem|clear)\(|Object\.keys\(\s*(window\.)?(local|session)Storage/);
  });
});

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

// The preference helpers with no window (Node): request hints, cookie headers, and preferences that render on a
// server without touching the browser or throwing.
import { describe, expect, it } from 'vitest';
import { colorSchemeOf, createColorScheme } from '../colorScheme.ts';
import { createMediaFeature } from '../mediaFeature.ts';
import { createPointerKind, pointerKindOf } from '../pointerKind.ts';
import { createPreference, preferencesScript } from '../preference.ts';
import { cookieValue, createCookieStorage, createLocalStorage } from '../storage.ts';

describe('request hints', () => {
  it('colorSchemeOf reads Sec-CH-Prefers-Color-Scheme, quoted or not, and is unknown otherwise', () => {
    expect(colorSchemeOf('"dark"')).toBe('dark');
    expect(colorSchemeOf(' light ')).toBe('light');
    expect(colorSchemeOf('"no-preference"')).toBe('unknown');
    expect(colorSchemeOf(null)).toBe('unknown');
    expect(colorSchemeOf(undefined)).toBe('unknown');
  });

  it('pointerKindOf reads Sec-CH-UA-Mobile: ?1 a finger without hover, ?0 a mouse, else nothing', () => {
    expect(pointerKindOf('?1')).toEqual({ pointer: 'coarse', hover: 'none' });
    expect(pointerKindOf(' ?0 ')).toEqual({ pointer: 'fine', hover: 'hover' });
    expect(pointerKindOf(null)).toEqual({});
    expect(pointerKindOf('yes')).toEqual({});
  });
});

describe('without a window', () => {
  it('cookieValue reads a Cookie header: the first of a name, decoded, null when malformed', () => {
    expect(cookieValue('a=1; acc.scheme=dark; acc.scheme=light', 'acc.scheme')).toBe('dark');
    expect(cookieValue('acc.x=%E0%A4%A', 'acc.x')).toBeNull();
    expect(cookieValue('', 'acc.x')).toBeNull();
    expect(cookieValue('broken; acc.y=%20ok', 'acc.y')).toBe(' ok');
  });

  it('a cookie storage reads the request header on a server, and refuses writes without throwing', () => {
    const storage = createCookieStorage('acc.scheme', { cookie: 'acc.scheme=dark' });
    expect(storage.available()).toBe(true);
    expect(storage.get()).toBe('dark');
    expect(storage.set('light')).toBe(false);
    expect(createCookieStorage('acc.scheme').available()).toBe(false);
  });

  it('a local storage is unavailable and never throws', () => {
    const storage = createLocalStorage('acc.server');
    expect(storage.available()).toBe(false);
    expect(storage.get()).toBeNull();
    expect(storage.set('x')).toBe(false);
    expect(storage.subscribe(() => {})).toBeTypeOf('function');
  });

  it('a hydrated preference renders its default, or the cookie the server read', () => {
    const local = createPreference({ values: ['light', 'dark'], defaultValue: 'light', storage: createLocalStorage('acc.server.pref'), hydrate: true });
    expect(local.initialState).toEqual({ value: 'light' });
    const cookie = createPreference({ values: ['light', 'dark'], defaultValue: 'light', storage: createCookieStorage('acc.scheme', { cookie: 'acc.scheme=dark' }), hydrate: true });
    expect(cookie.initialState).toEqual({ value: 'dark' });
  });

  it('color scheme, pointer kind and media features answer their initial state', () => {
    expect(createColorScheme({ initial: 'dark' }).get()).toEqual({ value: 'system', system: 'dark', resolved: 'dark' });
    expect(createPointerKind({ initial: pointerKindOf('?1') }).get().pointer).toBe('coarse');
    expect(createMediaFeature('(forced-colors: active)').get()).toEqual({ matches: false, known: false });
  });

  it('preferencesScript builds its script with no window', () => {
    const scheme = createColorScheme({ storage: createLocalStorage('acc.theme.mode') });
    expect(preferencesScript([scheme])).toContain('"acc.theme.mode"');
  });
});

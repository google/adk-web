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

// What the system prefers: the color scheme, the pointer kind, and media features such as forced colors and more
// contrast, against a scripted matchMedia that counts listeners.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ACC_COLOR_SCHEME, createAccColorScheme, createColorScheme } from '../colorScheme.ts';
import { ACC_MEDIA_QUERIES, MEDIA_FEATURES, createMediaFeature } from '../mediaFeature.ts';
import { canHover, createPointerKind, isHoverPointer } from '../pointerKind.ts';
import { createLocalStorage } from '../storage.ts';
import { installMatchMedia, type FakeMedia } from './mediaHarness.ts';

const DARK = MEDIA_FEATURES.dark;
let media: FakeMedia;
const stops: (() => void)[] = [];

beforeEach(() => {
  localStorage.clear();
});
afterEach(() => {
  stops.splice(0).forEach((stop) => stop());
  media?.restore();
  window.history.replaceState(null, '', '/');
  vi.restoreAllMocks();
});

describe('createColorScheme', () => {
  it('resolves system through prefers-color-scheme and follows its change', () => {
    media = installMatchMedia({ [DARK]: true });
    const onSystemValueChange = vi.fn();
    const scheme = createColorScheme({ onSystemValueChange });
    expect(scheme.get()).toEqual({ value: 'system', system: 'dark', resolved: 'dark' });
    const heard = vi.fn();
    stops.push(scheme.subscribe(heard));
    media.set(DARK, false);
    expect(scheme.get()).toEqual({ value: 'system', system: 'light', resolved: 'light' });
    expect(onSystemValueChange).toHaveBeenCalledWith('light');
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it('resolves a fixed pick whatever the system says, and saves it', () => {
    media = installMatchMedia({ [DARK]: true });
    const scheme = createColorScheme({ storage: createLocalStorage('acc.theme.mode') });
    scheme.set('light');
    expect(scheme.get()).toMatchObject({ value: 'light', system: 'dark', resolved: 'light' });
    expect(localStorage.getItem('acc.theme.mode')).toBe('light');
    expect(scheme.saved()).toBe(true);
    scheme.reset();
    expect(scheme.get().value).toBe('system');
  });

  it('falls back to initial where the feature is unknown or matchMedia is missing', () => {
    media = installMatchMedia({}, [DARK]);
    expect(createColorScheme({ initial: 'dark' }).get()).toMatchObject({ system: 'dark', resolved: 'dark' });
    media.restore();
    expect(createColorScheme().get()).toMatchObject({ system: 'unknown', resolved: 'unknown' });
  });

  it('shares one prefers-color-scheme listener for many schemes, removed with the last subscriber', () => {
    media = installMatchMedia({ [DARK]: false });
    const schemes = Array.from({ length: 50 }, () => createColorScheme());
    const subs = schemes.map((scheme) => scheme.subscribe(() => {}));
    expect(media.listeners(DARK)).toBe(1);
    expect(media.made(DARK)).toBe(1);
    subs.forEach((stop) => stop());
    expect(media.listeners(DARK)).toBe(0);
  });

  it('hydrate starts the system as initial, so the server and first render agree', () => {
    media = installMatchMedia({ [DARK]: true });
    const scheme = createColorScheme({ hydrate: true, initial: 'unknown' });
    expect(scheme.initialState).toEqual({ value: 'system', system: 'unknown', resolved: 'unknown' });
  });

  it('reads another window, like a frame', () => {
    media = installMatchMedia({ [DARK]: true });
    const frame = { matchMedia: () => ({ media: DARK, matches: false, addEventListener() {}, removeEventListener() {} }) } as unknown as Window;
    expect(createColorScheme({ view: frame }).get().system).toBe('light');
  });

  it('createAccColorScheme keeps ACC theme: acc.theme.mode, ?theme= wins and is saved, dark where unknown', () => {
    localStorage.setItem('acc.theme.mode', 'light');
    expect(createAccColorScheme().get()).toMatchObject({ value: 'light', resolved: 'light' });
    window.history.replaceState(null, '', '/#/agents?theme=dark');
    const scheme = createAccColorScheme();
    expect(scheme.get().value).toBe('dark');
    expect(localStorage.getItem('acc.theme.mode')).toBe('dark');
    expect(scheme.global).toBe(true);
    expect(scheme.paint).toEqual(ACC_COLOR_SCHEME.paint);
    window.history.replaceState(null, '', '/');
    localStorage.removeItem('acc.theme.mode');
    expect(createAccColorScheme().get()).toMatchObject({ value: 'system', system: 'dark', resolved: 'dark' });
  });
});

describe('createMediaFeature', () => {
  it('reads forced-colors and prefers-contrast through the same shared-listener helper', () => {
    media = installMatchMedia({ [MEDIA_FEATURES.forcedColors]: false, [MEDIA_FEATURES.moreContrast]: true });
    const forced = createMediaFeature(MEDIA_FEATURES.forcedColors);
    const forcedToo = createMediaFeature(MEDIA_FEATURES.forcedColors);
    const contrast = createMediaFeature(MEDIA_FEATURES.moreContrast);
    expect(forced.get()).toEqual({ matches: false, known: true });
    expect(contrast.get()).toEqual({ matches: true, known: true });
    const heard = vi.fn();
    stops.push(forced.subscribe(heard), forcedToo.subscribe(() => {}), contrast.subscribe(() => {}));
    expect(media.listeners(MEDIA_FEATURES.forcedColors)).toBe(1);
    media.set(MEDIA_FEATURES.forcedColors, true);
    expect(heard).toHaveBeenCalledWith({ matches: true, known: true });
  });

  it('answers initial without matchMedia, and keeps ACC window queries as presets', () => {
    media = installMatchMedia();
    media.restore();
    expect(createMediaFeature(ACC_MEDIA_QUERIES.compact, { initial: false }).get()).toEqual({ matches: false, known: false });
    expect(ACC_MEDIA_QUERIES).toEqual({
      compact: '(max-width: 639px)',
      narrow: '(max-width: 1023px)',
      coarseTouch: '(pointer: coarse) and (max-width: 1023px)',
      tapSubmenu: '(hover: none) and (max-width: 639px)',
    });
  });

  it('uses the older addListener pair where a browser lacks addEventListener on the list', () => {
    const added: (() => void)[] = [];
    const view = {
      matchMedia: () => ({ media: '(x)', matches: true, addListener: (h: () => void) => added.push(h), removeListener: (h: () => void) => added.splice(added.indexOf(h), 1) }),
    } as unknown as Window;
    const feature = createMediaFeature('(x)', { view });
    const stop = feature.subscribe(() => {});
    expect(added).toHaveLength(1);
    stop();
    expect(added).toHaveLength(0);
  });
});

describe('createPointerKind', () => {
  const PHONE = { '(pointer: coarse)': true, '(hover: none)': true, '(any-pointer: coarse)': true, '(any-hover: none)': true };
  const LAPTOP = { '(pointer: fine)': true, '(hover: hover)': true, '(any-pointer: fine)': true, '(any-hover: hover)': true };

  it('reads a phone and a laptop', () => {
    media = installMatchMedia(PHONE);
    expect(createPointerKind().get()).toEqual({ pointer: 'coarse', hover: 'none', anyPointer: 'coarse', anyHover: 'none' });
    media.restore();
    media = installMatchMedia(LAPTOP);
    expect(createPointerKind().get()).toEqual({ pointer: 'fine', hover: 'hover', anyPointer: 'fine', anyHover: 'hover' });
  });

  it('reads an unknown feature as unknown, and returns initial without a window matchMedia', () => {
    media = installMatchMedia({}, ['(pointer: fine)']);
    expect(createPointerKind().get().pointer).toBe('unknown');
    media.restore();
    expect(createPointerKind({ initial: { pointer: 'coarse' } }).get()).toEqual({ pointer: 'coarse', hover: 'unknown', anyPointer: 'unknown', anyHover: 'unknown' });
  });

  it('hears a mouse plugged into a tablet, with one listener per query on the window', () => {
    media = installMatchMedia(PHONE);
    const kinds = [createPointerKind(), createPointerKind()];
    const heard = vi.fn();
    stops.push(kinds[0]!.subscribe(heard), kinds[1]!.subscribe(() => {}));
    expect(media.listeners('(any-pointer: fine)')).toBe(1);
    media.set('(any-pointer: fine)', true);
    expect(heard).toHaveBeenLastCalledWith(expect.objectContaining({ anyPointer: 'fine', pointer: 'coarse' }));
    stops.splice(0).forEach((stop) => stop());
    expect(media.listeners('(any-pointer: fine)')).toBe(0);
  });

  it('hydrate keeps initial until something subscribes', () => {
    media = installMatchMedia(LAPTOP);
    const kind = createPointerKind({ hydrate: true, initial: { pointer: 'coarse', hover: 'none' } });
    expect(kind.get().pointer).toBe('coarse');
    stops.push(kind.subscribe(() => {}));
    expect(kind.get().pointer).toBe('fine');
  });

  it('isHoverPointer: ACC rule, a touch never starts hover intent; strict refuses an unknown type too', () => {
    expect(isHoverPointer({ pointerType: 'touch' })).toBe(false);
    expect(isHoverPointer({ pointerType: 'mouse' })).toBe(true);
    expect(isHoverPointer({ pointerType: 'pen' })).toBe(true);
    expect(isHoverPointer({ pointerType: '' })).toBe(true);
    expect(isHoverPointer({ pointerType: '' }, { strict: true })).toBe(false);
    expect(isHoverPointer({ pointerType: 'pen' }, { strict: true })).toBe(true);
  });

  it('canHover reads any-hover first', () => {
    expect(canHover({ pointer: 'coarse', hover: 'none', anyPointer: 'fine', anyHover: 'hover' })).toBe(true);
    expect(canHover({ pointer: 'coarse', hover: 'none', anyPointer: 'coarse', anyHover: 'none' })).toBe(false);
    expect(canHover({ pointer: 'unknown', hover: 'unknown', anyPointer: 'unknown', anyHover: 'unknown' })).toBe(true);
  });
});

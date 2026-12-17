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

// ThemeProvider: the palette it hands out is the one for the current theme and mode, the same values it writes to
// the page's style tag, and a theme key it does not know falls back to the default theme.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import { themes } from '../../styles/colors-themes-gm3.ts';
import { ThemeProvider, useTheme } from '../ThemeContext.tsx';

/** The provider's value, read through a hook under it: `theme()` is always the latest. */
const mount = () => {
  const { result } = renderHook(() => useTheme(), { wrapper: ThemeProvider });
  return () => result.current;
};
const styleTag = () => document.getElementById('app-theme-styles')?.innerHTML ?? '';

beforeEach(() => window.localStorage.clear());
afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe('ThemeProvider palette', () => {
  it('is the default theme\'s palette for the mode it mounted in', () => {
    const theme = mount();
    expect(theme().themeKey).toBe('default');
    expect(theme().palette).toBe(themes.default[theme().mode]);
    expect(styleTag()).toContain(`--color-primary: ${theme().palette['--color-primary']};`);
  });

  it('follows the mode', () => {
    const theme = mount();
    act(() => theme().setThemePreference('dark'));
    expect(theme().mode).toBe('dark');
    expect(theme().palette).toBe(themes.default.dark);
    expect(styleTag().startsWith('html.dark {')).toBe(true);
    act(() => theme().setThemePreference('light'));
    expect(theme().palette).toBe(themes.default.light);
    expect(styleTag().startsWith(':root {')).toBe(true);
  });

  it('follows the theme key', () => {
    const theme = mount();
    const other = Object.keys(themes).find((key) => key !== 'default');
    if (!other) return;
    act(() => theme().setThemeKey(other));
    expect(theme().themeKey).toBe(other);
    expect(theme().palette).toBe(themes[other][theme().mode]);
  });

  it('falls back to the default theme for a key it does not know', () => {
    const theme = mount();
    act(() => theme().setThemeKey('no-such-theme'));
    expect(theme().themeKey).toBe('default');
    expect(theme().palette).toBe(themes.default[theme().mode]);
  });
});

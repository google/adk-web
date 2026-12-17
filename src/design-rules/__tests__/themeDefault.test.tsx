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

/**
 * Theme mode (F10): the mode follows the system on entry unless this browser saved a pick (`acc.theme.mode`), and lands
 * on <html> (`data-theme`, the `dark` class) before paint (index.html) and after load (ThemeContext). Palette selection
 * is retired; UI kit `--acc-*` tokens sit on `:root` and `:root.dark` in index.css.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeProvider, useTheme } from '../../contexts/ThemeContext.tsx';
import {
  MODE_STORAGE_KEY,
  readStoredThemePreference,
  themeParamFromHref,
} from '../../contexts/themeMode.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const uiRoot = path.resolve(here, '../../..');
const css = fs.readFileSync(path.join(uiRoot, 'index.css'), 'utf8');
const html = fs.readFileSync(path.join(uiRoot, 'index.html'), 'utf8');

const TOKENS = ['--acc-card-edge', '--acc-bar', '--acc-bar-track', '--acc-pop', '--acc-pop-good', '--acc-pop-warn', '--acc-pop-bad'];

const mockSystem = (dark: boolean) => {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: query.includes('dark') ? dark : false,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
};

const Probe: React.FC = () => {
  const { mode, themePreference, setThemePreference } = useTheme();
  return (
    <div>
      <span data-testid="mode">{mode}</span>
      <span data-testid="pref">{themePreference}</span>
      <button onClick={() => setThemePreference('light')}>light</button>
    </div>
  );
};

describe('theme mode default and tokens', () => {
  beforeEach(() => {
    window.localStorage.clear();
    delete document.documentElement.dataset.palette;
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    window.localStorage.clear();
  });

  it('follows the system on entry: light OS, light theme', () => {
    mockSystem(false);
    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    );
    expect(screen.getByTestId('pref').textContent).toBe('system');
    expect(screen.getByTestId('mode').textContent).toBe('light');
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(document.documentElement.dataset.palette).toBeUndefined();
    expect(document.documentElement.classList.contains('dark')).toBe(false);
  });

  it('follows the system on entry: dark OS, dark theme', () => {
    mockSystem(true);
    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    );
    expect(screen.getByTestId('mode').textContent).toBe('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
  });

  it('saves a mode pick per browser without setting a palette attribute', () => {
    mockSystem(true);
    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    );
    act(() => screen.getByText('light').click());
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(document.documentElement.dataset.palette).toBeUndefined();
    expect(window.localStorage.getItem(MODE_STORAGE_KEY)).toBe('light');
  });

  it('reads saved mode pick on the next entry, and ignores unknown values', () => {
    window.localStorage.setItem(MODE_STORAGE_KEY, 'light');
    expect(readStoredThemePreference()).toBe('light');
    window.localStorage.setItem(MODE_STORAGE_KEY, 'sepia');
    expect(readStoredThemePreference()).toBe('system');
  });

  it('takes ?theme= from the URL, after the hash route too, and ignores unknown values', () => {
    window.history.replaceState(null, '', '/?theme=light');
    expect(readStoredThemePreference()).toBe('light');
    expect(window.localStorage.getItem(MODE_STORAGE_KEY)).toBeNull();
    window.history.replaceState(null, '', '/#/agents/billing_assistant?theme=dark');
    expect(readStoredThemePreference()).toBe('dark');
    expect(themeParamFromHref('theme', 'http://x/#/agents/a/eval-runs?theme=light')).toBe('light');
    window.history.replaceState(null, '', '/?theme=sepia');
    expect(readStoredThemePreference()).toBe('system');
    window.history.replaceState(null, '', '/');
  });

  it('saves a link’s mode after mount', () => {
    mockSystem(true);
    window.history.replaceState(null, '', '/#/?theme=light');
    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    );
    expect(screen.getByTestId('mode').textContent).toBe('light');
    expect(window.localStorage.getItem(MODE_STORAGE_KEY)).toBe('light');
    window.history.replaceState(null, '', '/');
  });

  it('defines every --acc-* token on :root with UI kit roles only and no data-palette blocks', () => {
    const root = css.slice(css.indexOf('/* [acc-tokens]'), css.indexOf('/* [/acc-tokens] */'));
    for (const token of TOKENS) expect(root).toContain(`${token}:`);
    expect(css).not.toContain('data-palette');
    expect(root.replace(/\/\*[\s\S]*?\*\//g, '')).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(/i);
  });

  it('resolves the mode before paint in index.html without palette attributes or storage keys', () => {
    const script = html.slice(html.indexOf('[foundations] Theme before paint'), html.indexOf('</script>', html.indexOf('[foundations] Theme before paint')));
    expect(script).toContain(`'${MODE_STORAGE_KEY}'`);
    expect(script).toContain('prefers-color-scheme: dark');
    expect(script).toContain('window.location.href');
    expect(script).toContain("setAttribute('data-theme'");
    expect(script).not.toContain('data-palette');
    expect(script).not.toContain('acc.theme.palette');
    expect(fs.readFileSync(path.join(uiRoot, 'src/contexts/ThemeContext.tsx'), 'utf8')).not.toMatch(/initialPreference = \(\): ThemePreference => 'dark'/);
  });
});

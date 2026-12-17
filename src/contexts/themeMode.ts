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

// Theme mode preference (`acc.theme.mode`): System (default), Light, or Dark.
// `html[data-theme]` (plus the `dark` class) holds the resolved mode, set before paint by `ui/index.html` and after
// load by `ThemeContext`.

import { storageItem } from '../platform/storage/webStorage.ts';

export type ThemePreference = 'system' | 'light' | 'dark';
export type ResolvedMode = 'light' | 'dark';

const DEFAULT_THEME_PREFERENCE: ThemePreference = 'system';

/** localStorage key, per browser. `ui/index.html` reads the same key before paint. */
export const MODE_STORAGE_KEY = 'acc.theme.mode';

/** URL override: `?theme=system|light|dark` applies and is saved for this browser. */
const MODE_URL_PARAM = 'theme';

const DARK_QUERY = '(prefers-color-scheme: dark)';

const isThemePreference = (v: unknown): v is ThemePreference => v === 'system' || v === 'light' || v === 'dark';
const parseThemePreference = (v: unknown): ThemePreference => (isThemePreference(v) ? v : DEFAULT_THEME_PREFERENCE);

// Storage can be missing, blocked, or throw (some private modes): the SDK's storage family never throws, a failed
// read falls back to the default, and a refused write holds the choice for this visit only.
const read = (key: string): string | null => storageItem(key).get();

export const writeThemeChoice = (key: string, value: string): void => {
  storageItem(key).set(value);
};

/**
 * A URL value anywhere in the href, the hash route included (`#/agents/x?theme=dark`).
 */
export const themeParamFromHref = (param: string, href: string): string | null => {
  const match = new RegExp(`[?&]${param}=([^&#]*)`).exec(href);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return null;
  }
};

const fromUrl = (param: string): string | null => {
  try {
    return themeParamFromHref(param, window.location.href);
  } catch {
    return null;
  }
};

/** The mode preference for this load: the URL's, else this browser's saved pick, else System. Reads only. */
export const readStoredThemePreference = (): ThemePreference => {
  const url = fromUrl(MODE_URL_PARAM);
  return isThemePreference(url) ? url : parseThemePreference(read(MODE_STORAGE_KEY));
};

/** Saves a valid `?theme=` from the URL for this browser (ThemeContext calls it once, after mount). */
export const persistThemeChoicesFromUrl = (): void => {
  const mode = fromUrl(MODE_URL_PARAM);
  if (isThemePreference(mode)) writeThemeChoice(MODE_STORAGE_KEY, mode);
};

/** The OS appearance. Dark where the browser can't say (jsdom), the old default. */
const systemMode = (): ResolvedMode => {
  try {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return 'dark';
    return window.matchMedia(DARK_QUERY).matches ? 'dark' : 'light';
  } catch {
    return 'dark';
  }
};

export const resolveMode = (preference: ThemePreference): ResolvedMode => (preference === 'system' ? systemMode() : preference);

/** The installed app's title bar: the canvas surface (dark canvas is surface-dim); `ui/index.html` mirrors it. */
export const THEME_COLOR: Record<ResolvedMode, string> = { light: '#fcfbfa', dark: '#191919' };

/** Writes the resolved mode onto `<html>`. */
export const applyThemeAttributes = (mode: ResolvedMode): void => {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.dataset.theme = mode;
  root.classList.toggle('dark', mode === 'dark');
  root.style.colorScheme = mode;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLOR[mode]);
};

export const DARK_MEDIA_QUERY = DARK_QUERY;

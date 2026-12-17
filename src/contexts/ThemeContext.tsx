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

import React, { createContext, useState, useEffect, useContext, useMemo, useCallback } from 'react';
import {
  DARK_MEDIA_QUERY,
  MODE_STORAGE_KEY,
  applyThemeAttributes,
  persistThemeChoicesFromUrl,
  readStoredThemePreference,
  resolveMode,
  writeThemeChoice,
  type ThemePreference,
} from './themeMode.ts';
import { themes as themesGM3, type Theme as ThemeGM3, type ThemePalette as ThemePaletteGM3 } from '../styles/colors-themes-gm3.ts';

type Theme = ThemeGM3;
type ThemePalette = ThemePaletteGM3;

export type { ThemePreference } from './themeMode.ts';

interface ThemeContextType {
  themeKey: string;
  setThemeKey: React.Dispatch<React.SetStateAction<string>>;
  mode: 'light' | 'dark';
  setMode: React.Dispatch<React.SetStateAction<'light' | 'dark'>>;
  themePreference: ThemePreference;
  setThemePreference: (pref: ThemePreference) => void;
  availableThemes: Theme[];
  themes: { [key: string]: Theme };
  palette: ThemePalette;
}

export const ThemeContext = createContext<ThemeContextType | null>(null);

/**
 * Converts a hex color string to an RGB string "r, g, b".
 * @param hex - The hex color string (e.g., "#RRGGBB").
 * @returns The RGB string or null if the format is invalid.
 */
const hexToRgb = (hex: string): string | null => {
  if (!hex || hex.length !== 7 || hex[0] !== '#') return null;
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  if (isNaN(r) || isNaN(g) || isNaN(b)) return null;
  return `${r}, ${g}, ${b}`;
};

/**
 * The app follows the system theme on entry, unless
 * this browser saved a pick under the gear's Theme. `index.html` resolves the same choice before paint.
 */
const initialPreference = (): ThemePreference => readStoredThemePreference();

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const themes = themesGM3;
  const defaultThemeKey = 'default';
  
  const [themeKey, setThemeKey] = useState(defaultThemeKey);
  const [themePreference, setThemePreferenceState] = useState<ThemePreference>(initialPreference);
  // Resolved before the first paint, so a light OS never draws a dark frame first (or the reverse).
  const [mode, setMode] = useState<'light' | 'dark'>(() => resolveMode(initialPreference()));
  // A key no theme has falls back to the default theme.
  const knownTheme = themes[themeKey] as Theme | undefined;
  if (!knownTheme) setThemeKey(defaultThemeKey);
  const palette: ThemePalette = (knownTheme ?? themes[defaultThemeKey])[mode];

  // A pick resolves the mode at once and is saved for this browser; System then follows the OS through the listener below.
  const setThemePreference = useCallback((preference: ThemePreference) => {
    setThemePreferenceState(preference);
    setMode(resolveMode(preference));
    writeThemeChoice(MODE_STORAGE_KEY, preference);
  }, []);

  // While System is on, follow the OS's appearance as it changes.
  useEffect(() => {
    if (themePreference !== 'system' || typeof window.matchMedia !== 'function') return;
    const mediaQuery = window.matchMedia(DARK_MEDIA_QUERY);
    const handler = (e: MediaQueryListEvent) => {
      setMode(e.matches ? 'dark' : 'light');
    };
    mediaQuery.addEventListener('change', handler);
    return () => mediaQuery.removeEventListener('change', handler);
  }, [themePreference]);

  // A `?theme=` link's choice persists like a gear pick; saved after mount, never during render.
  useEffect(() => {
    persistThemeChoicesFromUrl();
  }, []);

  // `html[data-theme]` and `.dark` keep CSS mode selectors in sync.
  useEffect(() => {
    applyThemeAttributes(mode);
  }, [mode]);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', mode === 'dark');

    const generateCssBlock = (palette: ThemePalette): string => {
      let css = '';
      for (const [key, value] of Object.entries(palette)) {
        css += `${key}: ${value};`;
      }
      
      const primaryRgb = hexToRgb(palette['--color-primary']);
      const onPrimaryRgb = hexToRgb(palette['--color-on-primary']);
      const secondaryRgb = hexToRgb(palette['--color-secondary']);
      const onSecondaryContainerRgb = hexToRgb(palette['--color-on-secondary-container']);
      const onSurfaceRgb = hexToRgb(palette['--color-on-surface']);
      const onSurfaceVariantRgb = hexToRgb(palette['--color-on-surface-variant']);
      const surfaceRgb = hexToRgb(palette['--color-surface']);
      const outlineRgb = hexToRgb(palette['--color-outline']);
      const outlineVariantRgb = hexToRgb(palette['--color-outline-variant']);
      
      if (primaryRgb) css += `--color-primary-rgb: ${primaryRgb};`;
      if (onPrimaryRgb) css += `--color-on-primary-rgb: ${onPrimaryRgb};`;
      if (secondaryRgb) css += `--color-secondary-rgb: ${secondaryRgb};`;
      if (onSecondaryContainerRgb) css += `--color-on-secondary-container-rgb: ${onSecondaryContainerRgb};`;
      if (onSurfaceRgb) css += `--color-on-surface-rgb: ${onSurfaceRgb};`;
      if (onSurfaceVariantRgb) css += `--color-on-surface-variant-rgb: ${onSurfaceVariantRgb};`;
      if (surfaceRgb) css += `--color-surface-rgb: ${surfaceRgb};`;
      if (outlineRgb) css += `--color-outline-rgb: ${outlineRgb};`;
      if (outlineVariantRgb) css += `--color-outline-variant-rgb: ${outlineVariantRgb};`;

      return css;
    };

    const cssBlock = generateCssBlock(palette);
    const modeSelector = mode === 'dark' ? 'html.dark' : ':root';

    let finalCss = `${modeSelector} { ${cssBlock} }`;

    let styleTag = document.getElementById('app-theme-styles');
    if (!styleTag) {
      styleTag = document.createElement('style');
      styleTag.id = 'app-theme-styles';
      document.head.appendChild(styleTag);
    }
    styleTag.innerHTML = finalCss;

  }, [palette, mode]);

  const value = useMemo(() => ({
    themeKey,
    setThemeKey,
    mode,
    setMode,
    themePreference,
    setThemePreference,
    availableThemes: Object.values(themes),
    themes,
    palette,
  }), [themeKey, mode, themePreference, setThemePreference, themes, palette]);

  return (
    <ThemeContext.Provider value={value}>
      {children}
    </ThemeContext.Provider>
  );
};

export const useOptionalTheme = (): ThemeContextType | null => useContext(ThemeContext);

export const useTheme = (): ThemeContextType => {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return context;
};
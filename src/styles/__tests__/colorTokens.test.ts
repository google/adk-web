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

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';
import { THEME_COLOR } from '../../contexts/themeMode.ts';
import { geColors } from '../colors-ge.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const INDEX_CSS = fs.readFileSync(path.resolve(HERE, '../../../index.css'), 'utf8');
const INDEX_HTML = fs.readFileSync(path.resolve(HERE, '../../../index.html'), 'utf8');
const TAILWIND_CONFIG = fs.readFileSync(path.resolve(HERE, '../../../tailwind.config.cjs'), 'utf8');

// Pinned system color values for light and dark themes. Guards against
// accidental drift in surfaces, inks, code, semantic, and fixed tokens.
const SYSTEM_COLORS = {
  light: {
    surface: '#FCFBFA',
    'surface-bright': '#FFFFFF',
    'surface-dim': '#F1F0EF',
    'on-surface': '#121212',
    'on-surface-variant': 'rgba(18, 18, 18, 0.58)',
    'on-surface-low': 'rgba(18, 18, 18, 0.08)',
    'code-background': '#161616',
    error: '#C22733',
    'error-container': '#FFE3E1',
    'on-error-container': '#AD202C',
    positive: '#007644',
    'positive-container': '#D5F4DF',
    'on-positive-container': '#00663A',
    warning: '#9E5C00',
    'warning-container': '#FFE7D1',
    'on-warning-container': '#8B5000',
    black: '#000000',
    white: '#FFFFFF',
  },
  dark: {
    surface: '#111111',
    'surface-bright': '#222222',
    'surface-dim': '#191919',
    'on-surface': '#EAEAEA',
    'on-surface-variant': 'rgba(234, 234, 234, 0.60)',
    'on-surface-low': 'rgba(234, 234, 234, 0.12)',
    'code-background': '#191919',
    error: '#FF7D7A',
    'error-container': '#451918',
    'on-error-container': '#FF928D',
    positive: '#3FC67F',
    'positive-container': '#112C1C',
    'on-positive-container': '#57CE8C',
    warning: '#FDA74D',
    'warning-container': '#3F250A',
    'on-warning-container': '#FFB266',
    black: '#000000',
    white: '#FFFFFF',
  },
} as const;

// Pinned accent color values for light and dark themes.
const ACCENT_COLORS = {
  light: { accent: '#A9D0FA', 'accent-container': '#E3F0FE', 'accent-fixed': '#1B89E4' },
  dark: { accent: '#114777', 'accent-container': '#0A3153', 'accent-fixed': '#1B89E4' },
} as const;

describe('system color tokens stay pinned', () => {
  for (const mode of ['light', 'dark'] as const) {
    it(`${mode}: surfaces, inks, code, semantic and fixed colors`, () => {
      const palette = geColors[mode] as Record<string, string>;
      for (const [role, value] of Object.entries(SYSTEM_COLORS[mode])) {
        expect(palette[`--sys-color-${role}`]?.toUpperCase(), role).toBe(value.toUpperCase());
      }
    });

    it(`${mode}: accent family`, () => {
      const palette = geColors[mode] as Record<string, string>;
      for (const [role, value] of Object.entries(ACCENT_COLORS[mode])) {
        expect(palette[`--sys-color-${role}`]?.toUpperCase(), role).toBe(value.toUpperCase());
      }
    });

    it(`${mode}: the nav rail stays on the sidebar role (surface-bright)`, () => {
      const palette = geColors[mode] as Record<string, string>;
      expect(palette['--sys-color-nav-rail-surface']).toBe(palette['--sys-color-surface-bright']);
    });
  }

  it('keeps static copies in index.html and themeMode.ts in sync with colors-ge.ts', () => {
    const lightSurface = geColors.light['--sys-color-surface'].toLowerCase();
    const darkSurface = geColors.dark['--sys-color-surface'].toLowerCase();
    const darkCanvas = geColors.dark['--sys-color-surface-dim'].toLowerCase();

    expect(THEME_COLOR.light.toLowerCase()).toBe(lightSurface);
    expect(THEME_COLOR.dark.toLowerCase()).toBe(darkCanvas);
    expect(INDEX_HTML.toLowerCase()).toContain(`var(--sys-color-surface, ${lightSurface})`);
    expect(INDEX_HTML.toLowerCase()).toContain(`var(--sys-color-surface, ${darkSurface})`);
  });
});

function parseHex(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  return [
    Number.parseInt(clean.slice(0, 2), 16),
    Number.parseInt(clean.slice(2, 4), 16),
    Number.parseInt(clean.slice(4, 6), 16),
  ];
}

function parseRgba(rgba: string): [number, number, number, number] {
  const m = rgba.match(/^rgba\(\s*(\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\s*\)$/);
  expect(m, rgba).toBeTruthy();
  return [Number(m![1]), Number(m![2]), Number(m![3]), Number(m![4])];
}

function compositeOver(fg: [number, number, number, number], bg: [number, number, number]): [number, number, number] {
  const [r, g, b, a] = fg;
  return [
    Math.round(r * a + bg[0] * (1 - a)),
    Math.round(g * a + bg[1] * (1 - a)),
    Math.round(b * a + bg[2] * (1 - a)),
  ];
}

const STATE_COLORS = {
  light: {
    'state-hover': 'rgba(0, 0, 0, 0.08)',
    'state-focus': 'rgba(0, 0, 0, 0.10)',
    'state-pressed': 'rgba(0, 0, 0, 0.12)',
  },
  dark: {
    'state-hover': 'rgba(255, 255, 255, 0.08)',
    'state-focus': 'rgba(255, 255, 255, 0.10)',
    'state-pressed': 'rgba(255, 255, 255, 0.12)',
  },
} as const;

describe('[neutral band and hover] state layers stay neutral on-surface and the wave band paints the lighter subtle shade', () => {
  for (const mode of ['light', 'dark'] as const) {
    it(`${mode}: state-hover, state-focus, and state-pressed stay neutral on-surface (never tinted)`, () => {
      const palette = geColors[mode] as Record<string, string>;
      for (const [role, value] of Object.entries(STATE_COLORS[mode])) {
        expect(palette[`--sys-color-${role}`], role).toBe(value);
        const [r, g, b] = parseRgba(palette[`--sys-color-${role}`]);
        expect(r).toBe(g);
        expect(g).toBe(b);
      }
    });
  }

  // The band is the lighter shade (4% on-surface over surface-bright, rgb(246, 246, 246)), not the
  // 8% hover shade (rgb(235, 235, 235)) it fell back to when a token rename orphaned its saved pick.
  it('every wave band (`--acc-wave-band-surface`, `[wave band one look]`) paints 4% on-surface over surface-bright (rgb(246, 246, 246)), lighter than the 8% hover layer, and the half-step ladder mix in dark', () => {
    const card = parseHex(geColors.light['--sys-color-surface-bright']);
    const onSurface = parseHex(geColors.light['--sys-color-on-surface']);
    const hoverOnCard = compositeOver(parseRgba(geColors.light['--sys-color-state-hover']), card);
    const bandLight: [number, number, number] = [
      Math.round(onSurface[0] * 0.04 + card[0] * 0.96),
      Math.round(onSurface[1] * 0.04 + card[1] * 0.96),
      Math.round(onSurface[2] * 0.04 + card[2] * 0.96),
    ];
    expect(bandLight).toEqual([246, 246, 246]);
    expect(hoverOnCard).toEqual([235, 235, 235]);

    const bandBlock = INDEX_CSS.slice(
      INDEX_CSS.indexOf('/* [home agents wave band]'),
      INDEX_CSS.indexOf('/* [/home agents wave band] */'),
    );
    expect(bandBlock).toContain(
      '--acc-wave-band-surface: color-mix(in srgb, var(--sys-color-on-surface) 4%, var(--sys-color-surface-bright));',
    );
    expect(bandBlock).toContain(
      '--acc-wave-band-surface: color-mix(in srgb, var(--ladder-surface) 50%, var(--ladder-surface-dim));',
    );
    expect(bandBlock).toContain('background-color: var(--acc-wave-band-surface);');
    expect(bandBlock).not.toContain('surface-cool');
    expect(bandBlock).not.toContain('accent-container');

    expect(INDEX_CSS).not.toContain('data-palette');
    expect(INDEX_CSS).not.toContain('rgba(15, 60, 143');
    expect(INDEX_HTML).not.toContain('rgba(15, 60, 143');
    expect(TAILWIND_CONFIG).not.toContain('rgba(15, 60, 143');
  });
});


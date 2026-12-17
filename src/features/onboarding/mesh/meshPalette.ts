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
 * The welcome shader's palette: six stops derived from the V2
 * accent tonal palette (light #c6e0fc, #a9d0fa, #e3f0fe; dark #0b253d, #0a3153, #114777). It has no tone per
 * mode or per card, and nothing pushes a colour past its stop.
 *
 * The stops live once, in root `index.css`, as custom properties on `.acc-welcome-mesh`:
 * the four corner fields (`--acc-welcome-tl/tr/br/bl`, each a stop with its strength as alpha), the veil's strength
 * (`--acc-welcome-veil`) and the pool's colour (`--acc-welcome-pool`). The CSS fallback draws them as gradients; the
 * shader reads the same values from hidden probe elements (`readMeshPalette`), and again when the theme flips, so the two
 * renderers draw one picture. TS and TSX hold no colour (`colorTokens.test.ts`). The sparks take accent-fixed, read the
 * same way (UI kit: accent ink marks AI output).
 *
 * Colours stay in sRGB (0-1, gamma-encoded): the shader blends in the same space as the page compositor and the CSS
 * gradients, which is what makes its frame match the fallback's.
 */

export type RGB = [number, number, number];
type RGBA = [number, number, number, number];

/** The four corner fields, clockwise from the top left (the CSS fallback's order, which is also its paint order). */
export const MESH_FIELDS = ['tl', 'tr', 'br', 'bl'] as const;
export type MeshField = (typeof MESH_FIELDS)[number];

/**
 * The pointer's response per theme (numbers, not colours). `poolPeak`: the pool's coverage at full strength, about a
 * third (light takes a little more: its stops sit close to the surface). `spark`: the sparks' opacity in accent-fixed.
 */
export const MESH_RESPONSE = {
  light: { poolPeak: 0.42, spark: 0.7 },
  dark: { poolPeak: 0.38, spark: 0.8 },
} as const;

/** The CSS custom property behind a field's probe. */
export const meshFieldVar = (field: MeshField): string => `--acc-welcome-${field}`;

/**
 * A computed CSS colour (`getComputedStyle(el).color`) as sRGB 0-1 with alpha. Reads the legacy `rgb(r, g, b)` and
 * `rgba(r, g, b, a)` forms (0-255) and the `color(srgb r g b / a)` form (0-1) a `color-mix()` computes to; `null` for
 * anything else.
 */
export function parseCssColor(text: string): RGBA | null {
  const s = text.trim().toLowerCase();
  const nums = (s.match(/-?\d*\.?\d+(?:e-?\d+)?%?/g) ?? []).map((n) => (n.endsWith('%') ? Number(n.slice(0, -1)) / 100 : Number(n)));
  if (nums.length < 3) return null;
  const a = nums.length >= 4 ? nums[3] : 1;
  if (s.startsWith('color(srgb')) return [nums[0], nums[1], nums[2], a];
  if (s.startsWith('rgb')) return [nums[0] / 255, nums[1] / 255, nums[2] / 255, a];
  return null;
}

/**
 * What the shader needs from the page, all sRGB 0-1. `fields`: colour and strength (alpha) per corner. `poolPeak` is
 * the theme's peak.
 */
export type MeshTheme = {
  dark: boolean;
  surface: RGB;
  veil: number;
  fields: RGBA[];
  pool: RGB;
  spark: RGB;
  poolPeak: number;
  sparkAlpha: number;
};

/**
 * Reads the probes under `root` (`[data-acc-wm-surface]`, `[data-acc-wm-veil]`, `[data-acc-wm-field="tl"...]`,
 * `[data-acc-wm-pool]`, `[data-acc-wm-spark]`, each coloured `var(--...)` in the TSX). A field that does not resolve reads
 * as no light (strength 0), never black.
 */
export function readMeshPalette(root: HTMLElement): MeshTheme {
  const dark = document.documentElement.classList.contains('dark');
  const read = (sel: string): RGBA | null => {
    const el = root.querySelector(sel);
    return el ? parseCssColor(getComputedStyle(el).color) : null;
  };
  const s = read('[data-acc-wm-surface]');
  const surface: RGB = s ? [s[0], s[1], s[2]] : dark ? [0.063, 0.071, 0.082] : [0.976, 0.984, 0.992];
  const veil = read('[data-acc-wm-veil]')?.[3] ?? (dark ? 0.92 : 0.88);
  const fields = MESH_FIELDS.map((f): RGBA => read(`[data-acc-wm-field="${f}"]`) ?? [surface[0], surface[1], surface[2], 0]);
  const p = read('[data-acc-wm-pool]');
  const k = read('[data-acc-wm-spark]');
  const response = MESH_RESPONSE[dark ? 'dark' : 'light'];
  return {
    dark,
    surface,
    veil,
    fields,
    pool: p ? [p[0], p[1], p[2]] : [fields[0][0], fields[0][1], fields[0][2]],
    spark: k ? [k[0], k[1], k[2]] : [fields[0][0], fields[0][1], fields[0][2]],
    poolPeak: response.poolPeak,
    sparkAlpha: response.spark,
  };
}

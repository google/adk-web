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

// The welcome shader's palette: one palette of the UI kit
// glow-blue family, whose stops live once in root `index.css` and reach the shader as computed colours.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { MESH_FIELDS, MESH_RESPONSE, meshFieldVar, parseCssColor, readMeshPalette } from '../mesh/meshPalette.ts';
import { MESH_FRAGMENT } from '../mesh/meshShader.ts';

const ROOT_CSS = fs.readFileSync(path.resolve(__dirname, '../../../../index.css'), 'utf8');
const block = ROOT_CSS.slice(
  ROOT_CSS.indexOf('/* [onboarding cinematic]'),
  ROOT_CSS.indexOf('/* [/onboarding cinematic] */'),
);

describe('parseCssColor', () => {
  it('reads the legacy rgb() and rgba() forms and the color(srgb ... / a) form, as sRGB 0-1 with alpha', () => {
    expect(parseCssColor('rgb(255, 255, 255)')).toEqual([1, 1, 1, 1]);
    expect(parseCssColor('rgba(0, 0, 0, 0.5)')).toEqual([0, 0, 0, 0.5]);
    expect(parseCssColor('color(srgb 0.5 0.25 1 / 0.7)')).toEqual([0.5, 0.25, 1, 0.7]);
    expect(parseCssColor('color(srgb 0.5 0.25 1)')).toEqual([0.5, 0.25, 1, 1]);
    expect(parseCssColor('transparent')).toBeNull();
    expect(parseCssColor('')).toBeNull();
  });
});

describe('the stops', () => {
  it("defines each corner field once per theme, in the CSS fallback's clockwise order, as a stop with a strength", () => {
    for (const f of MESH_FIELDS) {
      const decls = [
        ...block.matchAll(new RegExp(`${meshFieldVar(f)}:\\s*color-mix\\(in srgb, (#[0-9a-f]{6}) (\\d+)%, transparent\\);`, 'g')),
      ];
      expect(decls, f).toHaveLength(2);
      for (const d of decls) expect(+d[2], `${f} strength`).toBeLessThanOrEqual(100);
    }
  });

  it('pushes no colour past its stop: the shader holds no boost, no pow on a colour and no added white', () => {
    expect(MESH_FRAGMENT).not.toMatch(/\* 2\.6|pow\(C|pow\(c|vec3\(1\.0\)\s*,|sheen|ridge|fold/);
  });

  it('keeps the pool about a third and the sparks readable in both themes', () => {
    for (const t of ['light', 'dark'] as const) {
      expect(MESH_RESPONSE[t].poolPeak).toBeGreaterThan(0.25);
      expect(MESH_RESPONSE[t].poolPeak).toBeLessThan(0.45);
      expect(MESH_RESPONSE[t].spark).toBeLessThanOrEqual(1);
    }
  });
});

describe('the pointer light', () => {
  it('pools the accent stop round the pointer, the fields drawn at their own strength', () => {
    expect(MESH_FRAGMENT).not.toMatch(/u_lift/);
    expect(MESH_FRAGMENT).toMatch(/float a = min\(u_field\[i\]\.a \* pr, 1\.0\);/);
    expect(MESH_FRAGMENT).toMatch(/float ap = u_poolPeak \* u_ptr\.z \* shape;/);
  });
});

describe('readMeshPalette', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    document.documentElement.classList.remove('dark');
  });

  it('reads the fields, the veil, the pool and accent-fixed from probe elements; a missing field reads as no light', () => {
    const root = document.createElement('div');
    root.innerHTML = `
      <span data-acc-wm-surface style="color: rgb(249, 251, 253)"></span>
      <span data-acc-wm-veil style="color: rgba(249, 251, 253, 0.88)"></span>
      <span data-acc-wm-field="tl" style="color: rgba(198, 224, 252, 1)"></span>
      <span data-acc-wm-field="tr" style="color: rgba(169, 208, 250, 0.7)"></span>
      <span data-acc-wm-pool style="color: rgb(169, 208, 250)"></span>
      <span data-acc-wm-spark style="color: rgb(27, 137, 228)"></span>`;
    document.body.appendChild(root);
    const theme = readMeshPalette(root);
    expect(theme.dark).toBe(false);
    expect(theme.veil).toBeCloseTo(0.88, 6);
    expect(theme.fields[0][3]).toBe(1);
    expect(theme.fields[1][3]).toBeCloseTo(0.7, 6);
    expect(theme.fields[2][3]).toBe(0);
    expect(theme.pool[2]).toBeCloseTo(250 / 255, 6);
    expect(theme.spark[0]).toBeCloseTo(27 / 255, 6);
    expect(theme.poolPeak).toBe(MESH_RESPONSE.light.poolPeak);
  });

});

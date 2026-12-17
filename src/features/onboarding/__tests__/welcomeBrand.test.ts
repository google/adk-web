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

// The welcome stays on-brand:
// no backdrop blur anywhere, no blur on the mesh or wipe or cards (only `AccModeOnboarding.tsx` carries the
// `studioItem` 4px arrival blur), and both the gradient wipe (`.acc-load-reveal`) and the mesh backdrop
// (`.acc-welcome-mesh`) take the UI kit glow-blue family only, whose hex values live in CSS alone.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ONBOARD = path.resolve(__dirname, '..');
const ROOT_CSS = path.resolve(__dirname, '../../../../index.css');

/** Light: #c4e3fd, #a5d3fc, #dff0fe. Dark: #152254, #1c2d6b, #2341a0. */
const SIX = new Set(['#c4e3fd', '#a5d3fc', '#dff0fe', '#152254', '#1c2d6b', '#2341a0']);

/** Every non-test source file under `adk/onboarding/`. */
function sources(dir = ONBOARD): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === '__tests__' ? [] : sources(p);
    return /\.(tsx?|css)$/.test(e.name) ? [p] : [];
  });
}

/** The welcome's block of root `index.css`, between its markers. */
function welcomeBlock(): string {
  const css = fs.readFileSync(ROOT_CSS, 'utf8');
  const a = css.indexOf('/* [onboarding cinematic]');
  const b = css.indexOf('/* [/onboarding cinematic] */');
  expect(a, 'the [onboarding cinematic] block').toBeGreaterThanOrEqual(0);
  expect(b).toBeGreaterThan(a);
  return css.slice(a, b);
}

const hexes = (text: string) => (text.match(/#[0-9a-fA-F]{3,8}\b/g) ?? []).map((h) => h.toLowerCase());

describe('the welcome blur rules (`[welcome studio sequence]`)', () => {
  it('holds no backdrop-filter anywhere, and no blur( outside AccModeOnboarding.tsx’s studioItem slots', () => {
    const hits: string[] = [];
    const scan = (name: string, text: string, allowStudioSlotBlur = false) =>
      text.split('\n').forEach((line, i) => {
        if (/backdrop-filter|backdropFilter|backdrop-blur/.test(line)) {
          hits.push(`${name}:${i + 1}: ${line.trim()}`);
        }
        if (!allowStudioSlotBlur && /blur\(/.test(line)) {
          hits.push(`${name}:${i + 1}: ${line.trim()}`);
        }
      });
    for (const file of sources()) {
      const rel = path.relative(ONBOARD, file).split(path.sep).join('/');
      scan(rel, fs.readFileSync(file, 'utf8'), rel === 'ModeOnboarding.tsx');
    }
    scan('index.css [onboarding cinematic]', welcomeBlock());
    expect(hits).toEqual([]);
  });
});

describe('the gradient wipe and mesh share the UI kit glow-blue palette', () => {
  it('uses only the six glow-blue stops across accWelcomeMesh.css and the index.css block (wipe + mesh)', () => {
    const off: string[] = [];
    const css = fs.readFileSync(path.join(ONBOARD, 'welcomeMesh.css'), 'utf8');
    for (const h of hexes(css)) if (!SIX.has(h)) off.push(`accWelcomeMesh.css: ${h}`);
    for (const h of hexes(welcomeBlock())) if (!SIX.has(h)) off.push(`index.css block: ${h}`);
    expect(off).toEqual([]);
  });

  it('gives each corner field a stop in light and in dark, the pool a stop, and the gradient wipe glow-blue stops in both themes', () => {
    const block = welcomeBlock();
    for (const name of ['tl', 'tr', 'br', 'bl', 'pool']) {
      const decls = [...block.matchAll(new RegExp(`--acc-welcome-${name}:\\s*([^;]+);`, 'g'))];
      expect(decls.length, name).toBe(2);
      for (const d of decls) expect(hexes(d[1]).length, `${name}: ${d[1]}`).toBe(1);
    }
    const revealColors = [...block.matchAll(/--acc-reveal-colors:\s*([^;]+);/g)];
    expect(revealColors).toHaveLength(2);
    for (const r of revealColors) {
      expect(r[1]).toContain('var(--sys-color-accent-fixed)');
      for (const h of hexes(r[1])) expect(SIX.has(h), h).toBe(true);
    }
  });
});

describe('the welcome backdrop is the Material mesh, and only the backdrop', () => {
  const shader = () => fs.readFileSync(path.join(ONBOARD, 'mesh/meshShader.ts'), 'utf8');
  const code = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');

  it('takes the sparks in accent-fixed, read through a probe element, never a hex in TS', () => {
    const tsx = fs.readFileSync(path.join(ONBOARD, 'mesh/WelcomeShader.tsx'), 'utf8');
    expect(tsx).toMatch(/data-acc-wm-spark=""\s+style=\{\{ color: 'var\(--sys-color-accent-fixed\)' \}\}/);
    expect(hexes(code(tsx))).toEqual([]);
  });

  it('rests still: the clock reaches only the sparks, which draw only while the pointer is awake', () => {
    const src = shader();
    const a = src.indexOf('// 4. The sparks');
    const b = src.indexOf('// 5. The unified gradient wipe');
    expect(a).toBeGreaterThan(0);
    expect(b).toBeGreaterThan(a);
    const body = src.slice(src.lastIndexOf('void main()'));
    const outside = (body.slice(0, body.indexOf('// 4. The sparks')) + body.slice(body.indexOf('// 5. The unified gradient wipe'))).replace(
      /\/\/.*$/gm,
      '',
    );
    expect(outside).not.toMatch(/u_time/);
    expect(src.slice(a, b)).toMatch(/if \(u_ptr\.w > 0\.002/);
    expect(src.slice(a, b)).not.toMatch(/0\.6667/);
    expect(src.slice(a, b)).toMatch(/length\(sp\)/);
  });

  it('puts no gradient on the content: the panel, the cards, their pictures and the foot stay flat', () => {
    const hits: string[] = [];
    for (const name of [
      'ModeOnboarding.tsx',
      'BuilderLifecycleCard.tsx',
      'HomeMetricsList.tsx',
      'ModeOnboardingHost.tsx',
    ]) {
      code(fs.readFileSync(path.join(ONBOARD, name), 'utf8'))
        .split('\n')
        .forEach((line, i) => {
          if (/gradient/i.test(line)) hits.push(`${name}:${i + 1}: ${line.trim()}`);
        });
    }
    expect(hits).toEqual([]);
  });
});

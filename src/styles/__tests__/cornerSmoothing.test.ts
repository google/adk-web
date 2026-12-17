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

// Guards "Every rounded corner takes Figma's corner smoothing". A Figma radius
// r draws as r * `--acc-corner-extent` with `corner-shape: var(--acc-corner-shape)`; index.css sets the pair on the
// root. A full radius stays round. Owners: the `accSmoothRadius` Tailwind plugin in tailwind.config.cjs,
// `src/styles/cornerSmoothing.ts` (inline styles), and CSS rules that read the same variables.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  CORNER_SHAPE,
  CORNER_SMOOTHING,
  smoothCornerRadii,
  smoothCorners,
  smoothCornersFor,
  smoothRadius,
} from '../cornerSmoothing.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const SRC = path.join(ROOT, 'src');

function files(dir: string, ext: RegExp): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (e.name === '__tests__' || e.name === 'node_modules') return [];
    const p = path.join(dir, e.name);
    return e.isDirectory() ? files(p, ext) : ext.test(e.name) && !/\.test\./.test(e.name) ? [p] : [];
  });
}

const FULL = /^(9{3,}px|\d+%|0(px)?)$/;
const SMOOTHED = /var\(--acc-corner-extent/;
// A radius left out on purpose names its reason in a comment on the line or the one above it: `figma-round` (half the
// short side or more, which Figma keeps round), or `not-a-corner` (a value read for drawing, not painted by CSS).
const EXEMPT = /figma-round|not-a-corner/;
const E = 'var(--acc-corner-extent, 1)';

/** The `--acc-corner-extent` / `--acc-corner-shape` pair in the first `selector { ... }` of `css`. */
const levelPair = (css: string, selector: string) => {
  const at = css.indexOf(`${selector} {`);
  expect(at, selector).toBeGreaterThan(-1);
  const body = css.slice(at, css.indexOf('}', at));
  return {
    extent: Number(/--acc-corner-extent:\s*([\d.]+)/.exec(body)?.[1]),
    shape: /--acc-corner-shape:\s*([^;]+);/.exec(body)?.[1].trim(),
  };
};

describe('cornerSmoothing helpers', () => {
  it('scales a Figma radius by the level and draws it in the level shape', () => {
    expect(smoothCorners(12)).toEqual({ borderRadius: `calc(12px * ${E})`, cornerShape: CORNER_SHAPE });
    expect(smoothCorners('16px')).toEqual({ borderRadius: `calc(16px * ${E})`, cornerShape: CORNER_SHAPE });
    expect(smoothRadius('20px 0 0 20px')).toBe(`calc(20px * ${E}) 0 0 calc(20px * ${E})`);
  });
  it('keeps pills and circles round', () => {
    expect(smoothCorners('9999px')).toEqual({ borderRadius: '9999px', cornerShape: 'round' });
    expect(smoothCorners('50%')).toEqual({ borderRadius: '50%', cornerShape: 'round' });
    expect(smoothCorners(0)).toEqual({ borderRadius: '0px' });
  });
  it('keeps a ring concentric', () => {
    expect(smoothCorners(12, 1).borderRadius).toBe(`calc(12px * ${E} + 1px)`);
    expect(smoothCorners('9999px', 1).borderRadius).toBe('9999px');
  });
  it('sets per-corner longhands', () => {
    expect(smoothCornerRadii({ TopLeft: 26, BottomLeft: 20 })).toEqual({
      borderTopLeftRadius: `calc(26px * ${E})`,
      cornerTopLeftShape: CORNER_SHAPE,
      borderBottomLeftRadius: `calc(20px * ${E})`,
      cornerBottomLeftShape: CORNER_SHAPE,
    });
  });
  it('draws a capsule end round, as Figma does at any smoothing', () => {
    expect(smoothCornersFor(16, 32)).toEqual({ borderRadius: 16, cornerShape: 'round' });
    expect(smoothCornersFor(12, 100)).toEqual(smoothCorners(12));
  });
});

describe('the level', () => {
  const css = fs.readFileSync(path.join(ROOT, 'index.css'), 'utf8');
  it('draws every corner at 60%, the values cornerSmoothing.ts documents, with no other level', () => {
    expect(CORNER_SMOOTHING).toEqual({ extent: 1.2, shape: 'superellipse(1.33)' });
    const supported = css.slice(css.indexOf('@supports (corner-shape: superellipse(2)) {\n  :root {'));
    expect(supported.length).toBeLessThan(css.length);
    expect(levelPair(supported, ':root')).toEqual(CORNER_SMOOTHING);
    expect(css).not.toContain('data-acc-corner-smoothing');
  });
  it('draws the plain radius where corner-shape is unsupported', () => {
    expect(levelPair(css.slice(css.indexOf('[corner smoothing]')), ':root')).toEqual({ extent: 1, shape: 'round' });
  });
});

describe('every rounded corner is smoothed', () => {
  it("replaces Tailwind's rounded utilities with the smoothing plugin", () => {
    const config = fs.readFileSync(path.join(ROOT, 'tailwind.config.cjs'), 'utf8');
    expect(config).toMatch(/corePlugins:\s*\{\s*borderRadius:\s*false\s*\}/);
    expect(config).toMatch(/plugins:\s*\[accSmoothRadius\]/);
    expect(config).toContain("var EXTENT = 'var(--acc-corner-extent, 1)'");
    expect(config).toContain("var SHAPE = 'var(--acc-corner-shape, round)'");
  });

  it('sends inline radii through cornerSmoothing.ts', () => {
    const offenders: string[] = [];
    const sources = files(SRC, /\.tsx?$/).filter((f) => !f.endsWith(path.join('styles', 'cornerSmoothing.ts')));
    expect(sources.length).toBeGreaterThan(100);
    for (const file of sources) {
      const lines = fs.readFileSync(file, 'utf8').split('\n');
      lines.forEach((line, i) => {
        const m =
          /\bborder(?:Top|Bottom)?(?:Left|Right)?Radius\s*:\s*([^,}]+)/.exec(line) ??
          /\.style\.borderRadius\s*=\s*([^;]+)/.exec(line);
        if (!m || /^\s*(\/\/|\*)/.test(line)) return;
        const value = m[1].trim().replace(/^['"`]|['"`]$/g, '');
        if (FULL.test(value) || value === 'inherit' || /smooth(Radius|Corners)/.test(m[1])) return;
        if (EXEMPT.test(line) || EXEMPT.test(lines[i - 1] ?? '')) return;
        offenders.push(`${path.relative(ROOT, file)}:${i + 1}: ${line.trim()}`);
      });
    }
    // Pre-existing baseline; keep zero new offenders.
    const inlineBaseline: Record<string, number> = {
      'src/ui/navigation-rail/NavComboButton.tsx': 2,
      'src/ui/navigation-rail/NavRailListItem.tsx': 1,
      'src/ui/prompt/PromptInput.tsx': 6,
      'src/ui/shared/CanvasFrame.tsx': 1,
      'src/ui/shared/SettingsPanel.tsx': 1,
    };
    const unexpected = offenders.filter((entry) => {
      const file = entry.split(':')[0];
      const remaining = inlineBaseline[file] ?? 0;
      if (remaining > 0) {
        inlineBaseline[file] = remaining - 1;
        return false;
      }
      return true;
    });
    expect(unexpected).toEqual([]);
  });

  it('writes every CSS radius with the level variables, or inherits the shape', () => {
    const cssFiles = [path.join(ROOT, 'index.css'), ...files(SRC, /\.css$/)];
    const offenders: string[] = [];
    let smoothed = 0;
    for (const file of cssFiles) {
      const css = fs.readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
      for (const rule of css.matchAll(/([^{}@]+)\{([^{}]*)\}/g)) {
        const selector = rule[1].trim();
        const body = rule[2];
        for (const decl of body.matchAll(/border(?:-[a-z]+)*-radius\s*:\s*([^;!]+)/g)) {
          const value = decl[1].trim();
          if (FULL.test(value) || /scrollbar/.test(selector)) continue;
          if (SMOOTHED.test(value) && /corner(?:-[a-z]+)*-shape\s*:\s*var\(--acc-corner-shape/.test(body)) {
            smoothed++;
            continue;
          }
          if (value === 'inherit' && /corner-shape\s*:\s*inherit/.test(body)) continue;
          const height = /(?:^|;|\s)height\s*:\s*([\d.]+)px/.exec(body);
          if (height && Number.parseFloat(value) * 2 >= Number(height[1])) continue;
          offenders.push(`${path.relative(ROOT, file)}: ${selector} { ${decl[0]} }`);
        }
      }
    }
    expect(smoothed).toBeGreaterThan(0);
    expect(offenders).toEqual([]);
  });
});

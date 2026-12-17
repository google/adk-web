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

// Guards the elevation ladder (shared/accElevation.ts, ../AGENTS.md "Elevation: one ladder"): level 0 the page,
// level 1 docked panels, level 2 floats, level 3 overlays, one edge treatment for every level above the page (the
// raised edge), and every shadow from the ladder.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ACC_CANVAS_CARD_STROKE,
  ACC_ELEVATION,
  ACC_FLOAT_SURFACE,
  ACC_LEVEL,
  ACC_RAISED_EDGE,
} from '../../ui/shared/elevation.ts';
import { ACC_CANVAS_CARD_CLASS } from '../../ui/shared/CanvasFrame.tsx';
import { ACC_COMPOSER } from '../../ui/shared/composer.ts';
import { PRODUCT_ROOTS, SRC, UI_KIT_ROOTS } from '../../../test/sourceIndex.ts';

const ROOT = SRC;
const words = (classes: string) => classes.split(/\s+/).filter(Boolean);

/** Legacy UI-kit primitives that still carry pre-ladder shadows or inline boxShadow; shrinks only. */
const LEGACY_KIT_SHADOW_ALLOWED: Readonly<Record<string, string>> = {
  'ui/foundation/Button.tsx': 'legacy GM2/M3 button variants (elevated/filled/tonal/gm2-*)',
  'ui/foundation/attachments/AttachmentCard.tsx': 'attachment preview tiles use ELEVATION_1_SHADOW',
  'ui/menu/Menu.tsx': 'explicit elevation-1 CSS var arbitrary shadow',
  'ui/menu/menuMotion.tsx': 'explicit elevation-1 CSS var arbitrary shadow',
  'ui/prompt/PromptActions.tsx': 'legacy GeMenu addMenu fallback uses !shadow-elevation-1',
  'ui/prompt/PromptInput.tsx': 'legacy elevation fallback uses var(--sys-color-elevation-1)',
};

function sources(dir: string | readonly string[] = PRODUCT_ROOTS): string[] {
  if (Array.isArray(dir)) return dir.flatMap((d) => sources(d));
  const single = dir as string;
  if (fs.statSync(single).isFile()) return [single];
  return fs.readdirSync(single, { withFileTypes: true }).flatMap((e) => {
    if (e.name === '__tests__' || e.name === 'node_modules') return [];
    const p = path.join(single, e.name);
    return e.isDirectory() ? sources(p) : /\.tsx?$/.test(e.name) && !/\.test\./.test(e.name) ? [p] : [];
  });
}

describe('elevation ladder', () => {
  it('pins the glows: level 2 at UI kit elevation 1, level 3 at elevation 2', () => {
    expect(ACC_ELEVATION).toEqual({ float: 'shadow-ui-1', overlay: 'shadow-ui-2' });
  });

  it('draws one raised edge: an inside on-surface-low hairline that takes no room', () => {
    const edge = words(ACC_RAISED_EDGE);
    expect(edge).toEqual(expect.arrayContaining(['relative', 'isolate', 'after:absolute', 'after:inset-0', 'after:border', 'after:border-ui-on-surface-low']));
    expect(edge.some((c) => /^border(-|$)/.test(c))).toBe(false);
    expect(ACC_CANVAS_CARD_STROKE).toBe(ACC_RAISED_EDGE);
  });

  it('level 0 is flat; level 1 has the edge and no glow; level 2 has the edge and glow 1', () => {
    expect(words(ACC_LEVEL.page)).toEqual(['bg-ui-surface']);
    expect(words(ACC_LEVEL.docked)).toEqual(['bg-ui-surface-bright', ...words(ACC_RAISED_EDGE)]);
    expect(words(ACC_LEVEL.float)).toEqual(['bg-ui-surface-bright', ...words(ACC_RAISED_EDGE), ACC_ELEVATION.float]);
    expect(ACC_FLOAT_SURFACE).toBe(ACC_LEVEL.float);
  });

  it('the settings panel and canvas card (level 1) and the chat box (level 2) share the surface and the edge', () => {
    expect(ACC_CANVAS_CARD_CLASS).toContain(ACC_RAISED_EDGE);
    expect(ACC_CANVAS_CARD_CLASS).not.toContain('shadow-');
    expect(ACC_COMPOSER.className).toContain(ACC_RAISED_EDGE);
    // Oct 20 S5: one surface, one step above the content canvas (the panel's bright fill is measured in the browser,
    // AGENTS.md "Visual: surfaces, content canvas, brand"). PromptInput paints `on-surface` in bright.
    expect(ACC_COMPOSER.appearance).toBe('on-surface');
    const prompt = fs.readFileSync(path.join(SRC, 'ui/prompt/PromptInput.tsx'), 'utf8');
    expect(prompt).toMatch(/appearance === 'on-surface'\s*\?\s*cn\(\s*'transition-shadow bg-ui-surface-bright'/);
  });

  it('takes every shadow from the ladder: no raw, GM3 or Tailwind shadows in this folder', () => {
    const offenders: string[] = [];
    for (const file of sources()) {
      const rel = path.relative(ROOT, file);
      if (rel === path.join('ui', 'shared', 'elevation.ts')) continue;
      // Comments may name a utility; only code counts.
      const src = fs.readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\/|(^|[^:])\/\/.*$/gm, '$1');
      for (const m of src.matchAll(/(?<![\w-])!?shadow-(\[[^\]]+\]|elevation[\w-]*|sm|md|lg|xl|2xl|inner|ui-\d)(?![\w-])/g)) {
        offenders.push(`${rel}: ${m[0]}`);
      }
      if (/boxShadow\s*:/.test(src)) offenders.push(`${rel}: inline boxShadow`);
    }
    expect(offenders).toEqual([]);
  });

  it('guards UI_KIT_ROOTS against non-ladder Tailwind/GM3 shadows beyond the shrinking kit list', () => {
    const offenders: string[] = [];
    for (const file of sources(UI_KIT_ROOTS)) {
      const rel = path.relative(ROOT, file).split(path.sep).join('/');
      if (rel === 'ui/shared/elevation.ts' || rel in LEGACY_KIT_SHADOW_ALLOWED) continue;
      const src = fs.readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\/|(^|[^:])\/\/.*$/gm, '$1');
      for (const m of src.matchAll(/(?<![\w-])!?shadow-(\[[^\]]+\]|elevation[\w-]*|sm|md|lg|xl|2xl|inner)(?![\w-])/g)) {
        offenders.push(`${rel}: ${m[0]}`);
      }
      if (/boxShadow\s*:/.test(src)) offenders.push(`${rel}: inline boxShadow`);
    }
    expect(offenders).toEqual([]);
  });
});

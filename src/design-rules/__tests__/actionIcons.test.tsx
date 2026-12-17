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

// Guards ../AGENTS.md "Icons" rules 2 & 2c + `../rules/primary-action-ink.md` (`[primary action ink]`):
// every icon-only action control across `command-center/` is a 36px on-surface button with a 20px glyph
// (or compact 24px/32px in sanctioned sub-surfaces) that renders in primary ink (`text-ui-on-surface`), never muted
// `text-ui-on-surface-variant`.
import React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { ACC_SETTINGS_PANEL_CLOSE } from '../../copy.ts';
import {
  ACC_ACTION_BUTTON_SIZE,
  ACC_ACTION_GLYPH,
  ACC_ACTION_INK,
  HeaderIconButton,
} from '../../ui/shared/HeaderIconButton.tsx';

import { PRODUCT_ROOTS, SRC, sourcePaths } from '../../../test/sourceIndex.ts';

afterEach(cleanup);

const ROOT = SRC;
const UI_KIT_ROOT = path.join(SRC, 'ui');
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

/** Main-area and panel controls that draw their own icon buttons instead of AccHeaderIconButton. */
const OWN_BUTTONS = [
  'ui/shared/SettingsFields.tsx', // panel group `+`, fold chevron
];

const PANEL_SIZE_FILES = [
  'ui/shared/canvas/PanelIconButton.tsx',
];

/** Extract opening `<Tag ...>` tags (balanced braces) from source code. */
export function extractOpeningTags(src: string, tagName: string): string[] {
  const tags: string[] = [];
  const re = new RegExp(`<${tagName}\\b`, 'g');
  for (const m of src.matchAll(re)) {
    let depth = 0;
    let i = m.index! + m[0].length;
    for (; i < src.length; i++) {
      const c = src[i];
      if (c === '{') depth++;
      else if (c === '}') depth--;
      else if (c === '>' && depth === 0) break;
    }
    tags.push(src.slice(m.index!, i + 1));
  }
  return tags;
}

export const extractIconButtonTags = (src: string): string[] => extractOpeningTags(src, 'IconButton');

/** True when an `<IconButton>` or `ui-state-layer` icon button sets muted `text-ui-on-surface-variant` (even with a hover override). */
export const hasMutedActionInk = (tag: string): boolean => /\btext-ui-on-surface-variant\b/.test(tag);

describe('action icons (`[primary action ink]`)', () => {
  it('pins the spec: 36px button, 20px glyph, primary `text-ui-on-surface` ink in every enabled state', () => {
    expect(ACC_ACTION_BUTTON_SIZE).toBe('ui-small');
    expect(ACC_ACTION_GLYPH).toBe(20);
    expect(ACC_ACTION_INK).toBe('text-ui-on-surface');
    expect(ACC_ACTION_INK).not.toContain('text-ui-on-surface-variant');
  });

  it('catches muted IconButton violations (both static muted and muted-at-rest-with-hover-upgrade) in the detector self-check', () => {
    expect(hasMutedActionInk('<IconButton className="text-ui-on-surface-variant">')).toBe(true);
    expect(
      hasMutedActionInk(
        '<IconButton className="text-ui-on-surface-variant enabled:hover:!text-ui-on-surface">',
      ),
    ).toBe(true);
    expect(hasMutedActionInk('<IconButton className={ACC_ACTION_INK}>')).toBe(false);
    expect(hasMutedActionInk('<IconButton variant="on-surface">')).toBe(false);
  });

  it('renders AccHeaderIconButton in primary `text-ui-on-surface` ink at rest', () => {
    render(<HeaderIconButton id="probe" icon="close" label={ACC_SETTINGS_PANEL_CLOSE} />);
    const btn = screen.getByRole('button', { name: ACC_SETTINGS_PANEL_CLOSE });
    expect(btn.className).toContain('text-ui-on-surface');
    expect(btn.className).not.toContain('text-ui-on-surface-variant');
  });

  it('has no call site picking another header icon size', () => {
    const files = sourcePaths(PRODUCT_ROOTS, { ext: /\.tsx$/ }).map((abs) => path.relative(ROOT, abs).split(path.sep).join('/'));
    for (const file of files) {
      if (!PANEL_SIZE_FILES.includes(file)) expect(read(file), file).not.toMatch(/<HeaderIconButton\b[^>]*?\bsize=/);
      expect(read(file), file).not.toMatch(/\bactionSize=/);
    }
  });

  it('every <IconButton>, <AccHeaderIconButton>, and ui-state-layer button across command-center renders primary ink (`on-surface`), never `on-surface-variant`', () => {
    const files = sourcePaths(PRODUCT_ROOTS, { ext: /\.tsx$/ });
    expect(files.length).toBeGreaterThan(50);
    const violations: string[] = [];
    let count = 0;
    for (const abs of files) {
      const src = fs.readFileSync(abs, 'utf8');
      const iconBtns = [
        ...extractOpeningTags(src, 'IconButton'),
        ...extractOpeningTags(src, 'HeaderIconButton'),
        ...extractOpeningTags(src, 'button').filter((t) => t.includes('ui-state-layer')),
      ];
      count += iconBtns.length;
      for (const tag of iconBtns) {
        if (hasMutedActionInk(tag)) {
          violations.push(`${path.relative(UI_KIT_ROOT, abs)}: ${tag.replace(/\s+/g, ' ').slice(0, 120)}`);
        }
      }
    }
    expect(count).toBeGreaterThan(80);
    expect(violations).toEqual([]);
  });

  it.each(OWN_BUTTONS)('%s uses the shared action spec', (file) => {
    const src = read(file);
    expect(src).toContain('ACC_ACTION_INK');
    expect(src).toContain('ACC_ACTION_BUTTON_SIZE');
  });
});

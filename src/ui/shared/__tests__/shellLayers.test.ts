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
 * The shell's surfaces (accShellGeometry.ts):
 * the left panel and the content canvas share the canvas surface (light `surface`, dark the `ui-canvas`
 * scope's #171717), a 1px on-surface-low divider on the panel's right edge parts them, and cards, the right panel and
 * the chat box sit one step up on `surface-bright`. jsdom does not resolve custom properties, so this checks the
 * wiring; the browser numbers are in AGENTS.md.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  ACC_CANVAS_SCOPE_CLASS,
  ACC_PANEL_DIVIDER_CLASS,
  ACC_SHELL_SURFACE_CLASS,
  ACC_SIDEBAR_NAV_CLASS,
  ACC_SIDEBAR_NAV_STYLE,
  ACC_SIDEBAR_PAGE_CLASS,
} from '../shellGeometry.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const css = fs.readFileSync(path.resolve(here, '../../../../index.css'), 'utf8');
const shell = fs.readFileSync(path.resolve(here, '../../../app/Shell.tsx'), 'utf8');
const edge = fs.readFileSync(path.resolve(here, '../../navigation-rail/NavRailResizeEdge.tsx'), 'utf8');
const rule = (selector: string) => {
  const at = css.indexOf(`${selector} {`);
  return at < 0 ? '' : css.slice(at, css.indexOf('}', at));
};
const words = (classes: string) => classes.split(/\s+/);

describe('shell surfaces: one surface for the panel and the canvas, a divider between them', () => {
  it('stands the whole frame on the canvas surface, in the canvas scope', () => {
    expect(words(ACC_SHELL_SURFACE_CLASS)).toEqual([ACC_CANVAS_SCOPE_CLASS, 'bg-ui-surface']);
    expect(shell).toMatch(/className=\{cn\('flex h-screen w-full flex-col overflow-hidden', ACC_SHELL_SURFACE_CLASS\)\}/);
  });

  it('gives the content canvas the same surface, with square corners and no edge of its own', () => {
    expect(ACC_CANVAS_SCOPE_CLASS).toBe('ui-canvas');
    expect(words(ACC_SIDEBAR_PAGE_CLASS)).toEqual(expect.arrayContaining([ACC_CANVAS_SCOPE_CLASS, 'bg-ui-surface', 'overflow-hidden']));
    expect(ACC_SIDEBAR_PAGE_CLASS).not.toMatch(/(^|\s)(border|after:border|ui-raised)/);
    expect(words(ACC_SIDEBAR_PAGE_CLASS).some((c) => c.startsWith('rounded'))).toBe(false);
    expect(shell).toContain('ACC_SIDEBAR_PAGE_CLASS');
  });

  it('re-points the canvas ladder in dark only, from values resolved on <html>, and restores it inside bright', () => {
    expect(rule(':root.dark')).toContain('--ladder-surface-dim: var(--sys-color-surface-dim)');
    const canvas = rule('.dark .ui-canvas');
    expect(canvas).toContain('--sys-color-surface: var(--ladder-surface-dim)');
    expect(canvas).toContain('--sys-color-surface-dim: var(--ladder-surface-bright)');
    const bright = rule('.dark .ui-canvas .bg-ui-surface-bright');
    expect(bright).toContain('--sys-color-surface: var(--ladder-surface)');
    expect(bright).toContain('--sys-color-surface-dim: var(--ladder-surface-dim)');
    // Light needs no scope: surface-dim, surface and surface-bright already rise in that order.
    expect(css).not.toMatch(/^\.ui-canvas \{/m);
  });

  it('keeps the sidebar transparent over the frame, with the divider and no scope re-pointing the tonal fill', () => {
    expect(ACC_SIDEBAR_NAV_STYLE.background).toBe('transparent');
    expect(ACC_SIDEBAR_NAV_CLASS).toBe(ACC_PANEL_DIVIDER_CLASS);
    expect(shell).not.toMatch(/border-r-\[0\.5px\]/);
    // The nav scope that lifted the selected pill to bright on the old darker base re-points nothing now.
    expect(rule('.ui-nav')).toBe('');
    expect(css).not.toMatch(/ui-raised/);
  });

  it('draws the divider on the panel’s right edge: 1px on-surface-low, positioned full-height on right-0 and taking no room', () => {
    expect(rule('.acc-panel-divider')).toContain('box-shadow: inset -1px 0 0 var(--sys-color-on-surface-low)');
    expect(shell).toContain('ACC_PANEL_DIVIDER_CLASS');
    expect(shell).toMatch(/data-acc-panel-divider=""[\s\S]*?pointer-events-none absolute inset-y-0 right-0 z-30 w-px/);
  });

  it('draws nothing over the divider from the resize edge but a keyboard focus mark in ink (UI kit D-83)', () => {
    expect(edge).not.toMatch(/bg-ui-accent|group-hover:opacity|dragging\s*\?\s*'opacity-100'/);
    expect(edge).toContain('bg-ui-on-surface');
    expect(edge).toContain('group-focus-visible:opacity-100');
  });
});

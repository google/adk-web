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

// Guards the thread's fade under the chat box (shared/accComposer.ts; a hard cut above the box read as a thick
// black border). The fade is a non-interactive scrim on top of the chat
// box's column, in the page color, and it overlaps no more than the thread's bottom padding, so the last message
// still scrolls fully clear of it.
import React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { PlaygroundComposer } from '../PlaygroundComposer.tsx';
import { ACC_COMPOSER_FADE_PX, ACC_COMPOSER_FADE_STYLE } from '../../../ui/shared/composer.ts';

vi.setConfig({ testTimeout: 30_000 });

afterEach(cleanup);

const here = path.dirname(fileURLToPath(import.meta.url));
const read = (file: string) => fs.readFileSync(path.resolve(here, '..', file), 'utf8');

const composer = (source: React.ComponentProps<typeof PlaygroundComposer>['source'] = { kind: 'local' }) =>
  render(
    <MemoryRouter>
      <PlaygroundComposer
        app="billing_assistant"
        source={source}
        draft=""
        onDraftChange={vi.fn()}
        onSend={vi.fn()}
        running={false}
        onStop={vi.fn()}
        starters={[]}
        showStarters={false}
        composerRef={{ current: null }}
        onLeaveTry={vi.fn()}
      />
    </MemoryRouter>,
  );

describe('thread fade under the chat box', () => {
  it('sits on top of the column, takes no clicks and hides from assistive tech', () => {
    const { container } = composer();
    const column = container.firstElementChild as HTMLElement;
    expect(column.className.split(' ')).toContain('relative');
    const fade = column.querySelector<HTMLElement>(':scope > [data-composer-fade]')!;
    expect(fade.className.split(' ')).toEqual(expect.arrayContaining(['pointer-events-none', 'absolute', 'inset-x-0', 'bottom-full']));
    expect(fade.getAttribute('aria-hidden')).toBe('true');
    expect(fade.style.height).toBe(`${ACC_COMPOSER_FADE_PX}px`);
  });

  it('fades from transparent to the page color, so it follows the theme', () => {
    expect(ACC_COMPOSER_FADE_STYLE.backgroundImage).toMatch(/^linear-gradient\(to bottom, .*transparent.*, var\(--sys-color-surface\)\)$/);
  });

  it('overlaps no more than the thread’s bottom padding plus the gap above the column', () => {
    // AdkThread pads its column `pb-8` (32px); the Playground puts the chat box column `pt-2` (8px) under it.
    expect(read('Thread.tsx')).toMatch(/max-w-\[720px\][^'"]*\bpb-8\b/);
    expect(read('PlaygroundView.tsx')).toMatch(/data-composer className="[^"]*\bpt-2\b/);
    expect(ACC_COMPOSER_FADE_PX).toBeLessThanOrEqual(32 + 8);
    expect(ACC_COMPOSER_FADE_PX).toBeGreaterThanOrEqual(24 + 8);
  });

  it('lets that bottom padding scroll into view: a full-height Scrollbar child grows instead of shrinking', () => {
    // Without it the thread's column shrank to the viewport, its pb-8 never showed, and the last message sat
    // flush on the scroller's edge, under the fade (index.css).
    const css = fs.readFileSync(path.resolve(here, '../../../../index.css'), 'utf8');
    expect(css).toMatch(/\.custom-scrollbar-content\.overflow-y-auto > \.min-h-full \{\s*flex-shrink: 0;\s*\}/);
    expect(read('Thread.tsx')).toMatch(/<Scrollbar[\s\S]*?<div className=\{cn\('flex min-h-full flex-col'/);
  });
});

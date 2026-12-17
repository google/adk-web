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

// Guards `[wave band symmetric gap]` (`rules/wave-band-symmetric-gap.md`): the room above a wave band's wiggly border
// is the room under it, one token on both sides, and no host leaves a foot of its own before a band. A section that
// stands on the band's ground in a view's stack (Builder's Agents, round 5) keeps both rooms itself.
import { join, relative } from 'node:path';
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, waitFor } from '@testing-library/react';
import { ThemeProvider } from '../../contexts/ThemeContext.tsx';
import { PageFrame } from '../../platform/shared/PageFrame.tsx';
import { WaveBand, WaveGround } from '../../platform/shared/WaveBand.tsx';
import { HOME_GROUP_STACK_GAP } from '../../features/fleet/HomeGroups.tsx';
import { ACC_WAVE_BAND_PAD_TOP_DEFAULT, ACC_WAVE_BAND_PAD_TOP_VAR } from '../../ui/shared/waveBand.ts';
import { ADD_SLOT_PAGE_FOOT } from '../../ui/shared/addSlot.ts';
import { PRODUCT_ROOTS, REPO, SRC, readSource, sourcePaths } from '../../../test/sourceIndex.ts';

const CSS = readSource(join(REPO, 'index.css'));
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The declarations of one plain rule (`selector { … }`) in `ui/index.css`, or null when the sheet has none. */
function ruleOf(selector: string): string | null {
  const at = CSS.search(new RegExp(`(?:^|\\n)${escape(selector)}\\s*\\{`));
  if (at < 0) return null;
  const open = CSS.indexOf('{', at);
  return CSS.slice(open + 1, CSS.indexOf('}', open));
}

/** A vertical margin or padding class (`mt-6`, `-my-2`, `pb-4`, `py-6`, `p-2`), never `mx-auto` or `px-6`. */
const VERTICAL_ROOM = /(?:^|[\s'"`])-?(?:m|p)[tby]?-/;

afterEach(cleanup);

describe('wave band symmetric gap (`[wave band symmetric gap]`)', () => {
  it('the room above the band reads the token the room under its wave reads, 56px', () => {
    const token = `var(${ACC_WAVE_BAND_PAD_TOP_VAR}, ${ACC_WAVE_BAND_PAD_TOP_DEFAULT}px)`;
    expect(ACC_WAVE_BAND_PAD_TOP_DEFAULT).toBe(56);
    expect(CSS).toContain(`${ACC_WAVE_BAND_PAD_TOP_VAR}: ${ACC_WAVE_BAND_PAD_TOP_DEFAULT}px;`);
    expect(ruleOf('.acc-wave-band')?.trim()).toBe(`margin-top: ${token};`);
    expect(ruleOf('.acc-wave-band-body')).toContain(`padding-top: calc(${token} +`);
    // The band carries the class that holds the margin, so every band takes it.
    render(
      <WaveBand id="band">
        <p>runs</p>
      </WaveBand>,
    );
    expect(document.getElementById('band')?.classList.contains('acc-wave-band')).toBe(true);
    expect(document.querySelector('#band [data-acc-wave-band-body]')?.classList.contains('acc-wave-band-body')).toBe(true);
  });

  it('no host hands a band a vertical margin or padding of its own', () => {
    const hosts = sourcePaths(PRODUCT_ROOTS, { ext: /\.tsx$/ })
      .map((abs) => ({ file: relative(SRC, abs), src: readSource(abs) }))
      .filter(({ src }) => /<WaveBand\b/.test(src));
    // Eval runs Compare (`ExperimentCompare`) hosts `<WaveBand>`; Home sits directly on the main canvas without a wave band.
    expect(hosts.map((h) => h.file)).toEqual(['features/evals/experiments/ExperimentCompare.tsx']);
    expect(hosts.map((h) => h.file)).not.toContain('features/fleet/home/HomeGroupStack.tsx');
    expect(hosts.map((h) => h.file)).not.toContain('features/home/UnifiedHome.tsx');
    const drift = hosts.flatMap(({ file, src }) =>
      [...src.matchAll(/<WaveBand\b[^>]*>/g)]
        .map((m) => m[0])
        .filter((tag) => [...tag.matchAll(/\b(?:className|bodyClassName)=(\{[^}]*\}|"[^"]*")/g)].some((a) => VERTICAL_ROOM.test(a[1])))
        .map((tag) => `${file}: ${tag}`),
    );
    expect(drift).toEqual([]);
    // Canaries: the matcher sees a host's own room, and lets the width and side inset through.
    expect(VERTICAL_ROOM.test('"mt-6"')).toBe(true);
    expect(VERTICAL_ROOM.test("{cn('pb-6', x)}")).toBe(true);
    expect(VERTICAL_ROOM.test('"mx-auto w-full max-w-[1200px] px-6"')).toBe(false);
    expect(VERTICAL_ROOM.test('"w-full flex-1"')).toBe(false);
  });

  it('Home renders its hero, underline view tabs, and view stage directly on the main canvas without a WaveBand', () => {
    const home = readSource(join(SRC, 'features/home/UnifiedHome.tsx'));
    expect(home).toMatch(/id=\{`\$\{ID\}-hero`\}[^>]*className="mx-auto w-full max-w-\[1200px\] px-6 pt-6"/);
    expect(home).not.toMatch(/<WaveBand\b|acc-home-view-band/);
    expect(home).toContain('bg-ui-surface');
    expect(home).toMatch(/className="mx-auto mt-8 w-full max-w-\[1200px\] px-6 pb-8"/);
    expect(ruleOf('.acc-wave-band-attached')).toBeNull();
    // `foot="own"` omits the band's default `pb-8` while keeping the symmetric 56px top margin (`.acc-wave-band`).
    render(
      <WaveBand id="home-band" foot="own" bodyClassName="w-full flex-1">
        <p>views</p>
      </WaveBand>,
    );
    expect(document.getElementById('home-band')?.className.split(/\s+/)).toContain('acc-wave-band');
    expect(document.getElementById('home-band')?.className.split(/\s+/)).not.toContain('pb-8');
    expect(document.querySelector('#home-band [data-acc-wave-band-body]')?.className.split(/\s+/)).not.toContain('px-6');
    // Bare elements inside a wave band (FleetMap halo) read `--acc-wave-ground-halo` from the band.
    expect(ruleOf('[data-acc-wave-band]')?.trim()).toBe('--acc-wave-ground-halo: var(--acc-wave-band-surface);');
  });

  it('the view canvas keeps its column foot and no nested band host; WaveGround remains its own primitive', () => {
    const canvas = readSource(join(SRC, 'features/views/ViewCanvas.tsx'));
    expect(canvas).toMatch(/className="group\/canvas flex w-full flex-1 flex-col"/);
    expect(canvas).toContain("cn('mx-auto w-full max-w-[1200px] px-6', slot ? ADD_SLOT_PAGE_FOOT : 'pb-8', ACC_SECTIONS)");
    expect(canvas).toMatch(/<Column id=\{.+\} slot=\{!gate\}>/);
    expect(ADD_SLOT_PAGE_FOOT).toBe('pb-28');
    expect(canvas).not.toMatch(/data-view-band-host|group-has-\[\[data-home-agents-band\]\]|bandSectionOf/);
    const token = `var(${ACC_WAVE_BAND_PAD_TOP_VAR}, ${ACC_WAVE_BAND_PAD_TOP_DEFAULT}px)`;
    expect(ruleOf('.acc-wave-ground')).toContain(`top: calc(-1 * ${token});`);
    expect(ruleOf('.acc-wave-ground-section')?.trim()).toBe(`margin-top: calc(2 * ${token} - 1.5rem);`);
    expect(HOME_GROUP_STACK_GAP).toBe('gap-6');
    render(<WaveGround id="ground" homeAgentsBand />);
    const ground = document.getElementById('ground')!;
    expect(ground.classList.contains('acc-wave-ground')).toBe(true);
    expect(ground.getAttribute('data-home-agents-band')).toBe('wave');
    expect(ground.querySelector('.acc-wave-ground-edge')).toBeTruthy();
    const hosts = sourcePaths(PRODUCT_ROOTS, { ext: /\.tsx$/ })
      .map((abs) => ({ file: relative(SRC, abs), src: readSource(abs) }))
      .filter(({ src }) => /<WaveGround\b/.test(src));
    expect(hosts.map((h) => h.file)).toEqual(['features/fleet/HomeGroups.tsx']);
    for (const { src } of hosts) for (const m of src.matchAll(/<WaveGround\b[^>]*>/g)) expect(m[0]).not.toMatch(/className|style=/);
  });

  it('PageFrame drops its column foot when it draws a band, and keeps it without one', async () => {
    const frame = (band?: React.ReactNode) =>
      render(
        <ThemeProvider>
          <PageFrame id="page" title="payment_retry_agent" band={band}>
            <p>body</p>
          </PageFrame>
        </ThemeProvider>,
      );
    frame(
      <WaveBand id="page-band">
        <p>runs</p>
      </WaveBand>,
    );
    const band = await waitFor(() => {
      const el = document.getElementById('page-band');
      expect(el).toBeTruthy();
      return el!;
    });
    // `pb-0` follows `py-6` in Tailwind's padding order, so the column ends on the band's own margin.
    expect((band.previousElementSibling as HTMLElement).className.split(' ')).toEqual(expect.arrayContaining(['py-6', 'pb-0']));
    cleanup();

    frame();
    await waitFor(() => expect(document.querySelector('[data-adk-page-body="shown"]')).toBeTruthy());
    const column = document.querySelector('[data-acc-page-ground]')?.firstElementChild as HTMLElement;
    expect(column.className.split(' ')).toContain('py-6');
    expect(column.className.split(' ')).not.toContain('pb-0');
  });
});

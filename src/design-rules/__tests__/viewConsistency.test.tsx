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

// `[view consistency]` (requirements 2026-12-04 R8a to R8j, R9c, R9d; `rules/home-fold-and-reorder.md`): every Home
// view, the default ones (Builder, Manager), a custom view and a pinned extension's view, is one canvas (`ViewCanvas`),
// one section stack (`HomeGroupStack`, with the magnetic rail), one tab strip (`ViewTabs` on `SubTabs`) and one footer
// (`AddSectionSlot`, the add slot since the designer's 2026-12-05 words 6 to 8). Two halves:
// - Rendered: the four view kinds draw through the canvas and the stack, each section on the same title line with its
//   fold and its grip, the rail with one tick per section, and the footer last; the four tabs share one strip.
// - Source: no file outside those owners draws a section stack, a section frame, the rail, the footer or its copy, or a
//   tab strip in the view system. Each owner has at least one consumer, so the check never passes on an empty set.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { ThemeProvider } from '../../contexts/ThemeContext.tsx';
import { clearAgentsListCache } from '../../hub/agentsList.ts';
import { createFakeFleetHubClient } from '../../hub/testing/createFakeHubClient.ts';
import { PlatformQueryProvider } from '../../platform/query/index.ts';
import { resetAccModeForTests } from '../../platform/shared/mode.ts';
import {
  BUILTIN_VIEWS,
  clearViewLayout,
  resetCustomViews,
  resetViewLayoutStoresForTests,
  saveCustomView,
  type ViewSpec,
} from '../../platform/views/index.ts';
import { pinnedViewOf } from '../../features/extensions/home/pinnedViews.ts';
import { ViewCanvas } from '../../features/views/ViewCanvas.tsx';
import { ViewTabs } from '../../features/views/ViewTabs.tsx';
import { ACC_ADD_SECTION_LABEL, ACC_HOME_RAIL } from '../../copy.ts';

vi.setConfig({ testTimeout: 30_000 });

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const builtin = (id: string): ViewSpec => BUILTIN_VIEWS.find((v) => v.id === id)!;

/** A custom view made from a template, as `/views/new` makes it (`NewViewPage`: the template's sections, its own id). */
const customFromTemplate = (): ViewSpec =>
  saveCustomView({ ...builtin('cost-cache'), id: 'cost-cache-custom', name: 'Cost & Cache', category: 'custom', builtin: false });

const PINNED = pinnedViewOf({ id: 'agent-channels', name: 'Agent Channels' });

/** The customizable section-stack view kinds: each renders through ViewCanvas, HomeGroupStack, rail, and AddSectionSlot. */
const KINDS: readonly { kind: string; view: () => ViewSpec }[] = [
  { kind: 'default: Builder', view: () => builtin('agents') },
  { kind: 'default: Manager', view: () => builtin('fleet') },
  { kind: 'custom, from a template', view: customFromTemplate },
];

// ── Rendered ─────────────────────────────────────────────────────────────────────────────────────────────────────

const withRoom = (run: () => Promise<void>) => async () => {
  // The rail shows only with room beside the column (`HomeTickRail`, `roomy`); jsdom lays out nothing, so give the frame
  // the 1440px window the census measured.
  const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, value: 1440 });
  try {
    await run();
  } finally {
    if (original) Object.defineProperty(HTMLElement.prototype, 'clientWidth', original);
    else Reflect.deleteProperty(HTMLElement.prototype, 'clientWidth');
  }
};

const renderView = (view: ViewSpec) => {
  const client = createFakeFleetHubClient({ scenario: 'small', now: Date.UTC(2026, 10, 8) });
  render(
    <ThemeProvider>
      <PlatformQueryProvider client={client} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[view.id === 'fleet' ? '/' : `/?view=${view.id}`]}>
          <div>
            <div data-acc-zoom-scroller="">
              <ViewCanvas view={view} />
            </div>
          </div>
        </MemoryRouter>
      </PlatformQueryProvider>
    </ThemeProvider>,
  );
};

const stackSections = () => [...document.querySelectorAll<HTMLElement>('[data-home-group-stack] > section[data-home-group]')];
/**
 * The sections of the stack that stand on the wave band's ground (they draw it as their first child): Builder's own
 * Agents, and none in any other view (designer calls 2026-12-05, item 5, and 2026-12-06, word 4).
 */
const groundSections = () => stackSections().filter((el) => el.firstElementChild?.matches('[data-acc-wave-ground]'));

beforeEach(() => {
  clearAgentsListCache();
  resetAccModeForTests();
  resetCustomViews();
  window.localStorage.clear();
  resetViewLayoutStoresForTests();
});

afterEach(() => {
  cleanup();
  for (const id of ['agents', 'fleet', 'cost-cache-custom', PINNED.id]) clearViewLayout(id);
  resetCustomViews();
  window.localStorage.clear();
});

describe('[view consistency] every view kind draws through one canvas, one stack, the rail and the footer', () => {
  for (const { kind, view } of KINDS) {
    it(
      `${kind}`,
      withRoom(async () => {
        const spec = view();
        renderView(spec);
        await waitFor(() => expect(stackSections().length).toBeGreaterThan(0), { timeout: 20_000 });
        const canvas = document.querySelector<HTMLElement>(`[data-view-canvas="${spec.id}"]`);
        expect(canvas, 'the view renders through ViewCanvas').toBeTruthy();
        // One stack, inside the canvas.
        const stacks = document.querySelectorAll('[data-home-group-stack]');
        expect(stacks).toHaveLength(1);
        expect(canvas!.contains(stacks[0]!)).toBe(true);
        // Every section: the one title line (an h2 the title row holds), the fold and the grip (R8c, R8d, R8e). Since
        // Home's view stage stands on one full-bleed WaveBand below the hero tabs (2026-12-07), every section of
        // every view (including Builder's Agents) is a uniform section of the stack with its own grip and no nested ground.
        for (const section of stackSections()) {
          const id = section.getAttribute('data-home-group') ?? '';
          const row = section.querySelector(':scope > [data-home-group-title-row]');
          expect(row, `${id}: title line`).toBeTruthy();
          expect(row!.querySelector('h2'), `${id}: title`).toBeTruthy();
          expect(row!.querySelector('[data-home-group-toggle]'), `${id}: fold`).toBeTruthy();
          expect(row!.querySelector('[data-home-group-grip]'), `${id}: grip`).toBeTruthy();
        }
        // No nested wave band or per-section ground inside ViewCanvas: UnifiedHome wraps every view in one WaveBand.
        expect(document.querySelector('[data-view-band-host]'), 'no band host').toBeNull();
        expect(groundSections(), `${spec.id}: no nested ground`).toEqual([]);
        expect(document.querySelector('[data-acc-wave-ground], [data-acc-wave-band]'), `${spec.id}: no nested band`).toBeNull();
        // The rail, one tick per section, in the page's order (R8h).
        await waitFor(() => {
          const rail = document.querySelector(`nav[aria-label="${ACC_HOME_RAIL}"]`);
          expect(rail, 'rail').toBeTruthy();
          expect(rail!.querySelectorAll('[data-home-rail-tick]')).toHaveLength(stackSections().length);
        });
        // The add slot, once, the page's last element (R8i; designer calls 2026-12-05, word 6, then follow-up 8: "for the
        // builder page, the add section CTA should be on the very bottom of the page"): after the stack, in every view
        // (on Builder on the ground of its Agents, outside the section). Its field's placeholder is the label.
        await waitFor(() => expect(document.querySelector('[data-view-add-section]')).toBeTruthy());
        const footers = document.querySelectorAll('[data-view-add-section]');
        expect(footers).toHaveLength(1);
        expect(footers[0]!.querySelector('input')?.placeholder).toBe(ACC_ADD_SECTION_LABEL);
        expect(stacks[0]!.compareDocumentPosition(footers[0]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(footers[0]!.closest('[data-home-group]'), 'the slot is no part of a section').toBeNull();
        const after = [...document.querySelectorAll('section[data-home-group]')].filter(
          (el) => footers[0]!.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING,
        );
        expect(after, `${spec.id}: no section after the slot`).toEqual([]);
      }),
    );
  }

  it(
    'renders a pinned extension view through ViewCanvas directly as extension details with the magnetic rail showing its inner sections (no section stack or add slot; [pinned extension details])',
    withRoom(async () => {
      renderView(PINNED);
      const canvas = document.querySelector<HTMLElement>(`[data-view-canvas="${PINNED.id}"]`);
      expect(canvas, 'pinned view renders through ViewCanvas').toBeTruthy();
      expect(canvas!.getAttribute('data-pinned-extension-view')).toBe('agent-channels');
      expect(document.querySelector('[data-home-group-stack]')).toBeNull();
      expect(document.querySelector('[data-view-add-section]')).toBeNull();
      expect(document.querySelector('[data-ext-home]')).toBeNull();
      await waitFor(() => {
        const rail = document.querySelector(`nav[aria-label="${ACC_HOME_RAIL}"]`);
        expect(rail, 'rail').toBeTruthy();
        const ticks = [...rail!.querySelectorAll('[data-home-rail-tick]')].map((t) => t.getAttribute('aria-label'));
        expect(ticks.length).toBeGreaterThan(0);
        // Once the extension's details content renders titled sections, the rail shows those sections (not the tab name).
        const titled = [...canvas!.querySelectorAll<HTMLElement>('section[aria-labelledby]')]
          .map((s) => document.getElementById(s.getAttribute('aria-labelledby') ?? ''))
          .filter((h): h is HTMLElement => Boolean(h && !h.classList.contains('sr-only')))
          .map((h) => (h.textContent ?? '').trim())
          .filter(Boolean);
        expect(ticks).toEqual(titled.length > 0 ? titled : [PINNED.name]);
      });
    }),
  );

  it('draws the four kinds’ tabs in one strip: the underline look, each tab with its overflow control (R8a, 2026-12-07)', () => {
    const tabs = [builtin('fleet'), builtin('agents'), customFromTemplate(), PINNED];
    render(
      <ThemeProvider>
        <MemoryRouter>
          <ViewTabs tabs={tabs} current={tabs[2]} />
        </MemoryRouter>
      </ThemeProvider>,
    );
    expect(document.querySelectorAll('[role="tablist"]')).toHaveLength(1);
    const drawn = [...document.querySelectorAll<HTMLElement>('[role="tab"]')];
    expect(drawn.map((t) => t.textContent)).toEqual(tabs.map((t) => t.name));
    for (const tab of drawn) expect(tab.getAttribute('data-look'), tab.textContent ?? '').toBe('underline');
    for (const view of tabs) expect(document.getElementById(`acc-view-tab-${view.id}-more`), view.id).toBeTruthy();
  });
});

// ── Source ───────────────────────────────────────────────────────────────────────────────────────────────────────

/** Product files under `ui/src` (tests, test kits and the dev-only tune routes left out), by path from `src/`. */
function productFiles(): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (['__tests__', 'testing', 'gallery', 'tune', 'node_modules'].includes(entry.name)) continue;
        walk(full);
      } else if (/\.(ts|tsx)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) {
        out.set(path.relative(SRC, full).split(path.sep).join('/'), fs.readFileSync(full, 'utf8'));
      }
    }
  };
  walk(SRC);
  return out;
}

interface OwnerRule {
  what: string;
  /** What a hand-drawn copy writes. */
  pattern: RegExp;
  /** The only files that may write it: each one must (a nonempty consumer set). */
  owners: readonly string[];
  /** Where the rule looks (path prefixes from `src/`); default every product file. */
  scope?: readonly string[];
}

/** The view system's folders, where a tab strip is the view tabs' alone. */
const VIEW_SYSTEM = ['features/views/', 'features/home/', 'features/fleet/home/', 'features/fleet/HomeGroups.tsx', 'platform/views/'];

const VIEW_OWNER_RULES: readonly OwnerRule[] = [
  { what: 'the section stack', pattern: /<HomeGroupStack\b/, owners: ['features/views/ViewCanvas.tsx'] },
  { what: 'a stack element', pattern: /data-home-group-stack=/, owners: ['features/fleet/home/HomeGroupStack.tsx'] },
  { what: 'a section frame', pattern: /<HomeGroup(?![A-Za-z])/, owners: ['features/fleet/home/HomeGroupStack.tsx'] },
  { what: 'the magnetic rail', pattern: /<HomeTickRail\b/, owners: ['features/fleet/home/HomeGroupStack.tsx', 'features/views/ViewCanvas.tsx'] },
  { what: 'the view canvas', pattern: /<ViewCanvas\b/, owners: ['features/home/UnifiedHome.tsx', 'features/views/CustomViewBuilderPage.tsx'] },
  // Home and every view sit directly on the main canvas (`bg-ui-surface`), with no wave band in the view system (2026-12-09).
  { what: 'the wave band in the view system', pattern: /<WaveBand\b/, owners: [], scope: VIEW_SYSTEM },
  { what: 'the band’s ground', pattern: /<WaveGround\b/, owners: ['features/fleet/HomeGroups.tsx'] },
  { what: 'the view footer', pattern: /<AddSectionSlot\b/, owners: ['features/views/ViewCanvas.tsx'] },
  { what: 'the footer copy', pattern: /\bACC_ADD_SECTION_LABEL\b/, owners: ['copy/addSection.ts', 'features/views/AddSectionSlot.tsx'] },
  { what: 'the view tab strip', pattern: /<ViewTabs\b/, owners: ['features/home/UnifiedHome.tsx'] },
  { what: 'the strip owner in the view system', pattern: /<SubTabs\b/, owners: ['features/views/ViewTabs.tsx'], scope: VIEW_SYSTEM },
  {
    what: 'a hand-written tab or tablist in the view system',
    pattern: /role=(?:"|'|\{['"])tab(?:list)?(?:"|'|['"]\})/,
    owners: [],
    scope: VIEW_SYSTEM,
  },
];

/** Every file that writes a rule's pattern, by rule. */
function writersOf(files: ReadonlyMap<string, string>, rule: OwnerRule): string[] {
  return [...files]
    .filter(([file, text]) => (!rule.scope || rule.scope.some((p) => file.startsWith(p))) && rule.pattern.test(text))
    .map(([file]) => file)
    .sort();
}

describe('[view consistency] no file outside the owners draws a stack, a section frame, the rail, the footer or a view tab strip', () => {
  const files = productFiles();

  it('reads the product tree', () => {
    expect(files.size).toBeGreaterThan(500);
  });

  for (const rule of VIEW_OWNER_RULES) {
    it(`${rule.what}: only ${rule.owners.length > 0 ? rule.owners.join(', ') : 'no file'}`, () => {
      expect(writersOf(files, rule)).toEqual([...rule.owners].sort());
    });
  }

  it('the footer copy is one string: no other copy file says "Add new section"', () => {
    const copies = [...files].filter(([file, text]) => file.startsWith('copy/') && text.includes(`'${ACC_ADD_SECTION_LABEL}'`));
    expect(copies.map(([file]) => file)).toEqual(['copy/addSection.ts']);
  });

  it('the view tabs draw with the strip owner in its underline look, with each tab’s menu and the + after the tabs', () => {
    const tabs = files.get('features/views/ViewTabs.tsx') ?? '';
    expect(tabs).toMatch(/<SubTabs\b/);
    expect(tabs).toMatch(/look="underline"/);
    expect(tabs).toMatch(/trailing=\{/);
    expect(tabs).toMatch(/end=\{/);
  });

  it('the canvas hands every view to the one stack with its rail, then the add slot (always after the stack)', () => {
    const canvas = files.get('features/views/ViewCanvas.tsx') ?? '';
    // The slot adds in place on every view (round 5, D1): the canvas passes it the view alone, no lands-above flag.
    expect(canvas).toMatch(/<AddSectionSlot view=\{view\} \/>/);
    expect(canvas).not.toMatch(/\blandsAbove\b/);
    // One stack holds Builder's Agents too (round 5, D2): no band prop, and the slot always follows the stack.
    expect(canvas).toMatch(/<HomeGroupStack\b[^>]*\brail \/>\s*\{slot\}/);
    expect(canvas).not.toMatch(/\bband=\{|\bafter: slot\b/);
  });

  // The check catches a copy: a hand-drawn stack, frame or strip outside the owners is a finding.
  it.each([
    ['a stack drawn by hand', 'features/agent/MyStack.tsx', '<div data-home-group-stack="">{sections}</div>', 'a stack element'],
    ['a second stack', 'features/agent/MyView.tsx', '<HomeGroupStack viewId="x" groups={g} />', 'the section stack'],
    ['a section frame outside the stack', 'features/views/MyBoard.tsx', '<HomeGroup spec={s} delay={0} />', 'a section frame'],
    ['a tab strip by hand', 'features/home/MyTabs.tsx', '<div role="tablist">{tabs}</div>', 'a hand-written tab or tablist in the view system'],
    ['the footer copy elsewhere', 'features/views/MyFooter.tsx', '<p>{ACC_ADD_SECTION_LABEL}</p>', 'the footer copy'],
  ])('flags %s', (_name, file, text, what) => {
    const rule = VIEW_OWNER_RULES.find((r) => r.what === what)!;
    const planted = new Map(files);
    planted.set(file, text);
    expect(writersOf(planted, rule)).toContain(file);
    expect(writersOf(planted, rule)).not.toEqual([...rule.owners].sort());
  });
});

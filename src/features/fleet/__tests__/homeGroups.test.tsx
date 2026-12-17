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
 * Tests for Manager Home's 6 foldable/reorderable groups, fold/order stores, keyboard reorder,
 * `?focus=` alias redirects, and guard checks.
 */
import React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MotionGlobalConfig } from 'framer-motion';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { createFakeFleetHubClient } from '../../../hub/testing/createFakeHubClient.ts';
import { clearAgentsListCache } from '../../../hub/index.ts';
import { ROUTES } from '../../../routes.ts';
import {
  ACC_GROUP_COST,
  ACC_GROUP_GOVERNANCE,
  ACC_GROUP_INVENTORY,
  ACC_GROUP_ISSUES,
  ACC_KM_TITLE,
  ADK_FLEET_MAP_TITLE,
} from '../../../copy.ts';
import { AppRoutes } from '../../../app/Routes.tsx';
import { resetAccModeForTests, setAccMode } from '../../../platform/shared/mode.ts';
import {
  HOME_GROUP_FOLD_REST,
  TitleCount,
  homeGroupBodyId,
  homeGroupId,
  homeGroupTitleId,
} from '../HomeGroups.tsx';
import {
  getHomeGroupFolded,
  getHomeGroupHidden,
  getHomeGroupOrder,
  resetHomeGroupStores,
  setHomeGroupHidden,
} from '../../../platform/fleet/homeGroupStores.ts';

import { PlatformQueryProvider, type HubClient } from '../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
const readSource = (file: string) => fs.readFileSync(file, 'utf8');
const NOW = Date.UTC(2026, 10, 12, 12);

const Where: React.FC = () => {
  const { pathname, search } = useLocation();
  return <output data-testid="where">{`${pathname}${search}`}</output>;
};

function renderFleet(entry: string) {
  clearAgentsListCache();
  const client = createFakeFleetHubClient({ scenario: 'growing', now: NOW });
  testHubClient = client;
  setAccMode('manager');
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <ThemeProvider>
      <PlatformQueryProvider client={testHubClient} queryClient={qc}>
        <MemoryRouter initialEntries={[entry]}>
          <Where />
          <Routes>
            <Route path="/*" element={<AppRoutes />} />
          </Routes>
        </MemoryRouter>
      </PlatformQueryProvider>
    </ThemeProvider>,
  );
}

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  resetAccModeForTests();
  resetHomeGroupStores();
});

afterEach(() => {
  cleanup();
  testHubClient = undefined;
  resetAccModeForTests();
  resetHomeGroupStores();
});

describe('Fleet overview six groups (`[manager one-pager]`, `D4`)', () => {
  const FLEET_GROUP_IDS = ['kpis', 'fleet', 'inventory', 'cost', 'issues', 'governance'] as const;

  it('renders all six groups in default order with Key metrics first and Edit in group controls', async () => {
    renderFleet(ROUTES.DEV_TOOLS_ADK_FLEET);

    await screen.findByText(ACC_GROUP_GOVERNANCE, { selector: 'h2' }, { timeout: 15_000 });
    const sections = Array.from(
      document.querySelectorAll<HTMLElement>('[data-home-group-stack] > section[data-home-group]'),
    );
    expect(sections.map((el) => el.getAttribute('data-home-group'))).toEqual([
      'kpis',
      'fleet',
      'inventory',
      'cost',
      'issues',
      'governance',
    ]);
    expect(sections.map((el) => el.querySelector('h2')?.textContent)).toEqual([
      ACC_KM_TITLE,
      ADK_FLEET_MAP_TITLE,
      ACC_GROUP_INVENTORY,
      ACC_GROUP_COST,
      ACC_GROUP_ISSUES,
      ACC_GROUP_GOVERNANCE,
    ]);
    for (const el of sections) {
      const h2 = el.querySelector('h2')!;
      expect(h2.className).toContain('headline-small');
      expect(h2.className).toContain('acc-section-title');
      expect(h2.className).toContain('ps-1');
      expect(h2.className).not.toContain('display-small');
      expect(h2.className).not.toContain('acc-group-title');
    }

    expect(document.getElementById('acc-home-group-kpis')).toBeTruthy();

    for (const id of FLEET_GROUP_IDS) {
      const end = document.querySelector(`#acc-home-group-${id} [data-home-group-end]`)!;
      expect(end.className).toContain('opacity-0');
      expect(end.className).toContain('group-hover/sdk-fold:opacity-100');
      const actionBtns = Array.from(end.querySelectorAll<HTMLElement>('button:not([role="radio"])'));
      expect(actionBtns.length).toBeGreaterThanOrEqual(id === 'fleet' ? 2 : 3);
      for (const btn of actionBtns) {
        expect(btn.className).toContain('text-ui-on-surface');
        expect(btn.className).not.toContain('text-ui-on-surface-variant');
      }
      if (id !== 'fleet') {
        const controls = document.querySelector(`#acc-home-group-${id} [data-home-group-controls]`)!;
        expect(controls.textContent).toContain('edit');
      }
    }
  }, 30_000);

  it('folds and expands groups with persisted state and single-line summary, and supports keyboard reorder', async () => {
    renderFleet(ROUTES.DEV_TOOLS_ADK_FLEET);
    await screen.findByText(ACC_GROUP_INVENTORY, { selector: 'h2' }, { timeout: 15_000 });

    // Fleet map no longer repeats a redundant listed+discovered total in its header; none of the six headers carry a count badge.
    await waitFor(() => expect(document.querySelectorAll('#acc-home-group-fleet [data-fleet-squares] [data-agent-id]').length).toBeGreaterThan(0));
    for (const id of FLEET_GROUP_IDS) {
      expect(document.getElementById(`${homeGroupId(id)}-count`)).toBeNull();
    }

    const foldBtn = document.getElementById('fleet-fold')!;
    fireEvent.click(foldBtn);
    await waitFor(() => expect(getHomeGroupFolded().has('fleet')).toBe(true));
    expect(document.getElementById('acc-home-group-fleet')?.hasAttribute('data-home-group-folded')).toBe(true);
    // Folded, the header stays clean without a bare figure and the line says only how many agents have issues.
    expect(document.getElementById('acc-home-group-fleet-count')).toBeNull();
    const summary = document.getElementById('acc-home-group-fleet-summary')?.textContent ?? '';
    expect(summary).toMatch(/^(?:[\d,]+ with issues|No issues)$/);

    fireEvent.click(document.getElementById('fleet-fold')!);
    await waitFor(() => expect(getHomeGroupFolded().has('fleet')).toBe(false));

    const grip = document.getElementById('fleet-move')!;
    fireEvent.keyDown(grip, { key: 'ArrowDown' });
    await waitFor(() =>
      expect(getHomeGroupOrder([...FLEET_GROUP_IDS])).toEqual([
        'kpis',
        'inventory',
        'fleet',
        'cost',
        'issues',
        'governance',
      ]),
    );
  }, 30_000);

  it('hides unchecked sections from Manager onboarding and unhides when targeted by ?focus=', async () => {
    setHomeGroupHidden('cost', true);
    setHomeGroupHidden('governance', true);
    renderFleet(ROUTES.DEV_TOOLS_ADK_FLEET);

    await screen.findByText(ACC_GROUP_ISSUES, { selector: 'h2' }, { timeout: 15_000 });
    const shown = Array.from(
      document.querySelectorAll<HTMLElement>('[data-home-group-stack] > section[data-home-group]'),
    ).map((el) => el.getAttribute('data-home-group'));
    expect(shown).toEqual(['kpis', 'fleet', 'inventory', 'issues']);

    cleanup();
    Element.prototype.scrollIntoView = function () {};
    renderFleet(`${ROUTES.DEV_TOOLS_ADK_FLEET}?focus=cost`);
    await screen.findByText(ACC_GROUP_COST, { selector: 'h2' }, { timeout: 15_000 });
    expect(getHomeGroupHidden().has('cost')).toBe(false);
    expect(getHomeGroupHidden().has('governance')).toBe(true);
  }, 30_000);

  it('animates section collapse/expand with overflow-visible at rest and vertical clip in flight, and toggles on title click', async () => {
    renderFleet(ROUTES.DEV_TOOLS_ADK_FLEET);
    await screen.findByText(ACC_GROUP_GOVERNANCE, { selector: 'h2' }, { timeout: 15_000 });

    const costBody = document.getElementById(homeGroupBodyId('cost'))!;
    expect(costBody.className).toContain(HOME_GROUP_FOLD_REST);
    expect(costBody.style.overflowY).toBe('');

    // Clicking the h2 title folds and unmounts after the exit animation, clipping vertically only while running.
    fireEvent.click(document.getElementById(homeGroupTitleId('cost'))!);
    expect(costBody.style.overflowY).toBe('clip');
    await waitFor(() => expect(document.getElementById(homeGroupBodyId('cost'))).toBeNull());
    expect(getHomeGroupFolded().has('cost')).toBe(true);
    expect(document.getElementById('cost-fold')).toHaveAttribute('aria-expanded', 'false');

    // Clicking the chevron button expands back and clears vertical clip once settled.
    fireEvent.click(document.getElementById('cost-fold')!);
    const reopening = document.getElementById(homeGroupBodyId('cost'))!;
    await waitFor(() => expect(reopening.style.overflowY).toBe(''), { timeout: 3_000 });
    expect(reopening.className).toContain(HOME_GROUP_FOLD_REST);
    expect(getHomeGroupFolded().has('cost')).toBe(false);
  }, 30_000);

  it('auto-collapses all sections on pointer drag start, lifts compact header float, cancels on Escape, and re-expands open sections on drop', async () => {
    MotionGlobalConfig.skipAnimations = true;
    const origRect = Element.prototype.getBoundingClientRect;
    const rects = new Map<string, { top: number; height: number }>([
      ['acc-home-group-kpis', { top: 52, height: 24 }],
      ['acc-home-group-fleet', { top: 100, height: 24 }],
      ['acc-home-group-inventory', { top: 148, height: 24 }],
      ['acc-home-group-cost', { top: 196, height: 24 }],
      ['acc-home-group-issues', { top: 244, height: 24 }],
      ['acc-home-group-governance', { top: 292, height: 24 }],
    ]);
    Element.prototype.getBoundingClientRect = function (this: Element) {
      const r = origRect.call(this);
      const sec = this.closest?.('section[data-home-group]');
      if (this.hasAttribute?.('data-home-group-body')) {
        return { ...r, left: 40, right: 1040, width: 1000, top: 124, bottom: 324, height: 200 } as DOMRect;
      }
      if (sec && rects.has(sec.id)) {
        const { top, height } = rects.get(sec.id)!;
        return { ...r, left: 40, right: 1040, width: 1000, top, bottom: top + height, height } as DOMRect;
      }
      return r;
    };

    const pointer = (type: string, clientX: number, clientY: number) => {
      const ev = new Event(type, { bubbles: true, cancelable: true });
      Object.assign(ev, { button: 0, pointerId: 1, pointerType: 'mouse', clientX, clientY });
      return ev;
    };

    try {
      renderFleet(ROUTES.DEV_TOOLS_ADK_FLEET);
      await screen.findByText(ACC_GROUP_GOVERNANCE, { selector: 'h2' }, { timeout: 15_000 });

      // Fold 'governance' ahead of time to verify user-folded sections stay folded after drag ends.
      fireEvent.click(document.getElementById('governance-fold')!);
      await waitFor(() => expect(document.getElementById(homeGroupBodyId('governance'))).toBeNull());

      const fleetGrip = document.getElementById('fleet-move')!;
      act(() => {
        fleetGrip.dispatchEvent(pointer('pointerdown', 980, 112));
        window.dispatchEvent(pointer('pointermove', 980, 220));
      });

      // Every visible section auto-collapses (`data-home-group-folded`), open bodies stay mounted at `display: none`,
      // and the compact header float renders in the portal.
      const stack = document.querySelector('[data-home-group-stack]')!;
      expect(stack.hasAttribute('data-home-dragging')).toBe(true);
      const allSections = Array.from(stack.querySelectorAll<HTMLElement>(':scope > section[data-home-group]'));
      expect(allSections).toHaveLength(6);
      for (const sec of allSections) {
        const id = sec.getAttribute('data-home-group')!;
        expect(sec.hasAttribute('data-home-group-folded'), `${id} folded during drag`).toBe(true);
        expect(document.getElementById(`${id}-fold`)).toHaveAttribute('aria-expanded', 'false');
        const body = document.getElementById(homeGroupBodyId(id));
        if (id === 'governance') {
          expect(body).toBeNull();
        } else {
          expect(body, `${id} body stays mounted during drag`).not.toBeNull();
          expect(body!.style.display).toBe('none');
        }
      }
      expect(document.querySelector('[data-home-group-float]')).not.toBeNull();

      // Escape cancels drag, restores original order, and re-expands previously open sections.
      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      });
      await waitFor(() => expect(stack.hasAttribute('data-home-dragging')).toBe(false));
      expect(document.querySelector('[data-home-group-float]')).toBeNull();
      expect(getHomeGroupOrder([...FLEET_GROUP_IDS]).slice(0, 2)).toEqual(['kpis', 'fleet']);
      expect(document.getElementById(homeGroupBodyId('fleet'))!.style.display).toBe('');
      expect(document.getElementById('acc-home-group-governance')?.hasAttribute('data-home-group-folded')).toBe(true);

      // Drag 'fleet' below 'inventory' and 'cost' and drop -> commits new order and re-expands open sections.
      act(() => {
        document.getElementById('fleet-move')!.dispatchEvent(pointer('pointerdown', 980, 112));
        window.dispatchEvent(pointer('pointermove', 980, 220));
        window.dispatchEvent(pointer('pointerup', 980, 220));
      });
      await waitFor(() => expect(stack.hasAttribute('data-home-dragging')).toBe(false));
      expect(getHomeGroupOrder([...FLEET_GROUP_IDS])).toEqual([
        'kpis',
        'inventory',
        'cost',
        'fleet',
        'issues',
        'governance',
      ]);
      for (const id of ['kpis', 'inventory', 'cost', 'fleet', 'issues']) {
        expect(document.getElementById(`acc-home-group-${id}`)?.hasAttribute('data-home-group-folded')).toBe(false);
        expect(document.getElementById(homeGroupBodyId(id))?.style.display).toBe('');
      }
      expect(document.getElementById('acc-home-group-governance')?.hasAttribute('data-home-group-folded')).toBe(true);
    } finally {
      Element.prototype.getBoundingClientRect = origRect;
      MotionGlobalConfig.skipAnimations = false;
    }
  }, 30_000);
});

describe('Section total after the title (`[section count]`)', () => {
  it('draws a bare grouped figure in muted Body M, says "N agents" to a screen reader, and draws nothing for 0', () => {
    const { container, rerender } = render(<TitleCount id="x-count" count={2400} />);
    const el = container.querySelector('#x-count')!;
    expect(el.className).toContain('body-medium');
    expect(el.className).toContain('text-ui-on-surface-variant');
    expect(el.querySelector('[aria-hidden="true"]')?.textContent).toBe('2,400');
    expect(el.querySelector('.sr-only')?.textContent).toBe('2,400 agents');
    rerender(<TitleCount id="x-count" count={1} />);
    expect(container.querySelector('#x-count .sr-only')?.textContent).toBe('1 agent');
    rerender(<TitleCount id="x-count" count={0} />);
    expect(container.querySelector('#x-count')).toBeNull();
    rerender(<TitleCount id="x-count" count={null} />);
    expect(container.querySelector('#x-count')).toBeNull();
  });
});

describe('Manager Home group module guards', () => {
  const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

  it('HomeGroups mounts the six Hub-backed bodies without calling useAccTable, ManagerBars, or AdkPage directly', () => {
    const src = readSource(path.join(ROOT, 'fleet/HomeGroups.tsx'));
    for (const part of ['useTable', 'ManagerBars', 'PageFrame']) {
      expect(src, part).not.toMatch(new RegExp(`<${part}\\b|\\b${part}\\(`));
    }
    for (const body of [
      'FleetMapGroupBody',
      'KeyMetricsGroupBody',
      'InventoryGroupBody',
      'CostGroupBody',
      'IssuesGroupBody',
      'GovernanceGroupBody',
    ]) {
      expect(src).toContain(body);
    }
    expect(src).toContain('ACC_SECTION_TITLE');
    expect(src).not.toContain('ACC_GROUP_TITLE');
    expect(src).not.toContain('display-small');
    const calmSrc = readSource(path.join(ROOT, '../ui/shared/calm/calm.ts'));
    expect(calmSrc).not.toContain('ACC_GROUP_TITLE');
  });
});

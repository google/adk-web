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
 * Unit tests for Manager Home primitives (`homeGroupStores`, `homeFocus`, `homeTickPhysics`,
 * `HomeTickRail` helpers, `homeDetails`, `HomeDigest`, and `HomeFactTable`).
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ACC_GROUP_COST,
  ACC_GROUP_INVENTORY,
  ACC_HOME_ATTENTION_TITLE,
  ACC_KM_TITLE,
  ACC_NO_PROD,
  ACC_PICK_AGENTS,
} from '../../../../copy.ts';
import {
  getHomeGroupFolded,
  getHomeGroupOrder,
  homeGroupOrderOf,
  resetHomeGroupStores,
  setHomeGroupFolded,
  setHomeGroupOrder,
} from '../../../../platform/fleet/homeGroupStores.ts';
import { homeFocusTarget } from '../homeFocus.ts';
import {
  TICK_PITCH,
  TICK_REST_WIDTH,
  createTickPhysics,
  nearestTickAt,
  tickHomeY,
  tickTargetsAt,
} from '../homeTickPhysics.ts';
import {
  HomeTickRail,
  HomeTickRailHost,
  currentStopOf,
  homeRailJump,
  homeRailStopsOf,
  markHomeRailJump,
} from '../HomeTickRail.tsx';
import {
  HOME_DETAILS,
  homeDetailHref,
  homeDetailIsGroupPage,
  homeDetailOf,
} from '../../../../platform/fleet/homeDetails.ts';
import { HomeDigest } from '../detail/homeDigest.ts';
import { FactCount, FactText, HomeFactTable, type HomeFactColumn } from '../detail/HomeFactTable.tsx';
import { MANAGER_PAGE_SIZE } from '../../manager/managerModel.ts';

interface Row {
  id: string;
  name: string;
  count: number;
}

const COLS: readonly HomeFactColumn<Row>[] = [
  { key: 'name', label: 'Agent', value: (r) => r.name, cell: (r) => <FactText text={r.name} /> },
  { key: 'count', label: 'Count', numeric: true, value: (r) => r.count, cell: (r) => <FactCount value={r.count} /> },
];

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  resetHomeGroupStores();
  markHomeRailJump(null);
});

afterEach(() => {
  cleanup();
  resetHomeGroupStores();
  markHomeRailJump(null);
});

describe('homeGroupStores & homeFocus', () => {
  const ids = ['fleet', 'kpis', 'inventory', 'cost', 'issues', 'governance'];

  it('reconciles stored orders by inserting new group ids after their predecessor', () => {
    expect(homeGroupOrderOf(['cost', 'inventory', 'issues', 'governance'], ids)).toEqual([
      'fleet',
      'kpis',
      'cost',
      'inventory',
      'issues',
      'governance',
    ]);
    setHomeGroupOrder(['kpis', 'fleet', 'inventory', 'cost', 'issues', 'governance'], ids);
    expect(getHomeGroupOrder(ids)[0]).toBe('kpis');

    setHomeGroupFolded('cost', true);
    expect(getHomeGroupFolded().has('cost')).toBe(true);
    setHomeGroupFolded('cost', false);
    expect(getHomeGroupFolded().has('cost')).toBe(false);
  });

  it('maps direct group names and all legacy aliases in homeFocusTarget', () => {
    expect(homeFocusTarget('fleet')).toBe('fleet');
    expect(homeFocusTarget('kpis')).toBe('kpis');
    expect(homeFocusTarget('alerts')).toBe('issues');
    expect(homeFocusTarget('production-health')).toBe('issues');
    expect(homeFocusTarget('eval-trends')).toBe('inventory');
    expect(homeFocusTarget('agents')).toBe('inventory');
    expect(homeFocusTarget('fleet-spend')).toBe('cost');
    expect(homeFocusTarget('gateway')).toBe('governance');
    expect(homeFocusTarget('missing-id')).toBeNull();
  });
});

describe('homeTickPhysics & HomeTickRail helpers', () => {
  it('computes Gaussian widths, nearest tick index, and monotonic spring stepping', () => {
    expect(nearestTickAt(tickHomeY(2), 5)).toBe(2);
    const targets = tickTargetsAt(5, 0, 2, tickHomeY(2));
    expect(targets[2].width).toBeGreaterThan(targets[1].width);
    expect(targets[1].width).toBeGreaterThan(targets[0].width);

    const phys = createTickPhysics();
    let frame = phys.step(16, 4, 0, 1, tickHomeY(1));
    for (let i = 0; i < 30 && frame.moving; i++) {
      frame = phys.step(40, 4, 0, 1, tickHomeY(1));
    }
    expect(frame.moving).toBe(false);
    expect(frame.ticks[1].width).toBeGreaterThan(TICK_REST_WIDTH);
    expect(TICK_PITCH).toBeGreaterThan(0);
  });

  it('discovers [data-home-group-stack] sections in DOM order and computes current stop', () => {
    const host = document.createElement('div');
    host.innerHTML = `
      <div data-home-group-stack="">
        <section id="acc-home-group-cost" data-home-group="cost" aria-labelledby="t-cost"><h2 id="t-cost">Cost</h2></section>
        <section id="acc-home-group-issues" data-home-group="issues" aria-labelledby="t-issues"><h2 id="t-issues">Issues</h2></section>
      </div>
    `;
    document.body.appendChild(host);
    try {
      expect(homeRailStopsOf(host, [])).toEqual([
        { id: 'acc-home-group-cost', label: 'Cost' },
        { id: 'acc-home-group-issues', label: 'Issues' },
      ]);
      expect(currentStopOf([200, 50], 120, false)).toBe(1);
      expect(currentStopOf([10, 20], 120, true)).toBe(1);
      markHomeRailJump('acc-home-group-cost');
      expect(homeRailJump()).toBe('acc-home-group-cost');
    } finally {
      host.remove();
    }
  });

  it('reads the stack’s sections in the page’s order, the one on the band’s ground among them (round 5, D2)', () => {
    // Builder's Agents stands on the band's ground as a section of the stack: its tick follows the page's order, and the
    // rail reads no stop outside the stack (no tail).
    const host = document.createElement('div');
    host.innerHTML = `
      <div data-home-group-stack="">
        <section id="acc-home-group-kpis" data-home-group="kpis" aria-labelledby="t-kpis"><h2 id="t-kpis">Key metrics</h2></section>
        <section id="acc-home-group-agents" data-home-group="agents" aria-labelledby="t-agents"><div data-acc-wave-ground="" id="acc-home-agents-band"></div><h2 id="t-agents">Agents</h2></section>
        <section id="acc-home-group-cost" data-home-group="cost" aria-labelledby="t-cost"><h2 id="t-cost">Cost & usage</h2></section>
      </div>
      <section id="acc-home-group-elsewhere" data-home-group="elsewhere" aria-labelledby="t-else"><h2 id="t-else">Elsewhere</h2></section>
    `;
    document.body.appendChild(host);
    try {
      expect(homeRailStopsOf(host, [])).toEqual([
        { id: 'acc-home-group-kpis', label: 'Key metrics' },
        { id: 'acc-home-group-agents', label: 'Agents' },
        { id: 'acc-home-group-cost', label: 'Cost & usage' },
      ]);
    } finally {
      host.remove();
    }
  });

  it('includes Home global modules (Key metrics, Needs attention) before the stack in page order, across loading and empty states', () => {
    const host = document.createElement('div');
    host.innerHTML = `
      <div data-home-global-modules="">
        <div data-builder-key-metrics="">
          <div>
            <section id="acc-home-kpis" aria-labelledby="acc-home-kpis-title">
              <h2 id="acc-home-kpis-title">Key metrics</h2>
            </section>
          </div>
        </div>
        <section id="acc-home-attention" aria-labelledby="acc-home-attention-title">
          <h2 id="acc-home-attention-title">Needs attention</h2>
        </section>
      </div>
      <div data-home-group-stack="">
        <section id="acc-home-group-agents" data-home-group="agents" aria-labelledby="t-agents">
          <h2 id="t-agents">Agents</h2>
        </section>
      </div>
    `;
    document.body.appendChild(host);
    try {
      expect(homeRailStopsOf(host, [])).toEqual([
        { id: 'acc-home-kpis', label: 'Key metrics' },
        { id: 'acc-home-attention', label: 'Needs attention' },
        { id: 'acc-home-group-agents', label: 'Agents' },
      ]);

      // Loading skeleton wrapper (`<div id="acc-home-kpis">` hosting `<section aria-labelledby="acc-home-kpis-skeleton-title">`): keeps the Key metrics stop.
      host.querySelector('[data-builder-key-metrics]')!.outerHTML = `
        <div id="acc-home-kpis" data-builder-key-metrics="">
          <section aria-labelledby="acc-home-kpis-skeleton-title" data-key-metrics-skeleton="">
            <h2 id="acc-home-kpis-skeleton-title">Key metrics</h2>
          </section>
        </div>
      `;
      expect(homeRailStopsOf(host, [])).toEqual([
        { id: 'acc-home-kpis', label: 'Key metrics' },
        { id: 'acc-home-attention', label: 'Needs attention' },
        { id: 'acc-home-group-agents', label: 'Agents' },
      ]);

      // Empty global module with no visible heading: omitted from the rail.
      host.querySelector('[data-builder-key-metrics]')!.outerHTML = `
        <div id="acc-home-kpis" data-builder-key-metrics="">
          <div data-sdk-pattern="empty-state">No key metrics yet</div>
        </div>
      `;
      expect(homeRailStopsOf(host, [])).toEqual([
        { id: 'acc-home-attention', label: 'Needs attention' },
        { id: 'acc-home-group-agents', label: 'Agents' },
      ]);
    } finally {
      host.remove();
    }
  });

  it('updates ticks when a global module finishes loading and focuses its heading on jump', async () => {
    const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1600);
    try {
      const { container } = render(
        <div>
          <div data-acc-zoom-scroller="">
            <div data-home-global-modules="">
              <div id="acc-home-kpis" data-builder-key-metrics="" />
              <section id="acc-home-attention" aria-labelledby="acc-home-attention-title">
                <h2 id="acc-home-attention-title">{ACC_HOME_ATTENTION_TITLE}</h2>
              </section>
            </div>
            <div data-home-group-stack="">
              <section id="acc-home-group-agents" data-home-group="agents" aria-labelledby="acc-home-group-agents-title">
                <h2 id="acc-home-group-agents-title">{ACC_PICK_AGENTS}</h2>
              </section>
            </div>
            <HomeTickRail fixed={[]} />
          </div>
        </div>,
      );
      const labels = () =>
        [...container.querySelectorAll('[data-home-rail-tick]')].map((el) => el.getAttribute('aria-label'));
      await waitFor(() => expect(labels()).toEqual([ACC_HOME_ATTENTION_TITLE, ACC_PICK_AGENTS]));

      // Key metrics finishes loading inside `[data-home-global-modules]`: rail picks it up without waiting for scroll.
      const kpiWrap = container.querySelector('[data-builder-key-metrics]')!;
      kpiWrap.removeAttribute('id');
      kpiWrap.innerHTML = `<section id="acc-home-kpis" aria-labelledby="acc-home-kpis-title"><h2 id="acc-home-kpis-title">${ACC_KM_TITLE}</h2></section>`;
      await waitFor(() => expect(labels()).toEqual([ACC_KM_TITLE, ACC_HOME_ATTENTION_TITLE, ACC_PICK_AGENTS]));

      fireEvent.click(container.querySelector('[data-home-rail-tick="0"]')!);
      expect(homeRailJump()).toBe('acc-home-kpis');
      expect(document.activeElement?.id).toBe('acc-home-kpis-title');
    } finally {
      width.mockRestore();
    }
  });

  it('includes planned stack stops on first paint before progressive mount finishes and fades out non-interactively on tab exit', async () => {
    const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1600);
    try {
      const planned = [
        { id: 'acc-home-group-agents', label: ACC_PICK_AGENTS },
        { id: 'acc-home-group-cost', label: ACC_GROUP_COST },
      ];
      const View: React.FC<{ open: boolean }> = ({ open }) => (
        <div>
          <div data-acc-zoom-scroller="">
            <div data-home-global-modules="">
              <section id="acc-home-kpis" aria-labelledby="acc-home-kpis-title">
                <h2 id="acc-home-kpis-title">{ACC_KM_TITLE}</h2>
              </section>
            </div>
            <AnimatePresence mode="wait">
              {open && (
                <motion.div key="tab-a" exit={{ opacity: 0, transition: { duration: 0.12 } }}>
                  <div data-home-group-stack="">
                    <section id="acc-home-group-agents" data-home-group="agents" aria-labelledby="acc-home-group-agents-title">
                      <h2 id="acc-home-group-agents-title">{ACC_PICK_AGENTS}</h2>
                    </section>
                  </div>
                  <HomeTickRail fixed={[]} planned={planned} />
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      );
      const { container, rerender } = render(<View open />);
      const labels = () =>
        [...container.querySelectorAll('[data-home-rail-tick]')].map((el) => el.getAttribute('aria-label'));
      // Includes the unmounted-yet planned Cost stop immediately so the rail never shifts mid-fade.
      await waitFor(() => expect(labels()).toEqual([ACC_KM_TITLE, ACC_PICK_AGENTS, ACC_GROUP_COST]));
      const rail = container.querySelector('[data-home-rail]')!;
      expect(rail.getAttribute('aria-hidden')).toBeNull();
      expect(rail.querySelector('[data-home-rail-ticks]')?.className).toContain('pointer-events-auto');

      // When the tab starts exiting inside AnimatePresence, the portaled rail becomes aria-hidden and non-interactive while fading out.
      rerender(<View open={false} />);
      await waitFor(() => {
        const leaving = container.querySelector('[data-home-rail]');
        if (leaving) {
          expect(leaving.getAttribute('aria-hidden')).toBe('true');
          expect(leaving.querySelector('[data-home-rail-ticks]')?.className).toContain('pointer-events-none');
        }
      });
    } finally {
      width.mockRestore();
    }
  });

  it('renames a tick when only its title’s text changes: a rename in the section’s Edit dialog (round 5, E1)', async () => {
    // The dialog's Save changes the heading's text node and nothing else of the stack (no child added or removed, no size
    // change), and the tick must take the new name at once (the name follows everywhere).
    const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1600);
    const name = 'Cost & usage';
    try {
      const { container } = render(
        <div>
          <div data-acc-zoom-scroller="">
            <div data-home-group-stack="">
              <section id="acc-home-group-cost" data-home-group="cost" aria-labelledby="t-cost">
                <h2 id="t-cost">{name}</h2>
              </section>
            </div>
            <HomeTickRail fixed={[]} />
          </div>
        </div>,
      );
      const tick = () => container.querySelector('[data-home-rail-tick="0"]')?.getAttribute('aria-label');
      await waitFor(() => expect(tick()).toBe(name));
      document.getElementById('t-cost')!.firstChild!.nodeValue = 'Spend by team';
      await waitFor(() => expect(tick()).toBe('Spend by team'));
    } finally {
      width.mockRestore();
    }
  });

  it('watches a title element put in anew inside its section, so a later text-only rename still renames the tick', async () => {
    // The titles were watched again only when the stack's own children changed, so a title
    // node replaced inside its section (its section stays) missed every later text-only rename.
    const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1600);
    const name = 'Cost & usage';
    try {
      const { container } = render(
        <div>
          <div data-acc-zoom-scroller="">
            <div data-home-group-stack="">
              <section id="acc-home-group-cost" data-home-group="cost" aria-labelledby="acc-home-group-cost-title">
                <div data-lead="">
                  <h2 id="acc-home-group-cost-title">{name}</h2>
                </div>
              </section>
            </div>
            <HomeTickRail fixed={[]} />
          </div>
        </div>,
      );
      const tick = () => container.querySelector('[data-home-rail-tick="0"]')?.getAttribute('aria-label');
      await waitFor(() => expect(tick()).toBe(name));
      const fresh = document.createElement('h2');
      fresh.id = 'acc-home-group-cost-title';
      fresh.textContent = 'Spend';
      document.getElementById('acc-home-group-cost-title')!.replaceWith(fresh);
      await waitFor(() => expect(tick()).toBe('Spend'));
      fresh.firstChild!.nodeValue = 'Spend by team';
      await waitFor(() => expect(tick()).toBe('Spend by team'));
    } finally {
      width.mockRestore();
    }
  });

  it('tracks the sections within a standalone [data-home-rail-section] (pinned extension view), morphs across sub-tab changes, and falls back when untitled', async () => {
    const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1600);
    const extName = 'Agent Channels';
    const innerFirst = 'Connections';
    const innerSecond = 'Key metrics';
    const innerNested = 'Nested card';
    const summaryTab = 'My usage';
    const tableTitle = 'Your agents';
    const untitledTab = 'Audit';
    try {
      const planned = [{ id: 'acc-view-ext-agent-channels-section', label: extName }];
      const PinnedDemo: React.FC<{ mode: 'titled' | 'summary-plus-table' | 'untitled' }> = ({ mode }) => (
        <div>
          <div data-acc-zoom-scroller="">
            <div data-home-global-modules="">
              <section id="acc-home-kpis" aria-labelledby="acc-home-kpis-title">
                <h2 id="acc-home-kpis-title">{ACC_KM_TITLE}</h2>
              </section>
              <section id="acc-home-attention" aria-labelledby="acc-home-attention-title">
                <h2 id="acc-home-attention-title">{ACC_HOME_ATTENTION_TITLE}</h2>
              </section>
            </div>
            <section
              id="acc-view-ext-agent-channels-section"
              data-home-rail-section={extName}
              aria-label={extName}
            >
              {mode === 'titled' && (
                <>
                  <section aria-labelledby="inner-connections-title">
                    <h2 id="inner-connections-title">{innerFirst}</h2>
                    <section id="inner-nested" aria-labelledby="inner-nested-title">
                      <h3 id="inner-nested-title">{innerNested}</h3>
                    </section>
                  </section>
                  <section id="inner-metrics" aria-labelledby="inner-metrics-title">
                    <h2 id="inner-metrics-title">{innerSecond}</h2>
                  </section>
                </>
              )}
              {mode === 'summary-plus-table' && (
                <>
                  <div role="tablist">
                    <button type="button" role="tab" data-sdk-part="sub-tabs-tab" aria-selected="true">
                      {summaryTab}
                    </button>
                  </div>
                  <div id="ext-summary" data-panel-summary="">
                    <div data-meter-card="" />
                  </div>
                  <section id="ext-table" aria-labelledby="ext-table-title">
                    <h2 id="ext-table-title">{tableTitle}</h2>
                  </section>
                </>
              )}
              {mode === 'untitled' && (
                <>
                  <div role="tablist">
                    <button type="button" role="tab" data-sdk-part="sub-tabs-tab" aria-selected="true">
                      {untitledTab}
                    </button>
                  </div>
                  <section id="ext-audit-timeline">
                    <div data-timeline-item="" />
                  </section>
                </>
              )}
            </section>
            <HomeTickRail fixed={[]} planned={planned} />
          </div>
        </div>
      );
      const { container, rerender } = render(<PinnedDemo mode="titled" />);
      const scroller = container.querySelector('[data-acc-zoom-scroller]')!;
      // Discovers top-level inner titled sections (including sections whose id lives on aria-labelledby, skipping nested subsections).
      expect(homeRailStopsOf(scroller, [])).toEqual([
        { id: 'acc-home-kpis', label: ACC_KM_TITLE },
        { id: 'acc-home-attention', label: ACC_HOME_ATTENTION_TITLE },
        { id: 'inner-connections-title', label: innerFirst },
        { id: 'inner-metrics', label: innerSecond },
      ]);

      const labels = () =>
        [...container.querySelectorAll('[data-home-rail-tick]')].map((el) => el.getAttribute('aria-label'));
      await waitFor(() => expect(labels()).toEqual([ACC_KM_TITLE, ACC_HOME_ATTENTION_TITLE, innerFirst, innerSecond]));

      // Clicking a heading-id stop focuses its heading; clicking a section-id stop focuses that section's heading.
      fireEvent.click(container.querySelector('[data-home-rail-tick="2"]')!);
      expect(homeRailJump()).toBe('inner-connections-title');
      expect(document.activeElement?.id).toBe('inner-connections-title');

      fireEvent.click(container.querySelector('[data-home-rail-tick="3"]')!);
      expect(homeRailJump()).toBe('inner-metrics');
      expect(document.activeElement?.id).toBe('inner-metrics-title');

      // Switching to a sub-tab with an untitled leading summary + titled table updates stops live via MutationObserver.
      rerender(<PinnedDemo mode="summary-plus-table" />);
      await waitFor(() => expect(labels()).toEqual([ACC_KM_TITLE, ACC_HOME_ATTENTION_TITLE, summaryTab, tableTitle]));

      // Switching to an untitled single-block sub-tab falls back cleanly to the open sub-tab label.
      rerender(<PinnedDemo mode="untitled" />);
      await waitFor(() => expect(labels()).toEqual([ACC_KM_TITLE, ACC_HOME_ATTENTION_TITLE, untitledTab]));
      fireEvent.click(container.querySelector('[data-home-rail-tick="2"]')!);
      expect(document.activeElement?.id).toBe('acc-view-ext-agent-channels-section');
    } finally {
      width.mockRestore();
    }
  });

  it('morphs dynamically across count changes: compensates vertical shift on frame 0, fades added/removed ticks, reclaims ghosts on reversal, and snaps under reduced motion', () => {
    const phys = createTickPhysics();
    // Initial settle at 3 stops.
    let frame = phys.step(0, 3, 2, -1, null, true);
    expect(frame.shiftY).toBe(0);
    expect(frame.ghosts).toHaveLength(0);
    expect(frame.ticks[2]!.opacity).toBe(1);

    // Grow 3 -> 7: shiftY compensates +24px so top 3 ticks stay anchored with 0px jump; new ticks start at opacity 0.
    frame = phys.step(0, 7, 2, -1, null, false);
    expect(frame.shiftY).toBe(24);
    expect(frame.ticks[2]!.opacity).toBe(1);
    expect(frame.ticks[3]!.opacity).toBe(0);
    expect(frame.ticks[3]!.width).toBeLessThan(TICK_REST_WIDTH);
    expect(frame.moving).toBe(true);

    // Step smoothly to rest.
    for (let i = 0; i < 40 && frame.moving; i++) {
      frame = phys.step(16, 7, 2, -1, null, false);
    }
    expect(frame.moving).toBe(false);
    expect(frame.shiftY).toBe(0);
    expect(frame.ticks[6]!.width).toBe(TICK_REST_WIDTH);
    expect(frame.ticks[6]!.opacity).toBeCloseTo(0.2, 2);

    // Shrink 7 -> 3: shiftY compensates -24px and departing indices 3..6 enter ghosts at live opacity.
    frame = phys.step(0, 3, 2, -1, null, false);
    expect(frame.shiftY).toBe(-24);
    expect(frame.ghosts.map((g) => g.index)).toEqual([3, 4, 5, 6]);
    expect(frame.ghosts[0]!.opacity).toBeGreaterThan(0.15);

    // Mid-flight reversal back to 7 while ghosts are still fading: reclaims live ghosts with 0 leftover ghosts.
    frame = phys.step(32, 3, 2, -1, null, false);
    const ghostOpacityMidFlight = frame.ghosts[0]!.opacity;
    expect(ghostOpacityMidFlight).toBeGreaterThan(0.01);
    expect(ghostOpacityMidFlight).toBeLessThan(0.2);

    const reversed = phys.step(0, 7, 2, -1, null, false);
    expect(reversed.ghosts).toHaveLength(0);
    expect(reversed.ticks[3]!.opacity).toBeCloseTo(ghostOpacityMidFlight, 4);

    // Reduced motion snaps immediately with zero shift and zero ghosts.
    const snapped = phys.step(0, 3, 0, -1, null, true);
    expect(snapped.shiftY).toBe(0);
    expect(snapped.ghosts).toHaveLength(0);
    expect(snapped.moving).toBe(false);
  });

  it('keeps the single hosted rail and retained tick buttons continuously mounted across view switches inside HomeTickRailHost', async () => {
    const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1600);
    const extName = 'Agent Channels';
    const fixedEmpty: readonly string[] = [];
    const viewA = [{ id: 'acc-home-group-agents', label: ACC_PICK_AGENTS }];
    const viewB = [
      { id: 'acc-home-group-agents', label: ACC_PICK_AGENTS },
      { id: 'acc-home-group-cost', label: ACC_GROUP_COST },
    ];
    const viewC = [{ id: 'acc-view-ext-channels-section', label: extName }];
    try {
      const HostDemo: React.FC<{ tab: 'a' | 'b' | 'c' }> = ({ tab }) => (
        <div>
          <div data-acc-zoom-scroller="">
            <div data-home-global-modules="">
              <section id="acc-home-kpis" aria-labelledby="acc-home-kpis-title">
                <h2 id="acc-home-kpis-title">{ACC_KM_TITLE}</h2>
              </section>
              <section id="acc-home-attention" aria-labelledby="acc-home-attention-title">
                <h2 id="acc-home-attention-title">{ACC_HOME_ATTENTION_TITLE}</h2>
              </section>
            </div>
            <HomeTickRailHost>
              {tab === 'a' && (
                <div key="a">
                  <div data-home-group-stack="">
                    <section id="acc-home-group-agents" data-home-group="agents" aria-labelledby="t-agents">
                      <h2 id="t-agents">{ACC_PICK_AGENTS}</h2>
                    </section>
                  </div>
                  <HomeTickRail fixed={fixedEmpty} planned={viewA} />
                </div>
              )}
              {tab === 'b' && (
                <div key="b">
                  <div data-home-group-stack="">
                    <section id="acc-home-group-agents" data-home-group="agents" aria-labelledby="t-agents">
                      <h2 id="t-agents">{ACC_PICK_AGENTS}</h2>
                    </section>
                    <section id="acc-home-group-cost" data-home-group="cost" aria-labelledby="t-cost">
                      <h2 id="t-cost">{ACC_GROUP_COST}</h2>
                    </section>
                  </div>
                  <HomeTickRail fixed={fixedEmpty} planned={viewB} />
                </div>
              )}
              {tab === 'c' && (
                <div key="c">
                  <section id="acc-view-ext-channels-section" data-home-rail-section={extName} aria-label={extName} />
                  <HomeTickRail fixed={fixedEmpty} planned={viewC} />
                </div>
              )}
            </HomeTickRailHost>
          </div>
        </div>
      );

      const { container, rerender } = render(<HostDemo tab="a" />);
      const labels = () =>
        [...container.querySelectorAll('[data-home-rail-tick]')].map((el) => el.getAttribute('aria-label'));

      await waitFor(() => expect(labels()).toEqual([ACC_KM_TITLE, ACC_HOME_ATTENTION_TITLE, ACC_PICK_AGENTS]));
      const railNode = container.querySelector('[data-home-rail]');
      const tick0 = container.querySelector('[data-home-rail-tick="0"]');
      const tick1 = container.querySelector('[data-home-rail-tick="1"]');
      const tick2 = container.querySelector('[data-home-rail-tick="2"]');
      expect(railNode).toBeTruthy();

      // Switch to 4-stop view B: same <nav> and retained tick 0..2 DOM nodes stay mounted (no flicker).
      rerender(<HostDemo tab="b" />);
      await waitFor(() =>
        expect(labels()).toEqual([ACC_KM_TITLE, ACC_HOME_ATTENTION_TITLE, ACC_PICK_AGENTS, ACC_GROUP_COST]),
      );
      expect(container.querySelector('[data-home-rail]')).toBe(railNode);
      expect(container.querySelector('[data-home-rail-tick="0"]')).toBe(tick0);
      expect(container.querySelector('[data-home-rail-tick="1"]')).toBe(tick1);
      expect(container.querySelector('[data-home-rail-tick="2"]')).toBe(tick2);

      // Switch to 3-stop pinned extension view C: still the exact same <nav> and tick 0..2 DOM nodes.
      rerender(<HostDemo tab="c" />);
      await waitFor(() => expect(labels()).toEqual([ACC_KM_TITLE, ACC_HOME_ATTENTION_TITLE, extName]));
      expect(container.querySelector('[data-home-rail]')).toBe(railNode);
      expect(container.querySelector('[data-home-rail-tick="0"]')).toBe(tick0);
      expect(container.querySelector('[data-home-rail-tick="1"]')).toBe(tick1);
      expect(container.querySelector('[data-home-rail-tick="2"]')).toBe(tick2);
    } finally {
      width.mockRestore();
    }
  });

  it('keeps the hosted rail mounted after a tab switch under React.StrictMode past the unregister hold window', async () => {
    const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1600);
    const fixedEmpty: readonly string[] = [];
    const viewA = [{ id: 'acc-home-group-agents', label: ACC_PICK_AGENTS }];
    const viewB = [
      { id: 'acc-home-group-agents', label: ACC_PICK_AGENTS },
      { id: 'acc-home-group-cost', label: ACC_GROUP_COST },
    ];
    try {
      const HostDemo: React.FC<{ tab: 'a' | 'b' }> = ({ tab }) => (
        <React.StrictMode>
          <div>
            <div data-acc-zoom-scroller="">
              <div data-home-global-modules="">
                <section id="acc-home-kpis" aria-labelledby="acc-home-kpis-title">
                  <h2 id="acc-home-kpis-title">{ACC_KM_TITLE}</h2>
                </section>
                <section id="acc-home-attention" aria-labelledby="acc-home-attention-title">
                  <h2 id="acc-home-attention-title">{ACC_HOME_ATTENTION_TITLE}</h2>
                </section>
              </div>
              <HomeTickRailHost>
                {tab === 'a' ? (
                  <div key="a">
                    <div data-home-group-stack="">
                      <section id="acc-home-group-agents" data-home-group="agents" aria-labelledby="t-agents">
                        <h2 id="t-agents">{ACC_PICK_AGENTS}</h2>
                      </section>
                    </div>
                    <HomeTickRail fixed={fixedEmpty} planned={viewA} />
                  </div>
                ) : (
                  <div key="b">
                    <div data-home-group-stack="">
                      <section id="acc-home-group-agents" data-home-group="agents" aria-labelledby="t-agents">
                        <h2 id="t-agents">{ACC_PICK_AGENTS}</h2>
                      </section>
                      <section id="acc-home-group-cost" data-home-group="cost" aria-labelledby="t-cost">
                        <h2 id="t-cost">{ACC_GROUP_COST}</h2>
                      </section>
                    </div>
                    <HomeTickRail fixed={fixedEmpty} planned={viewB} />
                  </div>
                )}
              </HomeTickRailHost>
            </div>
          </div>
        </React.StrictMode>
      );

      const { container, rerender } = render(<HostDemo tab="a" />);
      const labels = () =>
        [...container.querySelectorAll('[data-home-rail-tick]')].map((el) => el.getAttribute('aria-label'));

      await waitFor(() => expect(labels()).toEqual([ACC_KM_TITLE, ACC_HOME_ATTENTION_TITLE, ACC_PICK_AGENTS]));
      rerender(<HostDemo tab="b" />);
      await waitFor(() =>
        expect(labels()).toEqual([ACC_KM_TITLE, ACC_HOME_ATTENTION_TITLE, ACC_PICK_AGENTS, ACC_GROUP_COST]),
      );
      await new Promise((r) => setTimeout(r, 320));
      expect(container.querySelector('[data-home-rail]')).toBeTruthy();
      expect(labels()).toEqual([ACC_KM_TITLE, ACC_HOME_ATTENTION_TITLE, ACC_PICK_AGENTS, ACC_GROUP_COST]);
    } finally {
      width.mockRestore();
    }
  });

  it('clears focused and hovered tick indices when a morph shrinks past them so returning never reopens a stale tooltip', async () => {
    const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1600);
    const fixedEmpty: readonly string[] = [];
    const viewA = [{ id: 'acc-home-group-agents', label: ACC_PICK_AGENTS }];
    const viewB = [
      { id: 'acc-home-group-agents', label: ACC_PICK_AGENTS },
      { id: 'acc-home-group-cost', label: ACC_GROUP_COST },
    ];
    try {
      const HostDemo: React.FC<{ tab: 'a' | 'b' }> = ({ tab }) => (
        <div>
          <div data-acc-zoom-scroller="">
            <div data-home-global-modules="">
              <section id="acc-home-kpis" aria-labelledby="acc-home-kpis-title">
                <h2 id="acc-home-kpis-title">{ACC_KM_TITLE}</h2>
              </section>
              <section id="acc-home-attention" aria-labelledby="acc-home-attention-title">
                <h2 id="acc-home-attention-title">{ACC_HOME_ATTENTION_TITLE}</h2>
              </section>
            </div>
            <HomeTickRailHost>
              {tab === 'a' ? (
                <div key="a">
                  <div data-home-group-stack="">
                    <section id="acc-home-group-agents" data-home-group="agents" aria-labelledby="t-agents">
                      <h2 id="t-agents">{ACC_PICK_AGENTS}</h2>
                    </section>
                  </div>
                  <HomeTickRail fixed={fixedEmpty} planned={viewA} />
                </div>
              ) : (
                <div key="b">
                  <div data-home-group-stack="">
                    <section id="acc-home-group-agents" data-home-group="agents" aria-labelledby="t-agents">
                      <h2 id="t-agents">{ACC_PICK_AGENTS}</h2>
                    </section>
                    <section id="acc-home-group-cost" data-home-group="cost" aria-labelledby="t-cost">
                      <h2 id="t-cost">{ACC_GROUP_COST}</h2>
                    </section>
                  </div>
                  <HomeTickRail fixed={fixedEmpty} planned={viewB} />
                </div>
              )}
            </HomeTickRailHost>
          </div>
        </div>
      );

      const { container, rerender } = render(<HostDemo tab="b" />);
      await waitFor(() => expect(container.querySelectorAll('[data-home-rail-tick]')).toHaveLength(4));

      // Keyboard-focus tick 3 (Cost) so its tooltip opens.
      const tick3 = container.querySelector<HTMLButtonElement>('[data-home-rail-tick="3"]')!;
      fireEvent.focus(tick3);
      expect(container.querySelector('[data-home-rail-label]')?.textContent).toBe(ACC_GROUP_COST);

      // Shrink to 3-stop view A: tick 3 unmounts without firing blur.
      rerender(<HostDemo tab="a" />);
      await waitFor(() => expect(container.querySelectorAll('[data-home-rail-tick]')).toHaveLength(3));
      expect(container.querySelector('[data-home-rail-label]')).toBeNull();

      // Return to 4-stop view B: stale focus must not reopen tick 3's tooltip or active state.
      rerender(<HostDemo tab="b" />);
      await waitFor(() => expect(container.querySelectorAll('[data-home-rail-tick]')).toHaveLength(4));
      expect(container.querySelector('[data-home-rail-label]')).toBeNull();
      expect(container.querySelector('[data-home-rail-tick="3"]')?.getAttribute('data-active')).toBeNull();

      // Same for pointer hover on tick 3 before a shrink without pointerleave.
      const tick3Again = container.querySelector<HTMLButtonElement>('[data-home-rail-tick="3"]')!;
      fireEvent.pointerEnter(tick3Again, { pointerType: 'mouse' });
      expect(container.querySelector('[data-home-rail-label]')?.textContent).toBe(ACC_GROUP_COST);

      rerender(<HostDemo tab="a" />);
      await waitFor(() => expect(container.querySelectorAll('[data-home-rail-tick]')).toHaveLength(3));
      expect(container.querySelector('[data-home-rail-label]')).toBeNull();

      rerender(<HostDemo tab="b" />);
      await waitFor(() => expect(container.querySelectorAll('[data-home-rail-tick]')).toHaveLength(4));
      expect(container.querySelector('[data-home-rail-label]')).toBeNull();
      expect(container.querySelector('[data-home-rail-tick="3"]')?.getAttribute('data-active')).toBeNull();
    } finally {
      width.mockRestore();
    }
  });
});

describe('homeDetails & HomeFactTable', () => {
  it('resolves all 23 detail routes, aliases, group-page identity, and href queries', () => {
    expect(HOME_DETAILS).toHaveLength(23);
    expect(homeDetailOf('inventory.agents')).toBeNull();
    // The extensions' tokens card opens its own breakdown, never the trace-series Tokens view.
    expect(homeDetailOf('kpis.ext-tokens')?.id).toBe('ext-tokens');
    expect(homeDetailOf('kpis.ext-tokens')?.title).toBe('Tokens, 7 days');
    expect(homeDetailOf('agents.all')).toBeNull();
    expect(homeDetailOf('kpis.active')?.group).toBe('kpis');
    expect(homeDetailOf('inventory.projects')?.id).toBe('projects');
    expect(homeDetailOf('cost.spend')?.id).toBe('spend');
    expect(homeDetailOf('issues.firing')?.id).toBe('firing');
    expect(homeDetailIsGroupPage(homeDetailOf('issues.all')!)).toBe(true);
    expect(homeDetailIsGroupPage(homeDetailOf('issues.firing')!)).toBe(false);
    expect(homeDetailIsGroupPage(homeDetailOf('cost.limits')!)).toBe(false);
    expect(homeDetailHref('inventory.evals', { search: 'foo' })).toBe(
      '/fleet-detail/inventory/evals?search=foo',
    );
  });

  it('HomeFactTable shows a status, not its empty text, while loading', () => {
    const table = (loading: boolean) => (
      <MemoryRouter>
        <HomeFactTable
          id="acc-test-load"
          label={ACC_GROUP_INVENTORY}
          columns={COLS}
          rows={[]}
          rowKey={(r: Row) => r.id}
          initialSort={null}
          empty="Nothing here"
          loading={loading}
        />
      </MemoryRouter>
    );
    const { rerender } = render(table(true));
    expect(screen.queryByText('Nothing here')).toBeNull();
    expect(screen.getByRole('status')).toBeTruthy();
    rerender(table(false));
    expect(screen.getByText('Nothing here')).toBeTruthy();
  });

  it('caps HomeFactTable to 5 rows inside HomeDigest with detail link and supports row open click', () => {
    const rows: Row[] = Array.from({ length: 7 }, (_, i) => ({ id: `r${i}`, name: `agent_${i}`, count: i }));
    const onOpen = vi.fn();

    render(
      <MemoryRouter>
        <HomeDigest>
          <HomeFactTable
            id="acc-test-fact"
            label={ACC_GROUP_INVENTORY}
            columns={COLS}
            rows={rows}
            rowKey={(r) => r.id}
            initialSort={{ key: 'name', descending: false }}
            open={{ label: (r) => r.name, onOpen }}
            empty={ACC_NO_PROD}
            detail={{ view: 'inventory.evals', label: (n) => `All ${n}` }}
          />
        </HomeDigest>
      </MemoryRouter>,
    );

    const trs = document.querySelectorAll('#acc-test-fact-table tbody tr');
    expect(trs).toHaveLength(5);
    expect(screen.getByText('All 7').getAttribute('href')).toContain(
      '/fleet-detail/inventory/evals',
    );
    fireEvent.click(trs[0]);
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('caps HomeFactTable DOM rows at MANAGER_PAGE_SIZE even on initial render of large tables', () => {
    const rows: Row[] = Array.from({ length: MANAGER_PAGE_SIZE + 70 }, (_, i) => ({
      id: `r${i}`,
      name: `agent_${i}`,
      count: i,
    }));

    render(
      <MemoryRouter>
        <HomeFactTable
          id="acc-test-capped"
          label={ACC_GROUP_INVENTORY}
          columns={COLS}
          rows={rows}
          rowKey={(r) => r.id}
          initialSort={{ key: 'name', descending: false }}
          empty={ACC_NO_PROD}
        />
      </MemoryRouter>,
    );

    expect(document.querySelectorAll('#acc-test-capped-table tbody tr')).toHaveLength(MANAGER_PAGE_SIZE);
  });
});

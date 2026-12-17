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

// The cell is a 16px mini flywheel of the Overview's four stages in
// the ring's paints (lit current, soft finished, the rest and a skipped Evaluate on the track) and the stage's name in ink,
// never a second reading of the rows and never an action; an agent an extension serves shows a dash and a pending
// lifecycle claims no stage. The 320px AccHoverFloat card holds the Overview's ring at its medium size, each stage's line
// in the Overview's words and the Overview's own next best action, opens on pointer rest and row/trigger keyboard focus,
// and follows the hover card anatomy.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { createFakeFleetHubClient } from '../../../../hub/testing/createFakeHubClient.ts';
import type { AgentRow } from '../../../../hub/types.ts';
import { agentLifecycleOf, overviewFactsOf, type AgentLifecycle } from '../../../../platform/fleet/agentOverviewModel.ts';
import { RING_PAINT } from '../../../../features/agent/overview/ring/ringPaint.ts';
import { expectHoverAnatomy } from '../../calm/__tests__/hoverAnatomy.ts';
import { resetAccHoverForTests } from '../../calm/hover.ts';
import { LifecycleMini, LIFECYCLE_TRACK_PAINT, MINI_RING } from '../../../../features/agent/overview/lifecycle/LifecycleMini.tsx';
import { LIFECYCLE_TRACKS_PENDING, lifecycleMiniName, lifecycleTracksOf } from '../../../../features/agent/overview/lifecycle/lifecycleMini.ts';
import {
  ACC_LIFECYCLE_MINI_UNTRACKED,
  ACC_OVERVIEW_NBA_CREATE_DATASET,
  ACC_OVERVIEW_STAGE_AHEAD,
  ACC_OVERVIEW_STAGE_CURRENT,
  ACC_OVERVIEW_STAGE_DONE,
  accMiniTitle,
} from '../../../../copy.ts';

import { PlatformQueryProvider, type HubClient } from '../../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
const NOW = Date.UTC(2026, 10, 17, 20);
const hub = createFakeFleetHubClient({ scenario: 'growing', owned: '24', now: NOW });

beforeEach(() => {
  resetAccHoverForTests();
  testHubClient = hub;
});
afterEach(() => {
  cleanup();
  testHubClient = undefined;
});

/** An agent's lifecycle as the agents table reads it: its rows and its fleet summary entry, through the Overview's model. */
async function lifecycleOf(agent: string): Promise<{ rows: AgentRow[]; lifecycle: AgentLifecycle | null }> {
  const rows = (await hub.listAgents()).rows.filter((r) => r.agent === agent);
  const doc = (await hub.summarizeEvalRuns([agent])).agents.find((d) => d.agent === agent);
  return { rows, lifecycle: agentLifecycleOf(overviewFactsOf(agent, rows, doc)) };
}

const frame = (ui: React.ReactElement) => (
  <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter>
      <ThemeProvider>{ui}</ThemeProvider>
    </MemoryRouter>
  </PlatformQueryProvider>
);
const draw = (ui: React.ReactElement) => render(frame(ui));

describe('lifecycleMini model', () => {
  it('reads the Overview stages: finished behind the current one, the current one, the rest not reached', async () => {
    const { lifecycle } = await lifecycleOf('support_agent');
    expect(lifecycle).not.toBeNull();
    expect(lifecycleTracksOf(lifecycle!).map((t) => [t.stage, t.state, t.status])).toEqual([
      ['Build', 'done', ACC_OVERVIEW_STAGE_DONE],
      ['Evaluate', 'current', ACC_OVERVIEW_STAGE_CURRENT],
      ['Ship', 'open', ACC_OVERVIEW_STAGE_AHEAD],
      ['Operate', 'open', ACC_OVERVIEW_STAGE_AHEAD],
    ]);
    expect(lifecycleMiniName(lifecycle!)).toBe('Lifecycle: in the Evaluate stage, 1 of 4 finished');
    expect(LIFECYCLE_TRACKS_PENDING.every((t) => t.state === 'open')).toBe(true);
  });
});

describe('AccLifecycleMini ([table stage], [lifecycle one owner])', () => {
  it("draws a 16px mini flywheel in the Overview ring's paints, then the stage's name in ink, and no action", async () => {
    expect(LIFECYCLE_TRACK_PAINT).toEqual({ done: RING_PAINT.soft, current: RING_PAINT.lit, open: RING_PAINT.hollow, skipped: RING_PAINT.hollow });

    const { lifecycle } = await lifecycleOf('order_workflow');
    const { container } = draw(<LifecycleMini app="order_workflow" lifecycle={lifecycle} />);
    const svg = container.querySelector<SVGSVGElement>('[data-lifecycle-mini-track] svg')!;
    expect(svg.getAttribute('width')).toBe(String(MINI_RING.box));
    const segments = [...container.querySelectorAll('[data-lifecycle-mini-track] [data-stage]')];
    expect(segments.map((d) => `${d.getAttribute('data-stage')}:${d.getAttribute('data-stage-state')}`)).toEqual([
      'Build:done',
      'Evaluate:done',
      'Ship:current',
      'Operate:open',
    ]);
    expect(segments.map((d) => d.getAttribute('stroke'))).toEqual([RING_PAINT.soft, RING_PAINT.soft, RING_PAINT.lit, RING_PAINT.hollow]);
    // Clockwise from 12 o'clock, as the ring draws them: Build starts half a cut past the top, on the band's middle.
    const r = MINI_RING.outer - MINI_RING.band / 2;
    const a = ((MINI_RING.cut / 2) * Math.PI) / 180;
    const c = MINI_RING.box / 2;
    expect(segments[0].getAttribute('d')!.startsWith(`M${(c + r * Math.sin(a)).toFixed(3)} ${(c - r * Math.cos(a)).toFixed(3)}A`)).toBe(true);

    const stage = container.querySelector<HTMLElement>('[data-lifecycle-mini-stage]')!;
    expect(stage.textContent).toBe('Ship');
    expect(stage.className).toContain('text-ui-on-surface');
    expect(stage.className).not.toMatch(/on-surface-variant/);
    expect(container.querySelector('button, a')).toBeNull();
  });

  it('leaves a skipped Evaluate on the track between finished stages', async () => {
    let skipped: { agent: string; lifecycle: AgentLifecycle } | null = null;
    for (const agent of new Set((await hub.listAgents()).rows.map((row) => row.agent))) {
      const { lifecycle } = await lifecycleOf(agent);
      if (lifecycle && lifecycle.skipped.includes('Evaluate') && lifecycle.stages[2]?.state === 'done') skipped = { agent, lifecycle };
      if (skipped) break;
    }
    expect(skipped, 'a sample agent deployed with no eval run').not.toBeNull();
    const { container } = draw(<LifecycleMini app={skipped!.agent} lifecycle={skipped!.lifecycle} />);
    const evaluate = container.querySelector('[data-lifecycle-mini-track] [data-stage="Evaluate"]')!;
    expect(evaluate.getAttribute('data-stage-state')).toBe('skipped');
    expect(evaluate.getAttribute('stroke')).toBe(RING_PAINT.hollow);
    expect(container.querySelector('[data-lifecycle-mini-track] [data-stage="Ship"]')!.getAttribute('stroke')).toBe(RING_PAINT.soft);
  });

  it('shows a dash for an agent whose Overview draws no lifecycle, and claims no stage while it loads', () => {
    const { container, rerender } = draw(<LifecycleMini app="promo-triage" lifecycle={null} />);
    expect(screen.getByRole('img', { name: ACC_LIFECYCLE_MINI_UNTRACKED })).toBeTruthy();
    expect(container.querySelector('[data-lifecycle-mini-track]')).toBeNull();
    rerender(frame(<LifecycleMini app="tax_estimator" lifecycle={undefined} />));
    const pending = container.querySelector<HTMLElement>('[data-lifecycle-mini="pending"]')!;
    expect(pending.getAttribute('aria-busy')).toBe('true');
    expect([...pending.querySelectorAll('[data-stage]')].map((d) => d.getAttribute('data-stage-state'))).toEqual(['open', 'open', 'open', 'open']);
    expect(pending.querySelector('[data-lifecycle-mini-stage]')).toBeNull();
    fireEvent.pointerEnter(pending, { pointerType: 'mouse' });
    expect(document.querySelector('[data-lifecycle-mini-card]')).toBeNull();
  });

  it('opens a 320px card with the Overview ring, its stage words and its next best action, and passes expectHoverAnatomy', async () => {
    const { lifecycle } = await lifecycleOf('support_agent');
    draw(<LifecycleMini app="support_agent" lifecycle={lifecycle} />);
    const trigger = document.querySelector<HTMLElement>('[data-lifecycle-mini="row"]')!;
    expect(trigger.getAttribute('aria-label')).toBe('Lifecycle: in the Evaluate stage, 1 of 4 finished');
    fireEvent.pointerEnter(trigger, { pointerType: 'mouse' });

    const card = document.querySelector<HTMLElement>('[data-lifecycle-mini-card]')!;
    expect(card.style.width).toBe('320px');
    expect(card.querySelector('[data-hover-title]')?.textContent).toBe(accMiniTitle('Evaluate'));
    expect(card.querySelector('[data-hover-status]')).toBeNull();
    const ring = card.querySelector<HTMLElement>('[data-lifecycle-ring]')!;
    expect(ring.getAttribute('data-ring-size')).toBe('medium');
    expect(ring.style.width).toBe('112px');
    expect([...card.querySelectorAll('[data-mini-card-stage]')].map((r) => r.textContent)).toEqual([
      `Build${ACC_OVERVIEW_STAGE_DONE}`,
      `Evaluate${ACC_OVERVIEW_STAGE_CURRENT}`,
      `Ship${ACC_OVERVIEW_STAGE_AHEAD}`,
      `Operate${ACC_OVERVIEW_STAGE_AHEAD}`,
    ]);
    const row = card.querySelector<HTMLElement>('[data-mini-card-ring]')!.parentElement!;
    expect(row.parentElement!.hasAttribute('data-hover-body')).toBe(true);
    expect(row.style.paddingBlock).toBe('8px');
    expect(row.style.gap).toBe('24px');
    // The Overview's own next best action (no dataset yet, so a first one), as its page's button words it.
    await waitFor(() => expect(card.querySelector('[data-mini-card-next]')?.textContent).toContain(ACC_OVERVIEW_NBA_CREATE_DATASET));
    expect(card.querySelector('[data-hover-primary]')).toBeTruthy();
    expectHoverAnatomy(card);

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(document.querySelector('[data-lifecycle-mini-card]')).toBeNull();
  });

  it('opens on focus-visible of the trigger and on focus-visible of a hosting table row', async () => {
    const { lifecycle } = await lifecycleOf('billing_assistant');
    const rowLabel = 'Row wrapper';
    draw(
      <div data-acc-table-row="" tabIndex={0} aria-label={rowLabel}>
        <LifecycleMini app="billing_assistant" lifecycle={lifecycle} />
      </div>,
    );
    const row = document.querySelector<HTMLElement>('[data-acc-table-row]')!;
    const spy = vi.spyOn(row, 'matches').mockImplementation((sel) => sel === ':focus-visible');
    fireEvent.focusIn(row);
    expect(document.querySelector('[data-lifecycle-mini-card]')).toBeTruthy();
    spy.mockRestore();
  });
});

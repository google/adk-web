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

// Guards the Fleet map: one ungrouped grid on `ACC_TEXT_INSET`, lightest-to-darkest
// ordering, squares and columns from `fitMapSquares`, 2D keyboard stepping, direct-to-Fix click on red squares,
// `AccHoverHeader`/`AccHoverBody`/`AccHoverFoot` anatomy with the name alone and two actions (the gray primary, then
// the owner email), and empty state.
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { createFakeHubClient } from '../../../../hub/testing/index.ts';
import type { AgentRow } from '../../../../hub/types.ts';
import { remoteEvalFact } from '../../../../platform/fleet/fleetModel.ts';
import { ACC_TEXT_INSET } from '../../../../ui/shared/calm/calm.ts';
import { expectHoverAnatomy } from '../../../../ui/shared/calm/__tests__/hoverAnatomy.ts';
import { ACC_O24_FLEET_MAP_LABEL, ACC_MAP_EMPTY, ADK_FLEET_MAP_TITLE } from '../../../../copy.ts';
import { FleetMap, safeGmailDraftUrl, safeOwnerEmails } from '../FleetMap.tsx';
import { MAP_TONES, fitMapSquares, fleetMapOrder, squareLabel, type MapTone } from '../../../../platform/fleet/fleetMapModel.ts';

import { PlatformQueryProvider, type HubClient } from '../../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
const lc = (stage: 'Build' | 'Evaluate' | 'Ship' | 'Operate') => ({
  stage,
  gates: [],
  blockers: [],
  next_action: null,
  loop: { closes: { done: false }, lap: 0 },
});

const baseRow = (agent: string, over: Partial<AgentRow> = {}): AgentRow => ({
  agent,
  target: 'cloud_run',
  env: 'prod',
  where: 'proj / us-central1',
  state: 'serving',
  state_kind: 'serving',
  you_can: ['view', 'chat'],
  stage: 'Prod',
  lifecycle: lc('Operate'),
  details: [{ label: 'Owner', value: 'ana@example.com' }],
  ...over,
});

const TEST_ROWS: AgentRow[] = [
  baseRow('crit_deploy', { state: 'failed', state_kind: 'failed', lifecycle: lc('Ship') }),
  baseRow('warn_latency', { attention: 'Latency spike', lifecycle: lc('Operate') }),
  baseRow('full_eval', { state: 'serving', lifecycle: lc('Operate') }),
  baseRow('half_deploy', { state: 'serving', lifecycle: lc('Operate') }),
  baseRow('start_local', { target: 'local', env: undefined, state: 'linked', state_kind: 'local', stage: 'Build', lifecycle: lc('Build') }),
  baseRow('shadow_bot', {
    state: 'unlisted',
    state_kind: 'unlisted',
    env: undefined,
    lifecycle: undefined,
    details: undefined,
    url: 'projects/proj/locations/us-central1/services/shadow_bot',
  }),
];

const EVALS = {
  full_eval: remoteEvalFact({ remoteEvalPassRate: 0.94, remoteEval: { dataset: 'smoke', cases: 20 } }),
};

const Where: React.FC = () => {
  const loc = useLocation();
  return <output data-testid="where">{`${loc.pathname}${loc.search}`}</output>;
};

const renderMap = (rows: AgentRow[] = TEST_ROWS) => {
  const base = createFakeHubClient({ transport: 'http' });
  testHubClient = {
    ...base,
    listAgents: async () => ({ schema: 'agents-list/v1', rows }),
  };
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <ThemeProvider>
      <PlatformQueryProvider client={testHubClient} queryClient={qc}>
        <MemoryRouter initialEntries={['/fleet']}>
          <FleetMap evals={EVALS} />
          <Where />
        </MemoryRouter>
      </PlatformQueryProvider>
    </ThemeProvider>,
  );
};

afterEach(() => {
  cleanup();
  window.sessionStorage.clear();
  testHubClient = undefined;
});

const squares = () =>
  [...document.querySelectorAll<HTMLButtonElement>('#acc-home-fleet-body [data-fleet-item], #acc-home-fleet-body [data-shadow-item]')];
const toneOfSquare = (b: Element) => b.querySelector('[data-map-tone]')!.getAttribute('data-map-tone') as MapTone;
const whereText = () => document.querySelector('[data-testid="where"]')!.textContent ?? '';

const expectNoContainer = (root: Element) => {
  expect(root.hasAttribute('data-section-card')).toBe(false);
  expect(root.closest('[data-section-card]')).toBeNull();
  expect(root.querySelector('[data-section-card]')).toBeNull();
  const classes = root.className.split(/\s+/);
  expect(classes).toContain(ACC_TEXT_INSET);
  expect(classes.filter((c) => /^(bg-|ring|rounded|shadow|border|p-\d|py-|pt-|pb-)/.test(c))).toEqual([]);
};

describe('AdkFleetMap C4', () => {
  it('renders one ungrouped grid on ACC_TEXT_INSET with lightest-to-darkest squares including shadow tiles by default and no toggle', async () => {
    renderMap();
    await waitFor(() => expect(squares()).toHaveLength(TEST_ROWS.length));

    expect(screen.getByRole('heading', { level: 2, name: ADK_FLEET_MAP_TITLE })).toBeTruthy();
    const root = document.getElementById('acc-home-fleet-body')!;
    expect(root.hasAttribute('data-fleet-map')).toBe(true);
    expectNoContainer(root);
    expect(document.querySelector('[role="radiogroup"]')).toBeNull();
    expect(document.querySelectorAll('[data-unregistered-toggle]')).toHaveLength(0);
    expect(document.querySelectorAll('[data-column], [data-env-block], [data-stage-card]')).toHaveLength(0);

    const grid = screen.getByRole('group', { name: ACC_O24_FLEET_MAP_LABEL });
    expect(grid.hasAttribute('data-fleet-squares')).toBe(true);
    const order = fleetMapOrder(TEST_ROWS, { evals: EVALS });
    expect(MAP_TONES).toEqual(['build', 'evaluate', 'ship', 'operate', 'unlisted']);
    expect(squares().map((b) => b.dataset.agentId)).toEqual(order.map((e) => e.id));
    expect(squares().map(toneOfSquare)).toEqual(order.map((e) => e.tone));
    // Stage blues only (no reds): an agent with an issue keeps its stage's tone; the shadow agent closes on the track.
    expect(order.map((e) => e.tone)).toEqual(['build', 'ship', 'operate', 'operate', 'operate', 'unlisted']);
    expect(document.querySelectorAll('[data-shadow-item]')).toHaveLength(1);
    expect(squares()[0].getAttribute('aria-label')).toBe(squareLabel(order[0]));
  });

  it('supports 2D roving keyboard navigation and polite aria-live announcements', async () => {
    const many = Array.from({ length: 120 }, (_, i) => baseRow(`agent_${String(i).padStart(3, '0')}`));
    renderMap(many);
    await waitFor(() => expect(squares()).toHaveLength(120));
    const sq = squares();
    expect(sq.filter((b) => b.tabIndex === 0)).toEqual([sq[0]]);
    act(() => sq[0].focus());
    fireEvent.keyDown(sq[0], { key: 'ArrowRight' });
    expect(document.activeElement).toBe(sq[1]);
    expect(sq[1].tabIndex).toBe(0);
    expect(sq[0].tabIndex).toBe(-1);

    // 120 agents: two rows of 60 across the content, so a row down is 60 squares on (jsdom lays nothing out: the fit
    // reads 1144px).
    const per = fitMapSquares(sq.length, 1144).cols;
    expect(per).toBe(60);
    fireEvent.keyDown(sq[1], { key: 'ArrowDown' });
    expect(document.activeElement).toBe(sq[1 + per]);
    fireEvent.keyDown(sq[1 + per], { key: 'ArrowUp' });
    expect(document.activeElement).toBe(sq[1]);
    fireEvent.keyDown(sq[1], { key: 'End' });
    expect(document.activeElement).toBe(sq[sq.length - 1]);
    fireEvent.keyDown(sq[sq.length - 1], { key: 'Home' });
    expect(document.activeElement).toBe(sq[0]);
    expect(document.querySelector('#acc-home-fleet-body [aria-live="polite"]')!.textContent).toBe(sq[0].getAttribute('aria-label'));
  });

  it('clicks red Fix squares straight to their fix page, healthy squares to overview, and unlisted to hover card with Add CTA', async () => {
    renderMap();
    await waitFor(() => expect(squares()).toHaveLength(TEST_ROWS.length));

    const crit = squares().find((b) => b.dataset.agentId === 'crit_deploy')!;
    fireEvent.click(crit);
    expect(whereText()).toContain('/agents/crit_deploy/deployments');

    const green = squares().find((b) => b.dataset.agentId === 'full_eval')!;
    fireEvent.click(green);
    expect(whereText()).toContain('/agents/full_eval');

    const beforeShadow = whereText();
    const shadow = squares().find((b) => b.hasAttribute('data-shadow-item'))!;
    fireEvent.click(shadow);
    expect(whereText()).toBe(beforeShadow);
    const card = document.querySelector<HTMLElement>('[data-fleet-hovercard]')!;
    expect(card.textContent).toContain('Shadow agent');
    expectHoverAnatomy(card.querySelector<HTMLElement>('[data-fleet-card-body]')!);
    expect(card.querySelectorAll('[data-fleet-cta]')).toHaveLength(1);
    expect(card.querySelector('[data-fleet-cta="register"]')?.textContent).toContain('Add');
  });

  it('opens an anatomy-compliant hover card: the name alone, the gray primary, then Email owners', async () => {
    renderMap();
    await waitFor(() => expect(squares()).toHaveLength(TEST_ROWS.length));
    const hoverCard = (agent: string) => {
      const sq = squares().find((b) => b.dataset.agentId === agent)!;
      act(() => {
        fireEvent.pointerOver(sq.querySelector('[data-map-tone]')!);
      });
      return document.querySelector<HTMLElement>('[data-fleet-hovercard]')!;
    };
    const ctas = (card: HTMLElement) =>
      [...card.querySelectorAll<HTMLButtonElement>('[data-fleet-cta]')].map((b) => [b.dataset.fleetCta, b.hasAttribute('data-hover-primary')]);

    const card = hoverCard('crit_deploy');
    expect(card.getAttribute('role')).toBe('group');
    expectHoverAnatomy(card.querySelector<HTMLElement>('[data-fleet-card-body]')!);
    expect(card.querySelector('[data-map-tone]')).toBeNull();
    expect(card.querySelector('[data-agent-avatar]')).toBeNull();
    // No owner or runtime line under the name.
    expect(card.querySelector('[data-hover-meta]')).toBeNull();
    expect(card.textContent).not.toContain('ana@example.com');
    // An issue's card: Fix on the gray pill, then the owners' email; Open goes (the square's click and Fix reach the agent).
    expect(ctas(card)).toEqual([
      ['error', true],
      ['contact', false],
    ]);

    // A destination is a link (H4 request 6): a real `<a href>` that opens a new tab, never a button that calls window.open.
    const contact = card.querySelector<HTMLAnchorElement>('[data-fleet-cta="contact"]')!;
    expect(contact.tagName).toBe('A');
    expect(contact.textContent).toContain('Email owners');
    expect(contact.getAttribute('aria-label')).toBe('Email owners (opens in new tab)');
    expect(contact.getAttribute('href')).toContain('https://mail.google.com/mail/');
    expect(contact.getAttribute('href')).toContain('ana%40example.com');
    expect(contact.getAttribute('target')).toBe('_blank');
    expect(contact.getAttribute('rel')).toBe('noopener noreferrer');
    expect(card.querySelector('[data-fleet-contact-links]')).toBeNull();

    act(() => {
      fireEvent.click(card.querySelector<HTMLButtonElement>('[data-fleet-cta="error"]')!);
    });
    expect(whereText()).toContain('/agents/crit_deploy/deployments');
  });

  it('gives a healthy agent the gray Open, then Email owners', async () => {
    renderMap();
    await waitFor(() => expect(squares()).toHaveLength(TEST_ROWS.length));
    const sq = squares().find((b) => b.dataset.agentId === 'full_eval')!;
    act(() => {
      fireEvent.pointerOver(sq.querySelector('[data-map-tone]')!);
    });
    const card = document.querySelector<HTMLElement>('[data-fleet-hovercard]')!;
    expectHoverAnatomy(card.querySelector<HTMLElement>('[data-fleet-card-body]')!);
    expect([...card.querySelectorAll<HTMLElement>('[data-fleet-cta]')].map((b) => [b.dataset.fleetCta, b.hasAttribute('data-hover-primary')])).toEqual([
      ['agent', true],
      ['contact', false],
    ]);
    act(() => {
      fireEvent.click(card.querySelector<HTMLButtonElement>('[data-fleet-cta="agent"]')!);
    });
    expect(whereText()).toContain('/agents/full_eval');
  });

  it('renders 2px smoothed square corners with no tone key in the hover card', async () => {
    renderMap();
    await waitFor(() => expect(squares()).toHaveLength(TEST_ROWS.length));
    const marks = () => [...document.querySelectorAll<HTMLElement>('#acc-home-fleet-body [data-fleet-mark]')];
    expect([...new Set(marks().map((m) => m.style.borderRadius))]).toEqual(['calc(2px * var(--acc-corner-extent, 1))']);
  });

  // The page draws what `fitMapSquares` picks, and nothing else sets a size, a gap or a wrap.
  // A small fleet is one row of 20px squares; from 46 agents the rows span the 1144px content on a square sized to the
  // fraction of a px (jsdom lays nothing out: the fit reads 1144px).
  it.each([
    { agents: 6, about: 20, gap: 5, cols: 6, wide: 145, radius: '2px' },
    { agents: 24, about: 20, gap: 5, cols: 24, wide: 595, radius: '2px' },
    { agents: 120, about: 15.13, gap: 4, cols: 60, wide: 1144, radius: '2px' },
    { agents: 360, about: 12.93, gap: 3, cols: 72, wide: 1144, radius: '2px' },
    { agents: 1500, about: 8.61, gap: 2, cols: 108, wide: 1144, radius: '1px' },
  ])('draws $agents agents as $about px squares in rows of $cols, $wide px wide, the grid one column a square', async ({ agents, about, gap, cols, wide, radius }) => {
    renderMap(Array.from({ length: agents }, (_, i) => baseRow(`agent_${String(i).padStart(4, '0')}`)));
    await waitFor(() => expect(squares()).toHaveLength(agents));
    const { size } = fitMapSquares(agents, 1144);
    expect(fitMapSquares(agents, 1144)).toMatchObject({ gap, cols });
    expect(size).toBeCloseTo(about, 2);
    expect(cols * (size + gap) - gap).toBeCloseTo(wide, 6);
    const grid = document.querySelector<HTMLElement>('[data-fleet-squares]')!;
    expect(grid.style.width).toBe(`${cols * (size + gap)}px`);
    expect(grid.style.margin).toBe(`${-gap / 2}px`);
    // One column a square, each one pitch wide: a pitch of a fraction of a px can never wrap a row early.
    expect(grid.className.split(/\s+/)).toContain('grid');
    expect(grid.className).not.toContain('flex');
    expect(grid.style.gridTemplateColumns).toBe(`repeat(${cols}, ${size + gap}px)`);
    expect(grid.dataset.fleetSize).toBe(String(size));
    expect(grid.dataset.fleetCols).toBe(String(cols));
    const cells = squares();
    expect([...new Set(cells.map((c) => `${c.style.width} ${c.style.height}`))]).toEqual([`${size + gap}px ${size + gap}px`]);
    const marks = cells.map((c) => c.querySelector<HTMLElement>('[data-fleet-mark]')!);
    expect([...new Set(marks.map((m) => `${m.style.width} ${m.style.height}`))]).toEqual([`${size}px ${size}px`]);
    expect([...new Set(marks.map((m) => m.style.borderRadius))]).toEqual([`calc(${radius} * var(--acc-corner-extent, 1))`]);
  });

  it('renders empty line when there are no agents', async () => {
    renderMap([]);
    await waitFor(() => expect(screen.getByText(ACC_MAP_EMPTY)).toBeTruthy());
    expect(document.querySelector('[data-fleet-squares]')).toBeNull();
    expectNoContainer(document.getElementById('acc-home-fleet-body')!);
  });

  it('rejects non-email or unsafe owner strings in safeOwnerEmails / safeGmailDraftUrl', () => {
    expect(safeOwnerEmails('javascript:alert(1), ana@example.com, <script>@x')).toEqual(['ana@example.com']);
    expect(safeOwnerEmails('not-an-email')).toEqual([]);
    expect(safeGmailDraftUrl([], 'subj', 'body')).toBeNull();
    const url = safeGmailDraftUrl(['ana@example.com'], 'Subj', 'Body');
    expect(url).toContain('https://mail.google.com/mail/?');
    expect(url).toContain('to=ana%40example.com');
  });
});

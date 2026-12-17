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
 * Guard & behavioral suite for the KPI drill affordance:
 * 1. Metric/section grid cards (`AccStatusCard` `frame="cell"`) never paint `ACC_CARD_STATE_LAYER` or attach a card-wide `onClick`.
 * 2. Reported hero figures (`value !== '–'`) with `link` render `[data-acc-status-link]` + zero-shift `[data-acc-status-arrow]`
 *    (`chevron_right`), while `'–'` unmeasured dashes stay plain non-interactive text.
 * 3. Footer rows (`AccStatusFooterRows` via `to` or `agent`) and footer chart bars (`AccStatusFooterChart` via `point.to`)
 *    each render their own hover affordance and navigate to their own item-specific detail routes, distinct from the hero figure.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { StatusCard, type Status } from '../../../../platform/shared/calm/StatusCard.tsx';
import { resetAccHoverForTests } from '../hover.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CARD_FILE = path.resolve(HERE, '../../../../platform/shared/calm/StatusCard.tsx');

const Where: React.FC = () => {
  const { pathname, search } = useLocation();
  return <output data-testid="where">{`${pathname}${search}`}</output>;
};

const wrap = (node: React.ReactNode, initial = '/fleet') =>
  render(
    <ThemeProvider>
      <MemoryRouter initialEntries={[initial]}>
        <Routes>
          <Route
            path="*"
            element={
              <>
                {node}
                <Where />
              </>
            }
          />
        </Routes>
      </MemoryRouter>
    </ThemeProvider>,
  );

beforeEach(() => {
  resetAccHoverForTests();
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(280);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('[kpi drill affordance]', () => {
  it('source guard: AccStatusCard cell container never applies ACC_CARD_STATE_LAYER or a card-wide onClick', () => {
    const src = fs.readFileSync(CARD_FILE, 'utf8');
    // Only the standalone `acts` `<button>` branch (`!cell`) may use ACC_CARD_STATE_LAYER; the `<div ref={setCard}>` cell branch must not.
    const cellDivBranch = src.slice(src.lastIndexOf(') : ('));
    expect(cellDivBranch).not.toContain('ACC_CARD_STATE_LAYER');
    expect(cellDivBranch).not.toContain('onClick=');
    expect(cellDivBranch).not.toContain('cursor-pointer');
  });

  it('hero figure renders hover right-chevron link and opens its route, while clicking the card container does nothing', () => {
    const onHeroOpen = vi.fn();
    const projectsCard: Status = {
      id: 'acc-g1-projects',
      title: 'Projects',
      value: '36',
      detail: 'in 120 agents',
      link: {
        href: '/fleet-detail/inventory/projects',
        label: 'Open Projects details',
        onOpen: onHeroOpen,
      },
      footerChart: {
        label: 'Projects with the most agents',
        kind: 'bars',
        points: [
          {
            label: 'trailhead-prod',
            value: 14,
            tip: 'trailhead-prod: 14',
            to: { route: '/fleet-detail', query: { view: 'inventory.projects', search: 'trailhead-prod' } },
          },
          {
            label: 'trailhead-stg',
            value: 8,
            tip: 'trailhead-stg: 8',
            to: { route: '/fleet-detail', query: { view: 'inventory.projects', search: 'trailhead-stg' } },
          },
        ],
        caption: '36 projects · up to 14 agents per project',
      },
    };

    wrap(<StatusCard status={projectsCard} frame="cell" />);

    const cardEl = document.getElementById('acc-g1-projects')!;
    expect(cardEl.className).not.toContain('hover:after:bg-ui-state-hover');
    expect(cardEl.className).not.toContain('cursor-pointer');

    // Clicking card whitespace or title does NOT navigate.
    fireEvent.click(cardEl);
    fireEvent.click(cardEl.querySelector('[data-acc-status-head]')!);
    expect(onHeroOpen).not.toHaveBeenCalled();

    // Hero figure `36` and inline subtext `in 120 agents` share one `[data-acc-status-link]` target, with `[data-acc-status-arrow]` trailing after subtext.
    const heroLink = cardEl.querySelector<HTMLAnchorElement>('[data-acc-status-link]')!;
    expect(heroLink).toBeTruthy();
    expect(heroLink.getAttribute('aria-label')).toBe('36, in 120 agents, Open Projects details');
    const fig = heroLink.querySelector('[data-acc-status-figure]')!;
    const sub = heroLink.querySelector('[data-acc-status-sub]')!;
    const arrow = heroLink.querySelector('[data-acc-status-arrow]')!;
    expect(fig.textContent).toBe('36');
    expect(sub.textContent).toBe('in 120 agents');
    expect(arrow.textContent).toBe('chevron_right');
    expect(arrow.className).toContain('opacity-0');
    expect(arrow.className).toContain('group-hover/acc-fig:opacity-100');
    expect(Boolean(fig.compareDocumentPosition(sub) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);
    expect(Boolean(sub.compareDocumentPosition(arrow) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);
    expect(cardEl.querySelectorAll('[data-acc-status-sub]')).toHaveLength(1);

    // Clicking either the hero figure OR the inline small text activates the single target.
    fireEvent.click(sub);
    expect(onHeroOpen).toHaveBeenCalledTimes(1);
    fireEvent.click(fig);
    expect(onHeroOpen).toHaveBeenCalledTimes(2);

    // Footer chart bars have their own per-project destinations, distinct from the hero figure!
    const prodBar = cardEl.querySelector<SVGGElement>('[data-viz-footer-bar-link="trailhead-prod"]')!;
    expect(prodBar).toBeTruthy();
    fireEvent.click(prodBar);
    expect(screen.getByTestId('where').textContent).toBe(
      '/fleet-detail/inventory/projects?search=trailhead-prod',
    );
  });

  it('omits hero drill link and arrow when a metric value is an unmeasured dash ("–")', () => {
    const dashCard: Status = {
      id: 'acc-g4-identity',
      title: 'No agent identity',
      value: '–',
      link: {
        href: '/fleet-detail/governance/identity',
        label: 'Open No agent identity details',
        onOpen: vi.fn(),
      },
    };

    wrap(<StatusCard status={dashCard} frame="cell" />);
    expect(document.querySelector('#acc-g4-identity [data-acc-status-link]')).toBeNull();
    expect(document.querySelector('#acc-g4-identity [data-acc-status-arrow]')).toBeNull();
  });

  it('gives non-agent Key metrics footer rows with `to` their own hover state, chevron, and destination', () => {
    const activeCard: Status = {
      id: 'acc-home-kpis-active',
      title: 'Active deployments',
      value: '9',
      link: {
        href: '/deployments',
        label: 'Open Active deployments details',
        onOpen: vi.fn(),
      },
      footer: {
        label: 'Agents serving in each environment',
        rows: [
          { label: 'prod', value: '8', share: 1, to: { route: '/deployments', query: { env: 'prod' } } },
          { label: 'staging', value: '3', share: 0.375, to: { route: '/deployments', query: { env: 'staging' } } },
        ],
      },
    };

    wrap(<StatusCard status={activeCard} frame="cell" />, '/');
    const prodRowLink = screen.getByRole('link', { name: 'prod 8' });
    expect(prodRowLink.className).toContain('hover:bg-ui-state-hover');
    expect(prodRowLink.querySelector('[data-acc-footer-arrow]')?.textContent).toBe('chevron_right');

    fireEvent.click(prodRowLink);
    expect(screen.getByTestId('where').textContent).toBe('/deployments?env=prod');
  });

  it('wraps hero figure and inline change delta in one link target while keeping VizSparkline outside the link', () => {
    const onTokensOpen = vi.fn();
    const tokensCard: Status = {
      id: 'acc-home-kpis-tokens',
      title: 'Tokens, 7 days',
      value: '232.3M',
      change: {
        direction: 'up',
        tone: 'neutral',
        amount: '5.1%',
        basis: 'vs prior 7 days',
        label: 'Up 5.1% vs prior 7 days',
      },
      series: {
        label: 'Tokens over 7 days',
        values: [100, 140, 200],
        points: ['Day 1: 100M', 'Day 2: 140M', 'Day 3: 200M'],
      },
      link: {
        href: '/fleet-detail/kpis/tokens',
        label: 'Open Tokens, 7 days details',
        onOpen: onTokensOpen,
      },
    };

    wrap(<StatusCard status={tokensCard} frame="cell" />);
    const cardEl = document.getElementById('acc-home-kpis-tokens')!;
    const heroLink = cardEl.querySelector<HTMLAnchorElement>('[data-acc-status-link]')!;
    const sub = cardEl.querySelector<HTMLElement>('[data-acc-status-sub]')!;
    const spark = cardEl.querySelector<HTMLElement>('[data-acc-status-spark]')!;
    expect(heroLink.contains(sub)).toBe(true);
    expect(heroLink.contains(spark)).toBe(false);
    expect(heroLink.getAttribute('aria-label')).toBe('232.3M, Up 5.1% vs prior 7 days, Open Tokens, 7 days details');

    fireEvent.click(sub);
    expect(onTokensOpen).toHaveBeenCalledTimes(1);
  });

  it('ignores whitespace-only detail placeholders on lone linked figures', () => {
    const toolsCard: Status = {
      id: 'agent-kpis-tools',
      title: 'Tools',
      value: '4',
      detail: '\u00a0',
      link: {
        href: '/agents/billing_assistant/inspector',
        label: 'Open Tools details',
        onOpen: vi.fn(),
      },
    };

    wrap(<StatusCard status={toolsCard} frame="cell" />);
    const heroLink = document.querySelector<HTMLAnchorElement>('#agent-kpis-tools [data-acc-status-link]')!;
    expect(heroLink.getAttribute('aria-label')).toBe('4, Open Tools details');
    expect(heroLink.querySelector('[data-acc-status-sub]')).toBeNull();
  });
});

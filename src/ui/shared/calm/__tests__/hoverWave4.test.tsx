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


// Hover behaviors on the product owners:
// - Hover target and one hover surface: a Key metrics card's provenance
//   hover card triggers strictly on its title and big figure — never on the top-three footer items — and moving onto
//   the footer shows ONLY the footer tooltip (taking the hover card down in the same frame; never two hoverables at
//   once). Returning to title or figure brings the hover card back cleanly.
// - S3-04: a fleet table card that a late scroll took down comes back on the next real pointer move inside its cell.
// - m-04 (review wave3-overlays): a pointer that reaches a hover card while it fades keeps it (hover is a state).
import React from 'react';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { hoverExclusivityFaults } from '../../../../sdk/core/popups/hover.ts';
import { hover, leave } from '../../../../sdk/testing/input.ts';
import { StatusCard, type Status } from '../../../../platform/shared/calm/StatusCard.tsx';
import { FleetHoverProvider, Hoverable, MetricCard } from '../../../../features/fleet/tables/FleetHoverCard.tsx';
import { Tooltip } from '../../../tooltip/Tooltip.tsx';
import { resetTooltipsForTests } from '../../../tooltip/tooltipWarmth.ts';
import { resetAccHoverForTests } from '../hover.ts';
import { setAccKpiFooterStyle } from '../kpiFooterStyle.ts';
import { SDK_HOVER_TEST as T } from '../../../../copy/sdkHover.ts';

const run = (step: () => Promise<void>) => act(step);
const statusCard = () => document.querySelector<HTMLElement>('[data-acc-status-hovercard]');
const tip = () => document.querySelector<HTMLElement>('[role="tooltip"]');
const fleetCard = () => document.querySelector<HTMLElement>('[data-fleet-hovercard]');

beforeEach(() => {
  resetAccHoverForTests();
  resetTooltipsForTests();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  setAccKpiFooterStyle('text');
  document.body.innerHTML = '';
});

const requests: Status = {
  id: 'requests',
  title: 'Requests',
  value: '9.7K',
  hover: { meta: 'Last 7 days', bullets: [{ text: '1.4K per day' }] },
  footer: {
    label: 'Agents sorted by requests over the selected period',
    title: 'Busiest agents',
    rows: [
      { label: 'router', value: '6.1K', share: 0.6 },
      { label: 'planner', value: '3.6K', share: 0.4 },
    ],
  },
};

describe('[kpi hover target] & [one hover surface]: a Key metrics card and its footer tip', () => {
  it('opens the hover card only on title and figure, replaces it with the footer tip on footer hover, and never shows both', async () => {
    const { container } = render(
      <ThemeProvider>
        <StatusCard status={requests} frame="cell" />
      </ThemeProvider>,
    );
    const title = container.querySelector<HTMLElement>('[data-acc-status-hover-trigger="title"]')!;
    const figure = container.querySelector<HTMLElement>('[data-acc-status-hover-trigger="figure"]')!;
    const footer = container.querySelector<HTMLElement>('[data-acc-footer-tip]')!;
    expect(title, 'title carries hover trigger').not.toBeNull();
    expect(figure, 'figure carries hover trigger').not.toBeNull();
    expect(footer, 'the footer rows carry their tip').not.toBeNull();

    // Hovering footer directly never opens the provenance hover card.
    await hover(footer, {}, run);
    expect(tip()?.textContent, 'footer row: only the tip').toBe('Busiest agents');
    expect(statusCard(), 'footer row: no provenance hover card').toBeNull();
    expect(hoverExclusivityFaults(document)).toEqual([]);
    await leave(footer, {}, run);
    expect(tip()).toBeNull();

    // Hovering title opens the provenance hover card.
    await hover(title, {}, run);
    expect(statusCard(), 'title: the card').not.toBeNull();
    expect(hoverExclusivityFaults(document)).toEqual([]);

    // Moving to footer takes the provenance hover card down in the same frame so two hoverables never coexist.
    await leave(title, {}, run);
    await hover(footer, {}, run);
    expect(tip()?.textContent, 'footer row: the tip').toBe('Busiest agents');
    expect(statusCard() === null || statusCard()!.hasAttribute('data-acc-hover-gone'), 'footer row: hover card dismissed').toBe(true);
    expect(hoverExclusivityFaults(document)).toEqual([]);

    // Leaving footer and hovering title -> figure keeps the provenance hover card open cleanly.
    await leave(footer, {}, run);
    expect(tip(), 'the tip leaves in the same event').toBeNull();
    await hover(title, {}, run);
    expect(statusCard(), 'title again: the card').not.toBeNull();
    await leave(title, {}, run);
    await hover(figure, {}, run);
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 250)));
    expect(statusCard(), 'figure: the card stays open').not.toBeNull();
    expect(statusCard()!.style.opacity).toBe('');
    expect(hoverExclusivityFaults(document)).toEqual([]);
  });

  it('a tip elsewhere on the page still takes the card down', async () => {
    const { container } = render(
      <ThemeProvider>
        <StatusCard status={requests} frame="cell" />
        <Tooltip content={T.pin}>
          <button type="button" data-test="pin">
            {T.pin}
          </button>
        </Tooltip>
      </ThemeProvider>,
    );
    const title = container.querySelector<HTMLElement>('[data-acc-status-hover-trigger="title"]')!;
    await hover(title, {}, run);
    expect(statusCard()).not.toBeNull();
    await hover(document.querySelector<HTMLElement>('[data-test="pin"]')!, {}, run);
    expect(tip()?.textContent).toBe(T.pin);
    expect(statusCard() === null || statusCard()!.hasAttribute('data-acc-hover-gone'), 'the card is gone at once').toBe(true);
    expect(hoverExclusivityFaults(document)).toEqual([]);
  });
});

const Metric: React.FC = () => (
  <ThemeProvider>
    <FleetHoverProvider>
      <Hoverable hoverKey="spend-a" card={() => <MetricCard metric="cost" title={T.spend} facts={[T.model]} />}>
        <span data-test="spend">$3.38</span>
      </Hoverable>
    </FleetHoverProvider>
  </ThemeProvider>
);
const spend = () => document.querySelector<HTMLElement>('[data-fleet-hover="spend-a"]')!;

describe('S3-04: a fleet table card after a late scroll', () => {
  it('a scroll that lands after the pointer arrived takes the card down; the next real move inside the cell brings it back', async () => {
    render(<Metric />);
    await hover(spend(), { at: { x: 40, y: 20 } }, run);
    expect(fleetCard()).not.toBeNull();
    await act(async () => window.dispatchEvent(new Event('scroll')));
    expect(fleetCard() === null || fleetCard()!.hasAttribute('data-acc-hover-gone'), 'gone at once on the scroll').toBe(true);
    // The settle move Chrome sends keeps the position: nothing opens.
    await act(async () => fireEvent.pointerMove(spend().firstElementChild!, { clientX: 40, clientY: 20 }));
    expect(fleetCard() === null || fleetCard()!.hasAttribute('data-acc-hover-gone')).toBe(true);
    // The person moves inside the cell: the card is back.
    await act(async () => fireEvent.pointerMove(spend().firstElementChild!, { clientX: 42, clientY: 20 }));
    expect(fleetCard()).not.toBeNull();
    expect(fleetCard()!.hasAttribute('data-acc-hover-gone')).toBe(false);
  });
});

describe('m-04: hover is a state, the fade included', () => {
  it('a pointer that reaches the card while it fades keeps it, and the card is whole again', async () => {
    render(<Metric />);
    await hover(spend(), {}, run);
    vi.useFakeTimers();
    fireEvent.pointerLeave(spend(), { pointerType: 'mouse', clientX: 900, clientY: 900 });
    act(() => vi.advanceTimersByTime(150));
    // 150ms: the grace is over and the card fades.
    expect(fleetCard()?.style.opacity).toBe('0');
    expect(fleetCard()!.style.pointerEvents, 'a fading card still takes the pointer').not.toBe('none');
    fireEvent.pointerEnter(fleetCard()!, { pointerType: 'mouse' });
    act(() => vi.advanceTimersByTime(200));
    act(() => vi.advanceTimersByTime(200));
    expect(fleetCard(), 'the card stays while the pointer is on it').not.toBeNull();
    expect(fleetCard()!.style.opacity, 'restored').toBe('');
    // Leaving again starts the grace and the fade over.
    fireEvent.pointerLeave(fleetCard()!, { pointerType: 'mouse', clientX: 900, clientY: 900 });
    act(() => vi.advanceTimersByTime(150));
    expect(fleetCard()?.style.opacity).toBe('0');
    act(() => vi.advanceTimersByTime(150));
    expect(fleetCard(), 'gone once the fade ends').toBeNull();
  });
});

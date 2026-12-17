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

// Design guard for `[one hover surface]` & `[kpi hover target]` (design review 2026-12-01 on `#acc-home-kpis-errors`):
// 1. Metric card provenance hover cards (`StatusCard`) trigger strictly on the card title and hero figure, never on
//    the whole card shell, top-three footer items, drag grip, or sparkline.
// 2. Two page-level tooltips or hoverables never appear on screen at the same time — across uncontrolled `Tooltip`,
//    controlled `Tooltip` (`VizSparkline`, `TruncatedText`), SDK `tooltipPreset`, kit `HoverCard`/`useHoverCard`, and
//    SDK `HoverCard` (`hoverCardPreset`), including nested triggers and fading exits.
import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeProvider } from '../../contexts/ThemeContext.tsx';
import { StatusCard, type Status } from '../../platform/shared/calm/StatusCard.tsx';
import { StatusGrid } from '../../platform/shared/calm/StatusGrid.tsx';
import { activeHoverSurfaces, hoverExclusivityFaults, resetHoverForTests } from '../../sdk/core/popups/hover.ts';
import { HoverCard as PatternHoverCard } from '../../sdk/patterns/hover-card/HoverCard.tsx';
import { metricGridTreatment } from '../../sdk/patterns/metric-grid/treatment.ts';
import { checkTreatment } from '../../sdk/testing/index.ts';
import { hover, leave } from '../../sdk/testing/input.ts';
import { resetAccHoverForTests } from '../../ui/shared/calm/hover.ts';
import { Tooltip } from '../../ui/tooltip/Tooltip.tsx';
import { resetTooltipsForTests } from '../../ui/tooltip/tooltipWarmth.ts';

const run = (step: () => Promise<void>) => act(step);

const sampleErrorMetric: Status = {
  id: 'errors',
  title: 'Error rate',
  value: '2.2%',
  change: { direction: 'up', tone: 'bad', amount: '1.7 pts', basis: 'vs prior 7 days', label: 'Up 1.7 pts vs prior 7 days' },
  series: {
    values: [0.4, 0.6, 0.9, 1.5, 2.0, 2.2],
    points: ['Nov 23: 0.4%', 'Nov 24: 0.6%', 'Nov 25: 0.9%', 'Nov 26: 1.5%', 'Nov 27: 2.0%', 'Nov 28: 2.2%'],
    label: 'Error rate over the last 7 days',
  },
  link: { href: '#/monitoring', label: 'Open monitoring' },
  hover: {
    meta: 'Last 7 days',
    bullets: [{ text: 'Measured · 5xx / requests · Cloud Monitoring' }, { text: '343 of 343 agents measured' }],
  },
  footer: {
    label: 'Agents sorted by error rate over the last 7 days',
    title: 'Highest error rates',
    rows: [
      { label: 'payment_run_planner', value: '15%', agent: 'payment_run_planner', share: 1 },
      { label: 'assortment_planner', value: '14%', agent: 'assortment_planner', share: 0.93 },
      { label: 'case_router', value: '14%', agent: 'case_router', share: 0.93 },
    ],
  },
};

beforeEach(() => {
  resetAccHoverForTests();
  resetTooltipsForTests();
  resetHoverForTests();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('[kpi hover target] StatusCard opens its hover card only on title and figure', () => {
  it('opens on title and figure, stays off on card shell, footer rows, drag grip, and sparkline, and passes metricGridTreatment', async () => {
    // Give ResizeObserver / clientWidth non-zero width so VizSparkline renders its interactive skim path.
    const origClientWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 80 });
    try {
      const { container } = render(
        <ThemeProvider>
          <MemoryRouter>
            <StatusGrid statuses={[sampleErrorMetric]} onReorder={() => undefined} />
          </MemoryRouter>
        </ThemeProvider>,
      );

      const gridRoot = container.querySelector<HTMLElement>('[data-sdk-pattern="metric-grid"]')!;
      const report = checkTreatment(gridRoot, metricGridTreatment);
      expect(report.failures.map((f) => f.message)).toEqual([]);

      const card = document.getElementById('errors')!;
      const titleTrigger = card.querySelector<HTMLElement>('[data-acc-status-hover-trigger="title"]')!;
      const figureTrigger = card.querySelector<HTMLElement>('[data-acc-status-hover-trigger="figure"]')!;
      const footerTip = card.querySelector<HTMLElement>('[data-acc-footer-tip]')!;
      const grip = card.querySelector<HTMLElement>('[data-acc-status-grip]')!;
      const spark = card.querySelector<HTMLElement>('[data-acc-status-spark] [role="img"]')!;

      expect(titleTrigger).not.toBeNull();
      expect(figureTrigger).not.toBeNull();
      expect(card.hasAttribute('data-acc-status-hover-trigger')).toBe(false);

      // 1. Hovering card shell itself opens nothing.
      fireEvent.pointerEnter(card, { pointerType: 'mouse' });
      expect(document.querySelector('[data-acc-status-hovercard]')).toBeNull();
      expect(activeHoverSurfaces(document)).toHaveLength(0);

      // 2. Hovering top-three footer items opens ONLY the footer tooltip, never the provenance hover card.
      await hover(footerTip, {}, run);
      expect(document.querySelector('[role="tooltip"]')?.textContent).toBe('Highest error rates');
      expect(document.querySelector('[data-acc-status-hovercard]')).toBeNull();
      expect(hoverExclusivityFaults(document)).toEqual([]);
      await leave(footerTip, {}, run);

      // 3. Hovering card title opens the provenance hover card alone.
      await hover(titleTrigger, {}, run);
      expect(document.querySelector('[data-acc-status-hovercard]')).not.toBeNull();
      expect(document.querySelector('[role="tooltip"]')).toBeNull();
      expect(hoverExclusivityFaults(document)).toEqual([]);

      // 4. Moving from title onto big figure keeps the hover card open with zero tooltips.
      await leave(titleTrigger, {}, run);
      await hover(figureTrigger, {}, run);
      expect(document.querySelector('[data-acc-status-hovercard]')).not.toBeNull();
      expect(hoverExclusivityFaults(document)).toEqual([]);

      // 5. Moving from figure onto footer replaces the hover card with ONLY the footer tooltip in the same frame.
      await leave(figureTrigger, {}, run);
      await hover(footerTip, {}, run);
      expect(document.querySelector('[role="tooltip"]')?.textContent).toBe('Highest error rates');
      expect(activeHoverSurfaces(document)).toHaveLength(1);
      expect(hoverExclusivityFaults(document)).toEqual([]);
      await leave(footerTip, {}, run);

      // 6. Hovering the drag grip takes down an open hover card and shows ONLY the grip tooltip.
      await hover(titleTrigger, {}, run);
      expect(document.querySelector('[data-acc-status-hovercard]')).not.toBeNull();
      await leave(titleTrigger, {}, run);
      await hover(grip, {}, run);
      expect(document.querySelector('[role="tooltip"]')?.textContent).toBeTruthy();
      expect(activeHoverSurfaces(document)).toHaveLength(1);
      expect(hoverExclusivityFaults(document)).toEqual([]);
      await leave(grip, {}, run);

      // 7. Skimming the sparkline (controlled `<Tooltip open>`) takes down an open hover card immediately.
      await hover(figureTrigger, {}, run);
      expect(document.querySelector('[data-acc-status-hovercard]')).not.toBeNull();
      await act(async () => {
        fireEvent.mouseMove(spark, { clientX: 60, clientY: 12 });
      });
      expect(document.querySelector('[role="tooltip"]')?.textContent).toContain('Nov');
      expect(activeHoverSurfaces(document)).toHaveLength(1);
      expect(hoverExclusivityFaults(document)).toEqual([]);
    } finally {
      if (origClientWidth) Object.defineProperty(HTMLElement.prototype, 'clientWidth', origClientWidth);
      else delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth;
    }
  });

  it('metricGridTreatment fails a cell that puts a hover trigger on its footer or frame', () => {
    const { container } = render(
      <ThemeProvider>
        <MemoryRouter>
          <StatusGrid statuses={[sampleErrorMetric]} onReorder={() => undefined} />
        </MemoryRouter>
      </ThemeProvider>,
    );
    const gridRoot = container.querySelector<HTMLElement>('[data-sdk-pattern="metric-grid"]')!;
    const footer = container.querySelector<HTMLElement>('[data-acc-status-footer]')!;
    footer.setAttribute('data-acc-status-hover-trigger', 'footer');
    const report = checkTreatment(gridRoot, metricGridTreatment);
    expect(report.failures.map((f) => f.message).join('\n')).toContain('[kpi hover target]');
  });
});

describe('[one hover surface] SDK hover slot prevents two page-level hoverables simultaneously', () => {
  it('a kit Tooltip nested inside an SDK HoverCard trigger takes the hover card down instead of stacking both', async () => {
    const titleText = sampleErrorMetric.title;
    const tipText = 'Inner tip';
    render(
      <ThemeProvider>
        <PatternHoverCard
          title={titleText}
          bullets={['343 of 343 agents measured']}
          trigger={(props) => (
            <button type="button" {...props} data-test="sdk-card-trigger">
              <span>{sampleErrorMetric.value}</span>
              <Tooltip content={tipText}>
                <span data-test="nested-tip-trigger">{tipText}</span>
              </Tooltip>
            </button>
          )}
        />
      </ThemeProvider>,
    );
    const cardTrigger = document.querySelector<HTMLElement>('[data-test="sdk-card-trigger"]')!;
    const nestedTip = document.querySelector<HTMLElement>('[data-test="nested-tip-trigger"]')!;

    await hover(cardTrigger, {}, run);
    expect(document.querySelector('[data-sdk-pattern="hover-card"]')).not.toBeNull();
    expect(hoverExclusivityFaults(document)).toEqual([]);

    await hover(nestedTip, {}, run);
    expect(document.querySelector('[role="tooltip"]')?.textContent).toBe('Inner tip');
    expect(activeHoverSurfaces(document)).toHaveLength(1);
    expect(hoverExclusivityFaults(document)).toEqual([]);
  });

  it('a tooltip opening while a kit HoverCard is mid-fade tears the fading card down in the same frame', async () => {
    vi.useFakeTimers();
    render(
      <ThemeProvider>
        <StatusCard status={sampleErrorMetric} frame="cell" />
      </ThemeProvider>,
    );
    const titleTrigger = document.querySelector<HTMLElement>('[data-acc-status-hover-trigger="title"]')!;
    const footerTip = document.querySelector<HTMLElement>('[data-acc-footer-tip]')!;

    fireEvent.pointerEnter(titleTrigger, { pointerType: 'mouse' });
    expect(document.querySelector('[data-acc-status-hovercard]')).not.toBeNull();

    // Leave title and enter the 100ms fade window (past the 100ms grace, before fade completes at 200ms).
    fireEvent.pointerLeave(titleTrigger, { pointerType: 'mouse' });
    act(() => vi.advanceTimersByTime(120));
    // Now enter the footer tooltip mid-fade: the fading hover card must vanish synchronously.
    fireEvent.mouseEnter(footerTip);
    expect(document.querySelector('[role="tooltip"]')?.textContent).toBe('Highest error rates');
    expect(activeHoverSurfaces(document)).toHaveLength(1);
    expect(hoverExclusivityFaults(document)).toEqual([]);
  });

  it('hoverExclusivityFaults catches two hand-rendered competing hover surfaces on the page', () => {
    const a = document.createElement('div');
    a.setAttribute('role', 'tooltip');
    a.textContent = 'Tip A';
    const b = document.createElement('div');
    b.setAttribute('data-acc-status-hovercard', '');
    b.textContent = 'Error rate';
    document.body.append(a, b);
    const faults = hoverExclusivityFaults(document);
    expect(faults).toHaveLength(1);
    expect(faults[0]).toContain('[one hover surface]');
  });
});

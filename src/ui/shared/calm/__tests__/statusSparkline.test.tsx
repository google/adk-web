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

// Inline 80x26 sparkline with gradient wash, pointer/keyboard skim
// tooltips, and minWidth suppression.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { StatusCard, type Status } from '../../../../platform/shared/calm/StatusCard.tsx';
import { statusBucketSeries } from '../statusSeries.ts';
import { VizSparkline } from '../../dataviz/VizParts.tsx';
import { VIZ_INK } from '../../dataviz/viz.ts';

const renderCard = (status: Status, lifted = false) =>
  render(
    <ThemeProvider>
      <StatusCard status={status} frame="cell" lifted={lifted} />
    </ThemeProvider>,
  );

let observedWidth = 80;
const origRO = globalThis.ResizeObserver;
const origRect = HTMLElement.prototype.getBoundingClientRect;
const origClientWidthDesc = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');

beforeEach(() => {
  observedWidth = 80;
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => observedWidth });
  globalThis.ResizeObserver = class {
    private cb: ResizeObserverCallback;
    constructor(cb: ResizeObserverCallback) {
      this.cb = cb;
    }
    observe(target: Element) {
      this.cb([{ target, contentRect: { width: observedWidth, height: 26 } as DOMRectReadOnly } as ResizeObserverEntry], this as unknown as ResizeObserver);
    }
    unobserve() {}
    disconnect() {}
  };
  HTMLElement.prototype.getBoundingClientRect = function () {
    return {
      left: 0,
      top: 0,
      right: observedWidth,
      bottom: 26,
      width: observedWidth,
      height: 26,
      x: 0,
      y: 0,
      toJSON: () => {},
    } as DOMRect;
  };
});

afterEach(() => {
  cleanup();
  globalThis.ResizeObserver = origRO;
  HTMLElement.prototype.getBoundingClientRect = origRect;
  if (origClientWidthDesc) Object.defineProperty(HTMLElement.prototype, 'clientWidth', origClientWidthDesc);
  else delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth;
});

const series = statusBucketSeries(
  [
    { start: '2026-11-05T00:00:00Z', value: 10 },
    { start: '2026-11-06T00:00:00Z', value: 25 },
    { start: '2026-11-07T00:00:00Z', value: 18 },
  ],
  'Trend: last 7 days',
  (v) => `${v}%`,
  Date.UTC(2026, 10, 7),
)!;

const baseStatus: Status = {
  id: 'err',
  title: 'Error rate',
  value: '18%',
  change: { direction: 'up', tone: 'bad', amount: '+8 pts', basis: 'vs prior 7 days', label: '+8 pts vs prior 7 days' },
  series,
};

describe('AccStatusCard sparkline & skim', () => {
  it('draws an accent sparkline with gradient wash when series has >= 3 buckets (with or without change)', () => {
    const { container } = renderCard(baseStatus);
    const spark = container.querySelector('[data-acc-status-spark]');
    expect(spark).toBeTruthy();
    expect(spark?.querySelector('[data-viz-wash]')).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Trend: last 7 days' })).toBeTruthy();
    cleanup();
    const noChange = renderCard({ ...baseStatus, change: undefined });
    expect(noChange.container.querySelector('[data-acc-status-spark]')).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Trend: last 7 days' })).toBeTruthy();
  });

  it('omits the sparkline with fewer than 3 buckets', () => {
    const oneBucket = statusBucketSeries([{ start: '2026-11-07T00:00:00Z', value: 18 }], 'Trend', (v) => `${v}`, 0);
    expect(oneBucket).toBeUndefined();
    const twoBuckets = statusBucketSeries(
      [
        { start: '2026-11-06T00:00:00Z', value: 10 },
        { start: '2026-11-07T00:00:00Z', value: 18 },
      ],
      'Trend',
      (v) => `${v}`,
      0,
    );
    expect(twoBuckets).toBeUndefined();
    const twoValues = renderCard({
      ...baseStatus,
      series: { values: [10, 18], label: 'Trend: last 7 days', points: ['Nov 6: 10%', 'Nov 7: 18%'] },
    });
    expect(twoValues.container.querySelector('[data-acc-status-spark]')).toBeNull();
  });

  it('skips drawing SVG when narrower than minWidth (40px)', () => {
    observedWidth = 32;
    const { container } = renderCard(baseStatus);
    const img = screen.getByRole('img', { name: 'Trend: last 7 days' });
    expect(img.querySelector('svg')).toBeNull();
    expect(container.querySelector('[data-viz-wash]')).toBeNull();
  });

  it('shows point tooltip as the pointer skims and hides on mouseleave', () => {
    renderCard(baseStatus);
    const img = screen.getByRole('img', { name: 'Trend: last 7 days' });
    fireEvent.mouseMove(img, { clientX: 40 });
    expect(screen.getByRole('tooltip').textContent).toBe(series.points[1]);
    fireEvent.mouseLeave(img);
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('supports keyboard skim across defined buckets when focus-visible', () => {
    renderCard(baseStatus);
    const img = screen.getByRole('img', { name: 'Trend: last 7 days' });
    const spy = vi.spyOn(img, 'matches').mockImplementation((sel) => sel === ':focus-visible');
    fireEvent.focus(img);
    expect(screen.getByRole('tooltip').textContent).toBe(series.points[2]);
    fireEvent.keyDown(img, { key: 'ArrowLeft' });
    expect(screen.getByRole('tooltip').textContent).toBe(series.points[1]);
    fireEvent.keyDown(img, { key: 'Home' });
    expect(screen.getByRole('tooltip').textContent).toBe(series.points[0]);
    fireEvent.keyDown(img, { key: 'Escape' });
    expect(screen.queryByRole('tooltip')).toBeNull();
    spy.mockRestore();
  });

  it('keeps ghost cards still without interactive skim', () => {
    renderCard(baseStatus, true);
    const img = screen.getByRole('img', { hidden: true, name: 'Trend: last 7 days' });
    expect(img.getAttribute('tabindex')).toBeNull();
  });
});

// A sparkline is an amount, so every call site draws the blue family; only the frame
// (the dashed reference) is ink, and status ink marks the run over a reference when `overIsBad`.
describe('VizSparkline inks', () => {
  const strokes = (root: Element) => Array.from(root.querySelectorAll('path')).map((p) => (p as SVGPathElement).style.stroke);

  it('draws the line, wash and latest dot in accent with no ink props', () => {
    render(<VizSparkline values={[1, 3, 2]} label="plain" />);
    const img = screen.getByRole('img', { name: 'plain' });
    expect(img.querySelector('[data-viz-wash]')).toBeTruthy();
    expect(strokes(img)).toContain(VIZ_INK.accent);
    expect(img.querySelector('stop')?.getAttribute('stop-color')).toBe(VIZ_INK.accentWash);
    expect((img.querySelector('circle') as SVGCircleElement).style.fill).toBe(VIZ_INK.accent);
    expect(strokes(img)).not.toContain(VIZ_INK.secondary);
  });

  it('keeps the dashed reference in baseline ink and re-strokes the over run in bad ink', () => {
    render(<VizSparkline values={[1, 3, 5]} reference={4} overIsBad label="over" />);
    const img = screen.getByRole('img', { name: 'over' });
    expect((img.querySelector('line') as SVGLineElement).style.stroke).toBe(VIZ_INK.baseline);
    expect(strokes(img)).toEqual(expect.arrayContaining([VIZ_INK.accent, VIZ_INK.bad]));
    expect((img.querySelector('circle') as SVGCircleElement).style.fill).toBe(VIZ_INK.bad);
  });
});

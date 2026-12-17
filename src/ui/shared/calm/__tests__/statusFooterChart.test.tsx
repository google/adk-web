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

// The footer mini chart owns its palette: data in the series' blues, the lead mark strong,
// status ink only for one mark's state or the part of a mark over its limit.
import React from 'react';
import { render } from '@testing-library/react';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { StatusFooterChartView, type StatusFooterChart } from '../../../../platform/shared/calm/StatusFooterChart.tsx';
import { VIZ_INK, VIZ_SERIES_RULE } from '../../dataviz/viz.ts';

const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 320 });
});
afterAll(() => {
  if (original) Object.defineProperty(HTMLElement.prototype, 'clientWidth', original);
});

const STATUS = [VIZ_INK.bad, VIZ_INK.warning, VIZ_INK.good];

function bars(values: number[], extra: Partial<StatusFooterChart> = {}, states: Record<number, 'bad' | 'warn' | 'good'> = {}) {
  const chart: StatusFooterChart = {
    label: 'chart',
    kind: 'bars',
    caption: 'caption',
    points: values.map((value, i) => ({ label: `p${i}`, value, state: states[i] })),
    ...extra,
  };
  const { container } = render(<StatusFooterChartView chart={chart} />);
  return container;
}

const fillOf = (el: Element) => (el as SVGElement).style.fill;
const barEls = (c: HTMLElement) => [...c.querySelectorAll('[data-viz-footer-bar]')];
const isRuled = (el: Element) =>
  (el as SVGElement).style.stroke === VIZ_SERIES_RULE.stroke &&
  el.getAttribute('stroke-width') === String(VIZ_SERIES_RULE.width) &&
  el.hasAttribute('data-viz-rule');
const isBare = (el: Element) =>
  (el as SVGElement).style.stroke === '' && !el.hasAttribute('stroke-width') && !el.hasAttribute('data-viz-rule');

describe('AccStatusFooterChartView colors', () => {
  it('draws the one largest bar in the accent and the others a lighter step', () => {
    const c = bars([3, 9, 4]);
    const els = barEls(c);
    expect(els).toHaveLength(3);
    expect(fillOf(els[1])).toBe(VIZ_INK.accent);
    expect(els[1].hasAttribute('data-viz-lead')).toBe(true);
    expect(fillOf(els[0])).toBe(VIZ_INK.accentStep);
    expect(fillOf(els[2])).toBe(VIZ_INK.accentStep);
    expect(c.querySelectorAll('[data-viz-lead]')).toHaveLength(1);
  });

  it('gives a tie no lead, and follows lead last or an index', () => {
    const tie = bars([5, 5, 2]);
    expect(barEls(tie).every((el) => fillOf(el) === VIZ_INK.accentStep)).toBe(true);
    expect(tie.querySelector('[data-viz-lead]')).toBeNull();

    const last = barEls(bars([9, 2, 4], { lead: 'last' }));
    expect(last.map(fillOf)).toEqual([VIZ_INK.accentStep, VIZ_INK.accentStep, VIZ_INK.accent]);

    const named = barEls(bars([9, 2, 4], { lead: 2 }));
    expect(named.map(fillOf)).toEqual([VIZ_INK.accentStep, VIZ_INK.accentStep, VIZ_INK.accent]);
  });

  it('never paints a bar in status ink without a state or an over-limit part', () => {
    for (const c of [bars([3, 9, 4]), bars([1, 2, 3], { lead: 'last' }), bars([4, 4], { reference: 2 })]) {
      for (const el of barEls(c)) expect(STATUS).not.toContain(fillOf(el));
    }
  });

  it('paints only the bar with a state in its status ink', () => {
    const els = barEls(bars([3, 9, 4], {}, { 2: 'warn' }));
    expect(fillOf(els[2])).toBe(VIZ_INK.warning);
    expect(els[2].getAttribute('data-viz-state')).toBe('warn');
    expect(fillOf(els[0])).toBe(VIZ_INK.accentStep);
    expect(fillOf(els[1])).toBe(VIZ_INK.accent);
  });

  it('turns only the part of a bar over its limit bad', () => {
    const c = bars([60, 130, 90], { reference: 100, overIsBad: true });
    const over = [...c.querySelectorAll('[data-viz-over]')];
    expect(over).toHaveLength(1);
    expect(fillOf(over[0])).toBe(VIZ_INK.bad);
    const els = barEls(c);
    // Bar 0, then bar 1 in two parts (lower, over), then bar 2.
    expect(els).toHaveLength(4);
    expect(fillOf(els[1])).toBe(VIZ_INK.accentStep);
    expect(els[1].hasAttribute('data-viz-over')).toBe(false);
    expect(els[2]).toBe(over[0]);
    for (const el of [els[0], els[3]]) {
      expect(fillOf(el)).toBe(VIZ_INK.accentStep);
      expect(el.hasAttribute('data-viz-over')).toBe(false);
    }
    expect(c.querySelector('[data-viz-lead]')).toBeNull();
  });

  it('strokes the line in the accent and re-strokes exactly the part over the limit in bad ink', () => {
    const line = (values: number[]) => {
      const { container } = render(
        <StatusFooterChartView
          chart={{
            label: 'line',
            kind: 'line',
            caption: 'caption',
            reference: 0.05,
            overIsBad: true,
            points: values.map((value, i) => ({ label: `p${i}`, value })),
          }}
        />,
      );
      return container;
    };
    // (a) A series that stays under the reference draws nothing extra.
    expect(line([0.01, 0.02, 0.03]).querySelector('[data-viz-over]')).toBeNull();

    // (b) A single spike: the same line again in bad ink, clipped to the band above the reference.
    const spike = line([0.01, 0.09, 0.02]);
    const svg = spike.querySelector('svg')!;
    const main = svg.querySelector('[data-viz-footer-line]') as SVGElement;
    const over = svg.querySelector('[data-viz-over]') as SVGElement;
    expect(over).not.toBeNull();
    expect(over.style.stroke).toBe(VIZ_INK.bad);
    expect(over.getAttribute('d')).toBe(main.getAttribute('d'));
    const clipRef = over.getAttribute('clip-path')!.match(/^url\(#(.+)\)$/);
    expect(clipRef).not.toBeNull();
    const clip = [...svg.querySelectorAll('clipPath')].find((el) => el.id === clipRef![1]);
    expect(clip).toBeTruthy();
    const refLine = svg.querySelector('line[stroke-dasharray]')!;
    const refY = Number(refLine.getAttribute('y1'));
    // 44px chart, 5px top pad, 36px plot, max 0.09: the 0.05 reference sits at y 21.
    expect(refY).toBeCloseTo(5 + (1 - 0.05 / 0.09) * 36, 5);
    expect(Number(clip!.querySelector('rect')!.getAttribute('height'))).toBeCloseTo(refY, 5);

    // (c) The main line stays in the accent.
    expect(main.style.stroke).toBe(VIZ_INK.accent);
  });

  it('scales a fraction series to its own range', () => {
    const { container } = render(
      <StatusFooterChartView
        chart={{
          label: 'line',
          kind: 'line',
          caption: 'caption',
          reference: 0.05,
          points: [
            { label: 'a', value: 0.01 },
            { label: 'b', value: 0.015 },
            { label: 'c', value: 0.02 },
          ],
        }}
      />,
    );
    const d = container.querySelector('[data-viz-footer-line]')!.getAttribute('d')!;
    const ys = [...d.matchAll(/[ML][^,]+,([-\d.]+)/g)].map((m) => Number(m[1]));
    expect(ys).toHaveLength(3);
    // 44px plot, 3px bottom pad: the baseline sits at y 41.
    expect(ys.some((y) => Math.abs(y - 41) > 5)).toBe(true);
  });

  it('rules exactly the lighter-step bars, inside their box (`VIZ_SERIES_RULE`)', () => {
    // Lead at rest: bare. The lighter bars: ruled. A zero sliver: no bar, no rule.
    const c = bars([3, 9, 0, 4]);
    const els = barEls(c);
    expect(els).toHaveLength(3);
    expect(isBare(els[1])).toBe(true);
    expect(isRuled(els[0])).toBe(true);
    expect(isRuled(els[2])).toBe(true);
    expect(c.querySelectorAll('[data-viz-rule]')).toHaveLength(2);
    // The ruled bar is inset by half the rule, so the stroke's outer edge sits on the unruled box: slot 80, bar 28.
    expect(els[0].getAttribute('d')!.startsWith('M26.5,40.5')).toBe(true);

    // A bar with a state: bare, beside ruled lighter bars.
    const st = barEls(bars([3, 9, 4], {}, { 2: 'warn' }));
    expect(isBare(st[2])).toBe(true);
    expect(isBare(st[1])).toBe(true);
    expect(isRuled(st[0])).toBe(true);

    // Over the limit: the lower blue part ruled, the red part bare.
    const over = barEls(bars([60, 130, 90], { reference: 100, overIsBad: true }));
    expect(isRuled(over[1])).toBe(true);
    expect(isBare(over[2])).toBe(true);
    expect(over[2].hasAttribute('data-viz-over')).toBe(true);
    expect(isRuled(over[0])).toBe(true);
    expect(isRuled(over[3])).toBe(true);
  });

  it('renders a wrapping message without SVG ghost lines when telemetry is unreported', () => {
    const c = bars([3, 9, 4], { unreported: true, caption: 'No data yet from source' });
    expect(barEls(c)).toHaveLength(0);
    expect(c.querySelector('svg')).toBeNull();
    const p = c.querySelector('p');
    expect(p?.textContent).toBe('No data yet from source');
    expect(p?.className).not.toContain('truncate');
  });

  it('suppresses line plots with fewer than 3 points and draws constant non-zero lines calmly at mid-height', () => {
    const short = render(
      <StatusFooterChartView
        chart={{
          label: 'line',
          kind: 'line',
          caption: 'Only two days',
          points: [
            { label: 'd1', value: 0.2 },
            { label: 'd2', value: 0.4 },
          ],
        }}
      />,
    );
    expect(short.container.querySelector('[data-viz-footer-line]')).toBeNull();
    expect(short.container.querySelector('svg')).toBeNull();
    expect(short.container.textContent).toContain('Only two days');
    expect(short.container.querySelector('p')?.className).not.toContain('truncate');

    const flat = render(
      <StatusFooterChartView
        chart={{
          label: 'line',
          kind: 'line',
          caption: 'Steady rate',
          points: [
            { label: 'd1', value: 0.5 },
            { label: 'd2', value: 0.5 },
            { label: 'd3', value: 0.5 },
          ],
        }}
      />,
    );
    const d = flat.container.querySelector('[data-viz-footer-line]')!.getAttribute('d')!;
    const ys = [...d.matchAll(/[ML][^,]+,([-\d.]+)/g)].map((m) => Number(m[1]));
    expect(ys).toHaveLength(3);
    for (const y of ys) expect(y).toBeCloseTo(23, 5);
    expect(flat.container.querySelector('path[fill^="url("]')).toBeNull();
  });

  it('suppresses lonely single-bar pillars without SVG ghost lines', () => {
    const single = bars([42]);
    expect(barEls(single)).toHaveLength(0);
    expect(single.querySelector('svg')).toBeNull();
  });
});

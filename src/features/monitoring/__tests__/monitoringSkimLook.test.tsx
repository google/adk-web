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

// rendered on Agent Monitoring's two chart kinds (dom project): a metric chart card (`MetricChartCard`, a
// canvas, read through a recording 2D context) and a summary sparkline (`VizSparkline`, SVG). By pointer and by
// keyboard, each draws one 1px guideline on the bucket in baseline ink, a `VIZ_DOT_R` dot on each line with a 2px ring
// in the card fill, and puts the bucket's time and values in its readout slot, which keeps its one-line box.
import React, { useState } from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hover, leave, press } from '../../../sdk/testing/input.ts';
import type { MetricChart } from '../../../platform/core/adkTypes.ts';
import { VizSparkline } from '../../../ui/shared/dataviz/VizParts.tsx';
import { VIZ_DOT_R, VIZ_INK } from '../../../ui/shared/dataviz/viz.ts';
import { ACC_CARD_FILL } from '../../../ui/shared/card.ts';
import { CHART_INKS, readInks } from '../live/chartCanvas.ts';
import { MetricChartCard, formatMetricTime, formatMetricValue } from '../MetricChartCard.tsx';

const run = (step: () => Promise<void>) => act(step);
const flush = () => act(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));

type Op = { op: 'stroke' | 'fill'; path: [string, ...number[]][]; strokeStyle: unknown; fillStyle: unknown; lineWidth: number; dash: number[] };
let frame: Op[] = [];

/** A 2D context that records each stroke and fill with its path and style; a frame starts at `clearRect`. */
function recorder() {
  let path: [string, ...number[]][] = [];
  let dash: number[] = [];
  const ctx: Record<string, unknown> = {
    strokeStyle: '',
    fillStyle: '',
    lineWidth: 1,
    globalAlpha: 1,
    setTransform: () => {},
    clearRect: () => {
      frame = [];
    },
    save: () => {},
    restore: () => {},
    clip: () => {},
    rect: () => {},
    fillRect: () => {},
    closePath: () => {},
    quadraticCurveTo: () => {},
    setLineDash: (d: number[]) => {
      dash = d;
    },
    createLinearGradient: () => ({ addColorStop: () => {} }),
    measureText: (text: string) => ({ width: text.length * 7 }),
    font: '',
    beginPath: () => {
      path = [];
    },
    moveTo: (x: number, y: number) => path.push(['moveTo', x, y]),
    lineTo: (x: number, y: number) => path.push(['lineTo', x, y]),
    arc: (x: number, y: number, r: number) => path.push(['arc', x, y, r]),
    stroke: () => frame.push({ op: 'stroke', path: [...path], strokeStyle: ctx.strokeStyle, fillStyle: ctx.fillStyle, lineWidth: ctx.lineWidth as number, dash }),
    fill: () => frame.push({ op: 'fill', path: [...path], strokeStyle: ctx.strokeStyle, fillStyle: ctx.fillStyle, lineWidth: ctx.lineWidth as number, dash }),
  };
  return ctx;
}

const WIDTH = 600;
const BUCKETS = 12;
const times = Array.from({ length: BUCKETS }, (_, i) => new Date(Date.UTC(2026, 10, 24, 18, i * 5)).toISOString());
const chart: MetricChart = {
  id: 'latency',
  title: 'Request latency',
  unit: 'ms',
  kind: 'lines',
  series: [
    { name: 'p50', color: 'primary', points: times.map((time, i) => ({ time, value: 300 + 10 * i })) },
    { name: 'p95', color: 'primary', points: times.map((time, i) => ({ time, value: 900 + 20 * i })) },
  ],
};
// Lines: a 44px axis, 76px of end labels, so 480px of plot and 40px a bucket.
const center = (i: number) => 44 + 40 * (i + 0.5);
const HEIGHT = 180;

const guideOf = (ops: Op[]) => ops.filter((o) => o.op === 'stroke' && o.path.length === 2 && o.path[0][0] === 'moveTo' && o.path[0][1] === o.path[1][1] && o.path[0][2] === 0);
const ringsOf = (ops: Op[], x: number) => ops.filter((o) => o.op === 'stroke' && o.path.length === 1 && o.path[0][0] === 'arc' && o.path[0][1] === x);

const focusVisible = () => {
  const matches = Element.prototype.matches;
  vi.spyOn(Element.prototype, 'matches').mockImplementation(function (this: Element, selector: string) {
    return selector === ':focus-visible' ? true : matches.call(this, selector);
  });
};

beforeEach(() => {
  frame = [];
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(WIDTH);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => recorder() as unknown as CanvasRenderingContext2D);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('[one skim] on a metric chart card (canvas)', () => {
  const readout = () => document.querySelector('#m-title + span') as HTMLElement;
  const plot = () => document.querySelector('#m [role="img"]') as HTMLElement;
  const expectSkimAt = (i: number) => {
    const inks = readInks(document.querySelector('#m [data-ink]')!.parentElement)!;
    const guides = guideOf(frame);
    expect(guides).toHaveLength(1);
    expect(guides[0]).toMatchObject({ lineWidth: 1, strokeStyle: inks.baseline, dash: [] });
    expect(guides[0].path).toEqual([
      ['moveTo', center(i), 0],
      ['lineTo', center(i), HEIGHT],
    ]);
    const rings = ringsOf(frame, center(i));
    expect(rings).toHaveLength(chart.series.length);
    for (const ring of rings) {
      expect(ring.path[0][3]).toBe(VIZ_DOT_R);
      expect(ring).toMatchObject({ lineWidth: 2, strokeStyle: inks.surface });
    }
    const values = chart.series.map((s) => `${s.name} ${formatMetricValue(s.points[i].value!, chart.unit)}`).join(', ');
    expect(readout().textContent).toBe(`${formatMetricTime(times[i], '1h')}: ${values}`);
    expect(readout().className).toMatch(/(?:^|\s)h-5(?:\s|$)/);
    expect(readout().className).toMatch(/(?:^|\s)truncate(?:\s|$)/);
  };

  it('draws the guideline, a ringed dot on each line and the readout for the bucket under the pointer', async () => {
    render(<MetricChartCard id="m" chart={chart} range="1h" takeaway="p95 is steady" />);
    await flush();
    expect(guideOf(frame)).toEqual([]);
    expect(readout().textContent).toBe('p95 is steady');
    await hover(plot(), { at: { x: center(5), y: 90 } }, run);
    await flush();
    expectSkimAt(5);
    await leave(plot(), {}, run);
    await flush();
    expect(guideOf(frame)).toEqual([]);
    expect(readout().textContent).toBe('p95 is steady');
  });

  it('draws the same skim from the keyboard: focus on the latest bucket, then the arrows', async () => {
    focusVisible();
    render(<MetricChartCard id="m" chart={chart} range="1h" takeaway="p95 is steady" />);
    await flush();
    await act(async () => plot().focus());
    await flush();
    expectSkimAt(BUCKETS - 1);
    await press(document, 'ArrowLeft', run);
    await press(document, 'ArrowLeft', run);
    await flush();
    expectSkimAt(BUCKETS - 3);
    await press(document, 'Home', run);
    await flush();
    expectSkimAt(0);
    await press(document, 'Escape', run);
    await flush();
    expect(guideOf(frame)).toEqual([]);
  });
});

describe('[one skim] on a summary sparkline (SVG), with the same marks', () => {
  const values = [3, 4, 6, 5, 8, 7, 9];
  const Tile: React.FC = () => {
    const [skim, setSkim] = useState<number | null>(null);
    return (
      <div>
        <span data-testid="readout" className="block h-5 truncate">
          {skim === null ? 'resting detail' : `bucket ${skim} · ${values[skim]}`}
        </span>
        <VizSparkline values={values} label={chart.title} onSkim={setSkim} />
      </div>
    );
  };
  const readout = () => document.querySelector('[data-testid="readout"]')!.textContent;
  const spark = () => document.querySelector('[role="img"]') as HTMLElement;

  it('draws the guideline and the ringed dot from the canvas chart’s inks, by pointer and by keyboard', async () => {
    // One look on every Monitoring chart: the canvas resolves the same tokens the SVG paints.
    expect(CHART_INKS.baseline).toBe(VIZ_INK.baseline);
    expect(CHART_INKS.surface).toBe(ACC_CARD_FILL);
    focusVisible();
    render(<Tile />);
    // 7 values over 600px less the dot pad: bucket 3 sits at the middle.
    await hover(spark(), { at: { x: WIDTH / 2, y: 16 } }, run);
    const guide = document.querySelector('[data-viz-skim-guide]') as SVGLineElement;
    const dot = document.querySelector('[data-viz-skim-dot]') as SVGCircleElement;
    expect(guide.getAttribute('x1')).toBe(guide.getAttribute('x2'));
    expect(guide.getAttribute('stroke-width')).toBe('1');
    expect(guide.style.stroke).toBe(VIZ_INK.baseline);
    expect(dot.getAttribute('r')).toBe(String(VIZ_DOT_R));
    expect(dot.getAttribute('stroke-width')).toBe('2');
    expect(dot.style.stroke).toBe(ACC_CARD_FILL);
    expect(dot.getAttribute('cx')).toBe(guide.getAttribute('x1'));
    expect(readout()).toBe('bucket 3 · 5');
    await leave(spark(), {}, run);
    expect(document.querySelector('[data-viz-skim-guide]')).toBeNull();
    expect(readout()).toBe('resting detail');
    await act(async () => spark().focus());
    expect(readout()).toBe('bucket 6 · 9');
    await press(document, 'ArrowLeft', run);
    expect(readout()).toBe('bucket 5 · 7');
    expect(document.querySelector('[data-viz-skim-guide]')).not.toBeNull();
  });
});

describe('Monitoring chart formatting, integer axes, and sparse isolated points', () => {
  it('formats percent, uppercase K/M/B counts, and fractional-free discrete axes', () => {
    expect(formatMetricValue(0.95, '%')).toBe('0.95%');
    expect(formatMetricValue(12, '%')).toBe('12%');
    expect(formatMetricValue(0, '%')).toBe('0%');
    expect(formatMetricValue(2_500_000, 'Tokens')).toBe('2.5M');
    expect(formatMetricValue(500_000, 'Tokens')).toBe('500K');

    render(
      <MetricChartCard
        id="turns-int"
        range="1d"
        chart={{
          id: 'turns',
          title: 'Turns',
          unit: 'Turns',
          kind: 'bars',
          series: [{ name: 'turns', color: 'primary', points: [{ time: times[0], value: 9 }] }],
        }}
      />,
    );
    const yTexts = [...document.querySelectorAll('#turns-int [data-v]')].map((el) => el.textContent);
    expect(yTexts).toEqual(['0', '3', '6', '9']);
  });

  it('draws isolated finite points on sparse line charts and supports custom formatReadout', async () => {
    const sparseChart: MetricChart = {
      id: 'error-rate',
      title: 'Error rate',
      unit: 'ratio',
      kind: 'lines',
      series: [
        {
          name: 'Error rate',
          color: 'error',
          points: [
            { time: times[0], value: undefined },
            { time: times[1], value: 1 },
            { time: times[2], value: undefined },
            { time: times[3], value: 0 },
          ],
        },
      ],
    };
    render(
      <MetricChartCard
        id="sparse"
        range="1h"
        chart={sparseChart}
        takeaway="Peak 100% at 6:05 PM"
        formatReadout={(i) => (i === 1 ? '6:05 PM: 100% (1 of 1 request)' : null)}
      />,
    );
    await flush();
    const isolatedArcs = frame.filter((o) => o.op === 'fill' && o.path.some((p) => p[0] === 'arc' && p[3] === VIZ_DOT_R - 1));
    expect(isolatedArcs.length).toBeGreaterThanOrEqual(1);

    const plot = document.querySelector('#sparse [role="img"]') as HTMLElement;
    await hover(plot, { at: { x: 230, y: 90 } }, run);
    expect(document.querySelector('#sparse-title + span')!.textContent).toBe('6:05 PM: 100% (1 of 1 request)');
  });
});

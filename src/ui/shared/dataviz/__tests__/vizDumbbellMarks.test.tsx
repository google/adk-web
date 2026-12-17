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

// A dumbbell mark that knows its run draws as the run's lettered disc (the reference hollow,
// the others solid), discs that would overlap spread a pitch apart, and a keyed mark keeps its place when the order
// changes, trading letter and fill there, so it is clear which node is A and which is B.
import React from 'react';
import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { VIZ_RUN_MARK, VIZ_RUN_MARK_PITCH, VizDumbbell, VizRunMark, vizSpread, type VizDumbbellMark } from '../VizParts.tsx';
import { ADK_EXP_GLANCE } from '../../../../copy.ts';

const row = (marks: VizDumbbellMark[]) => [{ id: 'crit-score', label: 'score', marks, threshold: 0.8, readout: '', aria: 'score' }];
const draw = (marks: VizDumbbellMark[]) => (
  <ThemeProvider>
    <VizDumbbell id="sum" label={ADK_EXP_GLANCE} rows={row(marks)} />
  </ThemeProvider>
);
const marksOf = (c: HTMLElement) => [...c.querySelectorAll<HTMLElement>('[data-viz-dumbbell-mark]')];

describe('VizRunMark', () => {
  it('is the run badge’s size with its letter: the reference hollow, any other run solid ink', () => {
    const { container } = render(
      <>
        <VizRunMark letter="A" reference />
        <VizRunMark letter="B" />
      </>,
    );
    const [a, b] = [...container.querySelectorAll<HTMLElement>('[data-viz-run-mark]')];
    expect(a.textContent).toBe('A');
    expect(a.getAttribute('data-viz-run-mark')).toBe('reference');
    expect(a.style.width).toBe(`${VIZ_RUN_MARK}px`);
    expect(a.style.border).toContain('solid');
    expect(b.textContent).toBe('B');
    expect(b.getAttribute('data-viz-run-mark')).toBe('run');
    expect(b.style.background).toBe('var(--sys-color-on-surface)');
    expect(b.style.color).toBe('var(--sys-color-surface-bright)');
  });
});

describe('vizSpread', () => {
  it('leaves marks a pitch or more apart where their values put them', () => {
    expect(vizSpread([400, 100, null], 600, 24)).toEqual([400, 100, null]);
  });

  it('spreads crowded marks a pitch apart around their midpoint, the reference first on a tie', () => {
    const [a, b, c] = vizSpread([588, 558, 588], 600, 24) as number[];
    expect(c - a).toBeCloseTo(24);
    expect(a - b).toBeGreaterThanOrEqual(24);
    expect(a).toBeLessThan(c);
  });

  it('keeps every mark on the track', () => {
    const out = vizSpread([600, 600, 600], 600, 24) as number[];
    expect(Math.max(...out)).toBeLessThanOrEqual(600);
    expect(out[1] - out[0]).toBeCloseTo(24);
    const low = vizSpread([0, 0], 600, 24) as number[];
    expect(Math.min(...low)).toBeGreaterThanOrEqual(0);
  });

  it('uses a pitch that leaves both letters room', () => {
    expect(VIZ_RUN_MARK_PITCH - VIZ_RUN_MARK).toBeGreaterThanOrEqual(4);
  });
});

describe('VizDumbbell with lettered marks', () => {
  it('draws each run’s letter on its mark, A hollow and B solid', () => {
    const { container } = render(
      draw([
        { value: 0.92, label: 'A · 0.92', letter: 'A', key: 'run-8' },
        { value: 0.75, label: 'B · 0.75', letter: 'B', key: 'run-9', state: 'bad' },
      ]),
    );
    const marks = marksOf(container);
    expect(marks.map((m) => m.textContent)).toEqual(['A', 'B']);
    expect(marks.map((m) => m.querySelector('[data-viz-run-mark]')?.getAttribute('data-viz-run-mark'))).toEqual(['reference', 'run']);
    expect(container.querySelector('[data-viz-dumbbell-line="bad"]')).toBeTruthy();
  });

  it('keeps a keyed mark in place when the runs swap: it trades its letter and fill there', () => {
    const { container, rerender } = render(
      draw([
        { value: 0.92, label: 'A · 0.92', letter: 'A', key: 'run-8' },
        { value: 0.75, label: 'B · 0.75', letter: 'B', key: 'run-9' },
      ]),
    );
    const was = marksOf(container).find((m) => m.textContent === 'A')!;
    rerender(
      draw([
        { value: 0.75, label: 'A · 0.75', letter: 'A', key: 'run-9' },
        { value: 0.92, label: 'B · 0.92', letter: 'B', key: 'run-8' },
      ]),
    );
    expect(was.isConnected).toBe(true);
    expect(was.textContent).toBe('B');
    expect(was.querySelector('[data-viz-run-mark]')?.getAttribute('data-viz-run-mark')).toBe('run');
  });

  it('keeps the small ring and dot for marks with no letter', () => {
    const { container } = render(draw([{ value: 0.5, label: '0.5' }, { value: 0.7, label: '0.7' }]));
    expect(marksOf(container)).toHaveLength(0);
    expect(container.querySelector('[data-viz-run-mark]')).toBeNull();
  });

  it('scales unbounded domains per row instead of clamping values above 1.0 onto the right edge', () => {
    const { container } = render(
      <ThemeProvider>
        <VizDumbbell
          id="sum"
          label={ADK_EXP_GLANCE}
          rows={[
            {
              id: 'crit-duration',
              label: 'invocation_duration',
              domain: [0, 40],
              formatTick: (v) => (v === 0 ? '0' : `${v} s`),
              marks: [
                { value: 20, label: 'A · 20 s', letter: 'A', key: 'a' },
                { value: 30, label: 'B · 30 s', letter: 'B', key: 'b' },
              ],
              readout: '20.00 s → 30.00 s',
              aria: 'invocation_duration',
            },
            {
              id: 'crit-count',
              label: 'tool_call_count',
              domain: [0, 1],
              marks: [
                { value: 0.33, label: 'A · 0.33', letter: 'A', key: 'a' },
                { value: 0.33, label: 'B · 0.33', letter: 'B', key: 'b' },
              ],
              readout: '0.33 → 0.33',
              aria: 'tool_call_count',
            },
          ]}
        />
      </ThemeProvider>,
    );
    const durMarks = [...container.querySelectorAll<HTMLElement>('#sum-crit-duration [data-viz-dumbbell-mark]')];
    expect(durMarks.map((m) => m.style.left)).toEqual(['50%', '75%']);
    expect(container.querySelector('[data-viz-dumbbell-row-axis="crit-duration"]')?.textContent).toBe('020 s40 s');
    expect(container.querySelector('[data-viz-dumbbell-row-axis="crit-count"]')?.textContent).toBe('00.51.0');
  });
});

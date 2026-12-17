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

// The UI kit Data Viz values the charts share.
import { describe, expect, it } from 'vitest';
import {
  VIZ_DASH,
  VIZ_INK,
  VIZ_SERIES,
  VIZ_SERIES_RULE,
  VIZ_STATE_INK,
  VIZ_STROKE,
  VIZ_TONE_TEXT,
  vizIntegerScale,
  vizLeadIndex,
  vizNiceMax,
  vizOverSince,
  vizTicks,
  vizTone,
  vizTopRoundedBarPath,
} from '../viz.ts';

describe('accViz', () => {
  it('keeps the guide’s strokes and dashes', () => {
    expect(VIZ_STROKE).toEqual({ line: 2.5, spark: 2, reference: 1.5, hairline: 1 });
    expect(VIZ_DASH).toEqual({ grid: '1 3', forecast: '1 5', plan: '4 4' });
  });

  it('keeps accent steps and movement ink roles in one owner', () => {
    expect(VIZ_INK.accent).toBe('var(--sys-color-accent-fixed)');
    expect(VIZ_INK.accentStep).toContain('--sys-color-accent-fixed');
    expect(VIZ_INK.accentWash).toContain('--sys-color-accent-fixed');
    expect(VIZ_TONE_TEXT).toEqual({
      good: 'text-ui-positive',
      bad: 'text-ui-error',
      neutral: 'text-ui-on-surface-variant',
    });
  });

  it('colors a change by whether it is good news, not by its direction', () => {
    expect(vizTone('up', true)).toBe('good');
    expect(vizTone('up', false)).toBe('bad');
    expect(vizTone('down', false)).toBe('good');
    expect(vizTone('down', true)).toBe('bad');
    expect(vizTone('none', true)).toBe('neutral');
    // A change that is neither good nor bad stays in ink.
    expect(vizTone('up', null)).toBe('neutral');
  });

  it('ticks at nice steps', () => {
    expect(vizNiceMax(0.43)).toBe(0.5);
    expect(vizTicks(0.5)).toEqual([0, 0.1, 0.2, 0.3, 0.4, 0.5].map((v) => expect.closeTo(v, 9)));
    expect(vizTicks(200)).toEqual([0, 50, 100, 150, 200]);
    expect(vizTicks(20_000)).toEqual([0, 5_000, 10_000, 15_000, 20_000]);
  });

  it('computes whole-number integer scales and ticks for discrete count series', () => {
    for (const val of [0, 1, 2, 5, 7, 9, 10, 25, 100]) {
      const scale = vizIntegerScale(val);
      expect(scale.max).toBeGreaterThanOrEqual(Math.max(1, val));
      expect(scale.ticks[0]).toBe(0);
      expect(scale.ticks[scale.ticks.length - 1]).toBe(scale.max);
      expect(scale.ticks.every((t) => Number.isInteger(t))).toBe(true);
    }
    expect(vizIntegerScale(2)).toEqual({ max: 2, ticks: [0, 1, 2] });
    expect(vizIntegerScale(9)).toEqual({ max: 9, ticks: [0, 3, 6, 9] });
  });

  it('finds where the trailing run over a limit starts', () => {
    expect(vizOverSince([0.01, 0.06, 0.02, 0.07, 0.08], 0.05)).toBe(3);
    expect(vizOverSince([0.07, 0.08, 0.02], 0.05)).toBeNull();
    expect(vizOverSince([0.07, undefined, 0.08], 0.05)).toBe(2);
  });

  it('steps dashboard data through one family of blues (`[chart color]`)', () => {
    expect(VIZ_SERIES).toEqual([VIZ_INK.accent, VIZ_INK.accentStep, VIZ_INK.accentSoft]);
    expect(VIZ_INK.accentSoft).toContain('--sys-color-accent-fixed');
    expect(VIZ_INK.accentSoft).toContain('32%');
  });

  it('rules the lighter steps with 1px of the full step', () => {
    expect(VIZ_SERIES_RULE).toEqual({ stroke: VIZ_SERIES[0], width: 1 });
    expect(VIZ_SERIES_RULE.stroke).toBe(VIZ_INK.accent);
  });

  it('draws a bar path with rounded top corners', () => {
    expect(vizTopRoundedBarPath(2, 4, 10, 0, 3)).toBe('');
    expect(vizTopRoundedBarPath(2, 4, 0, 8, 3)).toBe('');
    expect(vizTopRoundedBarPath(2, 4, 10, 8, 0.4)).toBe('M2,4h10v8h-10Z');
    expect(vizTopRoundedBarPath(2, 4, 10, 8, 3)).toBe('M2,12 V7 Q2,4 5,4 H9 Q12,4 12,7 V12 Z');
  });

  it('keeps status ink for the state of one mark', () => {
    expect(VIZ_STATE_INK).toEqual({ bad: VIZ_INK.bad, warn: VIZ_INK.warning, good: VIZ_INK.good });
  });

  it('names one lead mark, never one of a tie', () => {
    expect(vizLeadIndex([3, 9, 4], 'max')).toBe(1);
    expect(vizLeadIndex([5, 5, 2], 'max')).toBe(-1);
    expect(vizLeadIndex([0, 0], 'max')).toBe(-1);
    expect(vizLeadIndex([1], 'max')).toBe(0);
    expect(vizLeadIndex([4, 2, 7], 'last')).toBe(2);
    expect(vizLeadIndex([4, 2, 0], 'last')).toBe(-1);
    expect(vizLeadIndex([4, 2, 7], 0)).toBe(0);
    expect(vizLeadIndex([0, 2, 7], 0)).toBe(-1);
    expect(vizLeadIndex([4, 2, 7], 9)).toBe(-1);
    expect(vizLeadIndex([4, 2, 7], 'none')).toBe(-1);
    expect(vizLeadIndex([], 'max')).toBe(-1);
  });
});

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

// The donut (`DonutShareChart`): a custom module's shares are of the full total, its "Other" row last, so the donut and
// the section's own Spend by model agree (UI review 2); the legend wraps under the ring in a narrow card and keeps model
// names whole there (UI review 7); a board's own fold says Other's share once.
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { customModuleReading, sectionBreakdownKey, type ViewCardSpec, type ViewMetricReading } from '../../../platform/views/index.ts';
import { DonutShareChart } from '../widgets/DonutShareWidget.tsx';
import { ACC_VIEW_DONUT_OTHER } from '../../../copy.ts';

afterEach(cleanup);

// Test fixtures: invented model names and the amounts the review measured (seven models, $11,521 in all).
const MODELS = ['model-alpha', 'model-beta', 'model-gamma-preview', 'model-delta', 'model-epsilon-lite', 'model-zeta', 'model-eta'];
const AMOUNTS = [3776, 3146, 2269, 794, 583, 520, 433];
const ROWS = MODELS.map((label, i) => ({ label, value: AMOUNTS[i]!, displayValue: `$${AMOUNTS[i]!.toLocaleString('en-US')}` }));
const TOTAL = AMOUNTS.reduce((a, b) => a + b, 0);
const TITLE = MODELS[0]!;

const draw = (reading: ViewMetricReading) =>
  render(
    <ThemeProvider>
      <DonutShareChart title={TITLE} reading={reading} total={false} />
    </ThemeProvider>,
  );

/** The legend's rows: name, then the amount and share text. */
const legend = () =>
  [...document.querySelectorAll('button')].map((b) => {
    const spans = b.querySelectorAll(':scope > span');
    return [spans[0]?.textContent ?? '', spans[1]?.textContent ?? ''];
  });

describe('DonutShareChart', () => {
  it('draws a custom module’s top 5 and Other, its shares of the full total (33%, not 36% of the top 5)', () => {
    const card: ViewCardSpec = { id: 'cm-d', kind: 'donut_share', metric: 'spend', groupBy: 'model', limit: 5, width: 'half' };
    const reading = customModuleReading(card, {
      fleet: {
        schema: 'fleet-metrics/v1',
        range: '7d',
        start: '',
        end: '',
        metrics: [{ id: 'spend', label: 'Spend', unit: 'usd', kind: 'flow', value: TOTAL, basis: { kind: 'measured', source: 'x' }, coverage: { measured: 1, in_scope: 1 } }],
        agents: [],
        notes: [],
      },
      sectionBreakdowns: { [sectionBreakdownKey('spend', 'model')]: ROWS },
    })!;
    draw(reading);
    const rows = legend();
    expect(rows.map(([name]) => name)).toEqual([...MODELS.slice(0, 5), ACC_VIEW_DONUT_OTHER]);
    expect(rows[0]![1]).toBe('$3,776 (33%)');
    expect(rows[1]![1]).toBe('$3,146 (27%)');
    expect(rows[2]![1]).toBe('$2,269 (20%)');
    expect(rows[3]![1]).toBe('$794 (7%)');
    expect(rows[4]![1]).toBe('$583 (5%)');
    // Other: the two smallest models' amount and share, last though it is larger than the fifth.
    expect(rows[5]![1]).toBe('$953 (8%)');
    expect(document.querySelectorAll('svg circle')).toHaveLength(1 + 6);
  });

  it('lets the legend wrap under the ring below a name-and-amount line, and cuts no name in the class list', () => {
    draw({ id: 'spend', provenance: 'live', value: TOTAL, displayValue: '$11.5K', breakdown: ROWS.slice(0, 3), basisLabel: '' });
    const legendColumn = document.querySelector('button')!.parentElement!;
    expect(legendColumn.className).toMatch(/min-w-\[17rem\]/);
    expect(legendColumn.parentElement!.className).toMatch(/flex-wrap/);
    // A name still too long for the card is cut by the owner with its whole value in a tooltip, never a native title.
    expect(document.querySelector('button [title]')).toBeNull();
    expect(document.querySelector('button')!.textContent).toContain('model-alpha');
  });

  it('folds a board reading of more than 5 rows into its top 4 and Other, and says Other’s share once', () => {
    draw({ id: 'spend', provenance: 'live', value: TOTAL, displayValue: '$11.5K', breakdown: ROWS, basisLabel: '' });
    const rows = legend();
    expect(rows.map(([name]) => name)).toEqual([...MODELS.slice(0, 4), ACC_VIEW_DONUT_OTHER]);
    const otherShare = Math.round(((583 + 520 + 433) / TOTAL) * 100);
    expect(rows[4]![1]).toBe(`${otherShare}%`);
  });
});

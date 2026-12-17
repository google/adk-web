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

// Hover card bodies are bullet points, not a table view: a header, an occasional subtitle, then the body text. Rendered on every owner that drew label | value rows: the kit card, the SDK pattern, the
// status card (Key metrics) and the fleet tables' metric card. The agents table's Stage card keeps its stages beside
// their states (`LifecycleMini`), the one table kept.
import React from 'react';
import { fireEvent, render } from '@testing-library/react';
import { AnimatePresence } from 'framer-motion';
import { beforeEach, describe, expect, it } from 'vitest';
import type { FleetMetric } from '../../../../hub/index.ts';
import { ACC_HV2_COL_SPEND, ACC_O28X_FLEET_MEDIAN, ACC_SCALE_DETAIL_MODEL, accO28xCardFact } from '../../../../copy.ts';
import { SDK_HOVER_TEST as T } from '../../../../copy/sdkHover.ts';
import { fleetMetricHoverOf } from '../../../../platform/metrics/readout/MetricReadout.tsx';
import { StatusCard, type Status } from '../../../../platform/shared/calm/StatusCard.tsx';
import { FleetHoverProvider } from '../../../../features/fleet/tables/FleetHoverCard.tsx';
import { HubMetricCell } from '../../../../features/fleet/tables/fleetTableParts.tsx';
import { HoverCard as PatternHoverCard } from '../../../../sdk/patterns/hover-card/HoverCard.tsx';
import { resetHoverQuietForTests } from '../../../tooltip/hoverQuiet.ts';
import { resetAccHoverForTests } from '../hover.ts';
import { HoverCard, useHoverCard } from '../hoverCard.tsx';
import { expectHoverAnatomy } from './hoverAnatomy.ts';

beforeEach(() => {
  resetHoverQuietForTests();
  resetAccHoverForTests();
});

/** What draws a label | value table: a definition list, a table, rows set apart to the two ends, or a column grid. */
const TABLE_VIEW = 'dl, table, [role="table"], [data-hover-rows], .justify-between, [class*="grid-cols-"]';

/** The body's facts, its bullets' words (or its one line), and anything in it that draws a table. */
function bodyOf(card: Element) {
  const body = card.querySelector<HTMLElement>('[data-hover-body]');
  expect(body, 'the card has a body').not.toBeNull();
  return {
    bullets: [...body!.querySelectorAll('[data-hover-bullet]')].map((b) => b.textContent),
    line: body!.querySelector('[data-hover-line]')?.textContent ?? null,
    tables: [...body!.querySelectorAll(TABLE_VIEW)].map((el) => `<${el.tagName.toLowerCase()} class="${el.getAttribute('class') ?? ''}">`),
  };
}

const ERROR_RATE: FleetMetric = {
  id: 'error_rate',
  label: 'Error rate',
  unit: 'ratio',
  kind: 'ratio',
  value: 0.008,
  previous_value: 0.005,
  delta: 0.003,
  basis: {
    kind: 'measured',
    source: 'cloud_monitoring',
    label: '5xx / requests · Cloud Monitoring',
    caveats: ['Streaming requests report status on stream open.'],
  },
  coverage: { measured: 343, in_scope: 354 },
};

describe('[hover card body] a hover card states its facts as text, never as a table', () => {
  it('the Key metrics card: the window as its subtitle, then basis, coverage and the prior figure as bullets, with no footnote', () => {
    const status: Status = { id: 'err', title: 'Error rate', value: '0.8%', hover: fleetMetricHoverOf(ERROR_RATE, '7d') };
    render(<StatusCard frame="cell" status={status} />);
    fireEvent.pointerEnter(document.querySelector('#err [data-acc-status-hover-trigger="figure"]')!, { pointerType: 'mouse' });
    const card = document.querySelector<HTMLElement>('[data-acc-status-hovercard]')!;
    expectHoverAnatomy(card.firstElementChild as HTMLElement);
    expect(card.querySelector('[data-hover-title]')?.textContent).toBe('Error rate');
    expect(card.querySelector('[data-hover-meta]')?.textContent).toBe('Last 7 days');
    const { bullets, tables } = bodyOf(card);
    expect(bullets).toEqual(['Measured: 5xx / requests · Cloud Monitoring', '343 of 354 agents measured', '0.5% in the prior 7 days']);
    expect(tables).toEqual([]);
    expect(card.textContent).not.toContain('Streaming requests report status on stream open.');
  });

  it('the fleet tables’ metric card: the metric, its window, then its facts; no figure, chart or rows', () => {
    render(
      <FleetHoverProvider>
        <HubMetricCell hoverKey="cost-a" metric="cost" text="$3.38" title={ACC_HV2_COL_SPEND} medianText="$2.10" modelName="gemini-2.5-flash" deltaRatio={0.12} />
      </FleetHoverProvider>,
    );
    fireEvent.pointerEnter(document.querySelector('[data-fleet-hover="cost-a"]')!);
    const card = document.querySelector<HTMLElement>('[data-hovercard="metric-cost"]')!;
    expectHoverAnatomy(card);
    expect(card.querySelector('[data-hover-title]')?.textContent).toBe(ACC_HV2_COL_SPEND);
    expect(card.querySelector('[data-hover-meta]')?.textContent).toBe('This month');
    const { bullets, tables } = bodyOf(card);
    expect(bullets).toHaveLength(3);
    expect(bullets.slice(1)).toEqual([accO28xCardFact(ACC_O28X_FLEET_MEDIAN, '$2.10'), accO28xCardFact(ACC_SCALE_DETAIL_MODEL, 'gemini-2.5-flash')]);
    expect(tables).toEqual([]);
    expect(card.querySelector('svg:not([aria-hidden]), [data-hovercard-value]')).toBeNull();
    expect(card.textContent).not.toContain('$3.38');
  });

  it('the kit card and the SDK pattern draw facts as bullets, and one fact as a plain line', () => {
    const KitHost: React.FC = () => {
      const [anchor, setAnchor] = React.useState<HTMLElement | null>(null);
      const hover = useHoverCard();
      return (
        <>
          <span ref={setAnchor} data-trigger="" onPointerEnter={(e) => hover.enter(e.currentTarget)} />
          <AnimatePresence>
            {hover.open && anchor && (
              <HoverCard title={T.spend} meta="Last 7 days" bullets={['9.7K per day', '68K this week']} anchor={anchor} marker="data-kit-card" onPointerEnter={hover.hold} onPointerLeave={hover.leave} />
            )}
          </AnimatePresence>
        </>
      );
    };
    render(<KitHost />);
    fireEvent.pointerEnter(document.querySelector('[data-trigger]')!);
    const kit = bodyOf(document.querySelector('[data-kit-card]')!);
    expect(kit.bullets).toEqual(['9.7K per day', '68K this week']);
    expect(kit.tables).toEqual([]);

    render(<PatternHoverCard defaultOpen title={T.spend} bullets={[T.model]} marker="data-pattern-card" trigger={(props) => <button type="button" {...props} />} />);
    const pattern = bodyOf(document.querySelector('[data-pattern-card]')!);
    expect(pattern.line).toBe(T.model);
    expect(pattern.bullets).toEqual([]);
    expect(pattern.tables).toEqual([]);
  });
});

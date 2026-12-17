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

// Guards `[figure subtext no repeat]` (`rules/figure-subtext-no-repeat.md`), recorded from 2026-11-30 UI SDK
// rule on `ExtensionHomeModule` (`StatusCard.tsx:408`):
// A metric card, status card, or stat tile's subtext never repeats the hero figure shown beside or above it (for
// example, "2" + "agents with issues", never "2" + "2 agents with issues"). Denominators ("of 4 agents"), distinct
// contexts ("in 2 projects"), and differing sub-counts ("2 in last 7 days" beside "5") stay.
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { ThemeProvider } from '../../contexts/ThemeContext.tsx';
import { ACC_CARD_FIGURE, ACC_CARD_MUTED } from '../../ui/shared/card.ts';
import { StatusCard, type Status } from '../../platform/shared/calm/StatusCard.tsx';
import { StatusGrid } from '../../platform/shared/calm/StatusGrid.tsx';
import { setSdkStrict } from '../../sdk/core/kernel/dev.ts';
import { elementRepeatsFigure, repeatsFigure, restTextOf } from '../../sdk/core/text/restText.ts';
import { metricGridTreatment } from '../../sdk/patterns/metric-grid/treatment.ts';
import { TileGroup, TileGroupTile } from '../../sdk/patterns/tile-group/TileGroup.tsx';
import { tileGroupTreatment } from '../../sdk/patterns/tile-group/treatment.ts';
import { checkTreatment } from '../../sdk/testing/treatment.ts';
import { demo as metricGridDemo } from '../../sdk/gallery/demos/metricGrid.demo.tsx';
import { demo as tileGroupDemo } from '../../sdk/gallery/demos/tileGroup.demo.tsx';
import { TracesSummary } from '../../features/traces/list/TracesSummary.tsx';
import type { ListSummary } from '../../features/traces/list/listModel.ts';
import { accFleetEnvsDetail } from '../../copy.ts';

afterEach(() => {
  setSdkStrict(false);
  cleanup();
  document.body.innerHTML = '';
});

// Test fixture strings, not product copy.
const T = {
  summary: 'Summary',
  envsTitle: 'Project environments',
  badEnvsDetail: '3 GCP projects · 8 active targets',
  badMeterDetail: '$4.10 of the $20.00 daily cap.',
  fig3: '3',
} as const;

const status = (overrides: Partial<Status> = {}): Status => ({
  id: 'guard-status',
  title: 'Needs attention',
  value: '2',
  ...overrides,
});

describe('[figure subtext no repeat] UI SDK figure cards and stat tiles forbid redundant hero figures in subtext', () => {
  it('enforces the rule in StatusCard (strict SDK error and data-sdk-figure-repeat) for detail and child subtext', () => {
    setSdkStrict(true);

    // Clean cards: no repeated hero figure, denominators and distinct contexts pass.
    const clean = render(
      <ThemeProvider>
        <StatusCard frame="cell" status={status({ id: 'ok-1', value: '2', detail: 'agents with issues' })} />
        <StatusCard frame="cell" status={status({ id: 'ok-2', value: '4', detail: 'of 4 agents' })} />
        <StatusCard frame="cell" status={status({ id: 'ok-3', value: '2', detail: 'in 2 projects' })} />
        <StatusCard frame="cell" status={status({ id: 'ok-4', value: '5', detail: '2 in last 7 days' })} />
      </ThemeProvider>,
    );
    expect(clean.container.querySelector('[data-sdk-figure-repeat="true"]')).toBeNull();
    clean.unmount();

    // Redundant Status.detail throws under setSdkStrict(true).
    expect(() =>
      render(
        <ThemeProvider>
          <StatusCard frame="cell" status={status({ id: 'bad-detail', value: '2', detail: '2 agents with issues' })} />
        </ThemeProvider>,
      ),
    ).toThrow(/\[figure subtext no repeat\]/);
    cleanup();

    // Redundant child muted line (e.g. a MeterTile detail repeating its figure) also throws under setSdkStrict(true).
    expect(() =>
      render(
        <ThemeProvider>
          <StatusCard frame="cell" status={status({ id: 'bad-child', value: '$4.10', detail: 'of $20.00' })}>
            <p className="mt-3 body-small text-ui-on-surface-variant">{T.badMeterDetail}</p>
          </StatusCard>
        </ThemeProvider>,
      ),
    ).toThrow(/\[figure subtext no repeat\]/);
    cleanup();

    // Non-strict mode marks the card with data-sdk-figure-repeat="true".
    setSdkStrict(false);
    const marked = render(
      <ThemeProvider>
        <StatusCard frame="cell" status={status({ id: 'bad-marked', value: '2', detail: '2 agents with issues' })} />
      </ThemeProvider>,
    );
    expect(marked.container.querySelector('#bad-marked')?.getAttribute('data-sdk-figure-repeat')).toBe('true');
  });

  it('enforces the rule in metricGridTreatment and tileGroupTreatment contracts', () => {
    // Clean StatusGrid passes metricGridTreatment.
    const cleanGrid = render(
      <ThemeProvider>
        <StatusGrid
          statuses={[
            status({ id: 'g-1', value: '2', detail: 'agents with issues' }),
            status({ id: 'g-2', value: '$4.10', detail: 'of $20.00' }),
          ]}
          onReorder={() => undefined}
        />
      </ThemeProvider>,
    );
    expect(checkTreatment(cleanGrid.container, metricGridTreatment).failures).toEqual([]);
    cleanGrid.unmount();

    // Canary violation fails metricGridTreatment.
    const badGrid = render(
      <ThemeProvider>
        <StatusGrid
          statuses={[
            status({ id: 'b-1', value: '2', detail: '2 agents with issues' }),
            status({ id: 'b-2', value: '$4.10', detail: 'of $20.00' }),
          ]}
          onReorder={() => undefined}
        />
      </ThemeProvider>,
    );
    expect(checkTreatment(badGrid.container, metricGridTreatment).failures.map((f) => f.message).join('\n')).toContain('[figure subtext no repeat]');
    badGrid.unmount();

    // Clean TileGroup passes tileGroupTreatment and strict mode.
    setSdkStrict(true);
    const cleanTiles = render(
      <TileGroup label={T.summary}>
        <TileGroupTile id="t-1" title={T.envsTitle}>
          <span className={ACC_CARD_FIGURE}>{T.fig3}</span>
          <span className={ACC_CARD_MUTED}>{accFleetEnvsDetail(3, 8)}</span>
        </TileGroupTile>
      </TileGroup>,
    );
    expect(checkTreatment(cleanTiles.container, tileGroupTreatment).failures).toEqual([]);
    cleanTiles.unmount();

    // Canary violation throws under setSdkStrict(true) and fails tileGroupTreatment.
    expect(() =>
      render(
        <TileGroup label={T.summary}>
          <TileGroupTile id="t-bad-strict" title={T.envsTitle}>
            <span className={ACC_CARD_FIGURE}>{T.fig3}</span>
            <span className={ACC_CARD_MUTED}>{T.badEnvsDetail}</span>
          </TileGroupTile>
        </TileGroup>,
      ),
    ).toThrow(/\[figure subtext no repeat\]/);
    cleanup();

    setSdkStrict(false);
    const badTiles = render(
      <TileGroup label={T.summary}>
        <TileGroupTile id="t-bad" title={T.envsTitle}>
          <span className={ACC_CARD_FIGURE}>{T.fig3}</span>
          <span className={ACC_CARD_MUTED}>{T.badEnvsDetail}</span>
        </TileGroupTile>
      </TileGroup>,
    );
    expect(checkTreatment(badTiles.container, tileGroupTreatment).failures.map((f) => f.message).join('\n')).toContain('[figure subtext no repeat]');
  });

  it('holds across TracesSummary, FleetMatrix copy, and SDK gallery demos', () => {
    setSdkStrict(true);

    // 1. TracesSummary: both all-finished (finished === runs) and partial-finished states.
    const makeSummary = (runs: number, finished: number): ListSummary => ({
      runs,
      finished,
      successRate: 1,
      medianCost: 0.04,
      totalCost: 1.68,
      p95Duration: 1200,
      medianDuration: 600,
      tokens: 12000,
      cachedShare: 0.25,
      series: { runs: [runs], successRate: [1], medianCost: [0.04], p95Duration: [1200], tokens: [12000] },
    });
    for (const s of [makeSummary(42, 42), makeSummary(42, 38), makeSummary(1, 1)]) {
      const r = render(<TracesSummary id="guard-traces" summary={s} />);
      expect(checkTreatment(r.container, tileGroupTreatment).failures).toEqual([]);
      r.unmount();
    }

    // 3. FleetMatrix Project environments copy (singular and plural).
    expect(repeatsFigure('1', accFleetEnvsDetail(1, 2))).toBe(false);
    expect(repeatsFigure('3', accFleetEnvsDetail(3, 8))).toBe(false);

    // 5. SDK gallery demos pass both contracts and strict figure checks.
    const mg = render(<metricGridDemo.Component />);
    expect(checkTreatment(mg.container, metricGridTreatment).failures).toEqual([]);
    for (const cell of mg.container.querySelectorAll('[data-sdk-part="metric-grid-cell"]')) {
      expect(elementRepeatsFigure(cell)).toBeNull();
    }
    mg.unmount();

    const tg = render(<tileGroupDemo.Component />);
    expect(checkTreatment(tg.container, tileGroupTreatment).failures).toEqual([]);
    for (const tile of tg.container.querySelectorAll('[data-sdk-part="tile-group-tile"]')) {
      expect(elementRepeatsFigure(tile)).toBeNull();
    }
    tg.unmount();

    // 6. restTextOf validates figure when supplied.
    expect(() => restTextOf({ figure: '2', context: 'agents with issues' })).not.toThrow();
  });
});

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

// Guards `[figure unit no header repeat]` and `[figure subtext no redundant]` (`rules/figure-subtext-no-repeat.md`),
// recorded from 2026-11-30 UI SDK page feedback on `/sample/?scenario=enterprise#/` (`ExtensionHomeModule`,
// `StatusCard.tsx:410` and `TruncatedText`):
// 1. A metric/figure card's value or unit never repeats a counted noun already named in its header
//    ("People reached (24 h)" -> "1,252", never "1,252 people"; "Published agents" -> "3", never "3 agents").
// 2. Redundant subtext ("3 reachable now", "5193 ok · 22 failed", "Across every channel", "Every reply delivered")
//    is omitted outright — never shown at rest and never moved into a hover tooltip.
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { ThemeProvider } from '../../contexts/ThemeContext.tsx';
import { ACC_CARD_FIGURE, ACC_CARD_MUTED } from '../../ui/shared/card.ts';
import { StatusCard, type Status } from '../../platform/shared/calm/StatusCard.tsx';
import { StatusGrid } from '../../platform/shared/calm/StatusGrid.tsx';
import { AgentPanelBlocks, scorecardFigure } from '../../platform/extensions/AgentPanelBlocks.tsx';
import { setSdkStrict } from '../../sdk/core/kernel/dev.ts';
import {
  elementHasRedundantSubtext,
  elementRepeatsHeaderUnit,
} from '../../sdk/core/text/restText.ts';
import { metricGridTreatment } from '../../sdk/patterns/metric-grid/treatment.ts';
import { TileGroup, TileGroupTile } from '../../sdk/patterns/tile-group/TileGroup.tsx';
import { tileGroupTreatment } from '../../sdk/patterns/tile-group/treatment.ts';
import { checkTreatment } from '../../sdk/testing/treatment.ts';
import { demo as metricGridDemo } from '../../sdk/gallery/demos/metricGrid.demo.tsx';
import { demo as tileGroupDemo } from '../../sdk/gallery/demos/tileGroup.demo.tsx';

afterEach(() => {
  setSdkStrict(false);
  cleanup();
  document.body.innerHTML = '';
});

const T = {
  groupLabel: 'Channels summary',
  peopleTitle: 'People reached (24 h)',
  peopleFigure: '1,252',
  badPeopleFigure: '1,252 people',
  badScope: 'Across every channel',
} as const;

const status = (overrides: Partial<Status> = {}): Status => ({
  id: 'guard-card',
  title: T.peopleTitle,
  value: T.peopleFigure,
  ...overrides,
});

describe('[figure unit no header repeat] & [figure subtext no redundant] UI SDK figure card rules', () => {
  it('enforces header-unit and redundant subtext/hover rules in StatusCard (strict throw + data attributes)', () => {
    setSdkStrict(true);

    // Clean cards: bare figures, non-redundant units, denominators, distinct second metrics, and provenance coverage.
    const clean = render(
      <ThemeProvider>
        <StatusCard frame="cell" status={status({ id: 'ok-1', title: 'Published agents', value: '3' })} />
        <StatusCard frame="cell" status={status({ id: 'ok-2', title: 'Turns (24 h)', value: '5,215' })} />
        <StatusCard frame="cell" status={status({ id: 'ok-3', title: 'People reached (24 h)', value: '1,252' })} />
        <StatusCard frame="cell" status={status({ id: 'ok-4', title: 'Undelivered replies (24 h)', value: '0' })} />
        <StatusCard
          frame="cell"
          status={status({
            id: 'ok-5',
            title: 'Active deployments',
            value: '343',
            detail: 'of 354 agents',
            hover: { bullets: [{ text: '343 of 354 agents measured' }] },
          })}
        />
        <StatusCard frame="cell" status={status({ id: 'ok-6', title: 'First reply', value: '1.3 s', unit: 'p50', detail: 'p95 2.8 s' })} />
        <StatusCard frame="cell" status={status({ id: 'ok-7', title: 'Active reach', value: '353', unit: 'users', detail: '88 spaces' })} />
      </ThemeProvider>,
    );
    expect(clean.container.querySelector('[data-sdk-header-unit-repeat="true"]')).toBeNull();
    expect(clean.container.querySelector('[data-sdk-redundant-subtext]')).toBeNull();
    expect(clean.container.querySelector('[data-sdk-redundant-hover="true"]')).toBeNull();
    clean.unmount();

    // Header unit repeated inside value or unit prop throws under strict SDK mode.
    for (const bad of [
      status({ id: 'u-1', title: 'People reached (24 h)', value: '1,252 people' }),
      status({ id: 'u-2', title: 'People reached (24 h)', value: '1,252', unit: 'people' }),
      status({ id: 'u-3', title: 'Published agents', value: '3 agents' }),
      status({ id: 'u-4', title: 'Turns (24 h)', value: '5,215', unit: 'turns' }),
      status({ id: 'u-5', title: 'Undelivered replies (24 h)', value: '0', unit: 'replies' }),
    ]) {
      expect(() =>
        render(
          <ThemeProvider>
            <StatusCard frame="cell" status={bad} />
          </ThemeProvider>,
        ),
      ).toThrow(/\[figure unit no header repeat\]/);
      cleanup();
    }

    // All four redundant subtext classes throw at rest AND when moved into hover bullets.
    const redundantCases: Status[] = [
      status({ id: 'r-1', title: 'Published agents', value: '3', detail: '3 reachable now' }),
      status({ id: 'r-2', title: 'Turns (24 h)', value: '5,215', detail: '5193 ok · 22 failed' }),
      status({ id: 'r-3', title: 'People reached (24 h)', value: '1,252', detail: 'Across every channel' }),
      status({ id: 'r-4', title: 'Undelivered replies (24 h)', value: '0', detail: 'Every reply delivered' }),
    ];
    for (const bad of redundantCases) {
      expect(() =>
        render(
          <ThemeProvider>
            <StatusCard frame="cell" status={bad} />
          </ThemeProvider>,
        ),
      ).toThrow(/\[figure subtext no (?:repeat|redundant)\]/);
      cleanup();

      const movedToHover: Status = {
        id: `${bad.id}-hover`,
        title: bad.title,
        value: bad.value,
        hover: { bullets: [{ text: bad.detail! }] },
      };
      expect(() =>
        render(
          <ThemeProvider>
            <StatusCard frame="cell" status={movedToHover} />
          </ThemeProvider>,
        ),
      ).toThrow(/\[figure subtext no redundant\]/);
      cleanup();
    }

    // Non-strict mode marks the DOM attributes cleanly so treatment contracts catch them.
    setSdkStrict(false);
    const marked = render(
      <ThemeProvider>
        <StatusCard frame="cell" status={status({ id: 'm-unit', title: 'People reached (24 h)', value: '1,252 people' })} />
        <StatusCard frame="cell" status={status({ id: 'm-sub', title: 'People reached (24 h)', value: '1,252', detail: 'Across every channel' })} />
        <StatusCard
          frame="cell"
          status={status({
            id: 'm-hover',
            title: 'Undelivered replies (24 h)',
            value: '0',
            hover: { bullets: [{ text: 'Every reply delivered' }] },
          })}
        />
      </ThemeProvider>,
    );
    expect(marked.container.querySelector('#m-unit')?.getAttribute('data-sdk-header-unit-repeat')).toBe('true');
    expect(marked.container.querySelector('#m-sub')?.getAttribute('data-sdk-redundant-subtext')).toBe('generic-scope');
    expect(marked.container.querySelector('#m-hover')?.getAttribute('data-sdk-redundant-hover')).toBe('true');
  });

  it('fails metricGridTreatment and tileGroupTreatment on header-unit and redundant subtext canaries', () => {
    // Canary 1: StatusGrid with repeated header unit fails metricGridTreatment.
    const badUnitGrid = render(
      <ThemeProvider>
        <StatusGrid
          statuses={[
            status({ id: 'g-u1', title: 'People reached (24 h)', value: '1,252 people' }),
            status({ id: 'g-u2', title: 'Published agents', value: '3' }),
          ]}
          onReorder={() => undefined}
        />
      </ThemeProvider>,
    );
    expect(checkTreatment(badUnitGrid.container, metricGridTreatment).failures.map((f) => f.message).join('\n')).toContain(
      '[figure unit no header repeat]',
    );
    badUnitGrid.unmount();

    // Canary 2: StatusGrid with redundant ok/failed split or hover bullet fails metricGridTreatment.
    const badSubGrid = render(
      <ThemeProvider>
        <StatusGrid
          statuses={[
            status({ id: 'g-s1', title: 'Turns (24 h)', value: '5,215', detail: '5193 ok · 22 failed' }),
            status({ id: 'g-s2', title: 'Undelivered replies (24 h)', value: '0', hover: { bullets: [{ text: 'Every reply delivered' }] } }),
          ]}
          onReorder={() => undefined}
        />
      </ThemeProvider>,
    );
    expect(checkTreatment(badSubGrid.container, metricGridTreatment).failures.map((f) => f.message).join('\n')).toContain(
      '[figure subtext no redundant]',
    );
    badSubGrid.unmount();

    // Canary 3: TileGroupTile with repeated header unit fails tileGroupTreatment.
    const badUnitTiles = render(
      <TileGroup label={T.groupLabel}>
        <TileGroupTile id="t-unit" title={T.peopleTitle}>
          <span className={ACC_CARD_FIGURE}>{T.badPeopleFigure}</span>
        </TileGroupTile>
      </TileGroup>,
    );
    expect(checkTreatment(badUnitTiles.container, tileGroupTreatment).failures.map((f) => f.message).join('\n')).toContain(
      '[figure unit no header repeat]',
    );
    badUnitTiles.unmount();

    // Canary 4: TileGroupTile with redundant scope filler fails tileGroupTreatment.
    const badSubTiles = render(
      <TileGroup label={T.groupLabel}>
        <TileGroupTile id="t-sub" title={T.peopleTitle}>
          <span className={ACC_CARD_FIGURE}>{T.peopleFigure}</span>
          <span className={ACC_CARD_MUTED}>{T.badScope}</span>
        </TileGroupTile>
      </TileGroup>,
    );
    expect(checkTreatment(badSubTiles.container, tileGroupTreatment).failures.map((f) => f.message).join('\n')).toContain(
      '[figure subtext no redundant]',
    );
  });

  it('sanitizes external extension scorecards in scorecardFigure and AgentPanelBlocks at the boundary', () => {
    const rawItems = [
      { label: 'Published agents', value: 3, unit: 'agents', detail: '3 reachable now', tone: 'positive' as const },
      { label: 'Turns (24 h)', value: 5215, unit: 'turns', detail: '5193 ok · 22 failed' },
      { label: 'People reached (24 h)', value: 1252, unit: 'people', detail: 'Across every channel' },
      { label: 'Undelivered replies (24 h)', value: 0, unit: 'replies', detail: 'Every reply delivered' },
    ];

    // scorecardFigure (used by ExtensionHomeModule) strips redundant header units and drops redundant details.
    expect(rawItems.map(scorecardFigure)).toEqual([
      { title: 'Published agents', value: '3' },
      { title: 'Turns (24 h)', value: '5,215' },
      { title: 'People reached (24 h)', value: '1,252' },
      { title: 'Undelivered replies (24 h)', value: '0' },
    ]);

    // PanelScorecardsSection (used on extension Overview and agent Channels pages) applies the same boundary rule via StatusCards.
    const { container } = render(<AgentPanelBlocks id="guard-panel" blocks={[{ type: 'scorecards', items: rawItems }]} />);
    const tiles = [...container.querySelectorAll('[data-block="scorecards"] [data-acc-status-frame]')];
    expect(tiles).toHaveLength(4);
    for (const tile of tiles) {
      expect(elementRepeatsHeaderUnit(tile)).toBeNull();
      expect(elementHasRedundantSubtext(tile)).toBeNull();
      expect(tile.querySelector('[data-acc-status-unit]')).toBeNull();
    }
    expect(tiles.map((t) => t.textContent)).toEqual([
      'Published agents3',
      'Turns (24 h)5,215',
      'People reached (24 h)1,252',
      'Undelivered replies (24 h)0',
    ]);
  });

  it('holds across the SDK gallery demos', () => {
    setSdkStrict(true);
    // SDK gallery demos pass both contracts cleanly.
    const mg = render(<metricGridDemo.Component />);
    expect(checkTreatment(mg.container, metricGridTreatment).failures).toEqual([]);
    for (const cell of mg.container.querySelectorAll('[data-sdk-part="metric-grid-cell"]')) {
      expect(elementRepeatsHeaderUnit(cell)).toBeNull();
      expect(elementHasRedundantSubtext(cell)).toBeNull();
    }
    mg.unmount();

    const tg = render(<tileGroupDemo.Component />);
    expect(checkTreatment(tg.container, tileGroupTreatment).failures).toEqual([]);
    for (const tile of tg.container.querySelectorAll('[data-sdk-part="tile-group-tile"]')) {
      expect(elementRepeatsHeaderUnit(tile)).toBeNull();
      expect(elementHasRedundantSubtext(tile)).toBeNull();
    }
  });
});

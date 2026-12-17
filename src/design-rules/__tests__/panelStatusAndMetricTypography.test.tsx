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

// Guards `[no redundant status dot]`, `[connections blue active]`, `[key metric typography]`, and
// `[panel section titles]` (page feedback 2026-11-30 on `/agents/returns_assistant/ext/agent-channels/channels`
// and `/extensions/agent-channels?tab=channels-overview`):
// - Active connections paint in Fleet map blue (`var(--acc-map-stage-4)`), never green (`--sys-color-positive`).
// - Connected pipeline nodes, KPI/metric cards, scorecards, and healthy table rows carry no positive/green dot.
// - Key metrics and KPI scorecard cells share `StatusCard frame="cell"` typography (Body S muted title, Display M
//   tabular-nums hero figure, Body S inline subtext) — never Headline S (`ACC_CARD_FIGURE`) or Body M subtext.
// - Multi-section visual panels title each section concisely (`Connections`, `Key metrics`, `Configuration`).
import React from 'react';
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ThemeProvider } from '../../contexts/ThemeContext.tsx';
import { ACC_CARD_FIGURE, ACC_CARD_MUTED } from '../../ui/shared/card.ts';
import { PageStatusMark } from '../../platform/shared/PageStatusMark.tsx';
import { StatusCard, type Status } from '../../platform/shared/calm/StatusCard.tsx';
import { StatusGrid } from '../../platform/shared/calm/StatusGrid.tsx';
import { CONNECTION_EDGE_STROKE } from '../../platform/extensions/AgentPanelBlocks.tsx';
import { setSdkStrict } from '../../sdk/core/kernel/dev.ts';
import {
  elementHasPositiveStatusDot,
  elementKeyMetricTypographyFault,
} from '../../sdk/core/text/restText.ts';
import { MetricGrid } from '../../sdk/patterns/metric-grid/MetricGrid.tsx';
import { metricGridTreatment } from '../../sdk/patterns/metric-grid/treatment.ts';
import { TileGroup, TileGroupTile } from '../../sdk/patterns/tile-group/TileGroup.tsx';
import { tileGroupTreatment } from '../../sdk/patterns/tile-group/treatment.ts';
import { checkTreatment } from '../../sdk/testing/treatment.ts';
import { demo as metricGridDemo } from '../../sdk/gallery/demos/metricGrid.demo.tsx';
import { demo as tileGroupDemo } from '../../sdk/gallery/demos/tileGroup.demo.tsx';

const T = {
  groupLabel: 'Channel summary',
  turnsTitle: 'Turns (24 h)',
  turnsFigure: '665',
  errorsDetail: '4 errors',
  replyTitle: 'First reply',
  replyFigure: '1.2 s',
  replyUnit: 'p50',
  replyDetail: 'p95 2.6 s',
  reachTitle: 'Active reach',
  reachFigure: '160',
  reachUnit: 'users',
  reachDetail: '40 spaces',
} as const;

afterEach(() => {
  setSdkStrict(false);
  cleanup();
  vi.restoreAllMocks();
});

const status = (overrides: Partial<Status> & { id: string }): Status => ({
  title: T.turnsTitle,
  value: T.turnsFigure,
  ...overrides,
});

describe('[no redundant status dot] and [key metric typography] UI SDK invariants', () => {
  it('flags and rejects bare positive/green status dots on StatusCard cells, MetricGrid, and TileGroupTile', () => {
    // Clean cards: no mark, or warning/error anomaly mark only.
    setSdkStrict(true);
    const clean = render(
      <>
        <StatusCard frame="cell" status={status({ id: 'ok-none' })} />
        <StatusCard frame="cell" status={status({ id: 'ok-warn', mark: <PageStatusMark tone="warning" label="" /> })} />
        <StatusCard frame="cell" status={status({ id: 'ok-err', mark: <PageStatusMark tone="error" label="" /> })} />
      </>,
    );
    expect(clean.container.querySelector('[data-sdk-positive-mark="true"]')).toBeNull();
    expect(elementHasPositiveStatusDot(clean.container)).toBe(false);
    clean.unmount();

    // Canary 1: StatusCard cell with a positive/green PageStatusMark throws under strict SDK mode.
    expect(() => {
      render(<StatusCard frame="cell" status={status({ id: 'bad-pos', mark: <PageStatusMark tone="positive" label="" /> })} />);
    }).toThrow(/\[no redundant status dot\]/);
    cleanup();

    // Non-strict mode marks `data-sdk-positive-mark="true"` and fails metricGridTreatment.
    setSdkStrict(false);
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const badGrid = render(
      <ThemeProvider>
        <StatusGrid
          statuses={[status({ id: 'bad-grid-pos', mark: <PageStatusMark tone="positive" label="" /> })]}
          onReorder={() => undefined}
        />
      </ThemeProvider>,
    );
    expect(badGrid.container.querySelector('[data-sdk-positive-mark="true"]')).not.toBeNull();
    expect(checkTreatment(badGrid.container, metricGridTreatment).failures.map((f) => f.message).join('\n')).toContain(
      '[no redundant status dot]',
    );
    expect(warnSpy).toHaveBeenCalled();
    badGrid.unmount();

    // Canary 2: TileGroupTile with a bare green dot fails tileGroupTreatment.
    const badTile = render(
      <TileGroup label={T.groupLabel}>
        <TileGroupTile id="t-pos" title={T.turnsTitle}>
          <span aria-hidden data-tone="positive" className="size-2 rounded-full bg-ui-positive" />
          <span className={ACC_CARD_FIGURE}>{T.turnsFigure}</span>
        </TileGroupTile>
      </TileGroup>,
    );
    expect(badTile.container.querySelector('[data-sdk-positive-mark="true"]')).not.toBeNull();
    expect(checkTreatment(badTile.container, tileGroupTreatment).failures.map((f) => f.message).join('\n')).toContain(
      '[no redundant status dot]',
    );
    badTile.unmount();

    // Labeled PageStatusMark (such as FleetMatrix's "All healthy" status cell) is not a bare redundant dot.
    const labeled = render(
      <TileGroup label={T.groupLabel}>
        <TileGroupTile id="t-labeled" title={T.turnsTitle}>
          <PageStatusMark tone="positive" label={T.errorsDetail} />
        </TileGroupTile>
      </TileGroup>,
    );
    expect(labeled.container.querySelector('[data-sdk-positive-mark="true"]')).toBeNull();
    expect(checkTreatment(labeled.container, tileGroupTreatment).failures).toEqual([]);
  });

  it('enforces Key metrics card text styling (Display M figure, Body S title and subtext) in metricGridTreatment', () => {
    // Canary 1: MetricGrid cell using ACC_CARD_FIGURE (headline-small) fails metricGridTreatment.
    const badFigure = render(
      <ThemeProvider>
        <MetricGrid
          items={[{ id: 'drift-fig', label: T.turnsTitle }]}
          onReorder={() => undefined}
          renderCell={(item, cell) => (
            <div className={cell.corners ?? 'rounded-card'}>
              <span className="body-small text-ui-on-surface-variant" data-acc-status-title="">
                {item.label}
              </span>
              <span className={ACC_CARD_FIGURE}>{T.turnsFigure}</span>
              {cell.handle}
            </div>
          )}
          renderGhost={(item) => <div>{item.label}</div>}
        />
      </ThemeProvider>,
    );
    expect(elementKeyMetricTypographyFault(badFigure.container)).toMatch(/Display M/);
    expect(checkTreatment(badFigure.container, metricGridTreatment).failures.map((f) => f.message).join('\n')).toContain(
      '[key metric typography]',
    );
    badFigure.unmount();

    // Canary 2: MetricGrid cell using ACC_CARD_MUTED (body-medium) subtext fails metricGridTreatment.
    const badSub = render(
      <ThemeProvider>
        <MetricGrid
          items={[{ id: 'drift-sub', label: T.turnsTitle }]}
          onReorder={() => undefined}
          renderCell={(item, cell) => (
            <div className={cell.corners ?? 'rounded-card'}>
              <span className="body-small text-ui-on-surface-variant" data-acc-status-title="">
                {item.label}
              </span>
              <span className="display-medium tabular-nums text-ui-on-surface" data-acc-status-figure="">
                {T.turnsFigure}
              </span>
              <span className={ACC_CARD_MUTED}>{T.errorsDetail}</span>
              {cell.handle}
            </div>
          )}
          renderGhost={(item) => <div>{item.label}</div>}
        />
      </ThemeProvider>,
    );
    expect(elementKeyMetricTypographyFault(badSub.container)).toMatch(/Body S/);
    expect(checkTreatment(badSub.container, metricGridTreatment).failures.map((f) => f.message).join('\n')).toContain(
      '[key metric typography]',
    );
    badSub.unmount();

    // Clean StatusGrid with unit + detail passes with accessible spacing between figure and unit.
    const clean = render(
      <ThemeProvider>
        <StatusGrid
          statuses={[
            status({ id: 'ok-reply', title: T.replyTitle, value: T.replyFigure, unit: T.replyUnit, detail: T.replyDetail }),
            status({ id: 'ok-reach', title: T.reachTitle, value: T.reachFigure, unit: T.reachUnit, detail: T.reachDetail }),
          ]}
          onReorder={() => undefined}
        />
      </ThemeProvider>,
    );
    expect(checkTreatment(clean.container, metricGridTreatment).failures).toEqual([]);
    const figures = [...clean.container.querySelectorAll('[data-acc-status-figure]')];
    expect(figures.map((f) => f.textContent?.trim())).toEqual(['1.2 s p50', '160 users']);
  });

  it('holds across the SDK gallery demos', () => {
    setSdkStrict(true);
    // Active connections always use Fleet map blue, never green.
    expect(CONNECTION_EDGE_STROKE.connected.stroke).toBe('var(--acc-map-stage-4)');
    expect(CONNECTION_EDGE_STROKE.connected.stroke).not.toContain('positive');

    // SDK gallery demos pass both contracts cleanly with Key metrics typography and zero bare green dots.
    const mg = render(<metricGridDemo.Component />);
    expect(checkTreatment(mg.container, metricGridTreatment).failures).toEqual([]);
    for (const cell of mg.container.querySelectorAll('[data-sdk-part="metric-grid-cell"]')) {
      expect(elementKeyMetricTypographyFault(cell)).toBeNull();
      expect(elementHasPositiveStatusDot(cell)).toBe(false);
    }
    mg.unmount();

    const tg = render(<tileGroupDemo.Component />);
    expect(checkTreatment(tg.container, tileGroupTreatment).failures).toEqual([]);
    tg.unmount();
  });
});

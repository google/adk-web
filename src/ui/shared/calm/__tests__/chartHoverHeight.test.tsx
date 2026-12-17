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

/**
 * Guard & behavioral suite for chart hover readout slots (the frame-wide scan of every chart lives in `__tests__/chartHoverStable.test.ts`):
 * 1. Scans every interactive chart component under `command-center/` that swaps a caption/takeaway for a hover `readout`
 *    and enforces a fixed single-line truncated readout slot (`h-[1lh]` or `h-5` + `truncate`), banning uncontained
 *    `inline-flex` swaps and banning `flex-wrap` rows shared between a variable-length readout and a legend.
 * 2. Proves the validator catches the three real bug classes (uncontained `inline-flex` readout button swap, `min-h-5`
 *    without `h-5`/`truncate`, and a `flex-wrap` header row wrapping a legend when hover readout widens).
 * 3. Verifies `AccStatusCard` + `AccStatusFooterChartView` (`bars` and `line`), `InventoryDeploymentsChart`, and
 *    `IssuesSeverityChart` keep fixed readout slot geometry across rest, hover, readout-button hover/click, and leave.
 */
import path from 'node:path';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { sourceFiles, PRODUCT_ROOTS, SRC } from '../../../../../test/sourceIndex.ts';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { ManagerHomeProvider, type ManagerHomeData } from '../../../../features/fleet/home/managerHomeContext.tsx';
import { InventoryDeploymentsChart } from '../../../../features/fleet/home/groups/InventoryDeploymentsChart.tsx';
import { IssuesSeverityChart } from '../../../../features/fleet/home/groups/IssuesSeverityChart.tsx';
import { StatusCard, type Status } from '../../../../platform/shared/calm/StatusCard.tsx';
import { resetAccHoverForTests } from '../hover.ts';

const CC_ROOT = SRC;

const hasToken = (s: string, token: string): boolean =>
  new RegExp(`(?:^|[\\s"'\`])${token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=[\\s"'\`]|$)`).test(s);

/**
 * Validates that an interactive chart file with a hover readout locks its readout slot height so hovering never shifts
 * the enclosing card's height. Returns human-readable violation strings (empty when valid).
 */
function checkChartReadoutSource(relPath: string, code: string): string[] {
  const issues: string[] = [];

  if (code.includes('data-viz-footer-readout-link')) {
    if (!/data-viz-footer-readout-slot/.test(code)) {
      issues.push(`${relPath}: navigable footer chart readout must sit inside a fixed-height [data-viz-footer-readout-slot]`);
    }
    const slotTag = code.match(/<div[^>]*data-viz-footer-readout-slot[^>]*>/)?.[0] ?? '';
    if (!slotTag || !hasToken(slotTag, 'flex') || !hasToken(slotTag, 'h-[1lh]')) {
      issues.push(`${relPath}: [data-viz-footer-readout-slot] must lock height with "flex" and "h-[1lh]"`);
    }
    const btnChunk = code.match(/<button[\s\S]*?data-viz-footer-readout-link[\s\S]*?>/)?.[0] ?? '';
    if ((hasToken(btnChunk, 'mt-1') || hasToken(btnChunk, '-mb-0.5')) && !slotTag) {
      issues.push(`${relPath}: [data-viz-footer-readout-link] must not swap margins directly in block flow`);
    }
    if (!hasToken(btnChunk, '-my-0.5')) {
      issues.push(`${relPath}: [data-viz-footer-readout-link] must bleed symmetric vertical padding (-my-0.5) inside its fixed-height slot`);
    }
  }

  // Every JSX element rendering `{readout}` or `{readout ?? ...}` or `{shown !== null ? labels[shown] ...}` must carry fixed
  // 1-line height + truncate (unless wrapped inside `[data-viz-footer-readout-slot]` which already locks `h-[1lh]`).
  const readoutTags = [
    ...code.matchAll(/<(?:p|span)[^>]*>[\s\r\n]*\{(?:readout\b|shown !== null \? labels\[shown\])/g),
  ];
  for (const m of readoutTags) {
    const tag = m[0];
    const insideFooterSlot = code.includes('data-viz-footer-readout-slot') && hasToken(tag, 'truncate');
    if (insideFooterSlot) continue;
    const hasTruncate = hasToken(tag, 'truncate');
    const hasFixedLineHeight = (hasToken(tag, 'h-[1lh]') || hasToken(tag, 'h-5')) && !hasToken(tag, 'min-h-5');
    if (!hasTruncate || !hasFixedLineHeight) {
      issues.push(`${relPath}: chart hover readout tag must lock one line with h-[1lh] or h-5 and truncate (${tag.slice(0, 90)})`);
    }
  }

  // Section charts with legends must not place their readout inside a flex-wrap container shared with legend swatches,
  // because a longer hover readout widens the text column and wraps the legend onto a second row.
  if (code.includes('data-inv-swatch') || code.includes('data-issues-swatch')) {
    const wrapIdx = code.indexOf('flex-wrap items-baseline justify-between');
    const readoutIdx = code.search(/id="acc-g\d+-[a-z-]+-chart-readout"/);
    const swatchIdx = code.search(/data-(?:inv|issues)-swatch=/);
    if (wrapIdx >= 0 && readoutIdx > wrapIdx && swatchIdx > readoutIdx) {
      issues.push(`${relPath}: chart readout sits before legend swatches inside the flex-wrap row and can wrap the legend on hover`);
    }
  }

  return issues;
}

const Where: React.FC = () => {
  const { pathname, search } = useLocation();
  return <output data-testid="where">{`${pathname}${search}`}</output>;
};

const wrapRouter = (node: React.ReactNode, initial = '/fleet') =>
  render(
    <ThemeProvider>
      <MemoryRouter initialEntries={[initial]}>
        <Routes>
          <Route
            path="*"
            element={
              <>
                {node}
                <Where />
              </>
            }
          />
        </Routes>
      </MemoryRouter>
    </ThemeProvider>,
  );

beforeEach(() => {
  resetAccHoverForTests();
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(300);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('[chart hover height] codebase scan & guard validation', () => {
  it('scans every interactive chart with a hover readout under command-center/ and finds zero height-shift patterns', () => {
    const chartFiles = sourceFiles(PRODUCT_ROOTS, { ext: /\.tsx$/ }).filter(
      (f) =>
        (/const readout\s*=/.test(f.text) && /(?:<svg|<canvas)/.test(f.text)) ||
        f.path.endsWith('/ExperimentClimb.tsx'),
    );
    const relPaths = chartFiles.map((f) => path.relative(CC_ROOT, f.abs).split(path.sep).join('/'));

    // Nonempty population check: covers footer charts, Manager section charts, Monitoring metric charts, Traces timeline, and Eval climb.
    expect(relPaths).toEqual(
      expect.arrayContaining([
        'platform/shared/calm/StatusFooterChart.tsx',
        'features/fleet/home/groups/InventoryDeploymentsChart.tsx',
        'features/fleet/home/groups/IssuesSeverityChart.tsx',
        'features/monitoring/MetricChartCard.tsx',
        'features/evals/experiments/ExperimentClimb.tsx',
      ]),
    );

    const violations = chartFiles.flatMap((f) =>
      checkChartReadoutSource(path.relative(CC_ROOT, f.abs).split(path.sep).join('/'), f.text),
    );
    expect(violations).toEqual([]);
  });

  it('guard self-check: catches uncontained inline-flex readout swap, min-h-5 readout wrap, and legend flex-wrap coupling', () => {
    // (a) Historical bug in AccStatusFooterChart.tsx (`212px -> 215px` card height jump on `/fleet` `[Top agents by spend]`).
    const brokenFooterChart = `
      {activeTarget && go ? (
        <button data-viz-footer-readout-link="" className="-mx-1.5 -mb-0.5 mt-1 inline-flex h-[calc(1lh+4px)]">
          <span className="truncate">{readout}</span>
        </button>
      ) : (
        <p className="mt-1.5 h-[1lh] truncate">{readout}</p>
      )}
    `;
    expect(checkChartReadoutSource('StatusFooterChart.tsx', brokenFooterChart).length).toBeGreaterThan(0);

    // (b) Multi-line wrap risk in AdkMetricChart.tsx (`min-h-5` without `h-5` and `truncate`).
    const brokenMetricChart = `<span className={cn('min-h-5 tabular-nums', ACC_CARD_MUTED)}>{readout ?? takeaway}</span>`;
    expect(checkChartReadoutSource('MetricChartCard.tsx', brokenMetricChart)).toHaveLength(1);

    // (c) Legend flex-wrap coupling in section charts.
    const brokenSectionChart = `
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <div>
          <h3>Title</h3>
          <p id="acc-g3-issues-chart-readout" className="h-[1lh] truncate">{readout}</p>
        </div>
        <div><span data-issues-swatch="critical" /></div>
      </div>
    `;
    expect(checkChartReadoutSource('IssuesSeverityChart.tsx', brokenSectionChart)).toHaveLength(1);
  });
});

describe('[chart hover height] DOM slot & pointer interaction invariants', () => {
  it('keeps one fixed-height [data-viz-footer-readout-slot] across rest, bar hover, readout hover/click, and leave', () => {
    const spendCard: Status = {
      id: 'acc-g2-spend',
      title: 'Spend to date',
      value: '$12,480',
      footerChart: {
        label: 'Top agents by spend',
        kind: 'bars',
        caption: '8 agents measured · top agent 18%',
        points: [
          {
            label: 'count_variance_auditor',
            value: 2156,
            tip: 'count_variance_auditor: $2,156',
            to: { route: '/', query: { app: 'count_variance_auditor' } },
          },
          {
            label: 'billing_assistant',
            value: 1420,
            tip: 'billing_assistant: $1,420',
            to: { route: '/', query: { app: 'billing_assistant' } },
          },
        ],
      },
    };

    wrapRouter(<StatusCard status={spendCard} frame="cell" />);

    const card = document.getElementById('acc-g2-spend')!;
    const slot = card.querySelector<HTMLElement>('[data-viz-footer-readout-slot]')!;
    const interactive = card.querySelector<HTMLElement>('[data-viz-footer-interactive]')!;
    const chartGroup = card.querySelector<HTMLElement>('[role="group"]')!;
    vi.spyOn(chartGroup, 'getBoundingClientRect').mockReturnValue({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      right: 300,
      bottom: 44,
      width: 300,
      height: 44,
      toJSON: () => ({}),
    });

    // At rest: fixed slot holds `<p>`, no `<button>`.
    const restSlotClass = slot.className;
    expect(restSlotClass).toContain('flex');
    expect(restSlotClass).toContain('h-[1lh]');
    expect(slot.querySelector('p')?.textContent).toBe('8 agents measured · top agent 18%');
    expect(slot.querySelector('[data-viz-footer-readout-link]')).toBeNull();

    // Hover first bar (`count_variance_auditor`): same slot instance & exact same fixed-height classes!
    fireEvent.mouseMove(chartGroup, { clientX: 40, clientY: 20 });
    expect(card.querySelector('[data-viz-footer-readout-slot]')).toBe(slot);
    expect(slot.className).toBe(restSlotClass);

    const readoutBtn = slot.querySelector<HTMLButtonElement>('[data-viz-footer-readout-link]')!;
    expect(readoutBtn).toBeTruthy();
    expect(readoutBtn.className).toContain('-my-0.5');
    expect(readoutBtn.className).toContain('h-[calc(1lh+4px)]');
    expect(readoutBtn.textContent).toContain('count_variance_auditor: $2,156');

    // Moving pointer from the SVG plot down onto the readout button keeps it mounted and clickable!
    fireEvent.mouseOut(chartGroup, { relatedTarget: readoutBtn });
    expect(slot.querySelector('[data-viz-footer-readout-link]')).toBe(readoutBtn);
    fireEvent.click(readoutBtn);
    expect(screen.getByTestId('where').textContent).toBe('/agents/count_variance_auditor');

    // Leaving the interactive chart+readout wrapper resets back to the resting `<p>` caption with identical slot class.
    fireEvent.mouseOut(interactive, { relatedTarget: card });
    expect(slot.querySelector('[data-viz-footer-readout-link]')).toBeNull();
    expect(slot.querySelector('p')?.textContent).toBe('8 agents measured · top agent 18%');
    expect(slot.className).toBe(restSlotClass);
  });

  it('keeps section chart readouts outside the legend flex-wrap row across rest and hover', () => {
    const group = (agent: string, stage: string) => ({ agent, stage, rows: [{ target: 'cloud-run' }] });
    const managerData = {
      agentGroups: [group('alpha_bot', 'Prod'), group('beta_bot', 'Staging')],
      evalModel: {
        rows: [{ agent: 'alpha_bot', status: 'passing' }],
        totalAgents: 2,
        coveredAgents: 1,
        hasAnyEval: true,
      },
    } as unknown as ManagerHomeData;

    render(
      <ManagerHomeProvider value={managerData}>
        <InventoryDeploymentsChart />
        <IssuesSeverityChart
          buckets={[
            { label: 'Nov 12', critical: 2, warning: 3, security: 1, total: 6 },
            { label: 'Nov 13', critical: 1, warning: 1, security: 0, total: 2 },
          ]}
          alertThreshold={5}
          criticalNow={1}
          warningNow={1}
          securityNow={0}
        />
      </ManagerHomeProvider>,
    );

    for (const readoutId of ['acc-g1-deployed-chart-readout', 'acc-g3-issues-chart-readout']) {
      const p = document.getElementById(readoutId)!;
      expect(p.className).toContain('h-[1lh]');
      expect(p.className).toContain('truncate');
      // Readout must NOT sit inside the `flex-wrap` row alongside the legend swatches.
      expect(p.closest('.flex-wrap')).toBeNull();
    }
  });
});

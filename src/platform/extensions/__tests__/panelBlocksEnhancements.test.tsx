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

import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MotionConfig } from 'framer-motion';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { AgentPanelBlocks } from '../AgentPanelBlocks.tsx';
import { drawable } from '../agentPanelsSource.ts';
import { resetViewLayoutStoresForTests } from '../../views/viewLayoutStore.ts';
import type { PanelBlock, PanelRangeOption, PanelRangePlacement, PanelRangeStyle } from '../../../hub/index.ts';

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  resetViewLayoutStoresForTests();
});

const renderBlocks = (
  blocks: readonly PanelBlock[],
  props?: {
    reorderable?: boolean;
    ranges?: readonly PanelRangeOption[];
    defaultRange?: string;
    rangeStyle?: PanelRangeStyle;
    rangePlacement?: PanelRangePlacement;
    panelStorageKey?: string;
  },
) =>
  render(
    <MotionConfig reducedMotion="user">
      <ThemeProvider>
        <AgentPanelBlocks id="test-panel" blocks={blocks} {...props} />
      </ThemeProvider>
    </MotionConfig>,
  );

describe('AgentPanelBlocks enhancements', () => {
  it('switches table views via SubTabs and paginates rows', () => {
    const blocks: PanelBlock[] = [
      {
        type: 'table',
        title: 'Top models',
        columns: ['Model', 'Total'],
        rows: [
          ['gemini-2.5-pro', '12M'],
          ['claude-opus-4-6', '8M'],
          ['gpt-5', '3M'],
        ],
        row_icons: ['symbol:forum', 'symbol:chat_bubble', 'symbol:phone'],
        page_size: 2,
        default_view: '7d',
        views: [
          {
            id: '7d',
            label: '7d',
            rows: [
              ['gemini-2.5-pro', '12M'],
              ['claude-opus-4-6', '8M'],
              ['gpt-5', '3M'],
            ],
            row_icons: ['symbol:forum', 'symbol:chat_bubble', 'symbol:phone'],
          },
          {
            id: '30d',
            label: '30d',
            rows: [['gemini-2.5-flash', '90M']],
            row_icons: ['symbol:forum'],
          },
        ],
      },
    ];

    const { container } = renderBlocks(blocks);
    expect(screen.getByText('gemini-2.5-pro')).toBeTruthy();
    expect(screen.getByText('claude-opus-4-6')).toBeTruthy();
    expect(screen.queryByText('gpt-5')).toBeNull();
    expect(container.querySelector('[data-table-page-range]')?.textContent).toBe('1-2 of 3');

    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(screen.getByText('gpt-5')).toBeTruthy();
    expect(container.querySelector('[data-table-page-range]')?.textContent).toBe('3-3 of 3');

    fireEvent.click(screen.getByRole('tab', { name: '30d' }));
    expect(screen.getByText('gemini-2.5-flash')).toBeTruthy();
    expect(container.querySelector('[data-table-pagination]')).toBeNull();
  });

  it('sorts abbreviated metrics persistently and expands inline child rows with badges', () => {
    const blocks: PanelBlock[] = [
      {
        type: 'table',
        title: 'Active runs',
        columns: ['State', 'Name', 'Tokens'],
        sortable: true,
        rows: [
          ['IDLE', 'Beta run', '500K'],
          ['RUNNING', 'Alpha run', '2.5M'],
        ],
        row_keys: ['beta', 'alpha'],
        row_badges: [null, '1 error · 2 running'],
        row_children: [
          [],
          [{ cells: ['ERROR', 'Alpha run / sub-check', '120K'], tone: 'error', depth: 1 }],
        ],
      },
    ];

    const { container, unmount } = renderBlocks(blocks, { panelStorageKey: 'demo:runs' });
    expect(container.querySelector('[data-row-badge]')?.textContent).toBe('1 error · 2 running');
    expect(screen.queryByText('Alpha run / sub-check')).toBeNull();

    const expandBtn = container.querySelector('[data-row-expand="alpha"]') as HTMLButtonElement;
    expect(expandBtn).toBeTruthy();
    fireEvent.click(expandBtn);
    expect(screen.getByText('Alpha run / sub-check')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Tokens/i }));
    const firstRows = [...container.querySelectorAll('tbody tr:not([data-table-child-row])')];
    expect(within(firstRows[0] as HTMLElement).getByText('Alpha run')).toBeTruthy();

    // Sort persists in localStorage across remounts.
    unmount();
    const { container: second } = renderBlocks(blocks, { panelStorageKey: 'demo:runs' });
    const persistedRows = [...second.querySelectorAll('tbody tr')];
    expect(within(persistedRows[0] as HTMLElement).getByText('Alpha run')).toBeTruthy();
  });

  it('renders segmented scorecards, single-column row meters, and persists section reordering', () => {
    const blocks: PanelBlock[] = [
      {
        type: 'scorecards',
        title: 'Last 24 hours',
        items: [
          {
            label: 'Sessions',
            value: 40,
            unit: 'sessions',
            segments: [
              { label: 'Human', value: 10, detail: '10 (25%)', tone: 'positive' },
              { label: 'Automation', value: 30, detail: '30 (75%)', tone: 'accent' },
            ],
          },
        ],
      },
      {
        type: 'meter',
        title: 'Gemini Pro',
        label: 'Gemini Pro',
        value: 82,
        max: 100,
        unit: '%',
        detail: 'Resets in 2h',
        layout: 'row',
        section_title: 'Model quota',
      },
    ];

    const { container, unmount } = renderBlocks(blocks, {
      reorderable: true,
      panelStorageKey: 'demo:usage',
    });

    expect(container.querySelector('[data-scorecard-segments]')).toBeTruthy();
    expect(container.querySelector('[data-meter-layout="row"]')).toBeTruthy();
    expect(screen.getByText('82%')).toBeTruthy();
    expect(screen.queryByText(/82% left/i)).toBeNull();
    expect(screen.getByText('Model quota')).toBeTruthy();

    const sectionKeys = () =>
      [...container.querySelectorAll('[data-panel-section]')].map((el) => el.getAttribute('data-panel-section'));
    expect(container.querySelector('[data-section-move]')).toBeNull();
    expect(sectionKeys()).toEqual(['scorecards:last-24-hours', 'meters:model-quota']);

    // Reorder via core Move grip keyboard control and collapse via disclosure chevron.
    fireEvent.keyDown(screen.getByRole('button', { name: 'Move Model quota' }), { key: 'ArrowUp' });
    expect(sectionKeys()).toEqual(['meters:model-quota', 'scorecards:last-24-hours']);
    expect(window.localStorage.getItem('acc.views.layout.panel:demo:usage.order')).toBe(
      JSON.stringify(['meters:model-quota', 'scorecards:last-24-hours']),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Collapse Last 24 hours' }));
    expect(window.localStorage.getItem('acc.views.layout.panel:demo:usage.folded')).toBe(
      JSON.stringify(['scorecards:last-24-hours']),
    );

    unmount();
    resetViewLayoutStoresForTests();
    const { container: remounted } = renderBlocks(blocks, {
      reorderable: true,
      panelStorageKey: 'demo:usage',
    });
    const remountedKeys = [...remounted.querySelectorAll('[data-panel-section]')].map((el) =>
      el.getAttribute('data-panel-section'),
    );
    expect(remountedKeys).toEqual(['meters:model-quota', 'scorecards:last-24-hours']);
    expect(
      remounted
        .querySelector('[data-panel-section="scorecards:last-24-hours"]')
        ?.hasAttribute('data-panel-section-folded'),
    ).toBe(true);
  });

  it('renders panel-level RangeMenu driving line charts and range-matched tables while meters ignore the range selector', async () => {
    const blocks: PanelBlock[] = [
      {
        type: 'chart',
        title: 'Tokens',
        section_title: 'Usage over time',
        kind: 'line',
        unit: 'tokens',
        default_view: '7d',
        views: [
          {
            id: '1d',
            label: '1 day',
            bucket: 'hour',
            summary: '12.0K total · In 10.0K / Out 2.0K',
            series: [
              {
                name: 'Input',
                tone: 'accent',
                points: [
                  { t: '2026-12-10T00:00:00Z', label: '12 AM', v: 4000 },
                  { t: '2026-12-10T01:00:00Z', label: '1 AM', v: 6000 },
                ],
              },
              {
                name: 'Output',
                tone: 'positive',
                points: [
                  { t: '2026-12-10T00:00:00Z', label: '12 AM', v: 800 },
                  { t: '2026-12-10T01:00:00Z', label: '1 AM', v: 1200 },
                ],
              },
            ],
          },
          {
            id: '7d',
            label: '7 days',
            bucket: 'day',
            summary: '90.0K total · In 75.0K / Out 15.0K',
            series: [
              {
                name: 'Input',
                tone: 'accent',
                points: [
                  { t: '2026-12-08', label: 'Dec 8', v: 35000 },
                  { t: '2026-12-09', label: 'Dec 9', v: 40000 },
                ],
              },
            ],
          },
          {
            id: '30d',
            label: '30 days',
            bucket: 'day',
            summary: '420.0K total · In 350.0K / Out 70.0K',
            series: [
              {
                name: 'Input',
                tone: 'accent',
                points: [
                  { t: '2026-11-10', label: 'Nov 10', v: 150000 },
                  { t: '2026-12-09', label: 'Dec 9', v: 200000 },
                ],
              },
            ],
          },
        ],
      },
      {
        type: 'table',
        title: 'Top models',
        columns: ['Model', 'Total'],
        rows: [['gemini-7d', '90.0K']],
        views: [
          { id: '1d', label: '1 day', rows: [['gemini-1d', '12.0K']] },
          { id: '7d', label: '7 days', rows: [['gemini-7d', '90.0K']] },
          { id: '30d', label: '30 days', rows: [['gemini-30d', '420.0K']] },
        ],
      },
      {
        type: 'meter',
        title: 'Gemini 2.5 Pro',
        label: 'Gemini 2.5 Pro',
        value: 84,
        max: 100,
        unit: '%',
        tone: 'positive',
        detail: 'Resets in 2h',
        layout: 'row',
        section_title: 'Quota',
      },
    ];
    const validated = blocks.map(drawable).filter((b): b is PanelBlock => b !== null);
    expect(validated).toHaveLength(3);

    renderBlocks(validated, {
      reorderable: true,
      ranges: [
        { id: '1d', label: '1 day', timeframe: 'Last 24 hours, Dec 9 18:00 to Dec 10 18:00' },
        { id: '7d', label: '7 days', timeframe: 'Dec 3 to Dec 9, 2026' },
        { id: '30d', label: '30 days', timeframe: 'Nov 10 to Dec 9, 2026' },
      ],
      defaultRange: '7d',
      panelStorageKey: 'demo:usage-range',
    });

    expect(document.querySelector('[data-table-views]')).toBeNull();
    expect(document.querySelector('[data-panel-range-timeframe]')?.textContent).toBe('Dec 3 to Dec 9, 2026');
    expect(document.querySelector('[data-panel-chart]')?.getAttribute('data-panel-chart-view')).toBe('7d');
    expect(document.querySelector('[data-panel-chart]')?.getAttribute('data-panel-chart-bucket')).toBe('day');
    expect(screen.getByText('gemini-7d')).toBeTruthy();
    expect(screen.getByText('84%')).toBeTruthy();

    fireEvent.click(screen.getByRole('combobox', { name: /Time range/i }));
    fireEvent.click(screen.getByRole('option', { name: '1 day' }));
    await waitFor(() => {
      expect(document.querySelector('[data-panel-range-timeframe]')?.textContent).toBe(
        'Last 24 hours, Dec 9 18:00 to Dec 10 18:00',
      );
      expect(document.querySelector('[data-panel-chart]')?.getAttribute('data-panel-chart-view')).toBe('1d');
      expect(document.querySelector('[data-panel-chart]')?.getAttribute('data-panel-chart-bucket')).toBe('hour');
      expect(screen.getByText('gemini-1d')).toBeTruthy();
      expect(screen.getByText('84%')).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('combobox', { name: /Time range/i }));
    fireEvent.click(screen.getByRole('option', { name: '30 days' }));
    await waitFor(() => {
      expect(document.querySelector('[data-panel-range-timeframe]')?.textContent).toBe('Nov 10 to Dec 9, 2026');
      expect(document.querySelector('[data-panel-chart]')?.getAttribute('data-panel-chart-view')).toBe('30d');
      expect(screen.getByText('gemini-30d')).toBeTruthy();
      expect(screen.getByText('84%')).toBeTruthy();
    });
  });

  it('renders separate 16px-gapped chart cards, left-aligned SegmentedSwitch pills (falling back to dropdown for >5), and inline chart customize/reorder/dismiss/restore', async () => {
    const chartBlock = (id: string, title: string, summary7d: string, summary1d: string): PanelBlock => ({
      type: 'chart',
      id,
      title,
      section_title: 'Usage',
      customizable: true,
      kind: 'line',
      unit: 'tokens',
      default_view: '7d',
      views: [
        {
          id: '1d',
          label: '1d',
          bucket: 'hour',
          summary: summary1d,
          series: [{ name: 'Input', tone: 'accent', points: [{ t: '2026-12-10T00:00:00Z', label: '12 AM', v: 100 }] }],
        },
        {
          id: '7d',
          label: '7d',
          bucket: 'day',
          summary: summary7d,
          series: [{ name: 'Input', tone: 'accent', points: [{ t: '2026-12-10', label: 'Dec 10', v: 700 }] }],
        },
      ],
    });
    const blocks: PanelBlock[] = [
      chartBlock('tokens', 'Tokens', '700M', '100M'),
      chartBlock('sessions', 'Sessions', '120', '20'),
      chartBlock('by-origin', 'By origin', '60% automation', '40% automation'),
      chartBlock('per-session', 'Per session', '5.8M avg', '5.0M avg'),
      {
        type: 'table',
        title: 'Top models',
        columns: ['Model', 'Total'],
        rows: [['gemini-7d', '700M']],
        views: [
          { id: '1d', label: '1d', rows: [['gemini-1d', '100M']] },
          { id: '7d', label: '7d', rows: [['gemini-7d', '700M']] },
        ],
      },
    ];
    const validated = blocks.map(drawable).filter((b): b is PanelBlock => b !== null);
    expect(validated).toHaveLength(5);

    const ranges: PanelRangeOption[] = [
      { id: '1d', label: '1d', timeframe: 'Last 24 hours' },
      { id: '7d', label: '7d', timeframe: 'Dec 4 to Dec 10, 2026' },
      { id: '14d', label: '14d', timeframe: 'Nov 27 to Dec 10, 2026' },
      { id: '30d', label: '30d', timeframe: 'Nov 11 to Dec 10, 2026' },
    ];

    const { container, unmount } = renderBlocks(validated, {
      reorderable: true,
      ranges,
      defaultRange: '7d',
      rangeStyle: 'pills',
      rangePlacement: 'left',
      panelStorageKey: 'antigravity:usage',
    });

    // Separate chart cards using ConnectedColumns spacing="separate" (16px gap, no outer wrapping card).
    const chartGroup = container.querySelector('[data-panel-chart-group]') as HTMLElement;
    expect(chartGroup).toBeTruthy();
    expect(chartGroup.className).not.toContain('bg-ui-surface-bright');
    const columnsGrid = chartGroup.querySelector('[data-sdk-pattern="connected-cards"]') as HTMLElement;
    expect(columnsGrid.getAttribute('data-sdk-variant')).toBe('separate');
    expect(columnsGrid.className).toContain('gap-[var(--acc-card-gap,16px)]');
    expect(container.querySelectorAll('[data-panel-chart]')).toHaveLength(4);

    // Left-aligned sliding segmented pills live directly inside the Usage chart group, driving charts and table.
    const rangeBar = chartGroup.querySelector('[data-panel-range-bar]') as HTMLElement;
    expect(rangeBar).toBeTruthy();
    expect(rangeBar.getAttribute('data-panel-range-style')).toBe('pills');
    expect(rangeBar.getAttribute('data-panel-range-placement')).toBe('left');
    expect(within(rangeBar).getByRole('radiogroup', { name: 'Time range' })).toBeTruthy();
    expect(within(rangeBar).queryByRole('combobox')).toBeNull();
    fireEvent.click(within(rangeBar).getByRole('radio', { name: '1d' }));
    await waitFor(() => {
      expect(container.querySelector('[data-panel-chart]')?.getAttribute('data-panel-chart-view')).toBe('1d');
      expect(screen.getByText('gemini-1d')).toBeTruthy();
    });

    const chartOrder = () =>
      [...container.querySelectorAll('[data-acc-col]')].map((el) => el.getAttribute('data-acc-col'));
    expect(chartOrder()).toEqual(['tokens', 'sessions', 'by-origin', 'per-session']);

    // Keyboard reorder of charts persists via viewLayoutStore.
    fireEvent.keyDown(screen.getByRole('button', { name: 'Move Tokens' }), { key: 'ArrowRight' });
    expect(chartOrder()).toEqual(['sessions', 'tokens', 'by-origin', 'per-session']);

    // Enter inline edit, dismiss one chart, then Cancel to verify snapshot revert.
    fireEvent.click(screen.getByRole('button', { name: 'Edit Usage' }));
    expect(container.querySelector('[data-panel-section-edit-bar]')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Delete Per session' }));
    expect(chartOrder()).toEqual(['sessions', 'tokens', 'by-origin']);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel editing Usage' }));
    expect(chartOrder()).toEqual(['sessions', 'tokens', 'by-origin', 'per-session']);

    // Re-enter edit, dismiss Per session, Save, and confirm persistence across remount.
    fireEvent.click(screen.getByRole('button', { name: 'Edit Usage' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete Per session' }));
    expect(chartOrder()).toEqual(['sessions', 'tokens', 'by-origin']);
    fireEvent.click(screen.getByRole('button', { name: 'Save Usage' }));

    unmount();
    resetViewLayoutStoresForTests();
    const { container: remounted, unmount: unmount2 } = renderBlocks(validated, {
      reorderable: true,
      ranges,
      defaultRange: '7d',
      rangeStyle: 'pills',
      rangePlacement: 'left',
      panelStorageKey: 'antigravity:usage',
    });
    expect([...remounted.querySelectorAll('[data-acc-col]')].map((el) => el.getAttribute('data-acc-col'))).toEqual([
      'sessions',
      'tokens',
      'by-origin',
    ]);

    // Restore the dismissed chart from the Edit section ghost card menu.
    fireEvent.click(screen.getByRole('button', { name: 'Edit Usage' }));
    fireEvent.click(screen.getByRole('button', { name: 'Restore hidden charts in Usage' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: /Per session/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Save Usage' }));
    expect([...remounted.querySelectorAll('[data-acc-col]')].map((el) => el.getAttribute('data-acc-col'))).toEqual([
      'sessions',
      'tokens',
      'by-origin',
      'per-session',
    ]);
    unmount2();

    // More than 5 range choices falls back to RangeMenu dropdown even when rangeStyle="pills".
    const sixRanges: PanelRangeOption[] = ['1h', '6h', '1d', '7d', '14d', '30d'].map((id) => ({ id, label: id }));
    const { container: sixContainer } = renderBlocks(validated, {
      reorderable: true,
      ranges: sixRanges,
      defaultRange: '7d',
      rangeStyle: 'pills',
      rangePlacement: 'left',
      panelStorageKey: 'antigravity:usage-six',
    });
    expect(sixContainer.querySelector('[data-panel-range-bar]')?.getAttribute('data-panel-range-style')).toBe('dropdown');
    expect(within(sixContainer).getByRole('combobox', { name: /Time range/i })).toBeTruthy();
  });
});

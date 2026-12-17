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

// Hardened design guards for the 2026-12-04 to 2026-12-08 Homepage & view architecture rules:
// - SubTabs primary on-surface ink across active/inactive tabs and zero pill look.
// - CardConfigModal field order and omitted subtext/quick-describe/size controls.
// - 12-track full-width sibling-adjusting card resize (fillSpanRows and adjustRowSpansOnResize).
// - AddSectionSlot exclusions, Custom section tune icon + 2 ghost cards, staged hideIcon, tooltips, and pointer delete focus.
// - HomeTickRail global modules integration and opacity-only fade via useIsPresent().
// - /views/new 6-card blueprint gallery, zero Templates top-right submit, and 480px PanelHost YAML live preview.
// - OperationalBlock allowSearch={false} on Home AllAgentsTable.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { ThemeProvider } from '../../contexts/ThemeContext.tsx';
import { clearAgentsListCache } from '../../hub/agentsList.ts';
import { createFakeFleetHubClient } from '../../hub/testing/createFakeHubClient.ts';
import { PlatformQueryProvider, createTestQueryWrapper } from '../../platform/query/index.ts';
import { resetAccModeForTests, setAccMode } from '../../platform/shared/mode.ts';
import { SubTabs, type SubTab } from '../../platform/shared/SubTabs.tsx';
import {
  BUILTIN_VIEWS,
  SECTION_BLOCKS,
  clearViewLayout,
  resetCustomViews,
  resetViewLayoutStoresForTests,
  type ViewSpec,
} from '../../platform/views/index.ts';
import {
  ALL_CARD_SPAN_STEPS,
  adjustRowSpansOnResize,
  fillSpanRows,
} from '../../sdk/core/groups/cardSpans.ts';
import { SectionInlineEditBar } from '../../ui/shared/SectionInlineEditBar.tsx';
import { homeRailStopsOf } from '../../features/fleet/home/HomeTickRail.tsx';
import { addSectionSlotId } from '../../features/views/AddSectionSlot.tsx';
import { CardConfigModal } from '../../features/views/CardConfigModal.tsx';
import { NewViewPage } from '../../features/views/NewViewPage.tsx';
import { ViewCanvas } from '../../features/views/ViewCanvas.tsx';
import {
  ACC_ADD_SECTION_CUSTOM_OPTION,
  ACC_CARD_MODAL_SOURCE_LABEL,
  ACC_CUSTOM_MODULE_TITLE_FIELD,
  ACC_INLINE_ADD_DISCARD,
  ACC_INLINE_ADD_TRIGGER,
  ACC_INLINE_EDIT_CANCEL,
  ACC_INLINE_EDIT_SAVE,
  ACC_VIEW_TABS_LABEL,
} from '../../copy.ts';
import { readSource, SRC } from '../../../test/sourceIndex.ts';
import path from 'node:path';

vi.setConfig({ testTimeout: 30_000 });

const srcText = (rel: string) => readSource(path.join(SRC, rel));

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  clearAgentsListCache();
  resetAccModeForTests();
  setAccMode('builder');
  resetCustomViews();
  resetViewLayoutStoresForTests();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  resetAccModeForTests();
  clearViewLayout('builder');
  clearViewLayout('manager');
});

describe('[dec7 hardened rules] SubTabs primary ink and zero pill look', () => {
  const sampleTabs: readonly SubTab[] = [
    { key: 'all', title: 'All agents' },
    { key: 'fleet', title: 'Fleet overview', detail: 'Production' },
    { key: 'custom', title: 'Custom' },
  ];

  it('gives every active and inactive tab text-ui-on-surface across underline and fill looks while keeping detail muted', () => {
    for (const look of ['underline', 'fill'] as const) {
      render(
        <SubTabs
          id={`subtabs-${look}`}
          label={ACC_VIEW_TABS_LABEL}
          tabs={sampleTabs}
          current={sampleTabs[0]}
          onOpen={vi.fn()}
          look={look}
        />,
      );
      const renderedTabs = screen.getAllByRole('tab');
      expect(renderedTabs).toHaveLength(3);
      for (const tab of renderedTabs) {
        expect(tab.className, `${look}:${tab.textContent}`).toContain('text-ui-on-surface');
        expect(tab.className, `${look}:${tab.textContent}`).not.toContain('text-ui-on-surface-variant');
      }
      const detail = document.querySelector('[data-sdk-part="sub-tabs-detail"]');
      expect(detail).toBeTruthy();
      expect(detail!.className).toContain('text-ui-on-surface-variant');
      cleanup();
    }
  });

  it('removes look="pill" completely from SubTabs.tsx', () => {
    const subTabsSrc = srcText('platform/shared/SubTabs.tsx');
    expect(subTabsSrc).not.toMatch(/['"]pill['"]/);
    expect(subTabsSrc).not.toMatch(/\bPILL_TAB\b/);
  });
});

describe('[dec7 hardened rules] CardConfigModal structure', () => {
  it('renders Module title first, Data source selector, and omits lead subtext, quick-describe, and size controls', async () => {
    const client = createFakeFleetHubClient({ scenario: 'small', now: Date.UTC(2026, 10, 8) });
    const Wrapper = createTestQueryWrapper(client);
    render(
      <ThemeProvider>
        <Wrapper>
          <CardConfigModal id="guard-card-modal" open mode="add" onClose={vi.fn()} onSave={vi.fn()} />
        </Wrapper>
      </ThemeProvider>,
    );

    const dialog = await screen.findByRole('dialog');
    const titleInput = within(dialog).getByLabelText(ACC_CUSTOM_MODULE_TITLE_FIELD);
    const sourceControl = document.getElementById('guard-card-modal-source')!;
    expect(titleInput).toBeTruthy();
    expect(sourceControl).toBeTruthy();
    expect(within(dialog).getByText(ACC_CARD_MODAL_SOURCE_LABEL)).toBeTruthy();
    // Module title precedes Data source in DOM order.
    expect(titleInput.compareDocumentPosition(sourceControl) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // No lead subtext, quick-describe input, or Size / Card height controls.
    expect(document.getElementById('guard-card-modal-lead')).toBeNull();
    expect(within(dialog).queryByPlaceholderText(/e\.g\./i)).toBeNull();
    expect(within(dialog).queryByText(/\b(?:Size|Card height)\b/i)).toBeNull();
  });
});

describe('[dec7 hardened rules] 12-track full-width sibling-adjusting card resize (cardSpans.ts)', () => {
  it('exposes canonical 12-track steps and fills every packed row to 12 tracks with zero blanks', () => {
    expect([...ALL_CARD_SPAN_STEPS]).toEqual([3, 4, 6, 8, 9, 12]);
    const fixtures: readonly (readonly number[])[] = [
      [4, 4],
      [3, 3, 3],
      [4, 4, 4, 4],
      [6, 3],
      [8, 8],
      [3, 4, 4, 3],
      [9, 6, 3],
    ];
    for (const raw of fixtures) {
      const { rows, spans } = fillSpanRows(raw, 12);
      for (const row of rows) {
        const sum = row.reduce((acc, idx) => acc + spans[idx]!, 0);
        expect(sum, `row [${row.join(',')}] for [${raw.join(',')}]`).toBe(12);
      }
    }
    const pinned = fillSpanRows([6, 3], 12, new Set([0]));
    expect(pinned.spans).toEqual([6, 6]);
  });

  it('adjusts row siblings live on resize without inflating non-target rows', () => {
    // 3 cards on row 0 ([4, 4, 4]) + 2 cards on row 1 ([4, 4]): growing card 0 to 6 shrinks card 1 to 2/3-floor -> min 3 => [6, 3, 3], leaving row 1 untouched at [4, 4].
    const grown = adjustRowSpansOnResize([4, 4, 4, 4, 4], 0, 6, 3, 12);
    expect(grown.slice(0, 3)).toEqual([6, 3, 3]);
    expect(grown.slice(3)).toEqual([4, 4]);
    const filledAfterGrow = fillSpanRows(grown, 12);
    for (const row of filledAfterGrow.rows) {
      expect(row.reduce((sum, idx) => sum + filledAfterGrow.spans[idx]!, 0)).toBe(12);
    }

    // Shrinking card 0 from 6 to 4 gives freed tracks to right neighbor card 1 (3 -> 5), leaving row 1 untouched.
    const shrunk = adjustRowSpansOnResize(grown, 0, 4, 3, 12);
    expect(shrunk.slice(0, 3)).toEqual([4, 5, 3]);
    expect(shrunk.slice(3)).toEqual([4, 4]);

    // Growing past row slack sets target card to 9 and keeps non-target row spans untouched.
    const wrapped = adjustRowSpansOnResize([4, 4, 4, 4, 4], 0, 9, 3, 12);
    expect(wrapped[0]).toBe(9);
    expect(wrapped.slice(3)).toEqual([4, 4]);
    const filledAfterWrap = fillSpanRows(wrapped, 12, new Set([0]));
    for (const row of filledAfterWrap.rows) {
      expect(row.reduce((sum, idx) => sum + filledAfterWrap.spans[idx]!, 0)).toBe(12);
    }
  });
});

describe('[dec7 hardened rules] AddSectionSlot exclusions, Custom section, staging, and focus', () => {
  it('includes key_metrics and omits needs_attention from SECTION_BLOCKS and keeps retired/YAML patterns out of AddSectionSlot.tsx', () => {
    const types = SECTION_BLOCKS.map((b) => b.type);
    expect(types).toContain('key_metrics');
    expect(types).not.toContain('needs_attention');
    expect(types).toEqual(['agents_table', 'key_metrics', 'fleet_map', 'inventory', 'cost', 'issues', 'governance']);

    const slotSrc = srcText('features/views/AddSectionSlot.tsx');
    expect(slotSrc).not.toMatch(/\bADD_SECTION_YAML\b/);
    expect(slotSrc).not.toMatch(/\bAddSectionDialog\b/);
    expect(slotSrc).not.toMatch(/role="group"/);
    expect(slotSrc).not.toMatch(/\bMenuDivider\b/);
    expect(slotSrc).not.toMatch(/SectionYamlDialog|Edit YAML/);
    expect(slotSrc).toMatch(/\bresetFocusAfterRemoval\b/);
    expect(srcText('features/views/ViewCanvas.tsx')).toMatch(/\bresetFocusAfterRemoval\b/);
  });

  it('uses tune for Custom section, previews 2 empty ghost cards without outer dashes, hides staged edit icon, and wires tooltips', async () => {
    const client = createFakeFleetHubClient({ scenario: 'small', now: Date.UTC(2026, 10, 8) });
    const view: ViewSpec = { ...BUILTIN_VIEWS.find((v) => v.id === 'agents')! };
    render(
      <ThemeProvider>
        <PlatformQueryProvider client={client} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MemoryRouter initialEntries={['/']}>
            <ViewCanvas view={view} />
          </MemoryRouter>
        </PlatformQueryProvider>
      </ThemeProvider>,
    );

    const slotId = addSectionSlotId(view.id);
    const input = await waitFor(() => document.getElementById(`${slotId}-input`) as HTMLInputElement);
    fireEvent.mouseDown(input);
    fireEvent.focus(input);

    const customOption = await waitFor(() => document.querySelector<HTMLElement>('[data-add-section-option="custom"]')!);
    expect(customOption.textContent).toContain(ACC_ADD_SECTION_CUSTOM_OPTION);
    expect(customOption.textContent).toContain('tune');

    // Hovering Custom section shows 2 empty Ghost Cards inside data-custom-section-empty-preview with no outer dashed wrapper.
    fireEvent.pointerMove(customOption);
    fireEvent.mouseEnter(customOption);
    const previewGrid = await waitFor(() => document.querySelector<HTMLElement>('[data-custom-section-empty-preview]')!);
    expect(previewGrid.querySelectorAll('[data-section-ghost-card]')).toHaveLength(2);
    expect(previewGrid.className).not.toContain('border-dashed');
    const previewRoot = previewGrid.closest('[data-view-section-preview="board"]')!;
    expect(previewRoot.className).not.toContain('border-dashed');

    // Choosing Custom section stages it with hideIcon on SectionNameField and the hardened tooltips.
    fireEvent.click(customOption);
    const staged = await waitFor(() => document.querySelector<HTMLElement>('[data-staged-section]')!);
    const stagedNameField = document.getElementById(`${slotId}-staged-name`)!;
    expect(stagedNameField.parentElement?.textContent).not.toContain('edit');

    const confirmBtn = document.getElementById(`${slotId}-staged-confirm`)!;
    const discardBtn = document.getElementById(`${slotId}-staged-discard`)!;
    fireEvent.mouseEnter(confirmBtn);
    expect((await screen.findByRole('tooltip')).textContent).toBe(ACC_INLINE_ADD_TRIGGER);
    fireEvent.mouseLeave(confirmBtn);

    fireEvent.mouseEnter(discardBtn);
    expect((await screen.findByRole('tooltip')).textContent).toBe(ACC_INLINE_ADD_DISCARD);
    fireEvent.mouseLeave(discardBtn);
    expect(staged).toBeTruthy();
  });

  it('wires Cancel and Save tooltips on SectionInlineEditBar', async () => {
    render(
      <ThemeProvider>
        <SectionInlineEditBar id="guard-edit-bar" sectionLabel="Cost & usage" onCancel={vi.fn()} onSave={vi.fn()} />
      </ThemeProvider>,
    );
    const cancelBtn = document.getElementById('guard-edit-bar-cancel')!;
    const saveBtn = document.getElementById('guard-edit-bar-save')!;
    fireEvent.mouseEnter(cancelBtn);
    expect((await screen.findByRole('tooltip')).textContent).toBe(ACC_INLINE_EDIT_CANCEL);
    fireEvent.mouseLeave(cancelBtn);

    fireEvent.mouseEnter(saveBtn);
    expect((await screen.findByRole('tooltip')).textContent).toBe(ACC_INLINE_EDIT_SAVE);
    fireEvent.mouseLeave(saveBtn);
  });
});

describe('[dec7 hardened rules] HomeTickRail global modules and opacity-only fade', () => {
  it('collects [data-home-global-modules] stops before stack sections and fades via useIsPresent()', () => {
    const root = document.createElement('div');
    root.innerHTML = `
      <div data-home-global-modules="">
        <section id="acc-home-kpis" aria-labelledby="acc-home-kpis-title"><h2 id="acc-home-kpis-title">Key metrics</h2></section>
        <section id="acc-home-attention" aria-labelledby="acc-home-attention-title"><h2 id="acc-home-attention-title">Needs attention</h2></section>
      </div>
      <div data-home-group-stack="">
        <section id="acc-home-group-agents" data-home-group="agents" aria-labelledby="acc-home-group-agents-title"><h2 id="acc-home-group-agents-title">Agents</h2></section>
      </div>
    `;
    document.body.appendChild(root);
    try {
      const stops = homeRailStopsOf(root, []);
      expect(stops).toEqual([
        { id: 'acc-home-kpis', label: 'Key metrics' },
        { id: 'acc-home-attention', label: 'Needs attention' },
        { id: 'acc-home-group-agents', label: 'Agents' },
      ]);
    } finally {
      root.remove();
    }

    const railSrc = srcText('features/fleet/home/HomeTickRail.tsx');
    expect(railSrc).toContain('[data-home-global-modules]');
    expect(railSrc).toContain('useIsPresent()');
    expect(railSrc).toMatch(/initial=\{reduce \? false : \{ opacity: 0 \}\}/);
    expect(railSrc).toMatch(/animate=\{\{ opacity: isPresent \? 1 : 0 \}\}/);
  });
});

describe('[dec7 hardened rules] /views/new blueprint gallery and 480px YAML live preview', () => {
  it('renders 6 blueprint cards with no Templates submit button and 480px PanelHost on YAML tab', async () => {
    const client = createFakeFleetHubClient({ scenario: 'small', now: Date.UTC(2026, 10, 8) });
    render(
      <ThemeProvider>
        <PlatformQueryProvider client={client} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MemoryRouter initialEntries={['/views/new']}>
            <NewViewPage />
          </MemoryRouter>
        </PlatformQueryProvider>
      </ThemeProvider>,
    );

    const cards = await waitFor(() => document.querySelectorAll('#acc-view-new-templates button'));
    expect(cards).toHaveLength(6);
    expect(document.getElementById('acc-view-new-yaml-submit')).toBeNull();

    fireEvent.click(document.getElementById('acc-view-new-tab-yaml')!);
    await waitFor(() => expect(document.getElementById('acc-view-new-preview')).toBeTruthy());
    expect(document.getElementById('acc-view-new-yaml-submit')).toBeTruthy();

    const newViewSrc = srcText('features/views/NewViewPage.tsx');
    expect(newViewSrc).toMatch(/<PanelHost[\s\S]*?\bdefaultWidth=\{480\}/);
  });
});

describe('[dec7 hardened rules] Home Agents table allowSearch={false}', () => {
  it('passes allowSearch={false} to AllAgentsTable in OperationalBlock.tsx', () => {
    const opSrc = srcText('features/views/OperationalBlock.tsx');
    expect(opSrc).toMatch(/<AllAgentsTable[\s\S]*?\ballowSearch=\{false\}/);
  });
});

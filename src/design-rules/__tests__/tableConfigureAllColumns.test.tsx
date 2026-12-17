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

// Guards `[table configure all columns]` (`rules/table-treatment.md` rule 5, `rules/pick-order-dialogs.md` rule 3):
// 1. Every available non-fixed column of a configurable table (built-in, dynamic metric, and extension-contributed such
//    as Channels) must appear in its Configure Columns dialog (`PickOrderDialog`).
// 2. No non-fixed column may bypass the configure catalog or be appended unconditionally outside it.
// 3. Extension-contributed columns on core fleet tables (`AllAgentsTable`) stay enabled by default and can be toggled
//    or reordered through Edit columns, persisting per view and restoring on Reset to default.
import path from 'node:path';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { ThemeProvider } from '../../contexts/ThemeContext.tsx';
import { PlatformQueryProvider } from '../../platform/query/index.ts';
import type { AgentRow } from '../../hub/types.ts';
import type { ExtensionColumn } from '../../platform/extensions/extensionColumns.ts';
import { groupRowsByAgent } from '../../platform/fleet/allAgentsModel.ts';
import { NO_METRIC_COLUMNS } from '../../platform/metrics/agentMetricColumns.ts';
import { setSdkStrict } from '../../sdk/core/kernel/dev.ts';
import {
  Table,
  configurableColumnCatalogOf,
  defaultConfigurableColumnKeys,
  missingConfigurableColumns,
} from '../../sdk/patterns/table/Table.tsx';
import { tableTreatment } from '../../sdk/patterns/table/treatment.ts';
import { checkTreatment } from '../../sdk/testing/treatment.ts';
import { AllAgentsTable, useAgentsTableSkeleton } from '../../features/fleet/tables/AllAgentsTable.tsx';
import {
  allAgentsColumnsStorageKey,
  clearAllAgentsColumnsFallback,
} from '../../features/fleet/tables/allAgentsColumnsStore.ts';
import { TracesTable } from '../../features/traces/TracesTable.tsx';
import {
  ACC_KM_DIALOG_RESET,
  BUTTON_SAVE,
  SDK_DEMO_TABLE_COL_AGENT,
  SDK_DEMO_TABLE_COL_MODEL,
  SDK_DEMO_TABLE_COL_STATUS,
  SDK_DEMO_TABLE_SECTION,
} from '../../copy.ts';
import { PRODUCT_ROOTS, SRC, readSource, sourceFiles } from '../../../test/sourceIndex.ts';

const rel = (abs: string) => path.relative(SRC, abs).split(path.sep).join('/');

const agentRow = (agent: string, extra: Partial<AgentRow> = {}): AgentRow =>
  ({
    agent,
    target: 'cloud_run',
    where: 'acme / us-central1',
    state: 'serving',
    state_kind: 'serving',
    you_can: ['view'],
    stage: 'Prod',
    ...extra,
  }) as AgentRow;

const CHANNELS_COL: ExtensionColumn = {
  extension: 'agent-channels',
  title: 'Channels',
  cells: new Map([
    [
      'checkout_assistant',
      {
        agent: 'checkout_assistant',
        summary: 'Slack and Google Chat',
        items: [
          { id: 'slack', label: 'Slack', icon: '/brand/extensions/agent-channels/icons/slack' },
          { id: 'google-chat', label: 'Google Chat', icon: '/brand/extensions/agent-channels/icons/google-chat' },
        ],
        label: 'Slack, Google Chat',
      },
    ],
  ]),
};

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  clearAllAgentsColumnsFallback();
  setSdkStrict(false);
});

afterEach(() => {
  cleanup();
  setSdkStrict(false);
  vi.restoreAllMocks();
});

describe('[table configure all columns] UI SDK contract', () => {
  it('derives the catalog from all non-fixed columns and keeps opt-in columns off by default', () => {
    const specs = [
      { key: 'agent', label: 'Agent', fixed: true },
      { key: 'status', label: 'Status' },
      { key: 'model', label: 'Model' },
      { key: 'ext-agent-channels', label: 'Channels', defaultVisible: false },
      { key: 'actions', label: 'Actions' },
    ] as const;

    expect(configurableColumnCatalogOf(specs)).toEqual([
      { key: 'status', label: 'Status' },
      { key: 'model', label: 'Model' },
      { key: 'ext-agent-channels', label: 'Channels' },
    ]);
    expect(defaultConfigurableColumnKeys(specs)).toEqual(['status', 'model']);
    expect(
      missingConfigurableColumns({
        renderedKeys: ['agent', 'status', 'ext-agent-channels', 'actions'],
        catalogKeys: ['status', 'model'],
        fixedKeys: ['agent'],
        availableKeys: ['status', 'model', 'ext-agent-channels'],
      }),
    ).toEqual(['ext-agent-channels']);
  });

  it('passes tableTreatment when every available non-fixed column is in columnConfig, and catches omissions in strict mode and checkTreatment', () => {
    render(
      <ThemeProvider>
        <Table
          id="sdk-cfg-clean"
          title={SDK_DEMO_TABLE_SECTION}
          columns={[
            { key: 'agent', label: SDK_DEMO_TABLE_COL_AGENT, cell: (r) => r },
            { key: 'status', label: SDK_DEMO_TABLE_COL_STATUS, cell: () => 'Healthy' },
          ]}
          columnConfig={{
            fixedKeys: ['agent'],
            catalogKeys: ['status', 'model', 'ext-agent-channels'],
            availableKeys: ['status', 'model', 'ext-agent-channels'],
          }}
          rows={['checkout_assistant']}
          rowKey={(r) => r}
          resize={false}
        />
      </ThemeProvider>,
    );
    const clean = checkTreatment(document.body, tableTreatment);
    expect(clean.failures.map((f) => `${f.id}: ${f.message}`)).toEqual([]);
    const grid = document.getElementById('sdk-cfg-clean-table')!;
    expect(grid.getAttribute('data-table-column-catalog')).toBe('status,model,ext-agent-channels');
    cleanup();

    // Mutation proof 1: rendering a non-fixed column absent from catalogKeys throws under strict SDK mode.
    setSdkStrict(true);
    expect(() =>
      render(
        <ThemeProvider>
          <Table
            id="sdk-cfg-bypass"
            title={SDK_DEMO_TABLE_SECTION}
            columns={[
              { key: 'agent', label: SDK_DEMO_TABLE_COL_AGENT, cell: (r) => r },
              { key: 'status', label: SDK_DEMO_TABLE_COL_STATUS, cell: () => 'Healthy' },
              { key: 'ext-agent-channels', label: 'Channels', cell: () => 'Slack' },
            ]}
            columnConfig={{
              fixedKeys: ['agent'],
              catalogKeys: ['status', 'model'],
              availableKeys: ['status', 'model', 'ext-agent-channels'],
            }}
            rows={['checkout_assistant']}
            rowKey={(r) => r}
            resize={false}
          />
        </ThemeProvider>,
      ),
    ).toThrow(/ext-agent-channels/);
    cleanup();

    // Mutation proof 2: even if currently hidden, an available column missing from catalogKeys throws in strict mode.
    expect(() =>
      render(
        <ThemeProvider>
          <Table
            id="sdk-cfg-hidden-missing"
            title={SDK_DEMO_TABLE_SECTION}
            columns={[
              { key: 'agent', label: SDK_DEMO_TABLE_COL_AGENT, cell: (r) => r },
              { key: 'model', label: SDK_DEMO_TABLE_COL_MODEL, cell: () => 'gemini-2.5-pro' },
            ]}
            columnConfig={{
              fixedKeys: ['agent'],
              catalogKeys: ['model'],
              availableKeys: ['model', 'ext-agent-channels'],
            }}
            rows={['checkout_assistant']}
            rowKey={(r) => r}
            resize={false}
          />
        </ThemeProvider>,
      ),
    ).toThrow(/ext-agent-channels/);
    setSdkStrict(false);
    cleanup();

    // Mutation proof 3: outside strict mode, tableTreatment catches the unconfigured column on the rendered table.
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    render(
      <ThemeProvider>
        <Table
          id="sdk-cfg-treatment-fail"
          title={SDK_DEMO_TABLE_SECTION}
          columns={[
            { key: 'agent', label: SDK_DEMO_TABLE_COL_AGENT, cell: (r) => r },
            { key: 'ext-agent-channels', label: 'Channels', cell: () => 'Slack' },
          ]}
          columnConfig={{
            fixedKeys: ['agent'],
            catalogKeys: ['status'],
            availableKeys: ['status', 'ext-agent-channels'],
          }}
          rows={['checkout_assistant']}
          rowKey={(r) => r}
          resize={false}
        />
      </ThemeProvider>,
    );
    const broken = checkTreatment(document.body, tableTreatment);
    expect(broken.passed).toBe(false);
    expect(broken.failures.map((f) => f.id)).toContain('table/grid/id');
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe('[table configure all columns] AllAgentsTable keeps Channels on by default and configurable in the modal', () => {
  const byAgent = groupRowsByAgent([agentRow('checkout_assistant'), agentRow('billing_assistant')]);

  const renderAgents = (props: Partial<React.ComponentProps<typeof AllAgentsTable>> = {}) =>
    render(
      <ThemeProvider>
        <PlatformQueryProvider queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MemoryRouter initialEntries={['/home']}>
            <AllAgentsTable
              id="acc-home-all"
              byAgent={byAgent}
              metricColumns={NO_METRIC_COLUMNS}
              extensionColumns={[CHANNELS_COL]}
              onOpen={vi.fn()}
              {...props}
            />
          </MemoryRouter>
        </PlatformQueryProvider>
      </ThemeProvider>,
    );

  const colKeys = (tableId = 'acc-home-all-table') =>
    Array.from(document.querySelectorAll<HTMLElement>(`#${tableId} thead th[data-col]`), (th) => th.dataset.col!);

  it('shows Channels by default on Builder and Manager, exposes it in the Configure Columns modal, persists edits, and resets cleanly', async () => {
    setSdkStrict(true);
    renderAgents({ variant: 'builder' });

    // Default Builder columns include available extension columns (`ext-agent-channels`).
    expect(colKeys()).toEqual(['agent', 'lifecycle', 'status', 'runtime', 'latency', 'spend', 'ext-agent-channels']);
    expect(document.querySelector('#acc-home-all-table [data-ext-column="agent-channels"]')).toBeTruthy();

    // Open Configure Columns: all 9 built-in fields + Channels (10 total) appear, with Channels checked.
    fireEvent.click(document.getElementById('acc-home-all-edit')!);
    await waitFor(() => expect(document.getElementById('acc-home-all-dialog')).toBeTruthy());

    const optionKeys = Array.from(
      document.querySelectorAll<HTMLElement>('#acc-home-all-dialog [data-pick-option]'),
      (li) => li.dataset.pickOption!,
    );
    expect(optionKeys).toContain('ext-agent-channels');
    expect(optionKeys).toHaveLength(10);
    // Every rendered non-fixed column is present in the Configure Columns modal.
    for (const rendered of colKeys().filter((k) => k !== 'agent' && k !== 'register')) {
      expect(optionKeys).toContain(rendered);
    }

    const channelsBox = document.getElementById('acc-home-all-dialog-ext-agent-channels') as HTMLInputElement;
    expect(channelsBox).toBeTruthy();
    expect(channelsBox.checked).toBe(true);

    // Uncheck Channels -> live preview hides it; re-check -> live preview shows and lights it in the table.
    fireEvent.click(channelsBox);
    expect(colKeys()).toEqual(['agent', 'lifecycle', 'status', 'runtime', 'latency', 'spend']);
    fireEvent.click(channelsBox);
    expect(colKeys()).toEqual(['agent', 'lifecycle', 'status', 'runtime', 'latency', 'spend', 'ext-agent-channels']);
    expect(document.querySelector('#acc-home-all-table thead th[data-col="ext-agent-channels"]')?.hasAttribute('data-col-picked')).toBe(true);

    // Reorder Channels up via keyboard and Save -> persists in localStorage.
    fireEvent.keyDown(document.getElementById('acc-home-all-dialog-move-ext-agent-channels')!, { key: 'Home' });
    expect(colKeys()).toEqual(['agent', 'ext-agent-channels', 'lifecycle', 'status', 'runtime', 'latency', 'spend']);
    fireEvent.click(screen.getByRole('button', { name: BUTTON_SAVE }));
    await waitFor(() => expect(document.getElementById('acc-home-all-dialog')).toBeNull());

    const stored = JSON.parse(window.localStorage.getItem(allAgentsColumnsStorageKey('acc-home-all'))!) as string[];
    expect(stored).toEqual(['ext-agent-channels', 'lifecycle', 'status', 'runtime', 'latency', 'spend']);

    // Reloading keeps Channels in its saved slot and skeleton hook handles the stored extension key cleanly.
    const { result: skeleton } = renderHook(() => useAgentsTableSkeleton('acc-home-all', 'builder'));
    expect(skeleton.current.columns.every((c) => c && typeof c.key === 'string')).toBe(true);

    cleanup();
    renderAgents({ variant: 'builder' });
    expect(colKeys()).toEqual(['agent', 'ext-agent-channels', 'lifecycle', 'status', 'runtime', 'latency', 'spend']);

    // Reset to default restores Channels to its default trailing slot and clears storage on Save.
    fireEvent.click(document.getElementById('acc-home-all-edit')!);
    await waitFor(() => expect(document.getElementById('acc-home-all-dialog')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: ACC_KM_DIALOG_RESET }));
    expect(colKeys()).toEqual(['agent', 'lifecycle', 'status', 'runtime', 'latency', 'spend', 'ext-agent-channels']);
    fireEvent.click(screen.getByRole('button', { name: BUTTON_SAVE }));
    await waitFor(() => expect(document.getElementById('acc-home-all-dialog')).toBeNull());
    expect(window.localStorage.getItem(allAgentsColumnsStorageKey('acc-home-all'))).toBeNull();

    // Manager variant also includes Channels by default and exposes it in its Configure Columns modal.
    cleanup();
    renderAgents({ id: 'acc-fleet-all', variant: 'manager' });
    expect(colKeys('acc-fleet-all-table')).toEqual(['agent', 'lifecycle', 'status', 'runtime', 'latency', 'spend', 'ext-agent-channels']);
    fireEvent.click(document.getElementById('acc-fleet-all-edit')!);
    await waitFor(() => expect(document.getElementById('acc-fleet-all-dialog')).toBeTruthy());
    expect(document.getElementById('acc-fleet-all-dialog-ext-agent-channels')).toBeTruthy();
  });
});

describe('[table configure all columns] sibling configurable tables and source census', () => {
  it('TracesTable lists every non-fixed column (including hidden-by-default Tools) in its Configure Columns modal', async () => {
    setSdkStrict(true);
    const emptySet = new Set<string>();
    render(
      <ThemeProvider>
        <TracesTable
          id="acc-traces-guard"
          allRows={[]}
          windowRows={[]}
          filteredRows={[]}
          facets={{ troubles: new Map(), agents: new Map(), tools: new Map(), anyTrouble: 0, noTrouble: 0 }}
          picks={{ troubles: emptySet, agents: emptySet, tools: emptySet }}
          onPick={vi.fn()}
          query=""
          onQueryChange={vi.fn()}
          nowMs={Date.now()}
          onClearFilters={vi.fn()}
          onOpenRow={vi.fn()}
        />
      </ThemeProvider>,
    );

    const table = document.getElementById('acc-traces-guard-table')!;
    const catalogAttr = table.getAttribute('data-table-column-catalog')?.split(',') ?? [];
    expect(catalogAttr).toContain('tools');
    fireEvent.click(document.getElementById('acc-traces-guard-table-edit')!);
    await waitFor(() => expect(document.getElementById('acc-traces-guard-table-dialog')).toBeTruthy());

    const optionKeys = Array.from(
      document.querySelectorAll<HTMLElement>('#acc-traces-guard-table-dialog [data-pick-option]'),
      (li) => li.dataset.pickOption!,
    );
    expect([...optionKeys].sort()).toEqual([...catalogAttr].sort());
    const renderedCols = Array.from(table.querySelectorAll<HTMLElement>('thead th[data-col]'), (th) => th.dataset.col!);
    for (const col of renderedCols.filter((k) => k !== 'when' && k !== 'asked')) {
      expect(optionKeys).toContain(col);
    }
  });

  it('every configurable product table enforces the SDK column-config contract and AllAgentsTable never bypasses its catalog', () => {
    const configurableTables = sourceFiles(PRODUCT_ROOTS, { ext: /\.tsx$/ }).filter(
      (f) => !/__tests__/.test(f.abs) && /<table[\s>]/.test(f.text) && /<(?:PickOrderDialog|AllAgentsColumnsDialog)\b/.test(f.text),
    );
    const rels = configurableTables.map((f) => rel(f.abs)).sort();
    expect(rels).toEqual([
      'features/evals/datasets/DatasetDetail.tsx',
      'features/evals/experiments/ExperimentResults.tsx',
      'features/evals/experiments/ExperimentsList.tsx',
      'features/fleet/tables/AllAgentsTable.tsx',
      'features/traces/TracesTable.tsx',
    ]);

    for (const file of configurableTables) {
      const name = rel(file.abs);
      expect(file.text, `${name} must call checkConfigurableColumns`).toContain('checkConfigurableColumns');
      expect(file.text, `${name} must stamp tableColumnConfigData onto its <table>`).toContain('tableColumnConfigData');
    }

    // AllAgentsTable must route extensionColumns through its catalog, never append them directly to baseColumns.
    const allAgentsSrc = readSource(path.join(SRC, 'features/fleet/tables/AllAgentsTable.tsx'));
    expect(allAgentsSrc).not.toMatch(/baseColumns[\s\S]{0,400}\.\.\.extensionColumns/);

    // Manager AllAgentsTable hosts also wire useExtensionColumns so Channels is configurable across the entire family.
    const inventorySrc = readSource(path.join(SRC, 'features/fleet/home/groups/inventoryDetails.tsx'));
    expect(inventorySrc).toContain('useExtensionColumns');
    expect(inventorySrc).toContain('extensionColumns={extensionColumns}');
  });
});

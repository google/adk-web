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

// A field picked in Edit columns shows in the Agents table. Its column takes the spot fill
// for `ACC_COLUMN_PICKED_MS` (header and every cell), Cancel puts the saved columns back unmarked, and the table narrows
// its names and words before it scrolls sideways (`squeeze`), so the picked column lands in view.
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import type { AgentRow } from '../../../../hub/types.ts';
import { BUTTON_CANCEL } from '../../../../copy.ts';
import { REPO, readSource } from '../../../../../test/sourceIndex.ts';
import { AllAgentsTable } from '../AllAgentsTable.tsx';
import { clearAllAgentsColumnsFallback } from '../allAgentsColumnsStore.ts';
import { groupRowsByAgent } from '../../../../platform/fleet/allAgentsModel.ts';
import { ACC_COLUMN_PICKED_MS } from '../useColumnPick.ts';
import { NO_METRIC_COLUMNS } from '../../../../platform/metrics/agentMetricColumns.ts';

const row = (agent: string, over: Partial<AgentRow> = {}): AgentRow => ({
  agent,
  target: 'cloud_run',
  where: 'acme / us-central1',
  state: 'serving',
  you_can: ['view'],
  stage: 'Prod',
  ...over,
});

function renderTable() {
  render(
    <ThemeProvider>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={['/home']}>
          <AllAgentsTable
            id="acc-home-all"
            byAgent={groupRowsByAgent([row('billing_assistant'), row('support_agent', { env: 'dev', stage: 'Dev' })])}
            metricColumns={NO_METRIC_COLUMNS}
            onOpen={vi.fn()}
          />
        </MemoryRouter>
      </QueryClientProvider>
    </ThemeProvider>,
  );
}

const table = () => document.getElementById('acc-home-all-table')!;
const cellsOf = (key: string) => Array.from(table().querySelectorAll<HTMLElement>('thead th, tbody td')).filter((c) => c.dataset.col === key);
const marked = () => Array.from(new Set(Array.from(table().querySelectorAll<HTMLElement>('[data-col-picked]'), (c) => c.dataset.col)));

async function openDialog() {
  fireEvent.click(document.getElementById('acc-home-all-edit')!);
  await waitFor(() => expect(document.getElementById('acc-home-all-dialog')).toBeTruthy());
}

describe('Edit columns picks show in the Agents table (`[column pick]`)', () => {
  beforeEach(() => {
    window.localStorage.clear();
    clearAllAgentsColumnsFallback();
  });
  afterEach(cleanup);

  it('lights a picked column, header and every cell, then lets it go', async () => {
    renderTable();
    await openDialog();
    expect(marked()).toEqual([]);
    fireEvent.click(document.getElementById('acc-home-all-dialog-owner')!);
    const owner = cellsOf('owner');
    expect(owner.length).toBe(3);
    expect(owner.every((c) => c.hasAttribute('data-col-picked'))).toBe(true);
    expect(marked()).toEqual(['owner']);
    await waitFor(() => expect(marked()).toEqual([]), { timeout: ACC_COLUMN_PICKED_MS + 1500 });
  });

  it('marks nothing when a field leaves, and Cancel puts the saved columns back unmarked', async () => {
    renderTable();
    await openDialog();
    fireEvent.click(document.getElementById('acc-home-all-dialog-status')!);
    expect(cellsOf('status')).toEqual([]);
    expect(marked()).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: BUTTON_CANCEL }));
    await waitFor(() => expect(document.getElementById('acc-home-all-dialog')).toBeNull());
    expect(cellsOf('status').length).toBe(3);
    expect(marked()).toEqual([]);
  });

  it('narrows names and words before scrolling: the fit squeezes, Agent and Status keep a floor', () => {
    const src = readSource(path.join(REPO, 'src/features/fleet/tables/AllAgentsTable.tsx'));
    expect(src).toMatch(/const AGENTS_TABLE_FIT = \{ squeeze: true \} as const;/);
    expect(src).toMatch(/fitOptions: AGENTS_TABLE_FIT,/);
    expect(src).toMatch(/key: 'agent',[\s\S]{0,200}shrink: true,\s*floor: AGENT_COL_FLOOR,/);
    expect(src).toMatch(/name: ACC_HV2_COL_STATUS,\s*shrink: true,\s*floor: STATUS_COL_FLOOR,/);
  });

  it('keeps the fill timed to the hook: index.css runs it for ACC_COLUMN_PICKED_MS', () => {
    const css = fs.readFileSync(path.join(REPO, 'index.css'), 'utf8');
    const block = css.slice(css.indexOf('/* [column pick]'), css.indexOf('/* [/column pick] */'));
    expect(block).toContain(`animation: acc-col-picked ${ACC_COLUMN_PICKED_MS}ms both;`);
    expect(block).toContain('background-color: var(--sys-color-accent-container);');
    expect(block).toMatch(/z-index: -1;/);
  });
});

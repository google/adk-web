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

// The Traces list is built from `trace-list/v1` summary rows (route 7) and never opens a trajectory
// to draw them; a platform trace source (Substrate's agent trajectories, #4) lists through a Source
// picker in the same native view.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { archetypeById, registerArchetype } from '../../../../archetypes/registry.ts';
import goldenClaude from '../../atif/__tests__/golden/claude_session.atif.json';
import { ROUTES } from '../../../../routes.ts';
import { HAS_OPTIONAL_MODULES } from '../../../../hub/testing/index.ts';
import { TRACE_LIST_SCHEMA, type TraceListRow } from '../../data/traceList.ts';
import { platformTraceSources, setTraceSourceFactory } from '../../data/traceSource.ts';

vi.mock('../../../../platform/fleet/fleetModel.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../../platform/fleet/fleetModel.ts')>();
  return { ...real, useFleet: () => ({ agents: [], isLoading: false }) };
});

const { TracesView } = await import('../../TracesView.tsx');

const renderList = (app: string) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false } } })}>
      <MemoryRouter initialEntries={[`/agents/${app}${ROUTES.DEV_TOOLS_ADK_TRACES}`]}>
        <TracesView />
      </MemoryRouter>
    </QueryClientProvider>,
  );

let undo: (() => void) | null = null;
afterEach(() => {
  undo?.();
  undo = null;
  cleanup();
});

describe('Traces list from summary rows', { timeout: 20_000 }, () => {
  it('draws rows, counts and patterns from the rows alone, opening no trajectory', async () => {
    const start = new Date(Date.now() - 10 * 60_000).toISOString();
    const rows: TraceListRow[] = [
      { id: 'gcs-1', start, duration_ms: 4200, status: 'succeeded', source: 'gcs', ask: 'Refund order A1007', total_steps: 7, total_tokens: 5100, total_cost_usd: 0.0123 },
      { id: 'gcs-2', start, duration_ms: 900, status: 'failed', source: 'gcs', ask: null, first_tool: 'lookup_order', total_steps: 3, failure: { tool: 'lookup_order', message: 'Error: 503 Service Unavailable', step: 2 } },
    ];
    const getTrace = vi.fn(async () => {
      throw new Error('the list must not open a trajectory');
    });
    undo = setTraceSourceFactory(() => ({
      listTraces: async (agent, q) => ({ schema: TRACE_LIST_SCHEMA, agent, env: q.env, source: 'gcs', rows, notes: [] }),
      getTrace,
    }));
    renderList('llm_assistant');
    await screen.findByRole('table');
    const body = document.querySelector('#adk-traces-table tbody')!.textContent!;
    expect(body).toContain('Refund order A1007');
    expect(body).toContain('lookup_order');
    expect(body).toContain('$0.012');
    expect(document.getElementById('adk-traces-filter-failed')?.textContent).toMatch(/^1 failed/);
    expect(document.body.textContent).toContain('lookup_order failed');
    expect(getTrace).not.toHaveBeenCalled();
  });

  it.skipIf(!HAS_OPTIONAL_MODULES)('lists a declared platform source through the Source picker, never mixed with telemetry', async () => {
    const unregister = archetypeById('harness')
      ? null
      : registerArchetype({
          id: 'harness',
          label: 'Harness',
          claims: (n) => (n.kind === 'harness' ? 2 : false),
          operate: {
            traceFixtures: {
              runs: { pr_reviewer: [{ file: 'claude_session.jsonl', format: 'claude-jsonl' }] },
              load: async (file) => (file === 'claude_session.jsonl' ? JSON.stringify(goldenClaude) : null),
            },
          },
          ingest: {
            'claude-jsonl': () => goldenClaude as never,
          },
        });
    try {
      const [substrate] = platformTraceSources('pr_reviewer');
      renderList('pr_reviewer');
      await screen.findByRole('table');
      const before = [...document.querySelectorAll('#adk-traces-table tbody tr[role="link"]')].map((r) => r.id);
      expect(before.every((id) => !id.includes(':u-'))).toBe(true);
      fireEvent.click(document.getElementById('adk-traces-source-picker')!);
      fireEvent.click(await screen.findByText(substrate.label));
      await waitFor(() => expect(document.getElementById('adk-traces-source')?.textContent).toContain(substrate.label));
      await waitFor(() => {
        const ids = [...document.querySelectorAll('#adk-traces-table tbody tr[role="link"]')].map((r) => r.id);
        expect(ids.length).toBeGreaterThan(0);
        expect(ids.every((id) => /:u-[0-9a-f]{12}:/.test(id))).toBe(true);
      });
    } finally {
      unregister?.();
    }
  });
});

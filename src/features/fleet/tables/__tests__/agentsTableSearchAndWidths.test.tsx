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


// The Agents table's search and column widths:
// - K2: a search or filter that leaves fewer rows, or none, never measures the columns again, so the header's columns
//   keep their place; a Show more press that draws more rows than ever before does measure again (longer names).
// - UI review finding 8: the field types into a local value, and the address (`?find=`) follows a beat after the last
//   key, so a fast typist's characters never drop; a change of the address from elsewhere shows in the field.
import React, { useEffect, useMemo } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate, type NavigateFunction } from 'react-router-dom';
import type { AgentRow } from '../../../../hub/types.ts';
import { createFakeFleetHubClient } from '../../../../hub/testing/createFakeHubClient.ts';
import { ACC_NAV_SEARCH, ACC_O24_LIST_SHOW_MORE } from '../../../../copy.ts';
import { groupRowsByAgent } from '../../../../platform/fleet/allAgentsModel.ts';
import { AllAgentsTable } from '../AllAgentsTable.tsx';

const measured = vi.hoisted(() => ({ calls: 0 }));
vi.mock('../../../../ui/shared/table/useTableColumns.ts', async (orig) => {
  const real = await orig<typeof import('../../../../ui/shared/table/useTableColumns.ts')>();
  return {
    ...real,
    measureAccTable: (...args: Parameters<typeof real.measureAccTable>) => {
      measured.calls += 1;
      return real.measureAccTable(...args);
    },
  };
});

// The table reads the signed-in email from the cloud status query; this host renders it without a QueryClient.
vi.mock('../../../../platform/core/state.ts', async (orig) => ({
  ...(await orig<typeof import('../../../../platform/core/state.ts')>()),
  useCloudStatus: () => ({ data: undefined }),
}));

vi.setConfig({ testTimeout: 30_000 });

let ROWS: AgentRow[] = [];
beforeAll(async () => {
  ROWS = (await createFakeFleetHubClient({ scenario: 'enterprise', now: Date.UTC(2026, 10, 8) }).listAgents()).rows;
});

let nav: NavigateFunction = () => {};
const Probe: React.FC = () => {
  const loc = useLocation();
  const n = useNavigate();
  useEffect(() => {
    nav = n;
  }, [n]);
  return <output data-testid="where">{loc.search}</output>;
};

const ViewHost: React.FC<{ rows: AgentRow[] }> = ({ rows }) => {
  const byAgent = useMemo(() => groupRowsByAgent(rows), [rows]);
  return <AllAgentsTable id="acc-view-all" byAgent={byAgent} onOpen={() => {}} initialPageSize={10} />;
};

function renderView() {
  render(
    <MemoryRouter initialEntries={['/home']}>
      <Routes>
        <Route
          path="*"
          element={
            <>
              <ViewHost rows={ROWS} />
              <Probe />
            </>
          }
        />
      </Routes>
    </MemoryRouter>,
  );
}

const rows = () => document.querySelectorAll('#acc-view-all-table tbody tr');
const field = () => screen.getByPlaceholderText(ACC_NAV_SEARCH) as HTMLInputElement;
const where = () => screen.getByTestId('where').textContent ?? '';

afterEach(() => {
  cleanup();
  window.sessionStorage.clear();
  window.localStorage.clear();
});

describe('Agents table column widths (K2)', () => {
  it('keeps the measured widths when a search leaves no row, and measures again when Show more draws more rows', async () => {
    renderView();
    expect(rows()).toHaveLength(10);
    await waitFor(() => expect(measured.calls).toBeGreaterThan(0));
    const settled = measured.calls;

    fireEvent.click(screen.getByRole('button', { name: ACC_NAV_SEARCH }));
    fireEvent.change(field(), { target: { value: 'zzqx-no-such-agent' } });
    await waitFor(() => expect(rows()).toHaveLength(0));
    expect(document.getElementById('acc-view-all-no-match')).toBeTruthy();
    // An empty body (and a body of fewer rows) keeps the widths the full rows set: no new measure.
    // `billing` matches one named agent of the fake fleet (`createFakeFleetHubClient`): a body of fewer rows.
    fireEvent.change(field(), { target: { value: 'billing' } });
    await waitFor(() => expect(rows().length).toBeGreaterThan(0));
    fireEvent.change(field(), { target: { value: '' } });
    await waitFor(() => expect(rows()).toHaveLength(10));
    expect(measured.calls).toBe(settled);

    // More rows than ever drawn: their names can be longer, so the columns measure again.
    fireEvent.click(screen.getByRole('button', { name: ACC_O24_LIST_SHOW_MORE }));
    expect(rows()).toHaveLength(20);
    await waitFor(() => expect(measured.calls).toBeGreaterThan(settled));
  });
});

describe('Agents table search field (UI 8)', () => {
  it('keeps every typed character in the field at once and writes ?find= a beat after the last key', async () => {
    renderView();
    fireEvent.click(screen.getByRole('button', { name: ACC_NAV_SEARCH }));
    let typed = '';
    for (const ch of 'invoice') {
      typed += ch;
      fireEvent.change(field(), { target: { value: typed } });
      // The field shows the value at once; the address waits for the last key.
      expect(field().value).toBe(typed);
    }
    expect(where()).not.toContain('find=');
    await waitFor(() => expect(where()).toContain('find=invoice'));
    expect(field().value).toBe('invoice');
  });

  it('shows an address change from elsewhere (a link, Back) in the field', async () => {
    renderView();
    fireEvent.click(screen.getByRole('button', { name: ACC_NAV_SEARCH }));
    fireEvent.change(field(), { target: { value: 'refund' } });
    await waitFor(() => expect(where()).toContain('find=refund'));
    act(() => nav('/home?find=billing'));
    await waitFor(() => expect(field().value).toBe('billing'));
    act(() => nav('/home'));
    await waitFor(() => expect(field().value).toBe(''));
  });
});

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
 * The Eval runs page keeps the last `/evals/runs` list per person and agent (IndexedDB), draws it at once with
 * "refreshing" while the hub reads, and has a Refresh button that reads past the hub's cache.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { EvalRunsView } from '../../runs/EvalRunsView.tsx';
import { selectProjects } from '../../../../platform/cloud/cloudStatus.ts';
import { PlatformQueryProvider } from '../../../../platform/query/index.ts';
import { agentEvalsKey } from '../../../../platform/evals/evalsSource.ts';
import { HubError } from '../../../../hub/index.ts';
import type { EvalRunListDoc, HubClient } from '../../../../hub/index.ts';
import { createFakeHubClient } from '../../../../hub/testing/createFakeHubClient.ts';
import { forgetKeptEvalRunsDb, loadKeptEvalRuns, saveKeptEvalRuns } from '../../../../hub/keptEvalRuns.ts';
import { fakeIndexedDb } from '../../../../hub/__tests__/fakeIndexedDb.ts';
import { signOutOfTeamInstance } from '../../../../platform/cloud/signOut.ts';
import { agentUrl } from '../../../../platform/core/__tests__/agentUrl.ts';

vi.mock('../../../../platform/core/runtimeScope.ts', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  listApps: () => Promise.resolve(['hub_agent']),
}));

const runDoc = (id: string) => ({
  run_id: id,
  kind: 'inference_and_grade',
  state: 'COMPLETED',
  engine: 'harbor',
  experiment: `job-${id}`,
  display_name: `candidate ${id}`,
  created_at: '2026-09-03T07:11:45Z',
  agent: { name: 'hub_agent', framework: 'coding-agent', model: 'gemini-x' },
  dataset: { id: 'tb', name: 'tb' },
  metrics: [],
  counts: { total: 2, passed: 1, failed: 1, errored: 0, infra_excluded: 0 },
  usage: {},
  labels: { fingerprint: id },
});
const listOf = (...ids: string[]) => ({ schema: 'eval-runs-list/v1', agent: 'hub_agent', runs: ids.map(runDoc), notes: [] }) as unknown as EvalRunListDoc;

const ann = { origin: window.location.origin, email: 'ann@example.com' };

interface Pending {
  query: unknown;
  resolve: (doc: EvalRunListDoc) => void;
  reject: (e: Error) => void;
}

let testHubClient: HubClient = createFakeHubClient();

function hubClient(email = 'ann@example.com', session: Record<string, unknown> = {}) {
  const pending: Pending[] = [];
  const listEvalRuns = vi.fn(
    (_agent: string, query: unknown) => new Promise<EvalRunListDoc>((resolve, reject) => pending.push({ query, resolve, reject })),
  );
  const getSession = vi.fn(() => Promise.resolve({ schema: 'hub-session/v1', host: 'remote', signed_in: true, email, capabilities: { cloud_writes: true }, ...session }));
  testHubClient = createFakeHubClient({ transport: 'http', listEvalRuns, getSession } as unknown as Partial<HubClient>);
  return { listEvalRuns, pending, hub: testHubClient };
}

const renderPage = (search = 'app=hub_agent&experiment=tb') =>
  render(
    <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[agentUrl('/eval-runs', search)]}>
        <EvalRunsView />
      </MemoryRouter>
    </PlatformQueryProvider>,
  );

const refreshButton = () => document.getElementById('adk-eval-runs-hub-refresh') as HTMLButtonElement | null;
const reading = () => refreshButton()?.getAttribute('aria-disabled') === 'true';

beforeEach(() => {
  vi.stubGlobal('indexedDB', fakeIndexedDb());
  forgetKeptEvalRunsDb();
});
afterEach(() => {
  cleanup();
  testHubClient = createFakeHubClient();
  vi.unstubAllGlobals();
  forgetKeptEvalRunsDb();
});

describe('Eval runs keeps the last list', () => {
  it('draws the kept list at once, says it is refreshing, then swaps in the fresh read and keeps that', async () => {
    await saveKeptEvalRuns(ann, 'hub_agent', undefined, listOf('old'));
    const { pending } = hubClient();
    renderPage();

    expect(await screen.findByText('candidate old')).toBeTruthy();
    expect(document.getElementById('adk-eval-exp-loading')).toBeNull();
    // The refresh button says it reads (busy, its tooltip "Refreshing · updated …"); no label.
    expect(reading()).toBe(true);
    expect(screen.queryByText(/Updated/)).toBeNull();

    await act(async () => pending.forEach((p) => p.resolve(listOf('new'))));
    expect(await screen.findByText('candidate new')).toBeTruthy();
    expect(screen.queryByText('candidate old')).toBeNull();
    await waitFor(() => expect(reading()).toBe(false));
    await waitFor(async () => expect(((await loadKeptEvalRuns(ann, 'hub_agent'))?.doc.runs[0] as { run_id: string }).run_id).toBe('new'));
  });

  it('keeps the first visit as it is, then keeps what the read returned for the next one', async () => {
    const { pending } = hubClient();
    renderPage();
    await waitFor(() => expect(pending.length).toBeGreaterThan(0));
    expect(screen.queryByRole('row')).toBeNull();
    await act(async () => pending.forEach((p) => p.resolve(listOf('first'))));
    expect(await screen.findByText('candidate first')).toBeTruthy();
    await waitFor(async () => expect(await loadKeptEvalRuns(ann, 'hub_agent')).not.toBeNull());
  });

  it('never draws a list kept for another person', async () => {
    await saveKeptEvalRuns({ ...ann, email: 'bob@example.com' }, 'hub_agent', undefined, listOf('bobs'));
    const { pending } = hubClient('ann@example.com');
    renderPage();
    await waitFor(() => expect(pending.length).toBeGreaterThan(0));
    expect(screen.queryByRole('row')).toBeNull();
    await waitFor(() => expect(pending.length).toBeGreaterThan(0));
    expect(screen.queryByText('candidate bobs')).toBeNull();
  });

  it('behaves as before when IndexedDB is unavailable', async () => {
    vi.stubGlobal('indexedDB', undefined);
    forgetKeptEvalRunsDb();
    const { pending } = hubClient();
    renderPage();
    await waitFor(() => expect(pending.length).toBeGreaterThan(0));
    expect(screen.queryByRole('row')).toBeNull();
    await act(async () => pending.forEach((p) => p.resolve(listOf('fresh'))));
    expect(await screen.findByText('candidate fresh')).toBeTruthy();
  });

  it('drops the kept lists on sign-out', async () => {
    await saveKeptEvalRuns(ann, 'hub_agent', undefined, listOf('old'));
    vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(() => undefined);
    signOutOfTeamInstance();
    await waitFor(async () => expect(await loadKeptEvalRuns(ann, 'hub_agent')).toBeNull());
    vi.restoreAllMocks();
  });
});

describe('Eval runs keeps nothing without a person', () => {
  it('keeps and draws no list on a team instance that is not signed in', async () => {
    await saveKeptEvalRuns(ann, 'hub_agent', undefined, listOf('old'));
    const { pending } = hubClient('', { signed_in: false });
    renderPage();
    await waitFor(() => expect(pending.length).toBeGreaterThan(0));
    expect(screen.queryByText('candidate old')).toBeNull();
    await act(async () => pending.forEach((p) => p.resolve(listOf('fresh'))));
    await screen.findByText('candidate fresh');
    expect(await loadKeptEvalRuns({ ...ann, email: '' }, 'hub_agent')).toBeNull();
  });

  it('skips the kept list when the read has already failed', async () => {
    await saveKeptEvalRuns(ann, 'hub_agent', undefined, listOf('old'));
    hubClient();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await client.prefetchQuery({ queryKey: agentEvalsKey('hub_agent', null), queryFn: () => Promise.reject(new Error('down')) });
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={client}>
        <MemoryRouter initialEntries={['/agents/hub_agent/eval-runs']}>
          <EvalRunsView />
        </MemoryRouter>
      </PlatformQueryProvider>,
    );
    await new Promise((r) => setTimeout(r, 100));
    expect(screen.queryByText('candidate old')).toBeNull();
    expect(client.getQueryData(agentEvalsKey('hub_agent', null))).toBeUndefined();
  });

  it('drops the kept lists when switching cloud projects', async () => {
    await saveKeptEvalRuns(ann, 'hub_agent', undefined, listOf('old'));
    const { hub } = hubClient();
    await selectProjects(hub, ['other-project']);
    await waitFor(async () => expect(await loadKeptEvalRuns(ann, 'hub_agent')).toBeNull());
  });
});

describe('Eval runs Refresh', () => {
  it('reads again past the hub cache, keeps the list on screen and the button disabled while it reads', async () => {
    await saveKeptEvalRuns(ann, 'hub_agent', undefined, listOf('old'));
    const { listEvalRuns, pending } = hubClient();
    renderPage();
    await screen.findByText('candidate old');
    await act(async () => pending.forEach((p) => p.resolve(listOf('old'))));
    await waitFor(() => expect(reading()).toBe(false));
    expect(listEvalRuns).toHaveBeenCalledTimes(1);

    fireEvent.click(refreshButton()!);
    await waitFor(() => expect(listEvalRuns).toHaveBeenCalledTimes(2));
    expect(listEvalRuns.mock.calls[1][1]).toEqual({ refresh: true });
    expect(screen.getByText('candidate old')).toBeTruthy();
    expect(reading()).toBe(true);
    // A click while it reads is ignored; the button stays in place (it is aria-disabled, so it keeps focus).
    const button = refreshButton();
    fireEvent.click(button!);
    expect(listEvalRuns).toHaveBeenCalledTimes(2);
    expect(button!.hasAttribute('disabled')).toBe(false);
    // The read is the button's state and its tooltip's words, never a label beside it.
    expect(screen.queryByText(/refreshing|updated/i)).toBeNull();

    await act(async () => pending[1].resolve(listOf('old', 'landed')));
    expect(await screen.findByText('candidate landed')).toBeTruthy();
    await waitFor(() => expect(reading()).toBe(false));
  });

  it('keeps the list and says why when the read fails', async () => {
    await saveKeptEvalRuns(ann, 'hub_agent', undefined, listOf('old'));
    const { listEvalRuns, pending } = hubClient();
    renderPage();
    await screen.findByText('candidate old');
    await act(async () => pending.forEach((p) => p.resolve(listOf('old'))));
    await waitFor(() => expect(reading()).toBe(false));

    fireEvent.click(refreshButton()!);
    await waitFor(() => expect(listEvalRuns).toHaveBeenCalledTimes(2));
    await act(async () => pending[1].reject(new HubError('hub is busy', 500, 'command_failed')));

    expect(await screen.findByRole('alert')).toHaveProperty('textContent', expect.stringContaining('hub is busy'));
    expect(screen.getByRole('alert').textContent).toContain('last read');
    expect(screen.getByText('candidate old')).toBeTruthy();
    await waitFor(() => expect(reading()).toBe(false));
  });

  it('says a 504 as the timeout line, with no raw hub text', async () => {
    await saveKeptEvalRuns(ann, 'hub_agent', undefined, listOf('old'));
    const { listEvalRuns, pending } = hubClient();
    renderPage();
    await screen.findByText('candidate old');
    await act(async () => pending.forEach((p) => p.resolve(listOf('old'))));
    await waitFor(() => expect(reading()).toBe(false));
    fireEvent.click(refreshButton()!);
    await waitFor(() => expect(listEvalRuns).toHaveBeenCalledTimes(2));
    await act(async () => pending[1].reject(new HubError('gateway said: upstream timed out', 504, 'command_timeout')));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('took too long');
    expect(alert.textContent).not.toContain('gateway said');
  });

  it('shows Refresh and the read error on the list only, not on an experiment page', async () => {
    await saveKeptEvalRuns(ann, 'hub_agent', undefined, listOf('old'));
    const { pending } = hubClient();
    renderPage();
    await screen.findByText('candidate old');
    await act(async () => pending.forEach((p) => p.resolve(listOf('old'))));
    expect(refreshButton()).toBeTruthy();
    cleanup();
    hubClient();
    renderPage('app=hub_agent&exp=job-old%40old%40tb');
    await waitFor(() => expect(document.getElementById('adk-eval-runs')).toBeTruthy());
    await new Promise((r) => setTimeout(r, 100));
    expect(refreshButton()).toBeNull();
    expect(screen.queryByText(/Updated/)).toBeNull();
  });
});

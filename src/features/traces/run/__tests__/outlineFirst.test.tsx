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

// A run opens from its outline and reads a step's content when the step opens; a source with no outline opens whole.
import React from 'react';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import fullText from '../../atif/__tests__/atif2/full_session.atif2.json?raw';
import outlineText from '../../atif/__tests__/outline/full_session.atif2.outline.json?raw';
import { openOutline } from '../../data/openTrace.ts';
import { defaultTraceSourceContext, setTraceSourceFactory, traceSourceFor, type TraceSourceAdapter } from '../../data/traceSource.ts';
import { archetypeById, registerArchetype } from '../../../../archetypes/registry.ts';
import { createFakeHubClient } from '../../../../hub/testing/index.ts';
import { TraceRunPage, traceDisplayId } from '../TraceRunPage.tsx';
import { loadListRun } from '../TracesRoute.tsx';

const hub = createFakeHubClient();

vi.setConfig({ testTimeout: 30_000 });
const full = JSON.parse(fullText) as { steps: { step_id: number }[] };
const outline = JSON.parse(outlineText) as Record<string, unknown>;

const widthDesc = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
beforeAll(() => {
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1440 });
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 900 });
});
afterAll(() => {
  if (widthDesc) Object.defineProperty(HTMLElement.prototype, 'clientWidth', widthDesc);
});

let undo = () => {};
afterEach(() => {
  undo();
  cleanup();
});

/** The list's row for a run: its step count, source and environment are what the open policy reads. */
async function listed(agent: string, id: string, row: { steps?: number; source?: string; env?: string } = {}) {
  const list = { schema: 'trace-list/v1', agent, env: row.env ?? 'dev', source: row.source ?? 'bigquery', rows: [{ id, start: '2026-01-01T00:00:00Z', status: 'succeeded', source: row.source ?? 'bigquery', ...(row.steps === undefined ? {} : { total_steps: row.steps }) }], notes: [] };
  const undoList = setTraceSourceFactory(() => ({ listTraces: async () => list, getTrace: async () => null }) as never);
  await traceSourceFor(hub, defaultTraceSourceContext(agent, {})).listTraces(agent, { env: row.env ?? 'dev' });
  undoList();
}

function use(over: Partial<TraceSourceAdapter> = {}) {
  const getTrace = vi.fn(async () => full);
  const getOutline = vi.fn(async () => outline as never);
  const getSteps = vi.fn(async (_a: string, _i: string, first: number, last: number) => ({ schema_version: 'ATIF-v2.0', steps: full.steps.filter((s) => s.step_id >= first && s.step_id <= last) }));
  const source = { listTraces: vi.fn(), getTrace, getOutline, getSteps, ...over } as unknown as TraceSourceAdapter;
  undo = setTraceSourceFactory(() => source);
  return { getTrace, getOutline, getSteps };
}

describe('loadListRun', () => {
  it('opens from the outline: a partial model, and no read of the whole document', async () => {
    await listed('bot', 'r1', { steps: 2000 });
    const { getTrace, getOutline } = use();
    const run = await loadListRun(hub, 'bot', 'r1', {}, 'dev');
    expect(getOutline).toHaveBeenCalledTimes(1);
    expect(getTrace).not.toHaveBeenCalled();
    expect(run?.model.partial?.loaded.size).toBe(0);
    expect(run?.model.steps).toHaveLength(full.steps.length);
  });

  it('opens whole unless the list gave a count of 500 or more, from a source with content, outside the local environment', async () => {
    const getOutline = vi.fn(async () => outline as never);
    const source = { getOutline } as unknown as TraceSourceAdapter;
    // No row: a deep link, whose size is not known.
    expect(await openOutline(source, 'bot', 'deep', { env: 'dev' })).toBeNull();
    await listed('bot', 'small', { steps: 499 });
    expect(await openOutline(source, 'bot', 'small', { env: 'dev' })).toBeNull();
    await listed('bot', 'trace', { source: 'cloud_trace' });
    expect(await openOutline(source, 'bot', 'trace', { env: 'dev' })).toBeNull();
    await listed('bot', 'cloud', { steps: 5000, source: 'cloud_trace' });
    expect(await openOutline(source, 'bot', 'cloud', { env: 'dev' })).toBeNull();
    await listed('bot', 'disk', { steps: 5000, env: 'local' });
    // The call names no environment: the row's says local.
    expect(await openOutline(source, 'bot', 'disk')).toBeNull();
    expect(await openOutline(source, 'bot', 'disk', { env: 'local' })).toBeNull();
    expect(getOutline).not.toHaveBeenCalled();
    await listed('bot', 'big', { steps: 500 });
    expect(await openOutline(source, 'bot', 'big', { env: 'dev' })).not.toBeNull();
  });

  it('opens a coding agent whole however long it is: its tests, files and phases read tool content', async () => {
    const unregister = archetypeById('harness')
      ? null
      : registerArchetype({
          id: 'harness',
          label: 'Harness',
          claims: (n) => (n.kind === 'harness' ? 2 : false),
          operate: { traces: { id: 'harness', matches: () => true, palette: {}, needsContent: true } },
        });
    try {
      const getOutline = vi.fn(async () => outline as never);
      const source = { getOutline } as unknown as TraceSourceAdapter;
      for (const app of ['pr_reviewer', 'incident_hybrid']) {
        await listed(app, 'long', { steps: 5000 });
        expect(await openOutline(source, app, 'long', { env: 'dev' }), app).toBeNull();
      }
      expect(getOutline).not.toHaveBeenCalled();
      await listed('llm_assistant', 'long', { steps: 5000 });
      expect(await openOutline(source, 'llm_assistant', 'long', { env: 'dev' })).not.toBeNull();
    } finally {
      unregister?.();
    }
  });

  it('reads the whole document when the hub has no outline route', async () => {
    await listed('bot', 'r1', { steps: 2000 });
    const { getTrace } = use({ getOutline: vi.fn(async () => null) });
    const run = await loadListRun(hub, 'bot', 'r1', {}, 'dev');
    expect(getTrace).toHaveBeenCalledTimes(1);
    expect(run?.model.partial).toBeUndefined();
  });

  it('reads the whole document from a source that has no outline', async () => {
    const { getTrace } = use({ getOutline: undefined, getSteps: undefined });
    expect((await loadListRun(hub, 'bot', 'r1', {}, 'dev'))?.model.partial).toBeUndefined();
    expect(getTrace).toHaveBeenCalledTimes(1);
  });

  it('reads the whole document for a bundle, and for a child of one', async () => {
    await listed('bot', 'r1', { steps: 2000 });
    const bundle = use({ getOutline: vi.fn(async () => ({ ...outline, trajectories: [{ trajectory_id: 'a' }] }) as never) });
    expect((await loadListRun(hub, 'bot', 'r1', {}, 'dev'))?.model.partial).toBeUndefined();
    expect(bundle.getTrace).toHaveBeenCalledTimes(1);
    undo();
    const child = use();
    await loadListRun(hub, 'bot', 'r1', {}, 'dev', undefined, 'child').catch(() => null);
    expect(child.getOutline).not.toHaveBeenCalled();
    expect(child.getTrace).toHaveBeenCalledTimes(1);
  });

  it('shows a failed outline read as the error it is, not as a missing run', async () => {
    await listed('bot', 'r1', { steps: 2000 });
    use({ getOutline: vi.fn(async () => Promise.reject(new Error('boom'))) });
    await expect(loadListRun(hub, 'bot', 'r1', {}, 'dev')).rejects.toThrow('boom');
  });
});

const page = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ThemeProvider>
        <MemoryRouter initialEntries={['/agents/bot/traces?trace=r1&env=dev']}>
          <TraceRunPage app="bot" runId="r1" env="dev" onBack={() => {}} load={(...a) => loadListRun(hub, ...a)} />
        </MemoryRouter>
      </ThemeProvider>
    </QueryClientProvider>,
  );

describe('the run page opened from the outline', () => {
  it('draws the tree from the outline and reads a step when it opens', async () => {
    await listed('bot', 'r1', { steps: 2000 });
    const { getTrace, getSteps } = use();
    page();
    await screen.findByRole('treegrid', {}, { timeout: 10_000 });
    expect(getSteps).not.toHaveBeenCalled();
    // The note is for a lens that is hiding figures: this agent has none.
    expect(screen.queryByText('Some figures appear as steps load.')).toBeNull();
    fireEvent.click(screen.getAllByRole('row').find((r) => r.getAttribute('data-kind') === 'tool') as HTMLElement);
    const detail = await screen.findByRole('region', { name: 'Step details' });
    await waitFor(() => expect(getSteps).toHaveBeenCalledWith('bot', 'r1', 1, 100, expect.anything()));
    // Once the block is in, the Tool tab holds the result the outline did not carry.
    fireEvent.click(await within(detail).findByRole('tab', { name: 'Tool' }));
    await waitFor(() => expect(within(detail).queryByText(/Loading this step/)).toBeNull());
    expect(within(detail).getByRole('tabpanel').textContent?.length).toBeGreaterThan(10);
    expect(getTrace).not.toHaveBeenCalled();
  });

  it('says so, with Retry, when a step cannot be read', async () => {
    const getSteps = vi.fn(async () => Promise.reject(new Error('boom')));
    await listed('bot', 'r1', { steps: 2000 });
    use({ getSteps });
    page();
    await screen.findByRole('treegrid', {}, { timeout: 10_000 });
    fireEvent.click(screen.getAllByRole('row').find((r) => r.getAttribute('data-kind') === 'tool') as HTMLElement);
    const detail = await screen.findByRole('region', { name: 'Step details' });
    fireEvent.click(await within(detail).findByRole('tab', { name: 'Tool' }));
    expect(await within(detail).findByText('This step could not be loaded.')).toBeTruthy();
    fireEvent.click(within(detail).getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(getSteps).toHaveBeenCalledTimes(2));
  });

  it('offers Reload, not Retry, when the run changed while it was open, and reads the outline again', async () => {
    await listed('bot', 'r1', { steps: 2000 });
    const { getOutline } = use({ getSteps: vi.fn(async () => ({ total_steps: 1, steps: [] })) as never });
    page();
    await screen.findByRole('treegrid', {}, { timeout: 10_000 });
    fireEvent.click(screen.getAllByRole('row').find((r) => r.getAttribute('data-kind') === 'tool') as HTMLElement);
    const detail = await screen.findByRole('region', { name: 'Step details' });
    fireEvent.click(await within(detail).findByRole('tab', { name: 'Tool' }));
    expect(await within(detail).findByText('This run changed while it was open.')).toBeTruthy();
    expect(within(detail).queryByRole('button', { name: 'Retry' })).toBeNull();
    fireEvent.click(within(detail).getByRole('button', { name: 'Reload' }));
    await waitFor(() => expect(getOutline).toHaveBeenCalledTimes(2));
  });

  it('traceDisplayId strips ATIF 2.0 NDJSON and bundle suffixes cleanly', () => {
    expect(traceDisplayId(undefined, 'paris.s0.atif.jsonl')).toBe('paris.s0');
    expect(traceDisplayId(undefined, 'paris.s0.atif-e.jsonl')).toBe('paris.s0');
    expect(traceDisplayId(undefined, 'paris.s0.atif-b.json')).toBe('paris.s0');
    expect(traceDisplayId(undefined, 'paris.s0.atif.json')).toBe('paris.s0');
  });
});

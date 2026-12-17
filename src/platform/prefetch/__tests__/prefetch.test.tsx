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

// Reading ahead of a click: what a row reads when the pointer or focus rests on it, what a Home row reads once on
// screen, how many reads run at once, and what a navigation drops. Asserted at the hub client, the seam the reads cross.
import React, { Profiler, useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import { QueryClient, useQuery } from '@tanstack/react-query';
import { hubKeys, hubQueryClient, type AgentRow, type EvalRunListDoc, type HubClient } from '../../../hub/index.ts';
import { createFakeHubClient } from '../../../hub/testing/createFakeHubClient.ts';
import { PlatformQueryProvider } from '../../query/index.ts';
import { setAgentsListForTests } from '../../fleet/useHubAgents.ts';
import { FLEET_EVAL_SUMMARY_KEY } from '../../fleet/useFleetEvals.tsx';
import type { EvalSummariesChunkResult } from '../../fleet/allAgentsRunsModel.ts';
import { agentEvalRunsKey, agentEvalsKey, useAgentEvalRuns } from '../../evals/evalsSource.ts';
import { overviewEvalsQuery } from '../../../features/agent/overview/useAgentOverview.ts';
import { useHubClient } from '../../query/index.ts';
import { FAKE_FLEET, FLEET_WHERE, servedPanel, servedPanels, servedRows, servedTabs } from '../../core/__tests__/fixtures/fakeFleetExtension.ts';
import { usePrefetchIntent, usePrefetchNavigation } from '../prefetch.ts';
import type { PrefetchSubject } from '../prefetchIntent.ts';
import { oneOfFew } from '../../fleet/hookSlots.ts';
import { PREFETCH_POLICY } from '../prefetchPolicy.ts';

const core = (agent: string, extra: Partial<AgentRow> = {}): AgentRow => ({ agent, target: 'local', where: `/repos/${agent}`, state: 'ready', state_kind: 'local', ...extra }) as AgentRow;
const ROWS: AgentRow[] = [
  core('weather'),
  core('weather', { target: 'cloud_run', where: 'acme/us-central1', env: 'prod', state: 'ready', state_kind: 'serving' }),
  ...['a1', 'a2', 'a3', 'a4', 'a5'].map((a) => core(a)),
  ...servedRows(FAKE_FLEET),
];
const runs = (agent: string): EvalRunListDoc =>
  ({
    schema: 'eval-runs-list/v1',
    agent,
    runs: [{ run_id: `${agent}-1`, state: 'COMPLETED', engine: 'agents-cli', agent: { name: agent }, dataset: { id: 'd', name: 'd' }, counts: { total: 1, passed: 1 } }],
    notes: [],
  }) as unknown as EvalRunListDoc;
const summary = (byAgent: Record<string, EvalRunListDoc>): EvalSummariesChunkResult => ({ byAgent, failedAgents: [], error: null });

/**
 * The reads a prefetch may make; anything else (traces, actions, the runtime, a tab start) fails the test. `getSession`:
 * the shared eval runs read keeps its answer for the person signed in (`evalRunList.ts`), and asks who that is.
 */
const READS = new Set(['getSession', 'listAgents', 'listEvalRuns', 'listRevisions', 'listAgentTabs', 'listAgentPanels', 'getAgentPanel', 'summarizeEvalRuns']);

let calls: { method: string; args: unknown[] }[];
let hub: HubClient;
const called = (method: string) => calls.filter((c) => c.method === method).map((c) => c.args[0]);

function serve(over: Partial<HubClient> = {}) {
  calls = [];
  const fake = createFakeHubClient({
    transport: 'http',
    listAgents: async () => ({ schema: 'agents-list/v1', rows: ROWS }),
    listEvalRuns: async (agent) => runs(agent),
    listRevisions: async (agent) => ({ schema: 'revisions/v1', agent, current: 'r1' }) as never,
    listAgentTabs: async (agent) => servedTabs(FAKE_FLEET, agent),
    listAgentPanels: async (agent) => servedPanels(FAKE_FLEET, agent),
    getAgentPanel: async (agent, id) => servedPanel(FAKE_FLEET, agent, id),
    ...over,
  });
  // Every call the code makes, by method name, at the client: the seam the reads cross.
  hub = new Proxy(fake, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (typeof value !== 'function' || typeof prop !== 'string') return value;
      return (...args: unknown[]) => {
        calls.push({ method: prop, args });
        return value.apply(target, args);
      };
    },
  });
  // The agents list is in, as on Home once it has loaded.
  setAgentsListForTests({ schema: 'agents-list/v1', rows: ROWS }, { client: hub, queryClient: client });
}

/** The test's IntersectionObserver: `show(...)` puts rows on screen. */
class FakeObserver {
  static all: FakeObserver[] = [];
  readonly els = new Set<Element>();
  constructor(readonly cb: IntersectionObserverCallback) {
    FakeObserver.all.push(this);
  }
  observe(el: Element) {
    this.els.add(el);
  }
  unobserve(el: Element) {
    this.els.delete(el);
  }
  disconnect() {
    this.els.clear();
  }
}
const show = async (...ids: string[]) => cross(true, ids);
/** The rows an observer still watches. */
const watched = () => FakeObserver.all.flatMap((o) => [...o.els].map((el) => el.getAttribute('data-testid')));
const cross = async (isIntersecting: boolean, ids: string[]) => {
  act(() => {
    for (const o of FakeObserver.all) {
      const entries = [...o.els].filter((el) => ids.includes(el.getAttribute('data-testid') ?? '')).map((target) => ({ target, isIntersecting }));
      if (entries.length) o.cb(entries as unknown as IntersectionObserverEntry[], o as unknown as IntersectionObserver);
    }
  });
  await settle();
};

const settle = (ms = 0) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

const idOf = (s: PrefetchSubject) => ('agent' in s ? s.agent : s.fleet.fleet);
let renders = 0;
let lastIntent: ReturnType<typeof usePrefetchIntent> | null = null;
const keepIntent = (intent: ReturnType<typeof usePrefetchIntent>) => {
  lastIntent = intent;
};
const countRender = () => {
  renders += 1;
};
/** A second component that watches navigation, as a remounted route would. */
const NavWatcher: React.FC = () => {
  usePrefetchNavigation();
  return null;
};
const Rows: React.FC<{ subjects: PrefetchSubject[]; visible?: boolean; watcher?: boolean }> = ({ subjects, visible, watcher }) => {
  const intent = usePrefetchIntent({ visible });
  useEffect(() => keepIntent(intent), [intent]);
  usePrefetchNavigation();
  const navigate = useNavigate();
  return (
    <>
      {subjects.map((s) => (
        <button key={idOf(s)} type="button" data-testid={idOf(s)} {...intent(s)} />
      ))}
      <button type="button" data-testid="go" onClick={() => navigate('/agents/a1')} />
      {/* A change inside Home (its Fleet view), and the same page about another agent. */}
      <button type="button" data-testid="view" onClick={() => navigate('/?x=1')} />
      <button type="button" data-testid="agent" onClick={() => navigate('/agents/a2')} />
      {watcher && <NavWatcher />}
    </>
  );
};

/** The Overview's eval facts, as its page reads them. */
const OverviewEvals: React.FC<{ agent: string }> = ({ agent }) => {
  const hub = useHubClient();
  useQuery({ ...overviewEvalsQuery(agent, hub), retry: false });
  return null;
};

/** What the Eval runs page reads first: the agent's run count. */
const EvalRunCount: React.FC<{ agent: string }> = ({ agent }) => {
  const { data } = useAgentEvalRuns(agent);
  return <output>{data ? `runs: ${data.count}` : 'loading'}</output>;
};

const FLEET = { fleet: FLEET_WHERE, target: FAKE_FLEET.target };
const ALL: PrefetchSubject[] = [...['weather', 'ivy', 'a1', 'a2', 'a3', 'a4', 'a5'].map((agent) => ({ agent })), { fleet: FLEET }];

let client: QueryClient;
const tree = (props: React.ComponentProps<typeof Rows>) => (
  <PlatformQueryProvider client={hub} queryClient={client}>
    <MemoryRouter initialEntries={['/']}>
      <Profiler id="rows" onRender={countRender}>
        <Rows {...props} />
      </Profiler>
    </MemoryRouter>
  </PlatformQueryProvider>
);
function renderRows(props: React.ComponentProps<typeof Rows> = { subjects: ALL }) {
  const view = render(tree(props));
  return { rerender: (next: React.ComponentProps<typeof Rows>) => view.rerender(tree(next)) };
}
/** Hub reads that wait until the test answers them, oldest first; each also rejects when its signal aborts. */
function holdEvalRuns() {
  const pending: { agent: string; answer: () => void }[] = [];
  serve({
    listEvalRuns: (agent, _query, signal) =>
      new Promise((resolve, reject) => {
        pending.push({ agent, answer: () => resolve(runs(agent)) });
        signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
      }),
  });
  return { answer: (agent: string) => pending.find((p) => p.agent === agent)!.answer() };
}
const rest = async (id: string, ms: number = PREFETCH_POLICY.dwellMs) => {
  fireEvent.pointerEnter(screen.getByTestId(id));
  await settle(ms);
};

beforeEach(() => {
  vi.useFakeTimers();
  FakeObserver.all = [];
  vi.stubGlobal('IntersectionObserver', FakeObserver);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  serve();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('resting on a row', () => {
  it("reads an extension agent's Overview, tabs, panels and eval runs", async () => {
    renderRows();
    await rest('ivy');
    await settle();
    expect(called('listEvalRuns')).toEqual(['ivy']);
    expect(called('listAgentTabs')).toEqual(['ivy']);
    expect(called('listAgentPanels')).toEqual(['ivy']);
    // The two panels the Overview reads first, once the list says which.
    expect(calls.filter((c) => c.method === 'getAgentPanel').map((c) => c.args[1])).toEqual(['budget', 'activity']);
    expect(called('listRevisions')).toEqual([]);
  });

  it("reads a core agent's eval runs and serving revision, and no tabs or panels", async () => {
    renderRows();
    await rest('weather');
    expect(called('listEvalRuns')).toEqual(['weather']);
    expect(calls.find((c) => c.method === 'listRevisions')?.args.slice(0, 2)).toEqual(['weather', { env: 'prod' }]);
    expect(called('listAgentTabs')).toEqual([]);
    expect(called('listAgentPanels')).toEqual([]);
  });

  it("reads a fleet entry's tab strip: its eval runs, and no panels (they are its extension's entries)", async () => {
    renderRows();
    await rest(FLEET_WHERE);
    expect(called('listAgentPanels')).toEqual([]);
    expect(called('listEvalRuns')).toEqual(['fleet-ns']);
    expect(called('getAgentPanel')).toEqual([]);
  });

  it('reads nothing for a pass that does not rest', async () => {
    renderRows();
    await rest('ivy', PREFETCH_POLICY.dwellMs - 50);
    fireEvent.pointerLeave(screen.getByTestId('ivy'));
    await settle(1000);
    expect(calls).toEqual([]);
  });

  it('reads on keyboard focus after the same rest, and not before', async () => {
    renderRows();
    fireEvent.focus(screen.getByTestId('weather'));
    await settle(PREFETCH_POLICY.dwellMs - 1);
    expect(calls).toEqual([]);
    await settle(1);
    expect(called('listEvalRuns')).toEqual(['weather']);
  });

  it('reads nothing when a click navigates before the rest ends', async () => {
    renderRows();
    fireEvent.pointerEnter(screen.getByTestId('ivy'));
    fireEvent.click(screen.getByTestId('go'));
    await settle(1000);
    expect(calls).toEqual([]);
  });

  it('reads what a stale agents list names without waiting for the list to be read again', async () => {
    serve({ listAgents: () => new Promise(() => {}) });
    setAgentsListForTests({ schema: 'agents-list/v1', rows: ROWS }, { client: hub, queryClient: client, updatedAt: Date.now() - 10 * 60_000 });
    renderRows();
    await rest('ivy');
    expect(called('listAgents')).toHaveLength(1);
    expect(called('listEvalRuns')).toEqual(['ivy']);
    expect(called('listAgentTabs')).toEqual(['ivy']);
  });

  it('reads each answer once: resting again inside its staleTime reads nothing', async () => {
    renderRows();
    await rest('ivy');
    fireEvent.pointerLeave(screen.getByTestId('ivy'));
    const first = calls.length;
    await rest('ivy');
    expect(calls.length).toBe(first);
  });
});

describe('Home rows on screen', () => {
  it('read the eval runs of the rows on screen only', async () => {
    renderRows({ subjects: ALL, visible: true });
    await settle();
    expect(calls).toEqual([]);
    await show('a1', 'a2');
    expect(called('listEvalRuns').sort()).toEqual(['a1', 'a2']);
    expect(called('listAgentTabs')).toEqual([]);
  });

  it("take a row's eval runs from the fleet summary, once it has settled, and read only the rows it didn't ask for", async () => {
    let answer!: (data: EvalSummariesChunkResult) => void;
    void client.prefetchQuery({ queryKey: [...FLEET_EVAL_SUMMARY_KEY, 'a1'], queryFn: () => new Promise((resolve) => (answer = resolve)) });
    renderRows({ subjects: ALL, visible: true });
    await show('a1', 'a2');
    expect(called('listEvalRuns')).toEqual([]);
    answer(summary({ a1: runs('a1') }));
    await settle();
    expect(called('listEvalRuns')).toEqual(['a2']);
    // The summary's answer is the Overview's and the Eval runs page's: resting on the row reads no eval runs again.
    await rest('a1');
    expect(called('listEvalRuns')).toEqual(['a2']);
    expect(client.getQueryData(agentEvalRunsKey('a1', null))).toEqual({ count: 1, notes: [] });
  });

  it('read nothing for a row the summary asked about and answered without', async () => {
    await client.prefetchQuery({ queryKey: [...FLEET_EVAL_SUMMARY_KEY, 'a1,a2'], queryFn: async () => summary({ a1: runs('a1') }) });
    renderRows({ subjects: ALL, visible: true });
    await show('a1', 'a2', 'a3');
    expect(called('listEvalRuns')).toEqual(['a3']);
  });

  it('read for themselves when the summary failed', async () => {
    await client.prefetchQuery({
      queryKey: [...FLEET_EVAL_SUMMARY_KEY, 'a1'],
      queryFn: async () => {
        throw new Error('down');
      },
    });
    renderRows({ subjects: ALL, visible: true });
    await show('a1');
    expect(called('listEvalRuns')).toEqual(['a1']);
  });

  it('wait for a summary on its way before reading, and only a list that reads rows on screen watches it', async () => {
    let answer!: (data: EvalSummariesChunkResult) => void;
    renderRows({ subjects: ALL });
    await settle();
    const before = renders;
    void client.prefetchQuery({ queryKey: [...FLEET_EVAL_SUMMARY_KEY, 'zz'], queryFn: () => new Promise((resolve) => (answer = resolve)) });
    await settle();
    answer(summary({}));
    await settle();
    // A hover-only list (the nav) doesn't render again as fetches start and end, nor watch the cache at all.
    expect(renders).toBe(before);
    expect(client.getQueryCache().hasListeners()).toBe(false);
    cleanup();
    renderRows({ subjects: ALL, visible: true });
    expect(client.getQueryCache().hasListeners()).toBe(true);
  });
});

describe('the queue', () => {
  it('runs at most PREFETCH_POLICY.concurrency reads at once, and Home rows leave the last slot free', async () => {
    const pending: (() => void)[] = [];
    serve({ listEvalRuns: (agent) => new Promise((resolve) => pending.push(() => resolve(runs(agent)))) });
    renderRows({ subjects: ALL, visible: true });
    await show('a1', 'a2', 'a3', 'a4', 'a5');
    expect(called('listEvalRuns')).toHaveLength(PREFETCH_POLICY.concurrency - 1);
    pending.shift()!();
    await settle();
    expect(called('listEvalRuns')).toHaveLength(PREFETCH_POLICY.concurrency);
    // A row rested on takes the free slot, and its second read waits: nothing goes past the cap.
    await rest('weather');
    expect(called('listEvalRuns')).toEqual(['a1', 'a2', 'a3', 'weather']);
    expect(called('listRevisions')).toEqual([]);
  });

  it('drops queued reads on navigation, and cancels the running ones no page picked up', async () => {
    const signals: AbortSignal[] = [];
    serve({
      listEvalRuns: (_agent, _query, signal) =>
        new Promise((_resolve, reject) => {
          signals.push(signal!);
          signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
        }),
    });
    renderRows({ subjects: ALL, visible: true });
    await show('a1', 'a2', 'a3', 'a4', 'a5');
    expect(signals).toHaveLength(2);
    fireEvent.click(screen.getByTestId('go'));
    await settle(PREFETCH_POLICY.orphanGraceMs);
    expect(signals.map((s) => s.aborted)).toEqual([true, true]);
    await settle(1000);
    expect(called('listEvalRuns')).toHaveLength(2);
  });

  it('keeps a read the page picked up running, and cancels nothing before the grace ends', async () => {
    const signals: AbortSignal[] = [];
    serve({
      listEvalRuns: (_agent, _query, signal) =>
        new Promise((_resolve, reject) => {
          signals.push(signal!);
          signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
        }),
    });
    renderRows({ subjects: ALL, visible: true });
    await show('a1', 'a2');
    render(
      <PlatformQueryProvider client={hub} queryClient={client}>
        <OverviewEvals agent="a1" />
      </PlatformQueryProvider>,
    );
    fireEvent.click(screen.getByTestId('go'));
    await settle(PREFETCH_POLICY.orphanGraceMs - 1);
    expect(signals.map((s) => s.aborted)).toEqual([false, false]);
    await settle(1);
    expect(signals.map((s) => s.aborted)).toEqual([false, true]);
  });

  it("doesn't cancel a shared read while the Eval runs page waits on it, so the page asks the hub only once", async () => {
    let answer!: () => void;
    serve({
      listEvalRuns: (agent, _query, signal) =>
        new Promise((resolve, reject) => {
          answer = () => resolve(runs(agent));
          signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
        }),
    });
    renderRows();
    await rest('a1');
    render(
      <PlatformQueryProvider client={hub} queryClient={client}>
        <EvalRunCount agent="a1" />
      </PlatformQueryProvider>,
    );
    fireEvent.click(screen.getByTestId('go'));
    await settle(PREFETCH_POLICY.orphanGraceMs);
    answer();
    await settle(1000);
    expect(screen.getByText('runs: 1')).toBeTruthy();
    expect(called('listEvalRuns')).toEqual(['a1']);
  });

  it('cancels only reads begun before the navigation, not those a row started after it', async () => {
    const signals: AbortSignal[] = [];
    serve({
      listEvalRuns: (_agent, _query, signal) =>
        new Promise((_resolve, reject) => {
          signals.push(signal!);
          signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
        }),
    });
    renderRows({ subjects: ALL, visible: true });
    await show('a1');
    fireEvent.click(screen.getByTestId('go'));
    await rest('a2');
    await settle(PREFETCH_POLICY.orphanGraceMs);
    expect(signals.map((s) => s.aborted)).toEqual([true, false]);
  });

  it('keeps queued reads on a change inside the page, and drops them when the agent changes', async () => {
    const pending: (() => void)[] = [];
    serve({ listEvalRuns: (agent) => new Promise((resolve) => pending.push(() => resolve(runs(agent)))) });
    renderRows({ subjects: ALL, visible: true });
    await show('a1', 'a2', 'a3', 'a4');
    fireEvent.click(screen.getByTestId('view'));
    pending.shift()!();
    await settle();
    expect(called('listEvalRuns')).toEqual(['a1', 'a2', 'a3']);
    fireEvent.click(screen.getByTestId('agent'));
    pending.shift()!();
    await settle();
    expect(called('listEvalRuns')).toEqual(['a1', 'a2', 'a3']);
  });

  it('runs hook reads (tabs, panels, panel bodies) in the hook slots the actions lists share', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const held = [0, 1, 2].map(() => oneOfFew(() => gate));
    renderRows();
    await rest('ivy');
    expect(called('listEvalRuns')).toEqual(['ivy']);
    expect(called('listAgentTabs')).toEqual([]);
    expect(called('listAgentPanels')).toEqual([]);
    release();
    await Promise.all(held);
    await settle();
    expect(called('listAgentTabs')).toEqual(['ivy']);
    expect(called('listAgentPanels')).toEqual(['ivy']);
    expect(called('getAgentPanel')).toHaveLength(2);
  });

  it('starts the row the person rests on ahead of queued Home rows', async () => {
    const pending: (() => void)[] = [];
    serve({ listEvalRuns: (agent) => new Promise((resolve) => pending.push(() => resolve(runs(agent)))) });
    renderRows({ subjects: ALL, visible: true });
    await show('a1', 'a2', 'a3', 'a4');
    await rest('a5');
    expect(called('listEvalRuns')).toEqual(['a1', 'a2', 'a5']);
    pending.shift()!();
    await settle();
    expect(called('listEvalRuns')).toEqual(['a1', 'a2', 'a5', 'a3']);
  });

  it("shares a rested row's eval runs read with the Eval runs page while it runs", async () => {
    let answer!: () => void;
    serve({ listEvalRuns: (agent) => new Promise((resolve) => (answer = () => resolve(runs(agent)))) });
    renderRows();
    await rest('a1');
    render(
      <PlatformQueryProvider client={hub} queryClient={client}>
        <EvalRunCount agent="a1" />
      </PlatformQueryProvider>,
    );
    answer();
    await settle();
    expect(screen.getByText('runs: 1')).toBeTruthy();
    expect(called('listEvalRuns')).toEqual(['a1']);
  });
});

it('never reads traces or actions, or anything that runs or wakes an agent', async () => {
  renderRows({ subjects: ALL, visible: true });
  await show(...ALL.map(idOf));
  for (const s of ALL) {
    await rest(idOf(s));
    fireEvent.pointerLeave(screen.getByTestId(idOf(s)));
  }
  await settle(1000);
  expect(calls.length).toBeGreaterThan(0);
  expect([...new Set(calls.map((c) => c.method))].filter((m) => !READS.has(m))).toEqual([]);
});

describe('edges', () => {
  it('gives no handlers for a row that opens nothing to read ahead', () => {
    renderRows();
    expect(lastIntent!(null)).toEqual({});
  });

  it('reads nothing for an agent the agents list does not have', async () => {
    renderRows({ subjects: [...ALL, { agent: 'ghost' }] });
    await rest('ghost');
    expect(calls).toEqual([]);
  });

  it('reads nothing when the person leaves by focus, or by pointer after also focusing, before the rest ends', async () => {
    renderRows();
    fireEvent.focus(screen.getByTestId('a1'));
    fireEvent.blur(screen.getByTestId('a1'));
    fireEvent.pointerEnter(screen.getByTestId('a2'));
    fireEvent.focus(screen.getByTestId('a2'));
    fireEvent.pointerLeave(screen.getByTestId('a2'));
    await settle(1000);
    expect(calls).toEqual([]);
  });

  it('reads nothing when the list unmounts during the rest', async () => {
    renderRows();
    fireEvent.pointerEnter(screen.getByTestId('a1'));
    cleanup();
    await settle(1000);
    expect(calls).toEqual([]);
  });

  it('drops a malformed agents list without throwing, and reads nothing', async () => {
    setAgentsListForTests({ rows: 'not a list' } as never, { client: hub, queryClient: client });
    renderRows();
    await rest('a1');
    expect(calls).toEqual([]);
  });

  it("replaces the queued reads of the row rested on before, and drops that row's later reads", async () => {
    let panels!: () => void;
    let tabs!: () => void;
    serve({
      listEvalRuns: () => new Promise(() => {}),
      listAgentTabs: (agent) => new Promise((resolve) => (tabs = () => resolve(servedTabs(FAKE_FLEET, agent)))),
      listAgentPanels: (agent) => new Promise((resolve) => (panels = () => resolve(servedPanels(FAKE_FLEET, agent)))),
    });
    renderRows();
    await rest('ivy');
    // ivy's eval runs, tabs and panels take every slot; a1's eval runs queue behind them, then a2's replace them.
    await rest('a1');
    await rest('a2');
    panels();
    await settle();
    expect(called('getAgentPanel')).toEqual([]);
    expect(called('listEvalRuns')).toEqual(['ivy', 'a2']);
    // Free the hook slot, which the actions lists share.
    tabs();
    await settle();
  });

  it("drops a row's later reads once the person rests on another row", async () => {
    let panels!: () => void;
    serve({ listAgentPanels: (agent) => new Promise((resolve) => (panels = () => resolve(servedPanels(FAKE_FLEET, agent)))) });
    renderRows();
    await rest('ivy');
    await rest('a1');
    panels();
    await settle();
    expect(called('listEvalRuns')).toEqual(['ivy', 'a1']);
    expect(called('getAgentPanel')).toEqual([]);
  });

  it('reads a row on screen after reading the agents list itself', async () => {
    client.removeQueries({ queryKey: hubKeys.agentsList.all });
    hubQueryClient().removeQueries({ queryKey: hubKeys.agentsList.all });
    renderRows({ subjects: ALL, visible: true });
    await show('a1');
    expect(called('listAgents')).toHaveLength(1);
    expect(called('listEvalRuns')).toEqual(['a1']);
  });

  it('reads only the eval runs of a row on screen: no tabs, panels or revisions', async () => {
    renderRows({ subjects: ALL, visible: true });
    await show('ivy', 'weather');
    expect(called('listEvalRuns').sort()).toEqual(['ivy', 'weather']);
    expect(calls.map((c) => c.method).filter((m) => m !== 'listEvalRuns' && m !== 'getSession')).toEqual([]);
  });

  it('watches only agent rows, only on a list that reads rows on screen, and each only until it is on screen', async () => {
    const { rerender } = renderRows({ subjects: ALL });
    expect(FakeObserver.all).toEqual([]);
    rerender({ subjects: ALL, visible: true });
    cleanup();
    renderRows({ subjects: ALL, visible: true });
    expect(watched()).not.toContain(FLEET_WHERE);
    await cross(false, ['a1']);
    expect(calls).toEqual([]);
    expect(watched()).toContain('a1');
    await show('a1');
    expect(watched()).not.toContain('a1');
    await show(FLEET_WHERE);
    expect(called('listEvalRuns')).toEqual(['a1']);
  });

  it("drops a row's follow-up reads when a navigation came first", async () => {
    let panels!: () => void;
    serve({ listAgentPanels: (agent) => new Promise((resolve) => (panels = () => resolve(servedPanels(FAKE_FLEET, agent)))) });
    renderRows();
    await rest('ivy');
    fireEvent.click(screen.getByTestId('go'));
    panels();
    await settle();
    expect(called('getAgentPanel')).toEqual([]);
  });

  it('queues a rested row ahead of Home rows still waiting', async () => {
    const hold = holdEvalRuns();
    renderRows({ subjects: ALL, visible: true });
    await show('a1', 'a2');
    await rest('a5');
    await show('a3');
    await rest('a4');
    hold.answer('a1');
    await settle();
    expect(called('listEvalRuns')).toEqual(['a1', 'a2', 'a5', 'a4']);
  });

  it('gives no slot to a read a page is already making', async () => {
    const hold = holdEvalRuns();
    renderRows({ subjects: ALL, visible: true });
    render(
      <PlatformQueryProvider client={hub} queryClient={client}>
        <OverviewEvals agent="a1" />
      </PlatformQueryProvider>,
    );
    await settle();
    await rest('a1');
    await show('a2', 'a3', 'a4');
    // a1 is the page's; a2 and a3 take Home's two slots, a4 waits. A page then reads a4 too.
    render(
      <PlatformQueryProvider client={hub} queryClient={client}>
        <OverviewEvals agent="a4" />
      </PlatformQueryProvider>,
    );
    await settle();
    await show('a5');
    await rest('weather');
    hold.answer('a2');
    await settle();
    // weather took the free slot at once; the slot a2 freed went to a5, not to a4, which the page reads.
    expect(called('listEvalRuns')).toEqual(['a1', 'a2', 'a3', 'a4', 'weather', 'a5']);
  });

  it('does not take a remounted watcher for a navigation', async () => {
    const hold = holdEvalRuns();
    const { rerender } = renderRows({ subjects: ALL, visible: true });
    await show('a1', 'a2', 'a3');
    rerender({ subjects: ALL, visible: true, watcher: true });
    await settle(PREFETCH_POLICY.orphanGraceMs);
    hold.answer('a1');
    await settle();
    expect(called('listEvalRuns')).toEqual(['a1', 'a2', 'a3']);
  });

  it('waits for the summary even while other queries change', async () => {
    let answer!: (data: EvalSummariesChunkResult) => void;
    void client.prefetchQuery({ queryKey: [...FLEET_EVAL_SUMMARY_KEY, 'a1'], queryFn: () => new Promise((resolve) => (answer = resolve)) });
    renderRows({ subjects: ALL, visible: true });
    await show('a1');
    act(() => client.setQueryData(['unrelated'], 1));
    await settle();
    expect(called('listEvalRuns')).toEqual([]);
    answer(summary({ a1: runs('a1') }));
    await settle();
    expect(called('listEvalRuns')).toEqual([]);
  });

  it('fills the Eval runs page from the summary as soon as a row is on screen', async () => {
    await client.prefetchQuery({ queryKey: [...FLEET_EVAL_SUMMARY_KEY, 'a1'], queryFn: async () => summary({ a1: runs('a1') }) });
    renderRows({ subjects: ALL, visible: true });
    await show('a1');
    expect(client.getQueryData(agentEvalRunsKey('a1', null))).toEqual({ count: 1, notes: [] });
    expect((client.getQueryData(agentEvalsKey('a1', null)) as { runs: unknown[] }).runs).toHaveLength(1);
  });

  it('takes the newest summary, and never puts an older answer over a newer one', async () => {
    const two = { ...runs('a1'), runs: [...runs('a1').runs, ...runs('a1').runs] } as EvalRunListDoc;
    // The newer summary is first in the cache, so the newest is not just the last one found.
    await client.prefetchQuery({ queryKey: [...FLEET_EVAL_SUMMARY_KEY, 'a1,a2'], queryFn: async () => summary({ a1: two }) });
    await client.prefetchQuery({ queryKey: [...FLEET_EVAL_SUMMARY_KEY, 'a1'], queryFn: async () => summary({ a1: runs('a1') }) });
    client.getQueryCache().find({ queryKey: [...FLEET_EVAL_SUMMARY_KEY, 'a1'] })!.setState({ dataUpdatedAt: Date.now() - 1000 });
    renderRows({ subjects: ALL, visible: true });
    await show('a1');
    expect(client.getQueryData(agentEvalRunsKey('a1', null))).toEqual({ count: 2, notes: [] });
    // A read newer than every summary keeps its answer.
    await settle(1000);
    client.setQueryData(hubKeys.evalRuns('a2'), runs('a2'));
    client.setQueryData(agentEvalRunsKey('a2', null), { count: 9, notes: [] });
    client.setQueryData(agentEvalsKey('a2', null), { runs: [] });
    await client.prefetchQuery({ queryKey: [...FLEET_EVAL_SUMMARY_KEY, 'a2'], queryFn: async () => summary({ a2: two }), staleTime: 0 });
    client.getQueryCache().find({ queryKey: [...FLEET_EVAL_SUMMARY_KEY, 'a2'] })!.setState({ dataUpdatedAt: Date.now() - 5000 });
    await show('a2');
    expect((client.getQueryData(hubKeys.evalRuns('a2')) as EvalRunListDoc).runs).toHaveLength(1);
    expect(client.getQueryData(agentEvalRunsKey('a2', null))).toEqual({ count: 9, notes: [] });
    expect(client.getQueryData(agentEvalsKey('a2', null))).toEqual({ runs: [] });
  });

  it("fills the Eval runs page from the Overview's answer the cache already holds, without a read", async () => {
    client.setQueryData(hubKeys.evalRuns('a1'), runs('a1'));
    renderRows();
    await rest('a1');
    expect(calls).toEqual([]);
    expect(client.getQueryData(agentEvalRunsKey('a1', null))).toEqual({ count: 1, notes: [] });
  });

  it('leaves the Eval runs entries alone under the fixture transport, which answers them from samples', async () => {
    serve({ transport: 'fixture' });
    await client.prefetchQuery({ queryKey: [...FLEET_EVAL_SUMMARY_KEY, 'a1'], queryFn: async () => summary({ a1: runs('a1') }) });
    renderRows({ subjects: ALL, visible: true });
    await show('a1');
    await rest('a2');
    expect(client.getQueryData(agentEvalRunsKey('a1', null))).toBeUndefined();
    expect(client.getQueryState(agentEvalRunsKey('a2', null))).toBeUndefined();
    expect(client.getQueryState(agentEvalsKey('a2', null))).toBeUndefined();
  });

  it("shares a rested row's eval runs read with the experiments list too", async () => {
    renderRows();
    await rest('a1');
    expect((client.getQueryData(agentEvalsKey('a1', null)) as { runs: unknown[] }).runs).toHaveLength(1);
    expect(called('listEvalRuns')).toEqual(['a1']);
  });
});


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
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigationType } from 'react-router-dom';
import { QueryClient, useQuery } from '@tanstack/react-query';
import { clearAgentsListCache, hubClientId, hubKeys, hubQueryClient, type AgentsList, type EvalRunListDoc, type HubClient, type JobEvent } from '../../../hub/index.ts';
import { resetDeployJobsForTests, startDeployJob } from '../../deployments/deployJobStore.ts';
import { EVAL_ALL_SUMMARY_KEY } from '../../../platform/fleet/allAgentsRunsModel.ts';
import { FLEET_EVAL_SUMMARY_KEY } from '../../../platform/fleet/useFleetEvals.tsx';
import { useAgentEvalRuns, useAgentEvals } from '../../../platform/evals/evalsSource.ts';
import {
  LOCAL_INVALIDATION_DEDUPE_MS,
  markLocalInvalidation,
  parseFeedEvent,
  applyFeedEvent,
  resetLocalInvalidationsForTest,
  type FeedFocus,
} from '../../../hub/activityFeed.ts';
import { setActivityFeed, createActivityFeed, type FeedSnapshot } from '../../../hub/activityStore.ts';
import { beginLocalWrite, claimLocalInvalidation, invalidateDomains } from '../../../platform/query/domainInvalidation.ts';
import { PlatformQueryProvider } from '../../../platform/query/index.ts';
import { setPlaygroundBusy } from '../../../platform/playground/playgroundBusy.ts';
import { setPlaygroundTrackListener, type PlaygroundTrackEvent } from '../../../platform/playground/track.ts';
import { useScopePick } from '../../../platform/navigation/scope.ts';
import { useAppNavigate } from '../../../platform/core/state.ts';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { resetAccModeForTests } from '../../../platform/shared/mode.ts';
import { BreadcrumbBand } from '../../../app/shell/BreadcrumbBand.tsx';
import { FollowProvider } from '../FollowProvider.tsx';
import { createPinStore } from '../../../platform/navigation/followPin.ts';
import { CLI_ONBOARD_DEFER_KEY, resetOnboarding } from '../../../platform/onboarding/onboardingSession.ts';
import { landingRoute } from '../followModel.ts';
import { row } from './activityFormat.test.ts';

import { createFakeHubClient } from '../../../hub/testing/createFakeHubClient.ts';
const agentRow = (agent: string, repo: string) => ({ agent, target: 'local', where: repo, repo, state: 'not deployed', you_can: ['view'], stage: 'Build' });
const ROWS = [agentRow('a', '/r/a'), agentRow('b', '/r/b'), agentRow('c', '/r/c'), agentRow('twin', '/r/t1'), agentRow('twin', '/r/t2')];

let snapshot: FeedSnapshot;
/** Holds every agents-list read until released: a switch waits on it. */
let gate: Promise<void> = Promise.resolve();
const listeners = new Set<() => void>();
const setFeed = (partial: Partial<FeedSnapshot>) => {
  snapshot = { ...snapshot, ...partial };
  act(() => listeners.forEach((l) => l()));
};
const focus = (agent: string, repo: string, current?: boolean): FeedFocus => ({ agent, repo, commandPath: 'eval.run', ...(current ? { current } : {}) }) as FeedFocus;
const emit = (f: FeedFocus) => setFeed({ focus: f });

const Where = () => (
  <output data-testid="where" data-nav={useNavigationType()}>
    {useLocation().pathname + useLocation().search}
  </output>
);
const navType = () => screen.getByTestId('where').getAttribute('data-nav');
const where = () => screen.getByTestId('where').textContent!;
const Pick: React.FC = () => {
  const { pickAgent } = useScopePick();
  const navigate = useAppNavigate();
  return (
    <>
      <button onClick={() => pickAgent('b')} data-testid="pick" />
      <button onClick={() => pickAgent('c')} data-testid="pick-c" />
      <button onClick={() => navigate('/inspector', { app: 'c' })} data-testid="hand-nav" />
    </>
  );
};
let testHubClient: HubClient | undefined;

const mount = (entry: string) =>
  render(
    <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ThemeProvider>
        <MemoryRouter initialEntries={[entry]}>
          <FollowProvider>
            <BreadcrumbBand end={null} />
            <Pick />
            <Where />
          </FollowProvider>
        </MemoryRouter>
      </ThemeProvider>
    </PlatformQueryProvider>,
  );
const A = '/agents/a/inspector?repo=%2Fr%2Fa';
const live = (entry = A) => {
  const view = mount(entry);
  emit(focus('a', '/r/a', true));
  return view;
};
const visible = (v: 'visible' | 'hidden') => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: v });
  document.dispatchEvent(new Event('visibilitychange'));
};
const tracked: PlaygroundTrackEvent[] = [];
let now = 1_000_000;

beforeEach(() => {
  snapshot = { state: 'live', rows: [row({ status: 'passed', exitCode: 0, durationMs: 1 })], focus: null, frozen: new Map() };
  setActivityFeed({ subscribe: (l) => (listeners.add(l), () => listeners.delete(l)), getSnapshot: () => snapshot, start: () => () => undefined });
  testHubClient = { listAgents: async () => {
      await gate;
      return { schema: 'agents-list/v1', rows: ROWS, notes: [] } as unknown as AgentsList;
    },
  } as unknown as HubClient;
  vi.spyOn(Date, 'now').mockImplementation(() => now);
  setPlaygroundTrackListener((e) => tracked.push(e));
  gate = Promise.resolve();
  visible('visible');
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  testHubClient = undefined;
  setActivityFeed(undefined);
  setPlaygroundTrackListener(null);
  setPlaygroundBusy(false);
  clearAgentsListCache();
  resetAccModeForTests();
  sessionStorage.clear();
  tracked.length = 0;
  now = 1_000_000;
});

describe('follow', () => {
  it('switches to the agent of a live focus in another repo and keeps the page', async () => {
    live();
    emit(focus('b', '/r/b'));
    await waitFor(() => expect(where()).toBe('/agents/b/inspector'));
  });

  it('never moves on a current focus, and a same-repo focus moves nothing', async () => {
    live();
    emit(focus('b', '/r/b', true));
    emit(focus('a', '/r/a'));
    await act(async () => undefined);
    expect(where()).toBe('/agents/a/inspector?repo=%2Fr%2Fa');
  });

  it('takes a focus only after the baseline: events replayed before it move nothing, and a reconnect baselines again', async () => {
    mount(A);
    emit(focus('b', '/r/b'));
    emit(focus('c', '/r/c', true));
    await act(async () => undefined);
    expect(where()).toContain('/agents/a');
    setFeed({ state: 'reconnecting' });
    setFeed({ state: 'live' });
    emit(focus('b', '/r/b'));
    emit(focus('c', '/r/c', true));
    await act(async () => undefined);
    expect(where()).toContain('/agents/a');
  });

  it('a tab that opens with a focus in the store starts from it', async () => {
    snapshot = { ...snapshot, focus: focus('b', '/r/b') };
    mount(A);
    await act(async () => undefined);
    expect(where()).toContain('/agents/a');
    emit(focus('c', '/r/c'));
    await waitFor(() => expect(where()).toContain('/agents/c'));
  });

  it.each([
    ['a node', '/agents/a/inspector?repo=/r/a&node=n1', '/agents/b'],
    ['an extension tab', '/agents/a/ext/harbor/jobs?repo=/r/a', '/agents/b'],
    ['an eval detail (its list)', '/agents/a/eval-runs?repo=/r/a&exp=e1', '/agents/b/eval-runs'],
    ['a trace (its list)', '/agents/a/traces?repo=/r/a&trace=t1', '/agents/b/traces'],
  ])('carries the page over for %s', async (_n, entry, expected) => {
    live(entry);
    emit(focus('b', '/r/b'));
    await waitFor(() => expect(where()).toBe(expected));
  });

  it.each(['/agents/a/entry/ext/run?repo=/r/a', '/inspector'])('never moves a top page: %s', async (entry) => {
    live(entry);
    emit(focus('b', '/r/b'));
    await act(async () => undefined);
    expect(where()).toBe(entry);
    expect(screen.queryByText(/elsewhere/)).toBeNull();
  });

  it('switches with replace, so history Back does not undo it', async () => {
    live();
    emit(focus('b', '/r/b'));
    await waitFor(() => expect(where()).toContain('/agents/b'));
    expect(navType()).toBe('REPLACE');
  });

  it('drops the repo only when the list for the agent is exactly that repo', async () => {
    live();
    emit(focus('ghost', '/r/ghost'));
    await waitFor(() => expect(where()).toBe('/agents/ghost/inspector?repo=%2Fr%2Fghost'));
  });

  it('adds the repo only when the agent name is ambiguous', async () => {
    live();
    emit(focus('twin', '/r/t2'));
    await waitFor(() => expect(where()).toBe('/agents/twin/inspector?repo=%2Fr%2Ft2'));
  });

  it('a worktree of the same agent switches the repo', async () => {
    live('/agents/twin/inspector?repo=%2Fr%2Ft1');
    emit(focus('twin', '/r/t2'));
    await waitFor(() => expect(where()).toContain('repo=%2Fr%2Ft2'));
  });
});

describe('races', () => {
  it('a later switch wins over an earlier one still waiting on the list', async () => {
    live();
    let release!: () => void;
    gate = new Promise((r) => (release = r));
    emit(focus('b', '/r/b'));
    emit(focus('c', '/r/c'));
    await act(async () => {
      release();
    });
    await waitFor(() => expect(where()).toContain('/agents/c'));
    expect(screen.getByText('Back to a')).toBeTruthy();
  });
  it('a hand pick while a switch waits wins', async () => {
    live();
    let release!: () => void;
    gate = new Promise((r) => (release = r));
    emit(focus('b', '/r/b'));
    fireEvent.click(screen.getByTestId('pick-c'));
    await act(async () => {
      release();
    });
    await act(async () => undefined);
    expect(where()).toContain('/agents/c');
    expect(screen.getByText('Pinned to c')).toBeTruthy();
  });
  it('holds a switch when the tab was used while it waited', async () => {
    live();
    let release!: () => void;
    gate = new Promise((r) => (release = r));
    emit(focus('b', '/r/b'));
    fireEvent.pointerDown(window);
    await act(async () => {
      release();
    });
    expect(where()).toContain('/agents/a');
    expect(await screen.findByText('1 elsewhere')).toBeTruthy();
  });
});

describe('hold', () => {
  const held = async () => {
    await act(async () => undefined);
    expect(where()).toContain('/agents/a');
    expect(screen.getByText('1 elsewhere')).toBeTruthy();
  };

  it('holds while pinned', async () => {
    live();
    fireEvent.click(screen.getByRole('button', { name: 'Pin to a' }));
    emit(focus('b', '/r/b'));
    await held();
  });
  it('holds while a Playground draft or turn is in progress', async () => {
    live();
    setPlaygroundBusy(true);
    emit(focus('b', '/r/b'));
    await held();
  });
  it('holds while the tab is visible and was used in the last 30 s, then switches', async () => {
    live();
    fireEvent.pointerDown(window);
    now += 29_000;
    emit(focus('b', '/r/b'));
    await held();
    now += 2000;
    emit(focus('c', '/r/c'));
    await waitFor(() => expect(where()).toContain('/agents/c'));
  });
  it('does not hold a hidden tab that was used', async () => {
    live();
    fireEvent.keyDown(window);
    visible('hidden');
    emit(focus('b', '/r/b'));
    await waitFor(() => expect(where()).toContain('/agents/b'));
  });
  it('counts distinct repos, not commands, and Go to opens the latest', async () => {
    live();
    setPlaygroundBusy(true);
    emit(focus('b', '/r/b'));
    emit(focus('c', '/r/c'));
    emit(focus('b', '/r/b'));
    await act(async () => undefined);
    expect(screen.getByText('2 elsewhere')).toBeTruthy();
    setPlaygroundBusy(false);
    fireEvent.click(screen.getByRole('button', { name: 'Go to b' }));
    await waitFor(() => expect(where()).toContain('/agents/b'));
    expect(screen.queryByText(/elsewhere/)).toBeNull();
  });
});

describe('pin', () => {
  it('a hand pick in the picker pins and is counted', async () => {
    live();
    fireEvent.click(screen.getByTestId('pick'));
    expect(await screen.findByText('Pinned to b')).toBeTruthy();
    expect(tracked).toEqual([{ type: 'follow_implicit_pin', source: 'pick' }]);
    emit(focus('c', '/r/c'));
    await act(async () => undefined);
    expect(where()).toContain('/agents/b');
  });
  it('a tab opened with pin=1 pins, drops pin from the URL and is counted', async () => {
    mount('/agents/a?repo=%2Fr%2Fa&pin=1');
    expect(await screen.findByText('Pinned to a')).toBeTruthy();
    expect(where()).toBe('/agents/a?repo=%2Fr%2Fa');
    expect(tracked).toEqual([{ type: 'follow_implicit_pin', source: 'deep_link' }]);
  });
  it('the pin button pins without counting it as implicit', () => {
    live();
    fireEvent.click(screen.getByRole('button', { name: 'Pin to a' }));
    expect(screen.getByText('Pinned to a')).toBeTruthy();
    expect(tracked).toEqual([]);
  });
  it('Follow again unpins and goes to the held switch', async () => {
    live();
    fireEvent.click(screen.getByRole('button', { name: 'Pin to a' }));
    emit(focus('b', '/r/b'));
    await act(async () => undefined);
    fireEvent.click(screen.getByRole('button', { name: 'Follow again' }));
    await waitFor(() => expect(where()).toContain('/agents/b'));
    expect(screen.queryByText(/Pinned to/)).toBeNull();
  });
  it('is per tab: each store has its own sessionStorage', () => {
    const mk = () => {
      const m = new Map<string, string>();
      return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
    };
    const [one, two] = [mk(), mk()];
    const first = createPinStore(() => one);
    const second = createPinStore(() => two);
    first.set(true);
    expect([first.get(), second.get()]).toEqual([true, false]);
  });
  it('is kept in sessionStorage, not localStorage', () => {
    live();
    fireEvent.click(screen.getByRole('button', { name: 'Pin to a' }));
    expect(sessionStorage.getItem('acc.follow.pin')).toBe('1');
    expect(localStorage.getItem('acc.follow.pin')).toBeNull();
  });
});

describe('Back to and the flash', () => {
  it('shows Back to the agent last seen after a switch; going back pins and is counted', async () => {
    live();
    emit(focus('b', '/r/b'));
    fireEvent.click(await screen.findByRole('button', { name: 'Back to a' }));
    await waitFor(() => expect(where()).toContain('/agents/a'));
    expect(navType()).toBe('PUSH');
    expect(screen.getByText('Pinned to a')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Back to a' })).toBeNull();
    expect(tracked).toEqual([{ type: 'follow_undo' }]);
  });
  it('Back to is a pushed entry, and clears after a hand navigation', async () => {
    live();
    emit(focus('b', '/r/b'));
    await screen.findByRole('button', { name: 'Back to a' });
    fireEvent.click(screen.getByTestId('hand-nav'));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Back to a' })).toBeNull());
  });
  it('names the repo folder when the agent name is the same', async () => {
    live('/agents/twin/inspector?repo=%2Fcode%2Ft1');
    emit(focus('twin', '/r/t2'));
    expect(await screen.findByRole('button', { name: 'Back to twin (t1)' })).toBeTruthy();
    expect(document.querySelector('[data-follow-flash]')!.textContent).toBe('twin (t1) \u203A twin (t2)');
  });
  it('moves the keyboard focus to the agent crumb when Back to goes away', async () => {
    live();
    emit(focus('b', '/r/b'));
    const button = await screen.findByRole('button', { name: 'Back to a' });
    button.focus();
    fireEvent.click(button);
    await waitFor(() => expect(document.activeElement).toBe(document.getElementById('acc-crumb-agent')));
  });
  it('moves the focus with the pin when it swaps with Follow again', () => {
    live();
    fireEvent.click(screen.getByRole('button', { name: 'Pin to a' }));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Follow again' }));
  });
  it('announces a held switch in a status region', async () => {
    live();
    setPlaygroundBusy(true);
    emit(focus('b', '/r/b'));
    const text = await screen.findByText('1 elsewhere');
    expect(text.closest('[role="status"]')).not.toBeNull();
  });
  it('announces the switch with a breadcrumb flash that ends', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      live();
      emit(focus('b', '/r/b'));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(document.querySelector('[data-follow-flash]')!.textContent).toBe('a \u203A b');
      await act(async () => {
        await vi.advanceTimersByTimeAsync(4100);
      });
      expect(document.querySelector('[data-follow-flash]')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
  it('starts the flash only when the tab is visible', async () => {
    live();
    visible('hidden');
    emit(focus('b', '/r/b'));
    await waitFor(() => expect(where()).toContain('/agents/b'));
    expect(document.querySelector('[data-follow-flash]')).toBeNull();
    act(() => visible('visible'));
    await waitFor(() => expect(document.querySelector('[data-follow-flash]')).not.toBeNull());
  });
});

describe('cmd landing', () => {
  it.each([
    ['eval.run', '/eval-runs'],
    ['eval.harbor~harbor', '/eval-runs'],
    ['eval.dataset.list', '/datasets'],
    ['deploy', '/deployments'],
    ['deployments.list', '/deployments'],
    ['deployments.traces', '/traces'],
    ['observability.status', '/traces'],
    ['telemetry.setup', '/traces'],
    ['telemetry.status', '/playground'],
    ['telemetry.enable', '/playground'],
    ['telemetry.disable', '/playground'],
    ['create', '/playground'],
    ['', '/playground'],
  ])('maps %s to a page', (cmd, route) => {
    expect(landingRoute(cmd)).toBe(route);
  });
  it('lands on the page and drops cmd, keeping the agent and repo', async () => {
    mount('/agents/a?repo=%2Fr%2Fa&cmd=eval.run');
    await waitFor(() => expect(where()).toBe('/agents/a/eval-runs?repo=%2Fr%2Fa'));
  });
  it('drops cmd on Playground too, and pin=1 with it', async () => {
    mount('/agents/a?cmd=create&pin=1');
    await waitFor(() => expect(where()).toBe('/agents/a/playground'));
    expect(await screen.findByText('Pinned to a')).toBeTruthy();
  });
  it('records per-tab CLI onboarding deferral in sessionStorage when consuming ?cmd=scaffold.create (#1918)', async () => {
    resetOnboarding(createFakeHubClient());
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={['/?cmd=scaffold.create']}>
          <FollowProvider>
            <Where />
          </FollowProvider>
        </MemoryRouter>
      </PlatformQueryProvider>,
    );
    await waitFor(() => expect(where()).toBe('/'));
    expect(sessionStorage.getItem(CLI_ONBOARD_DEFER_KEY)).toBe('1');
    resetOnboarding(createFakeHubClient());
  });
});

describe('provider without strip', () => {
  it('follows when only FollowProvider is mounted without breadcrumb controls or Activity UI', async () => {
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[A]}>
          <FollowProvider>
            <Where />
          </FollowProvider>
        </MemoryRouter>
      </PlatformQueryProvider>,
    );
    emit(focus('a', '/r/a', true));
    emit(focus('b', '/r/b'));
    await waitFor(() => expect(where()).toBe('/agents/b/inspector'));
  });

  it('hides follow controls on Home and when no feed is active', () => {
    mount('/');
    emit(focus('a', '/r/a', true));
    expect(document.querySelector('[data-acc-follow-controls]')).toBeNull();
    cleanup();
    setFeed({ state: 'none', rows: [] });
    mount(A);
    expect(document.querySelector('[data-acc-follow-controls]')).toBeNull();
    expect(screen.queryByRole('button', { name: /Pin to/ })).toBeNull();
  });

  it('invalidates caches from hub-emitted invalidated SSE events without client-side debounce races', async () => {
    // Wire parsing of `event: invalidated` (invalid domain tokens dropped).
    const parsedInv = parseFeedEvent({
      event: 'invalidated',
      data: JSON.stringify({
        affects: ['lifecycle', 'evals', 'signals', 'fleet_metrics', 'bogus'],
        agents: ['pirate'],
      }),
    });
    expect(parsedInv).toEqual({
      kind: 'invalidated',
      affects: ['lifecycle', 'evals', 'signals', 'fleet_metrics'],
      agents: ['pirate'],
    });
    const parsedEnd = parseFeedEvent({
      event: 'activity',
      data: JSON.stringify({
        type: 'end',
        invocation_id: 'eval-1',
        ts: '2026-11-27T12:00:00Z',
        exit_code: 1,
        error_class: null,
        duration_ms: 50,
        affects: ['evals'],
      }),
    });
    const merged = applyFeedEvent(
      [row({ id: 'eval-1', command: 'eval run', commandPath: 'eval.run', agent: 'pirate', caller: 'person', status: 'running' })],
      parsedEnd!,
    );
    expect(merged[0]?.affects).toEqual(['evals']);

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const spyLocal = vi.spyOn(client, 'invalidateQueries');
    const spyShared = vi.spyOn(hubQueryClient(), 'invalidateQueries');
    setFeed({ state: 'live', rows: [], invalidated: null });
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={client}>
        <MemoryRouter initialEntries={['/']}>
          <FollowProvider>
            <Where />
          </FollowProvider>
        </MemoryRouter>
      </PlatformQueryProvider>,
    );
    spyLocal.mockClear();
    spyShared.mockClear();

    // Server emits `invalidated` after clearing its cache (leading edge for eval.run).
    setFeed({
      invalidated: { seq: 1, affects: ['lifecycle', 'evals', 'signals', 'fleet_metrics'], agents: ['pirate'] },
    });
    await waitFor(() => expect(spyLocal).toHaveBeenCalledWith({ queryKey: FLEET_EVAL_SUMMARY_KEY }));
    expect(spyLocal).toHaveBeenCalledWith({ queryKey: EVAL_ALL_SUMMARY_KEY });
    expect(spyLocal).toHaveBeenCalledWith({ queryKey: ['agent-evals', 'pirate'] });
    expect(spyLocal).toHaveBeenCalledWith({ queryKey: ['agent-eval-runs', 'pirate'] });
    expect(spyLocal).toHaveBeenCalledWith({ queryKey: ['eval-run', 'pirate'] });
    expect(spyLocal).toHaveBeenCalledWith({ queryKey: ['hub', 'eval-experiments', 'pirate'] });
    expect(spyLocal).toHaveBeenCalledWith({ queryKey: hubKeys.evalDatasets('pirate') });
    expect(spyLocal).not.toHaveBeenCalledWith({ queryKey: ['adk', 'eval-datasets', 'pirate'] });
    expect(spyLocal).not.toHaveBeenCalledWith({ queryKey: ['adk', 'sessions', 'pirate'] });
    expect(spyLocal).toHaveBeenCalledWith({ queryKey: hubKeys.agentsList.all });
    expect(spyLocal).toHaveBeenCalledWith({ queryKey: hubKeys.revisionsForAgent('pirate') });
    expect(spyLocal).toHaveBeenCalledWith({
      queryKey: hubKeys.runtimeReachabilityForAgent(hubClientId(testHubClient!), 'pirate'),
    });
    expect(spyLocal).not.toHaveBeenCalledWith({ queryKey: hubKeys.runtimeReachabilityAll });
    expect(spyLocal).toHaveBeenCalledWith({ queryKey: hubKeys.signalsAll });
    expect(spyLocal).toHaveBeenCalledWith({ queryKey: hubKeys.fleetMetricsAll });
    expect(spyLocal).toHaveBeenCalledWith({ queryKey: hubKeys.evalRuns('pirate') });
    expect(spyShared).toHaveBeenCalledWith({ queryKey: hubKeys.agentsList.all });

    // A later server-coalesced trailing `invalidated` for scaffold/deploy also invalidates sessionAll, revisionsAll, and reachability.
    spyLocal.mockClear();
    setFeed({
      invalidated: { seq: 2, affects: ['fleet', 'signals', 'fleet_metrics', 'session'] },
    });
    await waitFor(() => expect(spyLocal).toHaveBeenCalledWith({ queryKey: hubKeys.sessionAll }));
    expect(spyLocal).toHaveBeenCalledWith({ queryKey: hubKeys.agentsList.all });
    expect(spyLocal).toHaveBeenCalledWith({ queryKey: hubKeys.revisionsAll });
    expect(spyLocal).toHaveBeenCalledWith({ queryKey: hubKeys.runtimeReachabilityAll });

    // Activity rows ending while the hub defers invalidation (no `invalidated` event yet) do not refetch prematurely.
    spyLocal.mockClear();
    setFeed({
      rows: [row({ id: 'run-local', command: 'run', commandPath: 'run', agent: 'pirate', caller: 'person', status: 'passed', exitCode: 0 })],
    });
    expect(spyLocal).not.toHaveBeenCalled();
  });

  it('catches up all domains once through createActivityFeed on reconnecting -> live even alongside a live invalidated event', async () => {
    resetLocalInvalidationsForTest();
    const encoder = new TextEncoder();
    let streamCount = 0;
    let closeFirstStream: (() => void) | null = null;
    const fetchImpl = vi.fn(async () => {
      streamCount += 1;
      if (streamCount === 1) {
        return new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(
                encoder.encode(
                  'event: focus\ndata: {"repo":"/r/a","agent":"a","command_path":"eval.run","current":true}\n\n',
                ),
              );
              controller.enqueue(
                encoder.encode('event: invalidated\ndata: {"affects":["evals"],"agents":["pirate"]}\n\n'),
              );
              closeFirstStream = () => controller.close();
            },
          }),
          { status: 200 },
        );
      }
      return new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(
              encoder.encode(
                'event: focus\ndata: {"repo":"/r/a","agent":"a","command_path":"eval.run","current":true}\n\n',
              ),
            );
          },
        }),
        { status: 200 },
      );
    });

    const feed = createActivityFeed({ fetchImpl, delay: async () => undefined });
    setActivityFeed(feed);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const spyLocal = vi.spyOn(client, 'invalidateQueries');
    const rendered = render(
      <PlatformQueryProvider client={testHubClient} queryClient={client}>
        <MemoryRouter initialEntries={['/']}>
          <FollowProvider>
            <Where />
          </FollowProvider>
        </MemoryRouter>
      </PlatformQueryProvider>,
    );

    try {
      await waitFor(() => expect(spyLocal).toHaveBeenCalledWith({ queryKey: ['agent-evals', 'pirate'] }));
      // Even with a local mark present, a reconnect catch-up from the store refreshes every domain once.
      markLocalInvalidation(['evals'], ['pirate']);
      spyLocal.mockClear();

      closeFirstStream!();
      await waitFor(() => expect(spyLocal).toHaveBeenCalledWith({ queryKey: FLEET_EVAL_SUMMARY_KEY }));
      expect(spyLocal).toHaveBeenCalledWith({ queryKey: hubKeys.agentsList.all });
      expect(spyLocal).toHaveBeenCalledWith({ queryKey: hubKeys.revisionsAll });
      expect(spyLocal).toHaveBeenCalledWith({ queryKey: hubKeys.runtimeReachabilityAll });
      expect(spyLocal).toHaveBeenCalledWith({ queryKey: hubKeys.signalsAll });
      expect(spyLocal).toHaveBeenCalledWith({ queryKey: hubKeys.fleetMetricsAll });
      expect(spyLocal).toHaveBeenCalledWith({ queryKey: hubKeys.sessionAll });
      expect(spyLocal).toHaveBeenCalledWith({ queryKey: ['adk', 'traces'] });
      expect(spyLocal).toHaveBeenCalledWith({ queryKey: ['adk', 'inspector-traces'] });
      // Store is the single reconnect owner: agentsList.all is invalidated once, not twice.
      expect(
        spyLocal.mock.calls.filter(([arg]) => JSON.stringify(arg?.queryKey) === JSON.stringify(hubKeys.agentsList.all)),
      ).toHaveLength(1);
    } finally {
      rendered.unmount();
      spyLocal.mockRestore();
    }
  });

  it('catches up invalidated caches in createActivityFeed on stream resync and leader handoff', async () => {
    const encoder = new TextEncoder();
    const chunks: string[][] = [
      [
        'id: 100\nevent: activity\ndata: {"type":"start","invocation_id":"i1","ts":"2026-11-27T12:00:00Z","command":"eval run","command_path":"eval.run","repo":"/r/a","cwd":".","agent":"a","extension":null,"caller":"person","pid":1,"agents_cli_version":"2.0.0"}\n\n',
        'event: focus\ndata: {"repo":"/r/a","agent":"a","command_path":"eval.run","current":true}\n\n',
        // Offset drops below 100 -> hub resyncs buffer and ends with baseline `focus.current: true`.
        'id: 10\nevent: activity\ndata: {"type":"start","invocation_id":"i2","ts":"2026-11-27T12:01:00Z","command":"eval run","command_path":"eval.run","repo":"/r/a","cwd":".","agent":"a","extension":null,"caller":"person","pid":1,"agents_cli_version":"2.0.0"}\n\n',
        'event: focus\ndata: {"repo":"/r/a","agent":"a","command_path":"eval.run","current":true}\n\n',
      ],
    ];
    const makeStream = (lines: string[]) =>
      new ReadableStream<Uint8Array>({
        start(controller) {
          for (const line of lines) controller.enqueue(encoder.encode(line));
        },
      });
    const fetchImpl = vi.fn(async () => new Response(makeStream(chunks[0]!), { status: 200 }));
    const feed = createActivityFeed({ fetchImpl });
    const stop = feed.start();
    try {
      await waitFor(() => expect(feed.getSnapshot().invalidated?.seq).toBe(1));
      expect(feed.getSnapshot().invalidated?.affects).toEqual([
        'fleet',
        'lifecycle',
        'evals',
        'signals',
        'fleet_metrics',
        'session',
        'traces',
        'info',
      ]);
    } finally {
      stop();
    }

    // Leader handoff: follower starts live via relayed snapshot, then acquires the lock and opens its own stream.
    let grantLock: (() => void) | null = null;
    const channelObj = {
      postMessage: vi.fn(),
      onmessage: null as ((event: { data: unknown }) => void) | null,
      close: vi.fn(),
    };
    const handoffFetch = vi.fn(async () =>
      new Response(
        makeStream(['event: focus\ndata: {"repo":"/r/a","agent":"a","command_path":"eval.run","current":true}\n\n']),
        { status: 200 },
      ),
    );
    const follower = createActivityFeed({
      fetchImpl: handoffFetch,
      channel: () => channelObj as never,
      locks: {
        request: (_name, _opts, cb) =>
          new Promise<void>((resolve) => {
            grantLock = () => {
              void cb().then(resolve);
            };
          }),
      },
    });
    const stopFollower = follower.start();
    try {
      // Simulate initial snapshot relayed by the previous leader.
      channelObj.onmessage?.({
        data: { t: 'snapshot', state: 'live', rows: [], focus: { repo: '/r/a', agent: 'a', commandPath: 'eval.run', current: true }, lastId: '50' },
      });
      expect(follower.getSnapshot().invalidated).toBeNull();

      // Previous leader closes and this tab acquires the lock -> catches up on baseline.
      grantLock!();
      await waitFor(() => expect(follower.getSnapshot().invalidated?.seq).toBe(1));
      expect(follower.getSnapshot().invalidated?.affects).toContain('evals');
    } finally {
      stopFollower();
    }
  });

  it('refetches /evals/runs on a mounted Evaluations page when a CLI eval run ends', async () => {
    let runCount = 1;
    const listEvalRuns = vi.fn(
      async (agent: string): Promise<EvalRunListDoc> =>
        ({
          schema: 'eval-runs-list/v1',
          agent,
          runs: Array.from({ length: runCount }, (_, i) => ({
            run_id: `run-${i + 1}`,
            state: 'COMPLETED',
            verdict: 'PASS',
            created_at: `2026-11-28T0${i}:00:00Z`,
            dataset: { id: 'basic', name: 'Basic' },
            counts: { total: 2, graded: 2, passed: 2, failed: 0, errors: 0 },
            metrics: [],
          })),
          notes: [],
        }) as unknown as EvalRunListDoc,
    );
    testHubClient = {
      transport: 'http',
      listAgents: vi.fn(async () => ({ schema: 'agents-list/v1', rows: ROWS, notes: [] }) as AgentsList),
      listEvalRuns,
    } as unknown as HubClient;

    const EvaluationsProbe: React.FC = () => {
      const evals = useAgentEvals('pirate');
      const runs = useAgentEvalRuns('pirate');
      return (
        <output data-testid="eval-runs-count">
          {evals.data?.runs.length ?? 0}|{runs.data?.count ?? 0}
        </output>
      );
    };

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    setFeed({ state: 'live', rows: [], invalidated: null });
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={client}>
        <MemoryRouter initialEntries={['/agents/pirate/eval-runs']}>
          <FollowProvider>
            <EvaluationsProbe />
          </FollowProvider>
        </MemoryRouter>
      </PlatformQueryProvider>,
    );

    await waitFor(() => expect(screen.getByTestId('eval-runs-count').textContent).toBe('1|1'));
    const callsBefore = listEvalRuns.mock.calls.length;

    // CLI `eval run` lands a 2nd run and the hub emits `invalidated` with `evals` for `pirate`.
    runCount = 2;
    setFeed({
      invalidated: { seq: 1, affects: ['lifecycle', 'evals', 'signals', 'fleet_metrics'], agents: ['pirate'] },
    });

    await waitFor(() => expect(screen.getByTestId('eval-runs-count').textContent).toBe('2|2'));
    expect(listEvalRuns.mock.calls.length).toBeGreaterThan(callsBefore);
  });

  it('invalidates local trace, session, and fleet-metrics queries on `traces` affect (local `run`)', async () => {
    resetLocalInvalidationsForTest();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const spyLocal = vi.spyOn(client, 'invalidateQueries');
    setFeed({ state: 'live', rows: [], invalidated: null });
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={client}>
        <MemoryRouter initialEntries={['/agents/pirate/traces']}>
          <FollowProvider>
            <div />
          </FollowProvider>
        </MemoryRouter>
      </PlatformQueryProvider>,
    );

    setFeed({
      invalidated: { seq: 1, affects: ['traces'], agents: ['pirate'] },
    });

    await waitFor(() =>
      expect(spyLocal).toHaveBeenCalledWith({ queryKey: ['adk', 'traces', 'wire-list', 'pirate'] }),
    );
    expect(spyLocal).toHaveBeenCalledWith({ queryKey: ['adk', 'traces', 'pirate'] });
    expect(spyLocal).toHaveBeenCalledWith({ queryKey: ['adk', 'traces', 'local-tier', 'pirate'] });
    expect(spyLocal).toHaveBeenCalledWith({ queryKey: ['adk', 'traces', 'wire-detail', 'pirate'] });
    expect(spyLocal).toHaveBeenCalledWith({ queryKey: ['adk', 'traces', 'session-spans', 'pirate'] });
    expect(spyLocal).toHaveBeenCalledWith({ queryKey: ['adk', 'inspector-traces', 'pirate'] });
    expect(spyLocal).toHaveBeenCalledWith({ queryKey: ['traces', 'run', 'pirate'] });
    expect(spyLocal).toHaveBeenCalledWith({ queryKey: ['adk', 'sessions', 'pirate'] });
    expect(spyLocal).toHaveBeenCalledWith({ queryKey: ['adk', 'metrics', 'pirate'] });
    expect(spyLocal).toHaveBeenCalledWith({ queryKey: hubKeys.fleetMetricsAll });
    spyLocal.mockRestore();
  });

  it('dedupes markLocalInvalidation one-shot by affect+agent and handles both mark-before-SSE and SSE-before-mark orders', async () => {
    resetLocalInvalidationsForTest();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const spyLocal = vi.spyOn(client, 'invalidateQueries');
    setFeed({ state: 'live', rows: [], invalidated: null });
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={client}>
        <MemoryRouter initialEntries={['/agents/pirate/eval-runs']}>
          <FollowProvider>
            <div />
          </FollowProvider>
        </MemoryRouter>
      </PlatformQueryProvider>,
    );

    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(10_000);
    try {
      // Order 1 (mark before SSE): suppresses the matching (evals, pirate) once, leaves lifecycle and other agents intact.
      markLocalInvalidation(['evals'], ['pirate']);
      nowSpy.mockReturnValue(10_200);
      setFeed({
        invalidated: { seq: 1, affects: ['lifecycle', 'evals'], agents: ['pirate'] },
      });

      await waitFor(() => expect(spyLocal).toHaveBeenCalledWith({ queryKey: hubKeys.agentsList.all }));
      expect(spyLocal).not.toHaveBeenCalledWith({ queryKey: ['agent-evals', 'pirate'] });
      expect(spyLocal).not.toHaveBeenCalledWith({ queryKey: ['hub', 'eval-experiments', 'pirate'] });

      // One-shot: a second real SSE event immediately after (within the window) is NOT swallowed.
      spyLocal.mockClear();
      nowSpy.mockReturnValue(10_250);
      setFeed({
        invalidated: { seq: 2, affects: ['evals'], agents: ['pirate'] },
      });
      await waitFor(() => expect(spyLocal).toHaveBeenCalledWith({ queryKey: ['agent-evals', 'pirate'] }));
      expect(spyLocal).toHaveBeenCalledWith({ queryKey: ['hub', 'eval-experiments', 'pirate'] });

      // Keyed by affect+agent: marking pirate does not suppress another agent (billing).
      spyLocal.mockClear();
      nowSpy.mockReturnValue(20_000);
      markLocalInvalidation(['evals'], ['pirate']);
      nowSpy.mockReturnValue(20_100);
      setFeed({
        invalidated: { seq: 3, affects: ['evals'], agents: ['billing'] },
      });
      await waitFor(() => expect(spyLocal).toHaveBeenCalledWith({ queryKey: ['agent-evals', 'billing'] }));

      // Expiry: the unconsumed pirate mark expires after LOCAL_INVALIDATION_DEDUPE_MS.
      spyLocal.mockClear();
      nowSpy.mockReturnValue(20_000 + LOCAL_INVALIDATION_DEDUPE_MS + 1);
      setFeed({
        invalidated: { seq: 4, affects: ['evals'], agents: ['pirate'] },
      });
      await waitFor(() => expect(spyLocal).toHaveBeenCalledWith({ queryKey: ['agent-evals', 'pirate'] }));

      // Order 2 (SSE before mark): hub broadcasts `invalidated` before the HTTP response calls markLocalInvalidation;
      // the trailing mark consumes the SSE record and must NOT swallow the next real event.
      spyLocal.mockClear();
      nowSpy.mockReturnValue(30_000);
      setFeed({
        invalidated: { seq: 5, affects: ['evals'], agents: ['pirate'] },
      });
      await waitFor(() => expect(spyLocal).toHaveBeenCalledWith({ queryKey: ['agent-evals', 'pirate'] }));

      nowSpy.mockReturnValue(30_050);
      markLocalInvalidation(['evals'], ['pirate']);

      spyLocal.mockClear();
      nowSpy.mockReturnValue(30_100);
      setFeed({
        invalidated: { seq: 6, affects: ['evals'], agents: ['pirate'] },
      });
      await waitFor(() => expect(spyLocal).toHaveBeenCalledWith({ queryKey: ['agent-evals', 'pirate'] }));
      expect(spyLocal).toHaveBeenCalledWith({ queryKey: ['hub', 'eval-experiments', 'pirate'] });
    } finally {
      nowSpy.mockRestore();
      spyLocal.mockRestore();
    }
  });

  it('skips runtime session invalidation during live evals+traces updates, and includes it on standalone traces or catch-up', async () => {
    resetLocalInvalidationsForTest();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const spyLocal = vi.spyOn(client, 'invalidateQueries');
    try {
      setFeed({ state: 'live', rows: [], invalidated: null });
      render(
        <PlatformQueryProvider client={testHubClient} queryClient={client}>
          <MemoryRouter initialEntries={['/']}>
            <FollowProvider>
              <Where />
            </FollowProvider>
          </MemoryRouter>
        </PlatformQueryProvider>,
      );

      spyLocal.mockClear();
      setFeed({ invalidated: { seq: 1, affects: ['evals', 'traces'], agents: ['pirate'] } });
      await waitFor(() => expect(spyLocal).toHaveBeenCalledWith({ queryKey: ['adk', 'traces', 'pirate'] }));
      expect(spyLocal).toHaveBeenCalledWith({ queryKey: hubKeys.evalDatasets('pirate') });
      expect(spyLocal).not.toHaveBeenCalledWith({ queryKey: ['adk', 'sessions', 'pirate'] });
      expect(spyLocal).not.toHaveBeenCalledWith({ queryKey: ['adk', 'session-title', 'pirate'] });

      spyLocal.mockClear();
      setFeed({ invalidated: { seq: 2, affects: ['traces'], agents: ['pirate'] } });
      await waitFor(() => expect(spyLocal).toHaveBeenCalledWith({ queryKey: ['adk', 'sessions', 'pirate'] }));
      expect(spyLocal).toHaveBeenCalledWith({ queryKey: ['adk', 'session-title', 'pirate'] });

      spyLocal.mockClear();
      setFeed({ invalidated: { seq: 3, affects: ['evals', 'traces'], agents: ['pirate'], catchUp: true } });
      await waitFor(() => expect(spyLocal).toHaveBeenCalledWith({ queryKey: ['adk', 'sessions', 'pirate'] }));
    } finally {
      spyLocal.mockRestore();
    }
  });

  it('invalidates revisions once when startDeployJob settles and suppresses the trailing SSE echo', async () => {
    resetLocalInvalidationsForTest();
    resetDeployJobsForTests();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const spyLocal = vi.spyOn(client, 'invalidateQueries');
    let resolveEnd!: (ev: JobEvent) => void;
    const deployClient = createFakeHubClient({
      startDeploy: vi.fn(async () => ({ job_id: 'deploy-dedupe-1' })),
      async *streamJobEvents(): AsyncIterable<JobEvent> {
        yield { offset: 0, type: 'output', text: 'Deploying...' };
        yield await new Promise<JobEvent>((resolve) => {
          resolveEnd = resolve;
        });
      },
    });
    try {
      setFeed({ state: 'live', rows: [], invalidated: null });
      render(
        <PlatformQueryProvider client={deployClient} queryClient={client}>
          <MemoryRouter initialEntries={['/']}>
            <FollowProvider>
              <Where />
            </FollowProvider>
          </MemoryRouter>
        </PlatformQueryProvider>,
      );

      void startDeployJob({
        client: deployClient,
        queryClient: client,
        app: 'billing_assistant',
        target: 'cloud_run',
        options: { env: 'dev', project: 'p', region: 'us-central1' },
      });
      await waitFor(() => expect(resolveEnd).toBeDefined());

      spyLocal.mockClear();
      resolveEnd({ offset: 1, type: 'job_end', state: 'succeeded', exit_code: 0 });
      await waitFor(() =>
        expect(spyLocal).toHaveBeenCalledWith({ queryKey: hubKeys.revisionsForAgent('billing_assistant') }),
      );
      const revCalls = spyLocal.mock.calls.filter(
        ([arg]) => JSON.stringify((arg as { queryKey?: unknown }).queryKey) === JSON.stringify(hubKeys.revisionsForAgent('billing_assistant')),
      );
      expect(revCalls).toHaveLength(1);

      spyLocal.mockClear();
      setFeed({ invalidated: { seq: 1, affects: ['fleet', 'session'], agents: ['billing_assistant'] } });
      await act(async () => {
        await Promise.resolve();
      });
      expect(spyLocal).not.toHaveBeenCalledWith({ queryKey: hubKeys.revisionsForAgent('billing_assistant') });
    } finally {
      resetDeployJobsForTests();
      spyLocal.mockRestore();
    }
  });

  it('invalidates hub info queries when receiving an info domain SSE event', async () => {
    resetLocalInvalidationsForTest();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const spy = vi.spyOn(client, 'invalidateQueries');
    try {
      setFeed({ state: 'live', rows: [], invalidated: null });
      render(
        <PlatformQueryProvider client={testHubClient} queryClient={client}>
          <MemoryRouter initialEntries={['/']}>
            <FollowProvider>
              <Where />
            </FollowProvider>
          </MemoryRouter>
        </PlatformQueryProvider>,
      );

      spy.mockClear();
      setFeed({ invalidated: { seq: 1, affects: ['info'], agents: ['go-bot'] } });
      await waitFor(() => expect(spy).toHaveBeenCalledWith({ queryKey: hubKeys.infoAll }));
    } finally {
      spy.mockRestore();
    }
  });

  it('skips redundant local invalidation in invalidateDomains when a leading SSE event already invalidated that domain', async () => {
    resetLocalInvalidationsForTest();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const spyLocal = vi.spyOn(client, 'invalidateQueries');
    setFeed({ state: 'live', rows: [], invalidated: null });
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={client}>
        <MemoryRouter initialEntries={['/agents/pirate/eval-runs']}>
          <FollowProvider>
            <div />
          </FollowProvider>
        </MemoryRouter>
      </PlatformQueryProvider>,
    );

    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(10_000);
    try {
      spyLocal.mockClear();
      setFeed({
        invalidated: { seq: 1, affects: ['evals'], agents: ['pirate'] },
      });
      await waitFor(() => expect(spyLocal).toHaveBeenCalledWith({ queryKey: ['hub', 'eval-experiments', 'pirate'] }));

      spyLocal.mockClear();
      nowSpy.mockReturnValue(10_050);
      await invalidateDomains(client, testHubClient!, ['evals'], {
        agents: ['pirate'],
        local: true,
        evalScope: 'experiments',
      });
      expect(spyLocal).not.toHaveBeenCalled();

      // A subsequent real SSE event immediately after must still trigger invalidation.
      nowSpy.mockReturnValue(10_100);
      setFeed({
        invalidated: { seq: 2, affects: ['evals'], agents: ['pirate'] },
      });
      await waitFor(() => expect(spyLocal).toHaveBeenCalledWith({ queryKey: ['hub', 'eval-experiments', 'pirate'] }));
    } finally {
      nowSpy.mockRestore();
      spyLocal.mockRestore();
    }
  });

  it('awaits in-flight SSE-triggered refetches in invalidateDomains without starting a second fetch', async () => {
    resetLocalInvalidationsForTest();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    let fetchCount = 0;
    let releaseFetch!: (value: string[]) => void;
    const Reader: React.FC = () => {
      const q = useQuery({
        queryKey: ['hub', 'eval-datasets', 'pirate'],
        queryFn: () => {
          fetchCount += 1;
          if (fetchCount === 1) return Promise.resolve(['initial']);
          return new Promise<string[]>((resolve) => {
            releaseFetch = resolve;
          });
        },
      });
      return <output data-testid="ds-ready">{q.isSuccess ? q.data.join(',') : 'loading'}</output>;
    };

    setFeed({ state: 'live', rows: [], invalidated: null });
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={client}>
        <MemoryRouter initialEntries={['/agents/pirate/datasets']}>
          <FollowProvider>
            <Reader />
          </FollowProvider>
        </MemoryRouter>
      </PlatformQueryProvider>,
    );
    await waitFor(() => expect(screen.getByTestId('ds-ready').textContent).toBe('initial'));
    expect(fetchCount).toBe(1);

    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(20_000);
    const spyLocal = vi.spyOn(client, 'invalidateQueries');
    try {
      setFeed({ invalidated: { seq: 1, affects: ['evals'], agents: ['pirate'] } });
      await waitFor(() => expect(fetchCount).toBe(2));

      spyLocal.mockClear();
      nowSpy.mockReturnValue(20_050);
      let resolved = false;
      const done = invalidateDomains(client, testHubClient!, ['evals'], {
        agents: ['pirate'],
        local: true,
        evalScope: 'datasets',
      }).then(() => {
        resolved = true;
      });
      await Promise.resolve();
      expect(spyLocal).not.toHaveBeenCalled();
      expect(fetchCount).toBe(2);
      expect(resolved).toBe(false);

      releaseFetch(['initial', 'new-ds']);
      await done;
      expect(resolved).toBe(true);
      expect(client.getQueryData(['hub', 'eval-datasets', 'pirate'])).toEqual(['initial', 'new-ds']);
    } finally {
      nowSpy.mockRestore();
      spyLocal.mockRestore();
    }
  });

  it('suppresses in-flight leading SSE broad evals invalidation when beginLocalWrite wraps a narrow-scoped write', async () => {
    resetLocalInvalidationsForTest();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const spyLocal = vi.spyOn(client, 'invalidateQueries');
    setFeed({ state: 'live', rows: [], invalidated: null });
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={client}>
        <MemoryRouter initialEntries={['/agents/pirate/eval-runs']}>
          <FollowProvider>
            <div />
          </FollowProvider>
        </MemoryRouter>
      </PlatformQueryProvider>,
    );

    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(40_000);
    try {
      // Order 1 (leading SSE while HTTP write is in flight): broad SSE is suppressed, then narrow scope runs.
      spyLocal.mockClear();
      const localWrite = beginLocalWrite(['evals'], ['pirate']);
      setFeed({ invalidated: { seq: 1, affects: ['evals'], agents: ['pirate'] } });
      await act(async () => {
        await Promise.resolve();
      });
      expect(spyLocal).not.toHaveBeenCalled();

      await invalidateDomains(client, testHubClient!, ['evals'], {
        agents: ['pirate'],
        localWrite,
        evalScope: 'experiments',
      });
      localWrite.cancel();
      expect(spyLocal).toHaveBeenCalledWith({ queryKey: ['hub', 'eval-experiments', 'pirate'] });
      expect(spyLocal).not.toHaveBeenCalledWith({ queryKey: ['agent-evals', 'pirate'] });
      expect(spyLocal).not.toHaveBeenCalledWith({ queryKey: ['eval-run', 'pirate'] });
      expect(spyLocal).not.toHaveBeenCalledWith({ queryKey: ['hub', 'eval-metrics', 'pirate'] });

      // Next real SSE event is NOT swallowed (one-shot suppression).
      spyLocal.mockClear();
      nowSpy.mockReturnValue(40_100);
      setFeed({ invalidated: { seq: 2, affects: ['evals'], agents: ['pirate'] } });
      await waitFor(() => expect(spyLocal).toHaveBeenCalledWith({ queryKey: ['agent-evals', 'pirate'] }));

      // Order 2 (trailing SSE after HTTP response): commit arms short dedupe window and suppresses one echo.
      spyLocal.mockClear();
      nowSpy.mockReturnValue(50_000);
      const trailingWrite = beginLocalWrite(['evals'], ['pirate']);
      await invalidateDomains(client, testHubClient!, ['evals'], {
        agents: ['pirate'],
        localWrite: trailingWrite,
        evalScope: 'labels',
      });
      trailingWrite.cancel();
      expect(spyLocal).toHaveBeenCalledWith({ queryKey: ['hub', 'eval-labels', 'pirate'] });
      expect(spyLocal).not.toHaveBeenCalledWith({ queryKey: ['agent-evals', 'pirate'] });

      spyLocal.mockClear();
      nowSpy.mockReturnValue(50_100);
      setFeed({ invalidated: { seq: 3, affects: ['evals'], agents: ['pirate'] } });
      await act(async () => {
        await Promise.resolve();
      });
      expect(spyLocal).not.toHaveBeenCalled();

      // Cancelled write (HTTP error) leaves no suppression behind.
      const failedWrite = beginLocalWrite(['evals'], ['pirate']);
      failedWrite.cancel();
      nowSpy.mockReturnValue(50_200);
      setFeed({ invalidated: { seq: 4, affects: ['evals'], agents: ['pirate'] } });
      await waitFor(() => expect(spyLocal).toHaveBeenCalledWith({ queryKey: ['agent-evals', 'pirate'] }));
    } finally {
      nowSpy.mockRestore();
      spyLocal.mockRestore();
    }
  });

  it('invalidates hub eval-runs before derived agent-evals and skips runs-list keys for post-runs-refresh scope', async () => {
    resetLocalInvalidationsForTest();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const spyLocal = vi.spyOn(client, 'invalidateQueries');
    try {
      await invalidateDomains(client, testHubClient!, ['evals'], {
        agents: ['pirate'],
        evalScope: 'all',
      });
      const calledKeys = spyLocal.mock.calls.map(([arg]) =>
        JSON.stringify((arg as { queryKey?: unknown }).queryKey),
      );
      const hubRunsIdx = calledKeys.indexOf(JSON.stringify(['hub', 'eval-runs', 'pirate']));
      const agentRunsIdx = calledKeys.indexOf(JSON.stringify(['agent-eval-runs', 'pirate']));
      const agentEvalsIdx = calledKeys.indexOf(JSON.stringify(['agent-evals', 'pirate']));
      expect(hubRunsIdx).toBeGreaterThanOrEqual(0);
      expect(hubRunsIdx).toBeLessThan(agentRunsIdx);
      expect(hubRunsIdx).toBeLessThan(agentEvalsIdx);

      spyLocal.mockClear();
      await invalidateDomains(client, testHubClient!, ['evals'], {
        agents: ['pirate'],
        evalScope: 'post-runs-refresh',
      });
      expect(spyLocal).toHaveBeenCalledWith({ queryKey: FLEET_EVAL_SUMMARY_KEY });
      expect(spyLocal).toHaveBeenCalledWith({ queryKey: EVAL_ALL_SUMMARY_KEY });
      expect(spyLocal).toHaveBeenCalledWith({ queryKey: ['eval-run', 'pirate'] });
      expect(spyLocal).toHaveBeenCalledWith({ queryKey: ['hub', 'eval-experiments', 'pirate'] });
      expect(spyLocal).not.toHaveBeenCalledWith({ queryKey: ['hub', 'eval-runs', 'pirate'] });
      expect(spyLocal).not.toHaveBeenCalledWith({ queryKey: ['agent-eval-runs', 'pirate'] });
      expect(spyLocal).not.toHaveBeenCalledWith({ queryKey: ['agent-evals', 'pirate'] });

      // When a leading SSE event already invalidated evals+lifecycle before job_end, claimLocalInvalidation
      // reports the already-invalidated keys so callers skip duplicate refreshes and invalidations.
      spyLocal.mockClear();
      setFeed({ state: 'live', rows: [], invalidated: null });
      render(
        <PlatformQueryProvider client={testHubClient} queryClient={client}>
          <MemoryRouter initialEntries={['/agents/pirate/eval-runs']}>
            <FollowProvider>
              <div />
            </FollowProvider>
          </MemoryRouter>
        </PlatformQueryProvider>,
      );
      const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(60_000);
      try {
        setFeed({ invalidated: { seq: 1, affects: ['lifecycle', 'evals'], agents: ['pirate'] } });
        await waitFor(() => expect(spyLocal).toHaveBeenCalledWith({ queryKey: ['agent-evals', 'pirate'] }));

        spyLocal.mockClear();
        nowSpy.mockReturnValue(60_150);
        const already = claimLocalInvalidation(['lifecycle', 'evals'], ['pirate']);
        expect(already.has('evals:pirate')).toBe(true);
        expect(already.has('lifecycle:pirate')).toBe(true);
        await invalidateDomains(client, testHubClient!, ['lifecycle', 'evals'], {
          agents: ['pirate'],
          alreadyInvalidatedBySse: already,
          evalScope: 'all',
        });
        expect(spyLocal).not.toHaveBeenCalled();
      } finally {
        nowSpy.mockRestore();
      }
    } finally {
      spyLocal.mockRestore();
    }
  });
});

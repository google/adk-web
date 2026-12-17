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

// Guards `accCameFrom` history tracking: per-entry `from`, in-place view `stack`, and panel-row mark persistence.
import React, { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { HashRouter, useLocation, useNavigate, type NavigateOptions } from 'react-router-dom';
import { setAccShownPage } from '../shownPage.ts';
import {
  ACC_CAME_FROM_SETTLE_MS,
  ACC_PANEL_OPEN_STATE,
  cameFromAfterReplace,
  cameFromStack,
  getAccCameFrom,
  resetAccCameFrom,
  useCameFromRecorder,
  useHistoryIndex,
  type CameFromLeaving,
  type CameFromRecord,
} from '../cameFrom.ts';

const HOME = { path: '/home', search: '' };
const here = { path: '/runs' };
const T = 10_000;
/** The page a replace leaves, on screen long enough for a person to have pressed. */
const leaving = (label: string | null | undefined, over: Partial<CameFromLeaving> = {}): CameFromLeaving => ({
  path: here.path,
  label,
  shownAt: T - ACC_CAME_FROM_SETTLE_MS,
  ...over,
});
/** A step a person took in place from the view titled `label`. */
const step = (record: CameFromRecord | undefined, label: string | null) => cameFromAfterReplace(record, leaving(label), here, T);

describe('the views an entry opened in place', () => {
  it('is none where the entry opened straight on the view: a step back in the history is the way back', () => {
    expect(cameFromStack(undefined, null)).toEqual([]);
    expect(cameFromStack(undefined, 'run 12')).toEqual([]);
    expect(cameFromStack({ from: HOME }, 'run 12')).toEqual([]);
  });

  it('holds the list under a detail the list opened, and nothing once back on the list', () => {
    const onDetail = step({ from: HOME }, null);
    expect(onDetail).toEqual({ from: HOME, stack: [], left: null });
    expect(cameFromStack(onDetail, 'billing-core')).toEqual([null]);
    const onList = step(onDetail, 'billing-core');
    expect(cameFromStack(onList, null)).toEqual([]);
    // Another detail from the list: one view under it again, never two.
    expect(cameFromStack(step(onList, null), 'billing-edge')).toEqual([null]);
  });

  it('goes one deeper per view, list -> run -> Compare, and one up on the way back', () => {
    const onRun = step(undefined, null);
    const onCompare = step(onRun, 'run 12');
    expect(cameFromStack(onCompare, 'Compare')).toEqual([null, 'run 12']);
    expect(cameFromStack(step(onCompare, 'Compare'), 'run 12')).toEqual([null]);
  });

  it('keeps its count through a step that kept the view (a filter, a selected case)', () => {
    const filtered = step(step(undefined, null), 'run 12');
    expect(cameFromStack(filtered, 'run 12')).toEqual([null]);
  });

  it('counts only what was opened in place over a view pushed onto the history', () => {
    // An All agents row pushes straight onto a run: the history is its way back.
    const pushed = { from: HOME };
    expect(cameFromStack(pushed, 'run 12')).toEqual([]);
    // Compare, opened in place from that run, has the run under it; back on the run, the history again.
    const onCompare = step(pushed, 'run 12');
    expect(cameFromStack(onCompare, 'Compare')).toEqual(['run 12']);
    expect(cameFromStack(step(onCompare, 'Compare'), 'run 12')).toEqual([]);
  });
});

describe('the record an entry takes through a replace', () => {
  const record: CameFromRecord = { from: HOME, stack: [null], left: 'run 12' };

  it('starts over on a redirect to another page: only where the entry was opened from carries', () => {
    expect(cameFromAfterReplace(record, leaving('run 12', { path: '/overview' }), here, T)).toEqual({ from: HOME });
    expect(cameFromAfterReplace(undefined, leaving(null, { path: '/overview' }), here, T)).toEqual({});
  });

  it('carries as it is through the page’s own cleanup: inside the settle window, or from a view nobody saw', () => {
    expect(cameFromAfterReplace(record, leaving('run 12', { shownAt: T - ACC_CAME_FROM_SETTLE_MS + 1 }), here, T)).toEqual(record);
    expect(cameFromAfterReplace(record, leaving(undefined), here, T)).toEqual(record);
    expect(cameFromAfterReplace(record, leaving('run 12', { shownAt: null }), here, T)).toEqual(record);
    expect(cameFromAfterReplace({ from: HOME }, leaving(null, { shownAt: T }), here, T)).toEqual({ from: HOME });
  });

  it('counts a step a person took: the view it left, and what was under that view', () => {
    expect(cameFromAfterReplace(record, leaving('run 12'), here, T)).toEqual({ from: HOME, stack: [null], left: 'run 12' });
    expect(cameFromAfterReplace({ from: HOME }, leaving(null), here, T)).toEqual({ from: HOME, stack: [], left: null });
  });

  it('keeps a panel row’s mark through every replace: a redirect (Back’s climb), the page’s cleanup, a view opened in place', () => {
    const panel: CameFromRecord = { from: HOME, panel: true };
    expect(cameFromAfterReplace(panel, leaving(null, { path: '/overview' }), here, T)).toEqual({ from: HOME, panel: true });
    expect(cameFromAfterReplace({ panel: true }, leaving(null, { path: '/overview' }), here, T)).toEqual({ panel: true });
    expect(cameFromAfterReplace(panel, leaving(null, { shownAt: T }), here, T)).toEqual(panel);
    expect(cameFromAfterReplace(panel, leaving(null), here, T)).toEqual({ from: HOME, panel: true, stack: [], left: null });
  });
});

// The recorder in a real history (the browser's, as the HashRouter the app runs in).
const probe: { go: (to: string, options?: NavigateOptions) => void; by: (delta: number) => void; key: string; index: number | null } = {
  go: () => undefined,
  by: () => undefined,
  key: '',
  index: null,
};
const Probe: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const index = useHistoryIndex();
  // A page's sub-view title, here the URL's `?view=`.
  useCameFromRecorder(new URLSearchParams(location.search).get('view'));
  useEffect(() => {
    probe.go = (to, options) => navigate(to, options);
    probe.by = (delta) => navigate(delta);
    probe.key = location.key;
    probe.index = index;
  });
  return null;
};
const renderAt = (entry: string) => {
  window.history.replaceState(null, '', `#${entry}`);
  return render(React.createElement(HashRouter, null, React.createElement(Probe)));
};

describe('the recorder', () => {
  let clock = 1_000_000;
  beforeEach(() => {
    resetAccCameFrom();
    setAccShownPage(null);
    clock = 1_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => clock);
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    window.history.replaceState(null, '');
  });

  it('numbers the entry the app loaded on 0 and never records it', () => {
    renderAt('/home');
    expect(probe.index).toBe(0);
    expect(probe.key).toBe('default');
    expect(getAccCameFrom(probe.key)).toBeUndefined();
  });

  it('writes where a pushed entry was opened from, with the sub-view that page showed, and keeps it for a reload', () => {
    renderAt('/runs?view=run-12');
    act(() => probe.go('/agents/a/logs'));
    expect(probe.index).toBe(1);
    expect(getAccCameFrom(probe.key)).toEqual({ from: { path: '/runs', search: '?view=run-12', subview: 'run-12' } });
    // In the tab's own storage, keyed by the history entry, which a reload keeps.
    const stored = JSON.parse(window.sessionStorage.getItem('acc.cameFrom') ?? '{}') as Record<string, unknown>;
    expect(Object.keys(stored)).toEqual([probe.key]);
  });

  it('carries it through the page’s own cleanup and through a redirect', () => {
    renderAt('/home');
    act(() => probe.go('/agents/a/logs?spot=errors'));
    const from = { path: '/home', search: '', subview: null };
    // `?spot=` leaves at once: the same entry under a new key.
    act(() => probe.go('/agents/a/logs', { replace: true }));
    expect(probe.index).toBe(1);
    expect(getAccCameFrom(probe.key)).toEqual({ from });
    clock += 1000;
    act(() => probe.go('/agents/a', { replace: true }));
    expect(getAccCameFrom(probe.key)).toEqual({ from });
  });

  it('counts a view a person opened in place, and uncounts it on the way back', () => {
    renderAt('/home');
    act(() => probe.go('/agents/a/datasets'));
    clock += 1000;
    act(() => probe.go('/agents/a/datasets?view=billing-core', { replace: true }));
    expect(probe.index).toBe(1);
    expect(cameFromStack(getAccCameFrom(probe.key), 'billing-core')).toEqual([null]);
    clock += 1000;
    act(() => probe.go('/agents/a/datasets', { replace: true }));
    expect(cameFromStack(getAccCameFrom(probe.key), null)).toEqual([]);
    expect(getAccCameFrom(probe.key)?.from).toEqual({ path: '/home', search: '', subview: null });
  });

  it('writes it again on a step forward: the entry before may show another view by then', async () => {
    renderAt('/agents/a/datasets');
    act(() => probe.go('/agents/a/logs'));
    const logs = probe.key;
    expect(getAccCameFrom(logs)?.from).toEqual({ path: '/agents/a/datasets', search: '', subview: null });
    act(() => probe.by(-1));
    await waitFor(() => expect(probe.index).toBe(0));
    clock += 1000;
    act(() => probe.go('/agents/a/datasets?view=billing-core', { replace: true }));
    act(() => probe.by(1));
    await waitFor(() => expect(probe.index).toBe(1));
    expect(probe.key).toBe(logs);
    expect(getAccCameFrom(logs)?.from).toEqual({ path: '/agents/a/datasets', search: '?view=billing-core', subview: 'billing-core' });
  });

  it('marks the entry a panel row opened, and only that one, and keeps the mark through a replace and a step forward', async () => {
    renderAt('/agents/a/eval-runs');
    act(() => probe.go('/agents/a/deployments', { state: ACC_PANEL_OPEN_STATE }));
    expect(getAccCameFrom(probe.key)).toEqual({ from: { path: '/agents/a/eval-runs', search: '', subview: null }, panel: true });
    // Back's climb replaces the entry with the page one level up: the mark goes with it.
    clock += 1000;
    act(() => probe.go('/agents/a', { replace: true }));
    const climbed = probe.key;
    expect(getAccCameFrom(climbed)).toEqual({ from: { path: '/agents/a/eval-runs', search: '', subview: null }, panel: true });
    // Any other push is a track.
    act(() => probe.go('/agents/a/logs'));
    expect(getAccCameFrom(probe.key)).toEqual({ from: { path: '/agents/a', search: '', subview: null } });
    act(() => probe.by(-1));
    await waitFor(() => expect(probe.key).toBe(climbed));
    act(() => probe.by(1));
    await waitFor(() => expect(probe.index).toBe(2));
    expect(getAccCameFrom(probe.key)?.panel).toBeUndefined();
    act(() => probe.by(-1));
    await waitFor(() => expect(probe.key).toBe(climbed));
    expect(getAccCameFrom(climbed)?.panel).toBe(true);
  });

  it('forgets every record on reset', () => {
    renderAt('/home');
    act(() => probe.go('/agents/a/logs'));
    act(() => resetAccCameFrom());
    expect(getAccCameFrom(probe.key)).toBeUndefined();
    expect(window.sessionStorage.getItem('acc.cameFrom')).toBeNull();
  });
});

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

// The Playground canvas' tabs belong to the session: another session opens on its own tabs (the panel when it
// has none), and coming back reopens them as they were left, through a reload too. Graph, Trace and Event are
// always in the strip, coarse to fine, and never close; Trace and
// Event stay on one turn.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import { registerArchetype } from '../../../archetypes/registry.ts';
import { ADK_CANVAS_TABS_KEY, canvasScope, useCanvasTabs } from '../useCanvasTabs.ts';
import type { CanvasLinks } from '../../traces/thread.ts';

const LOCAL = { kind: 'local' };
const A = canvasScope(LOCAL, 'gear_advisor', 'session-a');
const B = canvasScope(LOCAL, 'gear_advisor', 'session-b');
const OTHER_AGENT = canvasScope(LOCAL, 'support_agent', 'session-c');
const DRAFT = canvasScope(LOCAL, 'gear_advisor', '');
const PINNED = ['event', 'trace', 'graph'];

/** Two turns: inv-1 (user-1, call-1, reply-1) and inv-2 (user-2, reply-2). */
const RUN_OF: Record<string, string> = { 'user-1': 'inv-1', 'call-1': 'inv-1', 'reply-1': 'inv-1', 'user-2': 'inv-2', 'reply-2': 'inv-2' };
const LINKS: { current: CanvasLinks } = {
  current: { runOf: (id) => RUN_OF[id], eventOf: (inv) => ({ 'inv-1': 'reply-1', 'inv-2': 'reply-2' })[inv] },
};

const mount = (scope: string, links?: { current: CanvasLinks }) =>
  renderHook(({ scope }) => useCanvasTabs(scope, links), { initialProps: { scope } });

beforeEach(() => window.sessionStorage.clear());
afterEach(cleanup);

describe('useAdkCanvasTabs', () => {
  it('keeps each session’s tabs, the one showing and what they inspect', () => {
    const { result, rerender } = mount(A);
    act(() => result.current.viewRun('inv-1'));
    act(() => result.current.inspectEvent('evt-7', 'response'));
    act(() => result.current.open('graph'));
    expect(result.current).toMatchObject({ tabs: PINNED, active: 'graph', eventId: 'evt-7', eventView: 'response', invocationId: 'inv-1' });

    // Another session, then another agent's: each opens on the panel, with nothing inspected.
    rerender({ scope: B });
    expect(result.current).toMatchObject({ tabs: PINNED, active: null, eventId: null, eventView: 'event', invocationId: null });
    act(() => result.current.open('events'));
    rerender({ scope: OTHER_AGENT });
    expect(result.current).toMatchObject({ tabs: PINNED, active: null });

    // Back: each session as it was left.
    rerender({ scope: A });
    expect(result.current).toMatchObject({ tabs: PINNED, active: 'graph', eventId: 'evt-7', eventView: 'response', invocationId: 'inv-1' });
    rerender({ scope: B });
    expect(result.current).toMatchObject({ tabs: ['events', ...PINNED], active: 'events' });
  });

  it('always shows Event, Trace and Graph, which never close; closing Events shows its neighbor', () => {
    const { result } = mount(A);
    act(() => result.current.open('events'));
    act(() => result.current.close('graph'));
    act(() => result.current.close('trace'));
    act(() => result.current.close('event'));
    expect(result.current).toMatchObject({ tabs: ['events', ...PINNED], active: 'events' });

    // The active Events closes: the tab after it (Event) shows, and the canvas stays open.
    act(() => result.current.close('events'));
    expect(result.current).toMatchObject({ tabs: PINNED, active: 'event' });
    // Opening a pinned tab only shows it: it is in the strip once.
    act(() => result.current.open('graph'));
    expect(result.current).toMatchObject({ tabs: PINNED, active: 'graph' });
  });

  it('keeps a collapsed canvas collapsed, and a closed tab closed', () => {
    const { result, rerender } = mount(A);
    act(() => result.current.open('trace'));
    act(() => result.current.open('events'));
    act(() => result.current.close('events'));
    act(() => result.current.collapse());
    rerender({ scope: B });
    rerender({ scope: A });
    expect(result.current).toMatchObject({ tabs: PINNED, active: null });
  });

  it('opens a message on Request or Response, an icon or marker on the Event view, and keeps the view while stepping', () => {
    const { result } = mount(A, LINKS);
    act(() => result.current.inspectEvent('user-1', 'request'));
    expect(result.current).toMatchObject({ active: 'event', eventId: 'user-1', eventView: 'request' });
    act(() => result.current.stepEvent('call-1'));
    expect(result.current).toMatchObject({ eventId: 'call-1', eventView: 'request' });
    act(() => result.current.inspectEvent('reply-1', 'response'));
    expect(result.current.eventView).toBe('response');
    act(() => result.current.inspectEvent('reply-1'));
    expect(result.current.eventView).toBe('event');
  });

  it('keeps the span open under the Trace tab’s Spans view, per session, through a reload, and drops it on another run', () => {
    const { result, rerender, unmount } = mount(A);
    act(() => result.current.viewRun('inv-1'));
    act(() => result.current.setSpanId('span-9'));
    expect(result.current.spanId).toBe('span-9');
    // Another session has none; coming back finds it where it was left.
    rerender({ scope: B });
    expect(result.current.spanId).toBeNull();
    rerender({ scope: A });
    expect(result.current.spanId).toBe('span-9');
    unmount();
    expect(mount(A).result.current.spanId).toBe('span-9');
    // Another run's span is not in this one: the picker starts the waterfall alone again.
    const again = mount(A);
    act(() => again.result.current.setInvocationId('inv-2'));
    expect(again.result.current.spanId).toBeNull();
  });

  it('keeps Trace and Event on one turn', () => {
    const { result } = mount(A, LINKS);
    // An event moves the Trace tab to its run.
    act(() => result.current.inspectEvent('user-2', 'request'));
    expect(result.current.invocationId).toBe('inv-2');
    // The Trace icon: the run, and the Event tab on the turn's reply, its default view.
    act(() => result.current.viewRun('inv-1'));
    expect(result.current).toMatchObject({ active: 'trace', invocationId: 'inv-1', eventId: 'reply-1', eventView: 'event' });
    // Picking another run follows with the Event tab.
    act(() => result.current.setInvocationId('inv-2'));
    expect(result.current).toMatchObject({ active: 'trace', invocationId: 'inv-2', eventId: 'reply-2' });
    act(() => result.current.stepEvent('user-2'));
    expect(result.current).toMatchObject({ invocationId: 'inv-2', eventId: 'user-2' });
    // A reply's View graph: the same run on the Graph tab, the Event tab on its turn.
    act(() => result.current.viewRun('inv-1', 'graph'));
    expect(result.current).toMatchObject({ tabs: PINNED, active: 'graph', invocationId: 'inv-1', eventId: 'reply-1', eventView: 'event' });
  });

  it('survives a reload of the same session, and reads what older visits stored', () => {
    const first = mount(A);
    act(() => first.result.current.inspectEvent('evt-2', 'request'));
    first.unmount();
    expect(window.sessionStorage.getItem(ADK_CANVAS_TABS_KEY)).toContain('evt-2');
    const { result } = mount(A);
    expect(result.current).toMatchObject({ tabs: PINNED, active: 'event', eventId: 'evt-2', eventView: 'request' });

    // Earlier, the pinned tabs were stored like any other, and there was no view or span.
    cleanup();
    window.sessionStorage.setItem(ADK_CANVAS_TABS_KEY, JSON.stringify({ [B]: { tabs: ['event', 'graph'], active: 'graph', eventId: 'e', invocationId: null } }));
    const older = mount(B);
    expect(older.result.current).toMatchObject({ tabs: PINNED, active: 'graph', eventId: 'e', eventView: 'event' });
  });

  it('carries a new session’s tabs to the id its first send creates', () => {
    const { result, rerender } = mount(DRAFT);
    act(() => result.current.open('graph'));
    act(() => result.current.adopt(A));
    // The draft keeps its copy until the URL follows, so the canvas doesn't blink.
    expect(result.current.active).toBe('graph');
    rerender({ scope: A });
    expect(result.current).toMatchObject({ tabs: PINNED, active: 'graph' });
  });

  it('starts the next new session on the panel, and forgets a deleted session', () => {
    const { result, rerender } = mount(DRAFT);
    act(() => result.current.open('graph'));
    act(() => result.current.forgetDrafts());
    expect(result.current).toMatchObject({ tabs: PINNED, active: null });

    rerender({ scope: A });
    act(() => result.current.open('events'));
    act(() => result.current.forget(A));
    expect(result.current).toMatchObject({ tabs: PINNED, active: null });
  });

  it('tells which session opens on its canvas before it opens (the switch fade plans the right side with it)', () => {
    const { result, rerender } = mount(A);
    act(() => result.current.open('graph'));
    rerender({ scope: B });
    expect(result.current.opensOnCanvas(A)).toBe(true);
    expect(result.current.opensOnCanvas(B)).toBe(false);
    // Collapsed to the panel, tabs kept: it opens on the panel.
    rerender({ scope: A });
    act(() => result.current.collapse());
    expect(result.current.opensOnCanvas(A)).toBe(false);
  });

  it('reopens a restored module tab, and drops one no module has', () => {
    const unregister = registerArchetype({
      id: 'fake-canvas-tab-module',
      label: 'Fake Canvas Tab',
      claims: () => false,
      build: {
        canvasTabs: [{ id: 'custom-tab', label: 'Custom', icon: 'extension', Component: () => null }],
      },
    });
    try {
      window.sessionStorage.setItem(ADK_CANVAS_TABS_KEY, JSON.stringify({ [A]: { tabs: ['custom-tab', 'gone'], active: 'gone' } }));
      const { result } = mount(A);
      expect(result.current).toMatchObject({ tabs: [...PINNED, 'custom-tab'], active: null });
    } finally {
      unregister();
    }
  });

  it('keeps Try it sessions apart from local ones', () => {
    expect(canvasScope({ kind: 'try', deploymentId: 'd1' }, 'gear_advisor', 's')).not.toBe(canvasScope(LOCAL, 'gear_advisor', 's'));
  });

  it('followLatest clears a pinned invocationId so sending a new turn advances the open Graph tab, and adopt carries draft tabs even after scope moves', () => {
    // Deployed Try it: session.id updates in the same render as activeSessionId, so scope is already `A` when adopt runs.
    const { result, rerender } = mount(DRAFT);
    act(() => result.current.open('graph'));
    rerender({ scope: A });
    act(() => result.current.adopt(A, DRAFT));
    expect(result.current.active).toBe('graph');

    // Viewing an earlier run pins invocationId; sending a new message calls followLatest() so the open tab follows the new run.
    act(() => result.current.viewRun('inv-1', 'graph'));
    expect(result.current).toMatchObject({ active: 'graph', invocationId: 'inv-1' });
    act(() => result.current.followLatest());
    expect(result.current).toMatchObject({ active: 'graph', invocationId: null, eventId: null, spanId: null });
  });
});

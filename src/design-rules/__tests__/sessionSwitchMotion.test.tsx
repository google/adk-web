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

// Guards ../AGENTS.md "Switching chat sessions: the thread fades, nothing travels" (user call
// 2026-10-09). A session switch fades the thread out and the next one in; rows of a switched-to
// session mount at rest, and only turns appended live may play their rise.
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { act, render, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ItemEntry, ItemEntryEnterContext } from '../../ui/shared/conversation/threadParts.tsx';
import { useSessionFade } from '../../features/playground/useSessionFade.ts';
import { SRC } from '../../../test/sourceIndex.ts';

const read = (rel: string) => fs.readFileSync(path.resolve(SRC, rel), 'utf8');

describe('a session switch fades the thread and moves nothing', () => {
  it('mounts thread rows at rest while the thread has not settled', () => {
    const { getByText } = render(
      <ItemEntryEnterContext.Provider value={false}>
        {/* eslint-disable-next-line acc/no-inline-user-copy */}
        <ItemEntry>restored row</ItemEntry>
      </ItemEntryEnterContext.Provider>,
    );
    expect(getByText('restored row').style.transform).not.toMatch(/translateY\([1-9]/);
  });

  it('still lets a row appended live rise', () => {
    // eslint-disable-next-line acc/no-inline-user-copy
    const { getByText } = render(<ItemEntry>live row</ItemEntry>);
    expect(getByText('live row').style.transform).toMatch(/translateY\(8px\)/);
  });

  it('fades out on a switch, waits for the session, then fades in and settles', () => {
    type P = { sessionId: string; shownId: string; ready: boolean; content: string };
    const { result, rerender } = renderHook((p: P) => useSessionFade({ ...p, firstIn: { duration: 0 }, reduceMotion: false }), {
      initialProps: { sessionId: 'a', shownId: 'a', ready: true, content: 'A' },
    });
    act(() => result.current.onAnimationComplete());
    expect(result.current.phase).toBe('idle');

    rerender({ sessionId: 'b', shownId: 'a', ready: false, content: 'A' });
    expect(result.current.phase).toBe('out');
    expect(result.current.animate.opacity).toBe(0);
    expect(result.current.rowsEnter).toBe(false);

    // The old thread stays frozen while the conversation swaps underneath it.
    rerender({ sessionId: 'b', shownId: 'b', ready: true, content: 'B' });
    expect(result.current.content).toBe('A');
    act(() => result.current.onAnimationComplete());
    expect(result.current.phase).toBe('in');
    expect(result.current.content).toBe('B');
    expect(result.current.rowsEnter).toBe(false);
    act(() => result.current.onAnimationComplete());
    expect(result.current.phase).toBe('idle');
    expect(result.current.rowsEnter).toBe(true);
  });

  it('does not treat a session created by sending as a switch', () => {
    type P = { sessionId: string; shownId: string; ready: boolean; content: string };
    const { result, rerender } = renderHook((p: P) => useSessionFade({ ...p, firstIn: { duration: 0 }, reduceMotion: false }), {
      initialProps: { sessionId: '', shownId: '', ready: true, content: 'empty' },
    });
    act(() => result.current.onAnimationComplete());
    rerender({ sessionId: 'new', shownId: 'new', ready: true, content: 'sent' });
    expect(result.current.phase).toBe('idle');
    expect(result.current.animate.opacity).toBe(1);
  });

  it('starts the fade from the click, before the switch re-renders the app', async () => {
    type P = { sessionId: string; shownId: string; ready: boolean; content: string };
    const { result, rerender } = renderHook((p: P) => useSessionFade({ ...p, firstIn: { duration: 0 }, reduceMotion: false }), {
      initialProps: { sessionId: 'a', shownId: 'a', ready: true, content: 'A' },
    });
    act(() => result.current.onAnimationComplete());
    let ran = false;
    act(() => result.current.begin(() => (ran = true)));
    expect(result.current.phase).toBe('out');
    expect(ran).toBe(false);
    await act(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(undefined)))));
    expect(ran).toBe(true);
    // The fade finished before the URL caught up: it keeps its place and fades in once loaded.
    act(() => result.current.onAnimationComplete());
    rerender({ sessionId: 'b', shownId: 'a', ready: false, content: 'A' });
    expect(result.current.phase).toBe('out');
    expect(result.current.waiting).toBe(true);
    rerender({ sessionId: 'b', shownId: 'b', ready: true, content: 'B' });
    expect(result.current.phase).toBe('in');
    expect(result.current.waiting).toBe(false);
    expect(result.current.content).toBe('B');
  });

  it('wires the ADK Playground to the owner', () => {
    const view = read('features/playground/PlaygroundView.tsx');
    expect(view).toMatch(/useSessionFade\(/);
    expect(view).toMatch(/<ItemEntryEnterContext\.Provider value=\{fade\.rowsEnter\}>/);
    expect(view).toMatch(/const shown = fade\.content;/);
    expect(view).toMatch(/turns=\{shown\.turns\}/);
    expect(view.match(/fade\.begin\(/g)?.length).toBeGreaterThanOrEqual(2);
    expect(read('features/playground/PlaygroundComposer.tsx')).toMatch(/travel=\{false\}/);
  });
});

// Guards ../AGENTS.md "Switching chat sessions" rule 5 (user call 2026-10-13: opening a session from the new session
// page slid the canvas in from the right edge; "those are two different views, so no need to have the right panel
// animate from one to another"). A switch to another view fades the whole page out, keeps its layout until then,
// swaps the layout at once while nothing shows, and fades the incoming view in.
describe('a switch to another view fades the page and moves nothing', () => {
  type View = { kind: 'new' | 'session'; side: 'panel' | 'canvas' | 'none' };
  type P = { sessionId: string; shownId: string; ready: boolean; content: string; view: View };
  const NEW_PANEL: View = { kind: 'new', side: 'panel' };
  const SESSION_CANVAS: View = { kind: 'session', side: 'canvas' };
  const SESSION_PANEL: View = { kind: 'session', side: 'panel' };
  const twoFrames = () => act(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(undefined)))));
  const settled = (initialProps: P) => {
    const hook = renderHook((p: P) => useSessionFade({ ...p, firstIn: { duration: 0 }, reduceMotion: false }), { initialProps });
    act(() => hook.result.current.onAnimationComplete());
    return hook;
  };

  it('holds the outgoing side until everything has faded, then lands the incoming one at once', async () => {
    const { result, rerender } = settled({ sessionId: '', shownId: '', ready: true, content: 'start', view: NEW_PANEL });
    const key = result.current.layoutKey;

    // The click: the page fades with the thread, and the panel stays the panel.
    act(() => result.current.begin(() => {}, SESSION_CANVAS));
    expect(result.current.viewOut).toBe(true);
    expect(result.current.frame.opacity).toBe(0);
    expect(result.current.side).toBe('panel');
    await twoFrames();

    // The URL names the session, which opens on its canvas: the layout still waits.
    rerender({ sessionId: 's', shownId: '', ready: false, content: 'start', view: SESSION_CANVAS });
    expect(result.current.side).toBe('panel');
    expect(result.current.layoutKey).toBe(key);
    rerender({ sessionId: 's', shownId: 's', ready: true, content: 'thread', view: SESSION_CANVAS });
    expect(result.current.content).toBe('start');
    expect(result.current.side).toBe('panel');

    // Faded: the canvas takes the side at once (a new layout key: the column lands, never morphs) and fades in.
    act(() => result.current.onAnimationComplete());
    expect(result.current.phase).toBe('in');
    expect(result.current.side).toBe('canvas');
    expect(result.current.layoutKey).toBe(key + 1);
    expect(result.current.viewIn).toBe(true);
    expect(result.current.viewOut).toBe(false);
    expect(result.current.frame.opacity).toBe(1);
    act(() => result.current.onAnimationComplete());
    expect(result.current.phase).toBe('idle');
    expect(result.current.viewIn).toBe(false);
  });

  it('fades the whole page for a new session and a session even when both show the panel', () => {
    const { result } = settled({ sessionId: 's', shownId: 's', ready: true, content: 'thread', view: SESSION_PANEL });
    act(() => result.current.begin(() => {}, NEW_PANEL));
    expect(result.current.viewOut).toBe(true);
    expect(result.current.side).toBe('panel');
  });

  it('fades only the thread between two sessions with the same page', async () => {
    const { result, rerender } = settled({ sessionId: 'a', shownId: 'a', ready: true, content: 'A', view: SESSION_PANEL });
    const key = result.current.layoutKey;
    act(() => result.current.begin(() => {}, SESSION_PANEL));
    expect(result.current.phase).toBe('out');
    expect(result.current.viewOut).toBe(false);
    expect(result.current.frame.opacity).toBe(1);
    await twoFrames();
    rerender({ sessionId: 'b', shownId: 'b', ready: true, content: 'B', view: SESSION_PANEL });
    act(() => result.current.onAnimationComplete());
    expect(result.current.phase).toBe('in');
    expect(result.current.layoutKey).toBe(key);
  });

  it('holds the layout through a switch the URL made (back and forward)', () => {
    const { result, rerender } = settled({ sessionId: 'a', shownId: 'a', ready: true, content: 'A', view: SESSION_CANVAS });
    rerender({ sessionId: '', shownId: 'a', ready: false, content: 'A', view: NEW_PANEL });
    expect(result.current.phase).toBe('out');
    expect(result.current.viewOut).toBe(true);
    expect(result.current.side).toBe('canvas');
  });

  it('widens a thread fade when the URL opens another view than the click said', async () => {
    const { result, rerender } = settled({ sessionId: 'a', shownId: 'a', ready: true, content: 'A', view: SESSION_PANEL });
    act(() => result.current.begin(() => {}));
    expect(result.current.viewOut).toBe(false);
    await twoFrames();
    rerender({ sessionId: 'b', shownId: 'a', ready: false, content: 'A', view: SESSION_CANVAS });
    expect(result.current.viewOut).toBe(true);
    expect(result.current.side).toBe('panel');
  });

  it('wires the Playground: the side, the geometry and the right-hand surfaces follow the fade', () => {
    const view = read('features/playground/PlaygroundView.tsx');
    // Geometry and surfaces read the side on screen, never the live canvas state.
    expect(view).toMatch(/const side = fade\.side;/);
    expect(view).toMatch(/const layoutCanvas = side === 'canvas';/);
    expect(view).toMatch(/layoutKey: fade\.layoutKey/);
    expect(view).toMatch(/showCanvas = side === 'canvas' && !fade\.viewOut/);
    // Every switch (a new session, another session) names the view it opens, so the page starts fading on the click.
    expect(view.match(/\}, nextView\(/g)?.length).toBe(2);
    // The panel never slides during a switch, and fades with the page.
    expect(view).toMatch(/slide=\{panelSlide && fade\.phase === 'idle'\}/);
    expect(view).toMatch(/\{fade\.viewOut \? shown\.panel : panel\}/);
    // The header row and the chat box fade with the page; a canvas arriving with a view fades in where it sits.
    expect(view).toMatch(/opacity: fade\.frame\.opacity/);
    expect(view).toMatch(/<motion\.div initial=\{false\} animate=\{fade\.frame\}>/);
    expect(view).toMatch(/transition: fade\.viewIn \? fade\.frame\.transition : CANVAS_IN/);
  });
});

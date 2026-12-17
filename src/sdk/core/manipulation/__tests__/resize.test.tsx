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

// createResize against plain DOM and through useResize: ACC's five splitters (PanelResize, NavRailResizeEdge,
// CanvasResizeHandle, ColumnResizeHandle, useSplit) as options, the window splitter keys, snap, collapse, reset,
// saved size, right to left, cues; and checkPattern('splitter') on the gallery demo and on broken copies.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { createStore } from '../../kernel/store.ts';
import type { GestureCue } from '../../kernel/feedback.ts';
import { createMemoryStorage } from '../../preferences/storage.ts';
import { createResize, type ResizeDragPreview, type ResizeOptions } from '../resize.ts';
import { boxOf, fire, installFrames, listenerLedger } from '../../drag/__tests__/dragHarness.ts';
import { checkPattern } from '../../../testing/checkPattern.ts';
import { formatReport } from '../../../testing/engine.ts';
import { press } from '../../../testing/input.ts';
import { useResize } from '../../../react/useResize.ts';
import { demo as resizeDemo } from '../../../gallery/demos/resize.demo.tsx';

type State = { size: number; dragging: boolean };
let frames: ReturnType<typeof installFrames> | undefined;
let el: HTMLElement;
// Fake frames only where a test drives a drag: checkPattern's settle waits for real ones.
const useFrames = () => {
  beforeEach(() => {
    frames = installFrames();
  });
};
const frame = () => frames?.frame();

beforeEach(() => {
  document.body.innerHTML = '<div id="edge" tabindex="0"></div>';
  el = document.getElementById('edge') as HTMLElement;
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  frames?.restore();
  frames = undefined;
  document.body.innerHTML = '';
  document.documentElement.removeAttribute('dir');
  document.documentElement.removeAttribute('style');
});

function setup(options: Partial<ResizeOptions<State>> = {}, size = 280) {
  const store = createStore<State>({ size, dragging: false });
  const cleanups: (() => void)[] = [];
  const commits: number[] = [];
  const resize = createResize<State>(
    { store, onDestroy: (fn) => void cleanups.push(fn) },
    { key: 'size', dragging: 'dragging', min: () => 200, max: () => 480, onCommit: (s) => commits.push(s), ...options },
  );
  const key = (key: string, init: KeyboardEventInit = {}) => {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
    resize.keydown(event, el);
    return event;
  };
  const drag = (dx: number, finish: 'up' | 'escape' = 'up') => {
    const down = fire(el, 'pointerdown', { x: 100, y: 10 });
    resize.pointerdown(down, el);
    fire(document, 'pointermove', { x: 100 + dx, y: 10 });
    frame();
    if (finish === 'escape') window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    fire(document, 'pointerup', { x: 100 + dx, y: 10 });
  };
  return { store, resize, key, drag, commits, destroy: () => cleanups.forEach((fn) => fn()) };
}

describe('createResize', () => {
  useFrames();
  it('follows a drag 1:1 on an end edge (the nav rail), clamps to min and max, and commits once on release', () => {
    const { store, drag, commits } = setup();
    drag(40);
    expect(store.get().size).toBe(320);
    expect(commits).toEqual([320]);
    drag(1000);
    expect(store.get().size).toBe(480);
    drag(-1000);
    expect(store.get().size).toBe(200);
  });

  it('grows a start edge when dragged toward the start (the settings panel left edge), and flips both in right to left', () => {
    const start = setup({ edge: () => 'start' });
    start.drag(-40);
    expect(start.store.get().size).toBe(320);
    start.key('ArrowLeft');
    expect(start.store.get().size).toBe(336);
    document.documentElement.setAttribute('dir', 'rtl');
    const end = setup();
    end.drag(-40);
    expect(end.store.get().size).toBe(320);
    end.key('ArrowLeft');
    expect(end.store.get().size).toBe(336);
  });

  it('marks dragging, holds the resize cursor on the page while dragging, and gives the old cursor back', () => {
    const { store, resize } = setup();
    document.documentElement.style.cursor = 'wait';
    const down = fire(el, 'pointerdown', { x: 100, y: 10 });
    resize.pointerdown(down, el);
    expect(store.get().dragging).toBe(true);
    expect(document.documentElement.style.cursor).toBe('col-resize');
    expect(resize.separatorAttrs(store.get())['data-dragging']).toBe('');
    fire(document, 'pointerup', { x: 100, y: 10 });
    expect(store.get().dragging).toBe(false);
    expect(document.documentElement.style.cursor).toBe('wait');
  });

  it('puts the size back when Escape cancels a drag, and cues trigger, rest and cancel for the pointer only', () => {
    const cues: GestureCue[] = [];
    const { store, drag, key, commits } = setup({ feedback: { cue: (cue) => cues.push(cue) } });
    drag(60, 'escape');
    expect(store.get().size).toBe(280);
    expect(commits).toEqual([]);
    drag(20);
    key('ArrowRight');
    expect(cues.map((cue) => cue.phase)).toEqual(['trigger', 'cancel', 'trigger', 'rest']);
  });

  it('steps 16px with the arrows along its axis, four steps with Shift, and ignores the cross axis and modifiers', () => {
    const { store, key } = setup();
    key('ArrowRight');
    expect(store.get().size).toBe(296);
    key('ArrowLeft', { shiftKey: true });
    expect(store.get().size).toBe(232);
    expect(key('ArrowUp').defaultPrevented).toBe(false);
    expect(key('ArrowRight', { ctrlKey: true }).defaultPrevented).toBe(false);
    expect(store.get().size).toBe(232);
  });

  it('runs on the y axis for a horizontal edge with Up and Down', () => {
    const { store, key, resize } = setup({ axis: () => 'y' });
    key('ArrowDown');
    expect(store.get().size).toBe(296);
    expect(key('ArrowRight').defaultPrevented).toBe(false);
    expect(resize.separatorAttrs(store.get())['aria-orientation']).toBe('horizontal');
    expect((resize.separatorAttrs(store.get()).style as Record<string, string>).cursor).toBe('row-resize');
  });

  it('goes to the limits with Home and End', () => {
    const { store, key } = setup();
    key('End');
    expect(store.get().size).toBe(480);
    key('Home');
    expect(store.get().size).toBe(200);
  });

  it('resets on double-click, and Enter goes to the default and back again (ACC reset, APG toggle)', () => {
    const { store, key, resize } = setup({ defaultSize: () => 340 }, 400);
    resize.dblclick(new MouseEvent('dblclick', { cancelable: true }));
    expect(store.get().size).toBe(340);
    key('ArrowRight');
    expect(store.get().size).toBe(356);
    key('Enter');
    expect(store.get().size).toBe(340);
    key('Enter');
    expect(store.get().size).toBe(356);
  });

  it('collapses with Enter and restores the size before, collapses from min with a step down, and Home collapses', () => {
    const { store, key, resize } = setup({ collapsedSize: () => 0, defaultSize: () => 300 }, 360);
    key('Enter');
    expect(store.get().size).toBe(0);
    expect(resize.collapsed()).toBe(true);
    expect(resize.separatorAttrs(store.get())['aria-valuemin']).toBe('0');
    expect(resize.separatorAttrs(store.get())['data-collapsed']).toBe('');
    key('Enter');
    expect(store.get().size).toBe(360);
    key('Home');
    expect(store.get().size).toBe(0);
    key('ArrowRight');
    expect(store.get().size).toBe(200);
    key('ArrowLeft');
    expect(store.get().size).toBe(0);
  });

  it('collapses when a drag passes half the gap below min, and stops at min short of it', () => {
    const { store, drag } = setup({ collapsedSize: () => 0 }, 280);
    drag(-150);
    expect(store.get().size).toBe(200);
    drag(-120);
    expect(store.get().size).toBe(0);
  });

  it('reports live pointer-tracked preview below min via onDragPreview and clears on release or Escape', () => {
    const previews: (ResizeDragPreview | null)[] = [];
    const { store, resize } = setup(
      { min: () => 240, max: () => 480, collapsedSize: () => 52, onDragPreview: (p) => previews.push(p) },
      240,
    );
    const down = fire(el, 'pointerdown', { x: 240, y: 10 });
    resize.pointerdown(down, el);
    fire(document, 'pointermove', { x: 180, y: 10 });
    frame();
    expect(previews.at(-1)).toEqual({ size: 180, collapsed: false });
    fire(document, 'pointermove', { x: 120, y: 10 });
    frame();
    expect(previews.at(-1)).toEqual({ size: 120, collapsed: true });
    expect(store.get().size).toBe(52);
    // Reversing back above threshold before release clears collapsed preview and keeps expanded.
    fire(document, 'pointermove', { x: 200, y: 10 });
    frame();
    expect(previews.at(-1)).toEqual({ size: 200, collapsed: false });
    fire(document, 'pointerup', { x: 200, y: 10 });
    expect(previews.at(-1)).toBeNull();
    expect(store.get().size).toBe(240);

    // Escape mid-drag clears preview and restores starting size.
    previews.length = 0;
    resize.pointerdown(fire(el, 'pointerdown', { x: 240, y: 10 }), el);
    fire(document, 'pointermove', { x: 100, y: 10 });
    frame();
    expect(previews.at(-1)).toEqual({ size: 100, collapsed: true });
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    fire(document, 'pointerup', { x: 100, y: 10 });
    expect(previews.at(-1)).toBeNull();
    expect(store.get().size).toBe(240);
  });

  it('keeps Enter resetting to defaultSize (never collapsing) when enterCollapses is false', () => {
    const { store, key } = setup(
      { min: () => 240, max: () => 480, defaultSize: () => 240, collapsedSize: () => 52, enterRestores: () => false, enterCollapses: () => false },
      320,
    );
    key('Enter');
    expect(store.get().size).toBe(240);
    key('Enter');
    expect(store.get().size).toBe(240);
    // Home still collapses; Enter from collapsed expands to defaultSize (240).
    key('Home');
    expect(store.get().size).toBe(52);
    key('Enter');
    expect(store.get().size).toBe(240);
  });

  it('commits the final reversed position on a controlled drag in one tick', () => {
    const seen: number[] = [];
    const commits: number[] = [];
    const { resize } = setup(
      {
        min: () => 240,
        max: () => 480,
        collapsedSize: () => 52,
        // Controlled: does not mutate store synchronously, like React before commit.
        set: (size) => (seen.push(size), true),
        onCommit: (size) => commits.push(size),
      },
      240,
    );
    resize.pointerdown(fire(el, 'pointerdown', { x: 240, y: 10 }), el);
    fire(document, 'pointermove', { x: 100, y: 10 });
    frame();
    fire(document, 'pointermove', { x: 200, y: 10 });
    frame();
    fire(document, 'pointerup', { x: 200, y: 10 });
    expect(seen).toEqual([52, 240]);
    expect(commits).toEqual([240]);
  });

  it('snaps a drag within 8px of a snap point and stops a key step on one', () => {
    const { store, drag, key } = setup({ snap: () => [320] });
    drag(34);
    expect(store.get().size).toBe(320);
    drag(-34);
    expect(store.get().size).toBe(286);
    key('ArrowRight', { shiftKey: true });
    expect(store.get().size).toBe(320);
  });

  it('works in shares for a split view (useSplit): scale is the container width, precision keeps three places', () => {
    const { store, drag, key } = setup({ min: () => 0.3, max: () => 0.7, step: () => 0.02, precision: 0.001, scale: () => 500 }, 0.5);
    drag(50);
    expect(store.get().size).toBe(0.6);
    key('ArrowRight');
    expect(store.get().size).toBe(0.62);
  });

  it('reads the saved size, writes it on commit, removes it at the default, and follows another tab', () => {
    const storage = createMemoryStorage('acc.test.resize');
    storage.set('999');
    const { store, resize, key, drag } = setup({ storage, defaultSize: () => 280 });
    expect(resize.savedSize()).toBe(480);
    drag(16);
    expect(storage.get()).toBe('296');
    key('ArrowLeft');
    expect(storage.get()).toBe(null);
    const other = createMemoryStorage('acc.test.resize');
    other.set('300');
    expect(store.get().size).toBe(300);
  });

  it('does nothing while disabled, and leaves no listener behind after a drag or destroy', () => {
    const ledger = listenerLedger();
    const a = setup({ disabled: () => true });
    a.drag(40);
    a.key('ArrowRight');
    expect(a.store.get().size).toBe(280);
    expect(a.resize.separatorAttrs(a.store.get())['aria-disabled']).toBe('true');
    const b = setup();
    b.drag(40);
    b.destroy();
    expect(ledger.leftover(['keydown', 'pointerdown', 'click'])).toEqual([]);
    ledger.restore();
  });

  it('ignores keys while an input method composes', () => {
    const { store, key } = setup();
    key('ArrowRight', { isComposing: true } as KeyboardEventInit);
    expect(store.get().size).toBe(280);
  });
});

const Edge: React.FC<{ onCommit?: (size: number) => void; controlled?: number; onChange?: (size: number) => void }> = ({ onCommit, controlled, onChange }) => {
  const r = useResize({ label: 'Panel', min: 200, max: 480, defaultSize: 280, collapsedSize: 0, value: controlled, onValueChange: onChange, onValueCommit: onCommit });
  return (
    <div>
      <div id="pane" style={{ width: r.size }} />
      <div {...r.separatorProps({ 'aria-controls': 'pane', 'data-testid': 'edge' })} />
    </div>
  );
};

describe('useResize', () => {
  it('renders a window splitter that a key moves, with commit reports, and a controlled value that wins', async () => {
    const commits: number[] = [];
    const { getByTestId, rerender } = render(<Edge onCommit={(s) => commits.push(s)} />);
    const edge = getByTestId('edge');
    expect(edge.getAttribute('role')).toBe('separator');
    expect(edge.getAttribute('aria-valuenow')).toBe('280');
    expect(edge.style.cursor).toBe('col-resize');
    act(() => edge.focus());
    await press(document, 'ArrowRight', (step) => act(step));
    expect(edge.getAttribute('aria-valuenow')).toBe('296');
    expect(commits).toEqual([296]);
    const asked: number[] = [];
    rerender(<Edge controlled={250} onChange={(s) => asked.push(s)} />);
    expect(edge.getAttribute('aria-valuenow')).toBe('250');
    await press(document, 'ArrowRight', (step) => act(step));
    expect(asked).toEqual([266]);
    expect(edge.getAttribute('aria-valuenow')).toBe('250');
  });

  it('passes checkPattern("splitter") on both gallery edges', async () => {
    const { container } = render(<resizeDemo.Component />);
    for (const part of ['resize-demo-split', 'resize-demo-panel']) {
      const report = await checkPattern(container.querySelector(`[data-sdk-part="${part}"]`) as Element, 'splitter', { run: (step) => act(step) });
      expect(report.passed, formatReport(report)).toBe(true);
      expect(report.results.find((r) => r.id === 'splitter/enter-toggles')?.status).toBe('pass');
    }
  });

  it('fails checkPattern("splitter") on broken copies: a static divider, no keys, a tooltip, no pane, no cursor', async () => {
    document.body.innerHTML = `
      <div id="a"><div role="separator" tabindex="0" aria-label="Edge" aria-orientation="vertical" aria-valuenow="50" aria-valuemin="0" aria-valuemax="100" title="Drag to resize"></div></div>
      <div id="b"><div role="separator" aria-orientation="vertical"></div></div>`;
    const a = await checkPattern(document.getElementById('a') as Element, 'splitter');
    const failed = a.failures.map((f) => f.id);
    expect(failed).toEqual(expect.arrayContaining(['splitter/controls', 'splitter/arrows', 'splitter/home-end', 'splitter/enter-toggles', 'splitter/cursor', 'splitter/no-tooltip']));
    const b = await checkPattern(document.getElementById('b') as Element, 'splitter');
    expect(b.failures.map((f) => f.id)).toEqual(['splitter/present']);
  });

  it('fails enter-toggles when Enter resets without restoring (ACC splitters before migration)', async () => {
    // The nav rail's edge today: Enter goes to the default, Enter again stays there.
    document.body.innerHTML = '<div id="root"><div id="p"></div><div id="e" role="separator" tabindex="0" aria-label="Edge" aria-controls="p" aria-orientation="vertical" aria-valuemin="200" aria-valuemax="480" style="cursor: col-resize"></div></div>';
    const edge = document.getElementById('e') as HTMLElement;
    let size = 300;
    const paint = () => edge.setAttribute('aria-valuenow', String(size));
    paint();
    edge.addEventListener('keydown', (event) => {
      const next = { ArrowLeft: size - 16, ArrowRight: size + 16, Home: 200, End: 480, Enter: 240 }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      size = Math.min(480, Math.max(200, next));
      paint();
    });
    const report = await checkPattern(document.getElementById('root') as Element, 'splitter');
    expect(report.failures.map((f) => f.id)).toEqual(['splitter/enter-toggles']);
  });
});

describe('the drag through React', () => {
  useFrames();
  it('moves the gallery split edge with a pointer drag', () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(500);
    const { container } = render(<resizeDemo.Component />);
    const edge = container.querySelector('[data-sdk-part="resize-demo-split-edge"]') as HTMLElement;
    boxOf(edge, () => ({ left: 280, top: 0, width: 16, height: 100 }));
    act(() => {
      fire(edge, 'pointerdown', { x: 288, y: 50 });
      fire(document, 'pointermove', { x: 338, y: 50 });
      frame();
      fire(document, 'pointerup', { x: 338, y: 50 });
    });
    expect(edge.getAttribute('aria-valuenow')).toBe('67');
    expect(localStorage.getItem('acc.sdk-demo.split')).toBe('67');
    vi.restoreAllMocks();
  });
});

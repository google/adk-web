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

// createConnect (dom project): a loose line that snaps to the nearest port that can take it, connecting on release;
// the keyboard path with arrows, Enter and Escape; refusals, roles, cues and announcements.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createStore } from '../../kernel/store.ts';
import type { GestureCue } from '../../kernel/feedback.ts';
import { connectMessage, createConnect, type ConnectDraft } from '../connect.ts';
import { boxOf, fire, installFrames } from '../../drag/__tests__/dragHarness.ts';

type State = { link: ConnectDraft | null };
let frames: ReturnType<typeof installFrames>;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  frames = installFrames();
  document.body.innerHTML = '<button id="a-out"></button><button id="b-in"></button><button id="c-in"></button><button id="a-in"></button>';
  const place: Record<string, [number, number]> = { 'a-out': [100, 100], 'b-in': [300, 50], 'c-in': [300, 200], 'a-in': [0, 100] };
  for (const [id, [x, y]] of Object.entries(place)) boxOf(document.getElementById(id) as HTMLElement, () => ({ left: x - 8, top: y - 8, width: 16, height: 16 }));
});
afterEach(() => {
  frames.restore();
  // Drain timers a drag left (its click swallow), so they cannot reach the next test.
  vi.runOnlyPendingTimers();
  vi.useRealTimers();
  document.body.innerHTML = '';
});

function setup() {
  const store = createStore<State>({ link: null });
  const made: string[] = [];
  const cues: GestureCue[] = [];
  const connect = createConnect<State>(
    { store, onDestroy: () => {} },
    {
      draft: 'link',
      canConnect: (from, to) => from.endsWith('-out') && to.endsWith('-in') && from[0] !== to[0],
      connect: (from, to) => (made.push(`${from}>${to}`), true),
      label: (key) => key.toUpperCase(),
      feedback: { cue: (cue) => cues.push(cue) },
    },
  );
  for (const id of ['a-out', 'b-in', 'c-in', 'a-in']) connect.bindPort(document.getElementById(id) as HTMLElement, id);
  return { store, connect, made, cues };
}

describe('createConnect', () => {
  it('drags a loose line that snaps within 28px of a port that can take it, and connects on release', () => {
    const { store, connect, made, cues } = setup();
    const out = document.getElementById('a-out') as HTMLElement;
    connect.pointerdown(fire(out, 'pointerdown', { x: 100, y: 100 }), 'a-out', out);
    fire(document, 'pointermove', { x: 200, y: 120 });
    frames.frame();
    expect(store.get().link).toMatchObject({ from: 'a-out', to: null, x: 200, y: 120 });
    expect(connect.role(store.get(), 'b-in')).toBe('candidate');
    expect(connect.role(store.get(), 'a-in')).toBeUndefined();
    fire(document, 'pointermove', { x: 290, y: 60 });
    frames.frame();
    expect(store.get().link).toMatchObject({ to: 'b-in', x: 300, y: 50 });
    expect(connect.role(store.get(), 'b-in')).toBe('target');
    fire(document, 'pointerup', { x: 290, y: 60 });
    expect(made).toEqual(['a-out>b-in']);
    expect(store.get().link).toBe(null);
    expect(cues.map((cue) => cue.phase)).toEqual(['trigger', 'nudge', 'rest']);
  });

  it('makes nothing when released away from any port or on Escape', () => {
    const { connect, made } = setup();
    const out = document.getElementById('a-out') as HTMLElement;
    connect.pointerdown(fire(out, 'pointerdown', { x: 100, y: 100 }), 'a-out', out);
    fire(document, 'pointermove', { x: 600, y: 600 });
    frames.frame();
    fire(document, 'pointerup', { x: 600, y: 600 });
    connect.pointerdown(fire(out, 'pointerdown', { x: 100, y: 100 }), 'a-out', out);
    fire(document, 'pointermove', { x: 300, y: 50 });
    frames.frame();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    fire(document, 'pointerup', { x: 300, y: 50 });
    expect(made).toEqual([]);
  });

  it('connects from the keyboard: start, arrows to the nearest candidate that way, Enter, with announcements', () => {
    const { store, connect, made } = setup();
    const key = (k: string) => connect.keydown(new KeyboardEvent('keydown', { key: k, cancelable: true }));
    expect(connect.start('b-in')).toBe(false);
    expect(connect.start('a-out')).toBe(true);
    vi.advanceTimersByTime(1);
    expect(document.querySelector('[data-sdk-announcer="assertive"]')?.textContent).toMatch(/^Connecting from A-OUT\./);
    key('ArrowRight');
    expect(store.get().link?.to).toBe('b-in');
    key('ArrowDown');
    expect(store.get().link?.to).toBe('c-in');
    key('Enter');
    expect(made).toEqual(['a-out>c-in']);
    vi.advanceTimersByTime(1);
    expect(document.querySelector('[data-sdk-announcer="assertive"]')?.textContent).toBe('Connected A-OUT to C-IN.');
    connect.start('a-out');
    key('Escape');
    expect(store.get().link).toBe(null);
    expect(key('ArrowRight')).toBe(false);
  });

  it('turns port keys into names in the default message', () => {
    expect(connectMessage({ type: 'target', from: 'a', to: 'b' }, (k) => `Port ${k}`)).toBe('To Port b.');
    expect(connectMessage({ type: 'cancel', from: 'a' })).toBe('Connection canceled.');
  });
});

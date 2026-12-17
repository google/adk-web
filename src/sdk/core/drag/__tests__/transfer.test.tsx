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

// createTransfer and bindExternalDrop against plain DOM (dom project): three lists side by side, rendered from the
// store and laid out by index.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SDK_ANNOUNCER_ATTR } from '../../kernel/announce.ts';
import type { GestureCue } from '../../kernel/feedback.ts';
import { createStore } from '../../kernel/store.ts';
import { bindExternalDrop, createTransfer, type TransferDraft, type TransferLists, type TransferOptions } from '../transfer.ts';
import { boxOf, fire, installFrames, listenerLedger } from './dragHarness.ts';

type State = { lists: TransferLists; draft: TransferDraft | null };

let frames: ReturnType<typeof installFrames>;
const said = () => document.querySelector(`[${SDK_ANNOUNCER_ATTR}="polite"]`)?.textContent ?? '';

beforeEach(() => {
  frames = installFrames();
});

afterEach(() => {
  frames.restore();
  vi.useRealTimers();
  document.body.innerHTML = '';
});

function setup(options: Partial<TransferOptions<State>> = {}, dir?: 'rtl') {
  document.body.innerHTML = `<div id="board"${dir ? ` dir="${dir}"` : ''}></div>`;
  const board = document.getElementById('board') as HTMLElement;
  const store = createStore<State>({ lists: { todo: ['a', 'b'], doing: ['c'], done: [] }, draft: null });
  const destroyers: (() => void)[] = [];
  const cues: GestureCue[] = [];
  const set = vi.fn((lists: TransferLists) => {
    store.set({ lists });
    return true;
  });
  const transfer = createTransfer<State>(
    { store, onDestroy: (cleanup) => destroyers.push(cleanup) },
    { key: 'lists', draft: 'draft', set, glide: false, autoScroll: false, feedback: { cue: (cue) => cues.push(cue), reducedMotion: () => true }, ...options },
  );
  const columns = new Map<string, HTMLElement>();
  const cards = new Map<string, HTMLElement>();
  ['todo', 'doing', 'done'].forEach((name, column) => {
    const ul = document.createElement('ul');
    ul.dataset.list = name;
    board.append(ul);
    const left = dir === 'rtl' ? 400 - column * 200 : column * 200;
    boxOf(ul, () => ({ left, top: 0, width: 180, height: 400 }));
    columns.set(name, ul);
    destroyers.push(transfer.bindList(ul, name));
  });
  for (const key of ['a', 'b', 'c']) {
    const li = document.createElement('li');
    li.textContent = key.toUpperCase();
    li.tabIndex = 0;
    boxOf(li, () => {
      const ul = li.parentElement as HTMLElement;
      const box = ul.getBoundingClientRect();
      return { left: box.left, top: [...ul.children].indexOf(li) * 50, width: 180, height: 40 };
    });
    cards.set(key, li);
    destroyers.push(transfer.bindItem(li, key));
  }
  const render = () => {
    const lists = transfer.lists(store.get());
    for (const [name, keys] of Object.entries(lists)) for (const key of keys) columns.get(name)?.append(cards.get(key) as HTMLElement);
  };
  render();
  store.subscribe(render);
  let last: ReturnType<typeof transfer.keydown>;
  board.addEventListener('keydown', (event) => {
    last = transfer.keydown(event, Object.entries(Object.fromEntries(cards)).find(([, el]) => el === event.target)?.[0] ?? '');
  });
  const press = (key: string, target: HTMLElement) => {
    last = undefined;
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    target.dispatchEvent(event);
    return last;
  };
  const shown = () => Object.fromEntries([...columns].map(([name, ul]) => [name, [...ul.children].map((li) => li.textContent?.toLowerCase())]));
  return { store, transfer, set, cues, cards, press, shown, destroy: () => destroyers.splice(0).forEach((cleanup) => cleanup()) };
}

describe('createTransfer: keys', () => {
  it('picks up with Space, moves within a list and across lists, and drops with Space', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { set, cards, press, shown } = setup();
    expect(press(' ', cards.get('a')!)).toEqual({ type: 'grab', key: 'a' });
    vi.advanceTimersByTime(1);
    expect(said()).toBe('A picked up, todo, 1 of 2.');
    press('ArrowDown', cards.get('a')!);
    expect(shown().todo).toEqual(['b', 'a']);
    press('ArrowRight', cards.get('a')!);
    expect(shown()).toEqual({ todo: ['b'], doing: ['c', 'a'], done: [] });
    press('Enter', cards.get('a')!);
    expect(set).toHaveBeenCalledTimes(1);
    expect((set.mock.calls[0] as unknown[])[1]).toMatchObject({ reason: 'keyboard-move', key: 'a', from: 'todo', to: 'doing', index: 1 });
  });

  it('skips a list that refuses the item, and says so when none is left', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { cards, press, shown } = setup({ accepts: (_key, list) => list !== 'doing', listLabel: (list) => ({ todo: 'To do', doing: 'Doing', done: 'Done' })[list] });
    press(' ', cards.get('a')!);
    press('ArrowRight', cards.get('a')!);
    expect(shown().done).toEqual(['a']);
    expect(press('ArrowRight', cards.get('a')!)).toEqual({ type: 'refused', key: 'a' });
    press('ArrowLeft', cards.get('a')!);
    expect(shown().todo).toEqual(['a', 'b']);
    press('ArrowRight', cards.get('a')!);
    vi.advanceTimersByTime(300);
    expect(said()).toBe('A, Done, 1 of 1.');
  });

  it('mirrors Left and Right right to left, and puts the item back with Escape', () => {
    const { store, cards, press, shown, set } = setup({}, 'rtl');
    press(' ', cards.get('a')!);
    press('ArrowLeft', cards.get('a')!);
    expect(shown().doing).toEqual(['a', 'c']);
    press('Escape', cards.get('a')!);
    expect(shown()).toEqual({ todo: ['a', 'b'], doing: ['c'], done: [] });
    expect(store.get().draft).toBeNull();
    expect(set).not.toHaveBeenCalled();
  });
});

describe('createTransfer: pointer', () => {
  it('drags a card into another list, plays its cues, and commits on release', () => {
    const { cards, shown, set, cues, transfer } = setup();
    const down = fire(cards.get('b')!, 'pointerdown', { x: 90, y: 70 });
    transfer.pointerdown(down, 'b');
    fire(document, 'pointermove', { x: 300, y: 70 });
    frames.frame();
    expect(shown().doing).toEqual(['c', 'b']);
    fire(document, 'pointerup', { x: 300, y: 70 });
    expect((set.mock.calls[0] as unknown[])[1]).toMatchObject({ reason: 'drag', from: 'todo', to: 'doing', source: 'mouse' });
    expect(cues.map((cue) => cue.phase)).toEqual(['trigger', 'nudge', 'rest']);
  });

  it('keeps the card in the last list that took it when released over a list that refuses it', () => {
    const { cards, shown, set, transfer } = setup({ accepts: (_key, list) => list !== 'done' });
    const down = fire(cards.get('a')!, 'pointerdown', { x: 90, y: 20 });
    transfer.pointerdown(down, 'a');
    fire(document, 'pointermove', { x: 300, y: 20 });
    frames.frame();
    fire(document, 'pointermove', { x: 500, y: 20 });
    frames.frame();
    expect(shown().done).toEqual([]);
    fire(document, 'pointerup', { x: 500, y: 20 });
    expect((set.mock.calls[0] as unknown[])[1]).toMatchObject({ to: 'doing' });
  });

  it('leaves no listener behind after a destroy mid-drag', () => {
    const ledger = listenerLedger();
    try {
      const { cards, transfer, destroy } = setup();
      const down = fire(cards.get('a')!, 'pointerdown', { x: 90, y: 20 });
      transfer.pointerdown(down, 'a');
      fire(document, 'pointermove', { x: 300, y: 20 });
      frames.frame();
      destroy();
      expect(document.querySelector('[data-drag-preview]')).toBeNull();
      expect(ledger.leftover(['pointerdown', 'keydown'])).toEqual([]);
    } finally {
      ledger.restore();
    }
  });

  it('moves from code only into a list that takes the item', () => {
    const { transfer, store } = setup({ accepts: (_key, list) => list !== 'done' });
    expect(transfer.move('a', 'done', 0)).toBe(false);
    expect(transfer.move('a', 'doing', 0)).toBe(true);
    expect(store.get().lists.doing).toEqual(['a', 'c']);
  });
});

describe('bindExternalDrop', () => {
  it('accepts a file or text dropped from the OS onto a list through dataTransfer', () => {
    document.body.innerHTML = '<ul><li>one</li><li>two</li></ul>';
    const ul = document.querySelector('ul') as HTMLElement;
    const items = [...ul.querySelectorAll('li')] as HTMLElement[];
    items.forEach((li, i) => boxOf(li, () => ({ left: 0, top: i * 50, width: 100, height: 40 })));
    const onOver = vi.fn();
    const onDrop = vi.fn();
    const stop = bindExternalDrop(ul, { items: () => items, onOver, onDrop });
    const file = new File(['x'], 'notes.txt', { type: 'text/plain' });
    const event = (type: string, y: number, data: { types: string[]; files?: File[]; text?: string }) => {
      const e = new Event(type, { bubbles: true, cancelable: true }) as DragEvent;
      Object.defineProperty(e, 'clientY', { value: y });
      Object.defineProperty(e, 'clientX', { value: 10 });
      Object.defineProperty(e, 'dataTransfer', {
        value: { types: data.types, files: data.files ?? [], dropEffect: 'none', getData: (kind: string) => (kind === 'text/plain' ? (data.text ?? '') : '') },
      });
      ul.dispatchEvent(e);
      return e;
    };
    const over = event('dragover', 60, { types: ['Files'] });
    expect(over.defaultPrevented).toBe(true);
    expect(onOver).toHaveBeenLastCalledWith(1);
    const drop = event('drop', 90, { types: ['Files', 'text/plain'], files: [file], text: 'hello' });
    expect(drop.defaultPrevented).toBe(true);
    expect(onDrop).toHaveBeenCalledWith(expect.objectContaining({ files: [file], text: 'hello', index: 2 }));
    expect(onOver).toHaveBeenLastCalledWith(null);
    // Something the list does not take is left to the browser.
    const other = event('dragover', 10, { types: ['application/x-moz-node'] });
    expect(other.defaultPrevented).toBe(false);
    stop();
    event('drop', 10, { types: ['Files'] });
    expect(onDrop).toHaveBeenCalledTimes(1);
  });
});

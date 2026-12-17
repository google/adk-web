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

// createTreeReorder against plain DOM (dom project): an outline of agents and tools rendered from the store.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SDK_ANNOUNCER_ATTR } from '../../kernel/announce.ts';
import { createStore } from '../../kernel/store.ts';
import { createTreeReorder, type TreeReorderDraft, type TreeReorderOptions, type TreeReorderRow } from '../treeReorder.ts';
import { boxOf, fire, installFrames } from './dragHarness.ts';

type State = { rows: TreeReorderRow[]; draft: TreeReorderDraft | null };

const ROWS: TreeReorderRow[] = [
  { key: 'router', depth: 0 },
  { key: 'billing', depth: 1 },
  { key: 'refunds', depth: 2 },
  { key: 'search', depth: 1 },
  { key: 'index', depth: 2 },
];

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

function setup(options: Partial<TreeReorderOptions<State>> = {}, dir?: 'rtl') {
  document.body.innerHTML = `<ul id="tree"${dir ? ` dir="${dir}"` : ''}></ul>`;
  const tree = document.getElementById('tree') as HTMLElement;
  const store = createStore<State>({ rows: ROWS, draft: null });
  const destroyers: (() => void)[] = [];
  const set = vi.fn((rows: TreeReorderRow[]) => {
    store.set({ rows });
    return true;
  });
  const reorder = createTreeReorder<State>(
    { store, onDestroy: (cleanup) => destroyers.push(cleanup) },
    { key: 'rows', draft: 'draft', set, glide: false, autoScroll: false, preview: false, ...options },
  );
  const els = new Map<string, HTMLElement>();
  for (const { key } of ROWS) {
    const li = document.createElement('li');
    li.textContent = key;
    li.tabIndex = 0;
    boxOf(li, () => ({ left: 0, top: [...tree.children].indexOf(li) * 30, width: 300, height: 28 }));
    els.set(key, li);
    destroyers.push(reorder.bind(li, key));
  }
  const render = () => {
    for (const row of reorder.rows(store.get())) {
      const li = els.get(row.key) as HTMLElement;
      li.dataset.depth = String(row.depth);
      tree.append(li);
    }
  };
  render();
  store.subscribe(render);
  let last: ReturnType<typeof reorder.keydown>;
  tree.addEventListener('keydown', (event) => {
    last = reorder.keydown(event, (event.target as HTMLElement).textContent ?? '');
  });
  const press = (key: string, row: string) => {
    last = undefined;
    els.get(row)!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    return last;
  };
  const shown = () => reorder.rows(store.get()).map((row) => `${row.key}:${row.depth}`);
  return { store, reorder, set, els, press, shown };
}

describe('createTreeReorder', () => {
  it('moves a row with everything under it, in and out of levels, and announces the level and parent', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { press, shown, set } = setup();
    press(' ', 'billing');
    vi.advanceTimersByTime(1);
    expect(said()).toBe('billing picked up, level 2 in router, 1 of 2.');
    // Between search and its child index, billing must go in as deep as index, so it never adopts it.
    press('ArrowDown', 'billing');
    expect(shown()).toEqual(['router:0', 'search:1', 'billing:2', 'refunds:3', 'index:2']);
    // One more step and it returns to the level it aims for.
    press('ArrowDown', 'billing');
    expect(shown()).toEqual(['router:0', 'search:1', 'index:2', 'billing:1', 'refunds:2']);
    press('ArrowLeft', 'billing');
    expect(shown()).toEqual(['router:0', 'search:1', 'index:2', 'billing:0', 'refunds:1']);
    vi.advanceTimersByTime(300);
    expect(said()).toBe('billing, level 1, 2 of 2.');
    press('Enter', 'billing');
    expect((set.mock.calls[0] as unknown[])[1]).toMatchObject({ key: 'billing', parent: null, index: 1, reason: 'keyboard-move' });
  });

  it('mirrors Left and Right right to left, and puts the row back with Escape', () => {
    const { press, shown, store } = setup({}, 'rtl');
    press(' ', 'search');
    press('ArrowLeft', 'search');
    expect(shown()).toContain('search:2');
    press('Escape', 'search');
    expect(store.get().rows).toEqual(ROWS);
    expect(store.get().draft).toBeNull();
  });

  it('refuses places a node accepts rule rejects, choosing the nearest accepted depth', () => {
    // Tools (refunds, index) live only under agents (billing, search); agents only under the router.
    const tools = new Set(['refunds', 'index']);
    const agents = new Set(['billing', 'search']);
    const accepts = (key: string, parent: string | null) =>
      tools.has(key) ? parent !== null && agents.has(parent) : agents.has(key) ? parent === 'router' : parent === null;
    const { press, shown, reorder } = setup({ accepts });
    press(' ', 'refunds');
    press('ArrowLeft', 'refunds');
    expect(shown()).toEqual(ROWS.map((row) => `${row.key}:${row.depth}`));
    press('ArrowDown', 'refunds');
    // Below search, a tool goes under search (depth 2), never at the agents' level.
    expect(shown()).toEqual(['router:0', 'billing:1', 'search:1', 'refunds:2', 'index:2']);
    press('Escape', 'refunds');
    expect(reorder.move('search', null, 0)).toBe(false);
    // An agent moving down skips the slot inside search's tools, where every depth is refused.
    press(' ', 'billing');
    press('ArrowDown', 'billing');
    expect(shown()).toEqual(['router:0', 'search:1', 'index:2', 'billing:1', 'refunds:2']);
  });

  it('keeps a block within maxDepth', () => {
    const { press, shown } = setup({ maxDepth: () => 2 });
    press(' ', 'search');
    press('ArrowRight', 'search');
    // Search with its child at depth 3 would break the limit, so it stays.
    expect(shown()).toContain('search:1');
  });

  it('drags a row down and sideways a level for every 24px', () => {
    const { reorder, els, shown } = setup();
    const down = fire(els.get('search')!, 'pointerdown', { x: 50, y: 95 });
    reorder.pointerdown(down, 'search');
    fire(document, 'pointermove', { x: 30, y: 30 });
    frames.frame();
    expect(shown()[1]).toBe('search:1');
    fire(document, 'pointermove', { x: 26, y: 20 });
    frames.frame();
    expect(shown().slice(0, 3)).toEqual(['router:0', 'search:1', 'index:2']);
    fire(document, 'pointerup', { x: 26, y: 20 });
  });
});

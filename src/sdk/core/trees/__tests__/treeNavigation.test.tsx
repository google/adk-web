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

// The tree helpers driving createRovingFocus against plain DOM (dom project): flat rows rendered from the visible
// keys, a virtualized window, a lazy branch, focus that follows a collapse, and cleanup.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createStore } from '../../kernel/store.ts';
import { createRovingFocus } from '../../focus/rovingFocus.ts';
import {
  createTreeCollection,
  setTreeExpanded,
  toggleTreeChecked,
  treeCheckedStates,
  treeFocusTarget,
  treeFromPaths,
  treeItemAttrs,
  treeRovingMove,
  visibleTreeRows,
  type TreeCollection,
  type TreeCollectionNode,
} from '../index.ts';

type State = { stop: string | null };
const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

interface Harness {
  el(key: string): HTMLElement | null;
  press(key: string, init?: KeyboardEventInit): void;
  expanded(): readonly string[];
  setExpanded(next: readonly string[]): void;
  setTree(next: TreeCollection): void;
  roving: ReturnType<typeof createRovingFocus<State>>;
  container: HTMLElement;
  destroy(): void;
}

/**
 * A minimal renderer: one `div[role=treeitem]` per row that shows (or per row in `window` for a virtualized list),
 * each joined to roving focus, with its ARIA from `treeItemAttrs`.
 */
function mount(
  initial: TreeCollection,
  options: { expanded?: readonly string[]; labels?: Record<string, string>; window?: number; typeahead?: boolean; onLoad?: (keys: string[]) => void } = {},
): Harness {
  document.body.innerHTML = '<div role="tree" aria-label="t" id="tree"></div>';
  const container = document.getElementById('tree') as HTMLElement;
  let tree = initial;
  let expanded = options.expanded ?? [];
  let offset = 0;
  const store = createStore<State>({ stop: null });
  const destroyers: (() => void)[] = [];
  const bound = new Map<string, { el: HTMLElement; leave: () => void }>();

  const visible = () => tree.visible(expanded);
  const roving = createRovingFocus<State>(
    { store, onDestroy: (cleanup) => destroyers.push(cleanup) },
    {
      key: 'stop',
      typeahead: options.typeahead ? { label: (key) => options.labels?.[key] ?? key } : false,
      order: options.window ? visible : undefined,
      reveal: options.window
        ? (key) => {
            const at = visible().indexOf(key);
            const size = options.window as number;
            if (at < offset) offset = at;
            else if (at >= offset + size) offset = at - size + 1;
            render();
          }
        : undefined,
      move: treeRovingMove({
        tree: () => tree,
        expanded: () => expanded,
        onToggle: (action) => {
          if (action.type === 'collapse') {
            const next = setTreeExpanded(expanded, action.keys, false);
            const target = treeFocusTarget(tree, next, [store.get().stop]);
            if (target) roving.focus(target);
            expanded = next;
          } else {
            expanded = setTreeExpanded(expanded, action.keys, true);
            if (action.load.length) options.onLoad?.(action.load);
          }
          render();
        },
      }),
    },
  );

  function render() {
    const keys = options.window ? visible().slice(offset, offset + options.window) : visible();
    const keep = new Set(keys);
    for (const [key, entry] of bound) {
      if (keep.has(key)) continue;
      entry.leave();
      entry.el.remove();
      bound.delete(key);
    }
    let before: Node | null = null;
    for (const key of keys) {
      let entry = bound.get(key);
      const created = !entry;
      if (!entry) {
        const el = document.createElement('div');
        el.setAttribute('role', 'treeitem');
        el.dataset.key = key;
        el.textContent = options.labels?.[key] ?? key;
        entry = { el, leave: () => {} };
        bound.set(key, entry);
      }
      const { el } = entry;
      for (const [name, value] of Object.entries(treeItemAttrs(tree, key, { expanded: expanded.includes(key) }))) {
        el.setAttribute(name, String(value));
      }
      el.tabIndex = roving.tabIndex(store.get(), { key, props: undefined });
      const slot: Node | null = before ? before.nextSibling : container.firstChild;
      if (el !== slot) container.insertBefore(el, slot);
      if (created) entry.leave = roving.bind(el, { key, props: undefined });
      before = el;
    }
  }
  destroyers.push(store.subscribe(() => render()));
  render();

  return {
    el: (key) => bound.get(key)?.el ?? null,
    press(key, init = {}) {
      const target = document.activeElement as HTMLElement;
      const event = new KeyboardEvent('keydown', { key, cancelable: true, bubbles: true, ...init });
      roving.keydown(event, target);
    },
    expanded: () => expanded,
    setExpanded(next) {
      expanded = next;
      render();
    },
    setTree(next) {
      tree = next;
      render();
    },
    roving,
    container,
    destroy() {
      for (const entry of bound.values()) entry.leave();
      destroyers.forEach((cleanup) => cleanup());
    },
  };
}

const nodes = (...pairs: [string, string | null, boolean?][]): TreeCollectionNode[] =>
  pairs.map(([key, parent, branch]) => ({ key, parent, branch }));

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('tree helpers on createRovingFocus', () => {
  it('walks a tree with arrows: open, enter, leave, close, Home and End', async () => {
    const tree = createTreeCollection(nodes(['run', null], ['plan', 'run'], ['answer', 'run'], ['notes', null]));
    const view = mount(tree);
    await flush();
    view.el('run')?.focus();
    view.press('ArrowRight');
    expect(view.expanded()).toEqual(['run']);
    expect(view.el('run')?.getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement).toBe(view.el('run'));
    view.press('ArrowRight');
    expect(document.activeElement).toBe(view.el('plan'));
    view.press('ArrowLeft');
    expect(document.activeElement).toBe(view.el('run'));
    view.press('End');
    expect(document.activeElement).toBe(view.el('notes'));
    view.press('Home');
    view.press('ArrowLeft');
    expect(view.expanded()).toEqual([]);
    expect(view.el('plan')).toBeNull();
    view.destroy();
  });

  it('collapsing a branch that holds focus moves focus to the branch and keeps the typeahead buffer', async () => {
    const tree = createTreeCollection(nodes(['run', null], ['beta', 'run'], ['bravo', 'run'], ['bolt', null], ['oak', null]));
    const labels = { run: 'Run', beta: 'Beta', bravo: 'Bravo', bolt: 'Bolt', oak: 'Oak' };
    const view = mount(tree, { expanded: ['run'], labels, typeahead: true });
    await flush();
    view.el('beta')?.focus();
    view.press('b');
    expect(document.activeElement).toBe(view.el('bravo'));

    // A pointer press on the branch's chevron closes it while its child holds focus.
    const next = setTreeExpanded(view.expanded(), ['run'], false);
    view.roving.focus(treeFocusTarget(tree, next, ['bravo']) as string);
    view.setExpanded(next);
    expect(document.activeElement).toBe(view.el('run'));
    await flush();

    // "b" + "o" is still one query: it finds Bolt, where a fresh "o" would find Oak.
    view.press('o');
    expect(document.activeElement).toBe(view.el('bolt'));
    view.destroy();
  });

  it('expands a lazy branch on ArrowRight and focuses its first child when loaded', async () => {
    let tree = createTreeCollection(nodes(['logs', null, true], ['notes', null]));
    const onLoad = vi.fn();
    const view = mount(tree, { onLoad });
    await flush();
    view.el('logs')?.focus();
    view.press('ArrowRight');
    expect(onLoad).toHaveBeenCalledWith(['logs']);
    expect(view.el('logs')?.getAttribute('aria-expanded')).toBe('true');
    view.press('ArrowRight');
    expect(document.activeElement).toBe(view.el('logs'));

    // The children arrive: focus waits for the first one to bind, then moves.
    tree = createTreeCollection(nodes(['logs', null, true], ['logs/1', 'logs'], ['logs/2', 'logs'], ['notes', null]));
    view.roving.focus('logs/1');
    view.setTree(tree);
    await flush();
    expect(document.activeElement).toBe(view.el('logs/1'));
    expect(view.el('logs/1')?.getAttribute('aria-level')).toBe('2');
    view.destroy();
  });

  it('tree rows in a virtualizer keep roving focus and aria-level/setsize/posinset correct', async () => {
    const pairs: [string, string | null][] = [['root', null]];
    for (let at = 1; at <= 1000; at++) pairs.push([`row${at}`, 'root']);
    const tree = createTreeCollection(nodes(...pairs));
    const view = mount(tree, { expanded: ['root'], window: 10 });
    await flush();
    expect(view.container.children).toHaveLength(10);
    view.el('root')?.focus();
    view.press('End');
    await flush();
    const last = view.el('row1000') as HTMLElement;
    expect(document.activeElement).toBe(last);
    expect(view.container.children).toHaveLength(10);
    expect([last.getAttribute('aria-level'), last.getAttribute('aria-posinset'), last.getAttribute('aria-setsize')]).toEqual(['2', '1000', '1000']);
    expect([...view.container.querySelectorAll('[tabindex="0"]')]).toEqual([last]);
    view.press('ArrowLeft');
    await flush();
    expect(document.activeElement).toBe(view.el('root'));
    expect(view.el('root')?.getAttribute('aria-posinset')).toBe('1');
    view.destroy();
  });

  it('a right-to-left tree opens with ArrowLeft and leaves with ArrowRight', async () => {
    const tree = createTreeCollection(nodes(['run', null], ['plan', 'run']));
    const view = mount(tree);
    view.container.setAttribute('dir', 'rtl');
    await flush();
    view.el('run')?.focus();
    view.press('ArrowLeft');
    expect(view.expanded()).toEqual(['run']);
    view.press('ArrowLeft');
    expect(document.activeElement).toBe(view.el('plan'));
    view.press('ArrowRight');
    expect(document.activeElement).toBe(view.el('run'));
    view.destroy();
  });

  it('ignores keys during composition (IME)', async () => {
    const tree = createTreeCollection(nodes(['run', null], ['plan', 'run']));
    const view = mount(tree);
    await flush();
    view.el('run')?.focus();
    view.press('ArrowRight', { isComposing: true });
    expect(view.expanded()).toEqual([]);
    view.destroy();
  });

  it('the tree helpers leave no timer or listener behind: they are pure', () => {
    vi.useFakeTimers();
    const add = vi.spyOn(EventTarget.prototype, 'addEventListener');
    const items = treeFromPaths(['a/b', 'a/c', 'd/']);
    const tree = createTreeCollection(nodes(['a', null], ['a/b', 'a'], ['a/c', 'a']));
    visibleTreeRows(items, ['a']);
    treeCheckedStates(tree, toggleTreeChecked(tree, [], 'a'));
    treeFocusTarget(tree, [], ['a/b']);
    expect(vi.getTimerCount()).toBe(0);
    expect(add).not.toHaveBeenCalled();
    add.mockRestore();
  });
});

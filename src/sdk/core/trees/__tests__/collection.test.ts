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

import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  TRACE_TREE_PRESET,
  createTreeCollection,
  revealTreeKey,
  setTreeExpanded,
  treeDataNodes,
  treeFocusTarget,
  treeItemAttrs,
  treeKeyAction,
  treeRovingMove,
  visibleTreeRows,
  type TreeItemData,
} from '../index.ts';

afterEach(() => vi.restoreAllMocks());

const DATA: TreeItemData[] = [
  {
    value: 'run',
    label: 'Run',
    children: [
      { value: 'plan', label: 'Plan', children: [{ value: 'search', label: 'Search' }] },
      { value: 'tools', label: 'Tools', children: [] },
      { value: 'answer', label: 'Answer' },
    ],
  },
  { value: 'notes', label: 'Notes' },
];
const tree = createTreeCollection(treeDataNodes(DATA));

/** A chain `n0 > n1 > ... > n{depth-1}`. */
const chain = (depth: number) =>
  createTreeCollection(Array.from({ length: depth }, (_, at) => ({ key: `n${at}`, parent: at ? `n${at - 1}` : null })));

describe('createTreeCollection', () => {
  it('reads parents, children, levels and sibling positions', () => {
    expect(tree.size).toBe(6);
    expect(tree.children(null)).toEqual(['run', 'notes']);
    expect(tree.children('run')).toEqual(['plan', 'tools', 'answer']);
    expect(tree.parent('search')).toBe('plan');
    expect(tree.parent('run')).toBeNull();
    expect(tree.level('search')).toBe(3);
    expect(tree.position('tools')).toEqual({ index: 2, size: 3 });
    expect(tree.position('notes')).toEqual({ index: 2, size: 2 });
    expect(tree.ancestors('search')).toEqual(['run', 'plan']);
    expect(tree.descendants('run')).toEqual(['plan', 'search', 'tools', 'answer']);
    expect(tree.keys()).toEqual(['run', 'plan', 'search', 'tools', 'answer', 'notes']);
    expect(tree.node('plan')?.item.label).toBe('Plan');
  });

  it('answers safely for a key it does not hold', () => {
    expect(tree.has('nope')).toBe(false);
    expect(tree.level('nope')).toBe(0);
    expect(tree.position('nope')).toEqual({ index: 0, size: 0 });
    expect(tree.children('nope')).toEqual([]);
    expect(tree.descendants('nope')).toEqual([]);
    expect(tree.parent('nope')).toBeNull();
  });

  it('marks a branch with no children known yet as unloaded (a lazy branch)', () => {
    expect(tree.isBranch('tools')).toBe(true);
    expect(tree.isUnloaded('tools')).toBe(true);
    expect(tree.isUnloaded('plan')).toBe(false);
    expect(tree.isBranch('answer')).toBe(false);
  });

  it('shows the children of open branches only, and hides the open child of a closed parent', () => {
    expect(tree.visible([])).toEqual(['run', 'notes']);
    expect(tree.visible(['run'])).toEqual(['run', 'plan', 'tools', 'answer', 'notes']);
    expect(tree.visible(['plan'])).toEqual(['run', 'notes']);
    expect(tree.visible(['run', 'plan'])).toEqual(['run', 'plan', 'search', 'tools', 'answer', 'notes']);
  });

  it('keeps the visible list while the expanded keys stay the same, even as a new array or a Set', () => {
    const first = tree.visible(['run', 'plan']);
    expect(tree.visible(['plan', 'run'])).toBe(first);
    expect(tree.visible(new Set(['run', 'plan']))).toBe(first);
    expect(tree.visible(['run'])).not.toBe(first);
  });

  it('nests a child listed before its parent (trace spans arrive out of order)', () => {
    const spans = createTreeCollection([
      { key: 'tool', parent: 'step' },
      { key: 'step', parent: 'root' },
      { key: 'root', parent: null },
    ]);
    expect(spans.children(null)).toEqual(['root']);
    expect(spans.level('tool')).toBe(3);
  });

  it('orders siblings with compare (spans by start time)', () => {
    const spans = createTreeCollection(
      [
        { key: 'root', parent: null, start: 0 },
        { key: 'late', parent: 'root', start: 30 },
        { key: 'early', parent: 'root', start: 10 },
      ],
      { compare: (a, b) => a.start - b.start },
    );
    expect(spans.children('root')).toEqual(['early', 'late']);
    expect(spans.position('early')).toEqual({ index: 1, size: 2 });
  });

  it('puts a node whose parent is not listed at the top level', () => {
    const orphans = createTreeCollection([{ key: 'a', parent: 'missing' }]);
    expect(orphans.children(null)).toEqual(['a']);
    expect(orphans.level('a')).toBe(1);
  });

  it('keeps the first node of a duplicate key and warns instead of skipping silently', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const dupes = createTreeCollection([
      { key: 'dup-a', parent: null },
      { key: 'dup-a', parent: 'x' },
    ]);
    expect(dupes.size).toBe(1);
    expect(warn.mock.calls.some(([text]) => String(text).includes('"dup-a" is listed twice'))).toBe(true);
  });

  it('cuts a parent loop at its first listed node and warns, instead of spinning forever', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const looped = createTreeCollection([
      { key: 'loop-a', parent: 'loop-b' },
      { key: 'loop-b', parent: 'loop-a' },
      { key: 'self', parent: 'self' },
    ]);
    expect(looped.children(null)).toEqual(['self', 'loop-a']);
    expect(looped.ancestors('loop-b')).toEqual(['loop-a']);
    expect(looped.level('loop-b')).toBe(2);
    expect(looped.keys()).toEqual(['self', 'loop-a', 'loop-b']);
    expect(warn).toHaveBeenCalled();
  });

  it('a 20-level tree builds and walks without recursion limit errors', () => {
    const deep = chain(20);
    expect(deep.level('n19')).toBe(20);
    expect(deep.visible(deep.keys())).toHaveLength(20);
  });

  it('a 100k-level tree builds, walks and checks levels without a stack overflow', () => {
    const deep = chain(100_000);
    expect(deep.level('n99999')).toBe(100_000);
    expect(deep.descendants('n0')).toHaveLength(99_999);
    expect(deep.contains('n0', 'n99999')).toBe(true);
    expect(visibleTreeRows(nest(5_000), ['d0'])).toHaveLength(2);
  });

  it('contains tells a node inside a subtree from the node itself and from outsiders', () => {
    expect(tree.contains('run', 'search')).toBe(true);
    expect(tree.contains('run', 'run')).toBe(false);
    expect(tree.contains('plan', 'answer')).toBe(false);
  });
});

/** Nested data `d0 > d1 > ...` for the deep data tests. */
function nest(depth: number): TreeItemData[] {
  let children: TreeItemData[] | undefined;
  for (let at = depth - 1; at >= 0; at--) children = [{ value: `d${at}`, label: `D${at}`, children }];
  return children ?? [];
}

describe('treeDataNodes', () => {
  it('lists parents before children; children [] is a branch, no children is a leaf', () => {
    const nodes = treeDataNodes(DATA);
    expect(nodes.map((node) => [node.key, node.parent, node.branch])).toEqual([
      ['run', null, true],
      ['plan', 'run', true],
      ['search', 'plan', false],
      ['tools', 'run', true],
      ['answer', 'run', false],
      ['notes', null, false],
    ]);
    expect(nodes[0]?.item).toBe(DATA[0]);
  });

  it('flattens 5,000 levels of nesting without recursion', () => {
    expect(treeDataNodes(nest(5_000))).toHaveLength(5_000);
  });
});

describe('visibleTreeRows', () => {
  it('gives each visible row its level, flat index, sibling position, set size and open state', () => {
    const rows = visibleTreeRows(DATA, ['run']);
    expect(rows.map((row) => [row.item.value, row.parent, row.level, row.index, row.posinset, row.setsize, row.branch, row.expanded])).toEqual([
      ['run', null, 1, 0, 1, 2, true, true],
      ['plan', 'run', 2, 1, 1, 3, true, false],
      ['tools', 'run', 2, 2, 2, 3, true, false],
      ['answer', 'run', 2, 3, 3, 3, false, false],
      ['notes', null, 1, 4, 2, 2, false, false],
    ]);
    expect(rows[0]?.item).toBe(DATA[0]);
  });

  it('agrees with the collection on level, position and visibility', () => {
    const expanded = ['run', 'plan'];
    const rows = visibleTreeRows(DATA, expanded);
    expect(rows.map((row) => row.item.value)).toEqual(tree.visible(expanded));
    for (const row of rows) {
      expect(row.level).toBe(tree.level(row.item.value));
      expect({ index: row.posinset, size: row.setsize }).toEqual(tree.position(row.item.value));
    }
  });
});

describe('treeItemAttrs', () => {
  it('derives aria-level, aria-posinset, aria-setsize and aria-expanded from the tree, not the DOM', () => {
    expect(treeItemAttrs(tree, 'tools', { expanded: false })).toEqual({
      'aria-level': 2,
      'aria-posinset': 2,
      'aria-setsize': 3,
      'aria-expanded': 'false',
    });
    expect(treeItemAttrs(tree, 'answer', { expanded: true, selected: false, disabled: true })).toEqual({
      'aria-level': 2,
      'aria-posinset': 3,
      'aria-setsize': 3,
      'aria-selected': 'false',
      'aria-disabled': 'true',
    });
    expect(treeItemAttrs(tree, 'tools', { expanded: true, loading: true })['aria-busy']).toBe('true');
  });
});

describe('revealTreeKey and setTreeExpanded', () => {
  it('opens the ancestors of a key and returns the same array when nothing changes', () => {
    const expanded = ['notes'];
    expect(revealTreeKey(tree, expanded, 'search')).toEqual(['notes', 'run', 'plan']);
    const open = ['run', 'plan'];
    expect(revealTreeKey(tree, open, 'search')).toBe(open);
  });

  it('opens and closes keys without duplicates', () => {
    const expanded = ['run'];
    expect(setTreeExpanded(expanded, ['run', 'plan', 'plan'], true)).toEqual(['run', 'plan']);
    expect(setTreeExpanded(expanded, ['run'], true)).toBe(expanded);
    expect(setTreeExpanded(['run', 'plan'], ['run'], false)).toEqual(['plan']);
    expect(setTreeExpanded(expanded, ['plan'], false)).toBe(expanded);
  });
});

describe('treeFocusTarget', () => {
  it('collapsing a branch that holds focus moves focus to the outermost collapsed ancestor', () => {
    expect(treeFocusTarget(tree, ['plan'], ['search'])).toBe('run');
    expect(treeFocusTarget(tree, ['run'], ['search'])).toBe('plan');
    expect(treeFocusTarget(tree, ['run', 'plan'], ['search'])).toBe('search');
  });

  it('the trace preset falls from a hidden focused row to the selected row, then the first', () => {
    const skip = { hidden: TRACE_TREE_PRESET.hidden };
    expect(treeFocusTarget(tree, ['run'], ['search', 'answer'], skip)).toBe('answer');
    expect(treeFocusTarget(tree, [], ['search', 'answer'], skip)).toBe('run');
  });

  it('TRACE_TREE_PRESET holds the trace tree numbers: no typeahead, no wrap, skip, 32px and 56px rows', () => {
    expect(TRACE_TREE_PRESET).toEqual({ typeahead: false, loop: false, hidden: 'skip', rowIntrinsicHeight: 32, rowIntrinsicHeightTwoLines: 56 });
    expect(Object.isFrozen(TRACE_TREE_PRESET)).toBe(true);
  });

  it('skips a candidate the tree no longer holds, and answers null for an empty tree', () => {
    expect(treeFocusTarget(tree, ['run'], ['removed', 'tools'])).toBe('tools');
    expect(treeFocusTarget(createTreeCollection([]), [], ['a'])).toBeNull();
  });
});

const key = (k: string, extra: Partial<KeyboardEvent> = {}) => ({ key: k, ...extra });

describe('treeKeyAction', () => {
  const base = { tree, expanded: ['run'] as string[] };

  it('ArrowDown and ArrowUp move through visible rows without wrapping; Home and End go to the ends', () => {
    expect(treeKeyAction(key('ArrowDown'), { ...base, focused: 'run' })).toMatchObject({ type: 'move', key: 'plan' });
    expect(treeKeyAction(key('ArrowUp'), { ...base, focused: 'plan' })).toMatchObject({ type: 'move', key: 'run' });
    expect(treeKeyAction(key('ArrowDown'), { ...base, focused: 'notes' })).toBeUndefined();
    expect(treeKeyAction(key('ArrowUp'), { ...base, focused: 'run' })).toBeUndefined();
    expect(treeKeyAction(key('End'), { ...base, focused: 'run' })).toMatchObject({ key: 'notes' });
    expect(treeKeyAction(key('Home'), { ...base, focused: 'answer' })).toMatchObject({ key: 'run' });
  });

  it('ArrowRight opens a closed branch, then moves to its first child; does nothing on a leaf', () => {
    expect(treeKeyAction(key('ArrowRight'), { tree, expanded: [], focused: 'run' })).toEqual({ type: 'expand', keys: ['run'], load: [], deep: false });
    expect(treeKeyAction(key('ArrowRight'), { ...base, focused: 'run' })).toMatchObject({ type: 'move', key: 'plan' });
    expect(treeKeyAction(key('ArrowRight'), { ...base, focused: 'answer' })).toBeUndefined();
  });

  it('ArrowRight on a lazy branch reports load, and does nothing while it is open with no children yet', () => {
    expect(treeKeyAction(key('ArrowRight'), { ...base, focused: 'tools' })).toEqual({ type: 'expand', keys: ['tools'], load: ['tools'], deep: false });
    expect(treeKeyAction(key('ArrowRight'), { tree, expanded: ['run', 'tools'], focused: 'tools' })).toBeUndefined();
  });

  it('ArrowLeft closes an open branch, else moves to the parent; nothing on a closed top-level row', () => {
    expect(treeKeyAction(key('ArrowLeft'), { ...base, focused: 'run' })).toEqual({ type: 'collapse', keys: ['run'] });
    expect(treeKeyAction(key('ArrowLeft'), { ...base, focused: 'answer' })).toMatchObject({ type: 'move', key: 'run' });
    expect(treeKeyAction(key('ArrowLeft'), { tree, expanded: [], focused: 'run' })).toBeUndefined();
  });

  it('right to left swaps ArrowLeft and ArrowRight', () => {
    expect(treeKeyAction(key('ArrowLeft'), { tree, expanded: [], focused: 'run', rtl: true })).toMatchObject({ type: 'expand' });
    expect(treeKeyAction(key('ArrowRight'), { ...base, focused: 'answer', rtl: true })).toMatchObject({ type: 'move', key: 'run' });
    expect(treeKeyAction(key('ArrowRight'), { ...base, focused: 'run', rtl: true })).toEqual({ type: 'collapse', keys: ['run'] });
  });

  it('* opens every closed sibling branch; Alt+ArrowRight opens the whole subtree and asks to open lazy ones on load', () => {
    expect(treeKeyAction(key('*'), { ...base, focused: 'answer' })).toEqual({ type: 'expand', keys: ['plan', 'tools'], load: ['tools'], deep: false });
    expect(treeKeyAction(key('ArrowRight', { altKey: true }), { tree, expanded: [], focused: 'run' })).toEqual({
      type: 'expand',
      keys: ['run', 'plan', 'tools'],
      load: ['tools'],
      deep: true,
    });
    expect(treeKeyAction(key('ArrowLeft', { altKey: true }), { tree, expanded: ['run', 'plan'], focused: 'run' })).toEqual({
      type: 'collapse',
      keys: ['run', 'plan'],
    });
  });

  it('the trace preset keeps groups open while searching: ArrowLeft moves to the parent instead', () => {
    const searching = { ...base, expanded: ['run', 'plan'], collapsible: () => false };
    expect(treeKeyAction(key('ArrowLeft'), { ...searching, focused: 'plan' })).toMatchObject({ type: 'move', key: 'run' });
  });

  it('a branch that may not open ignores ArrowRight and *', () => {
    const locked = { tree, expanded: [] as string[], expandable: (k: string) => k !== 'run' };
    expect(treeKeyAction(key('ArrowRight'), { ...locked, focused: 'run' })).toBeUndefined();
    expect(treeKeyAction(key('*'), { ...locked, focused: 'notes' })).toBeUndefined();
  });

  it('a disabled item still takes focus by arrows (APG), and items narrows where arrows land', () => {
    expect(treeKeyAction(key('ArrowDown'), { ...base, focused: 'run' })).toMatchObject({ key: 'plan' });
    expect(treeKeyAction(key('ArrowDown'), { ...base, focused: 'run', items: ['run', 'tools', 'notes'] })).toMatchObject({ key: 'tools' });
  });

  it('leaves composition (IME), Ctrl and Meta chords and unknown keys alone', () => {
    expect(treeKeyAction(key('ArrowDown', { isComposing: true }), { ...base, focused: 'run' })).toBeUndefined();
    expect(treeKeyAction(key('ArrowDown', { keyCode: 229 }), { ...base, focused: 'run' })).toBeUndefined();
    expect(treeKeyAction(key('ArrowDown', { ctrlKey: true }), { ...base, focused: 'run' })).toBeUndefined();
    expect(treeKeyAction(key('ArrowDown', { metaKey: true }), { ...base, focused: 'run' })).toBeUndefined();
    expect(treeKeyAction(key('ArrowDown', { altKey: true }), { ...base, focused: 'run' })).toBeUndefined();
    expect(treeKeyAction(key('x'), { ...base, focused: 'run' })).toBeUndefined();
    expect(treeKeyAction(key('ArrowDown'), { ...base, focused: 'gone' })).toBeUndefined();
  });

  it('reports Shift on a move, for a multi-select tree that extends a range', () => {
    expect(treeKeyAction(key('ArrowDown', { shiftKey: true }), { ...base, focused: 'run' })).toMatchObject({ shift: true });
  });

  it('resolves a key press on a 100k-row tree from data, with no DOM query', () => {
    const wide = createTreeCollection(Array.from({ length: 100_000 }, (_, at) => ({ key: `r${at}`, parent: null })));
    for (let at = 0; at < 20; at++) {
      expect(treeKeyAction(key('ArrowDown'), { tree: wide, expanded: [], focused: `r${at * 4000}` })).toMatchObject({
        key: `r${at * 4000 + 1}`,
      });
    }
  });
});

describe('treeRovingMove', () => {
  const items = (keys: string[]) => keys.map((k) => ({ key: k, props: undefined }));
  const fakeEvent = (k: string) => ({ key: k, preventDefault: vi.fn() }) as unknown as KeyboardEvent;

  it('returns the key to focus for moves and reports opens and closes to onToggle with preventDefault', () => {
    let expanded: readonly string[] = [];
    const onToggle = vi.fn((action: { type: string; keys: string[] }) => {
      expanded = setTreeExpanded(expanded, action.keys, action.type === 'expand');
    });
    const move = treeRovingMove({ tree: () => tree, expanded: () => expanded, onToggle });
    const from = { key: 'run', props: undefined, el: {} as HTMLElement };
    const right = fakeEvent('ArrowRight');
    expect(move(right, { from, items: items(['run', 'notes']), rtl: false })).toBeUndefined();
    expect(right.preventDefault).toHaveBeenCalled();
    expect(expanded).toEqual(['run']);
    expect(move(fakeEvent('ArrowRight'), { from, items: items(['run', 'plan', 'tools', 'answer', 'notes']), rtl: false })).toBe('plan');
    expect(move(fakeEvent('ArrowLeft'), { from, items: items(['run', 'plan']), rtl: true })).toBe('plan');
    expect(move(fakeEvent('q'), { from, items: items(['run']), rtl: false })).toBeUndefined();
  });
});

describe('review wave 1: a lazy branch that loaded empty (m4)', () => {
  it('m4: a branch whose load came back empty never asks to load again and reads as a leaf', () => {
    const lazy = createTreeCollection([{ key: 'a', parent: null, branch: true }]);
    expect(treeKeyAction(key('ArrowRight'), { tree: lazy, expanded: [], focused: 'a' })).toEqual({ type: 'expand', keys: ['a'], load: ['a'], deep: false });
    const loaded = createTreeCollection([{ key: 'a', parent: null, branch: true, loaded: true }]);
    expect(loaded.isUnloaded('a')).toBe(false);
    expect(loaded.isBranch('a')).toBe(false);
    expect(treeKeyAction(key('ArrowRight'), { tree: loaded, expanded: [], focused: 'a' })).toBeUndefined();
  });

  it('m4: nested data says it with `loaded`, and its row is not a branch (no aria-expanded)', () => {
    const items = [{ value: 'a', label: 'A', children: [], loaded: true }, { value: 'b', label: 'B', children: [] }];
    const nodes = treeDataNodes(items);
    const data = createTreeCollection(nodes);
    expect(data.isUnloaded('a')).toBe(false);
    expect(data.isUnloaded('b')).toBe(true);
    expect(visibleTreeRows(items, ['a', 'b']).map((row) => [row.item.value, row.branch])).toEqual([
      ['a', false],
      ['b', true],
    ]);
  });
});

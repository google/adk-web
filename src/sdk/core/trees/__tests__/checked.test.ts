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

import { describe, expect, it } from 'vitest';
import { checkedAttrs } from '../../kernel/attrs.ts';
import {
  createTreeCollection,
  normalizeTreeChecked,
  toggleTreeChecked,
  treeCheckedStates,
  treeDataNodes,
  treeFromPaths,
  type TreeCollectionNode,
} from '../index.ts';

// src > (ui > a, b), c ; docs (lazy) ; readme
const tree = createTreeCollection(treeDataNodes(treeFromPaths(['src/ui/a', 'src/ui/b', 'src/c', 'docs/', 'readme'])));

describe('treeCheckedStates', () => {
  it('reads a branch checked when all its leaves are, mixed when some are, unchecked when none are', () => {
    const state = treeCheckedStates(tree, ['src/ui/a']);
    expect(state('src/ui/a')).toBe(true);
    expect(state('src/ui')).toBe('mixed');
    expect(state('src')).toBe('mixed');
    expect(state('src/c')).toBe(false);
    const all = treeCheckedStates(tree, ['src/ui/a', 'src/ui/b']);
    expect(all('src/ui')).toBe(true);
    expect(all('src')).toBe('mixed');
  });

  it('a branch in the value stands for every leaf under it, whatever strategy wrote it', () => {
    const state = treeCheckedStates(tree, ['src']);
    expect(['src', 'src/ui', 'src/ui/a', 'src/c'].map(state)).toEqual([true, true, true, true]);
  });

  it('feeds the kernel checkedAttrs directly with its mixed value', () => {
    expect(checkedAttrs(treeCheckedStates(tree, ['src/c'])('src'))).toEqual({ 'data-checked': 'mixed' });
  });

  it('independent: no cascade and no mixed state; unknown keys ignored', () => {
    const state = treeCheckedStates(tree, ['src', 'ghost'], 'independent');
    expect(state('src')).toBe(true);
    expect(state('src/c')).toBe(false);
    expect(treeCheckedStates(tree, ['ghost'])('src')).toBe(false);
  });
});

describe('toggleTreeChecked', () => {
  it('checks a branch by checking its leaves, and reports per strategy in tree order', () => {
    expect(toggleTreeChecked(tree, [], 'src/ui')).toEqual(['src/ui/a', 'src/ui/b']);
    expect(toggleTreeChecked(tree, ['src/c'], 'src/ui', { strategy: 'trunk' })).toEqual(['src']);
    expect(toggleTreeChecked(tree, ['src/c'], 'src/ui', { strategy: 'branch' })).toEqual(['src', 'src/ui', 'src/ui/a', 'src/ui/b', 'src/c']);
    expect(toggleTreeChecked(tree, [], 'src/ui', { strategy: 'trunk' })).toEqual(['src/ui']);
  });

  it('a fully checked branch unchecks; a partly checked one checks the rest', () => {
    expect(toggleTreeChecked(tree, ['src/ui/a', 'src/ui/b'], 'src/ui')).toEqual([]);
    expect(toggleTreeChecked(tree, ['src/ui/a'], 'src/ui')).toEqual(['src/ui/a', 'src/ui/b']);
    expect(toggleTreeChecked(tree, ['src/ui/a'], 'src/ui/a')).toEqual([]);
  });

  it('tri-state parent shows mixed with a refused leaf and unchecks correctly', () => {
    const checkable = (key: string) => key !== 'src/ui/b';
    const once = toggleTreeChecked(tree, [], 'src', { checkable });
    expect(once).toEqual(['src/ui/a', 'src/c']);
    const state = treeCheckedStates(tree, once);
    expect(state('src')).toBe('mixed');
    expect(state('src/ui')).toBe('mixed');
    expect(toggleTreeChecked(tree, once, 'src', { checkable })).toEqual([]);
  });

  it('a refused leaf keeps its check while its branch toggles around it', () => {
    const checkable = (key: string) => key !== 'src/ui/b';
    expect(toggleTreeChecked(tree, ['src/ui/b'], 'src/ui', { checkable })).toEqual(['src/ui/a', 'src/ui/b']);
    expect(toggleTreeChecked(tree, ['src/ui/a', 'src/ui/b'], 'src/ui', { checkable })).toEqual(['src/ui/b']);
  });

  it('a refused branch shields its whole subtree', () => {
    const checkable = (key: string) => key !== 'src/ui';
    expect(toggleTreeChecked(tree, [], 'src', { checkable })).toEqual(['src/c']);
  });

  it('a refused or no-op press returns the same array, so a React state setter bails out', () => {
    const value = ['src/c'];
    expect(toggleTreeChecked(tree, value, 'src/c', { checkable: () => false })).toBe(value);
    const empty = createTreeCollection([{ key: 'b', parent: null, branch: true }, { key: 'b/x', parent: 'b' }]);
    expect(toggleTreeChecked(empty, value, 'b', { checkable: (key) => key === 'b' })).toBe(value);
  });

  it('independent toggles the key alone and still respects checkable', () => {
    expect(toggleTreeChecked(tree, ['src/c'], 'src', { strategy: 'independent' })).toEqual(['src/c', 'src']);
    expect(toggleTreeChecked(tree, ['src', 'src/c'], 'src', { strategy: 'independent' })).toEqual(['src/c']);
    const value = ['src'];
    expect(toggleTreeChecked(tree, value, 'src', { strategy: 'independent', checkable: () => false })).toBe(value);
  });

  it('a checked key the tree does not hold yet survives a toggle elsewhere', () => {
    expect(toggleTreeChecked(tree, ['docs/guide.md', 'src/c'], 'readme')).toEqual(['src/c', 'readme', 'docs/guide.md']);
    expect(toggleTreeChecked(tree, ['docs/guide.md'], 'docs/guide.md')).toEqual([]);
  });

  it('a lazy branch checks like a leaf, and its check reaches its children once they load', () => {
    const checked = toggleTreeChecked(tree, [], 'docs');
    expect(checked).toEqual(['docs']);
    const loaded = createTreeCollection(treeDataNodes(treeFromPaths(['src/ui/a', 'docs/one', 'docs/two', 'readme'])));
    expect(treeCheckedStates(loaded, checked)('docs/two')).toBe(true);
    expect(normalizeTreeChecked(loaded, checked)).toEqual(['docs/one', 'docs/two']);
    expect(normalizeTreeChecked(loaded, checked, 'trunk')).toEqual(['docs']);
    expect(normalizeTreeChecked(loaded, checked, 'branch')).toEqual(['docs', 'docs/one', 'docs/two']);
    expect(normalizeTreeChecked(loaded, checked, 'independent')).toBe(checked);
  });

  it('checking a branch with 50k unloaded descendants resolves on load without blowing the stack', () => {
    const before = createTreeCollection<TreeCollectionNode>([
      { key: 'big', parent: null, branch: true },
      { key: 'other', parent: null },
    ]);
    const checked = toggleTreeChecked(before, [], 'big');
    expect(checked).toEqual(['big']);

    const nodes: TreeCollectionNode[] = [{ key: 'big', parent: null, branch: true }, { key: 'other', parent: null }];
    for (let at = 0; at < 500; at++) {
      nodes.push({ key: `g${at}`, parent: 'big' });
      for (let leaf = 0; leaf < 100; leaf++) nodes.push({ key: `g${at}/${leaf}`, parent: `g${at}` });
    }
    const after = createTreeCollection(nodes);
    const state = treeCheckedStates(after, checked);
    expect(state('g499/99')).toBe(true);
    expect(state('big')).toBe(true);
    const unchecked = toggleTreeChecked(after, checked, 'g7/3');
    expect(treeCheckedStates(after, unchecked)('big')).toBe('mixed');
    expect(unchecked).toHaveLength(49_999);
    expect(toggleTreeChecked(after, unchecked, 'g7/3', { strategy: 'trunk' })).toEqual(['big']);
  });

  it('checks a 20,000-level chain without recursion', () => {
    const deep = createTreeCollection(Array.from({ length: 20_000 }, (_, at) => ({ key: `n${at}`, parent: at ? `n${at - 1}` : null })));
    expect(toggleTreeChecked(deep, [], 'n0', { strategy: 'trunk' })).toEqual(['n0']);
    expect(treeCheckedStates(deep, ['n19999'])('n0')).toBe(true);
  });
});

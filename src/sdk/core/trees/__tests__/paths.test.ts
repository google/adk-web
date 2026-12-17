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
import { createTreeCollection, treeDataNodes, treeFromPaths, type TreeItemData } from '../index.ts';

afterEach(() => vi.restoreAllMocks());

/** `value` and children only, for compact expectations. */
const shape = (items: TreeItemData[]): unknown[] =>
  items.map((item) => (item.children ? { [item.value]: shape(item.children) } : item.value));

describe('treeFromPaths', () => {
  it('builds folders as branches valued by their path and files as leaves, folders first', () => {
    const items = treeFromPaths(['README.md', 'src/index.ts', 'src/ui/Button.tsx', 'docs/']);
    expect(shape(items)).toEqual([{ src: [{ 'src/ui': ['src/ui/Button.tsx'] }, 'src/index.ts'] }, { docs: [] }, 'README.md']);
    expect(items[0]?.label).toBe('src');
    expect(items[0]?.children?.[0]?.label).toBe('ui');
  });

  it('shares one folder across paths and lists a repeated file once', () => {
    expect(shape(treeFromPaths(['a/x', 'a/y', 'a/x']))).toEqual([{ a: ['a/x', 'a/y'] }]);
  });

  it('a trailing slash makes an empty folder, which reads as a lazy branch', () => {
    const tree = createTreeCollection(treeDataNodes(treeFromPaths(['logs/'])));
    expect(tree.isUnloaded('logs')).toBe(true);
  });

  it('drops empty segments, so a leading or doubled slash names the same file', () => {
    expect(shape(treeFromPaths(['/src//a.ts', 'src/a.ts', '', '/']))).toEqual([{ src: ['src/a.ts'] }]);
  });

  it('a name listed as a file and as a folder becomes one folder and warns, so no value repeats', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(shape(treeFromPaths(['both', 'both/inner']))).toEqual([{ both: ['both/inner'] }]);
    expect(shape(treeFromPaths(['twice/inner', 'twice']))).toEqual([{ twice: ['twice/inner'] }]);
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it('takes another separator, keeps the given order with foldersFirst off, and sorts with compare', () => {
    expect(shape(treeFromPaths(['b.txt', 'a\\c.txt'], { separator: '\\', foldersFirst: false }))).toEqual(['b.txt', { a: ['a\\c.txt'] }]);
    const byLabel = (x: TreeItemData, y: TreeItemData) => x.label.localeCompare(y.label);
    expect(shape(treeFromPaths(['z/1', 'b', 'a', 'y/2'], { compare: byLabel }))).toEqual([{ y: ['y/2'] }, { z: ['z/1'] }, 'a', 'b']);
  });

  it('builds a 5,000-segment path without recursion', () => {
    const path = Array.from({ length: 5_000 }, (_, at) => `s${at}`).join('/');
    const tree = createTreeCollection(treeDataNodes(treeFromPaths([path])));
    expect(tree.size).toBe(5_000);
    expect(tree.level(path)).toBe(5_000);
  });
});

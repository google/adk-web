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

import { sdkWarn } from '../kernel/dev.ts';
import type { TreeItemData } from './collection.ts';

export interface TreeFromPathsOptions {
  /** The character between segments. Defaults to `/`. */
  separator?: string;
  /** Whether folders come before files at each level. Defaults to true. */
  foldersFirst?: boolean;
  /** Orders the items of each level after `foldersFirst` (stable). Defaults to the order the paths are given. */
  compare?: (a: TreeItemData, b: TreeItemData) => number;
}

/**
 * Nested tree data from paths like `['src/index.ts', 'README.md']`. Each folder becomes a branch whose value is its
 * path, each file a leaf; a path ending in the separator is an empty folder. Empty segments (a leading, trailing or
 * doubled separator) are dropped, so `/src//a.ts` and `src/a.ts` name the same file. A name used as both a file and
 * a folder becomes one folder (with a warning), so no value appears twice. Folders come first, then files, each in
 * the order given. No recursion, so very deep paths are safe.
 */
export function treeFromPaths(paths: readonly string[], options: TreeFromPathsOptions = {}): TreeItemData[] {
  const separator = options.separator ?? '/';
  const top: TreeItemData[] = [];
  const levels: TreeItemData[][] = [top];
  const byValue = new Map<string, TreeItemData>();

  const folder = (value: string, label: string, into: TreeItemData[]): TreeItemData[] => {
    const found = byValue.get(value);
    if (found) {
      if (!found.children) {
        sdkWarn(`treeFromPaths: "${value}" is listed as a file and as a folder; it becomes a folder.`);
        found.children = [];
        levels.push(found.children);
      }
      return found.children;
    }
    const children: TreeItemData[] = [];
    const item: TreeItemData = { value, label, children };
    byValue.set(value, item);
    into.push(item);
    levels.push(children);
    return children;
  };

  for (const path of paths) {
    const isFolder = path.endsWith(separator);
    const segments = path.split(separator).filter((segment) => segment !== '');
    let into = top;
    let value = '';
    segments.forEach((segment, at) => {
      value = value ? `${value}${separator}${segment}` : segment;
      if (at < segments.length - 1 || isFolder) {
        into = folder(value, segment, into);
        return;
      }
      const found = byValue.get(value);
      if (found?.children) {
        sdkWarn(`treeFromPaths: "${value}" is listed as a folder and as a file; it stays a folder.`);
      } else if (!found) {
        const item: TreeItemData = { value, label: segment };
        byValue.set(value, item);
        into.push(item);
      }
    });
  }

  const foldersFirst = options.foldersFirst ?? true;
  const { compare } = options;
  for (const level of levels) {
    if (foldersFirst || compare) {
      level.sort((a, b) => (foldersFirst ? Number(!a.children) - Number(!b.children) : 0) || (compare ? compare(a, b) : 0));
    }
  }
  return top;
}

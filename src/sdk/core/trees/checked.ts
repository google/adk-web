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

// Tri-state checkboxes over a tree collection: checking a branch checks everything in it, a branch reads mixed while
// only part of it is checked, and the checked value lists the nodes a strategy asks for. Pure, linear in the tree,
// no recursion.

import type { TreeCollection } from './collection.ts';

/**
 * Which nodes a checked value lists, and whether checks cascade.
 * - `leaf`: the checked leaves; a branch reads checked when all its leaves are.
 * - `trunk`: the outermost fully checked nodes, so a checked folder stands for everything in it.
 * - `branch`: every fully checked node, branches and leaves.
 * - `independent`: each node on its own: no cascade, no mixed state.
 */
export type TreeCheckStrategy = 'leaf' | 'trunk' | 'branch' | 'independent';

/** A node's checkbox: `'mixed'` while only part of a branch is checked (the `aria-checked` and `checkedAttrs` value). */
export type TreeCheckedState = boolean | 'mixed';

export interface ToggleTreeCheckedOptions {
  strategy?: TreeCheckStrategy;
  /** Whether a node's check may change (false for a disabled one). A refused node keeps its state and shields its subtree. */
  checkable?: (key: string) => boolean;
}

// A node with no known children counts as a leaf, so a lazy branch checks like one and hands its check down on load.
const isLeaf = (tree: TreeCollection, key: string) => tree.children(key).length === 0;

/** The leaves a value stands for, whatever strategy wrote it: a branch in the value stands for every leaf under it. */
function leavesOf(tree: TreeCollection, value: readonly string[]): Set<string> {
  const leaves = new Set<string>();
  for (const key of value) {
    if (!tree.has(key)) continue;
    if (isLeaf(tree, key)) {
      leaves.add(key);
      continue;
    }
    for (const below of tree.descendants(key)) if (isLeaf(tree, below)) leaves.add(below);
  }
  return leaves;
}

/** Every node's state for a set of checked leaves: children before parents over the reversed key order. */
function statesOf(tree: TreeCollection, leaves: ReadonlySet<string>): Map<string, TreeCheckedState> {
  const states = new Map<string, TreeCheckedState>();
  const counts = new Map<string, readonly [number, number]>();
  const keys = tree.keys();
  for (let at = keys.length - 1; at >= 0; at--) {
    const key = keys[at] as string;
    let total = 0;
    let checked = 0;
    if (isLeaf(tree, key)) {
      total = 1;
      checked = leaves.has(key) ? 1 : 0;
    } else {
      for (const child of tree.children(key)) {
        const [childTotal, childChecked] = counts.get(child) ?? [0, 0];
        total += childTotal;
        checked += childChecked;
      }
    }
    counts.set(key, [total, checked]);
    if (checked) states.set(key, checked === total ? true : 'mixed');
  }
  return states;
}

/** Keys of the value the tree doesn't hold yet (under a branch still loading): kept as they are. */
const unknownIn = (tree: TreeCollection, value: readonly string[]) => value.filter((key) => !tree.has(key));

/** The value a strategy reports for a set of checked leaves, in tree order, with unknown keys kept at the end. */
function report(tree: TreeCollection, leaves: ReadonlySet<string>, strategy: Exclude<TreeCheckStrategy, 'independent'>, keep: readonly string[]) {
  const keys = tree.keys();
  if (strategy === 'leaf') return [...keys.filter((key) => leaves.has(key)), ...keep];
  const states = statesOf(tree, leaves);
  const full = (key: string) => states.get(key) === true;
  if (strategy === 'branch') return [...keys.filter(full), ...keep];
  const outermost = (key: string) => {
    const parent = tree.parent(key);
    return full(key) && (parent === null || !full(parent));
  };
  return [...keys.filter(outermost), ...keep];
}

/**
 * Every node's checkbox for a checked value, from one pass over the tree, so reading a node is a map lookup however
 * big its branch is. Keys the tree doesn't hold are ignored here (and kept by `toggleTreeChecked`).
 */
export function treeCheckedStates(
  tree: TreeCollection,
  value: readonly string[],
  strategy: TreeCheckStrategy = 'leaf',
): (key: string) => TreeCheckedState {
  if (strategy === 'independent') {
    const checked = new Set(value);
    return (key) => checked.has(key);
  }
  const states = statesOf(tree, leavesOf(tree, value));
  return (key) => states.get(key) ?? false;
}

/**
 * The checked value after a node's checkbox is pressed. A branch whose changeable leaves are all checked unchecks
 * them; otherwise it checks them. Nodes `checkable` refuses keep their state and shield their subtree, so a branch
 * with a refused leaf reads mixed and still unchecks on the next press. A refused or no-op press returns the same
 * array. Keys the tree doesn't hold yet (children of a branch still loading) survive every toggle.
 */
export function toggleTreeChecked(
  tree: TreeCollection,
  value: readonly string[],
  key: string,
  options: ToggleTreeCheckedOptions = {},
): readonly string[] {
  const strategy = options.strategy ?? 'leaf';
  const checkable = options.checkable ?? (() => true);
  if (!checkable(key)) return value;
  if (strategy === 'independent' || !tree.has(key)) {
    return value.includes(key) ? value.filter((checked) => checked !== key) : [...value, key];
  }

  // The leaves this press may change: a stack walk that stops at refused nodes.
  const affected: string[] = [];
  const stack = [key];
  while (stack.length) {
    const node = stack.pop() as string;
    if (node !== key && !checkable(node)) continue;
    const children = tree.children(node);
    if (!children.length) affected.push(node);
    for (let at = children.length - 1; at >= 0; at--) stack.push(children[at] as string);
  }
  if (!affected.length) return value;

  const leaves = leavesOf(tree, value);
  const check = !affected.every((leaf) => leaves.has(leaf));
  for (const leaf of affected) {
    if (check) leaves.add(leaf);
    else leaves.delete(leaf);
  }
  return report(tree, leaves, strategy, unknownIn(tree, value));
}

/**
 * A checked value rewritten for the tree's current shape and a strategy: after a lazy branch loads, `['logs']` becomes
 * its leaves (`leaf`), stays `['logs']` (`trunk`), or lists the branch and its leaves (`branch`). Unknown keys stay.
 */
export function normalizeTreeChecked(tree: TreeCollection, value: readonly string[], strategy: TreeCheckStrategy = 'leaf'): readonly string[] {
  if (strategy === 'independent') return value;
  return report(tree, leavesOf(tree, value), strategy, unknownIn(tree, value));
}

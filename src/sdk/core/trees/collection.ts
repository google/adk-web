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

// A tree's shape as plain data (parents, children, levels, sibling positions, the rows an expanded set shows) and
// the keyboard and focus rules of the WAI-ARIA tree view over it. Pure and server-safe: no DOM, no React, and no
// recursion, so a tree thousands of levels deep never hits a stack limit.

import type { Attrs } from '../kernel/attrs.ts';
import { sdkWarn } from '../kernel/dev.ts';
import { isComposing } from '../kernel/events.ts';
import type { RovingMoveContext } from '../focus/rovingFocus.ts';

/** One node as `createTreeCollection` reads it. Extra fields ride along and come back from `node(key)`. */
export interface TreeCollectionNode {
  /** Unique in the tree. */
  key: string;
  /** The key of the node it sits in, or `null` at the top level. A parent that isn't listed puts it at the top level. */
  parent: string | null;
  /** Whether it has children or can load them, even while none are known yet (a lazy branch). */
  branch?: boolean;
  /**
   * Whether a lazy branch's children were loaded. A loaded branch with none is a known-empty branch: it never asks to
   * load again and reads as a leaf (no `aria-expanded`, ArrowRight does nothing).
   */
  loaded?: boolean;
}

export interface TreeCollectionOptions<N extends TreeCollectionNode> {
  /** Orders each node's children (a trace sorts spans by start time). Defaults to the order the nodes are listed. */
  compare?: (a: N, b: N) => number;
}

/** A node's place among its siblings, both counted from 1, as `aria-posinset` and `aria-setsize` count. */
export interface TreePosition {
  index: number;
  size: number;
}

export interface TreeCollection<N extends TreeCollectionNode = TreeCollectionNode> {
  /** How many nodes the tree holds. */
  readonly size: number;
  has(key: string): boolean;
  /** The node object as it was listed, or undefined. */
  node(key: string): N | undefined;
  /** The key of the node `key` sits in, or `null` at the top level (and for a key the tree doesn't hold). */
  parent(key: string): string | null;
  /** A node's children in order, or the top-level nodes for `null`. */
  children(key: string | null): readonly string[];
  /** Whether a node has children or was listed as a branch (not one that loaded and came back empty). */
  isBranch(key: string): boolean;
  /** Whether a node is a branch with no children known yet, so opening it loads them. */
  isUnloaded(key: string): boolean;
  /** Depth from 1 at the top level, as `aria-level` counts. 0 for a key the tree doesn't hold. Constant time. */
  level(key: string): number;
  /** `{ index, size }` among the node's siblings; `{ 0, 0 }` for a key the tree doesn't hold. */
  position(key: string): TreePosition;
  /** The node's ancestors, outermost first. */
  ancestors(key: string): string[];
  /** Whether `key` sits somewhere under `ancestor` (false for the node itself). A reorder refuses such a drop. */
  contains(ancestor: string, key: string): boolean;
  /** Every node under `key`, in order. */
  descendants(key: string): string[];
  /** Every key in order, parents before children. Kept between calls. */
  keys(): readonly string[];
  /**
   * The keys that show when only the branches in `expanded` are open: the top level, and the children of every open
   * branch whose ancestors are open too. Kept while `expanded` holds the same keys, even when it is a new array.
   */
  visible(expanded: Iterable<string>): readonly string[];
}

type Entry<N> = { node: N; parent: string | null; children: string[]; branch: boolean; index: number; level: number };

const NONE: readonly string[] = Object.freeze([]);

/**
 * A tree's structure from its nodes, in any order: a child listed before its parent still nests under it, and
 * siblings keep the order they are listed in (or `compare`'s). Duplicate keys keep the first node and warn. A parent
 * chain that loops is cut at the first node of the loop in listing order, which moves to the top level and warns,
 * so no lookup can spin forever.
 *
 * ```ts
 * const tree = createTreeCollection([
 *   { key: 'run', parent: null },
 *   { key: 'run/plan', parent: 'run' },
 *   { key: 'notes', parent: null },
 * ]);
 * tree.level('run/plan'); // 2
 * tree.position('notes'); // { index: 2, size: 2 }
 * tree.visible([]); // ['run', 'notes']
 * ```
 */
export function createTreeCollection<N extends TreeCollectionNode>(
  nodes: Iterable<N>,
  options: TreeCollectionOptions<N> = {},
): TreeCollection<N> {
  const entries = new Map<string, Entry<N>>();
  const roots: string[] = [];

  for (const node of nodes) {
    if (entries.has(node.key)) {
      sdkWarn(`createTreeCollection: the key "${node.key}" is listed twice; the first node wins.`);
      continue;
    }
    entries.set(node.key, { node, parent: node.parent, children: [], branch: !!node.branch, index: 0, level: 0 });
  }
  for (const [key, entry] of entries) {
    const parent = entry.parent === null || entry.parent === key ? undefined : entries.get(entry.parent);
    if (!parent) {
      if (entry.parent === key) sdkWarn(`createTreeCollection: "${key}" names itself as its parent; it moves to the top level.`);
      entry.parent = null;
      roots.push(key);
    } else {
      parent.children.push(key);
    }
  }

  // Levels, breadth first from the roots. A node no root reaches sits in a parent loop: cut the loop there.
  const assign = (start: readonly string[], level: number) => {
    let layer = start;
    for (let depth = level; layer.length; depth++) {
      const next: string[] = [];
      for (const key of layer) {
        const entry = entries.get(key) as Entry<N>;
        entry.level = depth;
        next.push(...entry.children);
      }
      layer = next;
    }
  };
  assign(roots, 1);
  for (const [key, entry] of entries) {
    if (entry.level !== 0) continue;
    const parent = entries.get(entry.parent as string) as Entry<N>;
    parent.children.splice(parent.children.indexOf(key), 1);
    sdkWarn(`createTreeCollection: the parent chain of "${key}" loops; "${key}" moves to the top level.`);
    entry.parent = null;
    roots.push(key);
    assign([key], 1);
  }

  const { compare } = options;
  const order = (list: string[]) => {
    if (compare) list.sort((a, b) => compare((entries.get(a) as Entry<N>).node, (entries.get(b) as Entry<N>).node));
    list.forEach((key, at) => {
      (entries.get(key) as Entry<N>).index = at + 1;
    });
  };
  order(roots);
  for (const entry of entries.values()) order(entry.children);

  const childrenOf = (key: string | null): readonly string[] => (key === null ? roots : (entries.get(key)?.children ?? NONE));
  const parentOf = (key: string) => entries.get(key)?.parent ?? null;

  // Parents before children, entering only the branches `enter` allows. A stack instead of recursion.
  function walk(start: string | null, enter: (key: string) => boolean): string[] {
    const out: string[] = [];
    const stack: { list: readonly string[]; at: number }[] = [{ list: childrenOf(start), at: 0 }];
    while (stack.length) {
      const top = stack[stack.length - 1] as { list: readonly string[]; at: number };
      if (top.at >= top.list.length) {
        stack.pop();
        continue;
      }
      const key = top.list[top.at++] as string;
      out.push(key);
      const below = childrenOf(key);
      if (below.length && enter(key)) stack.push({ list: below, at: 0 });
    }
    return out;
  }

  let allKeys: readonly string[] | null = null;
  let lastOpen: Set<string> | null = null;
  let lastVisible: readonly string[] = NONE;

  return {
    size: entries.size,
    has: (key) => entries.has(key),
    node: (key) => entries.get(key)?.node,
    parent: parentOf,
    children: childrenOf,
    isBranch(key) {
      const entry = entries.get(key);
      return !!entry && (entry.children.length > 0 || (entry.branch && !entry.node.loaded));
    },
    isUnloaded(key) {
      const entry = entries.get(key);
      return !!entry && entry.branch && entry.children.length === 0 && !entry.node.loaded;
    },
    level: (key) => entries.get(key)?.level ?? 0,
    position(key) {
      const entry = entries.get(key);
      return entry ? { index: entry.index, size: childrenOf(entry.parent).length } : { index: 0, size: 0 };
    },
    ancestors(key) {
      const found: string[] = [];
      for (let up = parentOf(key); up !== null; up = parentOf(up)) found.push(up);
      return found.reverse();
    },
    contains(ancestor, key) {
      for (let up = parentOf(key); up !== null; up = parentOf(up)) if (up === ancestor) return true;
      return false;
    },
    descendants: (key) => (entries.has(key) ? walk(key, () => true) : []),
    keys: () => (allKeys ??= walk(null, () => true)),
    visible(expanded) {
      const open = new Set(expanded);
      if (lastOpen && lastOpen.size === open.size && [...open].every((key) => lastOpen?.has(key))) return lastVisible;
      lastOpen = open;
      return (lastVisible = walk(null, (key) => open.has(key)));
    },
  };
}

/** A node of nested tree data: a value, the text it shows, and its children. */
export interface TreeItemData {
  /** Unique in the tree. */
  value: string;
  /** What it shows, and what typeahead matches. */
  label: string;
  /** Leave it out for a leaf. An empty array is a branch with no children yet, or one that loads them when opened. */
  children?: TreeItemData[];
  /** Its children were loaded: with an empty `children`, a known-empty branch that never loads again (a leaf). */
  loaded?: boolean;
  /** It can't be selected, checked or activated. It still takes focus (APG tree view). */
  disabled?: boolean;
  /** Makes the item a link. */
  href?: string;
}

/** A collection node that carries the item it came from. */
export type TreeDataNode<T extends TreeItemData = TreeItemData> = TreeCollectionNode & { item: T };

/** Lists nested tree data as collection nodes, parents before children, without recursion. */
export function treeDataNodes<T extends TreeItemData>(items: readonly T[]): TreeDataNode<T>[] {
  const nodes: TreeDataNode<T>[] = [];
  const stack: { list: readonly T[]; at: number; parent: string | null }[] = [{ list: items, at: 0, parent: null }];
  while (stack.length) {
    const top = stack[stack.length - 1] as { list: readonly T[]; at: number; parent: string | null };
    if (top.at >= top.list.length) {
      stack.pop();
      continue;
    }
    const item = top.list[top.at++] as T;
    nodes.push({ key: item.value, parent: top.parent, branch: item.children !== undefined, loaded: item.loaded, item });
    if (item.children?.length) stack.push({ list: item.children as T[], at: 0, parent: item.value });
  }
  return nodes;
}

/** One row of tree data that shows, with everything a flat or virtualized rendering needs for its ARIA. */
export interface TreeRow<T extends TreeItemData = TreeItemData> {
  /** The object from your data, the same one you passed in. */
  item: T;
  /** The value of the item it sits in, or `null` at the top level. */
  parent: string | null;
  /** Depth from 1 (`aria-level`). */
  level: number;
  /** Its place among the rows that show, from 0, for a virtualizer. */
  index: number;
  /** Its place among its siblings, from 1 (`aria-posinset`). */
  posinset: number;
  /** How many siblings it has, itself included (`aria-setsize`). */
  setsize: number;
  /** Whether it is a branch (`children` given, even empty). */
  branch: boolean;
  /** Whether it is a branch in `expanded`. */
  expanded: boolean;
}

/**
 * The rows of nested tree data that show when the branches in `expanded` are open, in order, for a flat rendering
 * such as a virtualized list. Every row carries its level, sibling position and set size, so a window of rows keeps
 * `aria-level`, `aria-posinset` and `aria-setsize` right without the rows around it.
 */
export function visibleTreeRows<T extends TreeItemData>(items: readonly T[], expanded: Iterable<string>): TreeRow<T>[] {
  const open = new Set(expanded);
  const rows: TreeRow<T>[] = [];
  const stack: { list: readonly T[]; at: number; parent: string | null; level: number }[] = [
    { list: items, at: 0, parent: null, level: 1 },
  ];
  while (stack.length) {
    const top = stack[stack.length - 1] as { list: readonly T[]; at: number; parent: string | null; level: number };
    if (top.at >= top.list.length) {
      stack.pop();
      continue;
    }
    const item = top.list[top.at++] as T;
    const branch = item.children !== undefined && !(item.loaded && item.children.length === 0);
    const isOpen = branch && open.has(item.value);
    rows.push({
      item,
      parent: top.parent,
      level: top.level,
      index: rows.length,
      posinset: top.at,
      setsize: top.list.length,
      branch,
      expanded: isOpen,
    });
    if (isOpen && item.children?.length) stack.push({ list: item.children as T[], at: 0, parent: item.value, level: top.level + 1 });
  }
  return rows;
}

/** The ARIA a tree item needs from the tree's structure, the same whether its row is nested, flat or virtualized. */
export function treeItemAttrs(
  tree: TreeCollection,
  key: string,
  state: { expanded?: boolean; selected?: boolean; disabled?: boolean; loading?: boolean } = {},
): Attrs {
  const { index, size } = tree.position(key);
  const attrs: Attrs = { 'aria-level': tree.level(key), 'aria-posinset': index, 'aria-setsize': size };
  if (tree.isBranch(key)) attrs['aria-expanded'] = state.expanded ? 'true' : 'false';
  if (state.selected !== undefined) attrs['aria-selected'] = state.selected ? 'true' : 'false';
  if (state.disabled) attrs['aria-disabled'] = 'true';
  if (state.loading) attrs['aria-busy'] = 'true';
  return attrs;
}

/** Whether every ancestor of `key` is open, so its row shows. */
function isVisibleIn(tree: TreeCollection, open: ReadonlySet<string>, key: string): boolean {
  for (let up = tree.parent(key); up !== null; up = tree.parent(up)) if (!open.has(up)) return false;
  return tree.has(key);
}

/** The expanded keys plus every ancestor of `key`, so its row shows (a search hit, a selected span). Same array when nothing changes. */
export function revealTreeKey(tree: TreeCollection, expanded: readonly string[], key: string): readonly string[] {
  const open = new Set(expanded);
  const missing = tree.ancestors(key).filter((up) => !open.has(up));
  return missing.length ? [...expanded, ...missing] : expanded;
}

/** The expanded keys with `keys` opened or closed. Same array when nothing changes. */
export function setTreeExpanded(expanded: readonly string[], keys: readonly string[], open: boolean): readonly string[] {
  const set = new Set(expanded);
  if (open) {
    const added = keys.filter((key, at) => !set.has(key) && keys.indexOf(key) === at);
    return added.length ? [...expanded, ...added] : expanded;
  }
  const drop = new Set(keys);
  return expanded.some((key) => drop.has(key)) ? expanded.filter((key) => !drop.has(key)) : expanded;
}

export interface TreeFocusTargetOptions {
  /**
   * What a candidate whose row is hidden turns into. `ancestor` (default, APG): its outermost collapsed ancestor, so
   * collapsing a branch that holds focus moves focus to that branch. `skip`: try the next candidate (the trace tree
   * falls from the focused row to the selected one, then the first).
   */
  hidden?: 'ancestor' | 'skip';
}

/**
 * The key that should hold focus (or the tab stop) after the tree or its expanded set changed: the first candidate
 * whose row shows, a hidden one per `hidden`, else the first visible row; `null` for an empty tree. Candidates the
 * tree doesn't hold (a removed span) are skipped.
 */
export function treeFocusTarget(
  tree: TreeCollection,
  expanded: Iterable<string>,
  candidates: readonly (string | null | undefined)[],
  options: TreeFocusTargetOptions = {},
): string | null {
  const open = new Set(expanded);
  for (const key of candidates) {
    if (key === null || key === undefined || !tree.has(key)) continue;
    if (isVisibleIn(tree, open, key)) return key;
    if ((options.hidden ?? 'ancestor') === 'ancestor') return tree.ancestors(key).find((up) => !open.has(up)) ?? key;
  }
  return tree.children(null)[0] ?? null;
}

/** What a key press asks of a tree. */
export type TreeKeyAction =
  | { type: 'move'; key: string; shift: boolean; reason: 'list-navigation' }
  /** Open `keys`. `load` lists the ones with no children known yet; `deep` asks to open their branches as they load. */
  | { type: 'expand'; keys: string[]; load: string[]; deep: boolean }
  | { type: 'collapse'; keys: string[] };

export interface TreeKeyContext {
  tree: TreeCollection;
  /** The key of the focused item. */
  focused: string;
  expanded: Iterable<string>;
  /** Right to left swaps ArrowLeft and ArrowRight. Read it with `isRTL(el)` at event time. */
  rtl?: boolean;
  /** The keys arrows may land on, in order. Defaults to every visible row; roving passes the items that can take focus. */
  items?: readonly string[];
  /** Whether an open branch may close. Defaults to true; the trace tree keeps groups open while a search runs. */
  collapsible?: (key: string) => boolean;
  /** Whether a closed branch may open. Defaults to true; a disabled item still opens (APG). */
  expandable?: (key: string) => boolean;
}

type KeyLike = Pick<KeyboardEvent, 'key'> &
  Partial<Pick<KeyboardEvent, 'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'isComposing' | 'keyCode'>>;

/**
 * What a key does in a WAI-ARIA tree view, or undefined for a key the tree doesn't own. ArrowDown and ArrowUp move
 * through visible rows without wrapping; Home and End go to the ends; ArrowRight opens a closed branch (a lazy one
 * reports `load`), moves into an open one, and does nothing on a leaf; ArrowLeft closes an open branch, else moves to
 * the parent. `*` opens every sibling branch. Alt with ArrowRight opens the whole subtree, with ArrowLeft closes
 * it. Right to left swaps the arrows. Composition (IME) and Ctrl or Meta chords are left alone.
 */
export function treeKeyAction(event: KeyLike, context: TreeKeyContext): TreeKeyAction | undefined {
  if (isComposing(event) || event.ctrlKey || event.metaKey) return undefined;
  const { tree, focused } = context;
  if (!tree.has(focused)) return undefined;
  const open = new Set(context.expanded);
  const items = context.items ?? tree.visible(open);
  const at = items.indexOf(focused);
  const alt = !!event.altKey;
  const shift = !!event.shiftKey;
  const move = (key: string | undefined): TreeKeyAction | undefined =>
    key === undefined || key === focused ? undefined : { type: 'move', key, shift, reason: 'list-navigation' };
  const canOpen = (key: string) => tree.isBranch(key) && (context.expandable?.(key) ?? true);
  const canClose = (key: string) => context.collapsible?.(key) ?? true;
  const isOpen = (key: string) => tree.isBranch(key) && open.has(key);
  const expand = (keys: string[], deep: boolean): TreeKeyAction | undefined =>
    keys.length ? { type: 'expand', keys, load: keys.filter((key) => tree.isUnloaded(key)), deep } : undefined;
  const [inward, outward] = context.rtl ? ['ArrowLeft', 'ArrowRight'] : ['ArrowRight', 'ArrowLeft'];

  switch (event.key) {
    case 'ArrowDown':
      return alt ? undefined : move(at < 0 ? items[0] : items[at + 1]);
    case 'ArrowUp':
      return alt ? undefined : move(at < 0 ? items[0] : items[at - 1]);
    case 'Home':
      return alt ? undefined : move(items[0]);
    case 'End':
      return alt ? undefined : move(items[items.length - 1]);
    case '*': {
      if (alt) return undefined;
      const siblings = tree.children(tree.parent(focused));
      return expand(siblings.filter((key) => canOpen(key) && !open.has(key)), false);
    }
    default:
      break;
  }
  if (event.key === inward) {
    if (!canOpen(focused) && !isOpen(focused)) return undefined;
    if (alt) {
      const subtree = [focused, ...tree.descendants(focused)].filter((key) => canOpen(key) && !open.has(key));
      return expand(subtree, true);
    }
    if (!isOpen(focused)) return expand([focused], false);
    const next = items[at + 1];
    return next !== undefined && tree.parent(next) === focused ? move(next) : undefined;
  }
  if (event.key === outward) {
    if (alt) {
      const subtree = [focused, ...tree.descendants(focused)].filter((key) => isOpen(key) && canClose(key));
      return subtree.length ? { type: 'collapse', keys: subtree } : undefined;
    }
    if (isOpen(focused) && canClose(focused)) return { type: 'collapse', keys: [focused] };
    const parent = tree.parent(focused);
    return parent !== null && items.includes(parent) ? move(parent) : undefined;
  }
  return undefined;
}

export interface TreeRovingMoveOptions {
  tree: () => TreeCollection;
  expanded: () => Iterable<string>;
  /** Hears the presses that open or close branches. The move function has already called `preventDefault`. */
  onToggle: (action: Extract<TreeKeyAction, { type: 'expand' | 'collapse' }>, event: KeyboardEvent) => void;
  collapsible?: (key: string) => boolean;
  expandable?: (key: string) => boolean;
}

/**
 * Tree keys for `createRovingFocus` (or `useRovingFocus`): pass the result as its `move` option. Moves return the
 * key to focus; opening and closing go to `onToggle`. Roving keeps its own rules: one tab stop, `skipDisabled`,
 * typeahead (which takes printable keys first, `*` included), `order` and `reveal` for a virtualized tree. Roving
 * leaves Alt chords alone, so call `treeKeyAction` from your own `onKeyDown` for Alt and for `*` with typeahead on.
 */
export function treeRovingMove(options: TreeRovingMoveOptions): (event: KeyboardEvent, context: RovingMoveContext) => string | undefined {
  return (event, context) => {
    const action = treeKeyAction(event, {
      tree: options.tree(),
      focused: context.from.key,
      expanded: options.expanded(),
      rtl: context.rtl,
      items: context.items.map((item) => item.key),
      collapsible: options.collapsible,
      expandable: options.expandable,
    });
    if (!action) return undefined;
    if (action.type === 'move') return action.key;
    event.preventDefault();
    options.onToggle(action, event);
    return undefined;
  };
}

/**
 * The trace span tree's settings (`features/traces/trajectory/TrajectoryTree.tsx`), for when it moves onto the SDK:
 * no typeahead, no wrap, a hidden focused row falls to the selected row then the first (not to its ancestor), groups
 * stay open while a search runs, and each row reserves 32px (56px with a second line) for `content-visibility: auto`.
 */
export const TRACE_TREE_PRESET = Object.freeze({
  typeahead: false,
  loop: false,
  hidden: 'skip',
  rowIntrinsicHeight: 32,
  rowIntrinsicHeightTwoLines: 56,
} as const);

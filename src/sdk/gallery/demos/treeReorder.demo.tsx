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

import React, { useLayoutEffect, useState, useSyncExternalStore } from 'react';
import { SDK_DEMO_TREE_REORDER_ITEMS, SDK_DEMO_TREE_REORDER_LABEL, SDK_DEMO_TREE_REORDER_TITLE, SDK_TREE_REORDER_HINT } from '../../../copy/sdkDrag.ts';
import { createStore } from '../../core/kernel/store.ts';
import { createTreeReorder, type TreeReorderDraft, type TreeReorderRow } from '../../core/drag/treeReorder.ts';
import { useDestroyOnUnmount } from '../../react/useDestroyOnUnmount.ts';
import type { SdkDemo } from '../registry.ts';

type State = { rows: TreeReorderRow[]; draft: TreeReorderDraft | null };
type Key = keyof typeof SDK_DEMO_TREE_REORDER_ITEMS;
const HINT_ID = 'sdk-demo-tree-hint';
const TOOLS = new Set<string>(['refunds', 'index']);

const ROW =
  'flex h-9 cursor-grab select-none items-center rounded-small pe-3 body-medium text-ui-on-surface outline-none touch-none data-[dragging]:opacity-0 data-[drag-preview]:bg-ui-surface-bright data-[drag-preview]:shadow-ui-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface';
// Indent by depth through a complete static class per level.
const INDENT = ['ps-3', 'ps-9', 'ps-[60px]', 'ps-[84px]'] as const;

function createKit() {
  const store = createStore<State>({
    rows: [
      { key: 'router', depth: 0 },
      { key: 'billing', depth: 1 },
      { key: 'refunds', depth: 2 },
      { key: 'search', depth: 1 },
      { key: 'index', depth: 2 },
      { key: 'support', depth: 1 },
    ],
    draft: null,
  });
  const destroyers: (() => void)[] = [];
  const tree = createTreeReorder<State>(
    { store, onDestroy: (cleanup) => destroyers.push(cleanup) },
    {
      key: 'rows',
      draft: 'draft',
      maxDepth: () => 3,
      // Tools sit only under an agent; agents only under the router; the router stays at the top.
      accepts: (key, parent) =>
        TOOLS.has(key) ? parent !== null && parent !== 'router' && !TOOLS.has(parent) : key === 'router' ? parent === null : parent === 'router',
      label: (key) => SDK_DEMO_TREE_REORDER_ITEMS[key as Key],
    },
  );
  return { store, tree, destroy: () => destroyers.splice(0).forEach((cleanup) => cleanup()) };
}

/** An outline of agents and tools: tools stay under agents, agents under the router. */
const TreeReorderDemo: React.FC = () => {
  const [kit] = useState(createKit);
  const state = useSyncExternalStore(kit.store.subscribe, kit.store.get, kit.store.get);
  useLayoutEffect(() => kit.tree.layout());
  useDestroyOnUnmount(kit.destroy);

  return (
    <div className="flex flex-col gap-3">
      <p id={HINT_ID} className="body-small text-ui-on-surface-variant">
        {SDK_TREE_REORDER_HINT}
      </p>
      <ul aria-label={SDK_DEMO_TREE_REORDER_LABEL} className="flex w-72 flex-col gap-1" data-sdk-part="tree-reorder-demo">
        {kit.tree.rows(state).map((row) => (
          <li
            key={row.key}
            ref={(el) => (el ? kit.tree.bind(el, row.key) : undefined)}
            tabIndex={0}
            aria-describedby={HINT_ID}
            aria-level={row.depth + 1}
            data-sdk-part="tree-reorder-demo-row"
            className={`${ROW} ${INDENT[Math.min(row.depth, INDENT.length - 1)]}`}
            {...kit.tree.itemAttrs(state, row.key)}
            onKeyDown={(event) => kit.tree.keydown(event.nativeEvent, row.key)}
            onPointerDown={(event) => kit.tree.pointerdown(event.nativeEvent, row.key)}
          >
            {SDK_DEMO_TREE_REORDER_ITEMS[row.key as Key]}
          </li>
        ))}
      </ul>
    </div>
  );
};

export const demo: SdkDemo = {
  id: 'tree-reorder',
  kind: 'behavior',
  family: 'drag-and-drop',
  title: SDK_DEMO_TREE_REORDER_TITLE,
  helpers: ['createTreeReorder', 'subtreeEnd', 'treeReorderMessage'],
  order: 2,
  Component: TreeReorderDemo,
};

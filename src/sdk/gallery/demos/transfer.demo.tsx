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
import {
  SDK_DEMO_TRANSFER_FULL,
  SDK_DEMO_TRANSFER_ITEMS,
  SDK_DEMO_TRANSFER_LISTS,
  SDK_DEMO_TRANSFER_TITLE,
  SDK_TRANSFER_HINT,
} from '../../../copy/sdkDrag.ts';
import { createStore } from '../../core/kernel/store.ts';
import { createTransfer, type TransferDraft, type TransferLists } from '../../core/drag/transfer.ts';
import { useDestroyOnUnmount } from '../../react/useDestroyOnUnmount.ts';
import type { SdkDemo } from '../registry.ts';

type State = { lists: TransferLists; draft: TransferDraft | null };
type ListKey = keyof typeof SDK_DEMO_TRANSFER_LISTS;
const LISTS = Object.keys(SDK_DEMO_TRANSFER_LISTS) as ListKey[];
const HINT_ID = 'sdk-demo-transfer-hint';
/** "In progress" takes two cards at most, so a drag or Right arrow skips it when full. */
const LIMIT = 2;

const COLUMN = 'flex min-h-40 w-48 flex-col gap-1 rounded-card bg-ui-surface-dim p-1';
const CARD =
  'flex min-h-12 cursor-grab select-none items-center rounded-medium bg-ui-surface-bright px-4 body-medium text-ui-on-surface outline-none touch-none data-[dragging]:opacity-0 data-[drag-preview]:shadow-ui-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface';

function createKit() {
  const store = createStore<State>({
    lists: { todo: ['rotate', 'eval', 'trace'], doing: ['deploy'], done: ['docs'] },
    draft: null,
  });
  const destroyers: (() => void)[] = [];
  const transfer = createTransfer<State>(
    { store, onDestroy: (cleanup) => destroyers.push(cleanup) },
    {
      key: 'lists',
      draft: 'draft',
      order: () => LISTS,
      accepts: (key, list) => list !== 'doing' || store.get().lists.doing.includes(key) || store.get().lists.doing.length < LIMIT,
      label: (key) => SDK_DEMO_TRANSFER_ITEMS[key as keyof typeof SDK_DEMO_TRANSFER_ITEMS],
      listLabel: (list) => SDK_DEMO_TRANSFER_LISTS[list as ListKey],
    },
  );
  return { store, transfer, destroy: () => destroyers.splice(0).forEach((cleanup) => cleanup()) };
}

/** A small board: Space picks a card up, Up and Down move it, Left and Right to the next list that takes it. */
const TransferDemo: React.FC = () => {
  const [kit] = useState(createKit);
  const state = useSyncExternalStore(kit.store.subscribe, kit.store.get, kit.store.get);
  useLayoutEffect(() => kit.transfer.layout());
  useDestroyOnUnmount(kit.destroy);
  const lists = kit.transfer.lists(state);

  return (
    <div className="flex flex-col gap-3">
      <p id={HINT_ID} className="body-small text-ui-on-surface-variant">
        {SDK_TRANSFER_HINT}
      </p>
      <div className="flex flex-wrap gap-2" data-sdk-part="transfer-demo">
        {LISTS.map((list) => (
          <section key={list} aria-label={SDK_DEMO_TRANSFER_LISTS[list]} className="flex flex-col gap-2">
            <h4 className="flex flex-col px-2 body-small text-ui-on-surface-variant">
              <span className="text-ui-on-surface">{SDK_DEMO_TRANSFER_LISTS[list]}</span>
              {list === 'doing' ? <span>{SDK_DEMO_TRANSFER_FULL}</span> : null}
            </h4>
            <ul ref={(el) => (el ? kit.transfer.bindList(el, list) : undefined)} className={COLUMN}>
              {(lists[list] ?? []).map((key) => (
                <li
                  key={key}
                  ref={(el) => (el ? kit.transfer.bindItem(el, key) : undefined)}
                  tabIndex={0}
                  aria-describedby={HINT_ID}
                  data-sdk-part="transfer-demo-card"
                  className={CARD}
                  {...kit.transfer.itemAttrs(state, key)}
                  onKeyDown={(event) => kit.transfer.keydown(event.nativeEvent, key)}
                  onPointerDown={(event) => kit.transfer.pointerdown(event.nativeEvent, key)}
                >
                  {SDK_DEMO_TRANSFER_ITEMS[key as keyof typeof SDK_DEMO_TRANSFER_ITEMS]}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
};

export const demo: SdkDemo = {
  id: 'transfer',
  kind: 'behavior',
  family: 'drag-and-drop',
  title: SDK_DEMO_TRANSFER_TITLE,
  helpers: ['createTransfer', 'transferMessage'],
  order: 1,
  Component: TransferDemo,
};

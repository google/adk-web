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

// User-facing copy for the SDK drag-and-drop family (`src/sdk/core/drag/`): what screen readers hear while an item
// is picked up, moved, dropped or put back, the handle's name and hint, and the gallery demos. SDK code imports this
// file directly, never the src/copy.ts barrel. Keep every export name unique across copy/*.ts.

/** What a reorder announcement knows. `count` is above 1 when a group moves as one block. */
export interface SdkReorderSay {
  label: string;
  count: number;
  position: number;
  total: number;
}

/** What a move between lists announces: the list it is in now, and its place there. */
export interface SdkTransferSay {
  label: string;
  list: string;
  position: number;
  total: number;
}

/** What a tree move announces: its level (from 1), its parent's name at levels below the top, and its place. */
export interface SdkTreeSay {
  label: string;
  parent: string | undefined;
  level: number;
  position: number;
  total: number;
}

// ── Reorder (list and grid) ───────────────────────────────────────────────────────────────────────────
// Every message says the name first, then the place, so a screen reader reads what moved before where it is.
const what = ({ label, count }: Pick<SdkReorderSay, 'label' | 'count'>) => (count > 1 ? `${count} items` : label);
const backInPlace = ({ count }: Pick<SdkReorderSay, 'count'>) => (count > 1 ? 'are back in their places' : 'is back in its place');

/**
 * Default announcements of `createReorder`. `drop` and `moved` read "<name> moved to n of N": `moved` is a
 * move that committed at once (an arrow key on a grip). `cancel` is Escape, a refused drop or an owner that kept its
 * order; `stay` is a drop where the item started.
 */
export const SDK_REORDER_MESSAGES = {
  grab: (say: SdkReorderSay) => `${what(say)} picked up, ${say.position} of ${say.total}.`,
  move: (say: SdkReorderSay) => `${what(say)}, ${say.position} of ${say.total}.`,
  drop: (say: SdkReorderSay) => `${what(say)} moved to ${say.position} of ${say.total}`,
  cancel: (say: SdkReorderSay) => `${what(say)} ${backInPlace(say)}, ${say.position} of ${say.total}.`,
  stay: (say: SdkReorderSay) => `${what(say)} ${backInPlace(say)}, ${say.position} of ${say.total}. ${say.count > 1 ? 'They' : 'It'} did not move.`,
  moved: (say: SdkReorderSay) => `${what(say)} moved to ${say.position} of ${say.total}`,
};

/** The grip's accessible name: the item it moves. */
export const sdkReorderHandle = (label: string) => `Move ${label}`;
/** The grip's description when its arrow keys move the item at once. */
export const SDK_REORDER_HINT = 'Drag, or press the arrow keys, to change the order.';

// ── Transfer (between lists) ──────────────────────────────────────────────────────────────────────────
export const SDK_TRANSFER_MESSAGES = {
  grab: (say: SdkTransferSay) => `${say.label} picked up, ${say.list}, ${say.position} of ${say.total}.`,
  move: (say: SdkTransferSay) => `${say.label}, ${say.list}, ${say.position} of ${say.total}.`,
  drop: (say: SdkTransferSay) => `${say.label} dropped in ${say.list}, ${say.position} of ${say.total}.`,
  cancel: (say: SdkTransferSay) => `${say.label} back in ${say.list}, ${say.position} of ${say.total}.`,
  stay: (say: SdkTransferSay) => `${say.label} back in ${say.list}, ${say.position} of ${say.total}. It did not move.`,
  moved: (say: SdkTransferSay) => `${say.label} moved to ${say.list}, ${say.position} of ${say.total}`,
  refused: (say: SdkTransferSay) => `${say.list} does not take ${say.label}.`,
};
export const SDK_TRANSFER_HINT = 'Press Space to pick up. Up and Down move in a list, Left and Right to the next list.';

// ── Tree reorder ──────────────────────────────────────────────────────────────────────────────────────
const where = ({ parent, level, position, total }: SdkTreeSay) =>
  `level ${level}${parent ? ` in ${parent}` : ''}, ${position} of ${total}`;

export const SDK_TREE_REORDER_MESSAGES = {
  grab: (say: SdkTreeSay) => `${say.label} picked up, ${where(say)}.`,
  move: (say: SdkTreeSay) => `${say.label}, ${where(say)}.`,
  drop: (say: SdkTreeSay) => `${say.label} dropped at ${where(say)}.`,
  cancel: (say: SdkTreeSay) => `${say.label} back at ${where(say)}.`,
  stay: (say: SdkTreeSay) => `${say.label} back at ${where(say)}. It did not move.`,
  moved: (say: SdkTreeSay) => `${say.label} moved to ${where(say)}`,
};
export const SDK_TREE_REORDER_HINT = 'Press Space to pick up. Up and Down move, Left and Right change the level.';

// ── Gallery demos (`#/tune/sdk`) ──────────────────────────────────────────────────────────────────────
export const SDK_DEMO_REORDER_TITLE = 'Reorder: list and grid';
export const SDK_DEMO_REORDER_LIST = 'Key metrics';
export const SDK_DEMO_REORDER_ITEMS = {
  cost: 'Cost',
  latency: 'Latency',
  errors: 'Error rate',
  sessions: 'Sessions',
  tokens: 'Tokens',
  quality: 'Quality',
} as const;
export const SDK_DEMO_REORDER_LOCKED = 'Pinned';
export const sdkDemoOrder = (labels: readonly string[]) => `Order: ${labels.join(', ')}`;

export const SDK_DEMO_TRANSFER_TITLE = 'Move between lists';
export const SDK_DEMO_TRANSFER_LISTS = { todo: 'To do', doing: 'In progress', done: 'Done' } as const;
export const SDK_DEMO_TRANSFER_ITEMS = {
  rotate: 'Rotate keys',
  eval: 'Run the eval set',
  trace: 'Review traces',
  deploy: 'Deploy the router',
  docs: 'Write the runbook',
} as const;
export const SDK_DEMO_TRANSFER_FULL = 'Holds 2 at most';

export const SDK_DEMO_TREE_REORDER_TITLE = 'Reorder a tree';
export const SDK_DEMO_TREE_REORDER_LABEL = 'Agent outline';
export const SDK_DEMO_TREE_REORDER_ITEMS = {
  router: 'Router',
  billing: 'Billing agent',
  refunds: 'Refunds tool',
  search: 'Search agent',
  index: 'Index tool',
  support: 'Support agent',
} as const;

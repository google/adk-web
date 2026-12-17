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

import React, { useState } from 'react';
import { SDK_GALLERY_RTL } from '../../../copy/sdk.ts';
import {
  SDK_DEMO_REORDER_ITEMS,
  SDK_DEMO_REORDER_LIST,
  SDK_DEMO_REORDER_LOCKED,
  SDK_DEMO_REORDER_TITLE,
  SDK_REORDER_HINT,
  sdkDemoOrder,
  sdkReorderHandle,
} from '../../../copy/sdkDrag.ts';
import { Icon } from '../../../styles/Icons.tsx';
import { ACC_CARD_SURFACE } from '../../../ui/shared/card.ts';
import { ALL_OUTER, groupCornerStyle, groupOuterCorners } from '../../core/groups/groupCorners.ts';
import { useCardFeedback } from '../../patterns/connected-cards/reorderParts.tsx';
import { styleObject } from '../../react/reactProps.ts';
import { useReorder } from '../../react/useReorder.ts';
import type { SdkDemo } from '../registry.ts';

type Key = keyof typeof SDK_DEMO_REORDER_ITEMS;
const KEYS = Object.keys(SDK_DEMO_REORDER_ITEMS) as Key[];
const PINNED = new Set<string>(['quality']);
const HINT_ID = 'sdk-demo-reorder-hint';
const COLUMNS = 3;

const TOGGLE =
  'h-8 rounded-full border border-ui-on-surface-low px-3 body-small text-ui-on-surface-variant transition-colors duration-150 hover:bg-ui-state-hover aria-pressed:bg-ui-surface-dim aria-pressed:text-ui-on-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface';
// A Key metrics cell: the in-page card frame, flat. Its slot shows empty while the ghost flies; the ghost (a copy of
// the cell, `data-drag-preview`) takes glow 1, a level 2 float (the drag engine adds no elevation to a copy).
const CARD = `${ACC_CARD_SURFACE} flex min-h-20 select-none items-start justify-between gap-2 py-3 pe-2 ps-4 text-ui-on-surface data-[dragging]:opacity-0 data-[drag-preview]:shadow-ui-1`;
const GRIP =
  'flex h-9 w-9 shrink-0 cursor-grab touch-none items-center justify-center rounded-full text-ui-on-surface transition-colors duration-150 hover:bg-ui-state-hover data-[held]:bg-ui-state-pressed focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface aria-disabled:cursor-default aria-disabled:text-ui-on-surface-variant aria-disabled:hover:bg-transparent';
// The Key metrics group: 4px seams, three columns.
const GRID = 'grid w-[600px] grid-cols-3 gap-1';

/**
 * ACC's Key metrics reorder on `useReorder` with the `keyMetrics` preset: drag a card's grip with a mouse or pen (the
 * ghost leans and lifts, the others glide on the 320ms spring, every corner takes the card corner while held and
 * morphs back after), or press the arrow keys, Home and End on a grip. Escape puts a drag back. Touch keeps the
 * order. The pinned card can't be picked up. For a real Key metrics group, use the `metric-grid` pattern.
 */
const ReorderDemo: React.FC = () => {
  const [rtl, setRtl] = useState(false);
  const feedback = useCardFeedback();
  const { order, draft, itemProps, handleProps } = useReorder({
    preset: 'keyMetrics',
    defaultValue: KEYS,
    feedback,
    columns: COLUMNS,
    disabled: (key) => PINNED.has(key),
    preview: { cornersOf: { item: (el) => el, ghost: (ghost) => ghost } },
    flip: { corners: (el) => el },
  });
  const label = (key: string) => SDK_DEMO_REORDER_ITEMS[key as Key];
  const held = draft?.phase === 'moving';

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={TOGGLE} aria-pressed={rtl} onClick={() => setRtl((on) => !on)}>
          {SDK_GALLERY_RTL}
        </button>
      </div>
      <p id={HINT_ID} className="sr-only">
        {SDK_REORDER_HINT}
      </p>
      <ul aria-label={SDK_DEMO_REORDER_LIST} dir={rtl ? 'rtl' : 'ltr'} data-sdk-part="reorder-demo" className={GRID}>
        {order.map((key, i) => {
          const pinned = PINNED.has(key);
          const corners = held ? ALL_OUTER : groupOuterCorners(i, order.length, COLUMNS);
          return (
            <li key={key} {...itemProps(key)} data-sdk-part="reorder-demo-item" className={CARD} style={styleObject(groupCornerStyle(corners))}>
              <span className="body-medium">{label(key)}</span>
              <span className="flex items-center gap-1">
                {pinned ? <span className="body-small text-ui-on-surface-variant">{SDK_DEMO_REORDER_LOCKED}</span> : null}
                <button
                  type="button"
                  aria-label={sdkReorderHandle(label(key))}
                  aria-describedby={HINT_ID}
                  aria-disabled={pinned ? 'true' : undefined}
                  data-sdk-part="reorder-demo-grip"
                  className={GRIP}
                  {...handleProps(key)}
                >
                  <Icon size={20} aria-hidden>
                    drag_indicator
                  </Icon>
                </button>
              </span>
            </li>
          );
        })}
      </ul>
      <p className="body-small text-ui-on-surface-variant">{sdkDemoOrder(order.map(label))}</p>
    </div>
  );
};

export const demo: SdkDemo = {
  id: 'reorder',
  kind: 'behavior',
  family: 'drag-and-drop',
  title: SDK_DEMO_REORDER_TITLE,
  helpers: ['createReorder', 'bindDrag', 'bindDragPreview', 'createAutoScroll', 'useReorder', 'REORDER_PRESETS'],
  Component: ReorderDemo,
};

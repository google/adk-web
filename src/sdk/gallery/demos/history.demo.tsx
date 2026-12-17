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
import {
  SDK_DEMO_HISTORY_EMPTY,
  SDK_DEMO_HISTORY_ITEMS,
  SDK_DEMO_HISTORY_LOG,
  SDK_DEMO_HISTORY_ORDER,
  SDK_DEMO_HISTORY_REDO,
  SDK_DEMO_HISTORY_REGION,
  SDK_DEMO_HISTORY_REGIONS,
  SDK_DEMO_HISTORY_TITLE,
  SDK_DEMO_HISTORY_UNDO,
  SDK_DEMO_HISTORY_UNDONE,
  sdkDemoHistoryHandle,
} from '../../../copy/sdkHistory.ts';
import { SDK_REORDER_HINT } from '../../../copy/sdkDrag.ts';
import { Icon } from '../../../styles/Icons.tsx';
import { HeaderIconButton } from '../../../ui/shared/HeaderIconButton.tsx';
import { ACC_CARD, ACC_CARD_HEADER } from '../../../ui/shared/card.ts';
import { describeEntry } from '../../core/history/history.ts';
import { useHistory } from '../../react/useHistory.ts';
import { useListbox } from '../../react/useListbox.ts';
import { useReorder } from '../../react/useReorder.ts';
import type { SdkDemo } from '../registry.ts';

type Step = keyof typeof SDK_DEMO_HISTORY_ITEMS;
type Region = keyof typeof SDK_DEMO_HISTORY_REGIONS;
const STEPS = Object.keys(SDK_DEMO_HISTORY_ITEMS) as Step[];
const REGIONS = Object.keys(SDK_DEMO_HISTORY_REGIONS) as Region[];
const DEMO_ID = 'sdk-demo-history';
const HINT_ID = 'sdk-demo-history-hint';
const ORDER_LABEL_ID = 'sdk-demo-history-order';
const REGION_LABEL_ID = 'sdk-demo-history-region';

const LABEL = 'body-small-emphasized text-ui-on-surface';
const ROW =
  'flex h-11 w-64 select-none items-center justify-between rounded-small bg-ui-surface-bright ps-3 pe-1 body-medium text-ui-on-surface data-[dragging]:opacity-0 data-[drag-preview]:shadow-ui-1';
const GRIP =
  'flex h-9 w-9 shrink-0 cursor-grab touch-none items-center justify-center rounded-full text-ui-on-surface transition-colors duration-150 hover:bg-ui-state-hover data-[held]:bg-ui-state-pressed focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface';
const LIST =
  'flex w-64 flex-col gap-1 rounded-medium bg-ui-surface-bright p-1 outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface';
const OPTION =
  'flex h-9 cursor-default items-center rounded-small px-3 text-start body-medium text-ui-on-surface outline-none transition-colors duration-150 hover:bg-ui-state-hover aria-selected:bg-ui-surface-dim focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ui-on-surface';
const ENTRY = 'flex min-h-5 items-center justify-between gap-3 body-small';

/**
 * A page's history over two kinds of state: a reorder the app holds (recorded with `history.record`) and a listbox's
 * selection (heard on the change bus with no wiring). Undo and Redo put values back through each owner, so the
 * listbox hears `onValueChange` with reason `history`. Moving or picking after an undo drops the undone entries.
 */
const HistoryDemo: React.FC = () => {
  // Only this demo's controls: the gallery holds many more.
  const history = useHistory({ within: () => document.getElementById(DEMO_ID) });
  const [order, setOrder] = useState<readonly string[]>(STEPS);
  const label = (key: string) => SDK_DEMO_HISTORY_ITEMS[key as Step];
  const reorder = useReorder({
    preset: 'pickOrder',
    value: order,
    onValueChange: (next, details) => {
      const previous = order;
      setOrder(next);
      history.record(
        {
          ref: 'sdk-demo-history-steps',
          label: SDK_DEMO_HISTORY_ORDER,
          key: 'order',
          value: next,
          previous,
          valueText: next.map(label).join(', '),
          reason: details.reason,
          source: details.source,
        },
        (value) => setOrder(value as string[]),
      );
    },
  });
  const region = useListbox({ defaultValue: 'iowa' });

  return (
    <div id={DEMO_ID} className="flex flex-wrap items-start gap-6">
      <p id={HINT_ID} className="sr-only">
        {SDK_REORDER_HINT}
      </p>
      <div className="flex flex-col gap-3">
        <span id={ORDER_LABEL_ID} className={LABEL}>
          {SDK_DEMO_HISTORY_ORDER}
        </span>
        <ul aria-labelledby={ORDER_LABEL_ID} data-sdk-part="history-demo-steps" className="flex flex-col gap-1">
          {reorder.order.map((key) => (
            <li key={key} {...reorder.itemProps(key)} data-sdk-part="history-demo-step" className={ROW}>
              <span>{label(key)}</span>
              <button
                type="button"
                aria-label={sdkDemoHistoryHandle(label(key))}
                aria-describedby={HINT_ID}
                data-sdk-part="history-demo-grip"
                className={GRIP}
                {...reorder.handleProps(key)}
              >
                <Icon size={20} aria-hidden>
                  drag_indicator
                </Icon>
              </button>
            </li>
          ))}
        </ul>
        <span id={REGION_LABEL_ID} className={LABEL}>
          {SDK_DEMO_HISTORY_REGION}
        </span>
        <div {...region.listProps({ 'aria-labelledby': REGION_LABEL_ID })} data-sdk-part="history-demo-region" className={LIST}>
          {REGIONS.map((key) => (
            <div key={key} {...region.optionProps(key)} data-sdk-part="history-demo-region-option" className={OPTION}>
              {SDK_DEMO_HISTORY_REGIONS[key]}
            </div>
          ))}
        </div>
      </div>
      <section className={`${ACC_CARD} w-80`} aria-labelledby="sdk-demo-history-log" data-sdk-part="history-demo-log">
        <div className={`${ACC_CARD_HEADER} items-center`}>
          <h3 id="sdk-demo-history-log" className="body-medium-emphasized flex-1 text-ui-on-surface">
            {SDK_DEMO_HISTORY_LOG}
          </h3>
          <HeaderIconButton id="sdk-demo-history-undo" icon="undo" label={SDK_DEMO_HISTORY_UNDO} disabled={!history.canUndo} onClick={(event) => history.undo(event)} />
          <HeaderIconButton id="sdk-demo-history-redo" icon="redo" label={SDK_DEMO_HISTORY_REDO} disabled={!history.canRedo} onClick={(event) => history.redo(event)} />
        </div>
        {history.entries.length ? (
          <ol className="flex flex-col gap-2" data-sdk-part="history-demo-entries">
            {history.entries.map((entry, index) => {
              const undone = index >= history.position;
              return (
                <li key={entry.id} className={`${ENTRY} ${undone ? 'text-ui-on-surface-variant' : 'text-ui-on-surface'}`} data-undone={undone || undefined}>
                  <span className="min-w-0 truncate">{describeEntry(entry)}</span>
                  {undone ? <span className="shrink-0 text-ui-on-surface-variant">{SDK_DEMO_HISTORY_UNDONE}</span> : null}
                </li>
              );
            })}
          </ol>
        ) : (
          <p className="body-medium text-ui-on-surface-variant">{SDK_DEMO_HISTORY_EMPTY}</p>
        )}
      </section>
    </div>
  );
};

export const demo: SdkDemo = {
  id: 'history',
  kind: 'behavior',
  family: 'history',
  title: SDK_DEMO_HISTORY_TITLE,
  helpers: ['createHistory', 'describeEntry', 'observe', 'useHistory'],
  Component: HistoryDemo,
};

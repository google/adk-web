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

import React, { useState, useSyncExternalStore } from 'react';
import { SDK_GALLERY_RTL } from '../../../copy/sdk.ts';
import {
  SDK_DEMO_GROUPS_COLUMNS,
  SDK_DEMO_GROUPS_FEWER,
  SDK_DEMO_GROUPS_LEAD,
  SDK_DEMO_GROUPS_LEAD_TEXT,
  SDK_DEMO_GROUPS_MORE,
  SDK_DEMO_GROUPS_ORDER,
  SDK_DEMO_GROUPS_RESET,
  SDK_DEMO_GROUPS_TAIL,
  SDK_DEMO_GROUPS_TAIL_TEXT,
  SDK_DEMO_GROUPS_TILES,
  SDK_DEMO_GROUPS_TILE_NAMES,
  SDK_DEMO_GROUPS_TITLE,
  SDK_DEMO_GROUPS_WIDTH,
  SDK_DEMO_GROUPS_EARLIER,
  SDK_DEMO_GROUPS_LATER,
  sdkDemoGroupsMove,
  sdkDemoGroupsReadout,
  sdkDemoGroupsShow,
} from '../../../copy/sdkGroups.ts';
import { ACC_CARD_SURFACE, ACC_CARD_TITLE } from '../../../ui/shared/card.ts';
import { readPref, writePref } from '../../../ui/shared/prefStorage.ts';
import { ACC_GROUP_GAP, groupCornerClass, groupLeadCornerClass, groupTailCornerClass } from '../../../ui/shared/calm/statusGroup.ts';
import { ACC_TILE_GROUP } from '../../../ui/shared/calm/tileGroup.ts';
import { COLUMN_ORDER_PREFIX, createColumnOrder } from '../../core/groups/columnOrder.ts';
import { groupShape } from '../../core/groups/groupCorners.ts';
import { createStore } from '../../core/kernel/store.ts';
import { useTileGroup } from '../../react/useTileGroup.ts';
import type { SdkDemo } from '../registry.ts';

const TOGGLE =
  'h-8 rounded-full border border-ui-on-surface-low px-3 body-small text-ui-on-surface-variant transition-colors duration-150 hover:bg-ui-state-hover aria-pressed:bg-ui-surface-dim aria-pressed:text-ui-on-surface disabled:opacity-[0.38] disabled:hover:bg-transparent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface';
const TEXT_BUTTON =
  'h-8 rounded-full px-3 body-small text-ui-on-surface transition-colors duration-150 hover:bg-ui-state-hover disabled:text-ui-on-surface-variant disabled:opacity-[0.38] disabled:hover:bg-transparent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface';
const HEADING = 'body-medium-emphasized text-ui-on-surface';
const TILE = `${ACC_CARD_SURFACE} flex min-w-0 flex-col gap-1 p-4`;
const WIDE = `${ACC_CARD_SURFACE} p-4 body-small text-ui-on-surface-variant`;
const LABEL = 'body-small text-ui-on-surface-variant';
const FIGURE = 'headline-small tabular-nums text-ui-on-surface';
const READOUT = 'body-small text-ui-on-surface-variant';
const STACK = `flex flex-col ${ACC_GROUP_GAP}`;

const MIN_WIDTH = 240;
const MAX_WIDTH = 1200;

/** Connected tiles whose columns follow the group's own width, with an optional lead and tail joined to the outline. */
const TilesDemo: React.FC = () => {
  const [count, setCount] = useState(5);
  const [width, setWidth] = useState(992);
  const [lead, setLead] = useState(false);
  const [tail, setTail] = useState(false);
  const [rtl, setRtl] = useState(false);
  const { attach, columns, style, layout } = useTileGroup({ count });
  const outer = groupShape({ count, columns, leads: lead ? 1 : 0, tail }).outer;
  const names = SDK_DEMO_GROUPS_TILE_NAMES;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={TOGGLE} disabled={count <= 1} onClick={() => setCount((n) => Math.max(1, n - 1))}>
          {SDK_DEMO_GROUPS_FEWER}
        </button>
        <button type="button" className={TOGGLE} disabled={count >= names.length} onClick={() => setCount((n) => Math.min(names.length, n + 1))}>
          {SDK_DEMO_GROUPS_MORE}
        </button>
        <button type="button" className={TOGGLE} aria-pressed={lead} onClick={() => setLead((on) => !on)}>
          {SDK_DEMO_GROUPS_LEAD}
        </button>
        <button type="button" className={TOGGLE} aria-pressed={tail} onClick={() => setTail((on) => !on)}>
          {SDK_DEMO_GROUPS_TAIL}
        </button>
        <button type="button" className={TOGGLE} aria-pressed={rtl} onClick={() => setRtl((on) => !on)}>
          {SDK_GALLERY_RTL}
        </button>
        <label className="flex items-center gap-2 body-small text-ui-on-surface-variant">
          {SDK_DEMO_GROUPS_WIDTH}
          <input
            type="range"
            min={MIN_WIDTH}
            max={MAX_WIDTH}
            step={4}
            value={width}
            data-sdk-part="groups-demo-width"
            onChange={(event) => setWidth(Number(event.currentTarget.value))}
          />
        </label>
      </div>
      <div className="max-w-full" style={{ width }} dir={rtl ? 'rtl' : 'ltr'}>
        <div className={STACK} data-sdk-part="groups-demo">
          {lead ? (
            <div className={`${WIDE} ${groupLeadCornerClass(count, layout)}`} data-sdk-part="groups-demo-lead">
              {SDK_DEMO_GROUPS_LEAD_TEXT}
            </div>
          ) : null}
          <div
            ref={attach}
            role="list"
            aria-label={SDK_DEMO_GROUPS_TILES}
            className={ACC_TILE_GROUP}
            style={style}
            data-sdk-part="groups-demo-tiles"
            data-columns={columns}
          >
            {names.slice(0, count).map((name, i) => (
              <div key={name} role="listitem" className={`${TILE} ${groupCornerClass(i, count, layout, tail, lead)}`} data-sdk-part="groups-demo-tile">
                <span className={LABEL}>{name}</span>
                <span className={FIGURE}>{(i + 1) * 12}</span>
              </div>
            ))}
          </div>
          {tail ? (
            <div className={`${WIDE} ${groupTailCornerClass(count, layout)}`} data-sdk-part="groups-demo-tail">
              {SDK_DEMO_GROUPS_TAIL_TEXT}
            </div>
          ) : null}
        </div>
      </div>
      <p className={READOUT} aria-live="polite" data-sdk-part="groups-demo-readout">
        {sdkDemoGroupsReadout(count, columns, outer)}
      </p>
    </div>
  );
};

type ColumnId = keyof typeof SDK_DEMO_GROUPS_COLUMNS;
const ALL_COLUMNS = Object.keys(SDK_DEMO_GROUPS_COLUMNS) as ColumnId[];
const STORAGE_KEY = `${COLUMN_ORDER_PREFIX}sdk-gallery`;

function createOrderKit() {
  const store = createStore<{ saved: string[]; hidden: boolean }>({ saved: [], hidden: false });
  const order = createColumnOrder(
    { store },
    {
      key: 'saved',
      ids: () => (store.get().hidden ? ALL_COLUMNS.filter((id) => id !== 'notes') : ALL_COLUMNS),
      storage: { read: readPref, write: writePref },
      storageKey: STORAGE_KEY,
    },
  );
  return { store, order };
}

/** A saved column order: moves persist, a hidden column keeps its saved place, Reset returns the default. */
const OrderDemo: React.FC = () => {
  const [kit] = useState(createOrderKit);
  const state = useSyncExternalStore(kit.store.subscribe, kit.store.get, kit.store.get);
  const ids = kit.order.order(state) as ColumnId[];
  const move = (id: ColumnId, by: number) => {
    const next = [...ids];
    const from = next.indexOf(id);
    const to = from + by;
    if (to < 0 || to >= next.length) return;
    next.splice(from, 1);
    next.splice(to, 0, id);
    kit.order.set(next, { reason: 'keyboard-move' });
  };
  const layout = { columns: ids.length, phone: false };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className={HEADING}>{SDK_DEMO_GROUPS_ORDER}</span>
        <button type="button" className={TOGGLE} aria-pressed={!state.hidden} onClick={() => kit.store.set({ hidden: !state.hidden })}>
          {sdkDemoGroupsShow(SDK_DEMO_GROUPS_COLUMNS.notes)}
        </button>
        <button type="button" className={TOGGLE} disabled={state.saved.length === 0} onClick={() => kit.order.reset()}>
          {SDK_DEMO_GROUPS_RESET}
        </button>
      </div>
      <ol className={ACC_TILE_GROUP} style={{ gridTemplateColumns: `repeat(${ids.length}, minmax(0, 1fr))` }} data-sdk-part="groups-demo-order">
        {ids.map((id, i) => (
          <li key={id} className={`${TILE} ${groupCornerClass(i, ids.length, layout)}`} data-sdk-part="groups-demo-column" data-id={id}>
            <span className={ACC_CARD_TITLE}>{SDK_DEMO_GROUPS_COLUMNS[id]}</span>
            <span className="flex gap-1">
              <button
                type="button"
                className={TEXT_BUTTON}
                disabled={i === 0}
                aria-label={sdkDemoGroupsMove(SDK_DEMO_GROUPS_COLUMNS[id], false)}
                onClick={() => move(id, -1)}
              >
                {SDK_DEMO_GROUPS_EARLIER}
              </button>
              <button
                type="button"
                className={TEXT_BUTTON}
                disabled={i === ids.length - 1}
                aria-label={sdkDemoGroupsMove(SDK_DEMO_GROUPS_COLUMNS[id], true)}
                onClick={() => move(id, 1)}
              >
                {SDK_DEMO_GROUPS_LATER}
              </button>
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
};

const GroupsDemo: React.FC = () => (
  <div className="flex flex-col gap-8">
    <TilesDemo />
    <OrderDemo />
  </div>
);

export const demo: SdkDemo = {
  id: 'groups',
  kind: 'behavior',
  family: 'groups',
  title: SDK_DEMO_GROUPS_TITLE,
  helpers: ['groupOuterCorners', 'groupShape', 'tileColumnsOf', 'useTileGroup', 'createColumnOrder'],
  Component: GroupsDemo,
};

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

import React, { useCallback, useRef, useState, useSyncExternalStore } from 'react';
import { SDK_GALLERY_RTL } from '../../../copy/sdk.ts';
import {
  SDK_DEMO_AREA_LABEL,
  SDK_DEMO_AREA_X,
  SDK_DEMO_AREA_Y,
  SDK_DEMO_HOLD,
  SDK_DEMO_HOLD_DONE,
  SDK_DEMO_REPEAT_COUNT,
  SDK_DEMO_REPEAT_LESS,
  SDK_DEMO_REPEAT_MORE,
  SDK_DEMO_RESIZE_CONVERSATION,
  SDK_DEMO_RESIZE_DETAILS,
  SDK_DEMO_RESIZE_PANEL,
  SDK_DEMO_RESIZE_PANEL_BODY,
  SDK_DEMO_RESIZE_SPLIT,
  SDK_DEMO_RESIZE_STEPS,
  SDK_DEMO_RESIZE_TITLE,
  SDK_DEMO_SAVED_NOTE,
  SDK_DEMO_SWIPE_ARCHIVE,
  SDK_DEMO_SWIPE_ARCHIVED,
  SDK_DEMO_SWIPE_HINT,
  SDK_DEMO_SWIPE_LIST,
  SDK_DEMO_SWIPE_MUTE,
  SDK_DEMO_SWIPE_MUTED,
  SDK_DEMO_SWIPE_ROWS,
} from '../../../copy/sdkManipulation.ts';
import { createStore, type Store } from '../../core/kernel/store.ts';
import { createArea, type AreaValue } from '../../core/manipulation/area.ts';
import { bindHold } from '../../core/manipulation/hold.ts';
import { bindRepeat } from '../../core/manipulation/repeat.ts';
import { createSwipeActions, type SwipeDraft, type SwipeOpen, type SwipeSide } from '../../core/manipulation/swipeActions.ts';
import { createLocalStorage } from '../../core/preferences/storage.ts';
import { attrsToProps, styleObject } from '../../react/reactProps.ts';
import { useDestroyOnUnmount } from '../../react/useDestroyOnUnmount.ts';
import { useResize } from '../../react/useResize.ts';
import type { SdkDemo } from '../registry.ts';

const SPLIT_ID = 'sdk-demo-resize-steps';
const PANEL_ID = 'sdk-demo-resize-panel';
const SWIPE_HINT_ID = 'sdk-demo-swipe-hint';

const TOGGLE =
  'h-8 rounded-full border border-ui-on-surface-low px-3 body-small text-ui-on-surface-variant transition-colors duration-150 hover:bg-ui-state-hover aria-pressed:bg-ui-surface-dim aria-pressed:text-ui-on-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface';
const BUTTON =
  'h-9 rounded-full border border-ui-on-surface-low px-4 body-medium text-ui-on-surface transition-colors duration-150 hover:bg-ui-state-hover active:bg-ui-state-pressed focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface';
const PANE = 'min-w-0 rounded-medium bg-ui-surface-bright p-4 body-medium text-ui-on-surface';
// The edge treatment: a hit strip that draws nothing at rest, on hover or while dragging; the cursor
// comes from `separatorAttrs`. Keyboard focus shows a 2px on-surface mark along the edge.
const EDGE = 'group relative z-10 -mx-2 w-4 shrink-0 select-none focus-visible:outline-none';
const FOCUS_MARK =
  'pointer-events-none absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 bg-ui-on-surface opacity-0 transition-opacity duration-short4 ease-standard motion-reduce:transition-none group-focus-visible:opacity-100';

/** A core behavior with its own store, for the demos that have no hook. */
function useCore<S extends object, A>(initial: S, create: (context: { store: Store<S>; onDestroy: (cleanup: () => void) => void }) => A) {
  const [kit] = useState(() => {
    const store = createStore(initial);
    const destroyers: (() => void)[] = [];
    return { store, api: create({ store, onDestroy: (cleanup) => void destroyers.push(cleanup) }), destroy: () => destroyers.splice(0).forEach((fn) => fn()) };
  });
  const state = useSyncExternalStore(kit.store.subscribe, kit.store.get, kit.store.get);
  useDestroyOnUnmount(kit.destroy);
  return [state, kit.api, kit.store] as const;
}

const SplitDemo: React.FC = () => {
  const box = useRef<HTMLDivElement>(null);
  const [storage] = useState(() => createLocalStorage('acc.sdk-demo.split'));
  const split = useResize({
    label: SDK_DEMO_RESIZE_SPLIT,
    min: 30,
    max: 70,
    defaultSize: 57,
    step: 2,
    snap: [50],
    scale: () => (box.current ? box.current.clientWidth / 100 : 1),
    valueText: (size) => `${size}%`,
    storage,
  });
  return (
    <div ref={box} className="flex h-32 w-full max-w-xl rounded-card bg-ui-surface-dim p-2" data-sdk-part="resize-demo-split">
      <div id={SPLIT_ID} className={PANE} style={{ width: `${split.size}%` }}>
        {SDK_DEMO_RESIZE_STEPS}
      </div>
      <div {...split.separatorProps({ 'aria-controls': SPLIT_ID, 'data-sdk-part': 'resize-demo-split-edge' })} className={EDGE}>
        <span aria-hidden className={FOCUS_MARK} />
      </div>
      <div className={`${PANE} flex-1`}>{SDK_DEMO_RESIZE_DETAILS}</div>
    </div>
  );
};

const PanelDemo: React.FC = () => {
  const [storage] = useState(() => createLocalStorage('acc.sdk-demo.panel'));
  const panel = useResize({
    label: SDK_DEMO_RESIZE_PANEL,
    edge: 'start',
    min: 200,
    max: 360,
    defaultSize: 280,
    collapsedSize: 0,
    snap: [280],
    storage,
  });
  return (
    <div className="flex h-40 w-full max-w-xl rounded-card bg-ui-surface-dim p-2" data-sdk-part="resize-demo-panel">
      <div className={`${PANE} flex-1`}>{SDK_DEMO_RESIZE_CONVERSATION}</div>
      <div {...panel.separatorProps({ 'aria-controls': PANEL_ID, 'data-sdk-part': 'resize-demo-panel-edge' })} className={EDGE}>
        <span aria-hidden className={FOCUS_MARK} />
      </div>
      <div
        id={PANEL_ID}
        hidden={panel.collapsed}
        className={`${PANE} shrink-0 ${panel.dragging ? '' : 'transition-[width] duration-short4 ease-standard motion-reduce:transition-none'}`}
        style={{ width: panel.size }}
      >
        {SDK_DEMO_RESIZE_PANEL_BODY}
      </div>
    </div>
  );
};

const AreaDemo: React.FC = () => {
  const [state, area] = useCore({ value: { x: 0.5, y: 0.5 } as AreaValue }, (context) =>
    createArea(context, {
      value: (s) => s.value,
      set: (value) => (context.store.set({ value }), true),
      x: () => ({ step: 0.05, label: SDK_DEMO_AREA_X }),
      y: () => ({ step: 0.05, label: SDK_DEMO_AREA_Y }),
    }),
  );
  return (
    <div
      className="relative h-32 w-56 touch-none rounded-medium bg-ui-surface-dim"
      data-sdk-part="resize-demo-area"
      onPointerDown={(event) => area.pointerdown(event.nativeEvent, event.currentTarget)}
    >
      <span
        {...attrsToProps(area.thumbAttrs(state))}
        aria-label={SDK_DEMO_AREA_LABEL}
        style={styleObject(area.thumbStyle(state))}
        onKeyDown={(event) => void area.keydown(event.nativeEvent)}
        className="block h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full bg-ui-on-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface rtl:translate-x-1/2"
      />
    </div>
  );
};

const HoldDemo: React.FC = () => {
  const [deleted, setDeleted] = useState(false);
  const [count, setCount] = useState(3);
  const hold = useCallback((el: HTMLButtonElement | null) => (el ? bindHold(el, { delay: 1000, onHold: () => setDeleted(true) }) : undefined), []);
  const less = useCallback((el: HTMLButtonElement | null) => (el ? bindRepeat(el, { onStep: () => setCount((n) => Math.max(0, n - 1)) }) : undefined), []);
  const more = useCallback((el: HTMLButtonElement | null) => (el ? bindRepeat(el, { onStep: () => setCount((n) => Math.min(99, n + 1)) }) : undefined), []);
  return (
    <div className="flex flex-wrap items-center gap-4">
      <button ref={hold} type="button" data-sdk-part="resize-demo-hold" className={`group relative overflow-hidden ${BUTTON}`}>
        <span aria-hidden className="absolute inset-0 origin-left scale-x-0 bg-ui-state-pressed transition-transform duration-[var(--sdk-hold-delay)] ease-linear group-data-[holding]:scale-x-100 motion-reduce:transition-none rtl:origin-right" />
        <span className="relative">{deleted ? SDK_DEMO_HOLD_DONE : SDK_DEMO_HOLD}</span>
      </button>
      <div className="flex items-center gap-2" role="group" aria-label={SDK_DEMO_REPEAT_COUNT}>
        <button ref={less} type="button" className={BUTTON} data-sdk-part="resize-demo-less">
          {SDK_DEMO_REPEAT_LESS}
        </button>
        <output className="w-8 text-center body-medium tabular-nums text-ui-on-surface" data-sdk-part="resize-demo-count">
          {count}
        </output>
        <button ref={more} type="button" className={BUTTON} data-sdk-part="resize-demo-more">
          {SDK_DEMO_REPEAT_MORE}
        </button>
      </div>
    </div>
  );
};

type Row = (typeof SDK_DEMO_SWIPE_ROWS)[number];
type SwipeState = { open: SwipeOpen | null; draft: SwipeDraft | null };

const SwipeDemo: React.FC = () => {
  const [status, setStatus] = useState<Record<string, string>>({});
  const [state, swipe] = useCore<SwipeState, ReturnType<typeof createSwipeActions<SwipeState>>>({ open: null, draft: null }, (context) =>
    createSwipeActions(context, {
      key: 'open',
      draft: 'draft',
      onFullSwipe: (key, side) => {
        setStatus((all) => ({ ...all, [key]: side === 'start' ? SDK_DEMO_SWIPE_ARCHIVED : SDK_DEMO_SWIPE_MUTED }));
        return true;
      },
    }),
  );
  const act = (row: Row, side: SwipeSide) => {
    setStatus((all) => ({ ...all, [row]: side === 'start' ? SDK_DEMO_SWIPE_ARCHIVED : SDK_DEMO_SWIPE_MUTED }));
    swipe.close({ focus: true });
  };
  const side = (row: Row, which: SwipeSide) => (
    <div
      ref={(el) => (el ? swipe.bindActions(el, row, which) : undefined)}
      {...attrsToProps(swipe.actionsAttrs(state, row, which))}
      className={`absolute inset-y-0 flex items-stretch ${which === 'start' ? 'start-0' : 'end-0'}`}
    >
      <button type="button" className="px-4 body-medium text-ui-on-surface hover:bg-ui-state-hover focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ui-on-surface" onClick={() => act(row, which)}>
        {which === 'start' ? SDK_DEMO_SWIPE_ARCHIVE : SDK_DEMO_SWIPE_MUTE}
      </button>
    </div>
  );
  return (
    <div className="flex flex-col gap-2">
      <p id={SWIPE_HINT_ID} className="body-small text-ui-on-surface-variant">
        {SDK_DEMO_SWIPE_HINT}
      </p>
      <ul aria-label={SDK_DEMO_SWIPE_LIST} className="flex w-80 flex-col gap-1 rounded-card bg-ui-surface-dim p-1" data-sdk-part="resize-demo-swipe">
        {SDK_DEMO_SWIPE_ROWS.map((row) => {
          const content = attrsToProps(swipe.contentAttrs(state, row));
          return (
            <li
              key={row}
              ref={(el) => (el ? swipe.bindRow(el, row) : undefined)}
              tabIndex={0}
              aria-describedby={SWIPE_HINT_ID}
              onPointerDown={(event) => swipe.pointerdown(event.nativeEvent, row, event.currentTarget)}
              onKeyDown={(event) => void swipe.keydown(event.nativeEvent, row)}
              data-sdk-part="resize-demo-swipe-row"
              className="relative touch-pan-y overflow-hidden rounded-medium bg-ui-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface"
            >
              {side(row, 'start')}
              {side(row, 'end')}
              <div
                {...content}
                className="relative flex min-h-14 translate-x-[var(--sdk-swipe-x)] select-none flex-col justify-center bg-ui-surface-bright px-4 transition-transform duration-short4 ease-standard data-[swiping]:transition-none motion-reduce:transition-none"
              >
                <span className="body-medium text-ui-on-surface">{row}</span>
                {status[row] ? <span className="body-small text-ui-on-surface-variant">{status[row]}</span> : null}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
};

/**
 * ACC's resize edges on `useResize` (a split view in percent, a side panel in px that collapses), a point picker on
 * `createArea`, hold-to-confirm and repeat buttons, and swipe actions on list rows.
 */
const ResizeDemo: React.FC = () => {
  const [rtl, setRtl] = useState(false);
  return (
    <div className="flex flex-col gap-6" dir={rtl ? 'rtl' : 'ltr'} data-sdk-part="resize-demo">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={TOGGLE} aria-pressed={rtl} onClick={() => setRtl((on) => !on)}>
          {SDK_GALLERY_RTL}
        </button>
        <span className="body-small text-ui-on-surface-variant">{SDK_DEMO_SAVED_NOTE}</span>
      </div>
      <SplitDemo />
      <PanelDemo />
      <AreaDemo />
      <HoldDemo />
      <SwipeDemo />
    </div>
  );
};

export const demo: SdkDemo = {
  id: 'resize',
  kind: 'behavior',
  family: 'manipulation',
  title: SDK_DEMO_RESIZE_TITLE,
  helpers: ['createResize', 'useResize', 'createArea', 'bindHold', 'bindRepeat', 'createSwipeActions'],
  Component: ResizeDemo,
};

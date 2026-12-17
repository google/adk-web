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
  SDK_DEMO_GRID_FLEET_KEYS,
  SDK_DEMO_GRID_HEADING,
  SDK_DEMO_GRID_LABEL,
  SDK_DEMO_GRID_NONE,
  SDK_DEMO_GRID_TITLE,
  SDK_DEMO_RECOVERY_DONE,
  SDK_DEMO_RECOVERY_EMPTY,
  SDK_DEMO_RECOVERY_HEADING,
  SDK_DEMO_RECOVERY_LABEL,
  SDK_DEMO_RECOVERY_RESET,
  SDK_DEMO_RECOVERY_TASKS,
  SDK_DEMO_SPATIAL_HEADING,
  SDK_DEMO_SPATIAL_LABEL,
  SDK_DEMO_SPATIAL_NOTES,
  sdkDemoGridActive,
  sdkDemoGridCell,
  sdkDemoRecoveryDone,
} from '../../../copy/sdkFocus.ts';
import { createFocusRecovery, type FocusRecovery } from '../../core/focus/focusRecovery.ts';
import { ACC_FLEET_MAP_GRID, cellOfIndex, flatGrid, type GridCell } from '../../core/focus/gridFocus.ts';
import { spatialMove } from '../../core/focus/spatial.ts';
import { useDestroyOnUnmount } from '../../react/useDestroyOnUnmount.ts';
import { useGridFocus } from '../../react/useGridFocus.ts';
import { useRovingFocus } from '../../react/useRovingFocus.ts';
import type { SdkDemo } from '../registry.ts';

const COUNT = 23;
const COLS = 6;
const PAUSED = new Set([4, 15]);

const TOGGLE =
  'h-8 rounded-full border border-ui-on-surface-low px-3 body-small text-ui-on-surface-variant transition-colors duration-150 hover:bg-ui-state-hover aria-pressed:bg-ui-surface-dim aria-pressed:text-ui-on-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface';
const HEADING = 'body-medium-emphasized text-ui-on-surface';
const SQUARE =
  'flex h-9 w-9 items-center justify-center rounded-small bg-ui-surface-dim body-small tabular-nums text-ui-on-surface-variant transition-colors duration-150 data-[active]:text-ui-on-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface aria-disabled:opacity-[0.38]';
const NOTE =
  'absolute flex h-9 items-center rounded-small border border-ui-on-surface-low bg-ui-surface-bright px-3 body-small text-ui-on-surface transition-colors duration-150 hover:bg-ui-state-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface';
const ROW = 'flex h-10 items-center justify-between gap-4 rounded-small px-3 body-medium text-ui-on-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface';
const DONE =
  'h-8 rounded-full px-3 body-small text-ui-on-surface-variant transition-colors duration-150 hover:bg-ui-state-hover hover:text-ui-on-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface';

// Notes placed anywhere on the board: their order in the page is not their order on screen.
const NOTES: { key: keyof typeof SDK_DEMO_SPATIAL_NOTES; place: string }[] = [
  { key: 'intake', place: 'left-[0px] top-[8px]' },
  { key: 'escalate', place: 'left-[248px] top-[96px]' },
  { key: 'triage', place: 'left-[132px] top-[0px]' },
  { key: 'archive', place: 'left-[16px] top-[100px]' },
  { key: 'billing', place: 'left-[268px] top-[12px]' },
  { key: 'refunds', place: 'left-[120px] top-[56px]' },
];

/** A map of squares with one Tab stop: arrows by row and column, Page keys, paused squares skipped, the fleet map preset. */
const GridPanel: React.FC = () => {
  const [fleetKeys, setFleetKeys] = useState(false);
  const [rtl, setRtl] = useState(false);
  const flat = flatGrid(() => COUNT, () => COLS);
  const grid = useGridFocus({
    rows: flat.rows(),
    cols: COLS,
    exists: flat.exists,
    disabled: (cell) => PAUSED.has(cell.row * COLS + cell.col),
    pageSize: 2,
    ...(fleetKeys ? { wrap: ACC_FLEET_MAP_GRID.wrap?.(), homeEnd: ACC_FLEET_MAP_GRID.homeEnd?.() } : {}),
  });
  const rows = Array.from({ length: flat.rows() }, (_, row) => row);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <h4 className={HEADING}>{SDK_DEMO_GRID_HEADING}</h4>
        <button type="button" className={TOGGLE} aria-pressed={fleetKeys} onClick={() => setFleetKeys((on) => !on)}>
          {SDK_DEMO_GRID_FLEET_KEYS}
        </button>
        <button type="button" className={TOGGLE} aria-pressed={rtl} onClick={() => setRtl((on) => !on)}>
          {SDK_GALLERY_RTL}
        </button>
      </div>
      <div role="grid" aria-label={SDK_DEMO_GRID_LABEL} dir={rtl ? 'rtl' : 'ltr'} data-sdk-part="grid-focus-demo" className="flex flex-col gap-1 self-start">
        {rows.map((row) => (
          <div role="row" key={row} className="flex gap-1">
            {Array.from({ length: COLS }, (_, col) => {
              const index = row * COLS + col;
              if (index >= COUNT) return null;
              const cell: GridCell = cellOfIndex(index, COLS);
              const paused = PAUSED.has(index);
              return (
                <div
                  key={col}
                  role="gridcell"
                  aria-label={sdkDemoGridCell(index + 1, paused)}
                  aria-disabled={paused ? 'true' : undefined}
                  className={SQUARE}
                  {...grid.cellProps(cell)}
                >
                  {index + 1}
                </div>
              );
            })}
          </div>
        ))}
      </div>
      <p className="body-small text-ui-on-surface-variant" aria-live="polite">
        {grid.active ? sdkDemoGridActive(grid.active.row + 1, grid.active.col + 1) : SDK_DEMO_GRID_NONE}
      </p>
    </div>
  );
};

/** Notes on a board: arrows go to the nearest note on screen in their direction, not the next one in the page. */
const SpatialPanel: React.FC = () => {
  const roving = useRovingFocus({ move: spatialMove() });
  return (
    <div className="flex flex-col gap-3">
      <h4 className={HEADING}>{SDK_DEMO_SPATIAL_HEADING}</h4>
      <div role="group" aria-label={SDK_DEMO_SPATIAL_LABEL} data-sdk-part="spatial-focus-demo" className="relative h-[140px] w-[360px]">
        {NOTES.map(({ key, place }) => (
          <button key={key} type="button" className={`${NOTE} ${place}`} {...roving.itemProps(key)}>
            {SDK_DEMO_SPATIAL_NOTES[key]}
          </button>
        ))}
      </div>
    </div>
  );
};

type TaskKey = keyof typeof SDK_DEMO_RECOVERY_TASKS;
const TASKS = Object.keys(SDK_DEMO_RECOVERY_TASKS) as TaskKey[];

/** Finishing a task removes it: focus lands on the next task's Done, else the previous one, else Reset. */
const RecoveryPanel: React.FC = () => {
  const [open, setOpen] = useState<TaskKey[]>(TASKS);
  const [reset, setReset] = useState<HTMLButtonElement | null>(null);
  const [kit] = useState(() => {
    const destroyers: (() => void)[] = [];
    let container: HTMLElement | null = null;
    const recovery: FocusRecovery = createFocusRecovery({ onDestroy: (cleanup) => destroyers.push(cleanup) }, { container: () => container });
    const refs = new Map<TaskKey, (el: HTMLLIElement | null) => (() => void) | undefined>();
    return {
      recovery,
      setContainer: (el: HTMLElement | null) => {
        container = el;
      },
      /** One stable ref per task, so a render never unbinds and binds the row again. */
      rowRef(key: TaskKey) {
        let ref = refs.get(key);
        if (!ref) {
          ref = (el) => (el ? recovery.bind(el, { key, props: null }) : undefined);
          refs.set(key, ref);
        }
        return ref;
      },
      destroy: () => destroyers.splice(0).forEach((cleanup) => cleanup()),
    };
  });
  useDestroyOnUnmount(kit.destroy);
  kit.setContainer(reset);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <h4 className={HEADING}>{SDK_DEMO_RECOVERY_HEADING}</h4>
        <button ref={setReset} type="button" className={TOGGLE} onClick={() => setOpen(TASKS)}>
          {SDK_DEMO_RECOVERY_RESET}
        </button>
      </div>
      {open.length ? (
        <ul aria-label={SDK_DEMO_RECOVERY_LABEL} data-sdk-part="focus-recovery-demo" className="flex w-[360px] flex-col gap-1">
          {open.map((key) => (
            <li key={key} ref={kit.rowRef(key)} tabIndex={-1} className={ROW}>
              <span className="truncate">{SDK_DEMO_RECOVERY_TASKS[key]}</span>
              <button
                type="button"
                data-sdk-part="focus-recovery-done"
                aria-label={sdkDemoRecoveryDone(SDK_DEMO_RECOVERY_TASKS[key])}
                className={DONE}
                onClick={() => setOpen((list) => list.filter((item) => item !== key))}
              >
                {SDK_DEMO_RECOVERY_DONE}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="body-medium text-ui-on-surface-variant">{SDK_DEMO_RECOVERY_EMPTY}</p>
      )}
    </div>
  );
};

const GridFocusDemo: React.FC = () => (
  <div className="flex flex-col gap-8">
    <GridPanel />
    <SpatialPanel />
    <RecoveryPanel />
  </div>
);

export const demo: SdkDemo = {
  id: 'grid-focus',
  kind: 'behavior',
  family: 'focus',
  title: SDK_DEMO_GRID_TITLE,
  helpers: ['createGridFocus', 'useGridFocus', 'byCell', 'spatialMove', 'nearestInDirection', 'createFocusRecovery', 'keepFocus'],
  order: 1,
  Component: GridFocusDemo,
};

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

import React, { useState, useSyncExternalStore, type ClipboardEvent as ReactClipboardEvent } from 'react';
import {
  SDK_DEMO_CELLS,
  SDK_DEMO_CELLS_COLS,
  SDK_DEMO_CELLS_COPIED,
  SDK_DEMO_CELLS_GRID,
  SDK_DEMO_CELLS_NONE,
  SDK_DEMO_CELLS_PASTED,
  SDK_DEMO_LASSO,
  SDK_DEMO_LASSO_ROTATED,
  SDK_DEMO_LASSO_SHAPES,
  SDK_DEMO_LASSO_SURFACE,
  SDK_DEMO_SELECTION_AGENTS,
  SDK_DEMO_SELECTION_CLEAR,
  SDK_DEMO_SELECTION_COL_NAME,
  SDK_DEMO_SELECTION_COL_OWNER,
  SDK_DEMO_SELECTION_FILTER,
  SDK_DEMO_SELECTION_LOCKED,
  SDK_DEMO_SELECTION_PAUSE,
  SDK_DEMO_SELECTION_SELECT_ALL,
  SDK_DEMO_SELECTION_TABLE,
  SDK_DEMO_SELECTION_TABLE_NAME,
  SDK_DEMO_SELECTION_TITLE,
  sdkDemoCellsRange,
  sdkDemoLassoPicked,
  sdkDemoSelectionHidden,
  sdkDemoSelectionPaused,
  sdkDemoSelectRow,
  sdkSelectionCount,
} from '../../../copy/sdkSelection.ts';
import { SDK_GALLERY_RTL } from '../../../copy/sdk.ts';
import { Button } from '../../../ui/foundation/Button.tsx';
import { createStore } from '../../core/kernel/store.ts';
import { createCellRange, type CellRange, type GridCell } from '../../core/selection/cellRange.ts';
import { createLasso, polygonTouchesRect, rectsTouch, type LassoDraft, type LassoItem, type LassoRect } from '../../core/selection/lasso.ts';
import { ACC_TABLE_SELECTION } from '../../core/selection/selection.ts';
import { styleObject } from '../../react/reactProps.ts';
import { useDestroyOnUnmount } from '../../react/useDestroyOnUnmount.ts';
import { useSelection } from '../../react/useSelection.ts';
import { Table, type TablePatternColumn } from '../../patterns/table/Table.tsx';
import type { SdkDemo } from '../registry.ts';

const SUBTITLE = 'body-medium-emphasized text-ui-on-surface';
const NOTE = 'body-small text-ui-on-surface-variant';
const TOGGLE =
  'h-8 self-start rounded-full border border-ui-on-surface-low px-3 body-small text-ui-on-surface-variant transition-colors duration-150 hover:bg-ui-state-hover aria-pressed:bg-ui-surface-dim aria-pressed:text-ui-on-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface';

// ── Rows with a bulk band: ACC's table selection on useSelection ──────────────────────────────────────

type AgentKey = keyof typeof SDK_DEMO_SELECTION_AGENTS;
const AGENT_KEYS = Object.keys(SDK_DEMO_SELECTION_AGENTS) as AgentKey[];
const LOCKED: AgentKey = 'search';

type AgentRow = { key: AgentKey; name: string; owner: string };
const AGENT_ROWS: readonly AgentRow[] = AGENT_KEYS.map((key) => ({
  key,
  name: SDK_DEMO_SELECTION_AGENTS[key].name,
  owner: key === LOCKED ? SDK_DEMO_SELECTION_LOCKED : SDK_DEMO_SELECTION_AGENTS[key].owner,
}));
const agentKey = (row: AgentRow) => row.key;
const AGENT_COLUMNS: TablePatternColumn<AgentRow>[] = [
  { key: 'name', label: SDK_DEMO_SELECTION_COL_NAME, value: (r) => r.name, cell: (r) => r.name },
  { key: 'owner', label: SDK_DEMO_SELECTION_COL_OWNER, value: (r) => r.owner, cell: (r) => r.owner },
];

/**
 * On the table owner (`patterns/table`): a box per row and no select-all box in the header (lead default, review
 * wave4-xfamily XJ-12); Control or Command+A on the wrapper, and a labeled Select all in the selection row.
 */
const TableSection: React.FC = () => {
  const [hidePaused, setHidePaused] = useState(false);
  const [status, setStatus] = useState('');
  const shown = AGENT_ROWS.filter((row) => !(hidePaused && SDK_DEMO_SELECTION_AGENTS[row.key].paused));
  const rows = useSelection({ ...ACC_TABLE_SELECTION, order: shown.map(agentKey), selectable: (key) => key !== LOCKED });
  const hidden = rows.selection.hiddenCount(shown.map(agentKey));

  return (
    <div className="flex flex-col gap-3">
      <h4 className={SUBTITLE}>{SDK_DEMO_SELECTION_TABLE}</h4>
      <button type="button" className={TOGGLE} aria-pressed={hidePaused} onClick={() => setHidePaused((on) => !on)}>
        {SDK_DEMO_SELECTION_FILTER}
      </button>
      <div onKeyDown={rows.onKeyDown} data-sdk-part="selection-demo-table" className="flex max-w-xl flex-col">
        <Table
          id="sdk-selection-demo"
          label={SDK_DEMO_SELECTION_TABLE_NAME}
          columns={AGENT_COLUMNS}
          rows={shown}
          measureRows={AGENT_ROWS}
          rowKey={agentKey}
          resize={false}
          selection={{
            rows,
            label: (r) => sdkDemoSelectRow(r.name),
            countLabel: sdkSelectionCount,
            clearLabel: SDK_DEMO_SELECTION_CLEAR,
            actions: (
              <>
                {hidden > 0 ? <span className={NOTE}>{sdkDemoSelectionHidden(hidden)}</span> : null}
                <Button
                  id="sdk-selection-demo-all"
                  type="button"
                  variant="on-surface"
                  size="ui-small"
                  onClick={(e) => rows.selection.selectAll({ reason: 'select-all', event: e.nativeEvent })}
                >
                  {SDK_DEMO_SELECTION_SELECT_ALL}
                </Button>
                <Button
                  id="sdk-selection-demo-pause"
                  type="button"
                  variant="on-surface"
                  size="ui-small"
                  onClick={() => {
                    setStatus(sdkDemoSelectionPaused(rows.count));
                    rows.clear();
                  }}
                >
                  {SDK_DEMO_SELECTION_PAUSE}
                </Button>
              </>
            ),
          }}
        />
      </div>
      <p role="status" className={NOTE}>
        {status}
      </p>
    </div>
  );
};

// ── Rectangle selection ───────────────────────────────────────────────────────────────────────────────

type LassoState = { selected: string[]; draft: LassoDraft | null };
const SHAPE_W = 88;
const SHAPE_H = 40;
const shapeSpot = (index: number) => ({ left: 16 + (index % 4) * 104, top: 24 + Math.floor(index / 4) * 88 });
const TILE =
  'absolute flex items-center justify-center rounded-small border border-ui-on-surface-low bg-ui-surface-bright body-small text-ui-on-surface transition-colors duration-150 hover:bg-ui-state-hover aria-pressed:border-ui-on-surface aria-pressed:bg-ui-accent-container focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface data-[lassoed]:border-ui-on-surface';

/** The rotated tile's real outline: a 45° square fills its box as a diamond. */
const diamondOf = (rect: LassoRect) => {
  const cx = (rect.left + rect.right) / 2;
  const cy = (rect.top + rect.bottom) / 2;
  return [
    { x: cx, y: rect.top },
    { x: rect.right, y: cy },
    { x: cx, y: rect.bottom },
    { x: rect.left, y: cy },
  ];
};

function createLassoKit() {
  const store = createStore<LassoState>({ selected: [], draft: null });
  const destroyers: (() => void)[] = [];
  const tiles = new Map<string, HTMLElement>();
  const lasso = createLasso<LassoState>(
    { store, onDestroy: (fn) => destroyers.push(fn) },
    {
      draft: 'draft',
      items: () => [...tiles].map(([key, el]) => ({ key, el })),
      selected: () => store.get().selected,
      set: (keys) => {
        store.set({ selected: keys });
        return true;
      },
      hit: (item: LassoItem, rect: LassoRect) => (item.key === SDK_DEMO_LASSO_ROTATED ? polygonTouchesRect(diamondOf(item.rect), rect) : rectsTouch(item.rect, rect)),
    },
  );
  const refs = new Map<string, (el: HTMLElement | null) => void>();
  return {
    store,
    lasso,
    refFor(key: string) {
      let ref = refs.get(key);
      if (!ref) {
        ref = (el) => {
          if (el) tiles.set(key, el);
          else tiles.delete(key);
        };
        refs.set(key, ref);
      }
      return ref;
    },
    toggle(key: string) {
      const { selected } = store.get();
      store.set({ selected: selected.includes(key) ? selected.filter((k) => k !== key) : [...selected, key] });
    },
    destroy: () => destroyers.splice(0).forEach((fn) => fn()),
  };
}

const LassoSection: React.FC = () => {
  const [kit] = useState(createLassoKit);
  useDestroyOnUnmount(kit.destroy);
  const state = useSyncExternalStore(kit.store.subscribe, kit.store.get, kit.store.get);

  return (
    <div className="flex flex-col gap-3">
      <h4 className={SUBTITLE}>{SDK_DEMO_LASSO}</h4>
      <div
        role="group"
        aria-label={SDK_DEMO_LASSO_SURFACE}
        data-sdk-part="selection-demo-lasso"
        className="relative h-[200px] w-[440px] max-w-full touch-pan-y select-none overflow-auto rounded-medium border border-ui-on-surface-low bg-ui-surface"
        onPointerDown={(event) => {
          if (event.target === event.currentTarget) kit.lasso.pointerdown(event.nativeEvent, event.currentTarget);
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget && state.selected.length) kit.store.set({ selected: [] });
        }}
      >
        {SDK_DEMO_LASSO_SHAPES.map((name, index) => {
          const spot = shapeSpot(index);
          const rotated = name === SDK_DEMO_LASSO_ROTATED;
          return (
            <button
              key={name}
              ref={kit.refFor(name)}
              type="button"
              aria-pressed={state.selected.includes(name)}
              data-lassoed={kit.lasso.touches(state, name) ? '' : undefined}
              className={TILE}
              style={{ left: spot.left, top: spot.top, width: rotated ? SHAPE_H : SHAPE_W, height: SHAPE_H, transform: rotated ? 'rotate(45deg)' : undefined }}
              onClick={() => kit.toggle(name)}
            >
              <span className={rotated ? '-rotate-45' : undefined}>{rotated ? name.slice(0, 1) : name}</span>
            </button>
          );
        })}
        <div aria-hidden="true" className="rounded-small border border-ui-on-surface-variant bg-ui-state-hover" style={styleObject(kit.lasso.style(state))} />
      </div>
      <p className={NOTE} aria-live="polite">
        {sdkDemoLassoPicked(state.selected.length)}
      </p>
    </div>
  );
};

// ── Cell ranges ───────────────────────────────────────────────────────────────────────────────────────

type GridState = { range: CellRange | null; active: GridCell | null };
const ROW_KEYS = AGENT_KEYS.slice(0, 4);
const COLS = SDK_DEMO_CELLS_COLS.length;
const startValues = () => ROW_KEYS.map((_, r) => SDK_DEMO_CELLS_COLS.map((_, c) => String(((r + 2) * (c + 3) * 7) % 90)));

function createCellKit() {
  const store = createStore<GridState>({ range: null, active: null });
  const destroyers: (() => void)[] = [];
  const range = createCellRange<GridState>(
    { store, onDestroy: (fn) => destroyers.push(fn) },
    { key: 'range', active: 'active', rows: () => ROW_KEYS.length, cols: () => COLS },
  );
  const refs = new Map<string, (el: HTMLElement | null) => (() => void) | void>();
  return {
    store,
    range,
    refFor(cell: GridCell) {
      const name = `${cell.row}:${cell.col}`;
      let ref = refs.get(name);
      if (!ref) {
        ref = (el) => (el ? range.bind(el, cell) : undefined);
        refs.set(name, ref);
      }
      return ref;
    },
    destroy: () => destroyers.splice(0).forEach((fn) => fn()),
  };
}

const CELL =
  'relative flex h-9 min-w-[72px] items-center justify-end px-2 body-medium tabular-nums text-ui-on-surface outline-none data-[selected]:bg-ui-accent-container data-[active]:shadow-[inset_0_0_0_2px_var(--sys-color-on-surface)]';
const HANDLE = 'absolute -bottom-1 -end-1 z-[1] size-3 touch-none rounded-full border-2 border-ui-surface-bright bg-ui-on-surface';

const CellSection: React.FC = () => {
  const [kit] = useState(createCellKit);
  useDestroyOnUnmount(kit.destroy);
  const state = useSyncExternalStore(kit.store.subscribe, kit.store.get, kit.store.get);
  const [values, setValues] = useState(startValues);
  const [note, setNote] = useState('');
  const [rtl, setRtl] = useState(false);
  const { range } = kit;
  const bounds = state.range ? range.bounds(state) : null;
  const handle = state.range ? range.handleCell(state) : null;

  const onCopy = (event: ReactClipboardEvent) => {
    if (!bounds) return;
    event.preventDefault();
    event.clipboardData.setData('text/plain', range.text(state, ({ row, col }) => values[row]?.[col] ?? ''));
    setNote(SDK_DEMO_CELLS_COPIED);
  };
  const onPaste = (event: ReactClipboardEvent) => {
    const pasted = range.paste(state, event.clipboardData.getData('text/plain'));
    if (!pasted.length) return;
    event.preventDefault();
    setValues((rows) => {
      const next = rows.map((row) => [...row]);
      for (const { cell, value } of pasted) if (next[cell.row]) (next[cell.row] as string[])[cell.col] = value;
      return next;
    });
    setNote(SDK_DEMO_CELLS_PASTED);
  };

  return (
    <div className="flex flex-col gap-3">
      <h4 className={SUBTITLE}>{SDK_DEMO_CELLS}</h4>
      <button type="button" className={TOGGLE} aria-pressed={rtl} onClick={() => setRtl((on) => !on)}>
        {SDK_GALLERY_RTL}
      </button>
      <div
        role="grid"
        aria-label={SDK_DEMO_CELLS_GRID}
        aria-multiselectable="true"
        dir={rtl ? 'rtl' : 'ltr'}
        data-sdk-part="selection-demo-grid"
        className="flex select-none flex-col self-start"
        onCopy={onCopy}
        onPaste={onPaste}
      >
        <div role="row" className="flex h-9 items-center body-small text-ui-on-surface">
          <span role="columnheader" className="w-36 px-2 text-start">
            {SDK_DEMO_SELECTION_COL_NAME}
          </span>
          {SDK_DEMO_CELLS_COLS.map((label) => (
            <span key={label} role="columnheader" className="min-w-[72px] px-2 text-end">
              {label}
            </span>
          ))}
        </div>
        {ROW_KEYS.map((key, row) => (
          <div key={key} role="row" className="flex items-center">
            <span role="rowheader" className="w-36 px-2 body-medium text-ui-on-surface">
              {SDK_DEMO_SELECTION_AGENTS[key].name}
            </span>
            {SDK_DEMO_CELLS_COLS.map((label, col) => {
              const cell = { row, col };
              const attrs = range.cellAttrs(state, cell);
              const carriesHandle = handle?.row === row && handle.col === col;
              return (
                <div
                  key={label}
                  role="gridcell"
                  ref={kit.refFor(cell)}
                  tabIndex={range.tabIndex(state, cell)}
                  aria-selected={attrs['aria-selected'] as 'true' | 'false'}
                  data-selected={attrs['data-selected'] as string | undefined}
                  data-active={attrs['data-active'] as string | undefined}
                  data-range-edge={attrs['data-range-edge'] as string | undefined}
                  className={CELL}
                  onKeyDown={(event) => range.keydown(event.nativeEvent)}
                  onPointerDown={(event) => range.pointerdown(event.nativeEvent, cell)}
                >
                  {values[row]?.[col]}
                  {carriesHandle ? <span aria-hidden="true" className={HANDLE} onPointerDown={(event) => range.handlePointerdown(event.nativeEvent)} /> : null}
                </div>
              );
            })}
          </div>
        ))}
      </div>
      <p className={NOTE}>{bounds ? sdkDemoCellsRange(bounds.bottom - bounds.top + 1, bounds.right - bounds.left + 1) : SDK_DEMO_CELLS_NONE}</p>
      <p role="status" className={NOTE}>
        {note}
      </p>
    </div>
  );
};

/**
 * Three selection behaviors: ACC's checkbox table with the bulk band (useSelection with ACC_TABLE_SELECTION, Shift
 * ranges, header checkbox, Escape, a locked row, picks hidden by a filter), rectangle selection with a rotated
 * shape hit by its outline, and a spreadsheet range with keys, drag, handle, copy and paste.
 */
const SelectionDemo: React.FC = () => (
  <div className="flex flex-col gap-8" data-sdk-part="selection-demo">
    <TableSection />
    <LassoSection />
    <CellSection />
  </div>
);

export const demo: SdkDemo = {
  id: 'selection',
  kind: 'behavior',
  family: 'selection',
  title: SDK_DEMO_SELECTION_TITLE,
  helpers: ['createSelection', 'useSelection', 'createLasso', 'createCellRange', 'byCellRange', 'cellsToText', 'textToCells'],
  Component: SelectionDemo,
};

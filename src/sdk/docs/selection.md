# Selection (`core/selection/`)

Choose items, select a rectangle of shapes, or select a block of grid cells. Import from
`core/selection/index.ts` (and `react/useSelection.ts`); both are also exported from `src/sdk/index.ts`.

| Task | Use |
| :--- | :--- |
| A listbox, tree, card grid or table checkbox column picks keys | `createSelection` (in a primitive) or `useSelection` (a hook) |
| ACC's table selection: checkbox column, bulk band, a labeled Select all in the band (no select-all box) | the table pattern's `selection` prop (`patterns-table.md`), over `useSelection({ ...ACC_TABLE_SELECTION, order })` and the kit `SelectionRow` |
| Drag a rectangle on a canvas to select what it touches | `createLasso` |
| A spreadsheet-like block of cells, copy and paste | `createCellRange`, `cellsToText`, `textToCells` |
| Re-render only the cells a range change reaches | `byCellRange` |

## `createSelection(context, options)`

The selected keys live in one state key as a `SelectionValue`: the keys in pick order (`string[]`), or
`{ all: true, except }` after a virtual Select all. Changes go through the kernel's `createChange`, so
`on<Key>Change`, `details.cancel()` and controlled values work with no extra wiring.

```ts
const selection = createSelection(context, {
  key: 'value',                                   // state key, start it at []
  order: () => roving.items().map((i) => i.key),  // what ranges and Select all reach, in order
  multiple: () => true,
  selectable: (key) => !locked.has(key),          // disabled items: never chosen, toggled or ranged
});
// item press:      selection.press(key, event, { from: state.focused })  // Shift extends, Ctrl/Command toggles
// container keys:  selection.keydown(event)                              // Escape clears, Ctrl/Command+A all
// arrows w/o select: selection.setAnchor(move.key)
// item attrs:      selection.itemAttrs(state, key)                       // aria-selected, data-selected
```

- `choose`, `toggle`, `extend(key, { from, additive })`, `toggleAll`, `selectAll`, `setAll(keys, on)`, `clear`,
  `prune(universe)`, `allState(keys)` (true, false or `mixed`), `hiddenCount(visible)`, `firstSelected()`,
  `count()`, `selectedKeys()`, `anchor()`, `setAnchor()`.
- Shift ranges follow file-manager rules: a new range replaces the last range and keeps the base selected when the
  anchor was set. `additive: false` selects only the range.
- `press` reads modifiers: `pressMode: 'replace'` (a listbox: plain chooses, Ctrl or Command toggles) or `'toggle'`
  (a checkbox column: every press toggles). Shift extends in both.
- `disabled: () => running` refuses every change, Escape included, while a bulk action runs.
- `announce: true` reads the size out after a person's change ("3 selected", "Selection cleared"); programmatic and
  agent changes stay silent. Copy: `src/copy/sdkSelection.ts`, override with `messages`.
- A custom `set: (value, init) => change('value', value, init)` works too, for a primitive with its own change.

### ACC table selection (SelectionRow, bulk actions, select all by keys)

ACC's eval tables (`SelectionRow`, `useEvalSelection`) and the fleet bulk bar (`FleetBulk`) are one model. A table has
no select-all box in its header. When a screen needs a visible way to select every row, put a labeled
"Select all" button in the selection row (`selection.actions`) that calls `rows.selection.selectAll({ reason: 'select-all', event })`; Control or
Command+A is its shortcut, through `rows.onKeyDown` on the table's wrapper. A keyboard shortcut alone leaves a pointer
user no way to do it. In a new table pass `selection` to the table pattern instead of wiring this by hand: its page
has the example, which compiles (`patterns-table.md`, "Row selection"). Under the table pattern, `order` is replaced by
the drawn order (`setShownOrder`); never call it yourself. The wiring under it, for a hand-built kit table:

```tsx
const rows = useSelection({ ...ACC_TABLE_SELECTION, order: shownIds, selectable: isPickable, disabled: running });

<div onKeyDown={rows.onKeyDown}>                    {/* Escape clears, Ctrl or Command+A selects all shown */}
  {shown.map((r) => <Checkbox key={r.id} size="s" aria-label={fill(ADK_EVAL_SELECT_ROW, r)} {...rows.checkboxProps(r.id)} />)}
  <SelectionRow id="runs-bulk" count={rows.count} label={sdkSelectionCount(rows.count)} clearLabel={CLEAR} onClear={() => rows.clear()}>
    {rows.selection.hiddenCount(shownIds) > 0 && <span>{accBulkHidden(rows.selection.hiddenCount(shownIds))}</span>}
    <Button onClick={runBulk}>{ACTION}</Button>
  </SelectionRow>
</div>
```

| ACC behavior (kit file) | How |
| :--- | :--- |
| `toggle(id)`, `setAll(ids, on)`, `clear()` (`EvalBits.tsx` `useEvalSelection`) | `checkboxProps(id)`, `selection.setAll(ids, on, init)`, `clear()` |
| Row checkbox never opens the row (`runsShared.tsx` `RowCheckbox`) | Stays in the cell's `stopPropagation`; the press reaches `checkboxProps.onClick` first |
| Band shows while `count > 0`, 48px, 150ms words fade (`SelectionRow.tsx`) | `count={rows.count}`; the band's look and motion stay in the kit (table pattern) |
| A ✕ pressed from the keys focuses the first checked box in a frame (`SelectionRow.tsx`) | `SelectionRow` already does it; without it, `rows.clear(event, (id) => boxOf(id))` does the same |
| Header checkbox over shown rows, `indeterminate` when some: the fleet bulk bar's one exception (`FleetBulk.tsx`, `FleetMatrix.tsx`); never in a table header | `headerCheckboxProps(shownIds)`; picks hidden by a filter stay picked |
| "N hidden by filters" (`FleetBulk.tsx`) | `selection.hiddenCount(shownIds)` |
| A pick whose row left the data counts for nothing (`FleetBulk.tsx`) | `selection.prune(pickableIds)`: never announced, keeps the anchor |
| Escape clears unless running, handled, or empty (`FleetBulk.tsx`, `FleetMatrix.tsx`) | `onKeyDown` + `disabled: running`; a handled (`defaultPrevented`) or IME key is ignored |
| Every control off while running (`FleetBulk.tsx`) | `disabled: running` makes `checkboxProps` and the header disabled |
| Gaps closed: Shift range, Ctrl+A, a live count | `ACC_TABLE_SELECTION` (`pressMode: 'toggle'`, `announce: true`) |

### Virtual Select all

`selectAll: 'virtual'` with `total: () => rowCount` writes `{ all: true, except: [] }` instead of 100,000 keys.
Unchecking a row adds it to `except`; `count()` is `total - except.length`; `isSelected` and `allState` read it.
Send the server `{ all, except }` for a bulk action. `selectionIncludes` and `selectionCount` read either form.
Ctrl+A (or `toggleAll`) a second time clears the whole set, loaded rows or not; the header checkbox
(`setAll(visible, false)`) still turns off only the rows it shows.

## `createLasso(context, options)`

```ts
const lasso = createLasso(context, {
  draft: 'lasso',                        // state key for the rectangle, start it at null, list it in `live`
  part: 'shape',                         // or items: () => [{ key, el }]
  selected: () => store.get().value,
  set: (keys, init) => change('value', keys, init),
});
// surface pointerdown: if (event.target === el) lasso.pointerdown(event, el)
// rectangle part: style: lasso.style(state)       item part: data-lassoed: lasso.touches(state, key)
```

- Starts after ACC's 6px slop (`SELECTION_DRAG_SLOP`); selects once, on release, with reason `lasso`, then reads the
  count out. A plain drag replaces, Shift adds, Ctrl or Command toggles. Escape lets go and eats the release's click.
- The pointer is followed by `followPointer`, a thin layer over the drag family's `bindDrag`: a running lasso counts
  for `isDragging()`, so Escape cancels the lasso and a dialog around it stays open; the window losing focus or the
  tab hiding cancels it; the press is marked for `isDragPress`. Moves still reach the rectangle as they arrive.
- `hit: (item, rect) => polygonTouchesRect(points, rect)` selects a rotated card or an SVG path by its outline.
- Near the scroller's edge (default the surface) it scrolls up to 16px per 60 Hz frame at the edge, easing to 0 at
  48px (`SELECTION_AUTO_SCROLL`, ACC's `HomeGroupStack` ramp), through `createAutoScroll`: time-based, so a 120 Hz
  screen scrolls no faster. The rectangle keeps growing. Reduced motion: half speed.
- Mouse and pen draw at once; a pen's eraser and other buttons never draw. Touch draws after a 300ms hold
  (`SELECTION_LONG_PRESS_MS`, the drag family's `TOUCH_HOLD_MS`; ACC had no value of its own); a move before that is
  a scroll. Coordinates are physical, so RTL needs nothing.
- Feedback cues: `trigger` (drawing starts), `nudge` (the hit count changes), `rest` (selected), `cancel`.
- Always give items a keyboard path too (the demo's tiles toggle with Enter and Space).

## `createCellRange(context, options)`

```ts
const range = createCellRange(context, {
  key: 'range', active: 'active',        // CellRange | null, and the active cell (optional) when no grid is passed
  rows: () => data.length, cols: () => columns.length,
  // grid: createGridFocus(...)           // optional: a grid focus behavior keeps the active cell instead
});
// cell: tabindex range.tabIndex(state, cell), ...range.cellAttrs(state, cell), bind: range.bind(el, cell)
// cell keydown: range.keydown(event)     cell pointerdown: range.pointerdown(event, cell)
// handle on range.handleCell(state): pointerdown range.handlePointerdown(event)
// copy: range.text(state, read)          paste: range.paste(state, text) -> [{ cell, value }]
```

- Keys: Shift+arrows grow from the active cell (Ctrl or Command to the edge), Shift+Home/End, Shift+Space rows,
  Ctrl+Space columns, Ctrl or Command+A all, Escape back to the active cell. Plain arrows, Home, End, Ctrl+Home,
  Ctrl+End, Page Up and Page Down move the active cell and drop the range. Left and Right swap in RTL.
- One owner of the active cell: without `grid`, the range runs its own `createGridFocus` (in the `active` key, else
  inside), so a move to an unrendered cell goes through `reveal` and focuses the cell once it renders, F2 enters a
  cell and Escape returns, and Ctrl+arrows are left to the page, exactly as with a grid you pass.
- A press makes the cell active; a drag paints, auto-scrolling near the scroller's edges; Shift+click stretches.
  Escape during a drag drops the painted range (a handle drag puts the old range back).
- Touch: a tap makes a cell active, a 300ms hold starts a range, the range's handle extends it. A paint runs on
  `bindDrag` like the lasso: Escape inside a dialog cancels the paint, not the dialog.
- Keys typed into an editor inside a cell are left alone. IME composition is ignored. `disabled` refuses ranges
  while focus still moves. After a key change it reads "2 rows by 3 columns selected" (`cellRangeMessage`).
- `cellAttrs` gives `aria-selected`, `data-selected`, `data-active` and `data-range-edge` (`"top left"`).

## `byCellRange`, `cellsToText`, `textToCells`

- `byCellRange.changed(previous, next, window?)` returns the `"row:col"` names a change reaches: cells that joined
  or left, and cells on any side that moved. `window` clips to the rendered rows, so Select all over 100,000 rows
  touches only the cells on screen. Memoize cells on it.
- `cellsToText(rows)` writes tab-separated text, quoting values with tabs, line breaks or quotes, so
  `textToCells(cellsToText(rows))` returns the same rows. `textToCells` reads LF, CRLF and CR, and drops the one
  trailing line end a copied range carries.

## Edge cases covered

Controlled and uncontrolled values; a controlled value handed back reordered keeps the anchor; a refused change moves
no anchor; a filtered-out anchor is kept and used again once its row shows; a pick of the only selected item reports
reason `same`; Shift ranges across group boundaries; disabled items; IME and handled keys; RTL; pointer,
touch, pen and keyboard paths; cleanup (no listener or timer after destroy, even mid-gesture).

## Checks

- Tests: `core/selection/__tests__/` (`selection.test.ts`, `cells.test.ts`, `gestures.test.tsx`,
  `useSelection.test.tsx`, `demo.test.tsx`).
- `checkPattern(grid, 'grid')` passes on the demo's cell grid (the grid focus checks own the grid rule set).
- Demo: `#/tune/sdk`, section `selection`.

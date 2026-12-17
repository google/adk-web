# Focus (`core/focus/`)

## `createRovingFocus(context, options)`

One Tab stop for a group, moved by the arrow keys, Home and End. Use it for toolbars, menus, listboxes, tabs,
radio groups and card grids read as a list.

```ts
const roving = createRovingFocus(context, {
  key: 'focused',                          // state key holding the stop; start it at null
  orientation: () => 'vertical',           // 'horizontal' | 'both'
  loop: () => true,
  typeahead: true,                         // or { timeout, label: (key) => string } for unrendered items
  disabled: (item) => !!item.props?.disabled,
});
// item part: attrs tabindex: roving.tabIndex(state, item); bind: (el, item) => roving.bind(el, item)
// container keydown: const move = roving.keydown(event, event.target as HTMLElement)
```

- `keydown` returns `{ key, from, shift, reason }` or undefined; the caller decides (select, nothing, open).
- Horizontal arrows swap right to left (nearest `dir`, then computed `direction`).
- Disabled items take focus (the APG default for menus and listboxes) unless `skipDisabled: () => true`.
- `remember: false` (tabs): the focused item holds the stop while focus is in the group, and the stop goes back to
  the `preferred` item when focus leaves. The default keeps the last focused one. `remember` may be a function.
- Options are read where they are used, so getters apply a change after creation: `typeahead` (and its `label`,
  `timeout`), `claims`, `move`, `order` and `recovery` (`recovery.watch` is read once). `useRovingFocus` passes the
  latest render's options this way.
- Before any item binds, `tabIndex` claims the first eligible item of each render pass; a pass that lost the claimed
  item claims anew, so the group never has zero Tab stops. Once items bind, the stop settles on the `preferred` item,
  in the mounting commit before the browser paints. The first pass cannot see items that render later, so for a
  first render that must already name the preferred item (server rendering, a test that reads the DOM before effects
  run), pass `claims: (state, item) => item.key === selectedKey`.
- `useGridFocus` and `createGridFocus`: a secondary-button or prevented press does not move the active cell, and
  Ctrl or Cmd with Page Up or Page Down is left to the browser (it switches tabs).
- Virtual lists: `order: () => allKeys` and `reveal: (key) => scrollToKey(key)`. A move to an unrendered key takes
  the stop at once and focuses the item when it binds, if focus is still where the press left it.
- Removal runs on `createFocusRecovery`: focus follows the same key if it renders again by the next task, else moves
  to the item now at its place (the next one), else the one before, else `recovery.container`. It never takes focus
  from an element that took it meanwhile, nor from a key move still on its way. Options:
  `recovery: { container, watch, onRecover }`.
- `recover(fromIndex)`: for a group that learns of a removal only after focus fell to the page (a DOM-scanned menu),
  focuses the item now at that index (clamped to the last). Returns false and does nothing while focus is held.
- Alt chords: ignored by default. `altChords: () => true` hands Alt+key to your `move` (Alt+ArrowDown to open a row's
  menu); the built-in arrows and typeahead still ignore them.
- IME composition and handled (`defaultPrevented`) keys are ignored.
- React without a primitive: `useRovingFocus({ orientation, loop, typeahead, onMove })` and
  `itemProps(key, { disabled, preferred })`.

## `createTypeahead({ timeout })`

`search(char, labels, current)` returns the index to focus or -1. Repeating a letter steps through the labels that
start with it, unless one starts with the repeated letters ("ll" finds "Llama"). Space continues a query and
otherwise is left to activate. Helpers: `isTypeaheadKey(event)` (IME-safe), `labelOf(el)` (skips `aria-hidden`
text), `foldLabel(text)`.

- Folding is the text family's (`foldText`): case, accents, width and special letters, so "lodz" finds "Łódź" and
  "strasse" finds "Straße". Listbox filters share it.
- One character means one grapheme: an astral emoji, a flag or a decomposed letter starts a search.
- A combining sequence typed as two key events searches as one character: a key that is only a combining mark (an
  accent, a vowel sign) joins the character before it. A lone mark starts nothing.
- `timeout` is a number or a function read at each key. Default `TYPEAHEAD_TIMEOUT` (500 ms);
  `TYPEAHEAD_LONG_TIMEOUT` (1000 ms) suits slow typists and screen reader users. `useRovingFocus` passes it through
  `typeahead: { timeout }`.

### Kit consumers of `useRovingFocus`

These kit owners run on the hook; copy their wiring before you write a new one-Tab-stop group:
`ui/shared/SegmentedSwitch.tsx` (radio group), `platform/shared/SubTabs.tsx` (tabs, automatic activation),
`ui/actions/ActionBar.tsx` (toolbar), `ui/navigation-rail/NavRail.tsx` with `NavRailListItem.tsx` (vertical rows,
navigation semantics kept; the rail uses the hook for its arrows only: every shown, enabled row stays its
own Tab stop, configurable default), `ui/foundation/chips/ChipGroup.tsx` (toolbar). The kit tabs in
`ui/shared/canvas/TabStrip.tsx` bind it through `useTabRoving`. An item behind a ref forwarder such as
the kit Tooltip works: the hook tears its binding down when the ref is called with null.

## Checks

`checkPattern(root, 'menu')` covers a roving menu; listbox, toolbar, tabs and radio group rule sets are not built yet.

## `createGridFocus(context, options)`

One Tab stop for a grid of cells, moved by row and column (APG grid). Use it for data grids, a map of squares, a seat
picker or a calendar month. A one-dimensional list stays on `createRovingFocus`.

```ts
const grid = createGridFocus(context, {
  key: 'active',                         // state key holding the active GridCell; start it at null
  rows: () => rows.length,
  cols: () => 6,
  pageSize: () => 10,                    // Page Up and Page Down
  disabled: (cell) => paused(cell),      // skipped unless skipDisabled: () => false
  reveal: (cell) => virtualizer.scrollToIndex(cell.row),
  onMove: (cell, details) => {},         // from, reason, shift, source; details.cancel() refuses the move
});
// cell part: attrs tabindex: grid.tabIndex(state, cell), data-active: grid.isActive(state, cell)
// bind: (el, part) => grid.bind(el, () => part.props)   (a getter, so a keyed cell that moves is found)
// keydown: grid.keydown(event, el); pointerdown: grid.pointerdown(event, cell)
```

- Arrows move one cell (Left and Right swap in right-to-left text); Home and End go to the row's ends; Control or
  Meta with them go to the grid's first and last cells, found row by row, so a disabled first column is fine.
- Page Up and Page Down move `pageSize` rows in the same column, clamped, past cells that can't take focus.
- `exists` marks cells that aren't there (a ragged last row); they never take focus, even with `skipDisabled` off.
- `wrap: () => 'flow'` sends Left and Right on across rows; `homeEnd: () => 'grid'` sends Home and End to the corners.
  `ACC_FLEET_MAP_GRID` sets both, the fleet map's keys. `flatGrid(count, cols)` gives `rows`, `cols` and `exists` for a
  flat list wrapped into columns; `cellOfIndex` and `indexOfCell` convert.
- Before the grid is entered, the first cell that can take focus has the stop, in server markup too.
- Virtual rows: a move to an unrendered cell calls `reveal`, takes the stop at once and focuses the cell when it binds,
  unless the person moved focus first.
- A rendered cell scrolls into view at the nearest edge, smoothly unless motion is reduced (`feedback.reducedMotion`,
  else the media query); `scroll: false` turns it off.
- Keys from a field, a select, `contenteditable`, a slider or a nested composite inside a cell stay with it (mark any
  other control with `data-sdk-own-keys`). Escape there returns focus to the cell; F2 on a cell enters it. This
  replaces the `onKeyDown={(e) => e.stopPropagation()}` wrappers rows use today.
- When the focused cell leaves (a deleted row), focus goes to the cell now at its place, else the nearest one, with
  reason `recovery`. `check()` puts the active cell back in bounds after the grid shrinks.
- `skipKey(event)` leaves a key to a page shortcut. IME composition, Alt chords and handled keys are ignored.
- `controlled: () => true` reports and focuses but never writes the key; the app passes the cell back.
- `byCell` keys cells (`'2:3'`), parses keys, and `byCell.affects(previous, next, cell)` tells a memoized cell whether
  a move changes it, so a move re-renders two cells, not thousands.
- React without a primitive: `useGridFocus({ rows, cols, active?, defaultActive?, onActiveChange, ... })` returns
  `cellProps(cell, user?, id?)` (`tabIndex`, `onKeyDown`, `onPointerDown`, `data-active`, a stable ref). A `tabIndex`
  you pass wins.

Grid focus also follows the focused cell: when rows are added or removed above it, `check()` moves the active cell
to where the focused cell sits now (reason `recovery`), and focus on a control inside a cell moves the Tab stop to that
cell. A move to a cell that never renders stops blocking removal recovery after one second.

## `spatialMove(options)` and `nearestInDirection(from, candidates, direction)`

For boards, dashboards, rings and wrapped rows of unequal widths, where the next item in the page is not the one
on screen in the arrow's direction. `spatialMove` is a `move` for `createRovingFocus` or `useRovingFocus`.

```ts
const roving = useRovingFocus({ move: spatialMove() });
const next = nearestInDirection(fromRect, [{ key: 'b', rect }], 'right'); // or [1, 0]
```

- Ranking, best first: boxes whose side span overlaps the origin (the same row or column band), then boxes in a 45
  degree cone, then the rest; inside a rank, the edge gap plus twice the side distance, then alignment, then order.
  Edges, not centers, measure the gap, so a wide card beside a narrow one is its neighbor.
- Directions are physical: Left is left in right-to-left text too. Home and End use the order (`homeEnd: 'none'`
  leaves them). Alt, Ctrl and Meta chords and IME composition are left alone.
- An element the browser doesn't render (`display: none`) is skipped, not read as a box at the origin. `rect(el, key)`
  supplies positions for a zoomed canvas or unrendered items; return null to skip one.

## `createFocusRecovery(context, options)`

Keeps focus in a collection when the item holding it can't keep it: removed, disabled, `hidden`, inert or no longer
displayed.

```ts
const recovery = createFocusRecovery(context, { container: () => undoButton });
// item part: bind: (el, part) => recovery.bind(el, part)
```

- With no callback, focus goes to the next sibling, else the previous one, else the parent item, else `container`
  (given `tabindex="-1"` until it blurs). Bulk removals skip every sibling that left in the same change.
- It follows the same key when it renders again by the next task (a card moved to another column). `follow: false`
  keeps focus at the place instead, on the item that slides into it (a deferred item sent to the back of a queue).
- It lands on the same control in the new item (`data-sdk-part`, or `partOf`): Done of the next row, not the row.
- A control inside the item that turns disabled gives focus back to the item.
- It never takes focus back from something that took it meanwhile (a dialog the removal opened).
- `fallback(lost, nearest)` picks instead: an element, `undefined` for the default, `null` to leave focus alone.
  `lost.reason` is `removed`, `disabled`, `hidden` or `inert`. `canTake` limits which items may receive focus.
- `nearest(key)` returns the default pick for a bound key; `lostReason(el)` says why an element can't hold focus.

## `keepFocus(element, options)`

Puts focus on `element()` once it can take it: after a framework re-rendered the focused element elsewhere, or when
the element renders late. Returns a cancel.

```ts
keepFocus(() => elementById(`${id}-run`), ACC_KEEP_FOCUS_ARRIVAL); // up to 3000 ms, then the page heading
keepFocus(() => canvasTitle(), ACC_KEEP_FOCUS_SETTLE);            // for 1500 ms, focus that falls goes back
```

- It acts only while focus fell to the page, sits on a removed, disabled or inert element or an ancestor of the
  target, or hasn't moved since the call; a person who moves focus first wins (`onDone('moved')`).
- `within` (ms) watches for a late element; `fallback` runs when it never came; `hold` keeps restoring for the window.
- `elementById(id)` skips a copy of the id inside a leaving, inert or hidden view.
- Return after a dialog closes: ``keepFocus(() => elementById(`${id}-new`), { within: 500 })`` waits while the closing
  modal keeps the page inert (about the 30 frames ACC polls today) and focuses the button once it can; a dialog that
  returns focus elsewhere itself wins.
- `scroll: true` reveals the element, smoothly unless motion is reduced. No timer or observer outlives the call.

### Pointer vs. keyboard section removal (`resetFocusAfterRemoval` vs. `focusAfterRemoval`)

- **Keyboard removals and list/table rows (`focusAfterRemoval`, `src/sdk/patterns/toast/removeForUndo.ts`)**: moves focus
  to the neighbor control, restored item, or neighbor section title (`nextId ?? prevId`).
- **Pointer section deletion, staged-preview discard, and pointer Undo of an added section (`resetFocusAfterRemoval`,
  `src/platform/views/sectionDelete.tsx`)**: resets focus cleanly to `document.body` after React and any closing dialog
  or toast settle, so focus never drops into `AddSectionSlot`'s combobox text input or stays pinned on a sibling
  section (leaving focus alone if the person moved it intentionally or a new dialog opened).

## `createSkim(context, options)` and `useSkim(options)`: the chart skim

One active bucket on a chart. The plot is one focusable
image; the pointer puts the skim on the bucket under it, Left and Right step it, Home and End jump to the ends, Escape
clears it, and keyboard focus starts it on the latest bucket. The chart draws the marks (a 1px guideline in
`VIZ_INK.baseline`, a `VIZ_DOT_R` dot with a 2px ring in the card fill on each line) and the readout from `active`. Use it
for every chart with a hover readout; a chart in a card takes it through the chart card pattern
(`patterns-chart-card.md`).

```tsx
const skim = useSkim({ count: buckets.length });
<div role="img" aria-label={title} tabIndex={0} onKeyDown={skim.onKeyDown} onFocus={skim.onFocus} onBlur={skim.onBlur}
  onPointerMove={(e) => skim.point(skimBucketAt(e.clientX - e.currentTarget.getBoundingClientRect().left, { start: AXIS_W, step, count: buckets.length }), e)}
  onPointerLeave={skim.leave} />
// readout: skim.active === null ? takeaway : `${time(skim.active)} · ${value(skim.active)}`
```

- The first arrow press with nothing active lands on the latest bucket; each next press walks one bucket and holds at
  the ends. Time runs left to right in right-to-left text too, so Left always steps back.
- `defined: (i) => boolean` skips buckets with no value (a sparkline); `point(i)` takes the nearest defined bucket
  (`nearestSkimStop`). `skimBucketAt(offset, { start, step, count })` finds the bucket under the pointer.
- `orientation: 'both'` adds Up (forward) and Down (back), for a chart read as a group of marks (the Manager section
  charts, the experiments climb). `focusStart: 'none'` waits for the first key. `escape: false` leaves Escape to the page.
- Escape is not prevented, so a dialog around the chart still closes on a second press. Ctrl, Meta and Alt chords, IME
  composition and handled keys are left alone. `disabled` ignores every input.
- `onActiveChange(index, { reason, source })` hears each change once: a host that shows the readout in its own slot
  (a scorecard tile's detail line). Reasons: `pointer`, `step`, `home`, `end`, `focus`, `escape`, `leave`, `blur`.
- Owners on it: `MetricChartCard` (canvas), `VizSparkline`, the Manager section charts (`InventoryDeploymentsChart`,
  `IssuesSeverityChart`) and `ExperimentClimb`. A design guard test fails a
  chart file that handles the arrow keys or draws a hover guideline without it.

## Checks: toolbar, tabs, radio group, grid

`checkPattern(root, 'toolbar' | 'tabs' | 'radio-group' | 'grid', { run })`.

| Pattern | Rules |
| :--- | :--- |
| `toolbar` | `present`, `items`, `name` (when the page has two), `references`, `one-tab-stop`, `arrow-keys`, `wraps` (optional), `home-end` |
| `tabs` | `present`, `items`, `panels`, `stop-on-active`, `name`, `references`, `one-tab-stop`, `arrow-keys`, `wraps`, `home-end`, `activation` |
| `radio-group` | `present`, `items`, `stop-on-checked`, `name`, `references`, `one-tab-stop`, `arrow-keys`, `wraps`, `inline-arrows`, `arrows-check`, `space-checks` |
| `grid` | `present`, `name`, `structure`, `references`, `one-tab-stop`, `arrow-keys`, `home-end`, `control-home-end`, `selected-state`, `shift-arrow-extends` |

- ACC requires Home and End on every tab list and toolbar (APG lists them as optional); skip `tabs/home-end` with a
  reason in the test when a design says otherwise.
- Arrow rules skip a toolbar that holds a text field, and native radio inputs under jsdom (a browser moves them).
- `grid/selected-state`: a grid that selects marks every selectable row or cell with `aria-selected` true or false,
  and more than one selected needs `aria-multiselectable="true"`. `grid/shift-arrow-extends`: in a multi-select grid,
  Shift with an arrow selects both ends; focus may follow the range end or stay on its anchor.
- Every rule set adds `<pattern>/focus-kept`. Composite helpers for new rule sets are exported from
  `testing/patterns/toolbar.ts` (`compositeRules`, `findContainer`, `enter`, `returnTo`, `arrowsFor`).

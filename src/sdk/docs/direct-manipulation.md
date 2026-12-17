# Direct manipulation (`core/manipulation/`)

Change something by grabbing it: resize a pane by its edge, move nodes, pick a point on a surface, hold a button,
swipe a row aside, draw ranges on tracks, preview an option before choosing it. Every pointer gesture runs on
`bindDrag` (`core/drag/`), so a release, `pointercancel`, Escape, the window losing focus and a hidden tab all end it
the same way, and a drop never clicks what it lands on. Every gesture has a keyboard path. Announcements come from
`src/copy/sdkManipulation.ts` through a `messages` option.

| Need | Helper |
| :--- | :--- |
| A resize edge: a panel, the nav rail, the canvas gutter, a table column, a split view | `createResize` (React: `useResize`) |
| 12-track full-width sibling-adjusting card resize (right edge + 2D corner handle) | `CardResizeHandle` (`src/ui/shared/CardResizeHandle.tsx` over `useResize` + `useDrag`) + `cardSpans.ts` (`src/sdk/core/groups/cardSpans.ts`) |
| Resize a box by eight handles (a crop, a widget) | `resizeBox`, `resizeCursors` (pure geometry) |
| Move nodes or cards in two dimensions | `createMove` |
| Pick a point on a surface (a focal point, an XY pad) | `createArea` |
| A button held to confirm, a long press | `bindHold` |
| A stepper arrow or zoom button that repeats while held | `bindRepeat` |
| Actions behind a list row, revealed by a swipe | `createSwipeActions` |
| Ranges on tracks (runs on a timeline, events in a week) | `createSpans`, `stackSpans`, `isSpanFree` |
| Try an option before choosing it | `createPreview` |

Also exported from `src/sdk/index.ts` (`core/index.ts` and `react/index.ts`).

## The resize edge treatment

An edge draws nothing at rest, on hover or while dragging: no grip, no hover line, no tooltip. The resize cursor is
the one cue (`separatorAttrs` sets it). Keyboard focus shows a 2px on-surface mark along the edge. Copy this:

```tsx
const edge = useResize({ label: ACC_PANEL_ARIA_RESIZE, edge: 'start', min: 320, max: 560, defaultSize: 340, storage });
<div {...edge.separatorProps({ 'aria-controls': PANEL_ID })} className="group relative z-10 -mx-2 w-4 shrink-0 select-none focus-visible:outline-none">
  <span aria-hidden className="pointer-events-none absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 bg-ui-on-surface opacity-0 transition-opacity duration-short4 ease-standard motion-reduce:transition-none group-focus-visible:opacity-100" />
</div>
```

Don't hand-build a splitter with `onPointerMove` and pointer capture, a body cursor, or a hover grip. `checkPattern(root,
'splitter')` fails each of those (rules `cursor`, `no-tooltip`, `no-grip`). For two panes, use the `split` pattern
(`patterns-split.md`): its treatment contract also fails a fill, a hover line or a grip on the edge.

## `createResize(context, options)`

One size in state, as the WAI-ARIA window splitter. The value is the primary pane's size in your units: pixels, or a
share of the container (`scale` is the container's width, `precision: 0.001`).

```ts
const resize = createResize(context, {
  key: 'width',                 // number in state
  dragging: 'dragging',         // optional boolean in state: hosts drop their width tween while true
  set: (size, details) => change('width', size, details),
  onCommit: (size) => save(size), // once per drop, key, reset
  edge: () => 'start',          // 'end' (default): a rail's right edge. 'start': a panel's left edge. RTL flips both.
  axis: () => 'x',              // 'y' for a horizontal edge (a height)
  min: () => 320,
  max: () => hostMax(),         // read at event time, so it can follow the host's width
  step: () => 16,               // ACC_RESIZE_STEP; Shift is four steps (an addition); the product edges pass `largeStep` equal to `step` by default
  snap: () => [340],            // a drag within 8px lands on it; a key step stops on it
  defaultSize: () => 340,       // double-click resets; Enter goes there and back
  enterRestores: () => false,   // optional: Enter goes to the default every time (the product edges; configurable)
  enterCollapses: () => false,  // optional: when collapsedSize is set, Enter still resets to defaultSize instead of collapsing
  collapsedSize: () => 0,       // optional: Enter collapses and restores, Home collapses, a drag past min collapses
  onDragPreview: (p) => {},     // optional: live pointer-tracked { size, collapsed } during a drag, null on release/cancel
  storage: createLocalStorage('acc.panel.width'), // savedSize() reads it, commit writes it, the default removes it
});
// edge element: attrs resize.separatorAttrs(state); keydown resize.keydown(event, el);
//               pointerdown resize.pointerdown(event, el); dblclick resize.dblclick(event)
```

React without a primitive: `useResize({ label, min, max, ... })` returns `size`, `collapsed`, `dragging`,
`separatorProps(user)`, `setSize`, `reset`, `toggle` and `resize`. Pass `value` with `onValueChange` to control it;
`onValueCommit` hears each drop, key and reset. The gallery demo `resize` is the example. A key, press or double click
the edge took reaches React handlers above it as handled (`event.isDefaultPrevented()` is true), so a parent's
`onKeyDown` can skip it. Pass `enterRestores: false` for an Enter that goes to `defaultSize` every time; do not add
your own Enter handler.

Keys: Left and Right on a vertical edge, Up and Down on a horizontal one, move the edge physically (Right moves a
vertical edge right; on a `start` edge that shrinks the pane). Shift takes four steps. Home and End go to the limits
(Home collapses when `collapsedSize` is set). Enter collapses and restores, or, without a collapse, goes to
`defaultSize` and back to the size before, so a second Enter undoes the first (APG; `enterRestores: false` keeps it at
the default). Keys stay silent; a collapse, a restore and a reset are announced.

Edge cases it covers: a press that does not move commits nothing; Escape puts the size back mid drag; the page keeps
the resize cursor and no text selection while dragging (`holdCursor`), then gets its old values back; another tab's
saved size arrives through `storage.subscribe`; disabled edges keep their value; IME composition is ignored.
A controlled edge commits, saves and announces the size it wrote, not the one the store still holds before the
host renders. Snap points are held on the precision grid and in the limits, so a key step never sticks on a point
between two grid steps. A size outside the limits (a root that got narrower than a saved size) shows at the nearest
limit, and the store keeps it, so wider limits show it again. Options are read on each use; when the host swaps `storage`, `useResize` follows the new one
(`resize.refresh()` in core). `setSize`, `reset` and `toggle` keep their identity across renders.

## `createMove(context, options)`

```ts
const move = createMove(context, {
  key: 'positions', draft: 'draft',     // Record<string, {x, y}>, MoveDraft | null
  scale: () => viewport.get().zoom,      // so a drag keeps up with the pointer on a zoomed canvas
  step: () => 8,                         // the grid a drop lands on, and an Alt+arrow nudge
  group: (key) => selection.has(key) ? [...selection] : [key],
});
// item: style move.style(state, key) (translate in position units while dragged);
//       pointerdown move.pointerdown(event, key, el); keydown move.keydown(event, key) (Alt + arrows)
```

A press travels ACC's 6px slop before it lifts, so a click stays a click. The drop commits every moved key in one
change; Escape puts them back. Cues: `trigger`, `rest`, `cancel`.

## `createArea(context, options)`

A point on a surface. A press jumps the thumb under the pointer and focuses it; a drag follows. Arrows step each axis
(Shift ten steps), Page Up and Page Down step y by a tenth, Home and End go to x's ends, right to left flips x. The
thumb is `role="slider"` for x with `aria-valuetext` naming both axes and `data-sdk-value-y` for the checks.

## `bindHold(el, options)` and `bindRepeat(el, options)`

`bindHold`: after `delay` (`ACC_HOLD_DELAY`, 500ms) `onHold` runs, again every `repeat` ms when set. A short press
clicks; a held or canceled press does not. Moving past `tolerance` before the hold, Escape, and focus or the window
leaving cancel it. `data-holding`, `data-held` and `--sdk-hold-delay` let CSS fill a hold-to-confirm button.

`bindRepeat`: a mouse or key steps on press, a finger or pen on release (so a scroll that starts on it never steps),
then every `repeat` ms after `delay` while held, paused while the pointer is off the button. A click with no press
behind it (a screen reader's) steps once. Return false from `onStep` to stop at a bound.

## `createSwipeActions(context, options)`

Rows slide aside to show actions. A slow release past half the actions leaves the row open; a flick (0.3 px/ms)
decides by its direction; past the actions a row rubber-bands, or with `onFullSwipe` runs the first action at 60% of
the row's width. A press that moves up or down first stays a page scroll. Left and Right on a row open the side it
would swipe toward and focus its first action; Escape closes and puts focus back on the row. Hidden actions are
`inert`. Give the row `touch-action: pan-y`.

## `createSpans(context, options)` with `stackSpans` and `isSpanFree`

Draw a range on an empty stretch, move it (to other tracks too), resize it from an element marked
`data-sdk-span-edge="start" | "end"`. Values snap to `step`. The draft renders while a pointer drags; the drop
commits once and `settleDraft` holds the draft until a controlled value arrives. Arrows along the axis move a span a
step (Shift resizes its end), arrows across move it to the next track (focus follows), Delete removes it; each key
commits at once and is announced. `overlap: false` stops a drag where it would overlap. `stackSpans` gives each span
a lane beside the ones it overlaps.

## `createPreview(context, options)`

The preview is state beside the value: render `preview ?? value`. A pointer pressed on an option previews each
option it slides over; letting go on one chooses it, off them puts the page back. From the keyboard, call `show(key,
{ reason: 'list-navigation' })` as roving focus moves (announced), Enter keeps, Escape puts back.

## Checks

- `checkPattern(root, 'splitter')`: present, name, value in range, orientation, `aria-controls` names the primary
  pane, arrows move both ways, Home and End, Enter toggles and a second Enter restores, the resize cursor, no
  tooltip, and nothing drawn at rest (in a real browser).
- `checkPattern(root, 'slider')`: name, value in range, orientation, references, focus, arrows both ways, Home and
  End, page keys (optional), read-only. A `createArea` thumb is checked on both axes.
- Tests: `core/manipulation/__tests__/`.

## The product splitters

The five product edges run on `useResize`; see the table at the end of `patterns-split.md`. Two pane splits use the
`split` pattern. The edges pass `enterRestores: false`, and a table column's edge puts every width back on Escape mid
drag, the columns before it too.

## Card grid resize (`CardResizeHandle` over `useResize`)

In inline section edit mode (`SectionInlineEditBar` in `src/ui/shared/SectionInlineEditBar.tsx`, paired with a tail
`SectionGhostCard` in `src/ui/shared/SectionGhostCard.tsx`), cards in `KeyMetricsSection` and `AnalyticsBoardSection`
expose `CardResizeHandle` (`src/ui/shared/CardResizeHandle.tsx`), built on `useResize` and `useDrag` rather than the
bare two-pane `Split` edge:

- **Right-edge handle (`data-card-resize-edge`)**: `useResize` snaps width across `ALL_CARD_SPAN_STEPS` /
  `RESIZE_SPAN_STEPS` (`src/sdk/core/groups/cardSpans.ts`).
- **Bottom-right 2D corner handle (`data-card-resize-corner`)**: steps width horizontally via `useDrag` / `useResize`
  and toggles height (`rowSpan` 1 or 2) at 56px vertical travel (`CARD_RESIZE_ROW_DRAG_PX`) or ArrowUp / ArrowDown.
- **Sibling-adjusting 12-track layout**: `adjustRowSpansOnResize` and `fillSpanRows` (`cardSpans.ts`) rebalance row
  siblings so every row stays 100% full width. Escape restores the drag origin, Enter or double-click resets to the
  card's default span, a live size badge shows only while actively dragging, and `SectionInlineEditBar` reverts all
  session card, order, and size edits to a snapshot on Cancel.

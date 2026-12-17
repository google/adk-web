# Drag and drop (`core/drag/`)

Reorder a list or a grid, move items between lists, reorder a tree, and follow a pointer drag of your own. One
draft engine runs all three movers: the draft renders as the item moves, only the drop commits, a cancel puts it
back, and screen readers hear the pickup, the place, the drop and a cancel. ACC's numbers are the defaults.

| Need | Helper |
| :--- | :--- |
| Reorder cards, columns, rows or sections | `createReorder` (React: `useReorder`) |
| Move cards between lists (a board) | `createTransfer` |
| Reorder and nest an outline | `createTreeReorder` |
| Take files or text dropped from the OS onto a list | `bindExternalDrop` |
| Follow one pointer drag (a splitter, a scrubber) | `bindDrag` (React: `useDrag`) |
| A ghost above the page, a landing, neighbors that glide | `bindDragPreview`, `flipFrom`, `glideBack` |
| Scroll near an edge while dragging | `createAutoScroll` |
| Keep a draft until a controlled value arrives | `settleDraft` |

## `createReorder(context, options)`

```ts
const reorder = createReorder(context, {
  key: 'order',                         // string[] in state
  draft: 'draft',                       // ReorderDraft | null in state
  set: (order, details) => change('order', order, details), // details: reason, source, key, from, to
  orientation: () => 'grid',            // 'vertical' (default) | 'horizontal' | 'grid'
  feedback,                             // { cue, reducedMotion } from the sound tier
  ...REORDER_PRESETS.keyMetrics,        // or columns, pickOrder, managerSections, homeGroups
});
// render reorder.order(state); item: attrs reorder.itemAttrs(state, key), bind reorder.bind(el, { key, props })
// grip: attrs reorder.handleAttrs(state, key); keydown reorder.keydown(event, key);
//       pointerdown reorder.pointerdown(event, key, gripEl)
// after each render (a layout effect): reorder.layout()   (plays the neighbors' glide before paint)
```

React without a primitive: `useReorder({ defaultValue | value, onValueChange, preset, orientation, ... })` returns
`order`, `itemProps(key)`, `handleProps(key)`, `move(key, index)` and `reorder`. The gallery demo `reorder` is the
example.

ACC's numbers (`ACC_REORDER`, the defaults):

| Fact | Value | From |
| :--- | :--- | :--- |
| Slop before a lift | 6px straight-line travel (`ACC_DRAG_SLOP`, `metric: 'euclidean'`); UI SDK's 3px stays as `dragThreshold` | every copy (`Math.hypot`) |
| Ghost | a copy above the page (or the owner's own float, `preview.adopt`), the slot left empty (`data-dragging`); the default lifts 1.025 capped to a 2px edge move. A copy keeps the item's look and gets no elevation of its own: give it the level 2 float with a `data-[drag-preview]:shadow-ui-1` class on the item (the gallery demo does), or adopt your own float as the card patterns do | `GHOST`, `dragLimitsFor` |
| Lean and lift | `preview.physics`: the drag physics stepped once a frame (lean `rotMax x tanh(vx/720)`, lift on the snappy spring, upright on landing; upright under reduced motion). The speed is read from the press; `preview.physicsFrom: 'lift'` reads it from the point the slop was passed (the Key metrics grid) | `createDragPhysics` |
| Corners | `preview.cornersOf`: the ghost rounds from its slot's corners on lift (150ms, `ACC_LIFT`) and to the landing slot's over the landing; `flip.corners` morphs moved frames from where they showed | StatusGrid |
| Neighbors | 320ms critically damped spring (stiffness 600), 24 WAAPI keyframes, linear (`ACC_GLIDE`); `flip.stack` stacks the farthest over the rest. A cancel (Escape, `cancel()`, a refused drop) glides them home on the same spring, with the corner morph | `ACC_SPRING_MS`, `gridMoveFrames` |
| Size glide | `flip.size`: the box inside an item whose slot changed size grows or shrinks to it on the neighbors' spring (`sizeFrames`, id `acc-columns-size`), laid out at every step while the item holds its height; `flip.settle` runs first (a card landing itself rests) | connected columns |
| Owner landing | `preview.release`: nothing glides the ghost; a frame after the release (or cancel) the owner hears `ReorderRelease` (the ghost's place and size, this frame's lean, the release speed from the last 100ms, `canceled`) and lands the item itself (`ConnectedCards`' `landCard` on the drop spring). `preview.physicsFrom: 'lift'` starts the lean's sampling where the press became a drag | connected columns |
| Landing | 200ms `cubic-bezier(0.2, 0, 0, 1)` into the slot (or `preview.target`), or home on a cancel (`ACC_LAND`), started in the release's own task (pointer up to the landing's first frame: 3 to 11ms on the product, as before); the corner morph joins it once the page renders the drop. `preview.landing: 'next-frame'` (the Key metrics grid) starts the corner morph from the render that shows the drop and the glide on the frame after the release, to where the item is drawn then. `land: false` takes the ghost away at the release. A press waits for a landing ghost | `GHOST_MS` |
| Keys on a grip | arrows one place, Home first, End last, committed at once; focus stays on the grip through the render; Escape cancels a pointer drag | every copy |
| Cues | `trigger` on lift, `nudge` per new slot (none on the release's own frame), `rest` on drop, `cancel` on a cancel; keys silent; a press primes the audio (`feedback.prime`); a hidden tab stays silent | `gestureSound` |
| Announcements | name first, then place: "Cost picked up, 2 of 5.", "Cost, 3 of 5." (once keys stop repeating, 150ms), "Cost moved to 3 of 5" (the drop and a key move), "Cost is back in its place, 2 of 5." (Escape, a refused drop), and a drop where the item started: "Cost is back in its place, 2 of 5. It did not move." (`stay`); polite; `announce` routes them to your own `role="status"` region | listed change: the copies announced the drop only |
| Pointers | window capture, so nothing under the pointer stops the drag; text selection is blocked while it runs; `pointerTypes` limits who drags | every copy |
| Touch | a 300ms still press lifts (`TOUCH_HOLD_MS`) where the element pans; key metrics and columns refuse touch (`pointerTypes: ['mouse', 'pen']`, "Touch keeps the order") | design's StatusGrid and ConnectedColumns rule |
| Drop wait | a drop keeps its draft until a controlled value arrives, at most 800ms (`settleTimeout`). Nothing is said or cued until the owner answers: the value arriving says the drop and cues `rest`; an owner that keeps its order through the wait refused it, and the item glides back with the cancel's words and cue | ConnectedColumns |

The presets keep each copy's own variant: `keyMetrics` (grid, the slot nearest the pointer, all four arrows, leaning
ghost, mouse and pen, glides farthest over), `columns` (same, earlier place over on ties; pass `measureEl` for the header,
`preview.of` for the header strip, `preview.bounds` for the group and viewport clamp, `preview.target` for the header
landing), `pickOrder` (rows nearest the pointer's y, Up and Down, lift without lean, no landing, a 40px/12px band with no
one-third cap in the list's own scroller), `managerSections` (the same rows, any pointer with no hold, no scrolling, no
`feedback` so no sound) and `homeGroups` (`section` cues, the header's centre past middles, slots measured after the
lift's `onDrag` collapse, a float on y only, the 48px/16px band; pass `autoScroll.scroller` for the zoom scroller, and
`measure: 'live'`; its product caller is Home's section stack, `src/features/fleet/home/HomeGroupStack.tsx`). Object
options (`preview`, `autoScroll`, `flip`) merge over the preset's in `useReorder`. Use the patterns rather than a preset
for cards: `metric-grid` (Key metrics) and `connected-cards` (columns of one subject).

- `keyboard: 'direct'` moves at once on arrows (grips); `'grab'` picks up with Space or Enter, moves the draft,
  drops with Space or Enter, puts back with Escape (which goes no further) or Tab (rows in a roving list);
  `'both'` is the default.
- `hit`: `midpoint` (past middles, lists), `nearest` (nearest slot centre, grids), `nearest-axis` (the slot nearest
  along the orientation's axis, ACC's lists), `rows`, or your own function. The probe is the dragged item's centre by
  default (`probe: 'pointer'` for the pointer, as the card presets set). Slots are measured at pickup, after
  `onDrag('lift')`, and follow scrolls of the list and its ancestors.
- Virtual lists: `measure: 'live'` measures the rendered rows each frame and maps them onto the whole order, so a
  drag held at the edge scrolls rows into view and drops among them. Keep the dragged row mounted.
- A controlled order the owner changes itself (a Swap, Back) glides. In core, `reorder.expect()` measures now. A React
  owner reads in render with `reorder.measure()` (reads the page, changes nothing) and hands that reading over in the
  commit with `reorder.expect(measured)`; `useReorder` does this, so a render React throws away leaves nothing behind.
- `group(key)` moves the selection as one block ("3 items picked up").
- Live hit tests (`measure: 'live'`, `createTransfer`, `createTreeReorder`) read layout boxes (`layoutRectOf`): a
  neighbor still gliding is hit where it sits, not where the glide shows it, so a pointer that turns back within
  320ms does not jitter between slots.
- `preview: false` moves the item itself through `--drag-x` and `--drag-y`; a scroll under it (auto-scroll, the page)
  is added back, so it stays under the pointer.
- `disabled(item)` items can't be picked up but move aside. Give their grips `aria-disabled="true"`.
- Controlled: `set` returning false puts the item back (announced as a cancel). A committed drop keeps the draft
  until the store's value changes, or puts it back after `settleTimeout` (see Drop wait). An owner that changes the value mid-drag rebases the draft;
  an item removed mid-drag ends it.
- Right to left: horizontal arrows and the midpoint hit test mirror (nearest `dir`).
- Reduced motion (`feedback.reducedMotion`, else the media query): no glide, no lift, no lean, no landing. Pointer
  tracking stays 1:1.
- Cleanup: destroy mid-drag removes the ghost, restores the cursor, and leaves no listener, frame or timer.
- `move(key, index)` for menu items ("Move to top"), reason `imperative`, announced.
- `physics(sample)` adds a transform per move (the lean from the motion tier's `createDragPhysics`).
- `itemAttrs` writes `data-sdk-reorder-item`, `data-moving`, `data-dragging`, `data-landing`; `handleAttrs` writes
  `data-sdk-reorder-handle`, `data-held` and `aria-pressed` while held by keys.

## `createTransfer(context, options)`

Lists by key in state (`{ todo: [...], done: [...] }`). Space picks a card up; Up and Down move it in its list, Home
and End to the ends, Left and Right (mirrored right to left) to the next list `accepts` lets it into; a list that
refuses is skipped, and "Done does not take X" is said when none is left. A drag over a refusing list, or over no
list, leaves the draft where it last was, so the release drops it in the last list that took it. `set` hears
`{ key, from, to, index }`. Focus follows the card into its new list.

`bindExternalDrop(el, { items, accept, onOver, onDrop })` takes files and text dragged in from the OS through
`dataTransfer`: `onOver(index | null)` while over, `onDrop({ files, text, index })` on drop.
`transfer.bindExternalDrop(listEl, list, options)` fills `items` for one list.

## `createTreeReorder(context, options)`

Rows in reading order with depths. Space picks a row up with everything under it; Up and Down move it among the
rows on screen, Left and Right out a level and in one, Space drops, Escape puts back. A drag goes in a level for
every `indent` px (24) sideways. An item never adopts another's children. `accepts(key, parent)` limits which parent
takes which item (a tool only under an agent); the nearest accepted depth wins, and a slot where every depth is
refused is skipped. `maxDepth` limits the deepest row of the block. Announcements say the level and parent.
`subtreeEnd`, `placeOf`, `depthRange` and `movedRows` are the pure row helpers.

## `bindDrag(el, down, options)` and `createDragSession(onDestroy)`

```ts
const stop = bindDrag(el, event, {
  threshold: ACC_DRAG_SLOP,
  onStart: () => canDrag,                 // false lets the press go
  onMove: ({ x, y, dx, dy }) => moveTo(x, y), // once per frame, newest position
  onEnd: (event, { canceled, started }) => {
    if (!started) return;                  // a plain click: the press never passed the threshold
    if (canceled) putBack();
    else commit();
  },
});
```

- `onEnd` runs for every press, a plain click included (`started: false`), so a tap can act (a swipe row closes, a
  canvas taps). `useDrag` calls its `onEnd` only for a started drag.
- `session.cancel()` ends the drag as Escape does: `started` and `dragged` say what happened, and a drag still held
  swallows the click its release sends. A touch hold that lifted the item swallows its click even when the finger
  never moved 3px.
- `holdGesture()` counts a still gesture that owns Escape (a hold-to-confirm press, `bindHold`) in `isDragging()`, so
  a layer around it leaves Escape to it.

- Ends: `release`, or canceled by `pointercancel`, `escape-key` (stopped there), `window-blur`, `hidden` (tab
  hidden), `scroll` (a touch that moved before its hold), `refused`.
- Touch on an element that lets the page pan waits for a 300ms still press, then stops the page scrolling under
  the finger (a non-passive `touchmove` registered at pointerdown) and the long-press menu. `touch-action: none`
  starts at once.
- The click a drag's release sends is swallowed; a plain press still clicks.
- A session runs one drag at a time, main button and first finger only, and cancels it on destroy.

## `createAutoScroll(options)`

Scrolls the innermost scroller under the pointer near its edge, inside open shadow roots too, then the window on
both axes. Speed is px per 60 Hz frame converted to time, so 144 Hz scrolls as far per second as 60 Hz. `ignore`
skips the ghost; `scroller` limits it to one element; `ACC_AUTO_SCROLL_LIST` and `ACC_AUTO_SCROLL_SECTIONS` are
ACC's bands.

## Checks

`checkPattern(root, 'reorder', { run })` (no APG pattern exists; rules cite APG button, WCAG 2.1.1, 3.3.2, 4.1.3):
`items`, `handle-role`, `handle-name`, `instructions`, `keys-move`, `announces`, `home-end`, `disabled-items`,
`escape-cancels` (skipped where grips move at once), `focus-kept`. Tests: `core/drag/__tests__/`,
`react/__tests__/useReorder.test.tsx`.

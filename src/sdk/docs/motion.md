# Motion (`core/motion/`)

Panels that open and close, enter and exit animations, and the math behind gestures (springs, release velocity,
throws, rubber bands, stroke direction), plus ACC's shipped motion values as named presets. Core is framework-free:
framer-motion stays in `patterns/` and the kit. Units across the family: px, ms and px/ms; a spring's `response` is in
seconds.

## When to use what

| Task | Use |
| :--- | :--- |
| A disclosure or accordion section in React | `usePanel` (`react/usePanel.ts`) |
| A panel part of a custom primitive (a tree group, a settings fold) | `bindPanel(el, options)` in the part's `bind` |
| One element's CSS entrance or exit with no framework | `animateIn(el, done?)`, `animateOut(el, done)` |
| A closed panel that find in page may open | `hiddenAttrs`, `bindFindable` (`bindPanel` calls it) |
| A drag that leans with the pointer's speed (ACC's card drag) | `createDragPhysics`, `driveDragPhysics` |
| A dropped card that lands itself at the release's speed (Apple's smooth spring, 450 to 900ms) | `dropSeconds`, `dropOffset`, `releaseSpeed` (`dropSpring.ts`) |
| A throw, a snap, a spring in a frame loop | `createVelocityTracker`, `projectDistance`, `solveSpring`, `stepSpring` |
| A compositor glide (FLIP, reorder, turn) | `springFrames`, `flipFrames` on `ACC_COMPOSITOR_SPRING` |
| Inline vertical expansion and collapse (`Show more` / `Show less` on stacks and tables) | `InlineExpandMotion` (`react/InlineExpandMotion.tsx`) over `inlineExpand.ts` (`ACC_INLINE_EXPAND`, `inlineExpandMs`, `queryTableBodyRows`) |
| A radial menu or a direction swipe | `sectorOf` |
| A shipped duration or curve | `ACC_EASE`, `ACC_FOLD`, `ACC_INLINE_EXPAND`, `ACC_PRESENCE`, `ACC_VIEW_SWITCH`, `ACC_ENTRANCE`, `ACC_SPRINGS` |

## `usePanel(options)`

```tsx
const panel = usePanel({ findable: true });              // or { open, onOpenChange } to control it
return (
  <>
    <button type="button" {...panel.triggerProps()}>{TITLE}<DisclosureChevron open={panel.open} /></button>
    <div className={FOLD} {...panel.panelProps()}>{BODY}</div>
  </>
);
```

- The trigger gets `aria-expanded`, `aria-controls` and the click; `disabled` keeps it focusable with
  `aria-disabled="true"` and refuses the toggle.
- The panel stays mounted: `hidden` once closed (`until-found` when `findable`), `data-state` (`open`, `closing`,
  `closed`), `inert` and `aria-hidden` while closing. `region: true` makes it a region labelled by the trigger.
- `onOpenChange(open, details)` hears every request with `details.reason`: `trigger-press`, `find-in-page` or
  `imperative`; `details.cancel()` refuses an uncontrolled one. A controlled close shows as `closing` in the same
  render, so the exit measures a panel that is still shown.
- Reduced motion (`feedback.reducedMotion`, read at each toggle, else the media query) opens and closes at once. A
  feedback setting should only force reduced motion on: return `setting || prefersReducedMotion()`, never a bare
  `false`, which beats the person's OS setting (the disclosure demo does this).
- An accordion is a list of `usePanel` sections in headings, controlled by the group (one open, or many). See
  `gallery/demos/disclosure.demo.tsx`.
- Every option is read when it is used. `findable` changed while the panel is closed applies after that render
  (`hidden="until-found"` or plain `hidden`). A `ref` in `panelProps({ ref })` that changes after mount gets the
  panel, and the old one gets null. Behind a ref forwarder that calls the ref with null instead of running its
  cleanup (the kit Tooltip), the panel stays bound once (`usePanelLive.test.tsx`).

## `bindPanel(el, options)`

```ts
bind: (el) => bindPanel(el, {
  open: () => store.get().open,
  subscribe: (listener) => store.subscribe(listener),
  findable: () => props.findable,
  reveal: (event) => change('open', true, { reason: 'find-in-page', event }),
  exited: () => store.set({ phase: 'closed' }),       // hide or unmount now
}),
```

- Writes `data-state` ahead of the owner's render, `data-starting-style` and `data-ending-style` for CSS, and the size
  variables `--sdk-panel-height` and `--sdk-panel-width` (`PANEL_SIZE_VARS`): the measured size while animating,
  `auto` open, `0px` closed. Pass `size(el, height, width)` to write other names.
- Opening: `mount` on the first bind (keyframes finish in the frame before the first paint), `instant` after a find
  match (within 100ms, so a controlled owner that opens after a render still counts) or under reduced motion, else
  `animate`. `opening()` overrides it.
- Closing: focus inside moves to the trigger (`trigger()`, else the element whose `aria-controls` names the panel);
  the exit starts from the size the panel has now, so an interrupted opening goes back from where it is.
- Closed during its entrance, it still plays the exit and calls `exited`. Reopened during the exit, the exit is
  canceled and `exited` never runs, so it never unmounts.
- `exit: () => false` closes at once. `settled(open)` reports the end of each opening and closing.

The fold recipe (ACC's `useReveal`, `ACC_FOLD`): height between 0 and its own while the content fades, 250ms open,
200ms close on the glide curve; `quick` uses `ease-standard`.

```ts
const FOLD =
  'h-[var(--sdk-panel-height)] overflow-hidden transition-[height,opacity] duration-[250ms] ease-[cubic-bezier(0.23,1,0.32,1)] data-[starting-style]:h-0 data-[starting-style]:opacity-0 data-[ending-style]:h-0 data-[ending-style]:opacity-0 data-[ending-style]:duration-200 data-[state=closed]:opacity-0 motion-reduce:transition-none';
```

`data-[state=closed]:opacity-0` keeps a closed, mounted panel at its closed look after the ending style comes off.

## `animateIn(el, done?, options)` and `animateOut(el, done, options)`

```ts
const stop = animateOut(el, () => setMounted(false), { feedback });
// reopened: animateIn(el) cancels the exit; the exit's done never runs
```

- `animateIn`: `data-starting-style` for the first frame; things already moving on the element (an exit turned
  around) ease back, while an element at rest jumps its children's transitions to the starting style instead of
  animating there and back. `done` after the entrance finishes.
- `animateOut`: `data-ending-style`, `inert` and `aria-hidden`; `done` once every finite animation on the element and
  inside it ends, or after the fallback: the longest transition or one pass of an animation (delays and iteration
  counts included, `::backdrop` too) plus 50ms. Infinite and scroll-driven animations never hold it. The ending style
  is on for at least one frame on every path, and two frames after `done` when something animated, so the owner
  unmounts before the open look returns. An `inert` or `aria-hidden` the owner writes during the exit is kept.
- The exit runs on `createPresence`'s phases (`exit: 'external'`), the one closing model of the SDK.
- Reduced motion: no starting style and the entrance's `done` on the next microtask; the exit's `done` before
  `animateOut` returns. Both return a stop that cancels everything and leaves no timer or frame.
- `finiteAnimations(el)` and `longestTransitionMs(el)` are the readings they use.

## `hiddenAttrs`, `bindFindable`, `supportsHiddenUntilFound`

`hiddenAttrs(shown, findable)` gives `hidden`: absent, `until-found` or `''`. `bindFindable(el, { shown, findable,
reveal })` keeps it right after a framework writes `hidden` as a boolean or the browser removes it for a refused
match, calls `reveal` on `beforematch`, falls back to plain `hidden` where find in page can't reveal, and returns a
cleanup with `check()`. `supportsHiddenUntilFound(doc?)` is false on a server and before `<body>` exists.

## Drag physics (`createDragPhysics`)

```ts
const physics = createDragPhysics({ feedback, target: 'card' });
physics.start(event.clientX, event.timeStamp, rect.width, sourceOf(event));
physics.move(event.clientX);
const stop = driveDragPhysics(physics, ({ rotate, scale }) => (ghost.style.transform = `rotate(${rotate}deg) scale(${scale})`));
physics.release(sourceOf(event));    // or physics.cancel() on Escape and pointercancel
```

ACC's numbers (`ACC_DRAG_PHYSICS`, `ACC_DRAG_SPRING`, `ACC_DRAG_EDGE`): the pointer's x is smoothed by a 50ms moving
average; the lean is `1.8° × tanh(vx / 720px/s)`, the lift 1.025, both on the snappy spring (visual duration
0.18s, bounce 0.08: stiffness about 846, damping about 53.5) with 4ms substeps and a 100ms frame cap. `dragLimitsFor(span)`
caps both so the far edge travels at most 3px and each side grows at most 2px. Cues: `trigger` on `start`, `rest` on
`release`, `cancel` on `cancel` (keyboard and programmatic silent). Reduced motion: no lean, no lift, velocity still
measured. Callers import it from `src/sdk/core/motion/dragPhysics.ts` (the kit no longer re-exports it).

## Springs, velocity, throws

- `solveSpring(response, dampingRatio, displacement, velocity)` returns `position(t)` and `velocity(t)`, relative to
  the target, allocation-free; critical, bouncing and overdamped cases. A bad response warns once and rests.
- `interruptSpring(spring, elapsed, targetShift?, params?)` continues from where the spring is with its current
  velocity, so a retarget never jumps in place or speed. `stepSpring(x, v, target, dt, params)` is an exact step for a
  frame loop (the same path at 60, 120 and 240 Hz). `settleTime(spring)` skips a bounce's zero crossings.
- `springParamsOf({ stiffness, damping, mass })` and `springOfVisualDuration(visualDuration, bounce)` convert
  framer-motion's numbers.
- `createVelocityTracker({ horizon: 70, staleAfter: 40, maxSpeed: 8, capacity: 20 })`: `add(time, position)` per
  move, `velocity(now)` on release in px/ms. A line under four samples, a parabola from four; a coalesced sample at the
  newest time replaces it; NaN is ignored; a pointer that stopped reads 0. ACC's drag lean uses its own moving
  average instead (above).
- `projectDistance(velocity, rate = 0.998)`: how far a throw travels (`DECELERATION_RATE.normal`, `.fast` 0.99).

## Rubber band and sectors

- `rubberBand(overshoot, dimension, coefficient = 0.55)`, its `rubberBandInverse` (pick a drag up inside the band) and
  `rubberBandSlope` (hand a spring the speed the eye saw); `rubberClamp(value, min, max, dimension)` bands both ends.
- `sectorOf(dx, dy, count, { deadZone: 18, start: 0, rtl })`: the wedge a stroke points into, clockwise from the top,
  -1 inside the dead zone. Pass `rtl: isRTL(el)` at event time to mirror left and right.

## ACC presets (the values the kit ships)

| Preset | Values |
| :--- | :--- |
| `ACC_EASE` | `enter` [0.05, 0.7, 0.1, 1], `standard` [0.2, 0, 0, 1], `glide` [0.23, 1, 0.32, 1], `dialogScale` [0, 0, 0.2, 1], `modeNav` [0.4, 0, 0.2, 1], `floatExit` [0.22, 1, 0.36, 1]; `cubicBezier(curve)` for CSS |
| `ACC_COMPOSITOR_SPRING` | critically damped, stiffness 600, 24 keyframes over 320ms, linear; `compositorSpringAt(ms)`: 0.55 at 75ms, 0.88 at 150ms, 0.995 at 300ms |
| `ACC_FLIP`, `flipFrames`, `flipMoves`, `flipLayer` | FlipGroup: id `acc-flip`, glide only from 0.5px, `transform: none` under 0.01px, earlier places pass over later ones, a `fade` variant |
| `ACC_FOLD` | 250ms open, 200ms close on `glide` (`quick` on `standard`), reduced 120ms fade, chevron 150ms 180° |
| `ACC_INLINE_EXPAND` | `[0.3, 0, 0.2, 1]`, distance-scaled `inlineExpandMs`: 280–420ms expand, 240–380ms collapse; items fade in place (zero travel); reduced 120ms fade |
| `ACC_VIEW_SWITCH` | old view fades 120ms on `glide`, panel arrives 200ms, 0ms under a spatial zoom or reduced motion |
| `ACC_ENTRANCE` | slots 30ms apart (header 0, hero 1, content 2, composer 4), fade and 2px blur 200ms, rise 8px over 260ms, settled by 380ms, late blocks fade 200ms, ripple 200ms fade 30ms steps capped at 5 |
| `ACC_PRESENCE` | menu 180/120 (reduced 150/100), hover float 100 out, dialog 150/75, command bar 150/100, sheet fade 120, view push 200 with 40px (`ACC_VIEW_PUSH_PX`) and a 120ms leave, pill 200/120, snackbar 240/150; `presenceTiming(name, reduced)` |
| `ACC_SPRINGS` | `sheet` 320/34 (0.95 of critical), `scene` 320/28.6, `sceneParts` 380/31, `canvasMorph` and `dragSnappy` as framer visual durations |

## Opacity-only scroll reveals

- **Scroll reveals matching the sibling bar lockup (`HomeBarSearch` + `#acc-bar-lockup`)**: when Home's hero search
  scrolls above the fold (`useHomePastFold` in `src/platform/ask/homeSearchStore.ts`), `HomeBarSearch`
  (`src/features/ask/HomeBarSearch.tsx`) fades in place right after `#acc-bar-lockup` (`src/app/shell/BarStart.tsx`)
  using `transition-opacity duration-short4 ease-standard` (`motion-reduce:transition-none`) with zero horizontal or
  vertical slide, and fades out on opacity only when the hero search returns into view.

## Rail view-switch morph

- **Persistent dynamic morph on `HomeTickRailHost` / `HomeTickRail` (`src/features/fleet/home/HomeTickRail.tsx`, `homeTickPhysics.ts`)**:
  `UnifiedHome` wraps the view panel in `<HomeTickRailHost>` outside `<AnimatePresence mode="wait">` so the right-edge
  magnetic tick rail never unmounts or flickers on tab switches. Active views' `<HomeTickRail>` instances register their
  planned stops into the one persistent rail, which keeps existing tick slots mounted (`key={i}`), compensates vertical
  re-centering (`shiftY`) on frame 0 with `0px` jump, smoothly glides on a calm critically-damped spring
  (`TICK_MORPH_OMEGA = 24`), fades/extends added ticks, dissolves departing ticks as inert ghosts, and reclaims ghosts
  on mid-flight reversal (instant snap under reduced motion). Standalone `<HomeTickRail>` outside a host falls back to
  an opacity-only `useIsPresent()` fade.

## Edge cases covered

Closed one frame after opening still exits and calls `exited`; an exit canceled by a reopen never unmounts; the ending
style lasts at least a frame; infinite and scroll-driven animations never hold an exit; an empty duration reads 0, not
NaN; an owner's `inert` survives the exit; a find match opens without animation and a refused match is hidden again;
reduced motion is read at event time; every stop and cleanup leaves no listener, timer or frame. Panels have no key
path of their own (the trigger is a native button), so IME needs no guard here.

## Checks

`checkPattern(root, 'disclosure')` (`button`, `role`, `name`, `expanded`, `controls`, `panel-follows`,
`enter-toggles`, `space-toggles`, `disabled`, `focus-kept`) and `checkPattern(root, 'accordion')` (`headers`,
`in-heading`, `role`, `expanded`, `controls`, `region-label`, `panel-follows`, `enter-toggles`, `space-toggles`,
`disabled-header`, `focus-kept`). `disclosure/controls` is an ACC rule: the APG leaves `aria-controls` optional, and
16 of 45 kit files with `aria-expanded` missed it. Tests: `core/motion/__tests__/`,
`testing/__tests__/disclosurePatterns.test.tsx`.

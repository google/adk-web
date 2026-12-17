# Positioning (`core/positioning/`)

Use it to put a float beside something: a menu under its trigger, a hover card under a cell, a tooltip over a
button, a popout beside a menu row, a context menu at the pointer. It places and follows; it never opens, dismisses
or focuses (that is `bindLayer`, `createPresence` and `createFocusReturn` in `docs/popups.md`).

## `position(anchor, el, options)`

```ts
import { position, hoverCardPlacement } from '../core/positioning/index.ts';

const stop = position(cellEl, cardEl, hoverCardPlacement({ align: 'fit', inset: 16, fitMargin: 12 }));
// later
stop();
```

- `anchor`: an element, a point `{ x, y }`, anything with `getBoundingClientRect()`, or a function returning one.
  Options may be a function too. Both are read on every check.
- Writes `position: fixed`, `left`, `top`, `max-height` (or `max-width`) with `fit: 'size'`, `width` with
  `matchAnchorWidth`, `data-side`, `data-align`, `data-anchor-hidden`, and `--sdk-available-width`,
  `--sdk-available-height`, `--sdk-anchor-width`, `--sdk-anchor-height`, `--sdk-transform-origin`,
  `--sdk-arrow-offset`. `write: false` reports through `onPlace` only.
- Returns the cleanup, with `update()` (place now if anything moved), `place()` (place as a first placement),
  `result()`, `release()` (forget the held start) and `placements` (a count, for gate tests).
- In a primitive, return it from a part's `bind`. In React, `usePosition({ anchor, ...options })` returns
  `{ ref, placement, update }`; `placement` holds `side`, `align`, `flipped`, `alignFlipped`, `shifted`, `inside`,
  `anchorHidden`, and re-renders only when one of them changes. The anchor and the options are read on each check, so
  a new anchor element or `onPlace` after mount applies on that render. Behind a ref forwarder that calls the ref
  with null instead of running its cleanup, the popup keeps one positioner (`usePositionLive.test.tsx`).

## `computePosition(input, rules)`

The pure placement under `position`: anchor box, popup size and viewport in, `PositionResult` out (`x`, `y`,
`side`, `align`, `flipped`, `alignFlipped`, `shifted`, `inside`, `maxHeight`/`maxWidth`, `width`, `available`,
`origin`, `transformOrigin`, `arrowOffset`, `opened`). No DOM, so node tests prove every rule.

| Rule | Values | Default |
| :--- | :--- | :--- |
| `side` | `top`, `bottom`, `left`, `right`, `start`, `end` (logical, mirrors in RTL) | `bottom` |
| `align` / `anchorAlign` | `start`, `center`, `end` (logical on a top or bottom side), `left`, `right` (never mirror) | `start` / `align` |
| `sideOffset`, `alignOffset` | px; `alignOffset` goes inward from the anchor edge, negative goes outward | 4, 0 |
| `overlap` | open over the anchor from its far edge (Menu `anchorOrigin` equal to `transformOrigin`) | false |
| `collisionPadding` | px kept from the viewport or boundary edges | 8 |
| `flip` | `roomier` (doesn't fit and the other side has more room), `overflow` (doesn't fit), `false` | `roomier` |
| `fit` | `none`, `clamp` (far edge stays on screen), `size` (cap the length, seat on the margin) | `none` |
| `inside` | with `fit: 'none'`, a popup no larger than its anchor that fits nowhere goes inside it | true |
| `shift`, `shiftPrefer`, `shiftLimit` | edges to shift off (`both`, `start`, `end`, `false`), which wins, `anchor` or `none` limit | `both`, `start`, `anchor` |
| `alignFlip`, `alignFlipPadding`, `alignFlipSize` | swap start and end near the far window edge, with its own test padding and size | false |
| `matchAnchorWidth` | `true`, or a px inset taken off each end | false |
| `maxSize` | main-axis cap in px (an item-count cap) | none |

Binding-only options: `viewport` (`visual` default, `window`, a box), `boundary` (an element or box),
`round` (`device` default, `pixel`, `false`), `measure`, `hold`, `hideUntilPlaced`, `arrow`, `onPlace`,
`onAnchorHidden`, `feedback` (reduced motion), `watch`.

## ACC presets: the kit owners, number for number

Each preset is a pure rule set (`*PlacementRules`) plus an element preset that adds what only the page can tell.
`ACC_PLACEMENT` holds the numbers: 8px window margin, Menu 6px gap, hover card 8px gap, tooltip 6px gap, cursor
12px, popout 4px gap and 9px row inset, fleet card 16px inset and 12px test, lifecycle card 320px.

| Owner today | Preset | Rules |
| :--- | :--- | :--- |
| `ui/menu/Menu.tsx` placement | `menuPlacement({ anchorOrigin, transformOrigin, rowInset, matchAnchorWidth, maxVisibleItems, holdTopWhileOpen, scroller })` | 6px gap, 8px margin, roomier flip, `fit: 'size'` (max-height, seated on the margin), left-wins clamp, content height (box plus scroller overflow), `maxVisibleItems` cap measured on `[data-ge-menu-item="true"]` rows, held top after the first press or key |
| `hoverUnder` and `HoverCard align` (`ui/shared/calm/hoverCard.tsx`) | `hoverCardPlacement({ align: 'start' \| 'end' \| 'fit', inset })` | 8px under the anchor, above it when it doesn't fit (top clamped to 8px), left edge `inset` px out (start) or right edge `inset` px past (end), clamped 8px from the window, whole pixels |
| `FleetHoverCard.placeHoverCard` | `hoverCardPlacement({ align: 'fit', inset: 16, fitMargin: 12 })` | as above; start unless `left - 16 + width` passes `innerWidth - 12` |
| `LifecycleMini` card | `hoverCardPlacement({ align: 'fit', fitWidth: 320 })` | as above; start unless `left + 320` passes `innerWidth - 8` |
| `ui/tooltip/Tooltip.tsx` | `tooltipPlacement({ placement, align })` | 6px gap, flips whenever it doesn't fit, 8px margin; centred clamps with the right edge winning; `align="start"` swaps to the end edge and clamps the left edge only; `left` is top-aligned |
| Tooltip `followCursor` | `tooltipPlacement({ cursor: true, align })` with `{ x, y }` as the anchor | 12px above the pointer, below it near the top, start edge swaps near the right |
| `NavRailPopoutRow` popout | `submenuPlacement({ prefer })` with `submenuAnchor(row, menu)` | 4px beside the parent menu (right first), clamped 8px when flipped, first row 9px above the row's top, clamped 8px |

The tests sweep thousands of layouts through each preset and through the kit math restated line by line
(`__tests__/kitOracles.ts`), and require equal numbers. Two kit traits stay as they are on purpose: a Menu growing
down that starts below the window gets a cap of 8px, and the kit presets read the layout `window` (`innerWidth`),
not the visual viewport. Pass `viewport: 'visual'` to opt into the improvement.

### Recipes for the other copies (`hover-align-fit` duplicates)

- `StatusCard` hover menu, right when `content.left - HOVER_TEXT_INSET + MENU_MAX_W` passes the window:
  `menuPlacement({ anchorOrigin: { vertical: 'bottom', horizontal: 'left' }, ... })` and, to choose the side,
  `computePosition` with `hoverCardPlacementRules({ align: 'fit', inset: HOVER_TEXT_INSET, fitWidth: MENU_MAX_W })`
  (its `align` says `start` or `end`).
- `FleetMap` face card: `hoverCardPlacement({ align: 'fit', inset: 16 })` (it tests the 8px margin).
- Every select popup (`useSelect` in `src/sdk/react/useSelect.ts`, the kit's `SelectPopup`): `menuPlacement()`, the kit
  Menu's numbers.
- A transform origin per placement: `result.origin` (`{ x: 'left', y: 'bottom' }` once flipped above); the hover
  card's glide edges are `{ x: result.align, y: result.origin.y }`.

## Edge cases it covers

- Logical sides and alignments mirror in RTL (read from the anchor at check time); `left` and `right` don't.
- Points and virtual rectangles as anchors; anchors and options as functions.
- An anchor that left the page, or renders no box, keeps the popup where it was (`onAnchorHidden(true, 'detached')`).
- `display: contents` anchors use the box around their content.
- An anchor in an iframe is measured in the popup's document.
- A transformed ancestor (the containing block of a fixed element) is subtracted; the top layer is not.
- The first placement never animates; with reduced motion no move does.
- Device-pixel rounding by default, so text renders the same each time.
- An arrow sits at the anchor's centre, `arrowPadding` from the corners, with `data-arrow-clamped` when it stops short.

## Improvements over UI SDK

- Count gate: no work while the page is idle (no polling where IntersectionObserver exists); every wake is one
  frame of work, coalesced; it follows every frame only while an animation outside it runs. An endless animation (a
  spinner) never counts, and an element removed while it animates (no end event comes) is dropped at the next event
  or frame, so it neither leaks nor keeps later positioners reading layout.
- An anchor moved by layout with no event is found at once by an IntersectionObserver fitted to the anchor's box
  (UI SDK finds it within 500 ms by polling, and wakes every popup on any DOM mutation).
- `flip: false` and `shift: false` switches, a collision `boundary`, and `onAnchorHidden` with
  `data-anchor-hidden` for an anchor scrolled out of its scroller or the window, so a popup can close on scroll.
- Flip and shift policies that express the kit's rules exactly (`overflow` flip, `clamp` and `size` fits, start or
  end edge shifts, an align flip with its own padding and test size, a held start, an item cap).
- Anchors inside iframes (UI SDK leaves this out).
- The kit Menu now follows window resize and scroll, which it never did.

## Differences from UI SDK

- No CSS anchor positioning path: placement is always computed (one code path to test).
- Scale from `zoom` or a scaled containing block is not corrected; a translated one is.
- Variables are `--sdk-*`, not `--available-height` and friends.

## `supportsTopLayer()`, `isInTopLayer(el)`

`supportsTopLayer()` is true where elements have `showPopover`, false without a DOM. `isInTopLayer(el)` is true for
an open popover or a modal dialog.

## Checks

- `npx vitest run src/sdk/core/positioning` (pure rules and kit sweeps in `position.test.ts`, the binding in
  `positionBinding.test.tsx`, the hook in `usePosition.test.tsx`).
- The gallery demo `#/tune/sdk#position`: presets, any side, RTL, a boundary, flip on scroll, hidden when the anchor
  leaves the box.
- No WAI-ARIA pattern applies to placement, so there is no `checkPattern` rule set; the popups that use it carry theirs.

# Groups (`core/groups/`)

Connected groups: cards that sit 4px apart and read as one shape. This family answers three questions, as pure math or a
small store-backed helper: which corner of each member is on the group's outline, how many columns a group takes,
and how a person's saved member order meets the ids a page shows now. There is no UI SDK equivalent (ACC-own).

Class names stay in the kit: `src/ui/shared/calm/statusGroup.ts` maps corners to `rounded-{ss,se,es,ee}-{card,small}`
with every breakpoint variant spelled out, and `tileGroup.ts` keeps `ACC_TILE_GROUP` and `useTileGroup`'s
`cornersOf`. Both call this family.

## When to use it

| Task | Use |
| :--- | :--- |
| Corners of a member in a grid of cards 4px apart | `groupOuterCorners(index, count, columns, below?, above?)` |
| A full-width card under the grid (cluster tail) | `groupTailOuterCorners(count, columns)`, and `below: true` on the members |
| One or more full-width lead cards over the grid | `groupLeadOuterCorners`, `groupLeadStackOuterCorners`, and `above: true` |
| Corners at a breakpoint and on a phone stack | `groupCornerPlan(layout, (columns) => corners)` |
| Assert a whole group's outline (4 corners, 5 with a step) | `groupShape({ count, columns, leads, tail })` |
| No row with an empty slot: rows, spans, the tail at any place, four outer corners | `groupFillOf(count, columns, tail?, tailAt?)`, `groupFillCorners(fill, above?, below?)`, `groupFillRowOf(fill, index)` (`groupFill.ts`); `groupFillWord` and `parseGroupFill` write and read a root's `data-sdk-fill`, `groupFillIsFull` checks it. The kit's classes: `statusFillAt` (container-measured, 1..4 columns) and `statusFillOf` (`ui/shared/calm/groupFill.ts`). A gallery or filled tile group: `useTileGroup({ fill: true, below? })` or `TileGroup fill` |
| Inline radii (a ghost, a canvas piece) | `groupCornerStyle(corners, { outer, inner })` (logical properties); the defaults are the kit tokens `GROUP_OUTER_RADIUS` (`var(--acc-card-corner, 24px)`) and `GROUP_INNER_RADIUS` (`var(--sys-shape-corner-small, 8px)`) |
| Read or animate a physical radius | `physicalCorner(corner, isRTL(el))` |
| Tiles whose columns follow the group's own width | `useTileGroup({ count, minWidth })` (React), `createTileGrid` (core) |
| Key metrics columns | `statusColumnsOf(count, 3 \| 4)`, `splitLayout(wide, 2, variant)` |
| 12-track resizable card grids (full-width rows with sibling adjustment and tail ghost card) | `fillSpanRows`, `adjustRowSpansOnResize`, `ALL_CARD_SPAN_STEPS`, `RESIZE_SPAN_STEPS`, `spanOuterCorners`, `spanCornerClasses`, `SPAN_GRID_CLASS`, `cardSpanClass`, `ghostCardSpan`, `widthOfSpan` (`cardSpans.ts`), paired with `CardResizeHandle` (`src/ui/shared/CardResizeHandle.tsx`), `SectionGhostCard` (`src/ui/shared/SectionGhostCard.tsx`), and `SectionInlineEditBar` (`src/ui/shared/SectionInlineEditBar.tsx`) |
| A saved member order per page | `createColumnOrder(context, { key, ids, storage, storageKey, policy })` |

## API

```tsx
import { useTileGroup } from '../react/useTileGroup.ts';
import { groupCornerClass, groupTailCornerClass } from '../../ui/shared/calm/statusGroup.ts';
import { ACC_TILE_GROUP } from '../../ui/shared/calm/tileGroup.ts';

// Destructure: the React compiler lint treats every field of an object whose member goes to `ref` as a ref.
const { attach, columns, style, layout } = useTileGroup({ count: tiles.length, minWidth: TILE_MIN_PRESETS.runFigures });
return (
  <div ref={attach} className={ACC_TILE_GROUP} style={style}>
    {tiles.map((tile, i) => (
      <Tile key={tile.id} className={groupCornerClass(i, tiles.length, layout, hasTail)} />
    ))}
  </div>
);
```

```ts
const store = createStore({ saved: [] as string[] });
const order = createColumnOrder(
  { store },
  { key: 'saved', ids: () => shownIds, storage: { read: readPref, write: writePref }, storageKey: `${COLUMN_ORDER_PREFIX}${page}` },
);
order.order(); // saved ids still shown, then new ids
order.set(next, { reason: 'drop' }); // hidden ids keep their place
order.reset();
```

- Corners: `true` means the card corner (24px default, `rounded-card`), `false` the small corner (8px). `ALL_OUTER`
  is a lone card, every member while one is held, and the ghost.
- `GroupLayout` is `{ columns, at?: { variant, columns }, phone? }`. `variant` is opaque to core (the kit passes a
  Tailwind variant such as `min-[900px]`); the phone stack uses `GROUP_PHONE_VARIANT` (`max-sm`). `phone: false` for
  a group that sets its own columns at every width (tiles).
- `createTileGrid(context, { key, count, minWidth?, gap?, width?, onColumnsChange? })` writes the measured width to
  `key`. `observe(el)` measures now and on each resize (ResizeObserver when it exists) and returns its cleanup;
  `context.onDestroy` disconnects every observer. `width` makes it controlled (no measuring).
- `useTileGroup` returns `{ attach, observe, columns, style, corners, layout, grid }`. `attach` is a stable callback
  ref; `observe(el)` is for a host that holds its own ref (the kit's `useTileGroup` does this). A controlled `width`
  or a new `count` shows in the same render.
- `createColumnOrder` options: `value` (controlled saved order: reports, never writes), `onValueChange(order,
  details)` (`details.saved`, `details.cancel()`), `policy`. Presets: `ORDER_COLUMNS` (new ids at the end, hidden ids
  after the shown ones: `useColumnOrder`), `ORDER_SECTIONS` (new ids after their default predecessor, hidden ids in
  their own slot, an order equal to the default stored empty: the Home section stacks).
- Pure helpers: `parseOrder`, `mergeOrder`, `saveOrder`, `emptySlots`, `tileColumnsOf`, `tileColumnsAt`,
  `tilesFitting(width, minWidth, gap)`, `tileGridTemplate(columns)`, `changedCorners`, `cornerMorphOf(feedback)`.

### 12-track resizable card spans (`cardSpans.ts`)

Customizable card sections run on a 12-track responsive desktop grid (`SPAN_GRID_CLASS`: 1 column on phone, 6 tracks at `sm:`, 12 tracks at `min-[900px]:`) with 4px seams:

- **Span steps**: `ALL_CARD_SPAN_STEPS` (`[3, 4, 6, 8, 9, 12]`, mapping via `widthOfSpan` to `'quarter' | 'third' | 'half' | 'two-thirds' | 'three-quarters' | 'full'`) and fine-grained `RESIZE_SPAN_STEPS` (`[3, 4, 5, 6, 7, 8, 9, 12]`).
- **Full-width packing and sibling adjustment**: `fillSpanRows(rawSpans, tracks?, pinned?)` packs rows and expands under-filled rows so every row sums to 12 tracks with zero blanks; `adjustRowSpansOnResize(rawSpans, resizedIndex, targetSpan, minSpan?, tracks?)` shrinks or expands adjacent row siblings fluidly as `CardResizeHandle` (`src/ui/shared/CardResizeHandle.tsx`, built on SDK `useResize`) drags or steps with keys.
- **Inline edit row and commit**: entering inline edit keeps the original card layout unchanged (with `baseSpansFromFill` matching rendered widths on first resize) and reveals the full-width `SectionGhostCard` on its own row below inside `SectionGhostRow` (`src/ui/shared/SectionGhostCard.tsx`), smoothly pushing/pulling lower content while `spanOuterCorners(..., below)` and `spanCornerClasses(..., below)` connect the last row's bottom corners to it. `SectionInlineEditBar` (`src/ui/shared/SectionInlineEditBar.tsx`) commits or snapshot-reverts span edits on Save or Cancel. `GridReflowMotion` (`src/sdk/react/GridReflowMotion.tsx` over `src/sdk/core/motion/gridReflow.ts`) choreographs card deletes, adds, and resizes on the shared critically damped spring.

## ACC numbers

| Name | Value | Source |
| :--- | :--- | :--- |
| `GROUP_GAP_PX` | 4px seam | `ACC_GROUP_GAP_PX` |
| `GROUP_INNER_PX`, `GROUP_OUTER_PX` | 8px small, 24px card corner | `rounded-small`, `rounded-card` |
| `GROUP_CORNER_MORPH` | 150ms `cubic-bezier(0.2, 0, 0, 1)`, 0ms under reduced motion | `ACC_STATUS_MORPH` |
| `GROUP_GLIDE_HOLD_MS` | 170ms (320ms spring less the 150ms morph) | `ConnectedColumns` gliding |
| `TILE_MIN_WIDTH` | 200px | `ACC_TILE_MIN_WIDTH` |
| `TILE_MIN_PRESETS` | page 200, runFigures 132, runFiguresCompact 96, panel 280, scorecard 220 | TrajectoryKpis, AgentPanelBlocks |
| `COLUMN_ORDER_PREFIX` | `acc.columns.` | `useColumnOrder` |

## Edge cases covered

- The short last row's step is a second outer corner; under a tail it becomes a notch (six outer corners).
- A lead over a short first row rounds its bottom end; a lead with no members is the card corner all round.
- Columns past the count collapse to one row; a NaN or infinite count reads as one member, NaN columns as one row.
- An index outside the group warns once (`sdkWarn`, throws under `setSdkStrict(true)`).
- RTL: logical corners mirror by themselves; `physicalCorner` maps them for reads.
- Tiles: one row until measured; a zero, negative or non-finite width fits one tile; no observer survives destroy
  or unmount (StrictMode included).
- Order: duplicates and non-strings dropped, a broken or blocked storage keeps the order for the session, a hidden id
  keeps its place across a save made while it is hidden.

Not applicable: these helpers have no gesture, keys or announcements, so IME, feedback cues and copy do not apply. The
reorder gesture lives in the drag family (`createReorder`), its pattern in `patterns/connected-cards/`.

## Checks

`npx vitest run src/sdk/core/groups` (unit: corners, columns, order; dom: observe, `useTileGroup`), and the kit's
`npx vitest run src/ui/shared/calm src/platform/shared`.
No WAI-ARIA pattern applies to a static connected group; the gallery demo is `#/tune/sdk` (`groups`).

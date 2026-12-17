# Pattern: connected-cards

Two or more cards that read as columns of one subject (two runs compared, charts that share a row, a status card
beside its links) joined as one group, reorderable by a grip in each header. Root: `data-sdk-pattern="connected-cards"`.

## When to use it

- Any two-column card grid of one subject (the site census `connectedColumnsSites.test.ts` requires it).
- A board of cards of one subject (a page whose every card shows one agent's health: charts and tiles at mixed widths,
  each movable): `form="board"` with a `width` on each item (rule 1c). Agent Monitoring is the host.
- Drag a card a screen tall at most (a chart, a tile): `ghost="card"`, so the whole card lifts, goes anywhere and lands
  itself (rules 2 and 2b). Columns that run past the screen (Compare's runs) keep the default header ghost.
- In ACC product code the kit name `ConnectedColumns` (`platform/shared/calm/ConnectedColumns.tsx`) is the same component;
  `useColumnOrder` is `useConnectedCardsOrder`.

## When not to use it

- Key figures: `metric-grid`. Stat tiles that never reorder: `tile-group`. A stack of row cards: `card-stack`.
- A master list and its detail side by side: the two are joined by the group corners without a grip (rule 1b,
  `TrajectoryView`), since the list leads and the detail follows.
- A gallery of separate objects (data sources, extensions): separate cards with `ACC_CARD_GAP`.

## The one import

```ts
import { ConnectedColumns, useColumnOrder } from '../../platform/shared/calm/ConnectedColumns.tsx';
```

The SDK names are `ConnectedCards` and `useConnectedCardsOrder` (`'../../sdk/patterns/connected-cards/ConnectedCards.tsx'`).

## Example

The example is a file in `src/features/<feature>/` and compiles as written
(`src/sdk/docs/__tests__/docsExamples.test.ts`). Its words come from the gallery's demo copy so that it compiles: take
yours from your own `src/copy/` file.

```tsx
import React from 'react';
import { ConnectedColumns, useColumnOrder } from '../../platform/shared/calm/ConnectedColumns.tsx';
import { ACC_CARD_FIGURE, ACC_CARD_TITLE } from '../../ui/shared/card.ts';
import { SDK_DEMO_CONNECTED_CARDS_LABEL } from '../../copy/sdkCards.ts';

interface Run {
  id: string;
  name: string;
  score: string;
}

export const RunColumns: React.FC<{ runs: readonly Run[] }> = ({ runs }) => {
  const [order, setOrder] = useColumnOrder('eval-compare', runs.map((r) => r.id));
  const byId = new Map(runs.map((r) => [r.id, r]));
  return (
    <ConnectedColumns
      id="eval-compare-columns"
      label={SDK_DEMO_CONNECTED_CARDS_LABEL}
      items={order.map((id) => ({ id, label: byId.get(id)?.name ?? id }))}
      onReorder={setOrder}
      renderCard={(item, ctx) => (
        <div className="flex flex-col gap-2">
          <div data-acc-col-head="" className="flex items-center gap-2">
            <h3 className={ACC_CARD_TITLE}>{item.label}</h3>
            <span className="ms-auto flex">{ctx.handle}</span>
          </div>
          <span className={ACC_CARD_FIGURE}>{byId.get(item.id)?.score}</span>
        </div>
      )}
    />
  );
};
```

## A board of cards, each lifted whole

`form="board"` lays the cards out in one wrapping row at their widths (`full`, `half`, `third`; under `lg` a half card
takes its row and a third card half a row). A row the next card does not fit in widens its cards, so the outline is one
rectangle and `ctx.corners` carries its corners (`boardCornerClasses`). Every card has a grip, full-width ones too.

```tsx
import React from 'react';
import { ConnectedColumns, useColumnOrder } from '../../platform/shared/calm/ConnectedColumns.tsx';
import type { BoardWidth } from '../../sdk/patterns/connected-cards/board.ts';
import { cn } from '../../lib/utils.ts';
import { ACC_CARD, ACC_CARD_FIGURE, ACC_CARD_HEADER, ACC_CARD_TITLE } from '../../ui/shared/card.ts';
import { SDK_DEMO_CONNECTED_BOARD_LABEL } from '../../copy/sdkConnectedBoard.ts';

interface Figure {
  id: string;
  name: string;
  value: string;
  width: BoardWidth;
}

export const HealthBoard: React.FC<{ figures: readonly Figure[] }> = ({ figures }) => {
  const [order, setOrder] = useColumnOrder('agent-health', figures.map((f) => f.id));
  const byId = new Map(figures.map((f) => [f.id, f]));
  return (
    <ConnectedColumns
      id="agent-health-board"
      label={SDK_DEMO_CONNECTED_BOARD_LABEL}
      items={order.map((id) => ({ id, label: byId.get(id)?.name ?? id, width: byId.get(id)?.width ?? 'full' }))}
      onReorder={setOrder}
      form="board"
      frame="host"
      ghost="card"
      renderCard={(item, ctx) => (
        <div className={cn(ACC_CARD, 'flex-1', ctx.corners)}>
          <div className={cn(ACC_CARD_HEADER, 'justify-between gap-4')}>
            <h3 className={ACC_CARD_TITLE}>{item.label}</h3>
            {ctx.handle}
          </div>
          <span className={ACC_CARD_FIGURE}>{byId.get(item.id)?.value}</span>
        </div>
      )}
    />
  );
};
```

With `ghost="card"` a pointer drag lifts the whole card: a copy at its slot's size (`liftedCopyOf`, canvases kept, no
ids) on glow 1 with the card corner, leaning and lifting with the drag's speed, sized by its longer side. It goes
wherever the pointer takes it (no bounds). Cards whose slot changes size on the way grow or shrink on the glide's
spring, laid out at every step (`flip.size`). On the drop the card itself takes over from the float where it was let go
and the drop spring (`core/motion/dropSpring.ts`: critically damped, a half-second response, 450 to 900ms) carries it
into its slot at the release's speed, its corners forming the seams on the way (`landCard`). Escape lands it home at
rest speed. Reduced motion: every place and size changes at once.

## What it gives you

| Part | Treatment |
| :--- | :--- |
| Group | a named list, 4px seams, one equal column per card (or `layout` with `columnsClassName`), optional shared rows (`rows`, CSS subgrid) |
| Corners | the card corner on the outline, UI kit small at a seam; `frame="section"` draws the in-page card, `frame="host"` hands you `ctx.corners` |
| Lead | `lead` joins a full-width card over the columns by the same seam; it never moves and is never a drop slot |
| Grip | a 20px slot at the header line's end (`ctx.handle`, or `handlePlacement="corner"`), shown on hover and focus; no grip for a lone card |
| Drag | mouse or pen, 6px slop; touch keeps the order. A compact ghost (the header on a float) leans, stays over the group and on screen, and lands in the header; the slot nearest the pointer opens. `ghost="card"`: the whole card lifts, goes anywhere and lands itself on the drop spring |
| Board | `form="board"`: one wrapping row at each item's `width`, the rows filled, the rectangle's corners in `ctx.corners`, a grip on every card |
| Size glide | a card whose slot changes size on a reorder grows or shrinks to it on the 320ms spring, its slot holding the row's height |
| Held and glide | every card and the lead take the card corner while held, and while a host reorder (Swap, Back) glides; the seams form as they land |
| Sound, keys, region | as `metric-grid`: trigger, nudge, rest; arrows, Home, End with focus kept; "Run A moved to 2 of 2" |
| Saved order | `useConnectedCardsOrder(key, ids)`: `acc.columns.<key>` through `createColumnOrder` (new ids where the host lists them, hidden ids keep their place). A new `key` reads and writes that key's order |

It runs on `useReorder` with the `columns` preset, the group corners and `createColumnOrder`. Its contract is
`connectedCardsTreatment`; mark each card's header with `data-acc-col-head` so the slot, the ghost start and the landing
use it.

## Do not hand-build

- Two cards side by side with `gap-4` and full corners: that is one group with a 4px seam.
- Your own drag, ghost, FLIP glide, `BeforeCommit` read, sound or `localStorage` order for columns.
- A board's rows, flex bases, widths or corner classes, a lifted copy of a card, a size animation or a landing of your
  own: `form="board"` and `ghost="card"` own them.
- Layout props carry layout classes only (`columnsClassName`, `roomClassName`, `itemClassName`, `className`): never a
  gap, a corner or a surface.

## Checks

- `connectedCardsTreatment` with `checkTreatment(root, connectedCardsTreatment)`: the named list, the 4px seam, the
  frame's surface, padding and four corner radii, the grip's class, hint and reorder handle.
- `connectedCardsHostTreatment` (`frame="host"`, `data-sdk-variant="host"`): the same list, seam and grip, without the
  owner's frame, which the host's own card replaces; a group of one card draws no grip.
- `connectedCardsBoardTreatment` (`data-sdk-variant="board"`): the wrapping row, 4px seams on both axes, each card's
  width and grip. `connectedCardsLiftTreatment` (`data-sdk-variant="lift"`, the float while a card is held): glow 1, the
  card corner, fixed above the nav, inert. Behavior: `patterns/connected-cards/__tests__/cardLift.test.tsx`.
- `groupCornerIssues` (`patterns/tile-group/groupCornerAudit.ts`) over `[data-sdk-part="connected-cards-frame"]`: in a
  browser, which corner takes which token. A host-framed group has no such part, so the audit does not read its corners.
- A design guard test: every two-column card grid in the product is this owner or
  listed with its reason; no grid of in-page cards is laid out by hand.
- Demo: `#/tune/sdk`, sections Connected cards (`connectedCards.demo.tsx`) and Connected cards: board
  (`connectedBoard.demo.tsx`).

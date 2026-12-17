# Pattern: object card (`patterns/object-card/`)

One card for one object that has a state (a data source, a capability, a finding, an extension on an agent), the same on
every page that shows such objects (Design spec: "here is the treatment for the card, and keep that consistent across the different pages").

## When to use it

| You have | Use |
| :--- | :--- |
| Objects with a state, each with a few parts that are done or open, and one next step | `ObjectCard`, in an `ObjectCardGallery` when there are several |
| Figures that sum up a subject (KPI tiles, metric cards) | Not this. `TileGroup` (`patterns-tile-group.md`) or a Key metrics section (`patterns-metric-grid.md`) |
| Records in columns | Not this. `Table` (`patterns-table.md`) |
| Choices in a form (option cards) | Not this. |

## The one import

```tsx
import { ObjectCard, ObjectCardGallery } from '../../sdk/patterns/object-card/ObjectCard.tsx';
```

Also exported from `src/sdk/patterns/index.ts`. The drawing is the kit's (`src/ui/shared/ObjectCard.tsx`, same props),
since the kit may not import a pattern; screens import this pattern.

## Example

```tsx
import React from 'react';
import { ObjectCard, ObjectCardGallery } from '../../sdk/patterns/object-card/ObjectCard.tsx';
import { SDK_OBJECT_CARD_DEMO as CARDS } from '../../copy/sdkObjectCard.ts';

export const Sources: React.FC<{ onSetUp: (id: string) => void }> = ({ onSetUp }) => (
  <ObjectCardGallery id="my-sources" count={CARDS.length} minWidth={440}>
    {({ index, className, style }) => {
      const card = CARDS[index];
      return (
        <ObjectCard
          key={card.id}
          id={`my-source-${card.id}`}
          title={card.title}
          summary={{ meta: card.kind, lines: [card.feeds] }}
          status={card.status}
          items={card.items.map((item) => ({
            id: item.id,
            label: item.label,
            state: { done: item.done, label: item.state },
            hover: { meta: item.meta, lines: [item.line], actions: [{ label: item.action, onClick: () => onSetUp(card.id) }] },
          }))}
          cta={{ label: card.cta, onClick: () => onSetUp(card.id) }}
          className={className}
          style={style}
        />
      );
    }}
  </ObjectCardGallery>
);
```

## Anatomy (what the owner draws)

- **Title** at the top start, alone, in the card title style. What the object is (its kind, what it feeds, a note)
  opens from the title on hover and keyboard focus (`summary`), never as a subtitle, a tag or a caption.
- **Status**: one 8px dot in the top end corner. Its tooltip and accessible name say the state in words (`status.label`).
- **Body**: a list, one line per item (`items`). An item leads with its mark: done (muted check), open (a ring in the
  status tone), or a bullet when it has no state. Its details and its own actions (at most two, the primary first) sit in
  its hover card, the hover card form for per-item actions (`HoverDialogFloat`, `patterns-hover-card.md`): a key on the
  item moves focus into the card, Escape hands it back. A link action opens a new tab.
- **Footer**: one CTA, the card button, on the start edge at the card's foot. Every card of a gallery keeps the slot;
  only its label follows the state. A CTA that reads alike across a gallery names its object (`cta.ariaLabel`); a toggle
  sets `cta.pressed`.
- **Gallery**: `ObjectCardGallery` lays the cards as one connected group on the kit tile group with `fill`: 4px seams,
  small inner corners, a short last row filled. Give each card its slot's
  `className` and `style`; join a class of your own after the slot's (a selected outline).

## Never hand-build these

- A subtitle, a tag or a caption under or beside the title. Put it in `summary`.
- A status word or pill beside the dot.
- A table, label | value rows or a metric strip in the body. Use items, and put the details in their hover cards.
- A second CTA or a CTA row of your own. An item's action is in its hover card.
- A grid or a `useTileGroup` of your own around object cards. Use `ObjectCardGallery`.
- `role="dialog"` on an item's card. The owner draws the hover card form.

## Prove it

The contract is `treatment.ts` (`objectCardTreatment`): the title alone in the header, the dot named with no words,
the list of items, the footer last, no table, no line of text under the header. The test is
`__tests__/objectCardPattern.test.tsx`, which also fails a screen that imports the kit file or lays its own tile group
around object cards. The demo is on `#/tune/sdk` (`gallery/demos/objectCard.demo.tsx`). Hosts today: Data sources,
the not-ready source card, the agent Overview's extension cards, the harness capability cards, the evidence findings,
and `/views/new` (`src/features/views/NewViewPage.tsx`, which uses a 6-card `ObjectCardGallery` blueprint picker with
`BlueprintSchematic` layout previews).

```tsx
// File: src/features/<feature>/__tests__/sourcesChecks.ts
import { expect } from 'vitest';
import { checkTreatment } from '../../../sdk/testing/index.ts';
import { objectCardTreatment } from '../../../sdk/patterns/object-card/treatment.ts';

export function expectObjectCards(gallery: HTMLElement): void {
  expect(checkTreatment(gallery, objectCardTreatment).failures).toEqual([]);
}
```

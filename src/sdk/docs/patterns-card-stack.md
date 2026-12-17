# Pattern: card stack (`patterns/card-stack/`)

A vertical stack of row cards of one subject, such as Needs attention's to-do stack or a list of signals: one
connected stack (cards 4px apart, the card corner on the stack's top and bottom corners, UI kit small (8px) where two
cards meet), a one-line headline on each card, and the same three-slot run at each card's end: the primary action, one
icon-only action, then More.

## When to use it

| You have | Use |
| :--- | :--- |
| Items of one kind the person acts on one by one (to-dos, signals, alerts) | `CardStack` with one `CardStackItem` per item |
| Records the person scans, sorts and filters in columns | Not this. Use `Table` (`patterns-table.md`) |
| Stat tiles that sum up one subject | Not this. Use `tile-group` (`patterns-tile-group.md`) |
| Independent cards of different kinds | Not this. Separate cards with `ACC_CARD_GAP` (16px) |

## The one import

```tsx
import { CARD_STACK_AT_REST, CardStack, CardStackItem } from '../../sdk/patterns/card-stack/CardStack.tsx';
```

Also exported from `src/sdk/index.ts` (adjust the `../` to your file).

## Example

The example is a file in `src/features/<feature>/` and compiles as written
(`src/sdk/docs/__tests__/docsExamples.test.ts`). Its words come from the gallery's demo copy so that it compiles: take
yours from your own `src/copy/` file.

```tsx
import React from 'react';
import { CARD_STACK_AT_REST, CardStack, CardStackItem } from '../../sdk/patterns/card-stack/CardStack.tsx';
import {
  SDK_DEMO_CARD_STACK_DEFER,
  SDK_DEMO_CARD_STACK_DONE,
  SDK_DEMO_CARD_STACK_LABEL,
  sdkDemoCardStackDoneAria,
  sdkDemoCardStackMoreAria,
} from '../../copy/sdkTiles.ts';

interface Todo {
  id: string;
  headline: string;
  cta: string;
  glyph: string;
}

export const AttentionStack: React.FC<{
  items: readonly Todo[];
  onOpen: (item: Todo) => void;
  onDone: (item: Todo) => void;
  onDefer: (item: Todo) => void;
}> = ({ items, onOpen, onDone, onDefer }) => (
  <CardStack id="acc-home-attention-list" label={SDK_DEMO_CARD_STACK_LABEL} initialCount={CARD_STACK_AT_REST}>
    {items.map((item) => (
      <CardStackItem
        key={item.id}
        id={`acc-attention-${item.id}`}
        title={item.headline}
        primary={{ id: `acc-attention-${item.id}-open`, label: item.cta, icon: item.glyph, onClick: () => onOpen(item) }}
        secondary={{
          id: `acc-attention-${item.id}-done`,
          icon: 'check',
          label: sdkDemoCardStackDoneAria(item.headline),
          tooltip: SDK_DEMO_CARD_STACK_DONE,
          onClick: () => onDone(item),
        }}
        more={{
          label: sdkDemoCardStackMoreAria(item.headline),
          items: [{ id: `acc-attention-${item.id}-defer`, label: SDK_DEMO_CARD_STACK_DEFER, onSelect: () => onDefer(item) }],
        }}
      />
    ))}
  </CardStack>
);
```

## Props of `CardStack`

| Prop | Meaning |
| :--- | :--- |
| `id` | Optional DOM id for the `<ul>`. Part ids derive from it: `<id>-more` (Show more), `<id>-less` (quiet Show less), `<id>-foot`. |
| `label` | The stack's accessible name ("Needs attention", "Security signals"). |
| `initialCount` | Items shown at rest before the closing pagination card. Pass `CARD_STACK_AT_REST` (3) to paginate incrementally by `CARD_STACK_PAGE_SIZE` (5) per `Show more` click, paired with a quiet `Show less` collapse action once expanded. Omit to render all items without pagination. |
| `pageSize` | Items added per `Show more` press. Defaults to `CARD_STACK_PAGE_SIZE` (5); any other value warns in dev (throws under `setSdkStrict`) and fails `cardStackTreatment` and `cardStackShowMoreIssues`. |
| `footerEnd` | Optional content in `<id>-foot` under the stack, end-aligned (e.g. `N done` + `Undo`), kept visible even at 0 items so Undo stays reachable. Show more / Show less never sits here. |

## Props of `CardStackItem`

| Prop | Meaning |
| :--- | :--- |
| `id` | The card's DOM id. More's trigger is `<id>-more`. |
| `title` | The headline: one line of Emphasized Body M, end-truncated. Name the agent and what is wrong, no verb. |
| `lead` | A status mark on the headline's line (`StatusShape`). Optional. |
| `children` | Detail lines under the headline, for a record that has them (a signal's reason). Leave them out for a to-do. |
| `primary` | `{ id, label, icon?, ariaLabel?, onClick, disabled?, reason?, data? }`: the card button (secondary treatment, never the accent). Its words name where it lands. With `disabled` and `reason`, it keeps its slot and its focus (`aria-disabled`) and says the reason in its tooltip. |
| `secondary` | `{ id, icon, label, tooltip?, onClick, disabled?, reason?, data? }`: the one icon-only action. With `disabled` and `reason`, it keeps focus and its tooltip says why. |
| `more` | `{ label?, items }`: every other action, as `MoreMenu` items (`more_vert`). |
| `onOpen`, `openLabel` | The card opens its target. The headline becomes the link (named `openLabel`), and its hit area stretches over the card under the run, so a press anywhere on the card opens it. Plain Enter on the headline opens it; Space does not (a link takes Enter only). ArrowUp and ArrowDown move between the stack's headlines. The card itself stays a plain article, so its buttons are never inside a link. |
| `data`, `runData` | `data-*` attributes the host keeps on the card, or on its run, for its tests (`data-acc-signal-row`, `data-attention-actions`). |

## What it does for you

- Corners by position on one column; a lone card takes the card corner all round. The stack never clips.
- The run is the same three slots on every card in every state. An action the person can't take stays in its slot,
  disabled, so nothing moves when a state changes.
- The card frame on every card (surface-bright with its edge, 16px padding), and the card hover layer and focus ring
  when the card opens something. The focus ring is on the card, drawn while its headline link has keyboard focus.
- Every key pressed on the run reaches the page (Escape, shortcuts, a list above it). Nothing stops them.
- Smooth inline vertical expansion and collapse: `CardStack` mounts `InlineExpandMotion`
  (`src/sdk/react/InlineExpandMotion.tsx` over `ACC_INLINE_EXPAND`) directly on its `<ul>` with its closing
  `CardStackShowMoreCard` slot pinned to the moving bottom edge (`tailRef`), so `Show more` and `Show less` glide
  vertically in lockstep with everything below the stack, fade items in place without slicing text, retarget mid-flight,
  and synchronize collapse scroll anchoring while honoring `prefers-reduced-motion`.

## Show more and quiet Show less in the stack

A paginated stack (`initialCount`) ends with `CardStackShowMoreCard`, which `CardStack` draws itself as the last
card inside its list: it takes `ACC_CARD_SURFACE`, the 4px stack gap and connected bottom corners (`iioo`), with
compact content-driven padding (`py-3` for a single button, `py-1.5` when partially expanded with `Show more` and quiet
`Show less` side by side). Only `footerEnd` (Undo) renders in `<id>-foot` under the stack. Hosts pass
`initialCount={CARD_STACK_AT_REST}` and any Undo row as `footerEnd`; data table feet use `ProgressiveShowMoreControls`
(`scrollAnchorOnCollapse`) inside `TableFoot`, never a custom button of their own.

## Several sources, one stack

When one subject has items from two sources (such as waiting approvals and open signals), put every item in one
`CardStack`, never two stacks one under the other (see the gallery demo `src/sdk/gallery/demos/cardStack.demo.tsx`).

## Incremental Show more

When a `CardStack` paginates (`initialCount`, typically `CARD_STACK_AT_REST` = 3), every
press of `Show more` loads `CARD_STACK_PAGE_SIZE` (5) additional items at a time, never dumping the entire queue in
one click. Once expanded beyond `initialCount`, a quiet `Show less` button renders beside `Show more` (or alone once
all items are visible) to collapse back to `initialCount`, scrolling the section top back into view if needed and
restoring focus to `Show more`. When all remaining items load on a `Show more` click, keyboard focus moves to the first
newly revealed card. The labels are always bare `"Show more"` and `"Show less"` with no inline counts (`copyTerms.test.ts`).

## When there is nothing that needs attention

`CardStack` with zero items (and no `footerEnd`) returns `null` (never
an empty `<ul>`). When a section exists only to surface items that need attention (Needs attention, alerts, waiting
approvals) and there are no items, no read errors and no active Undo footer, omit the entire section (`SectionHeader`
with `empty` and `hideWhenEmpty`, or omit the group as `GenerativeHome.tsx` (retired) did). Never render a section
header over a "Nothing needs attention" line.

## Do not hand-build

- A `flex-col gap-2` (or `gap-3`) of `ACC_CARD` row cards. The seam and the corners are the stack's.
- A run of four or five labeled buttons and links. One primary, one icon-only action, More.
- An accent primary in a list item, or squared text links beside pill buttons.
- A wrapper card around the stack, or column headers over it.
- `role="link"` or `tabIndex` on the card, or a click handler on a card that holds buttons. Use `onOpen`.
- `onKeyDown={(e) => e.stopPropagation()}` on the run. The run's keys must reach the page.
- Two stacks of the same subject, one under the other.
- A hand-rolled `Show more` toggle beside a `CardStack`, a Show more pill in the stack's foot, or an `expanded` boolean
  that reveals every item at once. Pass `initialCount={CARD_STACK_AT_REST}` so `CardStack` draws its closing
  `CardStackShowMoreCard` and loads `CARD_STACK_PAGE_SIZE` (5) at a time.

## Checks

- `cardStackTreatment` (`patterns/card-stack/treatment.ts`) with `checkTreatment(root, cardStackTreatment)`: the seam
  class and computed 4px gap, the card surface and padding, the corner word and computed radii, the one-line title,
  the card button primary, the named icon-only action, and `data-sdk-page-size="5"` on every paginated stack.
- `cardStackRunIssues(root)`: lists every card whose run is not exactly primary, secondary, More, in that order.
- `cardStackShowMoreIssues(root)`: verifies every paginated `CardStack` uses `CARD_STACK_PAGE_SIZE` (5), its Show
  more and quiet Show less live inside the closing `card-stack-show-more-card` inside the list with bare
  `"Show more"` / `"Show less"` copy, and has no hand-rolled pagination button outside the stack or in its foot.
- `groupCornerIssues(cards)` (`patterns/tile-group/groupCornerAudit.ts`): every corner on the stack's outline takes
  the card corner and every seam corner takes UI kit small. A fact sees one value at a time, so it can't say which.
- The contract fails a card that carries `role` or `tabindex` (a card made into a link around its buttons).
- Demo: `#/tune/sdk`, section Card stack.

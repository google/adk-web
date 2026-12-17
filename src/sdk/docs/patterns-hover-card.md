# Pattern: hover card (`patterns/hover-card/`)

What stands behind a name, a figure or a cell: a small card that opens at once when the pointer rests on its trigger or
keyboard focus lands on it. One owner draws its anatomy (header, body, foot) and its behavior (timing, one card at a
time, the keyboard path, the screen reader path).

## When to use it

| You have | Use |
| :--- | :--- |
| A name, a figure or a short label with more to say on a rest (an owner, a metric, a status) | `HoverCard` from this pattern |
| A host that already draws its trigger and keeps its own open state (a map, a table provider) | The kit owner: `useHover` or `useHoverCard` with `HoverFloat` and the parts in `src/ui/shared/calm/hoverCard.tsx` |
| One line that names an icon-only control | Not this. A tooltip: `HeaderIconButton` (built in) or the kit `Tooltip` |
| A panel a press opens, with fields or a list | Not this. A popover: `usePopup(popoverPreset)` (`popups.md`) |
| A menu that opens on a rest | Not this. `useHoverMenu` in `hoverCard.tsx` |
| Facts about a figure or an object (a basis, a coverage, a window, a model) | `HoverCard` with `subtitle` and `bullets`; named facts through `factLinesOf` (below) |
| A status card's provenance (basis, coverage, window, counts, signal reason) | `provenanceHoverOf` (`src/platform/metrics/readout/provenanceHover.ts`), the one builder; a fleet metric through `fleetMetricHoverOf` |
| Many triggers (a list's items, a table's cells) whose cards hold actions | `HoverDialogFloat` with `useHover`, exported here (below) |

## The one import

```tsx
import { HoverCard } from '../../sdk/patterns/hover-card/HoverCard.tsx';
```

Also exported from `src/sdk/index.ts` (and `src/sdk/patterns/index.ts`).

## Example

The example is a file in `src/features/<feature>/` and compiles as written
(`src/sdk/docs/__tests__/docsExamples.test.ts`). Its words come from the gallery's demo copy so that it compiles: take
yours from your own `src/copy/` file.

```tsx
import React from 'react';
import { HoverCard } from '../../sdk/patterns/hover-card/HoverCard.tsx';
import { Avatar } from '../../ui/foundation/Avatar.tsx';
import { ACC_FOCUS_RING } from '../../ui/shared/hoverInk.ts';
import { SDK_HOVER_DEMO_BODY, SDK_HOVER_DEMO_CHAT, SDK_HOVER_DEMO_EMAIL } from '../../copy/sdkHover.ts';

interface Owner {
  name: string;
  team: string;
  email: string;
}

/** A name in ink: a real button, so the keyboard reaches the card. */
const NAME = `rounded-extra-small body-medium text-ui-on-surface ${ACC_FOCUS_RING}`;

export const OwnerName: React.FC<{ owner: Owner; onChat: () => void; onOpen: () => void }> = ({ owner, onChat, onOpen }) => (
  <HoverCard
    title={owner.name}
    meta={[owner.team, owner.email]}
    lead={<Avatar alt={owner.name} size={32} decorative className="mt-1 self-start" />}
    actions={[
      { label: SDK_HOVER_DEMO_CHAT, icon: 'chat', onPress: onChat },
      { label: SDK_HOVER_DEMO_EMAIL, href: `mailto:${owner.email}` }, // a destination is a link
    ]}
    trigger={(_props, merge) => (
      // A handler of your own (a press opens the owner's page) goes through `merge`, so the card's handlers stay.
      <button type="button" {...merge({ onClick: onOpen })} className={NAME}>
        {owner.name}
      </button>
    )}
  >
    {SDK_HOVER_DEMO_BODY}
  </HoverCard>
);
```

A trigger with no ref or handler of its own spreads `props` (`{...props}`). With a ref, a handler or an
`aria-describedby` of its own, it spreads `merge({ ref, onClick, ... })` as above: a plain `{...props} onClick={...}`,
or your props after `merge`, would replace the card's handler. The owner puts the card's back beside yours and warns
in development, naming `merge`. Write `merge` so the warning stays quiet.

## Props

| Prop | Meaning |
| :--- | :--- |
| `trigger` | `(props, merge) => element`. Spread `props` on a focusable element: a `button` or a link. With a ref, handlers or an `aria-describedby` of your own, spread `merge({ ref, onFocus, ... })` instead. |
| `title` | What the card is about. Every card has one. It names the dialog. |
| `subtitle` | One line under the title that says what the card describes (a window, a run: "Latest run: …"), Body S muted. A named part of the header (`data-sdk-part="hover-card-subtitle"`). The title line holds the title alone. |
| `meta`, `status`, `lead` | The header's muted lines under the title (after the subtitle; the first line is the subtitle when `subtitle` is not set), a status at the title line's end, a mark beside the text. |
| `children`, `bullets` | The body: plain Body S lines (`children`), or facts as bullets (`bullets`, `HoverBullets`). Never label and value rows, and never icons, glyphs, or inline SVGs. The body describes the trigger while the card shows. |
| `actions` | At most two non-redundant actions. The first is the primary on the gray pill, the second a quiet text action only when it does not duplicate an action already inside the primary CTA's modal or destination. An action with `href` is a link (`<a href>`, same look; `newTab` opens a new tab, `onPress` is then optional); never call `window.open` from `onPress`. A press closes the card unless `keepOpen`. |
| `align` | The trigger edge the card lines up with: `start` (default) or `end`. |
| (class) `HOVER_CARD_FIGURE_TRIGGER` | A figure as the trigger (a summary tile's total, a spend figure): a button drawn as the plain figure, no fill, no move. |
| `interactive` | `false` for a card with no action that lies over other hover targets (a Monitoring summary tile's card over its trend): it takes no pointer, so the pointer reaches what is under it and the card closes once the pointer leaves the trigger. A card with actions keeps the pointer. Default `true`. |
| `open`, `defaultOpen`, `onOpenChange` | Control it, as any popup (`popups.md`). |

## What it does for you

- Opens at once on a resting pointer, in its final state. Leaving waits 100ms, so the pointer can travel into the card,
  and the card stays while the pointer stays on it. Then a 100ms fade; a pointer that reaches the card while it fades
  keeps it (kit owner). Escape, a press outside, a scroll or another hover surface take it down at once. After a scroll,
  the next real pointer move inside the trigger opens it again.
- Layers: the card sits on the float layer (`ACC_HOVER_LAYER`, the menus' layer), so a card opened inside a dialog or
  sheet shows over it. One Escape closes the top float only: with a card or a tooltip open in a dialog, the first Escape
  closes the card or the tooltip, and the dialog stays with focus where it was.
- One hover surface on the page: the card takes the page's one hover slot, the SDK's (`core/popups/hover.ts`). A kit
  hover card, a kit tooltip or another card goes as it opens, and it glides from a neighbour that showed just before.
- A pointer that opened it and leaves never moves focus: the trigger shows no focus ring after a plain hover.
- Keyboard: focus on the trigger opens it and keeps focus on the trigger. Tab goes into its actions, Shift+Tab comes
  back, Tab past the last action closes it and moves on. Escape closes it with focus on the trigger.
- Screen readers: the card is a non-modal dialog named by its title, never `aria-hidden`. The trigger points at it with
  `aria-details` and is described by its body.
- The frame and the type set: `ACC_HOVER_CARD` (the float surface, 12px corners, 16px padding), the title in
  Emphasized Body M, the body in Body S, actions in Body M. As wide as its words, up to 293px.

## The body: text, never a table

Design spec on the Key metrics card's hover: "For the content, just use a bullet points treatment; no need to have
this table view … For all the context menus, I only want to have a header, occasionally you can have a subtitle, but
then there's the body text. Try to avoid too many different variations and layout in the hover menu."

- Every hover card reads: the title, an optional subtitle (`subtitle`: a window, a run, a team), the body, and at most
  two actions.
- The body is plain text: one or more lines, or `bullets` when it lists facts. A bullet is a 4px dot in muted ink on the
  content edge, its words 8px after it, 4px between bullets; a single fact is a plain line. A fact that needs a name says
  it in its words ("Fleet median: 980 ms", "0.5% in the prior 7 days", "Up 4.2% vs prior 7 days").
- **No icons or glyphs in body text.** Never put `<Icon>`, symbol fonts, or
  inline SVGs inside `HoverBody` or `HoverBullets`. Icons stay on foot actions (`HoverAction`, `HoverLink`) and header
  leads (`Avatar`). `treatment.ts` (`noBodyIcons`), `HoverBody` (`sdkWarn`), and `expectHoverAnatomy` all reject icons
  in body text.
- No label and value rows, no figure or chart that repeats the trigger, and no footnote under the body (the Key metrics
  card's caveat line left).
- The one table/diagram kept: the agents table's Stage card (`LifecycleMini`), its ring beside its stage rows (its stage
  text rows still carry no icons).
- No line of text in the foot: the foot holds actions only, and never a second CTA that duplicates what the primary
  CTA's modal or destination already holds.
- The contract states it: `treatment.ts` fails a body with a table, label and value rows, icons/SVGs, or a list that is
  not the bullets' own, a foot with words of its own, and any part out of the order header, body, foot. The kit's
  anatomy helper (`src/ui/shared/calm/__tests__/hoverAnatomy.ts`, `expectHoverAnatomy`) holds every kit card to the same
  facts, with the Stage card (`data-lifecycle-mini-card`) as its one named exception.
- Tests: `src/ui/shared/calm/__tests__/hoverCardBody.test.tsx` renders each owner that drew rows;
  `src/ui/shared/calm/__tests__/hoverCardRenderedCensus.test.tsx` opens every form and finds each card by what it
  renders, then holds it to the anatomy; `__tests__/hoverCardForms.test.tsx` proves the forms below.

## Facts as lines

A fact that needs a name states it on its line: "Coverage: 343 of 354 agents". `factLinesOf(facts, name)` turns named
facts into bullets for `HoverBullets` or the card's `bullets`: the name, the colon and the value in one ink, one column.
Never a label column.

```tsx
import React from 'react';
import { HoverCard, factLinesOf } from '../../sdk/patterns/hover-card/HoverCard.tsx';
import { ACC_FOCUS_RING } from '../../ui/shared/hoverInk.ts';
import { SDK_HOVER_FACTS_DEMO as D } from '../../copy/sdkHover.ts';

export const ErrorRateFigure: React.FC = () => (
  <HoverCard
    title={D.title}
    subtitle={D.subtitle}
    bullets={factLinesOf(D.facts, 'error-rate')}
    trigger={(props) => (
      <button type="button" {...props} className={`rounded-extra-small body-medium text-ui-on-surface ${ACC_FOCUS_RING}`}>
        {D.trigger}
      </button>
    )}
  />
);
```

A status card's provenance (Key metrics, Manager Home, Monitoring's summary tiles) is never written by hand:
`provenanceHoverOf` returns the card (the window as the subtitle; counts, basis, coverage, the prior figure, and an
optional signal `reason` (`data-acc-readout-reason`, as used by Overview's Vulnerabilities card in
`src/platform/metrics/overviewMetrics.ts`) as bullets, in that order), and the card's figure line prints none of them.

## Actions per item: one shared card (`HoverDialogFloat`)

A list or a table whose items each open a card with actions (an object card's items, the fleet tables' owner card)
keeps one card for all of them: `useHover` for the open state and `HoverDialogFloat` for the float, both exported from
this pattern. The form is the non-modal dialog (its role from `hoverCardPreset`, named by `label`), so the host writes
no `role="dialog"`, focus move or document listener:

- `focusInto`: a key on the item moves focus to the card's first action once it shows; `onFocused` runs then.
- `onTabOut`: Tab past the last action or Shift+Tab before the first; the host closes and refocuses the item.
- Escape: `useHover({ onEscape })` closes it and the host hands focus back.
- A press outside: `useHover({ closeOnOutsidePress: () => true, contains })` on the SDK layer stack.
- The pointer bridge, the grace and the hand-off between items are `useHover`'s, as for any kit card.

The card inside keeps the anatomy: `ACC_HOVER_CARD` with `HoverHeader`, `HoverBody` and `HoverFoot`. The gallery demo
`src/sdk/gallery/demos/hoverCardActions.demo.tsx` is a complete host to copy.

## Never hand-build these

- A card in a portal of your own with `onPointerEnter` timers. The timing, the slot and the keyboard path are the
  owner's.
- `aria-hidden` on a hover card, or a card the trigger does not reference.
- A type size, padding, corner, divider or fill of a card's own. A third action, or an action in the header. The
  contract (`treatment.ts`) fails each of these.
- A label and value table in the body (`dl`, a grid of two columns, rows set apart to the two ends). Write the facts as
  `bullets`.
- Icons, glyphs, or inline SVGs inside a hover card's body text. Express severity or trend
  direction in words.
- A secondary CTA in the foot that duplicates an action already inside the primary CTA's modal or destination
  (such as `Copy CLI command` beside `Register agent`).
- A button whose press calls `window.open`. A destination is an action with `href`.
- A `z-index` of your own on a card. The float layer is the owner's.
- A trigger that is a `span` or a `div`. A trigger takes focus, or the keyboard never reaches the card.

## Kit hover cards (hosts that keep their own state)

The kit owner (`src/ui/shared/calm/hoverCard.tsx`) is the adapter for hosts that drive their own triggers: `useHover`,
`useHoverCard`, `HoverFloat`, `HoverCard` (kit), and the parts. It runs on the SDK's hover slot and quiet state, so it
keeps the same rules: `HoverFloat` describes its anchor while it shows (`describes`, default on), and a host gives its
trigger a Tab stop and opens the card on `:focus-visible`. The census guard
(`src/ui/shared/calm/__tests__/hoverCardCensus.test.ts`) fails a file that builds a card without either owner.

## Tooltips

A tooltip is not a hover card. The kit `Tooltip` (`src/ui/tooltip/Tooltip.tsx`) follows the product's tooltip canon: a
plain tip takes no pointer and leaves in the same frame as the pointer, Escape closes it without
moving focus, one tip shows at a time. Both uncontrolled and controlled (`open`) tooltips take the same
SDK hover slot (`claimHover`), so two tooltips or hoverables never show together on the page: a tooltip anywhere on the page — including a Key metrics card's footer rows, drag grip, sparkline, or
truncated label inside a hover card's container — claims the slot and takes any open or fading hover card down in the
same frame. Only a tooltip on an icon-only control mounted inside the open portaled hover card itself (such as the owner
card's Chat button) keeps that card alive so the control stays clickable. Check rendered exclusivity with
`hoverExclusivityFaults` (`core/popups/hover.ts`).

## Prove it

```tsx
// File: src/features/<feature>/__tests__/ownerNameChecks.ts
import { expect } from 'vitest';
import { checkPattern, checkTreatment, formatReport } from '../../../sdk/testing/index.ts';
import { hoverCardTreatment } from '../../../sdk/patterns/hover-card/treatment.ts';

export async function expectOwnerCard(trigger: HTMLElement, card: HTMLElement): Promise<void> {
  const report = await checkPattern(trigger, 'hovercard');
  expect(report.failures, formatReport(report)).toEqual([]);
  expect(checkTreatment(card, hoverCardTreatment).failures).toEqual([]);
}
```

The contract is `treatment.ts`; the tests are `__tests__/hoverCard.test.tsx` and `__tests__/hoverCardForms.test.tsx`;
the demos are on `#/tune/sdk` (`gallery/demos/hoverCardPattern.demo.tsx`, `hoverCardFacts.demo.tsx`,
`hoverCardActions.demo.tsx`).

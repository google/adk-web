# Pattern: section-header

One owner for the frame of a page section: the title alone on its line, the body one section gap under it, the
line's controls at its end. Use it so every section on every page reads the same way.

## When to use it

- Any titled block on a page: a list, a table's section, a group of cards, a chart.
- In a narrow column (a drawer under a Sheet title, a side column), pass `level="narrow"`: the title steps down one
  role.
- Not for a page title (use `page-header`) and not for a right panel's sections (`PanelSection`, see `panel`).

## The one import

```ts
import { SectionHeader } from '../../sdk/patterns/section-header/SectionHeader.tsx';
```

Also exported from `src/sdk/index.ts`. Adjust the `../` to your file.

## Example

The example is a file in `src/features/<feature>/` and compiles as written
(`src/sdk/docs/__tests__/docsExamples.test.ts`). Its words come from the gallery's demo copy so that it compiles: take
yours from your own `src/copy/` file.

A section with a title, its count, an icon-only action and one labeled create button at the line's end (never put a
table filter toggle in `end`; every table filter lives in its column header):

```tsx
import React from 'react';
import { SectionHeader } from '../../sdk/patterns/section-header/SectionHeader.tsx';
import { Button } from '../../ui/foundation/Button.tsx';
import { HeaderIconButton } from '../../ui/shared/HeaderIconButton.tsx';
import {
  SDK_DEMO_SECTION_ADD,
  SDK_DEMO_SECTION_ADD_SCHEDULE,
  SDK_DEMO_SECTION_AGENTS,
  sdkDemoSectionCountLabel,
} from '../../copy/sdkFrames.ts';

export const AgentsSection: React.FC<{
  count: number;
  onAdd: () => void;
  onAddSchedule: () => void;
  children: React.ReactNode;
}> = ({ count, onAdd, onAddSchedule, children }) => (
  <SectionHeader
    id="acc-agents"
    title={SDK_DEMO_SECTION_AGENTS} // a plural noun from src/copy/*.ts, never a data value
    count={count} // "Agents 4": muted figure after the title; for a table, simply the rows in the table; 0 draws nothing
    countLabel={sdkDemoSectionCountLabel(count)} // what a screen reader hears: "4 agents"
    actions={<HeaderIconButton id="acc-agents-add" icon="add_2" label={SDK_DEMO_SECTION_ADD} onClick={onAdd} />}
    end={
      <Button id="acc-agents-schedule" variant="on-surface" size="ui-small" onClick={onAddSchedule}>
        {SDK_DEMO_SECTION_ADD_SCHEDULE}
      </Button>
    }
  >
    {children /* the section's body: a Table, a TileGroup, a CardStack */}
  </SectionHeader>
);
```

- `actions`: icon-only buttons (`HeaderIconButton`). They rest hidden and show on hover and focus.
- `end`: labeled buttons and state controls. They always show, at the line's outer end, 12px apart. A labeled button
  here is `variant="on-surface" size="ui-small"` (36px), or `variant="accent" size="ui-small"` when it is the page's
  sole primary committing create action (for example, an extension's `New agent` on its Agents table, where the page
  header carries no primary CTA); the end slot is 24px tall, so the line stays 24px.
- The create action: the icon-only `add_2` in `actions` is the default when nobody named one. When the
  task or the product names a labeled create button ("Add schedule"), it goes in `end`, always shown, with the same
  36px button. Never build a second title row for it.

A host that owns its section element (a `motion.section`, a fold) draws only the line: render
`<SectionTitleRow titleId=... title=... count=... actions=... end=... />` as its first child, and put
`SECTION_HEADER_GROUP` on the element so the actions also show while the pointer is over the body. Without the group
they still show on the line's own hover and while one of them has focus. `rowData` puts a host's data attributes on
the line (`{ 'data-table-section-title-row': '' }`), `actionsData` on the actions box.

A section that folds to its title line (Home's groups, `features/fleet/HomeGroups.tsx`) passes `fold`: the title is a
focus target that toggles the fold (`fold.onToggle`), `fold.summary` stands on the line while folded, 16px after the
title, and every control (its search, icons, grip and the fold chevron) goes in `actions`, hidden at rest. Put
`SECTION_FOLD_GROUP` (not `SECTION_HEADER_GROUP`) on the section element, so its hover never reveals the actions of a
section header inside its body. `entrance={{ variants, custom }}` staggers the line in with its section. The fold
look gives its controls no end inset of their own: wrap the last one, the chevron, so its ink ends on the text axis.
`src/features/fleet/HomeGroups.tsx` is the one caller today: read it before you fold a section (its
`CHEVRON_ON_AXIS` and `FoldedLine` stay inside that feature).

## Fold and reorder: abilities, off by default

A section does not fold and does not reorder unless its host passes the ability:
every customizable Home view (All agents on Builder Home, Fleet overview on Manager Home, and custom views) folds and
reorders its sections inside `ViewCanvas` / `HomeGroupStack`.

- Fold: the host passes `fold.onToggle` and draws the chevron (`DisclosureChevron` in a `HeaderIconButton` with
  `aria-expanded`) in `actions`. The line then carries `data-sdk-fold="on"`. `fold` without `onToggle` is the fold look
  alone: the title toggles nothing.
- Reorder: the host's reorder owner (`HomeGroupStack` on `useReorder`) passes a grip in `actions`.
- The pattern keeps no fold or order state and writes no storage. A section without the abilities shows no chevron
  and no grip, keeps no fold or order state, and its title is not a toggle. Do not add either to a new screen unless
  the task asks for it.

## Inline editing, Preview mark, and Delete omission

- **Preview `mark`**: pass `mark` (e.g. `"Preview"`, `ADD_SLOT_PREVIEW_WORD`) to render the muted Body S label beside
  the section title on the left (on the title's baseline; the title truncates before the mark wraps or moves) for a
  section that is not added yet (`SectionPreview notAdded` or staged sections).
- **Inline section editing (`SectionInlineEditBar`)**: clicking Edit on a customizable card section (`KeyMetricsSection`,
  `AnalyticsBoardSection`, or a staged section in `AddSectionSlot`) enters inline edit mode directly in the header and
  body: `titleContent` hosts `SectionNameField` (`src/platform/shared/SectionNameField.tsx`, with `hideIcon` while
  staged), and `SectionInlineEditBar` (`src/ui/shared/SectionInlineEditBar.tsx`) pins icon-only Cancel (`close`) and
  tonal checkmark Save (`InlineConfirmAddGlyph`) with `"Cancel"` and `"Save"` tooltips at the line's end, reverting all
  session edits to a snapshot on Cancel.
- **Omitting Delete when disabled**: when a section cannot be deleted (such as the view's only shown section,
  `useSectionDelete().disabled`), omit the Delete control (`InlineDeleteButton`) from the header and dialog footer
  rather than rendering a disabled trash icon.

## When a section is empty

- **Actionable empty state:** when a section's body renders an
  illustrated `EmptyState` lockup (`scope="section"` or `scope="page"`), the lockup already names what is empty. The
  section hides its visible title line, count, actions and section gap, keeping the heading `sr-only` for
  `aria-labelledby` (`data-sdk-variant="empty"`). `SectionHeader`, `HomeGroup`, `Section` and `TableSectionFrame` do
  this automatically via `SectionEmptyScope` whenever a descendant `EmptyState` mounts (or when `empty` is passed).
  Filtered-zero `EmptyLine` rows and `ErrorState` lockups keep their section header.
- **Attention or action-queue sections:** when a section exists only to
  show items that need attention (signals, waiting approvals, alerts) and nothing needs attention, omit the entire
  section (`hideWhenEmpty` with `empty`, or leave it out of the layout) instead of showing a header over a "Nothing
  needs attention" placeholder line.

## What you get

| Part | Treatment | Rule |
| :--- | :--- | :--- |
| Title | Headline S 20/24 in on-surface ink, 4px in on the text axis, an h2 (narrow: Emphasized Body L, an h3) | |
| Count | The figure after the title, 8px after it on its baseline: a bare figure in muted Body M, the words for a screen reader (`countLabel`), nothing at 0. For a table section, simply the number of rows currently in the table | |
| Line | 24px tall; its end sits 4px in; the end slot is 24px tall whatever it holds, so a 36px or 40px control adds no height | |
| Gap | 16px from the line to the body (the `--acc-section-gap` token; narrow: 12px) | |
| Actions | Icon-only buttons hidden at rest, shown on the section's or the line's hover, while one has focus, while a header search holds a query, always on touch; `actionsShown` pins them while their dialog is open | |
| End | Labeled create/action buttons and non-filter state controls (a legend, a picker naming its pick), always shown, 12px apart, outside the actions. Never a table filter toggle: table filters belong in column headers | |

## Do not hand-build

- No `<h2>` title row of your own, and no `TableTitleCount` beside a hand-built title: pass `count` and `end`.
- No muted line, caption, count line or description under a section title. A scope goes into the title, a setting
  into `end`, a summary into a hover card. The total is `count`, never a phrase such as "4 agents" or a pill.
- No outlined button on the line, and no accent button except the page's sole primary committing create action. An
  icon-only `HeaderIconButton` (`add_2`, the pencil `edit`) goes in `actions`; a secondary labeled button in `end` is
  `variant="on-surface" size="ui-small"`.
- No section gap, title type or inset of your own: a design guard test fails on them.
- No 40px button (`size="small"`) on a title line: a labeled control there is `size="ui-small"` (36px).

## Checks

Pick the contracts by what the section shows, from `patterns/section-header/treatment.ts`:

- `sectionHeaderTreatment`: every page-level section (title line, title, 16px gap).
- `sectionHeaderActionsTreatment`: add it when the line holds actions or an end control (24px end slot, hidden actions).
- `sectionHeaderCountTreatment`: add it when the section shows its total.
- `sectionHeaderNarrowTreatment`: a `level="narrow"` section, in place of the page contract.
- `sectionHeaderNoAbilitiesTreatment`: a section with no fold or reorder ability (the default).
- `sectionHeaderFoldTreatment`: a section whose host passes the fold ability, in place of the page, count and actions
  contracts (it restates the page frame). Its root carries `data-sdk-variant="fold"`, so `auditTreatments` never checks
  a section without the ability against it, nor a folding one against the no-abilities contract.
- `sectionHeaderEmptyTreatment`: a section whose body shows an `EmptyState` lockup (`data-sdk-variant="empty"`): no
  visible title row, count or actions, and an `sr-only` heading for `aria-labelledby`.

`checkTreatment` reads the first section in the element you pass, so pass the section itself. Class facts run in
jsdom; the CSS facts (24px line and end slot, 16px or 12px gap, 20px or 17px title, 15px count) in a real browser.
Tests: `patterns/section-header/__tests__/`.

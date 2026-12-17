# Pattern: page-header

One owner for every page's header row: the Headline L title alone, the page's facts behind About, the icon run, the one
labeled primary last, equal insets at both ends. Every header on a product screen draws through this pattern and
carries `data-sdk-pattern="page-header"`.

## When to use it

Pick by the page's layout. Never draw a header row, a page `<h1>` or a title line yourself.
A full-bleed page puts its column in one `PageScroller` (`patterns-page-scroller.md`), the page's only scroller.

- A page in the 1200px column (an agent page, a fleet page, Home): use `PageFrame`
  (`src/platform/shared/PageFrame.tsx`). Give it `title`, `actions`, `controls`, `environment`, `primary`, `about` and
  `more`; it draws its header through this pattern's `PageHeaderColumn`. Do not render `PageHeaderColumn` yourself,
  and never add a second header row above it.
- A full-bleed page that draws its own 56px header row beside a side panel (the Playground): use `PageHeader`.
- Not for a section title (use `section-header`) or a panel title (`SettingsPanel`).
- The kit file `src/ui/shared/PageHeader.tsx` is this pattern's drawing. Only this pattern imports it
  (`platform/shared/__tests__/pageHeaderOwner.test.tsx` fails on any other caller).
- One page still draws its own full-bleed row: Inspect (`src/features/inspector/InspectorView.tsx`). Its row wraps
  under 1024px, not 640px, sets its actions 8px apart and reserves the side panel's width with an inline padding, so
  it cannot move onto `PageHeader` with no visible change. Do not copy it; a new full-bleed page uses `PageHeader`.

## The one import

```ts
import { PageHeader } from '../../sdk/patterns/page-header/PageHeader.tsx';
```

Also exported from `src/sdk/index.ts`. Adjust the `../` to your file.

## Example

The examples are files in `src/features/<feature>/` and compile as written
(`src/sdk/docs/__tests__/docsExamples.test.ts`). Their words come from the gallery's demo copy so that they compile:
take yours from your own `src/copy/` file.

A page in the 1200px column passes its header parts to `PageFrame` (and `about`, the rows of its About dialog, when the
page's object has facts):

```tsx
import React from 'react';
import { PageFrame } from '../../platform/shared/PageFrame.tsx';
import { Freshness } from '../../platform/shared/Freshness.tsx';
import { Button } from '../../ui/foundation/Button.tsx';
import { SDK_DEMO_PAGE_PRIMARY, SDK_DEMO_PAGE_TITLE } from '../../copy/sdkFrames.ts';

export const EvalRunsPage: React.FC<{
  updatedAt: number;
  refreshing: boolean;
  onRefresh: () => void;
  onNewRun: () => void;
  children: React.ReactNode;
}> = ({ updatedAt, refreshing, onRefresh, onNewRun, children }) => (
  <PageFrame
    id="acc-eval-runs"
    title={SDK_DEMO_PAGE_TITLE}
    actions={<Freshness id="acc-eval-runs" updatedAt={updatedAt} refreshing={refreshing} onRefresh={onRefresh} />} // the page's one refresh
    primary={
      <Button id="acc-eval-runs-new" variant="accent" size="ui-small" onClick={onNewRun}>
        {SDK_DEMO_PAGE_PRIMARY}
      </Button>
    }
  >
    {children}
  </PageFrame>
);
```

A full-bleed page beside a side panel draws `PageHeader`:

```tsx
import React, { useState } from 'react';
import { PageHeader } from '../../sdk/patterns/page-header/PageHeader.tsx';
import { Freshness } from '../../platform/shared/Freshness.tsx';
import { Button } from '../../ui/foundation/Button.tsx';
import { SDK_DEMO_PAGE_ABOUT, SDK_DEMO_PAGE_PRIMARY, SDK_DEMO_PAGE_TITLE } from '../../copy/sdkFrames.ts';

export const RunsHeader: React.FC<{ updatedAt: number; onRefresh: () => void; onAbout: () => void }> = ({
  updatedAt,
  onRefresh,
  onAbout,
}) => {
  const [panelOpen, setPanelOpen] = useState(true);
  return (
    <PageHeader
      title={SDK_DEMO_PAGE_TITLE}
      idPrefix="acc-eval-runs"
      facts={{ label: SDK_DEMO_PAGE_ABOUT, onOpen: onAbout }} // About leads More
      actions={<Freshness id="acc-eval-runs" updatedAt={updatedAt} refreshing={false} onRefresh={onRefresh} />}
      primary={
        <Button id="acc-eval-runs-new" variant="accent" size="ui-small">
          {SDK_DEMO_PAGE_PRIMARY}
        </Button>
      }
      panelToggle={{ open: panelOpen, onToggle: () => setPanelOpen((open) => !open) }}
    />
  );
};
```

## What you get

| Part | Treatment | Rule |
| :--- | :--- | :--- |
| Title | Headline L 28/36 in on-surface ink (`acc-page-title`), one line, truncating with a kit overflow `Tooltip` (Display M 36/44 reserved for `column-hero`; except when `wrapTitle` is set, see Long title below) | |
| Row (full-bleed) | 56px, the title 24px under the canvas top; 28px in on the left, 20px to the box on the right (28px to the last glyph) | |
| Row (column) | On the page's text axis, 4px in at both ends; at least 36px, the controls on the title's line | |
| Title of controls | The Playground's pickers keep Emphasized Body L; the row starts and ends 20px in. Optional `titleActions` sits beside the `<h1>` inside the start cluster (e.g. `src/features/playground/PlaygroundHeader.tsx` places New session beside the session picker pill) | |
| Order | More (About first) leads the right-hand icon run, then the page icons, then the one labeled primary; the side panel toggle last, only while the panel is closed. A column page ends its run with More | |
| Long title | `PageFrame` `wrapTitle`: the title takes the whole width on its own lines (marked with `data-sdk-title-wrap`) and the controls sit on the line below. `wrapTitle` (`true`, `data-sdk-title-wrap="clamped"`) clamps the title to two lines with a kit overflow `Tooltip` (a trace run's prompt); `wrapTitle="unclamped"` (`data-sdk-title-wrap="unclamped"`) wraps it to as many lines as it needs, with no clamp and no truncation, for a title that must be read whole (one insight's label on an item page, `src/features/agent/panels/AgentPanelPage.tsx`). A wrapped header draws no label tag, and a sub-view page also passes `back`, `subviewLabel` and `subviewParents` so the breadcrumb ends with the title | |
| Narrow widths | Under 640px the run wraps under the title, so the full-bleed row grows past 56px. Below 960px row width (`PAGE_HEADER_WRAP_WIDTH`) a column page's controls drop under the title when they do not fit | |
| Entrance | A fade, no travel; reduced motion renders in place | |
| One text style | A scope beside the title (`PageFrame` `scopeLabel`, omitted for unscoped `all-agents` views and shown as a quiet `StatusBadge` for active scopes such as a GCP project on Data sources) never concatenates inside `<h1>` with a middle dot, and `<h1>` keeps the title's own type and ink with no label word or muted inline text inside it | |
| No lead | No sentence or subtitle under the title; an explanation belongs in an empty state or a hover card | |
| Manage in More | An object's destructive and settings acts (Remove, Delete, Uninstall, Settings) are rows of `more`, never a labeled control in the header row; the run is the object's quick controls (a pin, a refresh), then More. Design spec: "Put this action in the overflow menu" | |
| Lockup (an object's own page) | `lockup`: the object's tile before the title and its byline under it (`page-header-lockup`, `page-header-byline`). The byline is the lockup's own line, not a lead: the contract allows a line under the title only as that byline, inside the lockup, right after the h1 | |

## Do not hand-build

- No lead sentence, meta line or subtitle under a page title, and no info glyph after it. The props have no such
  slot: do not add a `meta` prop, a `titleInfo` prop, or a `<p>` or `ACC_META` element as a `PageFrame`'s first child
  or right after a `<PageHeader />`.
- No visible title that repeats the nav row or tab: pass `titleHidden` to `PageFrame` instead.
- No `<h1>` styled on its own (`platform/shared/__tests__/pageHeaderOwner.test.tsx`).

## Add a page: its crumb comes with it

Every page below Home reads at least `Home / <Page>` in the top bar, in both modes (Design spec: "this is a subpage, so there should be a breadcrumb on the header. This is a global rule").
A new route:

1. Draws its header through `PageFrame` (`src/platform/shared/PageFrame.tsx`), so the title is the header's one style.
2. Takes its `<Route path>` in `src/app/Routes.tsx`; a page no module names gets its crumb from `TOP_PAGE_SECTIONS` in
   `src/features/navigation/breadcrumbTrail.ts`, named as its own header names it.
3. Is listed in the route census, `src/platform/navigation/__tests__/breadcrumbTrail.test.ts` (`the route census`), with
   the addresses it serves, or with why it has no trail. The census fails on an unlisted route and on a listed address
   with fewer than two crumbs, so it is the guard for every new page: run it with your route.

## Checks

The contracts in `patterns/page-header/treatment.ts`, one per look, each picked by the root's `data-sdk-variant`:
`pageHeaderTreatment` (a text title, full-bleed), `pageHeaderControlTreatment` (`control`, a title of controls),
`pageHeaderColumnTreatment` (`column`, `PageFrame`), `pageHeaderColumnHeroTreatment` (`column-hero`, centered landing hero) and `pageHeaderColumnUntitledTreatment` (`column-untitled`, a
hidden title with controls). Run `auditTreatments(document, [...])`, or `checkTreatment(root, contract)` on one root.
The column contracts state one header style (`oneHeaderStyle`: nothing inside the h1 sets a type role or muted
ink) (`noPageLead`: no paragraph or muted line in the header but a control's own words, the state
in the controls cluster at the title line's end (`data-adk-header-controls`, such as "Filtered to <agent>" with Clear),
or the lockup's byline in the lockup right after the h1) (`manageInMore`: no button or link in
the header shows Remove, Delete, Uninstall or Settings; an icon-only control shows no words). The Builder Home hero (`data-adk-page-hero`) is its own lockup and
is left out of both. Tests: `patterns/page-header/__tests__/` (`pageHeaderOneStyle.test.tsx` for the two rules, with
and without a lockup), `platform/shared/__tests__/pageHeaderOwner.test.tsx` and
a design guard test (every header slot in the product, and the contract on a labeled Remove).

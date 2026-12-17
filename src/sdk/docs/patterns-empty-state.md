# Pattern: empty-state

One owner for "nothing here yet". Two looks: the lockup for a page, tab or section with nothing yet, and one muted
line inside a card or a filtered table.

## When to use it

- In `src/features` and `src/archetypes`, never render `EmptyState` yourself: pass `empty={...}` to `AsyncSurface`
  (first example). Lint `acc/no-raw-empty-state` fails a direct `<EmptyState>` there.
- `EmptyState`: a page, a canvas tab or a section that has no data yet. `scope="page"` when it is the page's body,
  `scope="section"` when it is one block among others. Pass `variant="banner"` when a section empty state sits above
  live content and needs a compact 96px horizontal inline banner (such as Builder Home Key metrics in
  `src/features/metrics/KeyMetricsSection.tsx`).
- No subtext eyebrow: avoid eyebrow/kicker labels above lists,
  prompt groups, cards, and sections, and avoid explanatory subtext paragraphs under headings, splashes, or titles when
  a concise actionable heading carries the state (`EmptyState` and `ErrorState` lockups keep their single concise line
  only when stating a recovery action or error cause).
- `EmptyLine`: inside a section card, and for a table filtered or searched to nothing.
- Not for a load error: errors with a retry are `ErrorState`.

## The one import

```ts
import { EmptyState, EmptyLine } from '../../sdk/patterns/empty-state/EmptyState.tsx';
```

Also exported from `src/sdk/index.ts`. Adjust the `../` to your file.

## Example

The examples are files in `src/features/<feature>/` (the second names its own folder) and compile as written
(`src/sdk/docs/__tests__/docsExamples.test.ts`). Their words come from the gallery's demo copy so that they compile:
take yours from your own `src/copy/` file.

In `src/features` and `src/archetypes`, the async surface draws it. `empty` takes the props of `EmptyState` without
`id`; its action's id is `<AsyncSurface id>-empty-action`. Data you already hold (no fetch) is a settled source:
`{ data: rows, isPending: false, error: null }`. A table filtered to nothing draws the one line itself: pass
`empty={{ onClear }}` to `Table`.

```tsx
import React from 'react';
import { AsyncSurface } from '../../platform/asyncState/AsyncSurface.tsx';
import type { AsyncSource } from '../../platform/asyncState/asyncView.ts';
import { Table } from '../../sdk/patterns/table/Table.tsx';
import {
  SDK_DEMO_EMPTY_ACTION,
  SDK_DEMO_EMPTY_BODY,
  SDK_DEMO_EMPTY_HEADING,
  SDK_DEMO_EMPTY_LINE,
  SDK_DEMO_PAGE_TITLE,
} from '../../copy/sdkFrames.ts';
import { SDK_DEMO_TABLE_COL_AGENT } from '../../copy/sdkTable.ts';

interface Run {
  id: string;
  name: string;
}

export const RunsPage: React.FC<{ runs: AsyncSource<Run[]>; query: string; onRun: () => void; onClear: () => void }> = ({
  runs,
  query,
  onRun,
  onClear,
}) => (
  <AsyncSurface
    id="acc-runs"
    source={runs}
    loading={{ label: SDK_DEMO_PAGE_TITLE }}
    empty={{
      scene: 'traces', // each context has its own scene
      scope: 'page',
      title: SDK_DEMO_EMPTY_HEADING,
      body: SDK_DEMO_EMPTY_BODY, // one line, about 50 to 95 characters
      action: { label: SDK_DEMO_EMPTY_ACTION, onClick: onRun }, // exactly one: action, command or slot
    }}
  >
    {(data) => (
      <Table
        id="acc-runs-table"
        label={SDK_DEMO_PAGE_TITLE}
        columns={[{ key: 'name', label: SDK_DEMO_TABLE_COL_AGENT, value: (run) => run.name, cell: (run) => run.name }]}
        rows={data.filter((run) => run.name.includes(query))}
        measureRows={data}
        rowKey={(run) => run.id}
        empty={{ text: SDK_DEMO_EMPTY_LINE, onClear }}
      />
    )}
  </AsyncSurface>
);
```

`EmptyState` direct, where no async source decides (a section in `src/platform`). Its `id` is required:

```tsx
// File: src/platform/<area>/NoRunsYet.tsx
import React from 'react';
import { EmptyState } from '../../sdk/patterns/empty-state/EmptyState.tsx';
import { SDK_DEMO_EMPTY_ACTION, SDK_DEMO_EMPTY_BODY, SDK_DEMO_EMPTY_HEADING } from '../../copy/sdkFrames.ts';

export const NoRunsYet: React.FC<{ onRun: () => void }> = ({ onRun }) => (
  <EmptyState
    id="acc-runs-empty"
    scope="section"
    scene="traces"
    title={SDK_DEMO_EMPTY_HEADING}
    body={SDK_DEMO_EMPTY_BODY}
    action={{ label: SDK_DEMO_EMPTY_ACTION, onClick: onRun }}
  />
);
```

Inside a section card, a search or filter that leaves nothing is `EmptyLine`, with its actions icon-only:

```tsx
import React from 'react';
import { EmptyLine } from '../../sdk/patterns/empty-state/EmptyState.tsx';
import { HeaderIconButton } from '../../ui/shared/HeaderIconButton.tsx';
import { ACC_CARD } from '../../ui/shared/card.ts';
import { SDK_DEMO_EMPTY_CLEAR, SDK_DEMO_EMPTY_LINE } from '../../copy/sdkFrames.ts';

export const NoMatch: React.FC<{ onClear: () => void }> = ({ onClear }) => (
  <div className={ACC_CARD}>
    <EmptyLine
      id="acc-runs-none"
      text={SDK_DEMO_EMPTY_LINE}
      actions={<HeaderIconButton id="acc-runs-clear" icon="close" label={SDK_DEMO_EMPTY_CLEAR} onClick={onClear} />}
    />
  </div>
);
```

## What you get

| Part | Treatment | Rule |
| :--- | :--- | :--- |
| Lockup | A bare block on the ground: no card, fill, border or shadow; centered scene, title, one body line, one call to action | |
| Banner | `variant="banner"` (`data-sdk-variant="banner"`): 96px compact horizontal inline banner on `surface-dim` (`rounded-card`, `p-4`, no border or shadow), `80×64` mini spot scene on the start edge, Emphasized Body M title + Body S muted line, and one `ui-small` CTA at the end | `emptyBannerTreatment` |
| Sizes | Page: 200 by 160 scene, Headline S title, Body M line. Section: 120 by 96, Emphasized Body M, Body S. Banner: 80 by 64 mini spot, Emphasized Body M, Body S | |
| Body | Single line first: no clamp, wraps only when the width runs out | |
| Call to action | Exactly one, by type: `action` (tonal, or accent when it is the page's one committing action) or `slot` (an element, never null) | |
| Line | One muted Body M line, no scene, title or glyph; actions icon-only at the row's end | |

## Do not hand-build

- No lockup with zero or two actions; `slot: null` does not compile.
- No lockup inside `ACC_CARD` or `SectionCard`, no glyph before the line, no "get started" step list.
- No muted paragraph standing in for an empty state (a "who sees this" line, a "nothing yet" line on a page).
- No visible section header above an `EmptyState` lockup: `EmptyState` notifies its
  enclosing `SectionHeader`, `HomeGroup`, `Section` or `TableSectionFrame` automatically so the visible title row hides
  while the lockup is shown (`EmptyLine` inside a filtered table keeps its header).

## Checks

`checkTreatment(root, emptyStateTreatment)`, `emptyBannerTreatment` (for `variant="banner"`), and `emptyLineTreatment`
from `patterns/empty-state/treatment.ts`.
Tests: `patterns/empty-state/__tests__/` (the sites guard scans product code for `slot: null`).

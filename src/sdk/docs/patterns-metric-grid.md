# Pattern: metric-grid (Key metrics)

The Key metrics grid, design's signature treatment: status cards of one subject in one connected group that people
reorder by dragging a grip or with the arrow keys. Root: `data-sdk-pattern="metric-grid"`.

## When to use it

- A row or grid of key figures (Key metrics on a Home, an agent's overview, a domain page) that a person may reorder.
- Which owner: a Key metrics section in `src/features` (title, Edit, the person's pick and order) is
  `KeyMetricsSection`, the example below. A bare grid with no section is the kit adapter `StatusGrid`
  (`platform/shared/calm/StatusGrid.tsx`, each cell a `StatusCard`, the order through `onReorder`). `MetricGrid` only
  for a new card face.
- Stat tiles that sum up one subject but never reorder: use `tile-group`. Columns of one subject: `connected-cards`.

## The one import

The Key metrics section, with its title, Edit and the person's pick and order:

```ts
import { KeyMetricsSection } from '../../features/metrics/index.ts';
```

For a grid with no section around it, the kit adapter `StatusGrid` (`platform/shared/calm/StatusGrid.tsx`). Import
`MetricGrid` (`'../../sdk/patterns/metric-grid/MetricGrid.tsx'`) only for a new card face.

## Example

The example is a file in `src/features/<feature>/` and compiles as written
(`src/sdk/docs/__tests__/docsExamples.test.ts`). Its words come from the gallery's demo copy so that it compiles: take
yours from your own `src/copy/` file.

```tsx
import React from 'react';
import { KeyMetricsSection } from '../../features/metrics/index.ts';
import type { Status } from '../../platform/shared/calm/StatusCard.tsx';
import { pageKeyMetricsStore, useKeyMetricList } from '../../platform/shared/keyMetricsStore.ts';
import { SDK_DEMO_METRIC_GRID_CARDS } from '../../copy/sdkCards.ts';

const STATUSES: Status[] = SDK_DEMO_METRIC_GRID_CARDS.map((card) => ({
  id: card.id,
  title: card.title,
  value: card.figure,
  detail: card.detail, // one muted line on the figure's baseline
}));
const CATALOG = STATUSES.map((status) => ({ key: status.id, status }));
const KEYS = CATALOG.map((entry) => entry.key);

export const MyPageMetrics: React.FC = () => {
  const { shown, change, reset } = useKeyMetricList(KEYS, { store: pageKeyMetricsStore('my-page'), defaults: KEYS });
  return <KeyMetricsSection id="my-page-kpis" catalog={CATALOG} shown={shown} onChange={change} onReset={reset} defaults={KEYS} />;
};
```

### A grid that ends with a chart

A cluster of cards closed by a chart or a table: pass the chart to the grid as its
`tail`, inside a `StatusCluster`, drawn as a `StatusTailCard`. The chart takes the last row's empty slots, or a row of
its own when the cards fill theirs, and it moves like a card: its grip ends its title line, the keys and a drag move
it, and it lifts whole. Keep its place (`tailAt`, the cards before it; `null` for last) beside the cards' order.

```tsx
import React, { useState } from 'react';
import { StatusCluster } from '../../ui/shared/calm/StatusCluster.tsx';
import { StatusGrid } from '../../platform/shared/calm/StatusGrid.tsx';
import { StatusTailCard } from '../../platform/shared/calm/StatusTailCard.tsx';
import type { Status } from '../../platform/shared/calm/StatusCard.tsx';
import { SDK_DEMO_METRIC_GRID_CARDS, SDK_DEMO_METRIC_GRID_CHART_TITLE } from '../../copy/sdkCards.ts';

const CARDS: Status[] = SDK_DEMO_METRIC_GRID_CARDS.slice(0, 4).map((c) => ({ id: c.id, title: c.title, value: c.figure, detail: c.detail }));

export const CostCluster: React.FC<{ chart: React.ReactNode }> = ({ chart }) => {
  const [ids, setIds] = useState(CARDS.map((c) => c.id));
  const [tailAt, setTailAt] = useState<number | null>(null);
  const tail = { id: 'my-cost-chart', label: SDK_DEMO_METRIC_GRID_CHART_TITLE, at: tailAt, card: <StatusTailCard id="my-cost-chart-card" title={SDK_DEMO_METRIC_GRID_CHART_TITLE}>{chart}</StatusTailCard> };
  return (
    <StatusCluster count={ids.length} tailAt={tailAt ?? undefined} maxColumns={3}>
      <StatusGrid tail={tail} statuses={ids.map((id) => CARDS.find((c) => c.id === id)!)} maxColumns={3} onReorder={(next, at) => { setIds(next); setTailAt(at === undefined || at >= next.length ? null : at); }} />
    </StatusCluster>
  );
};
```

Four cards on three columns read 3, then 1 and the chart across 2; three cards read 3, then the chart across the row.
Without a chart the rows split the cards evenly and a shorter row's cards widen: five read 3 + 2. A Manager section
keeps the chart's place in `<store key>.tail` (`tailPlaceStore`, `ManagerDomainCardsSection.tsx`).

A cell is a `Status`. Its slots: `detail` (one muted line on the figure's baseline), `footer` (up to three text rows
under a hairline), `foot` (one quiet text action), `mark` (a status mark at the title line's end, beside the grip,
never in its slot), `body` (a placeholder while it loads), `spot` (a landing spot). A value that is a word ("awake",
"None") is a figure like any other: the cell's Display M, with its context as `detail`.

## What it gives you

| Part | Treatment |
| :--- | :--- |
| Group | 4px seams (`ACC_GROUP_GAP`), never clips; columns follow the container width so every card keeps >= 200px, capped at 3 or 4 |
| Fill | no row with an empty slot (`metricGridFillAt` / `metricGridFillOf`, the SDK's `groupFillOf`): a shorter row's cards widen to share it; a `tail` takes the last row's empty slots, or a row of its own. The root carries its rows (`data-sdk-fill`) |
| Corners | one rectangle: the card corner on its four outer corners, UI kit small at every seam, by place in the filled group (`cell.corners`; each piece's word in `data-sdk-corners`). The tail's corners come from the `StatusCluster` |
| Tail | one more piece of the order: a grip at its title line's end (`StatusTailGripContext`), the keys and the drag; it keeps its width where it lands and lifts whole, a copy of its card on glow 1 that stays over the group; `onReorder(ids, tailAt)` tells the host its place |
| Grip | `drag_indicator` in a 36px button with a tooltip and a hint, at the title line's end (`cell.handle`) |
| Drag | mouse or pen, 6px straight-line slop; touch keeps the order. The ghost (your lifted card on a level-2 float, above the nav) leans and lifts on the drag physics; the slot follows the pointer to the nearest place; the others glide on the 320ms spring, the farthest over the rest |
| Held | every cell takes the card corner all round (150ms morph, on once the set has painted); the ghost rounds from its slot's corners, then lands in 200ms with its landing slot's corners |
| Escape | puts every card back; the ghost glides home |
| Sound | the person's gesture sound (`acc.gestureSound`): trigger, nudge per place, rest; primed on the press; keys silent |
| Keys | arrows one place, Home and End; focus stays on the grip; a polite region says "Spend this month moved to 1 of 3" |
| Reduced motion | no lean, no glide, no corner morph |

### Inline section editing and 12-track card resize

When a customizable card section (`KeyMetricsSection`, `AnalyticsBoardSection`) enters inline edit mode:

- **Header bar (`SectionInlineEditBar`, `src/ui/shared/SectionInlineEditBar.tsx`)**: replaces the header action run with icon-only Cancel (`close`) and tonal checkmark Save (`InlineConfirmAddGlyph`), reverting all card, order, span, and title edits to a snapshot on Cancel.
- **Adding cards (`SectionGhostCard` + `SectionGhostRow`, `src/ui/shared/SectionGhostCard.tsx`)**: preserves the existing cards' exact layout when entering inline edit and smoothly reveals a full-width dashed ghost card (`PREVIEW_EDGES`) on the row below (connecting the last row's bottom corners across the 4px seam) to add a card or metric through `CardConfigModal` (`src/features/views/CardConfigModal.tsx`, which omits Size/height fields because drag resize owns sizing).
- **12-track sibling-adjusting resize and organic reflow (`cardSpans.ts`, `CardResizeHandle.tsx`, `gridReflow.ts`)**: `CardResizeHandle` (`src/ui/shared/CardResizeHandle.tsx`, built on SDK `useResize` and `useDrag`) attaches a right-edge width handle (`ALL_CARD_SPAN_STEPS` / `RESIZE_SPAN_STEPS`) and bottom-right 2D corner handle (`rowSpan` 1 or 2). `adjustRowSpansOnResize`, `baseSpansFromFill`, and `fillSpanRows` (`src/sdk/core/groups/cardSpans.ts`) rebalance row siblings on 12 tracks (`min-[900px]:grid-cols-12`) so every row stays 100% full width with zero trailing blanks, while `GridReflowMotion` (`src/sdk/react/GridReflowMotion.tsx` over `src/sdk/core/motion/gridReflow.ts`) glides sibling widths/positions in lockstep, hands off cross-row wraps without diagonal streaking, recedes deleted cards behind expanding siblings, and transitions vertical grid height smoothly.

It runs on `useReorder` with the `keyMetrics` preset (`core/drag`; the lean from the lift, `physicsFrom: 'lift'`, and
the landing on the frame after the release, `landing: 'next-frame'`), the group fill (`core/groups/groupFill.ts`) and
the sound tier (`useGestureFeedback`). Its contract is `metricGridTreatment` (`patterns/metric-grid/treatment.ts`); check a
rendered grid with `checkTreatment(root, metricGridTreatment)`.

## Do not hand-build

- A grid of cards with `gap-3` or `gap-4` under a Key metrics title: the seam is 4px and the corners are by position.
- Your own pointer listeners, ghost, FLIP glide, corner morph, sound calls or live region for a card reorder.
- A hover card or a whole-card click on a cell: the figure is the link (`StatusCard`).
- A raw px or hex: the frame classes and tokens come from the kit.
- A hand-composed group from `statusGridOf` and `statusCornersOf` in a `<ul>`: it has no grip, reorder or Edit, and it
  leaves a hole in a short row.
- A chart or table drawn under the grid, beside it, or as a sibling in the cluster: pass it as the grid's `tail`.
- A row of cards with an empty slot, or a short last row's step: the fill owns the layout.
- A track bar, a sentence or a pill button inside a cell: use `footer` rows and the `foot` text action. A cell's
  provenance hover card opens strictly from its title and hero figure
  (`data-acc-status-hover-trigger="title"|"figure"`): pass `Status.hover` from `provenanceHoverOf`, never trigger it on the whole cell, top-three footer items, drag grip, or sparkline. Every
  tooltip and hover card shares the one SDK hover slot, so hovering footer items, the grip, or
  the sparkline shows only that element's tooltip and never stacks two hoverables at the same time. `metricGridTreatment`
  (`hoverTriggersScoped`) enforces scoped triggers.
- A status mark passed as `handle`: that is the grip's slot. Use `mark`.
- How a figure was measured (basis, window, method, price, coverage, "sample data") in its rest text, or a hub's
  `MetricSummary.detail` printed at rest: build `detail` or a chart `caption` from typed parts with `restTextOf`
  (`core/text/restText.ts`); the hover card states the rest through `provenanceHoverOf`, the hub's `detail` as one
  bullet as sent. A tile outside the grid (Monitoring's `SummaryTile`) puts the
  same card on its figure with `HoverCard interactive={false}`, so its trend still skims under it.
- Repeating the hero figure in `detail`: write
  `"agents with issues"` beside `"2"`, never `"2 agents with issues"`. Denominators (`"of 4 agents"`), distinct contexts
  (`"in 2 projects"`), and differing sub-counts (`"2 in last 7 days"` beside `"5"`) stay.
- Repeating a header noun as the figure's unit:
  write `"1,252"` under `"People reached (24 h)"` and `"3"` under `"Published agents"`, never `"1,252 people"` or
  `"3 agents"`. Keep measurement units (`"5.1 s"`, `"p50"`, `"%"`) and nouns absent from the header (`"users"` under
  `"Active reach"`).
- Showing redundant subtext at rest or in a hover tooltip: omit ok/failed splits summing to the figure (`"5193 ok · 22 failed"` under
  `"5,215"`), tautological scope filler (`"Across every channel"`), and zero-count restatements (`"Every reply
  delivered"` under `0`) outright instead of moving them to `Status.hover`. `StatusCard`, `restTextOf({ figure, title })`,
  `scorecardFigure`, and `metricGridTreatment` (`cleanMetricCell`) all enforce these rules (`sdkWarn`, throws under
  `setSdkStrict(true)`).
- Styling Key metrics or KPI scorecard text differently from `StatusCard frame="cell"`: every cell uses Body S muted title (`ACC_STATUS_TITLE`), Display M `tabular-nums`
  hero figure (`ACC_STATUS_FIGURE_XL`, never Headline S `ACC_CARD_FIGURE`), and Body S muted inline subtext
  (`ACC_STATUS_SUB`, never Body M `ACC_CARD_MUTED`). `metricGridTreatment` (`elementKeyMetricTypographyFault`) rejects
  drifted typography.
- Drawing a positive/green status dot on a metric card, scorecard, or connected pipeline node: reserve status marks for
  `warning` and `error` anomalies. `StatusCard` (`data-sdk-positive-mark="true"`) and `metricGridTreatment`
  (`elementHasPositiveStatusDot`) fail bare positive dots.

## Checks

- `metricGridTreatment` with `checkTreatment(root, metricGridTreatment)`: the 4px seams, no clipping, no row with an
  empty slot (`data-sdk-fill`), each piece's corner word, the cell stretch, Key metrics card typography, no bare positive/green status dot, no subtext repeating its
  hero figure, the tail as a piece of the order, the grip's class, hint and reorder handle.
- `sdk/patterns/metric-grid/__tests__/metricGridFill.test.tsx`: 3, 4 and 5 cards with and without a tail, the tail's
  keys and drag, the drag's timing. `ui/shared/calm/__tests__/groupFill.test.ts`: every count and tail place, and the
  census that every `StatusCluster` passes its card as the grid's `tail`.
- `groupCornerIssues` (`patterns/tile-group/groupCornerAudit.ts`) over `[data-sdk-part="metric-grid-cell"]
  [data-acc-status-size]`: in a browser, every outline corner is the card corner and every seam corner UI kit small.
- `platform/shared/calm/__tests__/statusSlots.test.tsx`: the mark and body slots, and the extension Overview on the
  owner.
- Demo: `#/tune/sdk`, section Metric grid (`metricGrid.demo.tsx`): 1 to 6 cards, with or without the closing chart,
  which drags like a card.

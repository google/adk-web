# Pattern: tile group (`patterns/tile-group/`)

A row or grid of stat tiles that sums up one subject (a page's summary, a run's figures, a section's efficiency
numbers), drawn as one connected group: tiles 4px apart, the card corner on the group's outline, UI kit small (8px)
where two tiles meet, columns from the group's own width, no grip.

## When to use it

| You have | Use |
| :--- | :--- |
| Two or more stat tiles about one subject, in a fixed order | `TileGroup` with one `TileGroupTile` per stat |
| The page's Key metrics, which the person picks and reorders | Not this. Use `KeyMetricsSection` or `StatusGrid` (platform): they add the grip, Edit and drag |
| Cards that are columns of one subject the person reorders | Not this. Use `ConnectedColumns` (platform) |
| A vertical stack of row cards with actions (a to-do list) | Not this. Use `card-stack` (`patterns-card-stack.md`) |
| Independent cards side by side (a gallery, option cards) | Not this. Keep them separate with `ACC_CARD_GAP` (16px) |

## The one import

```tsx
import { TileGroup, TileGroupTile } from '../../sdk/patterns/tile-group/TileGroup.tsx';
```

Also exported from `src/sdk/index.ts` (adjust the `../` to your file).

## Example

The example is a file in `src/features/<feature>/` and compiles as written
(`src/sdk/docs/__tests__/docsExamples.test.ts`). Its words come from the gallery's demo copy so that it compiles: take
yours from your own `src/copy/` file.

```tsx
import React from 'react';
import { TileGroup, TileGroupTile } from '../../sdk/patterns/tile-group/TileGroup.tsx';
import { sectionDelay } from '../../platform/shared/pageTiming.ts';
import { ACC_CARD_STAGGER_S } from '../../ui/shared/motion.ts';
import { ACC_CARD_FIGURE, ACC_CARD_MUTED } from '../../ui/shared/card.ts';
import { VizSparkline } from '../../ui/shared/dataviz/VizParts.tsx';
import { SDK_DEMO_TILE_GROUP_LABEL } from '../../copy/sdkTiles.ts';

interface Summary {
  id: string;
  label: string;
  value: string;
  detail: string;
  spark: number[];
  sparkLabel: string;
}

export const RunSummary: React.FC<{ summaries: readonly Summary[] }> = ({ summaries }) => (
  <TileGroup id="acc-run-summary" label={SDK_DEMO_TILE_GROUP_LABEL}>
    {summaries.map((s, i) => (
      <TileGroupTile key={s.id} id={`acc-run-summary-${s.id}`} title={s.label} enter={sectionDelay(1) + i * ACC_CARD_STAGGER_S}>
        <span className={ACC_CARD_FIGURE}>{s.value}</span>
        <VizSparkline className="mt-auto" values={s.spark} label={s.sparkLabel} />
        <span className={ACC_CARD_MUTED}>{s.detail}</span>
      </TileGroupTile>
    ))}
  </TileGroup>
);
```

## Props

| Part | Prop | Meaning |
| :--- | :--- | :--- |
| `TileGroup` | `label` | The subject the tiles sum up. The root is `role="group"` with this name. |
| | `minWidth` | The host's tile minimum: `page` (200px, default), `runFigures`, `runFiguresCompact`, `panel`, `scorecard` (`TILE_MIN_PRESETS`). |
| | `busy` | A loading placeholder: the root becomes `role="status"` with `aria-busy`. |
| | `onColumnsChange` | Hears the columns after each change. |
| | `fill` | No row with an empty slot: for a gallery of object cards. A shorter row's tiles widen to share it; only the rectangle's four corners take the card corner. Off for stat tile summaries. |
| `TileGroupTile` | `title` | The tile's name, drawn as the card title (Emphasized Body M). |
| | `figure` | Optional hero figure rendered on the card face; paired with `hover` it opens read-only provenance on hover/focus. |
| | `figureTrailing` | Optional baseline-aligned element beside `figure` (delta or compact secondary count). |
| | `figureProps` | Optional attributes placed on the figure wrapper or trigger element. |
| | `hover` | `TileHover` (`subtitle`, `bullets`, `marker`, `actions`): attaches `HoverCard` to both the tile title and hero figure (actions on the title card only). |
| | `onTitleClick` | Optional click handler on the title button (kept off the figure). |
| | `titleCurrent` | Sets `aria-current="true"` on the title button when active. |
| | `enter` | The entrance delay in seconds on the page's card entrance (`cardClass`). Unset, no entrance. |
| | `skeleton` | A placeholder tile at a loaded tile's height, its content at the foot. |
| | `children` | Additional tile content under the figure: a time-series sparkline (`VizSparkline` requires `>= 3` defined buckets) or one muted line via `restTextOf`. |

## What it does for you

- Columns from the width: every tile on one row while each keeps the minimum; else the count with the fewest empty
  slots in the last row (6 tiles read 3 + 3, 5 read 3 + 2, never 4 + 1). The nav panel open or closed counts.
- Corners by position at every width, a short last row's step included (5 outer corners), in logical properties, so a
  right-to-left page mirrors them.
- The card frame on every tile (`ACC_CARD`: surface-bright, its edge, 16px padding, 12px between its parts).

## Do not hand-build

- A `grid gap-3` (or any gap) of `ACC_CARD` tiles. The seam is the group's, never the site's.
- `grid-cols-2 lg:grid-cols-3` breakpoints for tiles. The columns come from the group's width.
- `rounded-*` corners on a tile. The pattern has no `className` or `style` prop on purpose.
- A grip or drag on summary tiles. A fixed summary is not a list the person arranges.
- Repeating the hero figure in a tile's muted subtext,
  repeating a header noun as the figure's unit, showing redundant filler subtext
  such as ok/failed splits, tautological scope lines, or zero-count restatements, or adding a bare positive/green status dot: write
  `"1,252"` under `"People reached (24 h)"` with no `"Across every channel"` subtext and no green dot, and
  `"GCP projects · 8 active targets"` under `"3"`. `TileGroupTile` warns via `sdkWarn` (throws under `setSdkStrict(true)`)
  and `tileGroupTreatment` fails any tile carrying `data-sdk-figure-repeat="true"`, `data-sdk-header-unit-repeat="true"`,
  `data-sdk-redundant-subtext`, or `data-sdk-positive-mark="true"`.

## Checks

- `tileGroupTreatment` (`patterns/tile-group/treatment.ts`) with `checkTreatment(root, tileGroupTreatment)`: the
  seam class and the 4px computed gaps, the columns attribute, the card surface and padding on every tile, its corner
  word and its four computed corner radii (8px or the card corner), no bare positive/green status dot, and no subtext repeating its hero figure.
- `groupCornerIssues(tiles)` (`patterns/tile-group/groupCornerAudit.ts`): which corner takes which token. In a browser it
  reads the layout; in jsdom the corner word against the corner classes. A group with the card corner on every corner
  fails it, though every single radius is one of the two tokens.
- A design guard test: the summary sites draw through `TileGroup`, no exemption
  may name KPI or summary tiles, and no grid of in-page cards (`ACC_CARD`) is laid out by hand at any column count.
- The root carries `data-sdk-pattern="tile-group"` and `data-sdk-columns`; every tile `data-sdk-part="tile-group-tile"`
  and `data-sdk-corners` (`o` outer, `i` inner, in the order top start, top end, bottom start, bottom end).
- Demo: `#/tune/sdk`, section Tile group.

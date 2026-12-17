# Pattern: chart-card

One owner for a chart in a card: the card frame, the title line (the title, a one-line caption slot under it, a legend
or a grip at its end), the plot slot with the chart skim, and the readout. Use it so every chart card has the same
frame and the same hover treatment.

## When to use it

- Any chart that sits in its own card: a metric over time, bars by bucket, a line with a goal.
- Monitoring's metric and turn charts already run on it through `MetricChartCard`
  (`src/features/monitoring/MetricChartCard.tsx`): for a Monitoring-style metric (a `MetricChart` from the hub), use
  `MetricChartCard` and pass your chart. Build on `ChartCard` directly only for marks of your own.
- A sparkline under a figure in a tile is not a chart card: use `VizSparkline` (`src/ui/shared/dataviz/VizParts.tsx`),
  which skims through the same behavior.
- Not for a chart inside a section that is not a card (draw it bare and give it `useSkim`, see `focus.md`).

## The one import

```ts
import { ChartCard } from '../../sdk/patterns/chart-card/ChartCard.tsx';
```

Also exported from `src/sdk/index.ts`. The skim comes from `src/sdk/react/useSkim.ts` and the bucket under the pointer
from `skimBucketAt` in `src/sdk/core/focus/skim.ts`. Adjust the `../` to your file.

## Example

The example is a file in `src/features/<feature>/` and compiles as written
(`src/sdk/docs/__tests__/docsExamples.test.ts`). Its words come from the gallery's demo copy so that it compiles: take
yours from your own `src/copy/` file.

```tsx
import React from 'react';
import { ChartCard } from '../../sdk/patterns/chart-card/ChartCard.tsx';
import { useSkim } from '../../sdk/react/useSkim.ts';
import { skimBucketAt } from '../../sdk/core/focus/skim.ts';
import { useVizWidth } from '../../ui/shared/dataviz/VizParts.tsx';
import { VIZ_DOT_R, VIZ_INK } from '../../ui/shared/dataviz/viz.ts';
import { ACC_CARD_FILL } from '../../ui/shared/card.ts';
import { SDK_DEMO_CHART_CARD_LATENCY, SDK_DEMO_CHART_CARD_TAKEAWAY, sdkDemoChartCardLabel, sdkDemoChartCardReadout } from '../../copy/sdkCharts.ts';

export const LatencyCard: React.FC<{ times: string[]; values: number[]; y: (v: number) => number }> = ({ times, values, y }) => {
  const [plotRef, width] = useVizWidth<HTMLDivElement>();
  const skim = useSkim({ count: values.length }); // pointer, ←/→, Home, End, Escape; keyboard focus starts on the latest bucket
  const step = values.length > 0 ? width / values.length : 0;
  const x = (i: number) => step * (i + 0.5);
  const i = skim.active;
  return (
    <ChartCard
      id="acc-latency"
      title={SDK_DEMO_CHART_CARD_LATENCY}
      caption={SDK_DEMO_CHART_CARD_TAKEAWAY} // at rest; the readout takes this slot while skimming
      readout={i === null ? null : sdkDemoChartCardReadout(times[i], String(values[i]))}
      label={sdkDemoChartCardLabel(SDK_DEMO_CHART_CARD_LATENCY, SDK_DEMO_CHART_CARD_TAKEAWAY)}
      skim={skim}
      height={160}
      bucketAt={(offset) => skimBucketAt(offset, { start: 0, step, count: values.length })}
      plotRef={plotRef}
    >
      <svg width={width} height={160} aria-hidden className="absolute inset-0 overflow-visible">
        {/* your marks here; then the skim: a 1px guideline in baseline ink and a ringed dot on each line */}
        {i !== null && <line x1={x(i)} x2={x(i)} y1={0} y2={160} style={{ stroke: VIZ_INK.baseline }} strokeWidth={1} />}
        {i !== null && <circle cx={x(i)} cy={y(values[i])} r={VIZ_DOT_R} strokeWidth={2} style={{ fill: VIZ_INK.accent, stroke: ACC_CARD_FILL }} />}
      </svg>
    </ChartCard>
  );
};
```

## What it gives you

- The frame: the in-page card (`ACC_CARD`), `aria-labelledby` on its title. No hover layer on the card, ever.
- The caption slot: one line (`h-5`, `truncate`) that holds the takeaway at rest and the readout while skimming, so
  the card never grows. `readoutPlace="float"` with `floatAt` opens the readout in a tooltip on the mark instead, for a
  chart with no resting caption.
- The plot: one focusable image (`role="img"`, your `label`) with the 2px ink focus ring, the skim's keys, focus and
  blur, the pointer through `bucketAt`, and `crosshair` when a press picks buckets. Your own pointer work (a bucket
  brush) goes in `onPointerMove`, `onPointerDown`, `onPointerUp` and `onPointerCancel`, which run on the plot.
- `end`: the legend, then a grip, at the title line's end. `className` is layout only (a board's corner classes).
- Contract: `chartCardTreatment` (`treatment.ts`), checked with `checkTreatment`. Demo: `#/tune/sdk`, "Chart card".

## Never hand-build these

- A key handler for the arrows, Home, End or Escape on a chart, a `:focus-visible` check, or a hover index in
  `useState`: `useSkim` owns them. A design guard test fails a chart file that reads
  the arrows or draws a hover guideline without it.
- A readout row that appears on hover, a readout that can wrap, or a card that changes on hover.
- A notes or provenance line under a chart (design spec): a hub note goes under the page's Details.
- A caption that names a window, a method, a price or "sample data": the caption keeps the counts ("37M tokens over range"); pass the rest as `captionHover` (title,
  bullets): the caption becomes a button in its own ink that turns full ink on hover and focus and opens a hover card
  that takes no pointer. The skim's readout still takes the slot.

// Copyright 2026 Google LLC
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     https://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

import React from 'react';
import {
  SDK_DEMO_CHART_CARD_LATENCY,
  SDK_DEMO_CHART_CARD_METHOD,
  SDK_DEMO_CHART_CARD_SPEND,
  SDK_DEMO_CHART_CARD_TAKEAWAY,
  SDK_DEMO_CHART_CARD_TITLE,
  sdkDemoChartCardLabel,
  sdkDemoChartCardReadout,
} from '../../../copy/sdkCharts.ts';
import { ACC_CARD_FILL } from '../../../ui/shared/card.ts';
import { VIZ_DOT_R, VIZ_INK, VIZ_STROKE } from '../../../ui/shared/dataviz/viz.ts';
import { useVizWidth } from '../../../ui/shared/dataviz/VizParts.tsx';
import { skimBucketAt } from '../../core/focus/skim.ts';
import { useSkim } from '../../react/useSkim.ts';
import { ChartCard } from '../../patterns/chart-card/ChartCard.tsx';
import type { SdkDemo } from '../registry.ts';

// Invented data: twelve 5-minute buckets.
const TIMES = Array.from({ length: 12 }, (_, i) => `${9 + Math.floor((i * 5) / 60)}:${String((i * 5) % 60).padStart(2, '0')}`);
const P95 = [1.02, 1.08, 1.1, 1.05, 1.16, 1.21, 1.12, 1.09, 1.18, 1.24, 1.19, 1.2];
const SPEND = [42, 45, 44, 51, 49, 55, 58, 54, 61, 63, 60, 66];
const HEIGHT = 160;
const PAD = VIZ_DOT_R + 2;

/** One line in a plot `width` px wide, with the skim's guideline and ringed dot on the active bucket. */
const Line: React.FC<{ values: number[]; width: number; active: number | null }> = ({ values, width, active }) => {
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const step = width / values.length;
  const x = (i: number) => step * (i + 0.5);
  const y = (v: number) => PAD + (1 - (v - lo) / (hi - lo || 1)) * (HEIGHT - 2 * PAD);
  const d = values.map((v, i) => `${i === 0 ? 'M' : 'L'}${x(i)},${y(v)}`).join(' ');
  if (width <= 0) return null;
  return (
    <svg width={width} height={HEIGHT} aria-hidden className="absolute inset-0 overflow-visible">
      <line x1={0} x2={width} y1={HEIGHT - 0.5} y2={HEIGHT - 0.5} style={{ stroke: VIZ_INK.baseline }} strokeWidth={1} />
      <path d={d} fill="none" style={{ stroke: VIZ_INK.accent }} strokeWidth={VIZ_STROKE.line} strokeLinejoin="round" strokeLinecap="round" />
      {active !== null && <line x1={x(active)} x2={x(active)} y1={0} y2={HEIGHT} style={{ stroke: VIZ_INK.baseline }} strokeWidth={1} data-viz-skim-guide="" />}
      {active !== null && (
        <circle cx={x(active)} cy={y(values[active])} r={VIZ_DOT_R} strokeWidth={2} style={{ fill: VIZ_INK.accent, stroke: ACC_CARD_FILL }} data-viz-skim-dot="" />
      )}
    </svg>
  );
};

/**
 * Two chart cards. Latency: the readout replaces the takeaway in the caption slot, and the takeaway opens a hover card
 * that says how the figure was measured (`captionHover`; it turns full ink on hover and focus). Spend: no resting caption, so the
 * readout floats over the mark. Point at a bucket, or Tab into a plot (it starts on the latest bucket) and use ←, →,
 * Home, End and Escape; the cards never change size.
 */
const ChartCardDemo: React.FC = () => {
  const [latencyRef, latencyW] = useVizWidth<HTMLDivElement>();
  const [spendRef, spendW] = useVizWidth<HTMLDivElement>();
  const latency = useSkim({ count: P95.length });
  const spend = useSkim({ count: SPEND.length });
  const stepOf = (w: number, n: number) => (n > 0 ? w / n : 0);
  const spendStep = stepOf(spendW, SPEND.length);
  const spendY = (v: number) => PAD + (1 - (v - Math.min(...SPEND)) / (Math.max(...SPEND) - Math.min(...SPEND))) * (HEIGHT - 2 * PAD);
  return (
    <div className="grid max-w-[900px] grid-cols-2 gap-4">
      <ChartCard
        id="sdk-demo-chart-latency"
        title={SDK_DEMO_CHART_CARD_LATENCY}
        caption={SDK_DEMO_CHART_CARD_TAKEAWAY}
        captionHover={{ title: SDK_DEMO_CHART_CARD_LATENCY, bullets: [SDK_DEMO_CHART_CARD_METHOD] }}
        readout={latency.active === null ? null : sdkDemoChartCardReadout(TIMES[latency.active], `${P95[latency.active]} s`)}
        label={sdkDemoChartCardLabel(SDK_DEMO_CHART_CARD_LATENCY, SDK_DEMO_CHART_CARD_TAKEAWAY)}
        skim={latency}
        height={HEIGHT}
        bucketAt={(offset) => skimBucketAt(offset, { start: 0, step: stepOf(latencyW, P95.length), count: P95.length })}
        plotRef={latencyRef}
      >
        <Line values={P95} width={latencyW} active={latency.active} />
      </ChartCard>
      <ChartCard
        id="sdk-demo-chart-spend"
        title={SDK_DEMO_CHART_CARD_SPEND}
        readoutPlace="float"
        readout={spend.active === null ? null : sdkDemoChartCardReadout(TIMES[spend.active], `$${SPEND[spend.active]}`)}
        floatAt={spend.active === null ? null : { x: spendStep * (spend.active + 0.5), y: spendY(SPEND[spend.active]) }}
        label={sdkDemoChartCardLabel(SDK_DEMO_CHART_CARD_SPEND)}
        skim={spend}
        height={HEIGHT}
        bucketAt={(offset) => skimBucketAt(offset, { start: 0, step: spendStep, count: SPEND.length })}
        plotRef={spendRef}
      >
        <Line values={SPEND} width={spendW} active={spend.active} />
      </ChartCard>
    </div>
  );
};

export const demo: SdkDemo = {
  id: 'chart-card',
  kind: 'pattern',
  family: 'chart-card',
  title: SDK_DEMO_CHART_CARD_TITLE,
  helpers: ['ChartCard', 'chartCardTreatment', 'useSkim', 'createSkim', 'skimBucketAt'],
  Component: ChartCardDemo,
};

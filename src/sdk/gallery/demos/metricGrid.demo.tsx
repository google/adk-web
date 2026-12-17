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

import React, { useContext, useState } from 'react';
import {
  SDK_DEMO_METRIC_GRID_ADD_CHART,
  SDK_DEMO_METRIC_GRID_CARDS,
  SDK_DEMO_METRIC_GRID_CHART_ROWS,
  SDK_DEMO_METRIC_GRID_CHART_TITLE,
  SDK_DEMO_METRIC_GRID_FEWER,
  SDK_DEMO_METRIC_GRID_MORE,
  SDK_DEMO_METRIC_GRID_REMOVE_CHART,
  SDK_DEMO_METRIC_GRID_TITLE,
  sdkDemoMetricGridReadout,
} from '../../../copy/sdkCards.ts';
import { cn } from '../../../lib/utils.ts';
import { ACC_CARD_SURFACE } from '../../../ui/shared/card.ts';
import { ACC_FLOAT_SURFACE } from '../../../ui/shared/elevation.ts';
import { SectionCard } from '../../../ui/shared/calm/SectionCard.tsx';
import { StatusCluster, StatusTailGripContext } from '../../../ui/shared/calm/StatusCluster.tsx';
import { ACC_STATUS_MORPH } from '../../../ui/shared/calm/statusGroup.ts';
import { MetricGrid, type MetricGridProps, type MetricGridTail } from '../../patterns/metric-grid/MetricGrid.tsx';
import type { SdkDemo } from '../registry.ts';

const TOGGLE =
  'h-8 rounded-full border border-ui-on-surface-low px-3 body-small text-ui-on-surface-variant transition-colors duration-150 hover:bg-ui-state-hover disabled:opacity-[0.38] disabled:hover:bg-transparent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface';
/** A demo cell: the in-page card frame and typography the Key metrics cards use, with its grip at the title line's end. */
const CELL = `${ACC_CARD_SURFACE} group/acc-kpi relative flex w-full min-w-0 flex-col gap-2 rounded-card p-6`;
const GHOST = `${ACC_FLOAT_SURFACE} relative flex w-full min-w-0 flex-col gap-2 rounded-card p-6`;
const GRIP = 'ms-auto -my-2 -me-3 opacity-0 transition-opacity duration-short3 ease-standard group-hover/acc-kpi:opacity-100 group-has-[:focus-visible]/acc-kpi:opacity-100';
const TITLE = 'body-small text-ui-on-surface-variant';
const FIGURE = 'display-medium tabular-nums text-ui-on-surface max-w-full';
const SUB = 'body-small tabular-nums text-ui-on-surface-variant';
const CHART_ID = 'sdk-demo-metric-chart';

type Card = (typeof SDK_DEMO_METRIC_GRID_CARDS)[number];

const Face: React.FC<{ card: Card; handle?: React.ReactNode }> = ({ card, handle }) => (
  <>
    <span className="flex items-center">
      <span className={TITLE} data-acc-status-title="">
        {card.title}
      </span>
      {handle && <span className={GRIP}>{handle}</span>}
    </span>
    <span className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 gap-y-1">
      <span className={FIGURE} data-acc-status-figure="">
        {card.figure}
      </span>
      <span className={SUB} data-acc-status-detail="">
        {card.detail}
      </span>
    </span>
  </>
);

/**
 * The closing chart: a section card the cluster gives its corners, the grid hands its grip
 * (`StatusTailGripContext`), the bars in neutral ink at their share of the largest. A product uses `StatusTailCard`.
 */
const ClosingChart: React.FC = () => {
  const grip = useContext(StatusTailGripContext);
  return (
    <SectionCard id={`${CHART_ID}-card`} className="group/acc-kpi" innerClassName="flex min-w-0 flex-1 flex-col gap-2">
      <span className="flex items-center">
        <span className={TITLE}>{SDK_DEMO_METRIC_GRID_CHART_TITLE}</span>
        {grip && <span className={GRIP}>{grip}</span>}
      </span>
      <ul className="mt-auto flex min-w-0 flex-col gap-2">
        {SDK_DEMO_METRIC_GRID_CHART_ROWS.map((row) => (
          <li key={row.id} className="flex min-w-0 flex-col gap-1">
            <span className="flex justify-between gap-4 body-small">
              <span className="text-ui-on-surface">{row.label}</span>
              <span className="text-ui-on-surface-variant">{row.value}</span>
            </span>
            <span className="h-1 w-full rounded-full bg-ui-on-surface-low">
              <span className="block h-full rounded-full bg-ui-on-surface-variant" style={{ width: `${row.share * 100}%` }} />
            </span>
          </li>
        ))}
      </ul>
    </SectionCard>
  );
};

/**
 * Key metrics of a sample fleet, 1 to 6 cards, with or without the chart that closes the group: no row keeps an empty
 * slot (the chart fills the last row's, a short row's cards widen). Drag a grip, the chart's too (it leans, the others
 * glide, the corners morph), or use the arrow keys.
 */
const MetricGridDemo: React.FC = () => {
  const [count, setCount] = useState(4);
  const [chart, setChart] = useState(true);
  const [chartAt, setChartAt] = useState<number | null>(null);
  const [order, setOrder] = useState<string[]>(SDK_DEMO_METRIC_GRID_CARDS.map((card) => card.id));
  const byId = new Map<string, Card>(SDK_DEMO_METRIC_GRID_CARDS.map((card) => [card.id, card]));
  const shown = order.slice(0, count);
  const at = chartAt == null ? shown.length : Math.min(chartAt, shown.length);
  const readout = chart ? [...shown.slice(0, at), CHART_ID, ...shown.slice(at)] : shown;
  const tail: MetricGridTail | undefined = chart ? { id: CHART_ID, label: SDK_DEMO_METRIC_GRID_CHART_TITLE, at: chartAt, card: <ClosingChart /> } : undefined;
  const reorder = (ids: string[], place?: number) => {
    setOrder([...ids, ...order.filter((id) => !ids.includes(id))]);
    if (place !== undefined) setChartAt(place >= ids.length ? null : place);
  };
  const renderCell: MetricGridProps['renderCell'] = (item, cell) => (
    <div id={`sdk-demo-metric-${item.id}`} className={cn(CELL, cell.corners, cell.morph && ACC_STATUS_MORPH)}>
      <Face card={byId.get(item.id)!} handle={cell.handle} />
    </div>
  );
  const renderGhost: MetricGridProps['renderGhost'] = (item) => (
    <div className={GHOST}>
      <Face card={byId.get(item.id)!} />
    </div>
  );
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={TOGGLE} disabled={count <= 1} onClick={() => setCount((n) => Math.max(1, n - 1))}>
          {SDK_DEMO_METRIC_GRID_FEWER}
        </button>
        <button type="button" className={TOGGLE} disabled={count >= order.length} onClick={() => setCount((n) => Math.min(order.length, n + 1))}>
          {SDK_DEMO_METRIC_GRID_MORE}
        </button>
        <button type="button" className={TOGGLE} aria-pressed={chart} onClick={() => setChart((on) => !on)}>
          {chart ? SDK_DEMO_METRIC_GRID_REMOVE_CHART : SDK_DEMO_METRIC_GRID_ADD_CHART}
        </button>
      </div>
      {/* The cluster holds the grid alone; the chart goes in as its tail (`groupFill.test.ts`). */}
      <StatusCluster count={shown.length} tailAt={chartAt ?? undefined} hasTail={chart} maxColumns={3}>
        <MetricGrid tail={tail} items={shown.map((id) => ({ id, label: byId.get(id)!.title }))} maxColumns={3} onReorder={reorder} renderCell={renderCell} renderGhost={renderGhost} />
      </StatusCluster>
      <p className="body-small text-ui-on-surface-variant" data-sdk-part="metric-grid-demo-readout">
        {sdkDemoMetricGridReadout(readout.map((id) => (id === CHART_ID ? SDK_DEMO_METRIC_GRID_CHART_TITLE : byId.get(id)!.title)))}
      </p>
    </div>
  );
};

export const demo: SdkDemo = {
  id: 'metric-grid',
  kind: 'pattern',
  family: 'metric-grid',
  title: SDK_DEMO_METRIC_GRID_TITLE,
  helpers: ['MetricGrid', 'metricGridFillOf', 'withTail', 'StatusCluster', 'metricGridTreatment', 'useReorder', 'REORDER_PRESETS.keyMetrics'],
  Component: MetricGridDemo,
};

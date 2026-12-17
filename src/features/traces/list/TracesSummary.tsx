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

/**
 * The Traces list's summary strip: runs, success rate, median cost per run, p95 duration and tokens,
 * one Monitoring tile each: the name as the title, the figure under it,
 * one Body M muted line with the tile's second fact, then the sparkline at the foot (the range's
 * trend in muted ink, a dot on the latest bucket). A tile with nothing to measure
 * in the range is not drawn. The tiles sum up one subject, so they join like Key metrics (`tile-group`: 4px seams,
 * corners by position, columns from the width).
 */
import React from 'react';
import { cn } from '../../../lib/utils.ts';
import { ACC_CARD_FIGURE, ACC_CARD_MUTED } from '../../../ui/shared/card.ts';
import { ACC_CARD_STAGGER_S } from '../../../ui/shared/motion.ts';
import { TileGroup, TileGroupTile } from '../../../sdk/patterns/tile-group/TileGroup.tsx';
import { ACC_TILES_TRACES_SUMMARY } from '../../../copy/sdkTiles.ts';
import { VizSparkline } from '../../../ui/shared/dataviz/VizParts.tsx';
import { compactNumber, duration } from '../../../platform/core/format.ts';
import { sectionDelay } from '../../../platform/shared/PageFrame.tsx';
import { formatCost, formatPercent, type ListSummary } from './listModel.ts';
import {
  TRACES_LIST_KPI_COST,
  TRACES_LIST_KPI_COST_DETAIL,
  TRACES_LIST_KPI_DURATION,
  TRACES_LIST_KPI_DURATION_DETAIL,
  TRACES_LIST_KPI_RUNS,
  TRACES_LIST_KPI_RUNS_ALL_FINISHED,
  TRACES_LIST_KPI_RUNS_DETAIL,
  TRACES_LIST_KPI_SUCCESS,
  TRACES_LIST_KPI_SUCCESS_DETAIL,
  TRACES_LIST_KPI_TOKENS,
  TRACES_LIST_KPI_TOKENS_DETAIL,
  TRACES_LIST_KPI_TOKENS_NO_CACHE,
  TRACES_LIST_SPARK_ARIA,
} from '../../../copy.ts';

const fill = (template: string, values: Record<string, string | number>) =>
  Object.entries(values).reduce((s, [k, v]) => s.split(`{${k}}`).join(String(v)), template);

interface Tile {
  id: string;
  label: string;
  /** Null: nothing to measure in the range, so the tile is not drawn (never an N/A figure). */
  figure: string | null;
  series: (number | undefined)[];
  format: (v: number) => string;
  detail: string;
}

const TileCard: React.FC<{ idPrefix: string; tile: Tile & { figure: string }; index: number }> = ({ idPrefix, tile, index }) => {
  const latest = [...tile.series].reverse().find((v) => v !== undefined);
  return (
    <TileGroupTile id={`${idPrefix}-${tile.id}`} title={tile.label} enter={sectionDelay(1) + index * ACC_CARD_STAGGER_S}>
      <span className={ACC_CARD_FIGURE}>{tile.figure}</span>
      <span className={cn('truncate', ACC_CARD_MUTED)}>{tile.detail}</span>
      {tile.series.some((v) => v !== undefined) ? (
        <VizSparkline
          className="mt-auto"
          values={tile.series}
          min={0}
          label={fill(TRACES_LIST_SPARK_ARIA, { label: tile.label, value: latest === undefined ? '\u2013' : tile.format(latest) })}
        />
      ) : (
        <span aria-hidden className="mt-auto h-8" />
      )}
    </TileGroupTile>
  );
};

export const TracesSummary: React.FC<{ id: string; summary: ListSummary }> = ({ id, summary: s }) => {
  const tiles: Tile[] = [
    {
      id: 'runs',
      label: TRACES_LIST_KPI_RUNS,
      figure: String(s.runs),
      series: s.series.runs,
      format: (v) => String(v),
      detail: s.runs > 0 && s.finished === s.runs ? TRACES_LIST_KPI_RUNS_ALL_FINISHED : fill(TRACES_LIST_KPI_RUNS_DETAIL, { count: s.finished }),
    },
    {
      id: 'success',
      label: TRACES_LIST_KPI_SUCCESS,
      figure: s.successRate === null ? null : formatPercent(s.successRate),
      series: s.series.successRate,
      format: formatPercent,
      detail: fill(TRACES_LIST_KPI_SUCCESS_DETAIL, { count: s.finished }),
    },
    {
      id: 'cost',
      label: TRACES_LIST_KPI_COST,
      figure: s.medianCost === null ? null : formatCost(s.medianCost),
      series: s.series.medianCost,
      format: formatCost,
      detail: fill(TRACES_LIST_KPI_COST_DETAIL, { total: formatCost(s.totalCost) }),
    },
    {
      id: 'duration',
      label: TRACES_LIST_KPI_DURATION,
      figure: s.p95Duration === null ? null : duration(s.p95Duration),
      series: s.series.p95Duration,
      format: duration,
      detail: s.medianDuration === null ? '\u00a0' : fill(TRACES_LIST_KPI_DURATION_DETAIL, { median: duration(s.medianDuration) }),
    },
    {
      id: 'tokens',
      label: TRACES_LIST_KPI_TOKENS,
      figure: s.tokens === null ? null : compactNumber(s.tokens),
      series: s.series.tokens,
      format: compactNumber,
      detail: s.cachedShare ? fill(TRACES_LIST_KPI_TOKENS_DETAIL, { share: formatPercent(s.cachedShare) }) : TRACES_LIST_KPI_TOKENS_NO_CACHE,
    },
  ];
  return (
    <TileGroup id={id} label={ACC_TILES_TRACES_SUMMARY}>
      {tiles
        .filter((tile): tile is Tile & { figure: string } => tile.figure !== null)
        .map((tile, i) => (
          <TileCard key={tile.id} idPrefix={id} tile={tile} index={i} />
        ))}
    </TileGroup>
  );
};

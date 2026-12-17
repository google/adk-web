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
 * The run's figures under the page header (restored from the run page): core's five numbers, then the lenses'
 * declared KPIs, as one connected group through `TileGroup` (4px spacing, the card corner on the group's outline,
 * UI kit small where two tiles meet), with the run band joined 4px under the tiles as the group's full-width last card.
 * On a page every tile stays on one row while each keeps 132px. In compact or dense contexts the tiles step down
 * (`p-3`, Body S muted label, Emphasized Body L figure with inline support).
 */
import React from 'react';
import { cn } from '../../../lib/utils.ts';
import { ACC_CARD, ACC_CARD_FIGURE, ACC_CARD_HEADER, ACC_CARD_LEAD, ACC_CARD_MUTED, ACC_CARD_TEXT } from '../../../ui/shared/card.ts';
import { ACC_GROUP_GAP, ACC_GROUP_OUTER } from '../../../ui/shared/calm/statusGroup.ts';
import { fillCornerClass } from '../../../ui/shared/calm/tileGroup.ts';
import { TileGroup, TileGroupTile } from '../../../sdk/patterns/tile-group/TileGroup.tsx';
import type { AtifGate } from '../../../platform/traces/contract.ts';
import { gateLine } from '../run/traceRunModel.ts';
import type { KpiCard } from '../run/traceRunModel.ts';
import { TRAJ_GATE_ARIA, TRAJ_KPIS_ARIA } from '../../../copy.ts';

const COMPACT_FIGURE = 'body-large-emphasized tabular-nums text-ui-on-surface';
const COMPACT_SUPPORT = 'min-w-0 truncate body-small text-ui-on-surface-variant';

export interface TrajectoryKpisProps {
  /** The tiles' group (`role="group"`); the band keeps its own id. */
  id: string;
  kpis: readonly KpiCard[];
  /** The Playground's canvas: on the 16px text edge, smaller tiles. */
  compact?: boolean;
  /** Embedded page contexts (Eval Case): denser single-line tile anatomy while keeping full page width. */
  dense?: boolean;
  /** The run band, drawn as the group's full-width last card with the corners it is given. */
  band?: (corners: string) => React.ReactNode;
}

/** Full-width band joined under a filled rectangle of tiles: small top corners, card bottom corners. */
const BAND_UNDER_FILLED = fillCornerClass({ ss: false, se: false, es: true, ee: true });

export const TrajectoryKpis: React.FC<TrajectoryKpisProps> = ({ id, kpis, compact, dense, band }) => {
  const count = kpis.length;
  if (count === 0 && !band) return null;
  const denseTile = Boolean(compact || dense);
  return (
    <div data-run-figures="" className={cn('flex shrink-0 flex-col', ACC_GROUP_GAP, compact ? 'mx-4 mb-4' : 'mb-3')}>
      {count > 0 && (
        <TileGroup
          id={id}
          label={TRAJ_KPIS_ARIA}
          minWidth={compact ? 'runFiguresCompact' : 'runFigures'}
          fill
          below={Boolean(band)}
          compact={denseTile}
        >
          {kpis.map((k) => {
            const tileId = `${id}-${k.id.replace(/[^\w-]/g, '-')}`;
            return (
              <TileGroupTile
                key={k.id}
                id={tileId}
                title={k.label}
                figure={<span className={denseTile ? COMPACT_FIGURE : ACC_CARD_FIGURE}>{k.figure}</span>}
                figureTrailing={denseTile && k.support ? <span className={COMPACT_SUPPORT}>{k.support}</span> : undefined}
                hover={k.hover}
              >
                {!denseTile && k.support && <span className={ACC_CARD_MUTED}>{k.support}</span>}
              </TileGroupTile>
            );
          })}
        </TileGroup>
      )}
      {band?.(count > 0 ? BAND_UNDER_FILLED : ACC_GROUP_OUTER)}
    </div>
  );
};

/** The run's gate as a read-only fact in the card anatomy: a warning/error mark when blocked and one sentence. No positive dot when approved. */
export const TrajectoryGate: React.FC<{ id: string; gate: AtifGate }> = ({ id, gate }) => (
  <div id={id} role="group" aria-label={TRAJ_GATE_ARIA} className={cn(ACC_CARD, 'mb-3 shrink-0')} data-trace-gate={gate.status}>
    <div className={ACC_CARD_HEADER}>
      {(gate.status === 'waiting' || gate.status === 'denied') && (
        <span className={ACC_CARD_LEAD}>
          <span aria-hidden className={cn('size-2 rounded-full', gate.status === 'waiting' ? 'bg-ui-warning' : 'bg-ui-error')} />
        </span>
      )}
      <p className={ACC_CARD_TEXT}>{gateLine(gate)}</p>
    </div>
  </div>
);

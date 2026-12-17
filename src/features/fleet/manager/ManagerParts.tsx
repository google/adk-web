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
 * Shared Manager UI building blocks:
 *   - `ManagerBars`: proportion bars inside an `AccSectionCard` (the series' blues from `VIZ_INK`: the one largest row leads; status ink only for a row's own state).
 */
import React from 'react';
import { cn } from '../../../lib/utils.ts';
import { useVizWidth } from '../../../ui/shared/dataviz/VizParts.tsx';
import { ACC_ROW_BLEED, ACC_ROW_HOVER } from '../../../ui/shared/hoverInk.ts';
import { ACC_META } from '../../../ui/shared/calm/calm.ts';
import { VIZ_INK, VIZ_STATE_INK, vizLeadIndex, type VizState } from '../../../ui/shared/dataviz/viz.ts';

/** The state of one row; the component owns its ink (`VIZ_STATE_INK`). */
type ManagerBarState = VizState;

/** A row's fill: its state's ink, unattributed in neutral ink, else the series' blue (lead strong, others lighter). */
function barFill(state: ManagerBarState | undefined, isLead: boolean, unattributed?: boolean): string {
  if (state) return VIZ_STATE_INK[state];
  if (unattributed) return VIZ_INK.secondary;
  return isLead ? VIZ_INK.accent : VIZ_INK.accentStep;
}

export interface ManagerBarItem {
  id: string;
  label: string;
  /** Primary numeric value for bar proportion (0..total). */
  count: number;
  /** Denominator for bar proportion (defaults to max `count` across rows). */
  total?: number;
  /** Formatted right-hand figure. */
  value: string;
  /** The state of this one row; unset: the series' blue. */
  state?: ManagerBarState;
  /** True for residual/unattributed buckets (drawn in neutral ink and excluded from the accent lead). */
  unattributed?: boolean;
  onClick?: () => void;
}

/**
 * Under this width the bars stack: each row's name and value on one line, its bar under them, so a name never truncates
 * in a narrow card (a cluster's tail across one column). The row needs about 140 + 64 + the value + gaps.
 */
const MANAGER_BARS_STACK_W = 400;

/** Subgrid proportion bars for Manager pictures (Fleet maturity, Alerts by rule, Coverage, Model spend, Extensions). */
export const ManagerBars: React.FC<{
  id: string;
  rows: readonly ManagerBarItem[];
  footer?: React.ReactNode;
}> = ({ id, rows, footer }) => {
  const [ref, width] = useVizWidth<HTMLDivElement>();
  const stacked = width > 0 && width < MANAGER_BARS_STACK_W;
  const maxCount = Math.max(...rows.map((r) => r.total ?? r.count)) || 1;
  const shares = rows.map((r) => Math.max(0, Math.min(1, r.count / ((r.total ?? maxCount) || 1))));
  // The accent lead goes to the largest named item; unattributed residuals stay in ink.
  const leadIdx = vizLeadIndex(
    shares.map((s, i) => (rows[i].unattributed ? 0 : s)),
    'max',
  );
  return (
    <div ref={ref} id={id} className="flex flex-col gap-3" data-bars-stacked={stacked ? '' : undefined}>
      <div
        className={
          stacked
            ? 'flex flex-col gap-1'
            : 'grid gap-x-3 gap-y-1 [grid-template-columns:minmax(0,max-content)_1fr_max-content] max-sm:gap-x-2 max-sm:[grid-template-columns:minmax(0,1fr)_minmax(32px,0.55fr)_auto]'
        }
      >
        {rows.map((row, i) => {
          const share = shares[i];
          const isLead = i === leadIdx;
          const fill = barFill(row.state, isLead, row.unattributed);
          const label = <span className={cn('body-medium text-ui-on-surface', stacked ? 'min-w-0 break-words' : 'truncate')}>{row.label}</span>;
          const value = <span className="shrink-0 text-right body-medium tabular-nums text-ui-on-surface-variant">{row.value}</span>;
          const bar = (
            <span className={cn('flex h-2 overflow-hidden rounded-full', !stacked && 'min-w-16 max-sm:min-w-8')} style={{ backgroundColor: VIZ_INK.track }}>
              {share > 0 && (
                <span
                  data-bar-fill=""
                  {...(isLead ? { 'data-bar-lead': '' } : {})}
                  {...(row.state ? { 'data-bar-state': row.state } : {})}
                  {...(row.unattributed ? { 'data-bar-unattributed': '' } : {})}
                  className="h-full rounded-full transition-[width] duration-300 ease-[cubic-bezier(0.2,0,0,1)] motion-reduce:transition-none"
                  style={{ width: `${share * 100}%`, backgroundColor: fill }}
                />
              )}
            </span>
          );
          const inner = stacked ? (
            <>
              <span className="flex min-w-0 items-baseline justify-between gap-3">
                {label}
                {value}
              </span>
              {bar}
            </>
          ) : (
            <>
              {label}
              {bar}
              {value}
            </>
          );
          const shape = stacked ? 'flex flex-col justify-center gap-1.5 py-2' : 'col-span-3 grid h-8 grid-cols-subgrid items-center';
          return row.onClick ? (
            <button
              key={row.id}
              id={`${id}-${row.id}`}
              type="button"
              onClick={row.onClick}
              className={cn(shape, ACC_ROW_BLEED, 'text-left', ACC_ROW_HOVER)}
            >
              {inner}
            </button>
          ) : (
            <div key={row.id} id={`${id}-${row.id}`} className={shape}>
              {inner}
            </div>
          );
        })}
      </div>
      {footer && <div className={ACC_META}>{footer}</div>}
    </div>
  );
};

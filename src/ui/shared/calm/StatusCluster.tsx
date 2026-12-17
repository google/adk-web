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
 * One connected cluster of Key metrics cards and the section card that closes it (the way
 * the Key metrics cards connect to each other, across the Manager view's sections).
 *
 * The closing card fills the grid (`groupFill.ts`), so the cluster reads as one block:
 * - The host passes it to `StatusGrid` as its `tail`, which draws it as the grid's last item: it takes the empty slots of
 *   the last row (four cards on three columns: 3, then 1 and the card across 2), or a row of its own, full width, when the
 *   cards fill theirs. Its `SectionCard` fills the slot to the row's height (`clusterTailClass`).
 * - At rest the cluster is one rectangle 4px apart (`ACC_GROUP_GAP`): its four outer corners take the card corner, every
 *   other corner UI kit small. This cluster owns the closing card's corners by its place (`tailCorners`).
 * - When `hasTail` is false (Live mode hiding Spend by model or Model mix), the grid stands alone, filled the same way.
 * - While a Key metrics card in the cluster is held in a pointer drag (`held`), the section card drops its per-corner
 *   classes and eases to `rounded-card` on all four corners over 150ms (`ACC_STATUS_MORPH`) alongside every cell in the
 *   grid, then re-forms the cluster over 150ms on drop or Escape. No corner transition runs on the first paint.
 * - The closing card moves with the cards: the grid hands its card its grip (`StatusTailGripContext`, drawn at the end of its
 *   title line by `StatusTailCard`) and syncs its place (`tailAt`), and its corners follow the place.
 */
import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { cn } from '../../../lib/utils.ts';
import { ACC_STATUS_MORPH } from './statusGroup.ts';
import { statusFillAt, statusFillOf } from './groupFill.ts';

export interface StatusClusterValue {
  /** True when a section card closes the Key metrics grid in this cluster (the grid's `tail`). */
  hasTail: boolean;
  /** The tail section card's per-corner classes at rest (`undefined` while a card is held in a drag). */
  tailCorners: string | undefined;
  /** True once the grid has painted its set of cards, so corners ease on drag or resize and never on first paint. */
  morph: boolean;
  /**
   * Synchronizes the grid's live card count, drag-held state, corner-morph gate, tail place (the cards before it;
   * default: last), and measured container column cap (undefined before measurement) with the cluster's tail card.
   */
  syncGrid: (count: number, held: boolean, morph: boolean, tailAt?: number, columns?: number) => void;
}

export const StatusClusterContext = createContext<StatusClusterValue | null>(null);
export const useStatusCluster = (): StatusClusterValue | null => useContext(StatusClusterContext);

/** The closing card's grip, from the grid: `StatusTailCard` draws it at the end of its title line. */
export const StatusTailGripContext = createContext<React.ReactNode>(null);

/** Classes a section card adds when it closes a connected cluster (`SectionCard`): it fills its slot, with its corners. */
export const clusterTailClass = (cluster: StatusClusterValue | null): string | undefined =>
  cluster?.hasTail ? cn('flex-1', cluster.tailCorners, cluster.morph && ACC_STATUS_MORPH) : undefined;

export const StatusCluster: React.FC<
  {
    /** Card count of the Key metrics grid, so the tail card renders its exact corners on the first paint. */
    count: number;
    /** The tail's place (the cards before it; default: last), for the same first paint. */
    tailAt?: number;
    /** Whether a section card closes the Key metrics grid (passed to it as `tail`; `false` when hidden). */
    hasTail?: boolean;
    maxColumns?: 3 | 4;
    className?: string;
    children: React.ReactNode;
  } & Record<`data-${string}`, string | undefined>
> = ({ count: initialCount, tailAt: initialTailAt, hasTail = true, maxColumns = 4, className, children, ...data }) => {
  const [grid, setGrid] = useState<{ count: number; held: boolean; morph: boolean; tailAt: number; columns?: number }>({
    count: initialCount,
    held: false,
    morph: false,
    tailAt: initialTailAt ?? initialCount,
  });
  const syncGrid = useCallback((count: number, held: boolean, morph: boolean, tailAt = count, columns?: number) => {
    setGrid((prev) =>
      prev.count === count && prev.held === held && prev.morph === morph && prev.tailAt === tailAt && prev.columns === columns
        ? prev
        : { count, held, morph, tailAt, columns },
    );
  }, []);
  const effectiveCount = grid.count || initialCount;
  const value = useMemo<StatusClusterValue>(
    () => ({
      hasTail,
      tailCorners:
        hasTail && !grid.held
          ? (grid.columns !== undefined
              ? statusFillAt(effectiveCount, grid.columns, true, grid.tailAt)
              : statusFillOf(effectiveCount, maxColumns, true, grid.tailAt)
            ).tailCorners
          : undefined,
      morph: hasTail && grid.morph,
      syncGrid,
    }),
    [hasTail, grid.held, grid.morph, grid.tailAt, grid.columns, effectiveCount, maxColumns, syncGrid],
  );
  return (
    <StatusClusterContext.Provider value={value}>
      <div
        className={cn('flex min-w-0 flex-col', className)}
        data-acc-status-cluster={hasTail ? '' : undefined}
        data-acc-held={hasTail && grid.held ? '' : undefined}
        {...data}
      >
        {children}
      </div>
    </StatusClusterContext.Provider>
  );
};

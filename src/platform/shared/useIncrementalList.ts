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

import { useCallback, useMemo, useState } from 'react';

export interface UseIncrementalListOptions {
  /** Number of items revealed per "Show more" batch. */
  readonly pageSize: number;
  /** Changing this key (filter, search, env, sort) resets revealed count to `pageSize`. */
  readonly resetKey?: string;
  /** Optional hard cap (e.g. a compact summary slice); disables "Show more" when set. */
  readonly cap?: number | null;
}

export interface IncrementalList<T> {
  readonly visible: readonly T[];
  readonly shownCount: number;
  readonly totalCount: number;
  readonly remaining: number;
  readonly nextBatchSize: number;
  readonly hasMore: boolean;
  readonly showMore: () => void;
  readonly reset: () => void;
}

/**
 * Progressive slice controller for "Show more" lists and tables: reveals `pageSize` items initially, advances
 * incrementally by `pageSize` on `showMore()`, and resets cleanly without an extra effect when `resetKey` changes.
 */
export function useIncrementalList<T>(
  items: readonly T[],
  { pageSize, resetKey = '', cap = null }: UseIncrementalListOptions,
): IncrementalList<T> {
  const safePageSize = Math.max(1, pageSize);
  const [state, setState] = useState<{ key: string; shown: number }>({
    key: resetKey,
    shown: safePageSize,
  });

  const shownTarget = state.key === resetKey ? state.shown : safePageSize;
  const limit = cap !== null && cap !== undefined ? Math.max(0, cap) : shownTarget;

  const visible = useMemo(() => items.slice(0, limit), [items, limit]);
  const totalCount = items.length;
  const shownCount = visible.length;
  const remaining = Math.max(0, totalCount - shownCount);
  const hasMore = (cap === null || cap === undefined) && remaining > 0;
  const nextBatchSize = Math.min(safePageSize, remaining);

  const showMore = useCallback(() => {
    setState((prev) => {
      const current = prev.key === resetKey ? prev.shown : safePageSize;
      return { key: resetKey, shown: current + safePageSize };
    });
  }, [resetKey, safePageSize]);

  const reset = useCallback(() => {
    setState({ key: resetKey, shown: safePageSize });
  }, [resetKey, safePageSize]);

  return {
    visible,
    shownCount,
    totalCount,
    remaining,
    nextBatchSize,
    hasMore,
    showMore,
    reset,
  };
}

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

import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useIncrementalList } from '../useIncrementalList.ts';

describe('useIncrementalList', () => {
  const items = Array.from({ length: 120 }, (_, i) => i);

  it('reveals one page initially, advances by pageSize, and resets cleanly when resetKey changes', () => {
    const { result, rerender } = renderHook(
      ({ list, key }: { list: readonly number[]; key: string }) =>
        useIncrementalList(list, { pageSize: 50, resetKey: key }),
      { initialProps: { list: items, key: 'all' } },
    );

    expect(result.current.shownCount).toBe(50);
    expect(result.current.remaining).toBe(70);
    expect(result.current.nextBatchSize).toBe(50);
    expect(result.current.hasMore).toBe(true);

    act(() => result.current.showMore());
    expect(result.current.shownCount).toBe(100);
    expect(result.current.remaining).toBe(20);
    expect(result.current.nextBatchSize).toBe(20);
    expect(result.current.hasMore).toBe(true);

    // Filter / search key changes -> resets back to initial pageSize without extra renders.
    rerender({ list: items.slice(0, 80), key: 'filter-a' });
    expect(result.current.shownCount).toBe(50);
    expect(result.current.remaining).toBe(30);
    expect(result.current.hasMore).toBe(true);

    act(() => result.current.showMore());
    expect(result.current.shownCount).toBe(80);
    expect(result.current.hasMore).toBe(false);

    act(() => result.current.reset());
    expect(result.current.shownCount).toBe(50);
  });

  it('respects a hard cap and disables Show more when cap is set', () => {
    const { result } = renderHook(() =>
      useIncrementalList(items, { pageSize: 50, cap: 5 }),
    );
    expect(result.current.shownCount).toBe(5);
    expect(result.current.remaining).toBe(115);
    expect(result.current.hasMore).toBe(false);
  });
});

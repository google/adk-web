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

import { describe, expect, it, vi } from 'vitest';
import { bindBreakpointHysteresis, matchesNarrowViewport } from '../breakpoint.ts';

function fakeWindow(initialWidth: number) {
  let width = initialWidth;
  type Listener = (e: MediaQueryListEvent) => void;
  const queries = new Map<string, { matches: boolean; listeners: Set<Listener> }>();

  const evalQuery = (q: string): boolean => {
    const max = q.match(/max-width:\s*(\d+)px/);
    if (max) return width <= Number(max[1]);
    const min = q.match(/min-width:\s*(\d+)px/);
    if (min) return width >= Number(min[1]);
    return false;
  };

  const view = {
    matchMedia: (q: string) => {
      let entry = queries.get(q);
      if (!entry) {
        entry = { matches: evalQuery(q), listeners: new Set() };
        queries.set(q, entry);
      }
      const mql = {
        media: q,
        get matches() {
          return entry!.matches;
        },
        addEventListener: (_type: string, fn: Listener) => {
          entry!.listeners.add(fn);
        },
        removeEventListener: (_type: string, fn: Listener) => {
          entry!.listeners.delete(fn);
        },
      };
      return mql as unknown as MediaQueryList;
    },
  } as unknown as Window;

  const resize = (nextWidth: number) => {
    width = nextWidth;
    for (const [q, entry] of queries) {
      const next = evalQuery(q);
      if (next !== entry.matches) {
        entry.matches = next;
        for (const fn of [...entry.listeners]) {
          fn({ matches: next, media: q } as MediaQueryListEvent);
        }
      }
    }
  };

  return { view, resize, queries };
}

describe('core/platform/breakpoint', () => {
  it('detects narrow viewports via max-width breakpoint - 1px', () => {
    const { view, resize } = fakeWindow(1079);
    expect(matchesNarrowViewport(1080, view)).toBe(true);
    resize(1080);
    expect(matchesNarrowViewport(1080, view)).toBe(false);
    expect(matchesNarrowViewport(1080, null)).toBe(false);
  });

  it('fires collapse below threshold, holds steady inside hysteresis deadband, and expands only above hysteresis', () => {
    const { view, resize, queries } = fakeWindow(1200);
    const onInit = vi.fn();
    const onCollapse = vi.fn();
    const onExpand = vi.fn();

    const stop = bindBreakpointHysteresis({
      collapseBelow: 1080,
      hysteresis: 48,
      onInit,
      onCollapse,
      onExpand,
      view,
    });

    expect(onInit).toHaveBeenCalledWith(false);
    expect(onCollapse).not.toHaveBeenCalled();
    expect(onExpand).not.toHaveBeenCalled();

    // Cross below 1080 -> collapses once.
    resize(1024);
    expect(onCollapse).toHaveBeenCalledTimes(1);
    expect(onExpand).toHaveBeenCalledTimes(0);

    // Widen into hysteresis deadband (1080..1127) -> neither collapses nor expands.
    resize(1100);
    resize(1127);
    expect(onCollapse).toHaveBeenCalledTimes(1);
    expect(onExpand).toHaveBeenCalledTimes(0);

    // Cross above 1080 + 48 = 1128 -> expands once.
    resize(1128);
    expect(onExpand).toHaveBeenCalledTimes(1);

    // Cleanup detaches every matchMedia listener cleanly.
    stop();
    for (const entry of queries.values()) {
      expect(entry.listeners.size).toBe(0);
    }
    resize(800);
    expect(onCollapse).toHaveBeenCalledTimes(1);
  });
});

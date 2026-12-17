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

// After `undoSource('agent')` marks entries reverted, `canUndo` and
// `canRedo` tell the truth, `undo` and `redo` announce nothing for a step that changed nothing, and `undoSource` puts
// several controls back newest first. The tests marked "failed before" failed on the earlier code.
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { createChange } from '../../kernel/change.ts';
import { resetInputTracking } from '../../kernel/inputSource.ts';
import { createStore } from '../../kernel/store.ts';
import { withSource } from '../../observe/observe.ts';
import { useHistory } from '../../../react/useHistory.ts';
import { createHistory, type History } from '../history.ts';

const histories: History[] = [];
const said: string[] = [];
afterEach(() => {
  while (histories.length) histories.pop()?.destroy();
  cleanup();
  resetInputTracking();
  said.length = 0;
});
// The messages record what would be announced; the live region itself stays off.
const make = () => {
  const history = createHistory({
    coalesce: false,
    announce: false,
    messages: {
      undone: (entry) => {
        said.push(`undone ${entry}`);
        return entry;
      },
      redone: (entry) => {
        said.push(`redone ${entry}`);
        return entry;
      },
    },
  });
  histories.push(history);
  return history;
};
type Opts = { onValueChange?: (value: string) => void };
const owner = (initial: string, options: Opts = {}) => {
  const store = createStore({ value: initial });
  const change = createChange<Opts, { value: string }>({ store, options: () => options });
  return { store, change };
};

describe('XJ-09: reverted entries are no step for canUndo, canRedo, undo, redo', () => {
  it('canUndo is false and undo says nothing when every entry before the position is reverted (failed before)', () => {
    const a = owner('v0');
    const history = make();
    withSource('agent', () => a.change('value', 'v1', { reason: 'item-press' }));
    expect(history.undoSource('agent')).toEqual([]);
    expect(a.store.get().value).toBe('v0');
    expect(history.canUndo()).toBe(false);
    expect(history.undo()).toEqual([]);
    expect(said).toEqual([]);
    expect(a.store.get().value).toBe('v0');
    expect(history.position()).toBe(1);
  });

  it('canRedo is false and redo says nothing when the redo tail is all reverted (failed before: "Redone" for v2)', () => {
    const a = owner('v0');
    const history = make();
    a.change('value', 'v1', { reason: 'item-press', source: 'keyboard' });
    withSource('agent', () => a.change('value', 'v2', { reason: 'item-press' }));
    history.undoSource('agent');
    expect(history.canUndo()).toBe(true);
    history.undo();
    expect(a.store.get().value).toBe('v0');
    history.redo();
    expect(a.store.get().value).toBe('v1');
    said.length = 0;
    expect(history.canRedo()).toBe(false);
    expect(history.redo()).toEqual([]);
    expect(said).toEqual([]);
    expect(a.store.get().value).toBe('v1');
    expect(history.position()).toBe(1);
  });

  it('undo and redo still step over a reverted entry to the next one in effect, and announce it (guard)', () => {
    const a = owner('v0');
    const history = make();
    a.change('value', 'v1', { reason: 'item-press', source: 'keyboard' });
    withSource('agent', () => a.change('value', 'v2', { reason: 'item-press' }));
    history.undoSource('agent');
    expect(history.undo()).toEqual([]);
    expect(history.position()).toBe(0);
    expect(said).toHaveLength(1);
    expect(said[0]).toMatch(/^undone .*v1/);
    expect(history.canUndo()).toBe(false);
    expect(history.canRedo()).toBe(true);
  });

  it('undoSource puts several controls back newest first (failed before: oldest first)', () => {
    const order: string[] = [];
    const country = owner('us', { onValueChange: (value) => order.push(`country:${value}`) });
    const city = owner('nyc', { onValueChange: (value) => order.push(`city:${value}`) });
    const history = make();
    withSource('agent', () => {
      country.change('value', 'fr', { reason: 'item-press' });
      city.change('value', 'paris', { reason: 'item-press' });
    });
    order.length = 0;
    expect(history.undoSource('agent')).toEqual([]);
    expect(order).toEqual(['city:nyc', 'country:us']);
    expect(history.canUndo()).toBe(false);
  });
});

describe('XJ-09: useHistory flags match the history', () => {
  it('canUndo turns false once undoSource reverted every entry (failed before: the hook kept position > 0)', () => {
    const a = owner('v0');
    const { result } = renderHook(() => useHistory({ coalesce: false, announce: false }));
    act(() => {
      withSource('agent', () => a.change('value', 'v1', { reason: 'item-press' }));
    });
    expect(result.current.canUndo).toBe(true);
    act(() => {
      result.current.undoSource('agent');
    });
    expect(a.store.get().value).toBe('v0');
    expect(result.current.canUndo).toBe(false);
    expect(result.current.canRedo).toBe(false);
  });
});

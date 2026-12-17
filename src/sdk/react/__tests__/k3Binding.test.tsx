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

// The React binding's review findings: `useRovingFocus` reads options once, and
// `remember: false` moves the stop off the focused item; and hooks don't pass a handled key on to React handlers
// above (grid cells take focus from a right click or a prevented press). Each test failed before the fix.
import { afterEach, describe, expect, it } from 'vitest';
import { act, Children, cloneElement, StrictMode, type KeyboardEvent as ReactKeyboardEvent, type ReactElement, type Ref } from 'react';
import { definePrimitive } from '../../core/kernel/primitive.ts';
import { usePrimitive } from '../usePrimitive.ts';
import { createRoot } from 'react-dom/client';
import { useRovingFocus, type UseRovingFocusOptions } from '../useRovingFocus.ts';
import { useGridFocus, type UseGridFocusOptions } from '../useGridFocus.ts';
import { checkOptionsApply, frozenOptions, renderHookWith } from '../../testing/hookOptions.ts';
import { pointer, press } from '../../testing/input.ts';

const run = (step: () => Promise<void>) => act(step);
// Test labels, not product copy.
const AFTER = 'After';
const OPEN = 'Open';

afterEach(() => {
  document.body.innerHTML = '';
});

const KEYS = ['apple', 'banana', 'cherry'] as const;
type RovingProps = UseRovingFocusOptions & { labels?: Record<string, string>; selected?: string; keys?: readonly string[] };

function useRovingList(props: RovingProps) {
  return { roving: useRovingFocus(props), props };
}
const rovingView = ({ roving, props }: ReturnType<typeof useRovingList>) => (
  <div role="tablist">
    {(props.keys ?? KEYS).map((key) => (
      <button key={key} id={key} role="tab" {...roving.itemProps(key, { preferred: props.selected === key })}>
        {props.labels?.[key] ?? key}
      </button>
    ))}
  </div>
);
const tabIndexes = () => KEYS.map((key) => (document.getElementById(key) as HTMLElement | null)?.tabIndex);

describe('XF-06: useRovingFocus with remember: false', () => {
  it('keeps the stop on the focused item while the arrows move, and returns it to the preferred item when focus leaves', async () => {
    const harness = await renderHookWith(useRovingList, { remember: false, orientation: 'horizontal', selected: 'apple' } as RovingProps, (result) => (
      <>
        {rovingView(result)}
        <button id="after">{AFTER}</button>
      </>
    ));
    expect(tabIndexes()).toEqual([0, -1, -1]);
    await run(async () => (document.getElementById('apple') as HTMLElement).focus());
    await press(document, 'ArrowRight', run);
    expect(document.activeElement?.id).toBe('banana');
    expect(tabIndexes()).toEqual([-1, 0, -1]);
    await press(document, 'Tab', run);
    expect(document.activeElement?.id).toBe('after');
    expect(tabIndexes()).toEqual([0, -1, -1]);
    await press(document, 'Shift+Tab', run);
    expect(document.activeElement?.id).toBe('apple');
    await harness.unmount();
  });
});

describe('XF-06: useRovingFocus applies options changed after mount', () => {
  const claimLog: string[] = [];
  it('typeahead labels, move, order, claims and remember all follow the latest render', async () => {
    const reports = await checkOptionsApply<RovingProps, ReturnType<typeof useRovingList>>(useRovingList, [
      {
        name: 'typeahead.label',
        // Virtual order with an unrendered key, named only through `label`.
        first: { typeahead: { label: () => '' }, order: () => [...KEYS, 'date'], keys: KEYS },
        next: { typeahead: { label: (key: string) => (key === 'date' ? 'Date' : key) }, order: () => [...KEYS, 'date'], keys: KEYS },
        view: rovingView,
        async applied(harness) {
          await run(async () => (document.getElementById('apple') as HTMLElement).focus());
          await press(document, 'd', run);
          return harness.result().roving.stop === 'date';
        },
      },
      {
        name: 'move',
        first: {},
        next: { move: (event, context) => (event.key === 'x' ? (context.items.at(-1)?.key ?? undefined) : undefined) },
        view: rovingView,
        async applied() {
          await run(async () => (document.getElementById('apple') as HTMLElement).focus());
          await press(document, 'x', run);
          return document.activeElement?.id === 'cherry';
        },
      },
      {
        name: 'order',
        first: {},
        next: { order: () => ['cherry', 'banana', 'apple'] },
        view: rovingView,
        async applied() {
          await run(async () => (document.getElementById('apple') as HTMLElement).focus());
          await press(document, 'ArrowDown', run);
          // In the new order, apple is last: ArrowDown stays.
          return document.activeElement?.id === 'apple';
        },
      },
      {
        // `claims` decides the stop in the render before any item binds; the bound items then settle it.
        name: 'claims',
        first: { keys: [] },
        next: { keys: KEYS, claims: (_state, item) => item.key === 'cherry' },
        view: (result) => {
          const markup = rovingView(result);
          if ((result.props.keys ?? KEYS).length && result.roving.stop === null) {
            claimLog.push(KEYS.map((key) => result.roving.itemProps(key).tabIndex).join(','));
          }
          return markup;
        },
        applied: () => claimLog[0] === '-1,-1,0',
      },
      {
        name: 'remember',
        first: { remember: true, selected: 'apple' },
        next: { remember: false, selected: 'apple' },
        view: (result) => (
          <>
            {rovingView(result)}
            <button id="after">{AFTER}</button>
          </>
        ),
        async applied() {
          await run(async () => (document.getElementById('apple') as HTMLElement).focus());
          await press(document, 'ArrowDown', run);
          await press(document, 'Tab', run);
          return (document.getElementById('apple') as HTMLElement).tabIndex === 0;
        },
      },
    ]);
    expect(frozenOptions(reports)).toEqual([]);
  });
});

describe('XF-17: the stop before any item binds', () => {
  it('a claimed item filtered out before it binds leaves one Tab stop, not zero', async () => {
    const seen: number[][] = [];
    const harness = await renderHookWith(
      (_props: { keys: readonly string[] }) => useRovingFocus({}),
      { keys: KEYS },
      (roving) => {
        // Read the stop of a pass before bind, the way a render does, for two passes with different items.
        if (roving.stop === null) seen.push(['apple', 'banana', 'cherry'].map((key) => roving.roving.tabIndex({ stop: null }, { key, props: {} })));
        if (roving.stop === null) seen.push(['banana', 'cherry'].map((key) => roving.roving.tabIndex({ stop: null }, { key, props: {} })));
        return null;
      },
    );
    expect(seen[0]).toEqual([0, -1, -1]);
    expect(seen[1]).toEqual([0, -1]);
    await harness.unmount();
  });
});

describe('XF-17: the preferred item holds the stop once the group mounts', () => {
  it('a selected second tab has the only Tab stop after the mounting commit', async () => {
    const harness = await renderHookWith(useRovingList, { remember: false, selected: 'banana' } as RovingProps, rovingView);
    // The pre-bind pass claims the first item; binding settles the stop on the preferred one in the same commit
    // (a microtask in the layout phase, before the browser paints).
    expect(tabIndexes()).toEqual([-1, 0, -1]);
    await harness.unmount();
  });
});

describe('XF-10: hooks pass a handled key on to React handlers above', () => {
  it('a parent onKeyDown sees isDefaultPrevented() after useRovingFocus moved focus', async () => {
    const seen: boolean[] = [];
    const host = document.createElement('div');
    document.body.append(host);
    function List() {
      const roving = useRovingFocus({});
      return (
        <div onKeyDown={(event: ReactKeyboardEvent) => seen.push(event.isDefaultPrevented())}>
          {KEYS.map((key) => (
            <button key={key} id={key} {...roving.itemProps(key)}>
              {key}
            </button>
          ))}
        </div>
      );
    }
    const root = createRoot(host);
    await act(async () => root.render(<List />));
    await run(async () => (document.getElementById('apple') as HTMLElement).focus());
    await press(document, 'ArrowDown', run);
    expect(document.activeElement?.id).toBe('banana');
    expect(seen).toEqual([true]);
    await act(async () => root.unmount());
  });

  it('a parent onKeyDown sees isDefaultPrevented() after useGridFocus moved focus', async () => {
    const seen: boolean[] = [];
    const host = document.createElement('div');
    document.body.append(host);
    function Grid() {
      const grid = useGridFocus({ rows: 2, cols: 2 });
      return (
        <div role="grid" onKeyDown={(event: ReactKeyboardEvent) => seen.push(event.isDefaultPrevented())}>
          {[0, 1].map((row) => (
            <div role="row" key={row}>
              {[0, 1].map((col) => (
                <div role="gridcell" key={col} id={`c${row}${col}`} {...grid.cellProps({ row, col })}>
                  {row}
                  {col}
                </div>
              ))}
            </div>
          ))}
        </div>
      );
    }
    const root = createRoot(host);
    await act(async () => root.render(<Grid />));
    await run(async () => (document.getElementById('c00') as HTMLElement).focus());
    await press(document, 'ArrowDown', run);
    expect(document.activeElement?.id).toBe('c10');
    expect(seen).toEqual([true]);
    await act(async () => root.unmount());
  });

  it('a grid cell ignores a secondary-button press and a press the user prevented', async () => {
    // A right press still focuses the cell in a browser (its mousedown), so the proof is the press handler itself: it
    // makes no item-press move.
    const moves: string[] = [];
    const harness = await renderHookWith(
      () => useGridFocus({ rows: 1, cols: 3, onActiveChange: (cell, details) => moves.push(`${cell.col}:${details.reason}`) }),
      {},
      (grid) => (
        <div role="grid">
          <div role="row">
            {[0, 1, 2].map((col) => (
              <div role="gridcell" key={col} id={`g${col}`} {...grid.cellProps({ row: 0, col }, col === 2 ? { onPointerDown: (event: { preventDefault(): void }) => event.preventDefault() } : undefined)}>
                {col}
              </div>
            ))}
          </div>
        </div>
      ),
    );
    const grid = harness.result().grid;
    const right = new MouseEvent('pointerdown', { button: 2, cancelable: true });
    expect(grid.pointerdown(right, { row: 0, col: 1 })).toBe(false);
    const prevented = new MouseEvent('pointerdown', { button: 0, cancelable: true });
    prevented.preventDefault();
    expect(grid.pointerdown(prevented, { row: 0, col: 1 })).toBe(false);
    expect(moves.filter((move) => move.endsWith('item-press'))).toEqual([]);
    // Through the DOM: the user's preventDefault keeps the press from moving the active cell.
    await pointer(document.getElementById('g2') as HTMLElement, {}, run);
    expect(moves).not.toContain('2:item-press');
    await pointer(document.getElementById('g1') as HTMLElement, {}, run);
    expect(moves).toContain('1:item-press');
    await harness.unmount();
  });
});

describe('XF-06 class: useGridFocus applies options changed after mount', () => {
  type GridProps = UseGridFocusOptions;
  const useGrid = (props: GridProps) => useGridFocus(props);
  const view = (grid: ReturnType<typeof useGridFocus>) => (
    <div role="grid">
      {[0, 1, 2].map((row) => (
        <div role="row" key={row}>
          {[0, 1, 2].map((col) => (
            <div role="gridcell" key={col} id={`k${row}${col}`} {...grid.cellProps({ row, col })}>
              {row}
              {col}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
  it('rows, cols, wrap, homeEnd, disabled and scroll follow the latest render', async () => {
    const focusCell = (id: string) => run(async () => (document.getElementById(id) as HTMLElement).focus());
    const reports = await checkOptionsApply<GridProps, ReturnType<typeof useGridFocus>>(useGrid, [
      {
        name: 'wrap',
        first: { rows: 3, cols: 3 },
        next: { rows: 3, cols: 3, wrap: 'flow' },
        view,
        async applied() {
          await focusCell('k02');
          await press(document, 'ArrowRight', run);
          return document.activeElement?.id === 'k10';
        },
      },
      {
        name: 'homeEnd',
        first: { rows: 3, cols: 3 },
        next: { rows: 3, cols: 3, homeEnd: 'grid' },
        view,
        async applied() {
          await focusCell('k11');
          await press(document, 'End', run);
          return document.activeElement?.id === 'k22';
        },
      },
      {
        name: 'disabled',
        first: { rows: 3, cols: 3 },
        next: { rows: 3, cols: 3, disabled: (cell) => cell.row === 1 && cell.col === 0 },
        view,
        async applied() {
          await focusCell('k00');
          await press(document, 'ArrowDown', run);
          return document.activeElement?.id === 'k20';
        },
      },
      {
        name: 'scroll',
        first: { rows: 3, cols: 3 },
        next: { rows: 3, cols: 3, scroll: false },
        view,
        async applied() {
          let scrolled = 0;
          for (const el of document.querySelectorAll<HTMLElement>('[role="gridcell"]')) el.scrollIntoView = () => void (scrolled += 1);
          await focusCell('k00');
          await press(document, 'ArrowDown', run);
          return document.activeElement?.id === 'k10' && scrolled === 0;
        },
      },
    ]);
    expect(frozenOptions(reports)).toEqual([]);
  });
});

/** A forwarder like the kit Tooltip: it clones its child and calls the child's ref with null, never its cleanup. */
function Forward({ children }: { children: ReactElement<{ ref?: Ref<HTMLElement> }> }) {
  const child = Children.only(children);
  const ref = child.props.ref;
  return cloneElement(child, {
    ref: (el: HTMLElement | null) => {
      if (typeof ref === 'function') ref(el);
    },
  });
}

describe('XG-05: a ref forwarder that passes null tears the binding down', () => {
  it('usePrimitive binds a forwarded part once under StrictMode and unbinds it when the forwarder drops it', async () => {
    let live = 0;
    const probe = definePrimitive({
      name: 'k3-forwarded',
      state: () => ({}),
      api: () => ({}),
      parts: (part) => ({
        trigger: part({
          bind: () => {
            live += 1;
            return () => {
              live -= 1;
            };
          },
        }),
      }),
    });
    function Probe({ show }: { show: boolean }) {
      const { props } = usePrimitive(probe, {});
      return show ? (
        <Forward>
          <button type="button" {...props('trigger')}>
            {OPEN}
          </button>
        </Forward>
      ) : null;
    }
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    await act(async () => root.render(<StrictMode><Probe show /></StrictMode>));
    expect(live).toBe(1);
    await act(async () => root.render(<StrictMode><Probe show={false} /></StrictMode>));
    expect(live).toBe(0);
    await act(async () => root.unmount());
  });

  it('useGridFocus binds a forwarded cell once under StrictMode', async () => {
    let binds = 0;
    function Grid() {
      const grid = useGridFocus({ rows: 2, cols: 1 });
      const bind = grid.grid.bind;
      if (!(bind as { counted?: boolean }).counted) {
        const counted = (el: HTMLElement, place: Parameters<typeof bind>[1]) => {
          // eslint-disable-next-line react-hooks/globals -- the test counts binds from inside the hook's object
          binds += 1;
          const leave = bind(el, place);
          return () => {
            binds -= 1;
            leave();
          };
        };
        (counted as { counted?: boolean }).counted = true;
        // eslint-disable-next-line react-hooks/immutability -- a test spy on the core object, installed once
        grid.grid.bind = counted;
      }
      return (
        <div role="grid">
          {[0, 1].map((row) => (
            <div role="row" key={row}>
              <Forward>
                <div role="gridcell" id={`f${row}`} {...grid.cellProps({ row, col: 0 })}>
                  {row}
                </div>
              </Forward>
            </div>
          ))}
        </div>
      );
    }
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    await act(async () => root.render(<StrictMode><Grid /></StrictMode>));
    expect(binds).toBe(2);
    await act(async () => root.unmount());
  });
});

describe('XG-16: grid keys leave browser tab shortcuts alone', () => {
  it('Ctrl+PageDown and Meta+PageUp are not taken', async () => {
    const harness = await renderHookWith(() => useGridFocus({ rows: 20, cols: 1 }), {}, (grid) => (
      <div role="grid">
        {Array.from({ length: 20 }, (_, row) => (
          <div role="row" key={row}>
            <div role="gridcell" id={`p${row}`} {...grid.cellProps({ row, col: 0 })}>
              {row}
            </div>
          </div>
        ))}
      </div>
    ));
    await run(async () => (document.getElementById('p5') as HTMLElement).focus());
    await press(document, 'Control+PageDown', run);
    expect(document.activeElement?.id).toBe('p5');
    await press(document, 'Meta+PageUp', run);
    expect(document.activeElement?.id).toBe('p5');
    await press(document, 'PageDown', run);
    expect(document.activeElement?.id).toBe('p15');
    await harness.unmount();
  });
});

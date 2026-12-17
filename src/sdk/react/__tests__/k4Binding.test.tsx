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

// The React binding's review findings: `useViewport` and `useDrag`
// pass a handled key or press on to React handlers above, and `useListbox`
// drops the ref and meta of a key no element renders. The tests marked "failed before" failed before the fix.
import React, { StrictMode, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { useViewport } from '../useViewport.ts';
import { useDrag } from '../useDrag.ts';
import { useListbox } from '../useListbox.ts';
import { useRovingFocus } from '../useRovingFocus.ts';
import { renderToString } from 'react-dom/server';
import { drag, press } from '../../testing/input.ts';
import { bindDrag, type DragEnd } from '../../core/drag/bindDrag.ts';
import { fire, installFrames } from '../../core/drag/__tests__/dragHarness.ts';

const run = (step: () => Promise<void>) => act(step);

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

describe('B-04: useViewport and useDrag pass a handled event on to React handlers above', () => {
  it('a parent onKeyDown sees isDefaultPrevented() after a zoom key (failed before: false)', async () => {
    const seen: boolean[] = [];
    function Stage() {
      const view = useViewport({ defaultValue: { x: 0, y: 0, zoom: 1 } });
      return (
        <div onKeyDown={(event: ReactKeyboardEvent) => seen.push(event.isDefaultPrevented())}>
          <div data-testid="stage" tabIndex={0} {...view.surfaceProps()} />
          <output data-testid="zoom">{view.viewport.zoom}</output>
        </div>
      );
    }
    const { getByTestId } = render(<Stage />);
    await run(async () => getByTestId('stage').focus());
    await press(document, '+', run);
    expect(Number(getByTestId('zoom').textContent)).toBeGreaterThan(1);
    expect(seen).toEqual([true]);
    // A key the viewport leaves alone stays unhandled for the parent.
    await press(document, 'x', run);
    expect(seen).toEqual([true, false]);
  });

  it('a parent onPointerDown sees the press as the core left it, and a drag still starts and ends', async () => {
    const seen: boolean[] = [];
    const ends: string[] = [];
    function Grip() {
      const drag = useDrag({ onEnd: (_event, end) => ends.push(end.reason) });
      return (
        <div onPointerDown={(event: ReactPointerEvent) => seen.push(event.isDefaultPrevented())}>
          <button type="button" data-testid="grip" {...drag.dragProps}>
            grip
          </button>
        </div>
      );
    }
    const { getByTestId } = render(
      <StrictMode>
        <Grip />
      </StrictMode>,
    );
    const grip = getByTestId('grip');
    await drag(grip, [{ x: 10, y: 10 }, { x: 25, y: 10 }, { x: 40, y: 10 }], {}, run);
    // The drag core does not prevent the press (a click must still focus the grip), so the parent reads false.
    expect(seen).toEqual([false]);
    expect(ends).toEqual(['release']);
  });
});

describe('XF-10 rest (wave3-xfamily Part A): useListbox passes a handled key on to React handlers above', () => {
  it('roving options and a combobox input both mark a handled arrow as handled (failed before: false)', async () => {
    const seen: boolean[] = [];
    function Lists() {
      const roving = useListbox({});
      const combo = useListbox({ focus: 'activedescendant', owner: 'input', items: ['a', 'b'] });
      return (
        <div onKeyDown={(event: ReactKeyboardEvent) => seen.push(event.isDefaultPrevented())}>
          <div {...roving.listProps({ 'aria-label': 'Services' })}>
            {['alpha', 'beta'].map((name) => (
              <div key={name} data-name={name} {...roving.optionProps(name, { label: name })}>
                {name}
              </div>
            ))}
          </div>
          <input data-name="combo" {...combo.inputProps({ expanded: true })} />
          <div {...combo.listProps({ 'aria-label': 'Letters' })}>
            {['a', 'b'].map((key) => (
              <div key={key} {...combo.optionProps(key)}>
                {key}
              </div>
            ))}
          </div>
        </div>
      );
    }
    render(<Lists />);
    await run(async () => (document.querySelector('[data-name="alpha"]') as HTMLElement).focus());
    await press(document, 'ArrowDown', run);
    expect(document.activeElement?.getAttribute('data-name')).toBe('beta');
    await run(async () => (document.querySelector('[data-name="combo"]') as HTMLElement).focus());
    await press(document, 'ArrowDown', run);
    expect(seen).toEqual([true, true]);
  });
});

describe('XF-11 rest (wave3-xfamily Part A): a drag leaves an Escape another handler already took', () => {
  it('a window capture listener that prevents Escape keeps the drag going (failed before: the drag canceled)', () => {
    const frames = installFrames();
    document.body.innerHTML = '<button id="grip">grip</button>';
    const el = document.getElementById('grip') as HTMLElement;
    const take = (event: KeyboardEvent) => {
      if (event.key === 'Escape') event.preventDefault();
    };
    window.addEventListener('keydown', take, true);
    const ends: DragEnd[] = [];
    try {
      const down = fire(el, 'pointerdown', { x: 10, y: 10 });
      const stop = bindDrag(el, down, { threshold: 6, onMove: () => {}, onEnd: (_event, end) => ends.push(end) });
      fire(document, 'pointermove', { x: 40, y: 10 });
      frames.frame();
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      expect(ends).toEqual([]);
      window.removeEventListener('keydown', take, true);
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      expect(ends).toEqual([expect.objectContaining({ canceled: true, reason: 'escape-key' })]);
      stop();
    } finally {
      window.removeEventListener('keydown', take, true);
      frames.restore();
    }
  });
});

describe('XF-17 rest (wave3-xfamily Part A): the first render pass and the preferred item', () => {
  // Answered, not changed: the first pass cannot see items that render after it, so it claims the first eligible one
  // and binding moves the stop to the preferred item before paint (k3Binding XF-17). A caller that knows its selected
  // key passes `claims`, and then even a server render names it.
  function Tabs({ withClaims }: { withClaims: boolean }) {
    const roving = useRovingFocus(withClaims ? { claims: (_state, item) => item.key === 'beta' } : {});
    return (
      <div role="tablist">
        {['alpha', 'beta', 'gamma'].map((key) => (
          <button key={key} role="tab" {...roving.itemProps(key, { preferred: key === 'beta' })}>
            {key}
          </button>
        ))}
      </div>
    );
  }
  const stops = (html: string) => [...html.matchAll(/tabindex="(-?\d)"/g)].map((m) => Number(m[1]));

  it('a server render with claims gives the preferred item the only stop; without it, the first item', () => {
    expect(stops(renderToString(<Tabs withClaims />))).toEqual([-1, 0, -1]);
    expect(stops(renderToString(<Tabs withClaims={false} />))).toEqual([0, -1, -1]);
  });
});

describe('B-07: useListbox drops the ref and meta of a key no element renders', () => {
  function List({ names }: { names: string[] }) {
    const lb = useListbox({});
    refs.push(Object.fromEntries(names.map((name) => [name, (lb.optionProps(name, { label: name }) as { ref: unknown }).ref])));
    return (
      <div {...lb.listProps({ 'aria-label': 'Services' })}>
        {names.map((name) => (
          <div key={name} data-name={name} {...lb.optionProps(name, { label: name })}>
            {name}
          </div>
        ))}
      </div>
    );
  }
  let refs: Record<string, unknown>[] = [];

  it('a key that leaves and comes back gets a new ref callback (failed before: the same one, kept forever)', async () => {
    refs = [];
    const { rerender } = render(<List names={['alpha', 'beta', 'gamma']} />);
    const first = refs.at(-1)!.beta;
    // A re-render with the key still there keeps its callback, so React does not rebind it.
    rerender(<List names={['alpha', 'beta', 'gamma']} />);
    expect(refs.at(-1)!.beta).toBe(first);
    rerender(<List names={['alpha', 'gamma']} />);
    await act(async () => {
      await Promise.resolve();
    });
    rerender(<List names={['alpha', 'beta', 'gamma']} />);
    expect(refs.at(-1)!.beta).not.toBe(first);
  });

  it('a moved key keeps its binding: arrows still walk the new order under StrictMode', async () => {
    refs = [];
    const { rerender } = render(
      <StrictMode>
        <List names={['alpha', 'beta', 'gamma']} />
      </StrictMode>,
    );
    rerender(
      <StrictMode>
        <List names={['gamma', 'alpha', 'beta']} />
      </StrictMode>,
    );
    await act(async () => {
      await Promise.resolve();
    });
    const option = (name: string) => document.querySelector(`[data-name="${name}"]`) as HTMLElement;
    await run(async () => option('gamma').focus());
    await press(document, 'ArrowDown', run);
    expect(document.activeElement).toBe(option('alpha'));
    await press(document, 'ArrowDown', run);
    expect(document.activeElement).toBe(option('beta'));
  });
});

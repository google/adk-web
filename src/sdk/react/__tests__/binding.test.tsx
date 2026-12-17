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

// Binding hardening. Some tests render with createRoot and real
// scheduling, no act(), because act flushes passive effects early and hid the bug.
import { StrictMode, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { definePrimitive } from '../../core/kernel/primitive.ts';
import { attrsToProps } from '../reactProps.ts';
import { usePrimitive } from '../usePrimitive.ts';
import { useRovingFocus } from '../useRovingFocus.ts';
import { useGridFocus } from '../useGridFocus.ts';

const SUMMARY = 'More';
const wait = (ms = 60) => new Promise((resolve) => setTimeout(resolve, ms));
/**
 * Polls until `check` holds or `limit` ms pass (review wave2-popups-base F-10: a fixed 60ms wait failed under a
 * parallel run). A render that never comes still fails, at the limit.
 */
async function until(check: () => boolean, limit = 3000): Promise<void> {
  const end = Date.now() + limit;
  while (!check() && Date.now() < end) await wait(10);
}

describe('usePrimitive sees store writes made before React subscribes (K1)', () => {
  const env = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
  let previous: boolean | undefined;
  let host: HTMLElement;
  let root: Root | null = null;
  beforeEach(() => {
    previous = env.IS_REACT_ACT_ENVIRONMENT;
    env.IS_REACT_ACT_ENVIRONMENT = false;
    host = document.createElement('div');
    document.body.append(host);
  });
  afterEach(async () => {
    root?.unmount();
    root = null;
    host.remove();
    env.IS_REACT_ACT_ENVIRONMENT = previous;
    await wait(0);
  });

  const probe = definePrimitive({
    name: 'probe',
    state: () => ({ bound: false, later: false }),
    api: () => ({}),
    parts: (part) => ({
      root: part({
        attrs: (s) => ({ 'data-bound': String(s.bound), 'data-later': String(s.later) }),
        bind: (_el, { store }) => {
          store.set({ bound: true });
          queueMicrotask(() => store.set({ later: true }));
        },
      }),
    }),
  });
  const Probe = () => {
    const { props } = usePrimitive(probe, {});
    return <div {...props('root')} />;
  };

  it('a write in bind and one in a microtask after it both render', async () => {
    root = createRoot(host);
    root.render(<Probe />);
    await until(() => host.firstElementChild?.getAttribute('data-later') === 'true' && host.firstElementChild?.getAttribute('data-bound') === 'true');
    expect(host.firstElementChild?.getAttribute('data-bound')).toBe('true');
    expect(host.firstElementChild?.getAttribute('data-later')).toBe('true');
  });

  it('the same under StrictMode', async () => {
    root = createRoot(host);
    root.render(
      <StrictMode>
        <Probe />
      </StrictMode>,
    );
    await until(() => host.firstElementChild?.getAttribute('data-later') === 'true' && host.firstElementChild?.getAttribute('data-bound') === 'true');
    expect(host.firstElementChild?.getAttribute('data-bound')).toBe('true');
    expect(host.firstElementChild?.getAttribute('data-later')).toBe('true');
  });
});

describe('an author id on a part reaches every reference (K3)', () => {
  afterEach(cleanup);
  const button = definePrimitive({
    name: 'menu-button',
    state: () => ({}),
    api: () => ({}),
    parts: (part) => ({
      trigger: part({ attrs: (_s, { id, partId }) => ({ id, 'aria-controls': partId('popup') }) }),
      popup: part({ attrs: (_s, { id, partId }) => ({ id, 'aria-labelledby': partId('trigger') }) }),
    }),
  });
  const Button = ({ triggerId }: { triggerId?: string }) => {
    const { props } = usePrimitive(button, {});
    return (
      <>
        <div data-testid="popup" {...props('popup')} />
        <button {...props('trigger', {}, triggerId ? { id: triggerId } : undefined)} />
      </>
    );
  };

  it('a popup rendered before its trigger names the author id after commit', () => {
    const { getByTestId, getByRole } = render(<Button triggerId="actions-button" />);
    expect(getByRole('button').id).toBe('actions-button');
    expect(getByTestId('popup').getAttribute('aria-labelledby')).toBe('actions-button');
    expect(getByRole('button').getAttribute('aria-controls')).toBe(getByTestId('popup').id);
  });

  it('dropping the author id goes back to the generated one', () => {
    const { getByTestId, getByRole, rerender } = render(<Button triggerId="actions-button" />);
    rerender(<Button />);
    expect(getByTestId('popup').getAttribute('aria-labelledby')).toBe(getByRole('button').id);
    expect(getByRole('button').id).not.toBe('actions-button');
  });
});

describe('hooks drop per-key entries for keys that left (K6)', () => {
  afterEach(cleanup);

  it('useRovingFocus: 1,000 keys rendered in turn keep working, and a key that comes back binds again', async () => {
    let show: (n: number) => void = () => {};
    const List = () => {
      const [n, setN] = useState(0);
      show = setN;
      const { itemProps } = useRovingFocus();
      return (
        <div>
          <button {...itemProps(`k${n}`)}>{`row ${n}`}</button>
          <button {...itemProps('fixed')}>fixed</button>
        </div>
      );
    };
    const { getAllByRole } = render(<List />);
    for (let i = 1; i <= 1000; i += 1) await act(async () => show(i));
    await act(async () => show(0));
    const [first] = getAllByRole('button');
    expect(first.textContent).toBe('row 0');
    expect(getAllByRole('button').filter((el) => el.tabIndex === 0)).toHaveLength(1);
  });

  it('useGridFocus: rows keyed by id that come and go keep one tab stop', async () => {
    let setRows: (rows: string[]) => void = () => {};
    const Grid = () => {
      const [rows, set] = useState(['a', 'b']);
      setRows = set;
      const { cellProps } = useGridFocus({ rows: rows.length, cols: 1 });
      return (
        <div role="grid">
          {rows.map((id, row) => (
            <div role="row" key={id}>
              <div role="gridcell" data-key={id} {...cellProps({ row, col: 0 }, undefined, id)}>
                {id}
              </div>
            </div>
          ))}
        </div>
      );
    };
    const { container } = render(<Grid />);
    for (let i = 0; i < 200; i += 1) await act(async () => setRows([`r${i}`, 'b']));
    expect(container.querySelectorAll('[tabindex="0"]')).toHaveLength(1);
  });
});

describe('attrsToProps booleans (K11)', () => {
  it('open, checked, selected, autofocus and novalidate render as React booleans', () => {
    expect(attrsToProps({ open: '' })).toEqual({ open: true });
    expect(attrsToProps({ open: 'false' })).toEqual({ open: false });
    expect(attrsToProps({ checked: 'true' })).toEqual({ checked: true });
    expect(attrsToProps({ selected: '' })).toEqual({ selected: true });
    expect(attrsToProps({ autofocus: '' })).toEqual({ autoFocus: true });
    expect(attrsToProps({ novalidate: '' })).toEqual({ noValidate: true });
  });

  it('a details part with open: "" renders open in React', () => {
    const details = definePrimitive({
      name: 'details-probe',
      state: () => ({}),
      api: () => ({}),
      parts: (part) => ({ root: part({ attrs: () => ({ open: '' }) }) }),
    });
    const Details = () => {
      const { props } = usePrimitive(details, {});
      return (
        <details {...props('root')}>
          <summary>{SUMMARY}</summary>
        </details>
      );
    };
    const { container } = render(<Details />);
    expect((container.querySelector('details') as HTMLDetailsElement).open).toBe(true);
    cleanup();
  });
});

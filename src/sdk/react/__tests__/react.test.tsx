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

// The React binding: usePrimitive, mergeProps, composeRefs, useStableId and useRovingFocus.
import React, { StrictMode, useCallback } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createChange } from '../../core/kernel/change.ts';
import { definePrimitive } from '../../core/kernel/primitive.ts';
import { composeRefs } from '../composeRefs.ts';
import { mergeProps } from '../mergeProps.ts';
import { usePrimitive } from '../usePrimitive.ts';
import { useRovingFocus } from '../useRovingFocus.ts';

afterEach(cleanup);

const bound = vi.fn();
const toggle = definePrimitive({
  name: 'toggle',
  state: (options: { pressed?: boolean; onPressedChange?: (pressed: boolean) => void }) => ({ pressed: options.pressed ?? false }),
  controlled: ['pressed'],
  sync: (options) => (options.pressed === undefined ? {} : { pressed: options.pressed }),
  api: (context) => {
    const change = createChange(context);
    return { flip: (event?: Event) => change('pressed', !context.store.get().pressed, { reason: 'trigger-press', event }) };
  },
  parts: (part) => ({
    root: part({
      role: 'button',
      focus: 'native',
      press: ({ api }, event) => api.flip(event),
      attrs: (state, { id }) => ({ id, type: 'button', 'aria-pressed': String(state.pressed), tabindex: 0 }),
      bind: (el) => {
        bound(el);
      },
    }),
  }),
});

const Toggle: React.FC<{ pressed?: boolean; onPressedChange?: (pressed: boolean) => void; onClick?: (event: React.MouseEvent) => void; caption: string }> = ({ caption, onClick, ...options }) => {
  // A ref object passed into props() during render trips react-hooks/refs: pass a stable callback ref instead.
  const userRef = useCallback((el: HTMLElement | null) => {
    if (el) el.dataset.userRef = 'attached';
  }, []);
  const { props, state } = usePrimitive(toggle, options);
  return (
    <>
      <button {...props('root', {}, { onClick, ref: userRef, className: 'user' })}>{caption}</button>
      <output data-testid="state">{String(state.pressed)}</output>
    </>
  );
};

describe('usePrimitive', () => {
  it('renders part props in React spelling and the part attribute, with a selector-safe id', () => {
    render(<Toggle caption="Mute" />);
    const button = screen.getByRole('button', { name: 'Mute' });
    expect(button.getAttribute('data-sdk-part')).toBe('toggle');
    expect(button.getAttribute('aria-pressed')).toBe('false');
    expect(button.tabIndex).toBe(0);
    expect(button.className).toBe('user');
    expect(button.dataset.userRef).toBe('attached');
    expect(button.id).toMatch(/^toggle-[A-Za-z0-9_-]+$/);
  });

  it('runs the user handler first, and its preventDefault skips the part handler', () => {
    const { rerender } = render(<Toggle caption="Mute" />);
    const button = screen.getByRole('button');
    fireEvent.click(button);
    expect(button.getAttribute('aria-pressed')).toBe('true');
    rerender(<Toggle caption="Mute" onClick={(event) => event.preventDefault()} />);
    fireEvent.click(button);
    expect(button.getAttribute('aria-pressed')).toBe('true');
  });

  it('shows a controlled value in the same render and reports changes without writing them', () => {
    const onPressedChange = vi.fn();
    const { rerender } = render(<Toggle caption="Mute" pressed onPressedChange={onPressedChange} />);
    expect(screen.getByTestId('state').textContent).toBe('true');
    fireEvent.click(screen.getByRole('button'));
    expect(onPressedChange).toHaveBeenCalledWith(false, expect.anything());
    expect(screen.getByTestId('state').textContent).toBe('true');
    rerender(<Toggle caption="Mute" pressed={false} onPressedChange={onPressedChange} />);
    expect(screen.getByTestId('state').textContent).toBe('false');
  });

  it('binds each element once across renders, and survives StrictMode', () => {
    bound.mockClear();
    const { rerender } = render(
      <StrictMode>
        <Toggle caption="Mute" />
      </StrictMode>,
    );
    const calls = bound.mock.calls.length;
    rerender(
      <StrictMode>
        <Toggle caption="Muted" />
      </StrictMode>,
    );
    expect(bound.mock.calls.length).toBe(calls);
    fireEvent.click(screen.getByRole('button'));
    expect(screen.getByTestId('state').textContent).toBe('true');
  });
});

describe('mergeProps and composeRefs', () => {
  it('joins classes, merges styles and chains handlers user first', () => {
    const order: string[] = [];
    const merged = mergeProps(
      { className: 'a', style: { color: 'red', margin: 1 }, onClick: () => order.push('ours'), id: 'gen' },
      { className: 'b', style: { color: 'blue' }, onClick: () => order.push('user'), id: 'mine' },
    );
    expect(merged.className).toBe('a b');
    expect(merged.style).toEqual({ color: 'blue', margin: 1 });
    expect(merged.id).toBe('mine');
    (merged.onClick as () => void)();
    expect(order).toEqual(['user', 'ours']);
  });

  it('sets every ref and clears them on detach', () => {
    const object = { current: null as HTMLElement | null };
    const callback = vi.fn();
    const el = document.createElement('div');
    const detach = composeRefs<HTMLElement>(object, callback)(el);
    expect(object.current).toBe(el);
    expect(callback).toHaveBeenCalledWith(el);
    if (typeof detach === 'function') detach();
    expect(object.current).toBeNull();
    expect(callback).toHaveBeenLastCalledWith(null);
  });
});

const List: React.FC<{ onMove?: (key: string) => void }> = ({ onMove }) => {
  const roving = useRovingFocus({ loop: true, typeahead: true, onMove: (move) => onMove?.(move.key) });
  return (
    <div role="toolbar" aria-orientation="vertical">
      {['alpha', 'beta', 'gamma'].map((key) => (
        <button key={key} type="button" {...roving.itemProps(key, { disabled: key === 'beta' })}>
          {key}
        </button>
      ))}
    </div>
  );
};

describe('useRovingFocus', () => {
  it('keeps one Tab stop and moves with arrows, loop and typeahead', async () => {
    const onMove = vi.fn();
    render(<List onMove={onMove} />);
    await act(async () => {
      await Promise.resolve();
    });
    const [alpha, beta, gamma] = screen.getAllByRole('button') as HTMLElement[];
    expect([alpha, beta, gamma].map((el) => el?.tabIndex)).toEqual([0, -1, -1]);
    act(() => alpha?.focus());
    fireEvent.keyDown(alpha as HTMLElement, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(gamma);
    expect(onMove).toHaveBeenLastCalledWith('gamma');
    expect([alpha, beta, gamma].map((el) => el?.tabIndex)).toEqual([-1, -1, 0]);
    fireEvent.keyDown(gamma as HTMLElement, { key: 'b' });
    expect(document.activeElement).toBe(beta);
  });
});

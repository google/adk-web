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

// useListbox's refs against the defect class found in useRovingFocus. A ref
// forwarder (the kit Tooltip clones its child with its own ref) calls the ref with null instead of running the cleanup
// it was given; under StrictMode an option then stays joined twice. A user ref that changes after mount must receive
// the element.
import React, { StrictMode } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { useListbox, type UseListboxOptions } from '../../../react/useListbox.ts';
import { press } from '../../../testing/input.ts';

const run = (step: () => Promise<void>) => act(step);
const option = (name: string) => document.querySelector(`[data-name="${name}"]`) as HTMLElement;

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

/** Clones its child with a ref that forwards the element and drops the returned cleanup, as a legacy forwarder does. */
const Forwarder: React.FC<{ children: React.ReactElement<{ ref?: React.Ref<HTMLElement> }> }> = ({ children }) => {
  const childRef = (children.props as { ref?: React.Ref<HTMLElement> }).ref;
  const forward = React.useCallback(
    (el: HTMLElement | null) => {
      if (typeof childRef === 'function') childRef(el);
    },
    [childRef],
  );
  return React.cloneElement(children, { ref: forward });
};

function Forwarded({ names, ...options }: { names: string[] } & UseListboxOptions) {
  const lb = useListbox(options);
  return (
    <Forwarder>
      <div {...lb.listProps({ 'aria-label': 'Services' })}>
        {names.map((name) => (
          <Forwarder key={name}>
            <div data-name={name} {...lb.optionProps(name, { label: name })}>
              {name}
            </div>
          </Forwarder>
        ))}
      </div>
    </Forwarder>
  );
}

describe('useListbox behind a ref forwarder (wave 3, the P07 class)', () => {
  it('roving: one Tab stop under StrictMode, and ArrowDown moves one option', async () => {
    render(
      <StrictMode>
        <Forwarded names={['alpha', 'beta', 'gamma']} />
      </StrictMode>,
    );
    const stops = [...document.querySelectorAll('[role="option"]')].filter((el) => (el as HTMLElement).tabIndex === 0);
    expect(stops).toHaveLength(1);
    await act(async () => option('alpha').focus());
    await press(document, 'ArrowDown', run);
    expect(document.activeElement).toBe(option('beta'));
    await press(document, 'ArrowDown', run);
    expect(document.activeElement).toBe(option('gamma'));
  });

  it('activedescendant: one key press moves the highlight one option under StrictMode', async () => {
    render(
      <StrictMode>
        <Forwarded names={['alpha', 'beta', 'gamma']} focus="activedescendant" />
      </StrictMode>,
    );
    const list = document.querySelector('[role="listbox"]') as HTMLElement;
    await act(async () => list.focus());
    await press(document, 'ArrowDown', run);
    await press(document, 'ArrowDown', run);
    expect(list.getAttribute('aria-activedescendant')).toBe(option('beta').id);
  });
});

describe('useListbox user refs (wave 3)', () => {
  it('an option ref and a list ref given after mount receive their elements; the old ones are let go', () => {
    type Box = { current: HTMLElement | null };
    const make = (): Box => ({ current: null });
    const seen = { listA: make(), listB: make(), optA: make(), optB: make() };
    function Owner({ second }: { second: boolean }) {
      const lb = useListbox();
      return (
        <div {...lb.listProps({ 'aria-label': 'Services', ref: second ? seen.listB : seen.listA })}>
          <div data-name="alpha" {...lb.optionProps('alpha', { label: 'alpha' }, { ref: second ? seen.optB : seen.optA })}>
            alpha
          </div>
        </div>
      );
    }
    const view = render(<Owner second={false} />);
    expect(seen.optA.current).toBe(option('alpha'));
    expect(seen.listA.current?.getAttribute('role')).toBe('listbox');
    view.rerender(<Owner second />);
    expect(seen.optB.current).toBe(option('alpha'));
    expect(seen.optA.current).toBe(null);
    expect(seen.listB.current?.getAttribute('role')).toBe('listbox');
    expect(seen.listA.current).toBe(null);
  });
});

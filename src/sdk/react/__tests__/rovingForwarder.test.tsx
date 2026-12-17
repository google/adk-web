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

// A ref forwarder (the kit Tooltip clones its child with its own ref) calls the item ref with null instead of running
// the cleanup the ref returned. Under StrictMode that used to leave an item joined twice, and the arrows stopped
// The hook now tears the old binding down on null or on a new element.
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { useRovingFocus } from '../useRovingFocus.ts';
import { press } from '../../testing/input.ts';

afterEach(cleanup);

/** Clones its child with a ref that forwards the element and drops the returned cleanup, like a legacy forwarder. */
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

const Bar: React.FC = () => {
  const roving = useRovingFocus({ orientation: 'horizontal' });
  return (
    <div role="toolbar">
      {['a', 'b', 'c'].map((key) => (
        <Forwarder key={key}>
          <button type="button" {...roving.itemProps(key)}>
            {key}
          </button>
        </Forwarder>
      ))}
    </div>
  );
};

describe('useRovingFocus behind a ref forwarder', () => {
  it('keeps one binding per item under StrictMode, so ArrowRight moves', async () => {
    render(
      <React.StrictMode>
        <Bar />
      </React.StrictMode>,
    );
    const [a, b] = screen.getAllByRole('button');
    const stops = screen.getAllByRole('button').filter((el) => el.tabIndex === 0);
    expect(stops).toHaveLength(1);
    await act(async () => a.focus());
    await press(document, 'ArrowRight');
    expect(document.activeElement).toBe(b);
  });
});

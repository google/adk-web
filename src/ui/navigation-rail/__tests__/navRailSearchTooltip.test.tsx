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

// The collapsed rail's Search button draws its own tooltip from the button's box, measured when the pointer enters.
// The tooltip goes when the pointer leaves, and a hover left over from before the rail was expanded never shows it
// again when the rail collapses.
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { UiStateProvider } from '../../../contexts/UiStateContext.tsx';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { PLACEHOLDER_SEARCH } from '../../../copy.ts';
import { NavRail } from '../NavRail.tsx';

afterEach(cleanup);

const noop = () => {};
const SEARCH_RECT = { x: 10, y: 60, width: 42, height: 42, top: 60, left: 10, right: 52, bottom: 102, toJSON: () => ({}) };

const rail = (isExpanded: boolean) => (
  <MemoryRouter>
    <ThemeProvider>
      <UiStateProvider>
        <NavRail isExpanded={isExpanded} headerTitle={null} onToggleExpand={noop} hideSearchButton={false}>
          {null}
        </NavRail>
      </UiStateProvider>
    </ThemeProvider>
  </MemoryRouter>
);

const search = (container: HTMLElement) => {
  const button = container.querySelector<HTMLButtonElement>(`button[aria-label="${PLACEHOLDER_SEARCH}"]`);
  if (!button) throw new Error('the collapsed rail has no Search button');
  button.getBoundingClientRect = () => SEARCH_RECT;
  return button;
};
/** The tooltip: drawn in `document.body`, outside the rail. */
const tooltip = () =>
  [...document.body.querySelectorAll<HTMLElement>('.pointer-events-none.fixed')].find((el) => el.textContent === PLACEHOLDER_SEARCH) ?? null;

describe('NavRail collapsed Search tooltip', () => {
  it('shows beside the button while the pointer is on it', () => {
    const { container } = render(rail(false));
    expect(tooltip()).toBeNull();
    fireEvent.mouseEnter(search(container));
    // Collapsed: to the right of the button, centred on it.
    expect(tooltip()?.style.left).toBe(`${SEARCH_RECT.right + 4}px`);
    expect(tooltip()?.style.top).toBe(`${SEARCH_RECT.top + SEARCH_RECT.height / 2}px`);
    fireEvent.mouseLeave(search(container));
    expect(tooltip()).toBeNull();
  });

  it('does not come back when the rail collapses again after a hover it never saw end', () => {
    const { container, rerender } = render(rail(false));
    fireEvent.mouseEnter(search(container));
    expect(tooltip()).not.toBeNull();
    // Expanded, the collapsed Search button and its tooltip are gone, with no mouseleave.
    rerender(rail(true));
    expect(tooltip()).toBeNull();
    rerender(rail(false));
    expect(tooltip()).toBeNull();
  });
});

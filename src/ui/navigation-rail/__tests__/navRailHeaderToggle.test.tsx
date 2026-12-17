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

// NavRailHeader across an expand or a collapse: a hover on the toggle that was pressed does not carry over to the
// other state's toggle, and the expanded header's controls hide at the start of the rail's width animation and come
// back a moment into it.
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { ARIA_COLLAPSE_SIDEBAR, ARIA_EXPAND_SIDEBAR } from '../../../copy.ts';
import { NavRailHeader } from '../NavRailHeader.tsx';

afterEach(cleanup);

const noop = () => {};
const header = (isExpanded: boolean) => (
  <ThemeProvider>
    <NavRailHeader isExpanded={isExpanded} onToggleExpand={noop} />
  </ThemeProvider>
);
const toggle = (container: HTMLElement, label: string) => {
  const button = container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
  if (!button) throw new Error(`no ${label} toggle`);
  return button;
};
/** The expanded header's controls: the block that fades. */
const chrome = (container: HTMLElement) => toggle(container, ARIA_COLLAPSE_SIDEBAR).closest('.transition-opacity');
const shown = (container: HTMLElement) => chrome(container)?.className.split(' ').includes('opacity-100') ?? false;

describe('NavRailHeader toggle', () => {
  it('shows its controls at once in a rail mounted expanded', () => {
    const { container } = render(header(true));
    expect(shown(container)).toBe(true);
  });

  it('hides its controls as the rail starts to expand, then shows them', async () => {
    const { container, rerender } = render(header(false));
    rerender(header(true));
    expect(shown(container)).toBe(false);
    await waitFor(() => expect(shown(container)).toBe(true));
  });

  it('drops the hover on the collapse toggle when the rail collapses and expands again', async () => {
    const { container, rerender } = render(header(true));
    fireEvent.mouseEnter(toggle(container, ARIA_COLLAPSE_SIDEBAR));
    expect(toggle(container, ARIA_COLLAPSE_SIDEBAR).textContent).toBe('left_panel_close');
    rerender(header(false));
    rerender(header(true));
    expect(toggle(container, ARIA_COLLAPSE_SIDEBAR).textContent).toBe('side_navigation');
  });

  it('drops the hover on the expand toggle when the rail expands and collapses again', () => {
    const { container, rerender } = render(header(false));
    fireEvent.mouseEnter(toggle(container, ARIA_EXPAND_SIDEBAR));
    expect(toggle(container, ARIA_EXPAND_SIDEBAR).textContent).toBe('left_panel_open');
    rerender(header(true));
    rerender(header(false));
    expect(toggle(container, ARIA_EXPAND_SIDEBAR).textContent).toBe('side_navigation');
  });
});

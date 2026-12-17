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

// A list-item row's own state: its overflow menu opens at its More button, its pin follows the `pinned` prop when
// the prop changes and the menu's Pin / Unpin between changes, and a clicked notification dot comes back only after
// the parent has cleared the notification.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { UiStateProvider } from '../../../contexts/UiStateContext.tsx';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { MENU_PIN_TO_NAVIGATION, MENU_UNPIN } from '../../../copy.ts';
import { NavRailListItem } from '../NavRailListItem.tsx';

afterEach(cleanup);

const ROW = 'Chat';
const noop = () => {};
// jsdom lays nothing out; the menu places itself from its anchor's box.
const MORE_RECT = { x: 300, y: 200, width: 24, height: 24, top: 200, left: 300, right: 324, bottom: 224, toJSON: () => ({}) };

const tree = (ui: React.ReactElement) => (
  <MemoryRouter>
    <ThemeProvider>
      <UiStateProvider>{ui}</UiStateProvider>
    </ThemeProvider>
  </MemoryRouter>
);
const row = (props: Partial<React.ComponentProps<typeof NavRailListItem>> = {}) =>
  tree(<NavRailListItem headline={ROW} variant="list-item" more showPinIndicator={false} onClick={noop} {...props} />);

/** The row's More button: the last action button in the row. */
const more = (container: HTMLElement) => {
  const actions = container.querySelectorAll<HTMLButtonElement>('button.nav-action');
  const button = actions[actions.length - 1];
  button.getBoundingClientRect = () => MORE_RECT;
  return button;
};
const menu = () => document.querySelector<HTMLElement>('[role="menu"]');
const openMenu = async (container: HTMLElement) => {
  fireEvent.click(more(container));
  await waitFor(() => expect(menu()?.style.visibility).toBe('visible'));
};
const closeMenu = async () => {
  fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
  await waitFor(() => expect(menu()).toBeNull());
};
const dot = (container: HTMLElement) => container.querySelector('.w-2.h-2.rounded-full');

describe('NavRailListItem overflow menu', () => {
  it('opens at the More button', async () => {
    const { container } = render(row());
    expect(menu()).toBeNull();
    await openMenu(container);
    expect(screen.getByText(MENU_PIN_TO_NAVIGATION)).toBeTruthy();
    // To the right of the button, level with its top, give or take the menu's own inset (anchor top-right, menu top-left).
    expect(menu()?.style.left).toBe(`${MORE_RECT.right}px`);
    expect(Math.abs(parseFloat(menu()?.style.top ?? '') - MORE_RECT.top)).toBeLessThanOrEqual(8);
  });
});

describe('NavRailListItem pin', () => {
  it('flips from its menu, and follows the `pinned` prop when the prop changes', async () => {
    const onPinChange = vi.fn();
    const { container, rerender } = render(row({ pinned: false, onPinChange }));
    await openMenu(container);
    fireEvent.click(screen.getByText(MENU_PIN_TO_NAVIGATION));
    expect(onPinChange).toHaveBeenCalledExactlyOnceWith(true);
    await waitFor(() => expect(menu()).toBeNull());

    // Pinned from the menu while the prop still says false.
    await openMenu(container);
    expect(screen.getByText(MENU_UNPIN)).toBeTruthy();
    await closeMenu();

    // The parent agrees, then unpins it: the row follows.
    rerender(row({ pinned: true, onPinChange }));
    rerender(row({ pinned: false, onPinChange }));
    await openMenu(container);
    expect(screen.getByText(MENU_PIN_TO_NAVIGATION)).toBeTruthy();
  });
});

describe('NavRailListItem notification dot', () => {
  it('goes when the row is clicked and comes back once the parent has cleared the notification', () => {
    const { container, rerender } = render(row({ notification: true }));
    expect(dot(container)).not.toBeNull();
    fireEvent.click(screen.getByText(ROW));
    expect(dot(container)).toBeNull();

    // Still set: the dot stays dismissed.
    rerender(row({ notification: true }));
    expect(dot(container)).toBeNull();

    rerender(row({ notification: false }));
    rerender(row({ notification: true }));
    expect(dot(container)).not.toBeNull();
  });
});

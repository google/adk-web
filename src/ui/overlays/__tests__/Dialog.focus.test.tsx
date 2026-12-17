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

import React, { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createPortal } from 'react-dom';
import { Dialog, type DialogProps } from '../Dialog.tsx';
import { Menu } from '../../menu/Menu.tsx';
import { MenuItem } from '../../menu/MenuItem.tsx';

afterEach(cleanup);

const BEHIND = 'Behind';
const FIRST = 'First';
const LAST = 'Last';
const MID = 'Middle';
const OPEN = 'Open dialog';
const TITLE = 'Title';
const MENU_ITEM = 'Menu item';
const OPEN_B = 'Open B';
const IN_B = 'In B';

const tab = (shiftKey = false) => {
  const el = document.activeElement ?? document.body;
  return fireEvent.keyDown(el, { key: 'Tab', shiftKey });
};
const escape = () => fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });

function Host({ variant, animation, withPortal }: Pick<DialogProps, 'variant' | 'animation'> & { withPortal?: boolean }) {
  const [open, setOpen] = useState(false);
  const [menu, setMenu] = useState(false);
  return (
    <>
      <button>{BEHIND}</button>
      <button onClick={() => setOpen(true)}>{OPEN}</button>
      <Dialog open={open} onClose={() => setOpen(false)} title={TITLE} variant={variant} animation={animation}
        hideCloseButton={variant !== 'full-screen'} actions={<button>{LAST}</button>}>
        <button onClick={() => setMenu(true)}>{FIRST}</button>
        <button>{MID}</button>
        {withPortal && menu && createPortal(<button>{MENU_ITEM}</button>, document.body)}
      </Dialog>
    </>
  );
}

const variants: Array<[string, DialogProps['variant'], DialogProps['animation']]> = [
  ['basic', 'basic', 'scale'],
  ['basic fade', 'basic', 'fade'],
  ['left-aligned', 'left-aligned', 'scale'],
  ['full-screen', 'full-screen', 'scale'],
];

describe.each(variants)('Dialog focus (%s)', (_n, variant, animation) => {
  async function openIt() {
    render(<Host variant={variant} animation={animation} />);
    const opener = screen.getByText(OPEN);
    opener.focus();
    fireEvent.click(opener);
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
    return { dialog, opener };
  }

  const ends = (dialog: HTMLElement) => {
    const buttons = [...dialog.querySelectorAll<HTMLElement>('button')];
    return { first: buttons[0], last: buttons[buttons.length - 1], mid: buttons[1] };
  };

  it('wraps Tab from the last control to the first', async () => {
    const { dialog } = await openIt();
    const { first, last } = ends(dialog);
    last.focus();
    expect(tab()).toBe(false);
    expect(document.activeElement).toBe(first);
  });

  it('wraps Shift+Tab from the first control to the last', async () => {
    const { dialog } = await openIt();
    const { first, last } = ends(dialog);
    first.focus();
    expect(tab(true)).toBe(false);
    expect(document.activeElement).toBe(last);
  });

  it('pulls focus back in when it is outside the dialog', async () => {
    const { dialog } = await openIt();
    screen.getByText(BEHIND).focus();
    tab();
    expect(dialog.contains(document.activeElement)).toBe(true);
  });

  it('leaves Tab between inner controls to the browser', async () => {
    const { dialog } = await openIt();
    const { first, last, mid } = ends(dialog);
    expect(new Set([first, mid, last]).size).toBe(3);
    mid.focus();
    expect(tab()).toBe(true);
    expect(document.activeElement).toBe(mid);
  });

  it('restores focus to the opener on Escape', async () => {
    const { opener } = await openIt();
    escape();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), { timeout: 2000 });
    expect(document.activeElement).toBe(opener);
  });
});

describe('Dialog focus edge cases', () => {
  // A popup the dialog opens is an SDK layer (the kit Menu): the trap leaves its Tab to it. A raw portaled element that
  // is no layer is behind the trap, as everything outside the modal is.
  it('lets focus live in a kit Menu opened inside the dialog', async () => {
    function H() {
      const [anchor, setAnchor] = useState<HTMLElement | null>(null);
      return (
        <Dialog open onClose={() => {}} title={TITLE}>
          <button onClick={(e) => setAnchor(e.currentTarget)}>{FIRST}</button>
          <Menu anchorEl={anchor} open={!!anchor} onClose={() => setAnchor(null)}>
            <MenuItem headline={MENU_ITEM} />
          </Menu>
        </Dialog>
      );
    }
    render(<H />);
    fireEvent.click(await screen.findByText(FIRST));
    const item = await screen.findByRole('menuitem');
    item.focus();
    expect(document.activeElement).toBe(item);
    tab();
    // Tab on a row closes the menu and gives focus back to its trigger, inside the dialog.
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(true);
  });

  function Nested() {
    const [a, setA] = useState(true);
    const [b, setB] = useState(false);
    return (
      <>
        <Dialog open={a} onClose={() => setA(false)} title={TITLE}><button onClick={() => setB(true)}>{OPEN_B}</button></Dialog>
        <Dialog open={b} onClose={() => setB(false)} title={TITLE}><button>{IN_B}</button><button>{MID}</button></Dialog>
      </>
    );
  }

  async function openNested() {
    render(<Nested />);
    const openB = await screen.findByText(OPEN_B);
    openB.focus();
    fireEvent.click(openB);
    await screen.findByText(IN_B);
    return openB;
  }

  it('closes only the topmost dialog on Escape and restores focus to the dialog below', async () => {
    const openB = await openNested();
    escape();
    await waitFor(() => expect(screen.queryByText(IN_B)).toBeNull());
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(document.activeElement).toBe(openB);
    escape();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('traps Tab in the topmost dialog only', async () => {
    await openNested();
    const inB = screen.getByText(IN_B);
    screen.getAllByText(MID).at(-1)!.focus();
    expect(tab()).toBe(false);
    expect(document.activeElement).toBe(inB);
    const dialogB = inB.closest<HTMLElement>('[role=dialog]')!;
    expect(dialogB.contains(document.activeElement)).toBe(true);
  });
});

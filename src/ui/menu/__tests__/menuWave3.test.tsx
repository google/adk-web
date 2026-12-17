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

// Guards for the kit Menu: each test failed on the tree before its fix.
import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { Menu } from '../Menu.tsx';
import { MenuItem } from '../MenuItem.tsx';
import { createMenuRoving } from '../menuRoving.ts';
import { pointer, press, settle } from '../../../sdk/testing/input.ts';
import { isShown, roleOf } from '../../../sdk/testing/aria.ts';
import { resetInputTracking } from '../../../sdk/core/kernel/index.ts';
import { usePopup } from '../../../sdk/react/usePopup.ts';
import { popoverPreset } from '../../../sdk/core/popups/presets.ts';
import { resetHoverForTests } from '../../../sdk/core/popups/hover.ts';

const run = (step: () => Promise<void>) => act(step);
const wait = (ms: number) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));

// Test fixtures, not product copy.
const T = {
  trigger: 'Agent actions',
  after: 'After the menu',
  search: 'Search agents',
  logs: 'Open logs',
  rename: 'Rename',
  pause: 'Pause',
  popover: 'Filters',
  inner: 'Inner',
  light: 'Light',
  dark: 'Dark',
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
  resetInputTracking();
  resetHoverForTests();
});

const box = { width: 200, height: 36, top: 0, left: 0, right: 200, bottom: 36, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
const trigger = () => screen.getByRole('button', { name: T.trigger });
const focused = () => document.activeElement as HTMLElement | null;
const openMenus = () => [...document.querySelectorAll<HTMLElement>('[role="menu"]')].filter((el) => isShown(el));

/** A trigger, a button after it, and a floating Menu. */
const Host: React.FC<{
  children: React.ReactNode;
  menuProps?: Partial<React.ComponentProps<typeof Menu>>;
}> = ({ children, menuProps }) => {
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button ref={setAnchor} type="button" onClick={() => setOpen((v) => !v)}>
        {T.trigger}
      </button>
      <button type="button">{T.after}</button>
      <Menu anchorEl={anchor} open={open && anchor !== null} onClose={() => setOpen(false)} {...menuProps}>
        {children}
      </Menu>
    </>
  );
};

async function openByKey(ui: React.ReactElement) {
  const utils = render(ui);
  await act(async () => trigger().focus());
  await press(document, 'Enter', run);
  await settle(run);
  return utils;
}

const searchRows = (
  <>
    <MenuItem headline={T.logs} />
    <MenuItem headline={T.rename} />
  </>
);

describe('F-08 (XF-03 rest): a searchable menu puts its field above the menu, not inside it', () => {
  it('the field is a combobox outside role="menu" that controls the menu; the trigger and the name point at the menu', async () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(box);
    await openByKey(<Host menuProps={{ searchable: true, searchPlaceholder: T.search }}>{searchRows}</Host>);
    const field = focused() as HTMLInputElement;
    expect(field.getAttribute('role')).toBe('combobox');
    const [menu] = openMenus();
    expect(menu).toBeTruthy();
    expect(menu.contains(field)).toBe(false);
    expect(field.getAttribute('aria-controls')).toBe(menu.id);
    expect(trigger().getAttribute('aria-controls')).toBe(menu.id);
    expect(trigger().getAttribute('aria-haspopup')).toBe('menu');
    expect(document.getElementById(menu.getAttribute('aria-labelledby') ?? '')).toBe(trigger());
    // The menu owns only menu items: nothing else inside it takes focus.
    const strays = [...menu.querySelectorAll<HTMLElement>('input, button, [tabindex]')].filter((el) => !roleOf(el).startsWith('menuitem'));
    expect(strays).toEqual([]);
    // One Tab stop in the whole popup: the field.
    const surface = field.closest<HTMLElement>('[data-state]')!;
    const stops = [...surface.querySelectorAll<HTMLElement>('input, button, [tabindex]')].filter((el) => el.tabIndex >= 0);
    expect(stops).toEqual([field]);
    await press(document, 'ArrowDown', run);
    expect(menu.contains(document.getElementById(field.getAttribute('aria-activedescendant')!))).toBe(true);
  });

  it('the "no results" status stands outside the menu, and the surface goes back to role="menu" without search', async () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(box);
    const Typed: React.FC = () => {
      const [query, setQuery] = useState('');
      return (
        <Host menuProps={{ searchable: true, searchPlaceholder: T.search, searchQuery: query, onSearchQueryChange: setQuery }}>
          {searchRows}
        </Host>
      );
    };
    await openByKey(<Typed />);
    const field = focused() as HTMLInputElement;
    await press(document, 'z', run);
    await press(document, 'z', run);
    await act(async () => {
      // jsdom's press does not type into a field; set the words as React would.
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(field, 'zzz');
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const status = document.querySelector<HTMLElement>('[data-menu-search-empty]');
    expect(status).toBeTruthy();
    expect(status!.closest('[role="menu"]')).toBeNull();
    cleanup();
    await openByKey(<Host>{searchRows}</Host>);
    const [plain] = openMenus();
    expect(plain.hasAttribute('data-state')).toBe(true);
  });

  it('Tab from the field closes the menu and moves on from the trigger, so focus never falls to the page', async () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(box);
    await openByKey(<Host menuProps={{ searchable: true, searchPlaceholder: T.search }}>{searchRows}</Host>);
    expect(focused()?.tagName).toBe('INPUT');
    await press(document, 'Tab', run);
    await settle(run);
    expect(focused()?.textContent).toBe(T.after);
    expect(openMenus()).toEqual([]);
  });
});

describe('m3: rows that arrive after the menu opened take the focus the opening could not give', () => {
  it('focus moves to the first row once rows render into a menu that opened empty', async () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(box);
    const Later: React.FC = () => {
      const [ready, setReady] = useState(false);
      useEffect(() => {
        const timer = setTimeout(() => setReady(true), 400);
        return () => clearTimeout(timer);
      }, []);
      return ready ? searchRows : null;
    };
    await openByKey(
      <Host>
        <Later />
      </Host>,
    );
    expect(focused()).toBe(trigger());
    await wait(500);
    await settle(run);
    expect(focused()?.textContent).toContain(T.logs);
  });

  it('rows that arrive after the person moved focus elsewhere take nothing', async () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(box);
    const Later: React.FC = () => {
      const [ready, setReady] = useState(false);
      useEffect(() => {
        const timer = setTimeout(() => setReady(true), 400);
        return () => clearTimeout(timer);
      }, []);
      return ready ? searchRows : null;
    };
    await openByKey(
      <Host menuProps={{ hideBackdrop: true }}>
        <Later />
      </Host>,
    );
    const after = screen.getByRole('button', { name: T.after });
    await act(async () => after.focus());
    await wait(500);
    await settle(run);
    expect(focused()).toBe(after);
  });
});

describe('m8: a forwarded callback ref that returns a cleanup gets its cleanup, never null', () => {
  it('runs the cleanup on detach and does not call the ref with null', async () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(box);
    const cleanupSpy = vi.fn();
    const calls: (HTMLElement | null)[] = [];
    const ref = (node: HTMLDivElement | null) => {
      calls.push(node);
      return node ? cleanupSpy : undefined;
    };
    const Closable: React.FC = () => {
      const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
      const [mounted, setMounted] = useState(true);
      return (
        <>
          <button ref={setAnchor} type="button" onClick={() => setMounted(false)}>
            {T.trigger}
          </button>
          {mounted && (
            <Menu ref={ref} anchorEl={anchor} open={anchor !== null} onClose={() => {}}>
              {searchRows}
            </Menu>
          )}
        </>
      );
    };
    render(<Closable />);
    await settle(run);
    expect(calls.filter(Boolean).length).toBe(1);
    await act(async () => trigger().click());
    await settle(run);
    expect(cleanupSpy).toHaveBeenCalledTimes(1);
    expect(calls.includes(null)).toBe(false);
  });
});

describe('P3 request 7: the backdrop is part of the menu layer', () => {
  /** A kit Menu opened from a button inside an SDK popover. */
  const MenuInPopover: React.FC = () => {
    const popup = usePopup(popoverPreset);
    const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
    const [open, setOpen] = useState(false);
    return (
      <>
        <button type="button" {...popup.props('trigger')} data-t="pop">
          {T.popover}
        </button>
        {popup.mounted &&
          createPortal(
            <div {...popup.props('content')} data-c="pop">
              <h2 {...popup.props('title')}>{T.popover}</h2>
              <button ref={setAnchor} type="button" data-menu-t="" onClick={() => setOpen(true)}>
                {T.inner}
              </button>
              <Menu anchorEl={anchor} open={open && anchor !== null} onClose={() => setOpen(false)}>
                {searchRows}
              </Menu>
            </div>,
            document.body,
          )}
      </>
    );
  };

  it('a press on the backdrop closes the menu and leaves the popover under it open', async () => {
    render(<MenuInPopover />);
    await act(async () => document.querySelector<HTMLElement>('[data-t="pop"]')!.click());
    await act(async () => document.querySelector<HTMLElement>('[data-menu-t]')!.click());
    await wait(20);
    expect(openMenus().length).toBe(1);
    const backdrop = document.querySelector<HTMLElement>('[data-menu-backdrop]');
    expect(backdrop).toBeTruthy();
    await pointer(backdrop!, {}, run);
    await wait(250);
    expect(openMenus()).toEqual([]);
    expect(document.querySelector('[data-c="pop"]')?.getAttribute('data-state')).toBe('open');
  });
});

describe('disableKeyboardNav: Escape inside the menu closes it through the layer stack', () => {
  it('calls onClose for an Escape pressed inside, with no owner listener', async () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(box);
    const onClose = vi.fn();
    const Owner: React.FC = () => {
      const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
      return (
        <>
          <button ref={setAnchor} type="button">
            {T.trigger}
          </button>
          <Menu anchorEl={anchor} open={anchor !== null} onClose={onClose} disableKeyboardNav disableAutoFocus hideBackdrop>
            <button type="button">{T.light}</button>
            <button type="button">{T.dark}</button>
          </Menu>
        </>
      );
    };
    render(<Owner />);
    await settle(run);
    const light = screen.getByRole('button', { name: T.light });
    await act(async () => light.focus());
    await press(document, 'Escape', run);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('m6: inline style frames do not rescan the rows', () => {
  it('a style change that shows or hides nothing schedules no scan; one that hides rows does', async () => {
    document.body.innerHTML = '<div id="c"><div id="wrap"><button role="menuitem">a</button><button role="menuitem">b</button></div></div>';
    const container = document.getElementById('c')!;
    const wrap = document.getElementById('wrap')!;
    const roving = createMenuRoving({ manageTabStops: () => true });
    roving.setContainer(container);
    const scan = vi.spyOn(container, 'querySelectorAll');
    for (let frame = 0; frame < 10; frame++) {
      wrap.style.height = `${frame * 4}px`;
      await Promise.resolve();
      await Promise.resolve();
    }
    expect(scan).not.toHaveBeenCalled();
    wrap.style.display = 'none';
    await Promise.resolve();
    await Promise.resolve();
    expect(scan).toHaveBeenCalled();
    expect(roving.rows()).toEqual([]);
    roving.destroy();
  });
});

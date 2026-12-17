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

// The kit Menu on the ACC UI SDK (lane P01): `checkPattern('menu')` passes on the real kit Menu, MenuItem and their
// popout, and the behaviors the migration added hold: one Tab stop, Home and End, typeahead, Escape to the topmost
// layer only, focus return by the keyboard-only rule, popouts by keyboard, trigger wiring, IME, RTL and cleanup.
import React, { useLayoutEffect, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Menu } from '../Menu.tsx';
import { MenuItem } from '../MenuItem.tsx';
import { checkPattern } from '../../../sdk/testing/checkPattern.ts';
import { formatReport } from '../../../sdk/testing/engine.ts';
import { press, settle } from '../../../sdk/testing/input.ts';
import { isShown } from '../../../sdk/testing/aria.ts';
import { openLayers } from '../../../sdk/core/popups/index.ts';
import { resetInputTracking } from '../../../sdk/core/kernel/index.ts';
import { useLayer } from '../../../sdk/react/index.ts';

const run = (step: () => Promise<void>) => act(step);

// Test fixtures, not product copy.
const T = {
  trigger: 'Agent actions',
  logs: 'Open logs',
  pause: 'Pause',
  rename: 'Rename',
  compact: 'Compact view',
  archived: 'Show archived',
  move: 'Move to',
  inbox: 'Inbox',
  done: 'Done',
  after: 'After the menu',
  search: 'Search',
  nested: 'Nested popover',
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
  document.documentElement.removeAttribute('dir');
  resetInputTracking();
});

interface HarnessProps {
  onPick?: (what: string) => void;
  extraRows?: React.ReactNode;
  disableAutoFocus?: boolean;
  instant?: boolean;
  searchable?: boolean;
  wiredTrigger?: boolean;
  children?: (close: () => void) => React.ReactNode;
}

/** A kit Menu as product code uses it: a plain trigger, `anchorEl` and `open` state, `onClose`. */
const Harness: React.FC<HarnessProps> = ({ onPick, extraRows, disableAutoFocus, instant, searchable, wiredTrigger, children }) => {
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  const pick = (what: string) => () => {
    onPick?.(what);
    close();
  };
  return (
    <>
      <button
        ref={setAnchor}
        type="button"
        onClick={() => setOpen((value) => !value)}
        {...(wiredTrigger ? { id: 'wired', 'aria-haspopup': 'menu' as const, 'aria-expanded': open } : {})}
      >
        {T.trigger}
      </button>
      <button type="button">{T.after}</button>
      <Menu
        anchorEl={anchor}
        open={open && anchor !== null}
        onClose={close}
        disableAutoFocus={disableAutoFocus}
        instant={instant}
        searchable={searchable}
        searchPlaceholder={T.search}
      >
        {children ? (
          children(close)
        ) : (
          <>
            <MenuItem headline={T.logs} onClick={pick('logs')} />
            <MenuItem headline={T.pause} disabled onClick={pick('pause')} />
            <MenuItem headline={T.rename} onClick={pick('rename')} />
            <MenuItem headline={T.compact} selectionType="single" selected onClick={pick('compact')} />
            <MenuItem headline={T.archived} selectionType="multi" selected={false} onClick={pick('archived')} />
            <MenuItem
              headline={T.move}
              subMenuType="popout"
              subMenuContent={
                <>
                  <MenuItem headline={T.inbox} onClick={pick('inbox')} />
                  <MenuItem headline={T.done} onClick={pick('done')} />
                </>
              }
            />
            {extraRows}
          </>
        )}
      </Menu>
    </>
  );
};

const trigger = () => screen.getByRole('button', { name: T.trigger });
const openMenus = () => [...document.querySelectorAll<HTMLElement>('[role="menu"]')].filter((el) => isShown(el));
const row = (name: string): HTMLElement => {
  const found = [...document.querySelectorAll<HTMLElement>('[role^="menuitem"]')].find((el) => el.textContent?.trim().startsWith(name));
  if (!found) throw new Error(`no menu row "${name}"`);
  return found;
};
const focused = () => document.activeElement as HTMLElement | null;

async function openWithEnter(props: HarnessProps = {}) {
  const utils = render(<Harness {...props} />);
  await act(async () => trigger().focus());
  await press(document, 'Enter', run);
  await settle(run);
  return utils;
}

describe('the kit Menu passes checkPattern("menu")', () => {
  it('passes every rule of the WAI-ARIA menu button pattern on the kit Menu and MenuItem', async () => {
    await openWithEnter();
    const report = await checkPattern(document.body, 'menu', { run, trigger: trigger() });
    expect(report.failures, formatReport(report)).toEqual([]);
    const statuses = Object.fromEntries(report.results.map((result) => [result.id, result.status]));
    for (const id of ['menu/trigger-wiring', 'menu/name', 'menu/items', 'menu/one-tab-stop', 'menu/arrow-keys', 'menu/home-end', 'menu/typeahead', 'menu/escape-closes', 'menu/tab-closes', 'menu/enter-activates']) {
      expect(statuses[id], id).toBe('pass');
    }
  });

  it('passes on a searchable menu too (focus stays in the field; the rows keep the pattern)', async () => {
    await openWithEnter({ searchable: true });
    const field = focused() as HTMLElement;
    expect(field.tagName).toBe('INPUT');
    // The field stands above the menu and controls it (review F-08): it is the menu's focus while open.
    const menu = openMenus()[0];
    expect(menu.contains(field)).toBe(false);
    expect(field.getAttribute('role')).toBe('combobox');
    expect(field.getAttribute('aria-controls')).toBe(menu.id);
    // `focus-inside` and `tab-closes` accept a combobox that controls the menu as the menu's focus.
    const report = await checkPattern(document.body, 'menu', { run, trigger: trigger() });
    expect(report.failures, formatReport(report)).toEqual([]);
    for (const id of ['menu/items', 'menu/one-tab-stop', 'menu/arrow-keys', 'menu/escape-closes']) {
      expect(report.results.find((result) => result.id === id)?.status, id).toBe('pass');
    }
    await act(async () => trigger().focus());
    await press(document, 'Enter', run);
    await settle(run);
    expect(focused()?.getAttribute('aria-controls')).toBe(openMenus()[0].id);
    await press(document, 'Tab', run);
    await settle(run);
    expect(openMenus()).toEqual([]);
    expect(focused()?.textContent).toBe(T.after);
  });
});

describe('roles and states', () => {
  it('gives rows menu item roles with aria-checked where a row is checked, and inerts the drawn multi-pick box', async () => {
    await openWithEnter();
    expect(row(T.logs).getAttribute('role')).toBe('menuitem');
    expect(row(T.compact).getAttribute('role')).toBe('menuitemradio');
    expect(row(T.compact).getAttribute('aria-checked')).toBe('true');
    expect(row(T.archived).getAttribute('role')).toBe('menuitemcheckbox');
    expect(row(T.archived).getAttribute('aria-checked')).toBe('false');
    const box = row(T.archived).querySelector('input[type="checkbox"]') as HTMLInputElement;
    expect(box.closest('[inert]')).not.toBeNull();
    expect(row(T.move).getAttribute('aria-haspopup')).toBe('menu');
    expect(row(T.move).getAttribute('aria-expanded')).toBe('false');
  });

  it("keeps a caller's own role and aria-checked", async () => {
    await openWithEnter({
      children: () => (
        <>
          <MenuItem headline={T.logs} role="menuitemradio" aria-checked />
          <MenuItem headline={T.rename} />
        </>
      ),
    });
    expect(row(T.logs).getAttribute('role')).toBe('menuitemradio');
    expect(row(T.logs).getAttribute('aria-checked')).toBe('true');
  });

  it('a MenuItem outside a floating menu stays a plain button (no menu role outside a menu)', () => {
    render(<MenuItem headline={T.logs} selectionType="multi" selected />);
    const button = screen.getByRole('button', { name: T.logs });
    expect(button.getAttribute('role')).toBeNull();
    expect(button.querySelector('[inert]')).toBeNull();
  });

  it('wires a bare trigger while open (haspopup, expanded, controls, the menu named by it) and unwires it on close', async () => {
    await openWithEnter();
    const menu = openMenus()[0] as HTMLElement;
    expect(trigger().getAttribute('aria-haspopup')).toBe('menu');
    expect(trigger().getAttribute('aria-expanded')).toBe('true');
    expect(trigger().getAttribute('aria-controls')).toBe(menu.id);
    expect(menu.getAttribute('aria-labelledby')).toBe(trigger().id);
    await press(document, 'Escape', run);
    expect(trigger().hasAttribute('aria-expanded')).toBe(false);
    expect(trigger().hasAttribute('aria-controls')).toBe(false);
    expect(trigger().hasAttribute('aria-haspopup')).toBe(false);
    expect(trigger().hasAttribute('id')).toBe(false);
  });

  it('leaves attributes a caller manages alone', async () => {
    await openWithEnter({ wiredTrigger: true });
    expect(trigger().id).toBe('wired');
    expect(trigger().getAttribute('aria-expanded')).toBe('true');
    await press(document, 'Escape', run);
    expect(trigger().getAttribute('aria-expanded')).toBe('false');
    expect(trigger().getAttribute('aria-haspopup')).toBe('menu');
  });
});

describe('keys', () => {
  it('has one Tab stop that follows focus, and opens on the selected row', async () => {
    await openWithEnter();
    expect(focused()).toBe(row(T.compact));
    const stops = () => [...openMenus()[0]!.querySelectorAll<HTMLElement>('[role^="menuitem"]')].filter((el) => el.tabIndex === 0);
    expect(stops()).toEqual([row(T.compact)]);
    await press(document, 'ArrowDown', run);
    expect(focused()).toBe(row(T.archived));
    expect(stops()).toEqual([row(T.archived)]);
  });

  it('moves with ArrowUp and ArrowDown (wrapping), Home and End, and skips the disabled row', async () => {
    await openWithEnter();
    await press(document, 'Home', run);
    expect(focused()).toBe(row(T.logs));
    await press(document, 'ArrowDown', run);
    expect(focused()).toBe(row(T.rename));
    await press(document, 'End', run);
    expect(focused()).toBe(row(T.move));
    await press(document, 'ArrowDown', run);
    expect(focused()).toBe(row(T.logs));
    await press(document, 'ArrowUp', run);
    expect(focused()).toBe(row(T.move));
  });

  it('typeahead steps through rows that start with a repeated letter', async () => {
    await openWithEnter({
      children: () => (
        <>
          <MenuItem headline="Alpha" />
          <MenuItem headline="Beta" />
          <MenuItem headline="Bravo" />
          <MenuItem headline="Charlie" />
        </>
      ),
    });
    expect(focused()).toBe(row('Alpha'));
    await press(document, 'b', run);
    expect(focused()).toBe(row('Beta'));
    await press(document, 'b', run);
    expect(focused()).toBe(row('Bravo'));
  });

  it('ignores a key that belongs to an input method composition (IME guard on the roving keys)', async () => {
    await openWithEnter();
    const from = focused();
    await act(async () => {
      from?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true, isComposing: true }));
      from?.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', bubbles: true, cancelable: true, keyCode: 229 }));
    });
    expect(focused()).toBe(from);
  });

  it('Enter during an IME composition in the search field picks nothing', async () => {
    const onPick = vi.fn();
    // jsdom lays nothing out; the search highlight reads row sizes.
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: 200, height: 36, top: 0, left: 0, right: 200, bottom: 36, x: 0, y: 0, toJSON: () => ({}) } as DOMRect);
    await openWithEnter({ searchable: true, onPick });
    const field = focused() as HTMLInputElement;
    await act(async () => fireEvent.change(field, { target: { value: 're' } }));
    await act(async () => {
      field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, isComposing: true }));
    });
    expect(onPick).not.toHaveBeenCalled();
    expect(openMenus()).toHaveLength(1);
  });

  it('names the search highlight with aria-activedescendant on the field', async () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: 200, height: 36, top: 0, left: 0, right: 200, bottom: 36, x: 0, y: 0, toJSON: () => ({}) } as DOMRect);
    await openWithEnter({ searchable: true });
    const field = focused() as HTMLInputElement;
    await press(document, 'ArrowDown', run);
    const id = field.getAttribute('aria-activedescendant');
    expect(id).toBeTruthy();
    expect(document.getElementById(id as string)?.textContent).toContain(T.logs);
  });

  it('ArrowDown from outside an open menu that took no focus moves into it', async () => {
    render(<Harness disableAutoFocus />);
    await act(async () => trigger().focus());
    await press(document, 'Enter', run);
    expect(focused()).toBe(trigger());
    await press(document, 'ArrowDown', run);
    expect(focused()).toBe(row(T.logs));
  });

  it('keeps arrow keys working for rows that arrive after the menu opened (async rows in a wrapper)', async () => {
    const Late: React.FC = () => {
      const [ready, setReady] = useState(false);
      useLayoutEffect(() => {
        const id = setTimeout(() => setReady(true), 0);
        return () => clearTimeout(id);
      }, []);
      return ready ? <MenuItem headline={T.done} /> : null;
    };
    await openWithEnter({
      children: () => (
        <>
          <MenuItem headline={T.logs} />
          <Late />
        </>
      ),
    });
    await settle(run);
    expect(focused()).toBe(row(T.logs));
    await press(document, 'ArrowDown', run);
    expect(focused()).toBe(row(T.done));
  });

  it('moves focus to a neighbor when the focused row is removed', async () => {
    const Removable: React.FC = () => {
      const [show, setShow] = useState(true);
      return (
        <>
          <MenuItem headline={T.logs} />
          {show && <MenuItem headline={T.rename} onClick={() => setShow(false)} />}
          <MenuItem headline={T.done} />
        </>
      );
    };
    await openWithEnter({ children: () => <Removable /> });
    await press(document, 'ArrowDown', run);
    expect(focused()).toBe(row(T.rename));
    await act(async () => row(T.rename).click());
    await settle(run);
    expect([row(T.logs), row(T.done)]).toContain(focused());
  });
});

describe('closing and focus return', () => {
  it('Escape closes and returns focus to the trigger; Tab closes and moves on from the trigger', async () => {
    await openWithEnter();
    await press(document, 'Escape', run);
    expect(openMenus()).toHaveLength(0);
    expect(focused()).toBe(trigger());
    await press(document, 'Enter', run);
    await settle(run);
    expect(openMenus()).toHaveLength(1);
    await press(document, 'Tab', run);
    expect(openMenus()).toHaveLength(0);
    expect(focused()).toBe(screen.getByRole('button', { name: T.after }));
  });

  it('a keyboard pick returns focus to the trigger; a pointer pick leaves focus where the pointer put it', async () => {
    await openWithEnter();
    await press(document, 'Home', run);
    await press(document, 'Enter', run);
    expect(focused()).toBe(trigger());

    await press(document, 'Enter', run);
    await settle(run);
    const target = row(T.rename);
    await act(async () => {
      fireEvent.pointerDown(target, { pointerType: 'mouse' });
      target.focus();
      fireEvent.click(target, { detail: 1 });
    });
    await settle(run);
    expect(openMenus()).toHaveLength(0);
    expect(focused()).not.toBe(trigger());
  });

  it('returns focus to a trigger that re-rendered as a new element with the same id', async () => {
    const Swapping: React.FC = () => {
      const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
      const [open, setOpen] = useState(false);
      const [generation, setGeneration] = useState(0);
      return (
        <>
          <button key={generation} id="swap-trigger" ref={setAnchor} type="button" onClick={() => setOpen(true)}>
            {T.trigger}
          </button>
          <Menu anchorEl={anchor} open={open} onClose={() => setOpen(false)}>
            <MenuItem headline={T.logs} onClick={() => setGeneration((n) => n + 1)} />
            <MenuItem headline={T.rename} />
          </Menu>
        </>
      );
    };
    render(<Swapping />);
    await act(async () => trigger().focus());
    await press(document, 'Enter', run);
    await settle(run);
    await press(document, 'Enter', run); // replaces the trigger element, menu stays open
    await settle(run);
    await press(document, 'Escape', run);
    expect(focused()?.id).toBe('swap-trigger');
  });

  it('under reduced motion the layer stops at once and focus still returns to the trigger', async () => {
    const real = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      matches: query.includes('prefers-reduced-motion'),
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    })) as typeof window.matchMedia;
    try {
      await openWithEnter();
      expect(openLayers()).toHaveLength(1);
      await act(async () => {
        focused()?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      });
      expect(openLayers()).toHaveLength(0);
      expect(focused()).toBe(trigger());
    } finally {
      window.matchMedia = real;
    }
  });

  it('leaves no layer and no key listener behind after 50 open and close cycles', async () => {
    // Key listeners on the document that are still attached (a removal of one never added counts for nothing).
    const live = new Set<unknown>();
    const realAdd = document.addEventListener.bind(document);
    const realRemove = document.removeEventListener.bind(document);
    vi.spyOn(document, 'addEventListener').mockImplementation(((type: string, listener: EventListenerOrEventListenerObject, options?: boolean | AddEventListenerOptions) => {
      if (type === 'keydown') live.add(listener);
      realAdd(type, listener, options);
    }) as typeof document.addEventListener);
    vi.spyOn(document, 'removeEventListener').mockImplementation(((type: string, listener: EventListenerOrEventListenerObject, options?: boolean | EventListenerOptions) => {
      if (type === 'keydown') live.delete(listener);
      realRemove(type, listener, options);
    }) as typeof document.removeEventListener);
    render(<Harness />);
    await act(async () => trigger().focus());
    for (let i = 0; i < 50; i++) {
      await act(async () => trigger().click());
      await act(async () => {
        trigger().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      });
    }
    await waitFor(() => expect(document.querySelectorAll('[role^="menuitem"]')).toHaveLength(0));
    expect(openLayers()).toHaveLength(0);
    expect(live.size).toBe(0);
  }, 15000); // 50 cycles: a long run under parallel load (review F-10).
});

describe('layers', () => {
  it('Escape in a popout closes only the popout and returns focus to its row; a second Escape closes the menu', async () => {
    await openWithEnter();
    await press(document, 'End', run);
    expect(focused()).toBe(row(T.move));
    await press(document, 'ArrowRight', run);
    await settle(run);
    expect(openMenus()).toHaveLength(2);
    expect(focused()).toBe(row(T.inbox));
    await press(document, 'Escape', run);
    expect(openMenus()).toHaveLength(1);
    expect(focused()).toBe(row(T.move));
    await press(document, 'Escape', run);
    expect(openMenus()).toHaveLength(0);
    expect(focused()).toBe(trigger());
  });

  it('an SDK layer nested in a kit Menu takes Escape alone; the Menu stays open', async () => {
    const onDismiss = vi.fn();
    // Opens after the menu, as a popover a row opens would.
    const Nested: React.FC = () => {
      const [shown, setShown] = useState(false);
      useLayoutEffect(() => {
        const id = setTimeout(() => setShown(true), 0);
        return () => clearTimeout(id);
      }, []);
      const ref = useLayer({ onDismiss: (reason, event) => { onDismiss(reason, event); setShown(false); } });
      return shown ? <div ref={ref} role="dialog" aria-label={T.nested} /> : null;
    };
    await openWithEnter({ extraRows: <Nested /> });
    await press(document, 'Escape', run);
    expect(onDismiss).toHaveBeenCalledWith('escape-key', expect.anything());
    expect(openMenus()).toHaveLength(1);
    await press(document, 'Escape', run);
    expect(openMenus()).toHaveLength(0);
  });

  it('ArrowRight and Enter open a popout from the keyboard; ArrowLeft closes it back to its row', async () => {
    await openWithEnter();
    await press(document, 'End', run);
    await press(document, 'Enter', run);
    await settle(run);
    expect(focused()).toBe(row(T.inbox));
    expect(row(T.move).getAttribute('aria-expanded')).toBe('true');
    await press(document, 'ArrowDown', run);
    expect(focused()).toBe(row(T.done));
    await press(document, 'ArrowLeft', run);
    expect(openMenus()).toHaveLength(1);
    expect(focused()).toBe(row(T.move));
  });

  it('swaps the popout arrows right to left', async () => {
    document.documentElement.setAttribute('dir', 'rtl');
    await openWithEnter();
    await press(document, 'End', run);
    await press(document, 'ArrowRight', run);
    await settle(run);
    expect(openMenus()).toHaveLength(1);
    await press(document, 'ArrowLeft', run);
    await settle(run);
    expect(focused()).toBe(row(T.inbox));
    await press(document, 'ArrowRight', run);
    expect(focused()).toBe(row(T.move));
  });

  it('Tab in a popout closes the popout and its menu, and focus moves on from the trigger', async () => {
    await openWithEnter();
    await press(document, 'End', run);
    await press(document, 'ArrowRight', run);
    await settle(run);
    expect(focused()).toBe(row(T.inbox));
    await press(document, 'Tab', run);
    await settle(run);
    expect(openMenus()).toHaveLength(0);
    expect(focused()).toBe(screen.getByRole('button', { name: T.after }));
  });
});

describe('the inline (embedded) variant', () => {
  beforeEach(() => {
    document.documentElement.removeAttribute('dir');
  });

  it('keeps the page Tab order but gains arrows, Home, End and typeahead', async () => {
    render(
      <Menu>
        <MenuItem headline="Alpha" />
        <MenuItem headline="Beta" />
        <MenuItem headline="Gamma" />
      </Menu>,
    );
    const rows = screen.getAllByRole('button');
    expect(rows.every((el) => !el.hasAttribute('tabindex'))).toBe(true);
    expect(rows.every((el) => el.getAttribute('role') === null)).toBe(true);
    await act(async () => rows[0]?.focus());
    await press(document, 'End', run);
    expect(focused()).toBe(rows[2]);
    await press(document, 'b', run);
    expect(focused()).toBe(rows[1]);
  });
});

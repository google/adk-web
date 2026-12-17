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

// Guards for the kit Menu: each test failed on the tree before its fix and passes after it. Ids mark severity
// (B1 blocker, M1 major, m1 minor ...).
import React, { useEffect, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Menu } from '../Menu.tsx';
import { MenuItem } from '../MenuItem.tsx';
import { press, settle } from '../../../sdk/testing/input.ts';
import { isShown } from '../../../sdk/testing/aria.ts';
import { resetInputTracking } from '../../../sdk/core/kernel/index.ts';

const run = (step: () => Promise<void>) => act(step);

// Test fixtures, not product copy.
const T = {
  trigger: 'Settings',
  design: 'Design',
  onboarding: 'Show onboarding',
  about: 'About',
  light: 'Light',
  clear: 'Clear',
  save: 'Save',
  from: 'From',
  to: 'To',
  note: 'Note',
  elsewhere: 'Elsewhere',
  range: 'Range',
  search: 'Search',
  group: 'Group',
  child: 'Child row',
  target: 'Target row',
  inbox: 'Inbox',
  cancel: 'Cancel',
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
  document.documentElement.removeAttribute('dir');
  resetInputTracking();
});

const trigger = () => screen.getByRole('button', { name: T.trigger });
const openMenus = () => [...document.querySelectorAll<HTMLElement>('[role="menu"]')].filter((el) => isShown(el));
const focused = () => document.activeElement as HTMLElement | null;
const byText = (name: string): HTMLElement => {
  const found = [...document.querySelectorAll<HTMLElement>('button')].find((el) => el.textContent?.trim().startsWith(name));
  if (!found) throw new Error(`no button "${name}"`);
  return found;
};

/** A trigger and a floating Menu, with what goes inside from the test. */
const Host: React.FC<{
  children: (close: () => void) => React.ReactNode;
  menuProps?: Partial<React.ComponentProps<typeof Menu>>;
  onOpenChange?: (open: boolean) => void;
  closeRef?: { current: (() => void) | null };
}> = ({ children, menuProps, closeRef }) => {
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  useEffect(() => {
    if (closeRef) closeRef.current = () => setOpen(false);
  });
  return (
    <>
      <button ref={setAnchor} type="button" onClick={() => setOpen((v) => !v)}>
        {T.trigger}
      </button>
      <Menu anchorEl={anchor} open={open && anchor !== null} onClose={close} {...menuProps}>
        {children(close)}
      </Menu>
    </>
  );
};

async function openByKey(ui: React.ReactElement) {
  render(ui);
  await act(async () => trigger().focus());
  await press(document, 'Enter', run);
  await settle(run);
}

describe('B1: a disableKeyboardNav menu takes only the Escapes from inside it', () => {
  /** The gear popout's shape: a `disableKeyboardNav` menu opened by a rest on a row, while focus stays in the parent. */
  const Popout: React.FC<{ anchor: HTMLElement | null }> = ({ anchor }) => (
    <Menu anchorEl={anchor} open={anchor !== null} onClose={() => {}} disableKeyboardNav disableAutoFocus hideBackdrop>
      <button type="button">{T.light}</button>
    </Menu>
  );
  const WithPopout: React.FC = () => {
    const [row, setRow] = useState<HTMLElement | null>(null);
    return (
      <>
        <MenuItem headline={T.design} onMouseEnter={(e) => setRow(e.currentTarget)} />
        <MenuItem headline={T.onboarding} />
        <Popout anchor={row} />
      </>
    );
  };

  it('Escape with focus in the parent menu closes the parent while the popout is open', async () => {
    await openByKey(<Host>{() => <WithPopout />}</Host>);
    await act(async () => fireEvent.mouseEnter(byText(T.design)));
    await settle(run);
    expect(openMenus()).toHaveLength(2);
    await act(async () => byText(T.onboarding).focus());
    await press(document, 'Escape', run);
    await settle(run);
    expect(openMenus().filter((m) => m.contains(byText(T.onboarding)))).toHaveLength(0);
  });
});

describe('B2: rows in a Menu that is a dialog are not menu items', () => {
  it('a MenuItem in Menu role="dialog" stays a button, and the trigger is told it opens a dialog', async () => {
    await openByKey(
      <Host menuProps={{ role: 'dialog', 'aria-label': T.range }}>
        {() => <MenuItem headline={T.clear} />}
      </Host>,
    );
    const row = byText(T.clear);
    expect(row.getAttribute('role')).toBeNull();
    expect(trigger().getAttribute('aria-haspopup')).toBe('dialog');
  });
});

describe('M1: the leaving surface is inert, so a real Tab never lands in it', () => {
  it('after Tab closes the menu, the closing surface is inert and holds no Tab stop', async () => {
    await openByKey(
      <Host>
        {() => (
          <>
            <MenuItem headline={T.design} />
            <MenuItem headline={T.about} />
          </>
        )}
      </Host>,
    );
    expect(openMenus()).toHaveLength(1);
    const surface = openMenus()[0] as HTMLElement;
    await act(async () => {
      focused()?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
    });
    // While it fades it is still in the DOM: a browser's Tab must skip it, aria-hidden alone does not.
    if (surface.isConnected) {
      expect(surface.getAttribute('data-state')).toBe('closing');
      expect(surface.hasAttribute('inert')).toBe(true);
    }
    expect(focused()).toBe(trigger());
  });
});

describe('M2: focus returns only after a close made by a key in this menu', () => {
  it('a key press elsewhere, then a programmatic close, leaves focus where it was', async () => {
    const closeRef: { current: (() => void) | null } = { current: null };
    render(
      <>
        <Host closeRef={closeRef} menuProps={{ hideBackdrop: true, disableAutoFocus: true }}>
          {() => <MenuItem headline={T.about} />}
        </Host>
        <input aria-label={T.elsewhere} />
      </>,
    );
    await act(async () => trigger().click());
    await settle(run);
    expect(openMenus()).toHaveLength(1);
    const field = screen.getByLabelText(T.elsewhere);
    await act(async () => field.focus());
    await press(document, 'Shift+Tab', run);
    await act(async () => field.focus());
    await act(async () => field.blur());
    await act(async () => closeRef.current?.());
    await settle(run);
    expect(openMenus()).toHaveLength(0);
    expect(focused()).not.toBe(trigger());
  });
});

describe('M3: a form in a floating menu keeps its fields and buttons', () => {
  const Form: React.FC = () => (
    <div>
      <input id="f1" aria-label={T.from} />
      <input id="f2" aria-label={T.to} />
      <textarea id="note" aria-label={T.note} />
      <button type="button" id="save">
        {T.save}
      </button>
      <button type="button" id="cancel">
        {T.cancel}
      </button>
    </div>
  );

  it('opens on the first field, keeps the buttons in the Tab order, and Tab from a later field leaves the menu open', async () => {
    await openByKey(<Host>{() => <Form />}</Host>);
    expect(focused()?.id).toBe('f1');
    expect(document.getElementById('save')?.getAttribute('tabindex')).not.toBe('-1');
    expect(document.getElementById('cancel')?.getAttribute('tabindex')).not.toBe('-1');
    await act(async () => document.getElementById('f2')?.focus());
    await act(async () => {
      focused()?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
    });
    await settle(run);
    expect(openMenus()).toHaveLength(1);
  });
});

describe('m1: right to left on an app container (not <html>) swaps the popout keys', () => {
  it('ArrowRight closes a popout opened with ArrowLeft when dir="rtl" sits on an ancestor', async () => {
    const App: React.FC = () => (
      <div dir="rtl">
        <Host>
          {() => (
            <>
              <MenuItem headline={T.about} />
              <MenuItem headline={T.design} subMenuType="popout" subMenuContent={<MenuItem headline={T.light} />} />
            </>
          )}
        </Host>
      </div>
    );
    await openByKey(<App />);
    await press(document, 'End', run);
    await press(document, 'ArrowLeft', run);
    await settle(run);
    expect(openMenus()).toHaveLength(2);
    expect(focused()?.textContent).toContain(T.light);
    await press(document, 'ArrowRight', run);
    await settle(run);
    expect(openMenus()).toHaveLength(1);
  });
});

describe('m5: Tab from the trigger of a menu that took no focus closes it', () => {
  it('closes the open menu when focus leaves its trigger by Tab', async () => {
    await openByKey(
      <Host menuProps={{ disableAutoFocus: true }}>{() => <MenuItem headline={T.about} disabled />}</Host>,
    );
    expect(openMenus()).toHaveLength(1);
    expect(focused()).toBe(trigger());
    await act(async () => {
      trigger().dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
    });
    await settle(run);
    expect(openMenus()).toHaveLength(0);
  });
});

// The second-family review (`reviews/wave1-xfamily.md`), findings in the kit Menu.
describe('XF-03: search highlight ids are unique and owned; the field is the one Tab stop while it searches', () => {
  const box = { width: 200, height: 36, top: 0, left: 0, right: 200, bottom: 36, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
  const Searchable: React.FC = () => {
    const [expanded, setExpanded] = useState(false);
    return (
      <Host menuProps={{ searchable: true, searchPlaceholder: T.search }}>
        {() => (
          <>
            <MenuItem headline={T.group} collapsible expanded={expanded} onExpandedChange={setExpanded} subItems={<MenuItem headline={T.child} />} />
            <MenuItem headline={T.target} />
          </>
        )}
      </Host>
    );
  };

  it('a row that moves keeps its own id, so aria-activedescendant names the highlighted row', async () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(box);
    await openByKey(<Searchable />);
    const field = focused() as HTMLInputElement;
    expect(field.tagName).toBe('INPUT');
    await press(document, 'ArrowDown', run);
    await press(document, 'ArrowDown', run);
    expect(document.getElementById(field.getAttribute('aria-activedescendant')!)?.textContent).toContain(T.target);
    // Expanding the group inserts a row above the target; the highlight (index 1) moves down one, onto the target.
    await act(async () => fireEvent.click(byText(T.group)));
    await act(async () => field.focus());
    await press(document, 'ArrowDown', run);
    const named = document.getElementById(field.getAttribute('aria-activedescendant')!);
    expect(named?.textContent).toContain(T.target);
    const ids = [...document.querySelectorAll<HTMLElement>('[role="menu"] [id]')].map((el) => el.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('the field controls the rows it highlights, and no row is a second Tab stop while it searches', async () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(box);
    await openByKey(<Searchable />);
    const field = focused() as HTMLInputElement;
    await press(document, 'ArrowDown', run);
    const controls = document.getElementById(field.getAttribute('aria-controls') ?? '');
    expect(controls?.contains(document.getElementById(field.getAttribute('aria-activedescendant')!))).toBe(true);
    expect(field.getAttribute('role')).toBe('combobox');
    expect(field.getAttribute('aria-expanded')).toBe('true');
    const stops = [...document.querySelectorAll<HTMLElement>('[role^="menuitem"]')].filter((el) => el.tabIndex >= 0);
    expect(stops).toEqual([]);
  });
});

describe('XF-08: assistive clicks, hover popouts, inline Escape', () => {
  it('an assistive click on a row (no key, no pointer) returns focus to the trigger', async () => {
    await openByKey(
      <Host>
        {(close) => (
          <>
            <MenuItem headline={T.about} onClick={close} />
            <MenuItem headline={T.design} />
          </>
        )}
      </Host>,
    );
    resetInputTracking();
    await act(async () => {
      byText(T.about).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 0 }));
    });
    await settle(run);
    expect(openMenus()).toHaveLength(0);
    expect(focused()).toBe(trigger());
  });

  it('a popout opened by the pointer resting on its row takes no focus from the search field', async () => {
    await openByKey(
      <Host menuProps={{ searchable: true, searchPlaceholder: T.search }}>
        {() => (
          <>
            <MenuItem headline={T.about} />
            <MenuItem headline={T.design} subMenuType="popout" subMenuContent={<MenuItem headline={T.inbox} />} />
          </>
        )}
      </Host>,
    );
    const field = focused();
    expect(field?.tagName).toBe('INPUT');
    await act(async () => fireEvent.mouseEnter(byText(T.design)));
    await settle(run);
    expect(openMenus()).toHaveLength(2);
    expect(focused()).toBe(field);
  });

  it('an inline Menu hears only the Escapes pressed inside it', async () => {
    const onClose = vi.fn();
    render(
      <>
        <input aria-label={T.elsewhere} />
        <Menu onClose={onClose}>
          <MenuItem headline={T.about} />
        </Menu>
      </>,
    );
    const field = screen.getByLabelText(T.elsewhere);
    await act(async () => field.focus());
    await press(document, 'Escape', run);
    expect(onClose).not.toHaveBeenCalled();
    await act(async () => byText(T.about).focus());
    await press(document, 'Escape', run);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

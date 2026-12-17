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

// Mixed mode: popups move onto the SDK one component at a time, so SDK layers meet kit Dialogs, kit Sheets, native
// <dialog> elements and each other. For every pairing: Escape closes only the top layer, a press outside closes only
// what it is outside of, Tab stays in the top modal, and focus returns to the right trigger.
import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { Dialog } from '../../../../ui/overlays/Dialog.tsx';
import { Sheet } from '../../../../ui/overlays/Sheet.tsx';
import { Menu } from '../../../../ui/menu/Menu.tsx';
import { MenuItem } from '../../../../ui/menu/MenuItem.tsx';
import { pointer, press } from '../../../testing/input.ts';
import { usePopup } from '../../../react/usePopup.ts';
import type { PopupOptions, PopupPreset } from '../createPopup.ts';
import { resetHoverForTests } from '../hover.ts';
import { openLayers } from '../layers.ts';
import { dialogPreset, popoverPreset } from '../presets.ts';

const run = (step: () => Promise<void>) => act(step);
const wait = (ms: number) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));
const $ = (selector: string) => document.querySelector<HTMLElement>(selector);
const must = (selector: string) => {
  const el = $(selector);
  if (!el) throw new Error(`no ${selector}`);
  return el;
};
const focused = () => document.activeElement as HTMLElement | null;
const tab = (shift = false) => press(document, shift ? 'Shift+Tab' : 'Tab', run);
const escape = () => press(document, 'Escape', run);

// Test fixtures, not product copy.
const T = { open: 'Open', inner: 'Inner', save: 'Save', cancel: 'Cancel', kit: 'Kit dialog', item: 'Rename', page: 'Page' };

beforeEach(() => resetHoverForTests());
afterEach(async () => {
  cleanup();
  await wait(20);
  document.body.innerHTML = '';
  document.documentElement.removeAttribute('style');
});

/** An SDK popup with a trigger, a title and two buttons; `children` render inside the content. */
const SdkPopup: React.FC<{ preset: PopupPreset; name: string; options?: PopupOptions; children?: React.ReactNode }> = ({ preset, name, options, children }) => {
  const popup = usePopup(preset, options);
  return (
    <>
      <button type="button" {...popup.props('trigger')} data-t={name}>
        {`${T.open} ${name}`}
      </button>
      {popup.mounted &&
        createPortal(
          <div {...popup.props('content')} data-c={name}>
            <h2 {...popup.props('title')}>{name}</h2>
            <button type="button" data-first={name}>
              {T.inner}
            </button>
            {children}
            <button type="button" {...popup.props('close')} data-last={name}>
              {T.cancel}
            </button>
          </div>,
          document.body,
        )}
    </>
  );
};

/** A kit Dialog with its own trigger; `children` render inside it. */
const KitDialog: React.FC<{ name: string; children?: React.ReactNode }> = ({ name, children }) => {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" data-kit-t={name} onClick={() => setOpen(true)}>
        {`${T.open} ${name}`}
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title={T.kit} hideCloseButton actions={<button type="button" data-kit-last={name} onClick={() => setOpen(false)}>{T.save}</button>}>
        <div data-kit-body={name}>
          <button type="button" data-kit-first={name}>
            {T.inner}
          </button>
          {children}
        </div>
      </Dialog>
    </>
  );
};

const kitPanel = (name: string) => must(`[data-kit-body="${name}"]`).closest<HTMLElement>('[role="dialog"]') as HTMLElement;
const kitScrim = (name: string) => kitPanel(name).parentElement?.previousElementSibling as HTMLElement;

describe('an SDK modal under a kit Dialog', () => {
  it('the kit Dialog keeps Escape, presses, Tab and focus return; the SDK dialog stays until its turn', async () => {
    render(
      <SdkPopup preset={dialogPreset} name="sdk">
        <KitDialog name="kit" />
      </SdkPopup>,
    );
    const sdkTrigger = must('[data-t="sdk"]');
    await act(async () => sdkTrigger.focus());
    await press(document, 'Enter', run);
    expect(focused()).toBe(must('[data-first="sdk"]'));
    const kitTrigger = must('[data-kit-t="kit"]');
    await act(async () => kitTrigger.focus());
    await press(document, 'Enter', run);
    await wait(30);
    // Focus moves into the kit Dialog and the SDK trap does not pull it back.
    await act(async () => must('[data-kit-first="kit"]').focus());
    expect(focused()).toBe(must('[data-kit-first="kit"]'));
    // Tab stays in the kit Dialog (the top modal), both ways.
    await tab();
    expect(focused()).toBe(must('[data-kit-last="kit"]'));
    await tab();
    expect(kitPanel('kit').contains(focused())).toBe(true);
    await tab(true);
    expect(kitPanel('kit').contains(focused())).toBe(true);
    // Escape closes the kit Dialog only.
    await escape();
    await wait(350);
    expect($('[data-kit-body="kit"]')).toBeNull();
    expect(must('[data-c="sdk"]').getAttribute('data-state')).toBe('open');
    // Focus returns to the kit Dialog's trigger, inside the SDK dialog.
    expect(focused()).toBe(kitTrigger);
    // A press on the kit scrim closes the kit Dialog only.
    await act(async () => kitTrigger.click());
    await wait(30);
    await pointer(kitScrim('kit'), {}, run);
    await wait(350);
    expect($('[data-kit-body="kit"]')).toBeNull();
    expect(must('[data-c="sdk"]').getAttribute('data-state')).toBe('open');
    // Then Escape closes the SDK dialog, with focus back on its trigger.
    await act(async () => must('[data-first="sdk"]').focus());
    await escape();
    await wait(40);
    expect($('[data-c="sdk"]')).toBeNull();
    expect(focused()).toBe(sdkTrigger);
  });
});

describe('a kit Dialog under an SDK modal', () => {
  it('the SDK dialog takes Escape, presses and Tab; the kit Dialog stays and gets focus back', async () => {
    render(
      <KitDialog name="kit">
        <SdkPopup preset={dialogPreset} name="sdk" />
      </KitDialog>,
    );
    await act(async () => must('[data-kit-t="kit"]').click());
    await wait(30);
    const sdkTrigger = must('[data-t="sdk"]');
    await act(async () => sdkTrigger.focus());
    await press(document, 'Enter', run);
    expect(focused()).toBe(must('[data-first="sdk"]'));
    // The kit Dialog behind is inert.
    expect(kitPanel('kit').closest('[inert]')).not.toBeNull();
    // Tab wraps inside the SDK dialog.
    await act(async () => must('[data-last="sdk"]').focus());
    await tab();
    expect(focused()).toBe(must('[data-first="sdk"]'));
    await tab(true);
    expect(focused()).toBe(must('[data-last="sdk"]'));
    // Escape closes the SDK dialog only, and focus goes back to its trigger in the kit Dialog.
    await escape();
    await wait(40);
    expect($('[data-c="sdk"]')).toBeNull();
    expect($('[data-kit-body="kit"]')).not.toBeNull();
    expect(focused()).toBe(sdkTrigger);
    expect(kitPanel('kit').closest('[inert]')).toBeNull();
    // A press outside the SDK dialog (on the kit Dialog behind it) closes the SDK dialog only.
    await press(document, 'Enter', run);
    await pointer(must('[data-kit-first="kit"]'), {}, run);
    await wait(40);
    expect($('[data-c="sdk"]')).toBeNull();
    expect($('[data-kit-body="kit"]')).not.toBeNull();
    // Now the kit Dialog takes Escape.
    await act(async () => must('[data-kit-first="kit"]').focus());
    await escape();
    await wait(350);
    expect($('[data-kit-body="kit"]')).toBeNull();
  });
});

describe('a native <dialog> over an SDK layer', () => {
  it('the SDK popover leaves Escape and presses inside the modal <dialog> alone', async () => {
    render(<SdkPopup preset={popoverPreset} name="pop" />);
    await act(async () => must('[data-t="pop"]').click());
    const native = document.createElement('dialog');
    native.innerHTML = '<button id="native-ok">ok</button>';
    document.body.append(native);
    await act(async () => {
      if (typeof native.showModal === 'function') native.showModal();
      else native.setAttribute('open', '');
      native.setAttribute('aria-modal', 'true');
    });
    const ok = must('#native-ok');
    await act(async () => ok.focus());
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    await act(async () => {
      ok.dispatchEvent(event);
    });
    expect(event.defaultPrevented).toBe(false);
    expect(must('[data-c="pop"]').getAttribute('data-state')).toBe('open');
    let clicked = false;
    ok.addEventListener('click', () => {
      clicked = true;
    });
    await pointer(ok, {}, run);
    expect(clicked).toBe(true);
    expect(must('[data-c="pop"]').getAttribute('data-state')).toBe('open');
    // Once the native dialog closes, Escape reaches the popover again.
    await act(async () => {
      if (typeof native.close === 'function') native.close();
      native.removeAttribute('open');
      native.remove();
    });
    await act(async () => must('[data-first="pop"]').focus());
    await escape();
    await wait(40);
    expect($('[data-c="pop"]')).toBeNull();
    expect(focused()).toBe(must('[data-t="pop"]'));
  });
});

/** A kit Menu inside an SDK popover inside an SDK dialog. */
const MenuInPopover: React.FC = () => {
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" ref={setAnchor} data-menu-t="" onClick={() => setOpen((v) => !v)}>
        {T.open}
      </button>
      <Menu anchorEl={anchor} open={open} onClose={() => setOpen(false)}>
        <MenuItem headline={T.item} onClick={() => setOpen(false)} />
      </Menu>
    </>
  );
};

const menuOpen = () => !!document.querySelector('[role="menu"][data-state="open"]');

describe('nested SDK layers: a menu in a popover in a dialog', () => {
  it('each Escape closes the top layer only, focus walks back trigger by trigger, and a press closes what it is outside of', async () => {
    render(
      <SdkPopup preset={dialogPreset} name="dlg">
        <SdkPopup preset={popoverPreset} name="pop">
          <MenuInPopover />
        </SdkPopup>
      </SdkPopup>,
    );
    await act(async () => must('[data-t="dlg"]').focus());
    await press(document, 'Enter', run);
    await act(async () => must('[data-t="pop"]').focus());
    await press(document, 'Enter', run);
    expect(focused()).toBe(must('[data-first="pop"]'));
    await act(async () => must('[data-menu-t]').focus());
    await press(document, 'Enter', run);
    await wait(20);
    expect(menuOpen()).toBe(true);
    expect(openLayers().length).toBe(3);
    // Escape: menu, then popover, then dialog.
    await escape();
    await wait(250);
    expect(menuOpen()).toBe(false);
    expect(focused()).toBe(must('[data-menu-t]'));
    expect(must('[data-c="pop"]').getAttribute('data-state')).toBe('open');
    await escape();
    await wait(40);
    expect($('[data-c="pop"]')).toBeNull();
    expect(focused()).toBe(must('[data-t="pop"]'));
    expect(must('[data-c="dlg"]').getAttribute('data-state')).toBe('open');
    // A press inside the dialog, outside a reopened popover, closes the popover only.
    await press(document, 'Enter', run);
    await pointer(must('[data-first="dlg"]'), {}, run);
    await wait(40);
    expect($('[data-c="pop"]')).toBeNull();
    expect(must('[data-c="dlg"]').getAttribute('data-state')).toBe('open');
    // Tab stays in the dialog.
    await act(async () => must('[data-last="dlg"]').focus());
    await tab();
    expect(must('[data-c="dlg"]').contains(focused())).toBe(true);
    await escape();
    await wait(40);
    expect($('[data-c="dlg"]')).toBeNull();
    expect(focused()).toBe(must('[data-t="dlg"]'));
    expect(openLayers().length).toBe(0);
  });
});

describe('a kit Menu backdrop over SDK layers', () => {
  // Was a defect (`ui/src/ui/menu/Menu.tsx`): the kit Menu's full-screen backdrop was not part of its layer,
  // so the SDK stack read a press on it as a press outside the menu, the popover and the dialog, and closed all three.
  // Fixed: the Menu's `useLayer` passes `contains` for its backdrop panels.
  it('a press on the menu backdrop closes the menu only', async () => {
    render(
      <SdkPopup preset={dialogPreset} name="dlg">
        <SdkPopup preset={popoverPreset} name="pop">
          <MenuInPopover />
        </SdkPopup>
      </SdkPopup>,
    );
    await act(async () => must('[data-t="dlg"]').click());
    await act(async () => must('[data-t="pop"]').click());
    await act(async () => must('[data-menu-t]').click());
    await wait(20);
    expect(menuOpen()).toBe(true);
    const backdrop = [...document.querySelectorAll<HTMLElement>('div.fixed.inset-0')].at(-1) as HTMLElement;
    await pointer(backdrop, {}, run);
    await wait(250);
    expect(menuOpen()).toBe(false);
    expect(must('[data-c="pop"]').getAttribute('data-state')).toBe('open');
    expect(must('[data-c="dlg"]').getAttribute('data-state')).toBe('open');
  });
});

describe('a touch open', () => {
  it('a tap opens a popover that stays; a tap inside keeps it; a tap outside closes it', async () => {
    render(
      <>
        <SdkPopup preset={popoverPreset} name="pop" />
        <button type="button" data-page="">
          {T.page}
        </button>
      </>,
    );
    await pointer(must('[data-t="pop"]'), { type: 'touch' }, run);
    expect(must('[data-c="pop"]').getAttribute('data-state')).toBe('open');
    await pointer(must('[data-first="pop"]'), { type: 'touch' }, run);
    expect(must('[data-c="pop"]').getAttribute('data-state')).toBe('open');
    await pointer(must('[data-page]'), { type: 'touch' }, run);
    await wait(40);
    expect($('[data-c="pop"]')).toBeNull();
  });
});

describe('a reopen while closing', () => {
  it('a dialog reopened during its exit is modal again: page inert, Tab trapped, Escape closes it, focus returns', async () => {
    const box: { done: (() => void) | null } = { done: null };
    const Harness: React.FC<{ onReady: (done: () => void) => void }> = ({ onReady }) => {
      const popup = usePopup(dialogPreset, { exit: 'external' });
      React.useLayoutEffect(() => {
        onReady(() => popup.api.presence.done());
      });
      return (
        <>
          <button type="button" {...popup.props('trigger')} data-t="dlg">
            {T.open}
          </button>
          <main data-page="">{T.page}</main>
          {popup.mounted &&
            createPortal(
              <div {...popup.props('content')} data-c="dlg">
                <h2 {...popup.props('title')}>{T.kit}</h2>
                <button type="button" data-first="dlg">
                  {T.inner}
                </button>
                <button type="button" {...popup.props('close')} data-last="dlg">
                  {T.cancel}
                </button>
              </div>,
              document.body,
            )}
        </>
      );
    };
    render(<Harness onReady={(done) => { box.done = done; }} />);
    const trigger = must('[data-t="dlg"]');
    await act(async () => trigger.focus());
    await press(document, 'Enter', run);
    await escape();
    expect(must('[data-c="dlg"]').getAttribute('data-state')).toBe('closing');
    expect(focused()).toBe(trigger);
    // Reopened while the exit plays: the same element, open again.
    await press(document, 'Enter', run);
    const content = must('[data-c="dlg"]');
    expect(content.getAttribute('data-state')).toBe('open');
    expect(must('[data-page]').closest('[inert]')).not.toBeNull();
    expect(focused()).toBe(must('[data-first="dlg"]'));
    await act(async () => must('[data-last="dlg"]').focus());
    await tab();
    expect(focused()).toBe(must('[data-first="dlg"]'));
    // A press inside does not close it; Escape does, with focus back on the trigger.
    await pointer(must('[data-first="dlg"]'), {}, run);
    expect(content.getAttribute('data-state')).toBe('open');
    await escape();
    expect(focused()).toBe(trigger);
    await act(async () => box.done?.());
    expect($('[data-c="dlg"]')).toBeNull();
    expect(openLayers().length).toBe(0);
  });
});

describe('a layer removed while it handles an event', () => {
  it('a press that unmounts the whole popup tree mid-event leaves no layer, no error, and the stack working', async () => {
    const Harness: React.FC = () => {
      const [shown, setShown] = useState(true);
      return (
        <>
          {shown ? (
            <SdkPopup preset={popoverPreset} name="outer">
              <SdkPopup preset={popoverPreset} name="inner">
                <button type="button" data-remove="" onPointerDown={() => setShown(false)}>
                  {T.item}
                </button>
              </SdkPopup>
            </SdkPopup>
          ) : null}
          <SdkPopup preset={popoverPreset} name="after" />
        </>
      );
    };
    render(<Harness />);
    await act(async () => must('[data-t="outer"]').click());
    await act(async () => must('[data-t="inner"]').click());
    expect(openLayers().length).toBe(2);
    await pointer(must('[data-remove]'), {}, run);
    await wait(20);
    expect($('[data-c="outer"]')).toBeNull();
    expect(openLayers().length).toBe(0);
    // The stack still works for the next layer.
    await act(async () => must('[data-t="after"]').focus());
    await press(document, 'Enter', run);
    expect(must('[data-c="after"]').getAttribute('data-state')).toBe('open');
    await escape();
    await wait(40);
    expect($('[data-c="after"]')).toBeNull();
  });
});

describe('Escape with focus on the page body', () => {
  it('closes only the top layer of two nested popovers', async () => {
    render(
      <SdkPopup preset={popoverPreset} name="outer">
        <SdkPopup preset={popoverPreset} name="inner" />
      </SdkPopup>,
    );
    await act(async () => must('[data-t="outer"]').click());
    await act(async () => must('[data-t="inner"]').click());
    await act(async () => (document.activeElement as HTMLElement | null)?.blur());
    expect(focused()).toBe(document.body);
    await escape();
    await wait(40);
    expect($('[data-c="inner"]')).toBeNull();
    expect(must('[data-c="outer"]').getAttribute('data-state')).toBe('open');
  });
});

/** An SDK popover whose trigger sits in a kit Sheet (an aria-modal drawer). */
const SheetHarness: React.FC = () => {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" data-sheet-t="" data-open={open ? 'true' : 'false'} onClick={() => setOpen(true)}>
        {T.open}
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title={T.kit} hideCloseButton>
        <div data-sheet-body="">
          <button type="button" data-sheet-first="">
            {T.inner}
          </button>
          <SdkPopup preset={popoverPreset} name="pop" />
        </div>
      </Sheet>
    </>
  );
};

describe('an SDK layer inside an aria-modal drawer', () => {
  it('the popover takes Escape and presses outside it; the drawer stays until its own turn', async () => {
    render(<SheetHarness />);
    await act(async () => must('[data-sheet-t]').click());
    await wait(30);
    const drawer = must('[data-sheet-body]').closest<HTMLElement>('[aria-modal="true"]') as HTMLElement;
    expect(drawer).not.toBeNull();
    const trigger = must('[data-t="pop"]');
    await act(async () => trigger.focus());
    await press(document, 'Enter', run);
    expect(focused()).toBe(must('[data-first="pop"]'));
    // Tab past the popover's last control closes it and stays in the drawer, the top modal.
    await act(async () => must('[data-last="pop"]').focus());
    await tab();
    await wait(40);
    expect($('[data-c="pop"]')).toBeNull();
    expect(drawer.contains(focused())).toBe(true);
    await act(async () => trigger.focus());
    await press(document, 'Enter', run);
    await escape();
    await wait(40);
    expect($('[data-c="pop"]')).toBeNull();
    expect(focused()).toBe(trigger);
    expect(must('[data-sheet-t]').getAttribute('data-open')).toBe('true');
    // A press in the drawer, outside the popover, closes the popover only.
    await press(document, 'Enter', run);
    await pointer(must('[data-sheet-first]'), {}, run);
    await wait(40);
    expect($('[data-c="pop"]')).toBeNull();
    expect(must('[data-sheet-t]').getAttribute('data-open')).toBe('true');
    // Then the drawer takes Escape.
    await act(async () => must('[data-sheet-first]').focus());
    expect(must('[data-sheet-t]').getAttribute('data-open')).toBe('true');
    await escape();
    expect(must('[data-sheet-t]').getAttribute('data-open')).toBe('false');
  });
});

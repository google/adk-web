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

// Review findings:
// - a float with no trigger in the press sense (a kit hover card, a rich tooltip) bound with `anchor` inside a
//   Dialog or Sheet belongs to the modal: focus may land in it, it is not inert. Tab from the modal's last control
//   enters an open float of that control (kit float and the SDK HoverCard); Tab past the float's last action goes on
//   after the control, wrapping inside the modal; Shift+Tab from its first action goes back to the control; Escape
//   closes the float first.
// - a held Tab (key repeat, no keyup) across a date field at a trap's edge keeps its stand-in; the trap's pull
//   back and a float's Tab entry land on a leading radio group's checked radio.
import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { press, settle } from '../../../testing/input.ts';
import { resetInputTracking } from '../../kernel/index.ts';
import { resetHoverForTests } from '../hover.ts';
import { trapFocus } from '../modal.ts';
import { useLayer } from '../../../react/useLayer.ts';
import { HoverCard } from '../../../patterns/hover-card/HoverCard.tsx';
import { Select } from '../../../patterns/select/Select.tsx';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { Dialog } from '../../../../ui/overlays/Dialog.tsx';
import { Sheet } from '../../../../ui/overlays/Sheet.tsx';

const run = (step: () => Promise<void>) => act(step);
const wait = (ms: number) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));
const id = () => {
  const el = document.activeElement as HTMLElement | null;
  return !el || el === document.body ? 'BODY' : el.id || el.textContent?.trim() || el.tagName;
};
const focus = (selector: string) => act(async () => document.querySelector<HTMLElement>(selector)!.focus());

beforeEach(() => resetHoverForTests());
afterEach(async () => {
  cleanup();
  await wait(20);
  document.body.innerHTML = '';
  document.documentElement.removeAttribute('style');
  resetInputTracking();
});

// Test fixtures, not product copy.
const T = { title: 'Parent', first: 'First', owner: 'Owner', chat: 'Chat', mail: 'Mail', after: 'After', card: 'Card' };

/** A float the way the kit's hover card binds it: portaled to the body, a layer with an anchor and no trigger. */
const Float: React.FC<{ anchor: HTMLElement; onClose: () => void }> = ({ anchor, onClose }) => {
  const ref = useLayer({ anchor: () => anchor, closeOnOutsidePress: false, onDismiss: onClose });
  return createPortal(
    <div ref={ref} id="float">
      <button id="chat" type="button">
        {T.chat}
      </button>
      <button id="mail" type="button">
        {T.mail}
      </button>
    </div>,
    document.body,
  );
};

const Body: React.FC<{ middle: boolean }> = ({ middle }) => {
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(true);
  return (
    <>
      <button id="first" type="button">
        {T.first}
      </button>
      <button ref={setAnchor} id="owner" type="button">
        {T.owner}
      </button>
      {middle && (
        <button id="after" type="button">
          {T.after}
        </button>
      )}
      {open && anchor && <Float anchor={anchor} onClose={() => setOpen(false)} />}
    </>
  );
};

const InDialog: React.FC<{ middle?: boolean }> = ({ middle = false }) => (
  <ThemeProvider>
    <Dialog open onClose={() => undefined} title={T.title}>
      <Body middle={middle} />
    </Dialog>
  </ThemeProvider>
);

const InSheet: React.FC = () => (
  <ThemeProvider>
    <Sheet open onClose={() => undefined} title={T.title} hideCloseButton>
      <Body middle={false} />
    </Sheet>
  </ThemeProvider>
);

const modal = () => document.querySelector('[role="dialog"]')!;

describe('XJ-02: a kit-style float anchored in a modal', () => {
  for (const [name, Ui] of [['Dialog', InDialog], ['Sheet', InSheet]] as const) {
    it(`${name}: focus may land in the float, which is not inert`, async () => {
      render(<Ui />);
      await settle(run);
      await wait(30);
      expect(document.getElementById('float')!.closest('[inert]')).toBeNull();
      await focus('#chat');
      await wait(20);
      expect(id()).toBe('chat');
    });

    it(`${name}: Tab from the last control enters the float, Tab past its end wraps in the modal, Shift+Tab goes back`, async () => {
      render(<Ui />);
      await settle(run);
      await wait(30);
      await focus('#owner');
      await press(document, 'Tab', run);
      expect(id()).toBe('chat');
      await press(document, 'Shift+Tab', run);
      expect(id()).toBe('owner');
      await press(document, 'Tab', run);
      await press(document, 'Tab', run);
      expect(id()).toBe('mail');
      await press(document, 'Tab', run);
      expect(id()).toBe('first');
    });

    it(`${name}: Escape in the float closes the float first; the modal stays`, async () => {
      render(<Ui />);
      await settle(run);
      await wait(30);
      await focus('#chat');
      await press(document, 'Escape', run);
      await wait(20);
      expect(document.getElementById('float')).toBeNull();
      expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    });
  }

  it('a float of a middle control: Tab past its end goes to the stop after that control', async () => {
    render(<InDialog middle />);
    await settle(run);
    await wait(30);
    await focus('#mail');
    await press(document, 'Tab', run);
    expect(id()).toBe('after');
  });
});

describe('XJ-02: the SDK HoverCard opened from the last control of a modal', () => {
  const Card: React.FC = () => (
    <HoverCard
      title={T.card}
      actions={[{ label: T.chat, icon: 'chat', onPress: () => undefined }]}
      trigger={(props) => (
        <button type="button" data-o5="owner" {...props}>
          {T.owner}
        </button>
      )}
    />
  );
  for (const name of ['Dialog', 'Sheet'] as const) {
    it(`${name}: Tab enters the card's action, Tab from it wraps inside the modal, Shift+Tab returns to the trigger`, async () => {
      render(
        <ThemeProvider>
          {name === 'Dialog' ? (
            <Dialog open onClose={() => undefined} title={T.title}>
              <button id="first" type="button">{T.first}</button>
              <Card />
            </Dialog>
          ) : (
            <Sheet open onClose={() => undefined} title={T.title} hideCloseButton>
              <button id="first" type="button">{T.first}</button>
              <Card />
            </Sheet>
          )}
        </ThemeProvider>,
      );
      await settle(run);
      await wait(30);
      // Keyboard focus opens the card, as a person tabbing to the trigger does.
      await focus('#first');
      await press(document, 'Tab', run);
      expect(document.activeElement?.getAttribute('data-o5')).toBe('owner');
      await wait(50);
      await press(document, 'Tab', run);
      const card = document.querySelector('[data-sdk-pattern="hover-card"]')!;
      expect(card).not.toBeNull();
      expect(card.contains(document.activeElement)).toBe(true);
      expect(document.activeElement?.textContent).toContain(T.chat);
      await press(document, 'Shift+Tab', run);
      expect(document.activeElement?.getAttribute('data-o5')).toBe('owner');
      await press(document, 'Tab', run);
      expect(card.contains(document.activeElement)).toBe(true);
      await press(document, 'Tab', run);
      // Past the card's last action: the stop after the trigger, wrapping inside the modal, not back on the trigger.
      expect(id()).toBe('first');
    });
  }
});

describe('XJ-02 (lane S5): a picker whose trigger is the last stop of a dialog', () => {
  const OPTIONS = [
    { value: 'h', label: 'Last hour' },
    { value: 'd', label: 'Last day' },
  ];
  const Picker: React.FC = () => {
    const [value, setValue] = useState('h');
    return (
      <ThemeProvider>
        <Dialog open onClose={() => undefined} title={T.title}>
          <button id="first" type="button">{T.first}</button>
          <Select
            id="range"
            label={T.title}
            value={value}
            options={OPTIONS}
            onValueChange={setValue}
            renderTrigger={(trigger) => <button {...trigger.props()}>{trigger.valueText}</button>}
          />
        </Dialog>
      </ThemeProvider>
    );
  };

  it('Tab after a move picks the option (the list hears the key first), then wraps inside the dialog', async () => {
    render(<Picker />);
    await settle(run);
    await wait(30);
    await focus('#range');
    await press(document, 'Enter', run);
    await settle(run);
    expect(document.querySelector('[role="listbox"]')).not.toBeNull();
    await press(document, 'ArrowDown', run);
    await press(document, 'Tab', run);
    await settle(run);
    expect(document.getElementById('range')!.textContent).toBe('Last day');
    expect(modal().contains(document.activeElement)).toBe(true);
    expect(id()).toBe('first');
  });
});

describe('XJ-11: Tab edges', () => {
  it('a held Tab (two keydowns, no keyup) on a date field at the trap\'s edge keeps one stand-in past the field', async () => {
    const root = document.createElement('div');
    root.innerHTML = '<button id="a">A</button><input id="d" type="date" />';
    document.body.append(root);
    const release = trapFocus(root);
    try {
      document.getElementById('d')!.focus();
      const down = () => document.getElementById('d')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
      down();
      await act(async () => {
        await Promise.resolve();
      });
      expect(document.querySelectorAll('[data-sdk-tab-guard]').length).toBe(1);
      down();
      // Before the fix the trap read the old stand-in as a stop after the field, then it went: no stand-in, and the
      // browser's Tab leaves the field and the trap.
      expect(document.querySelectorAll('[data-sdk-tab-guard]').length).toBe(1);
    } finally {
      release();
    }
  });

  it('focus pulled back into a trap lands on a leading radio group\'s checked radio', async () => {
    const root = document.createElement('div');
    root.innerHTML =
      '<input type="radio" name="g" id="r1" /><input type="radio" name="g" id="r2" checked /><button id="b">B</button>';
    const outside = document.createElement('button');
    outside.id = 'out';
    document.body.append(root, outside);
    const release = trapFocus(root);
    try {
      outside.focus();
      expect(id()).toBe('r2');
    } finally {
      release();
    }
  });
});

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

// Overlay focus and naming behavior, one test each.
// - Escape on a focused toast over a modal closes the toast only; focus goes back where it was before F6.
// - Two dialogs in the page each take their own title as their name.
// - Tab in a focus trap or a float acts only at its two edges, the browser's own order: a
//   field with inner parts (a date) keeps Tab for its parts, a radio group is one stop.
// - A press outside a header filter form float only closes the float.
// - One focus return (the SDK's, also for a dialog unmounted while open and an opener inside a menu),
//   and the `FormDialog` role.
import React, { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { useRealMotionInSuite } from '../../../../test/motion.ts';
import { press, pointer, settle } from '../../../sdk/testing/input.ts';
import { resetInputTracking } from '../../../sdk/core/kernel/index.ts';
import { resetHoverForTests } from '../../../sdk/core/popups/hover.ts';
import { dialogPreset } from '../../../sdk/core/popups/presets.ts';
import { usePopup } from '../../../sdk/react/usePopup.ts';
import { useLayer } from '../../../sdk/react/useLayer.ts';
import { ToastHost } from '../../../sdk/patterns/toast/Toast.tsx';
import { createToaster, type Toaster } from '../../../sdk/patterns/toast/toastStore.ts';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { FormDialog } from '../../../platform/shared/fields.tsx';
import { InlineSearch } from '../../../platform/shared/InlineSearch.tsx';
import { FilterHead, formFilter } from '../../shared/table/HeaderFilter.tsx';
import { Dialog } from '../Dialog.tsx';
import { Sheet } from '../Sheet.tsx';

const run = (step: () => Promise<void>) => act(step);
const wait = (ms: number) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));
const $ = (selector: string) => document.querySelector<HTMLElement>(selector);
const focused = () => document.activeElement as HTMLElement | null;

beforeEach(() => resetHoverForTests());
afterEach(async () => {
  cleanup();
  await wait(20);
  document.body.innerHTML = '';
  document.documentElement.removeAttribute('style');
  resetInputTracking();
});

// Test fixtures, not product copy.
const T = {
  removed: 'Removed Agent Channels',
  undo: 'Undo',
  one: 'One',
  two: 'Two',
  bottom: 'Bottom title',
  top: 'Top title',
  form: 'Form title',
  open: 'Open',
  menu: 'Menu',
  row: 'Row',
  started: 'Started',
  from: 'From',
  to: 'To',
  cost: 'Cost',
  after: 'After',
};

/** Names a dialog the way a screen reader does: the text of the element its `aria-labelledby` points at. */
const nameOf = (panel: Element) => {
  const ids = (panel.getAttribute('aria-labelledby') ?? '').split(/\s+/).filter(Boolean);
  return ids.map((id) => document.getElementById(id)?.textContent ?? '').join(' ');
};

describe('overlays B-01: Escape on a focused toast over a modal closes one layer', () => {
  const overToast = async (modal: (props: { onClose: () => void }) => React.ReactElement) => {
    const toaster: Toaster = createToaster();
    let closed = 0;
    render(
      <ThemeProvider>
        <ToastHost toaster={toaster} />
        {modal({ onClose: () => (closed += 1) })}
      </ThemeProvider>,
    );
    await wait(30);
    const one = [...document.querySelectorAll<HTMLElement>('button')].find((b) => b.textContent === T.one)!;
    await act(async () => one.focus());
    expect(focused()).toBe(one);
    await act(async () => {
      toaster.show(T.removed, { action: { label: T.undo, onClick: () => {} } });
    });
    await wait(30);
    await press(document, 'F6', run);
    expect(focused()?.textContent).toBe(T.undo);
    await press(document, 'Escape', run);
    await wait(30);
    return { closed, toaster, one };
  };

  it('in a Dialog: the toast closes, the dialog stays, focus goes back to the control that had it before F6', async () => {
    const { closed, toaster, one } = await overToast(({ onClose }) => (
      <Dialog open onClose={onClose} title={T.top}>
        <button type="button">{T.one}</button>
      </Dialog>
    ));
    expect(closed).toBe(0);
    expect(toaster.current()).toBeNull();
    expect(focused()).toBe(one);
  });

  it('in a Sheet: the toast closes, the sheet stays, focus goes back to the control that had it before F6', async () => {
    const { closed, toaster, one } = await overToast(({ onClose }) => (
      <Sheet open onClose={onClose} title={T.top}>
        <button type="button">{T.one}</button>
      </Sheet>
    ));
    expect(closed).toBe(0);
    expect(toaster.current()).toBeNull();
    expect(focused()).toBe(one);
  });

  for (const kind of ['Dialog', 'Sheet'] as const) {
    it(`a second Escape, with focus back in the ${kind}, closes it`, async () => {
      const toaster: Toaster = createToaster();
      let closed = 0;
      const App: React.FC = () => {
        const [open, setOpen] = useState(true);
        const close = () => {
          closed += 1;
          setOpen(false);
        };
        const body = <button type="button">{T.one}</button>;
        return (
          <ThemeProvider>
            <ToastHost toaster={toaster} />
            {kind === 'Dialog' ? (
              <Dialog open={open} onClose={close} title={T.top}>
                {body}
              </Dialog>
            ) : (
              <Sheet open={open} onClose={close} title={T.top}>
                {body}
              </Sheet>
            )}
          </ThemeProvider>
        );
      };
      render(<App />);
      await wait(30);
      const one = [...document.querySelectorAll<HTMLElement>('button')].find((b) => b.textContent === T.one)!;
      await act(async () => one.focus());
      await act(async () => {
        toaster.show(T.removed, { action: { label: T.undo, onClick: () => {} } });
      });
      await wait(30);
      await press(document, 'F6', run);
      await press(document, 'Escape', run);
      await wait(400);
      expect(closed).toBe(0);
      expect(focused()).toBe(one);
      await press(document, 'Escape', run);
      expect(closed).toBe(1);
    });
  }
});

describe('overlays M-02: stacked dialogs each take their own title', () => {
  const Stack: React.FC<{ top: 'dialog' | 'form' }> = ({ top }) => {
    const [open, setOpen] = useState(false);
    return (
      <Dialog open onClose={() => {}} title={T.bottom}>
        <button type="button" data-open="" onClick={() => setOpen(true)}>
          {T.open}
        </button>
        {top === 'dialog' ? (
          <Dialog open={open} onClose={() => setOpen(false)} title={T.top}>
            <button type="button">{T.one}</button>
          </Dialog>
        ) : (
          <FormDialog id="w4-form" open={open} onClose={() => setOpen(false)} title={T.form} actions={<button type="button">{T.two}</button>}>
            <p>{T.one}</p>
          </FormDialog>
        )}
      </Dialog>
    );
  };

  for (const top of ['dialog', 'form'] as const) {
    it(`a ${top === 'dialog' ? 'Dialog' : 'FormDialog'} over a Dialog is named by its own title, and no two titles share an id`, async () => {
      render(<Stack top={top} />);
      await wait(30);
      await act(async () => $('[data-open]')!.click());
      await wait(30);
      const panels = [...document.querySelectorAll('[role="dialog"]')];
      expect(panels).toHaveLength(2);
      expect(nameOf(panels[0]!)).toBe(T.bottom);
      expect(nameOf(panels[1]!)).toBe(top === 'dialog' ? T.top : T.form);
      const ids = [...document.querySelectorAll('h2[id]')].map((h) => h.id);
      expect(new Set(ids).size).toBe(ids.length);
    });
  }

  it("an author's own title id still names the dialog (`titleId`)", async () => {
    render(
      <Dialog open onClose={() => {}} title={T.top} hideHeader fullWidthContent titleId="author-title">
        <h2 id="author-title">{T.top}</h2>
      </Dialog>,
    );
    await wait(30);
    const panel = $('[role="dialog"]')!;
    expect(panel.getAttribute('aria-labelledby')).toBe('author-title');
    expect(nameOf(panel)).toBe(T.top);
  });
});

describe('overlays m-02: a kit search field in a layer (the Extensions drawer search)', () => {
  it('is a searchbox; with text, the first Escape empties it and the sheet stays; the next Escape closes the sheet', async () => {
    let closed = 0;
    const App: React.FC = () => {
      const [value, setValue] = useState('zq');
      return (
        <Sheet open onClose={() => (closed += 1)} title={T.top}>
          <InlineSearch id="w4-search" value={value} onChange={setValue} placeholder={T.one} fluid />
        </Sheet>
      );
    };
    render(<App />);
    await wait(30);
    const field = document.getElementById('w4-search') as HTMLInputElement;
    expect(field.getAttribute('role')).toBe('searchbox');
    await act(async () => field.focus());
    await press(document, 'Escape', run);
    expect(field.value).toBe('');
    expect(closed).toBe(0);
    await press(document, 'Escape', run);
    expect(closed).toBe(1);
  });
});

describe('wave3-xfamily XH-13: a leaving dialog takes no pointer', () => {
  useRealMotionInSuite();
  it('the full-window frame of a closing Dialog lets presses reach the page', async () => {
    const App: React.FC = () => {
      const [open, setOpen] = useState(true);
      return (
        <Dialog open={open} onClose={() => setOpen(false)} title={T.top} animation="fade">
          <button type="button" data-close="" onClick={() => setOpen(false)}>
            {T.one}
          </button>
        </Dialog>
      );
    };
    render(<App />);
    await wait(30);
    const frame = $('[role="dialog"]')!.parentElement!.parentElement!;
    expect(frame.className).toContain('fixed');
    expect(frame.style.pointerEvents).toBe('');
    await act(async () => $('[data-close]')!.click());
    // The exit fade is still playing: the panel is in the page, closing.
    expect($('[role="dialog"]')?.getAttribute('data-state')).toBe('closing');
    expect(frame.style.pointerEvents).toBe('none');
  });
});

describe('O3 7: FormDialog takes a role', () => {
  it('role="alertdialog" makes a destructive FormDialog an alert dialog', async () => {
    render(
      <FormDialog id="w4-alert" role="alertdialog" open onClose={() => {}} title={T.top} lead={T.one} actions={<button type="button">{T.two}</button>} />,
    );
    await wait(30);
    expect($('[role="alertdialog"]')).not.toBeNull();
    expect(nameOf($('[role="alertdialog"]')!)).toBe(T.top);
  });
});

describe('overlays M-03 and O3 3: Tab acts only at the edges, in the browser order', () => {
  /** A keydown the browser gets: whether a handler took it (prevented its default action). */
  const tabDown = (target: Element, shiftKey = false) => {
    const event = new KeyboardEvent('keydown', { key: 'Tab', code: 'Tab', shiftKey, bubbles: true, cancelable: true });
    act(() => {
      target.dispatchEvent(event);
    });
    return event.defaultPrevented;
  };
  const tabUp = (target: Element, shiftKey = false) =>
    act(() => {
      target.dispatchEvent(new KeyboardEvent('keyup', { key: 'Tab', code: 'Tab', shiftKey, bubbles: true, cancelable: true }));
    });

  it('a dialog that ends with a radio group: Tab from the checked radio wraps to the first control, Shift+Tab from the first comes back to it', async () => {
    render(
      <Dialog open onClose={() => {}} title={T.top}>
        <button type="button" data-first="">
          {T.one}
        </button>
        <input type="radio" name="w4-pick" aria-label="a" defaultChecked />
        <input type="radio" name="w4-pick" aria-label="b" />
        <input type="radio" name="w4-pick" aria-label="c" />
      </Dialog>,
    );
    await wait(30);
    const checked = document.querySelector<HTMLInputElement>('input[aria-label="a"]')!;
    await act(async () => checked.focus());
    await press(document, 'Tab', run);
    expect(focused()).toBe($('[data-first]'));
    await press(document, 'Shift+Tab', run);
    expect(focused()).toBe(checked);
  });

  it('a dialog whose last stop is a date field: Tab is the browser\'s while the field walks its parts, then wraps', async () => {
    render(
      <Dialog open onClose={() => {}} title={T.top}>
        <button type="button" data-first="">
          {T.one}
        </button>
        <input type="date" aria-label={T.to} data-date="" />
      </Dialog>,
    );
    await wait(30);
    const date = $('[data-date]')!;
    await act(async () => date.focus());
    // The browser moves from month to day inside the field: the trap must not take the key.
    expect(tabDown(date)).toBe(false);
    tabUp(date);
    await settle(run);
    expect(focused()).toBe(date);
    // From the field's last part the browser leaves the field: focus wraps to the first control.
    await press(document, 'Tab', run);
    expect(focused()).toBe($('[data-first]'));
    expect(document.querySelector('[data-sdk-tab-guard]')).toBeNull();
  });

  /** The eval runs "Started" range: two date fields in a header filter form float, a column header after it. */
  const Range: React.FC<{ onSort: () => void }> = ({ onSort }) => {
    const filter = formFilter('w4-started', T.started, {
      picks: [],
      body: (
        <div role="group" aria-label={T.started}>
          <input id="w4-from" type="date" aria-label={T.from} />
          <input id="w4-to" type="date" aria-label={T.to} />
        </div>
      ),
      onClear: () => {},
    });
    return (
      <ThemeProvider>
        <table>
          <thead>
            <tr>
              <th>
                <FilterHead id="w4-filter" filter={filter}>
                  <span>{T.started}</span>
                </FilterHead>
              </th>
              <th>
                <button type="button" id="w4-cost" onClick={onSort}>
                  {T.cost}
                </button>
              </th>
            </tr>
          </thead>
        </table>
        <button type="button" id="w4-after">
          {T.after}
        </button>
      </ThemeProvider>
    );
  };
  const funnel = () => document.getElementById('w4-filter') as HTMLElement;
  const float = () => document.getElementById('w4-filter-menu');
  const openRange = async (onSort = () => {}) => {
    render(<Range onSort={onSort} />);
    await act(async () => funnel().focus());
    await press(document, 'Enter', run);
    await settle(run);
    expect(focused()?.id).toBe('w4-from');
  };

  it('the Started float: Tab in the To field is the browser\'s while it walks its parts, then closes and moves on', async () => {
    await openRange();
    await press(document, 'Tab', run);
    expect(focused()?.id).toBe('w4-to');
    const to = focused()!;
    expect(tabDown(to)).toBe(false);
    tabUp(to);
    await settle(run);
    expect(float()).not.toBeNull();
    expect(focused()).toBe(to);
    await press(document, 'Tab', run);
    await wait(250);
    expect(float()).toBeNull();
    expect(focused()?.id).toBe('w4-cost');
  });

  it('the Started float: Shift+Tab in the From field is the browser\'s while it walks its parts, then goes back to the funnel', async () => {
    await openRange();
    const from = focused()!;
    expect(tabDown(from, true)).toBe(false);
    tabUp(from, true);
    await settle(run);
    expect(float()).not.toBeNull();
    expect(focused()).toBe(from);
    await press(document, 'Shift+Tab', run);
    expect(focused()).toBe(funnel());
  });

  it('overlays m-01: a press outside the Started float only closes it; the column under the pointer does not sort', async () => {
    let sorts = 0;
    await openRange(() => (sorts += 1));
    await pointer(document.getElementById('w4-cost')!, {}, run);
    await wait(250);
    expect(float()).toBeNull();
    expect(sorts).toBe(0);
    // With the float closed, the same press sorts.
    await pointer(document.getElementById('w4-cost')!, {}, run);
    expect(sorts).toBe(1);
  });
});

describe('O3 4: one focus return, the SDK one', () => {
  const Modal: React.FC<{ onClose?: () => void }> = ({ onClose }) => {
    const popup = usePopup(dialogPreset, { open: true, onOpenChange: (next) => (next ? undefined : onClose?.()) });
    return createPortal(
      <div {...popup.props('content')} data-modal="">
        <button type="button">{T.one}</button>
      </div>,
      document.body,
    );
  };

  it('a popup the caller unmounts while it is open returns focus to what opened it', async () => {
    const App: React.FC = () => {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button type="button" data-opener="" onClick={() => setOpen(true)}>
            {T.open}
          </button>
          <button type="button" data-unmount="" onClick={() => setOpen(false)}>
            {T.two}
          </button>
          {open ? <Modal /> : null}
        </>
      );
    };
    render(<App />);
    await act(async () => $('[data-opener]')!.focus());
    await press(document, 'Enter', run);
    await wait(30);
    expect($('[data-modal]')!.contains(focused())).toBe(true);
    // The caller drops it while open (no exit runs).
    await act(async () => $('[data-unmount]')!.click());
    await wait(30);
    expect($('[data-modal]')).toBeNull();
    expect(focused()).toBe($('[data-opener]'));
  });

  it('a popup opened from a row inside a layer that left with the row returns focus to that layer\'s trigger', async () => {
    const App: React.FC = () => {
      const [menu, setMenu] = useState(false);
      const [modal, setModal] = useState(false);
      const trigger = useRef<HTMLButtonElement>(null);
      const layer = useLayer({ trigger, onDismiss: () => setMenu(false) });
      return (
        <>
          <button type="button" ref={trigger} data-menu-trigger="" onClick={() => setMenu(true)}>
            {T.menu}
          </button>
          {menu && (
            <div ref={layer} data-menu="">
              <button
                type="button"
                data-row=""
                onClick={() => {
                  setMenu(false);
                  setModal(true);
                }}
              >
                {T.row}
              </button>
            </div>
          )}
          {modal && <Modal onClose={() => setModal(false)} />}
        </>
      );
    };
    render(<App />);
    await act(async () => $('[data-menu-trigger]')!.click());
    await act(async () => $('[data-row]')!.focus());
    await press(document, 'Enter', run);
    await wait(30);
    expect($('[data-menu]')).toBeNull();
    expect($('[data-modal]')!.contains(focused())).toBe(true);
    await press(document, 'Escape', run);
    await wait(30);
    expect(focused()).toBe($('[data-menu-trigger]'));
  });
});

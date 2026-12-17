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

// createPopup through usePopup: the presets' behavior (press, hover, modal, persistent), the controller, the one hover
// slot with ACC's timing, the bridge, quiet after a scroll, and the hover card's accessible path.
import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { createController } from '../../kernel/controller.ts';
import { checkPattern } from '../../../testing/checkPattern.ts';
import { press } from '../../../testing/input.ts';
import { crossOnto, hoverOpen, leaveFar, markKeyboard, pointerAt } from '../../../testing/patterns/tooltip.ts';
import type { RuleContext } from '../../../testing/engine.ts';
import { usePopup } from '../../../react/usePopup.ts';
import type { PopupControllerMethods, PopupOptions, PopupPreset } from '../createPopup.ts';
import { glideOffset, insideBridge, resetHoverForTests } from '../hover.ts';
import { dialogPreset, hoverCardPreset, popoverPreset, sidePanelPreset, tooltipPreset } from '../presets.ts';

const run = (step: () => Promise<void>) => act(step);
const wait = (ms: number) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));
// A CSS exit reads the element's animations a frame after closing starts.
const exitFrame = () => wait(40);

beforeEach(() => resetHoverForTests());
afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  document.documentElement.removeAttribute('style');
});

const $ = (selector: string) => document.querySelector<HTMLElement>(selector) as HTMLElement;

/** A popup with a trigger, content (portaled), title, description, a control and a close part. */
const Popup: React.FC<{ preset: PopupPreset; name: string; options?: PopupOptions }> = ({ preset, name, options = {} }) => {
  const popup = usePopup(preset, options);
  return (
    <>
      <button type="button" {...popup.props('trigger')} data-t={name}>
        {name}
      </button>
      {popup.mounted &&
        createPortal(
          <div {...popup.props('content')} data-c={name}>
            {preset.role !== 'tooltip' ? <h2 {...popup.props('title')}>{`${name} title`}</h2> : null}
            {preset.role !== 'tooltip' ? <p {...popup.props('description')}>{`${name} text`}</p> : `${name} tip`}
            {preset.role !== 'tooltip' ? (
              <>
                <button type="button" data-inner={name}>
                  inner
                </button>
                <button type="button" {...popup.props('close')} data-close={name}>
                  close
                </button>
              </>
            ) : null}
          </div>,
          document.body,
        )}
    </>
  );
};

/** A minimal rule context for the pointer helpers. */
const ctx = (): RuleContext =>
  ({
    doc: document,
    options: { run },
    settle: () => act(async () => {}),
    step: async (fn: () => void) => {
      await act(async () => fn());
    },
  }) as unknown as RuleContext;

describe('press presets', () => {
  it('a popover opens on the trigger, moves focus in, wires the trigger, and Escape closes it with focus back', async () => {
    const onOpenChange = vi.fn();
    render(<Popup preset={popoverPreset} name="pop" options={{ onOpenChange }} />);
    const trigger = $('[data-t="pop"]');
    expect(trigger.getAttribute('aria-haspopup')).toBe('dialog');
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    await act(async () => trigger.focus());
    await press(document, 'Enter', run);
    const content = $('[data-c="pop"]');
    expect(content.getAttribute('role')).toBe('dialog');
    expect(content.getAttribute('aria-modal')).toBeNull();
    expect(content.getAttribute('aria-labelledby')).toBe(`${content.id.replace(/-content$/, '')}-title`);
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(trigger.getAttribute('aria-controls')).toBe(content.id);
    expect(document.activeElement).toBe($('[data-inner="pop"]'));
    await press(document, 'Escape', run);
    expect(document.querySelector('[data-c="pop"]')).toBeNull();
    expect(document.activeElement).toBe(trigger);
    expect(onOpenChange.mock.calls.map(([open, details]) => [open, details.reason])).toEqual([
      [true, 'trigger-press'],
      [false, 'escape-key'],
    ]);
  });

  it('closes on a press outside and on its close part, with those reasons', async () => {
    const reasons: string[] = [];
    render(<Popup preset={popoverPreset} name="pop" options={{ onOpenChange: (_o, d) => reasons.push(d.reason) }} />);
    const trigger = $('[data-t="pop"]');
    await act(async () => trigger.click());
    await act(async () => document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, cancelable: true })));
    await exitFrame();
    expect(document.querySelector('[data-c="pop"]')).toBeNull();
    await act(async () => trigger.click());
    await act(async () => $('[data-close="pop"]').click());
    await exitFrame();
    expect(document.querySelector('[data-c="pop"]')).toBeNull();
    expect(reasons).toEqual(['trigger-press', 'outside-press', 'trigger-press', 'close-press']);
  });

  it('Tab past the last control of a portaled popover goes on to what follows the trigger, and closes it', async () => {
    render(
      <div>
        <Popup preset={popoverPreset} name="pop" />
        <button type="button" data-next="">
          next
        </button>
      </div>,
    );
    await act(async () => $('[data-t="pop"]').click());
    await act(async () => $('[data-close="pop"]').focus());
    await press(document, 'Tab', run);
    expect(document.activeElement).toBe($('[data-next]'));
    expect(document.querySelector('[data-c="pop"]')).toBeNull();
  });

  it('is controlled by `open`, reports through onOpenChange, and a controller opens and closes it', async () => {
    const controller = createController<PopupControllerMethods>();
    const Host = () => {
      const [open, setOpen] = useState(false);
      return <Popup preset={dialogPreset} name="dlg" options={{ open, onOpenChange: (next) => setOpen(next), controller }} />;
    };
    render(<Host />);
    expect(controller.isOpen()).toBe(false);
    await act(async () => {
      controller.open();
    });
    expect($('[data-c="dlg"]').getAttribute('aria-modal')).toBe('true');
    await act(async () => {
      controller.close();
    });
    await exitFrame();
    expect(document.querySelector('[data-c="dlg"]')).toBeNull();
  });

  it('a disabled popup does not open, and onOpenChangeComplete hears the end of each change', async () => {
    const complete = vi.fn();
    const view = render(<Popup preset={popoverPreset} name="pop" options={{ disabled: true, onOpenChangeComplete: complete }} />);
    await act(async () => $('[data-t="pop"]').click());
    expect(document.querySelector('[data-c="pop"]')).toBeNull();
    view.rerender(<Popup preset={popoverPreset} name="pop" options={{ onOpenChangeComplete: complete }} />);
    await act(async () => $('[data-t="pop"]').click());
    await act(async () => $('[data-t="pop"]').click());
    await exitFrame();
    expect(complete.mock.calls.map(([open]) => open)).toEqual([true, false]);
  });

  it('a modal dialog makes the page inert and locks scrolling while open, and gives both back as it closes', async () => {
    render(
      <main data-main="">
        <Popup preset={dialogPreset} name="dlg" />
      </main>,
    );
    const trigger = $('[data-t="dlg"]');
    await act(async () => trigger.focus());
    await press(document, 'Enter', run);
    expect($('[data-main]').closest('[inert]')).not.toBeNull();
    expect(document.documentElement.style.overflow).toBe('hidden');
    await press(document, 'Escape', run);
    expect($('[data-main]').closest('[inert]')).toBeNull();
    expect(document.documentElement.style.overflow).toBe('');
    expect(document.activeElement).toBe(trigger);
  });
});

describe('StrictMode', () => {
  it("survives React's second ref pass: focus still returns, and onOpenChangeComplete hears one open", async () => {
    const complete = vi.fn();
    render(
      <React.StrictMode>
        <Popup preset={dialogPreset} name="dlg" options={{ onOpenChangeComplete: complete }} />
      </React.StrictMode>,
    );
    const trigger = $('[data-t="dlg"]');
    await act(async () => trigger.focus());
    await press(document, 'Enter', run);
    expect($('[data-c="dlg"]').contains(document.activeElement)).toBe(true);
    await press(document, 'Escape', run);
    await exitFrame();
    expect(document.activeElement).toBe(trigger);
    expect(complete.mock.calls.map(([open]) => open)).toEqual([true, false]);
  });
});

describe('the side panel preset', () => {
  it('stays on presses and Escape from the page, closes on Escape inside, and stays live under a modal', async () => {
    render(
      <main>
        <Popup preset={sidePanelPreset} name="panel" />
        <Popup preset={dialogPreset} name="dlg" />
        <button type="button" data-page="">
          page
        </button>
      </main>,
    );
    await act(async () => $('[data-t="panel"]').click());
    const panel = $('[data-c="panel"]');
    await act(async () => $('[data-page]').dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, cancelable: true })));
    await act(async () => $('[data-page]').focus());
    await press(document, 'Escape', run);
    expect(panel.isConnected).toBe(true);
    await act(async () => $('[data-t="dlg"]').click());
    expect(panel.closest('[inert]')).toBeNull();
    await press(document, 'Escape', run);
    await act(async () => $('[data-inner="panel"]').focus());
    await press(document, 'Escape', run);
    expect(panel.isConnected).toBe(false);
  });
});

describe('hover presets', () => {
  it('keyboard focus opens a tooltip; focus from a pointer press does not; a press on the trigger closes it', async () => {
    render(<Popup preset={tooltipPreset} name="tip" />);
    const trigger = $('[data-t="tip"]');
    await act(async () => {
      markKeyboard(document);
      trigger.focus();
    });
    const tip = $('[data-c="tip"]');
    expect(tip.getAttribute('role')).toBe('tooltip');
    expect(trigger.getAttribute('aria-describedby')).toBe(tip.id);
    await act(async () => trigger.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, cancelable: true })));
    expect(document.querySelector('[data-c="tip"]')).toBeNull();
    await act(async () => trigger.blur());
    await act(async () => {
      trigger.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, cancelable: true }));
      trigger.focus();
    });
    expect(document.querySelector('[data-c="tip"]')).toBeNull();
  });

  it('one hover surface at a time: a second tooltip or card takes the first down at once', async () => {
    render(
      <>
        <Popup preset={tooltipPreset} name="a" />
        <Popup preset={hoverCardPreset} name="b" />
      </>,
    );
    await hoverOpen(ctx(), $('[data-t="a"]'));
    expect($('[data-c="a"]')).not.toBeNull();
    await hoverOpen(ctx(), $('[data-t="b"]'));
    expect(document.querySelector('[data-c="a"]')).toBeNull();
    expect($('[data-c="b"]')).not.toBeNull();
  });

  it('a tooltip leaves at once for anywhere but the tooltip; a hover card waits its 100ms grace and fades', async () => {
    render(
      <>
        <Popup preset={tooltipPreset} name="tip" />
        <Popup preset={hoverCardPreset} name="card" />
      </>,
    );
    await hoverOpen(ctx(), $('[data-t="tip"]'));
    const far = { x: 900, y: 900 };
    await act(async () => pointerAt($('[data-t="tip"]'), 'pointerleave', far, document.body));
    expect(document.querySelector('[data-c="tip"]')).toBeNull();

    await hoverOpen(ctx(), $('[data-t="card"]'));
    await act(async () => pointerAt($('[data-t="card"]'), 'pointerleave', far, document.body));
    expect($('[data-c="card"]')).not.toBeNull();
    await wait(60);
    expect($('[data-c="card"]')).not.toBeNull();
    await wait(80);
    // Past the grace it closes; the pointer left, so its exit is the fade.
    const card = document.querySelector('[data-c="card"]');
    expect(card === null || card.getAttribute('data-exit') === 'fade').toBe(true);
  });

  it('the bridge is what makes a tooltip hoverable: a copy with no bridge fails the WCAG 1.4.13 rule', async () => {
    const noBridge: PopupPreset = { ...tooltipPreset, name: 'tooltip-no-bridge', hover: { openDelay: 0, closeDelay: 0, bridge: false } };
    render(<Popup preset={noBridge} name="tip" />);
    const report = await checkPattern($('[data-t="tip"]'), 'tooltip', { run });
    expect(report.failures.map((result) => result.id)).toContain('tooltip/hoverable');
  });

  it('after a scroll, an arrival waits for the pointer to really move', async () => {
    render(<Popup preset={tooltipPreset} name="tip" />);
    const trigger = $('[data-t="tip"]');
    await act(async () => {
      pointerAt(window as unknown as EventTarget, 'pointermove', { x: 10, y: 10 });
      window.dispatchEvent(new Event('scroll'));
      pointerAt(trigger, 'pointerenter', { x: 10, y: 10 });
    });
    expect(document.querySelector('[data-c="tip"]')).toBeNull();
    await act(async () => pointerAt(trigger, 'pointermove', { x: 10, y: 10 }));
    expect(document.querySelector('[data-c="tip"]')).toBeNull();
    await act(async () => pointerAt(trigger, 'pointermove', { x: 14, y: 11 }));
    expect($('[data-c="tip"]')).not.toBeNull();
  });

  it('a scroll takes the hover surface down at once', async () => {
    render(<Popup preset={hoverCardPreset} name="card" />);
    await hoverOpen(ctx(), $('[data-t="card"]'));
    await act(async () => window.dispatchEvent(new Event('scroll')));
    expect(document.querySelector('[data-c="card"]')).toBeNull();
  });

  it('a hover card is a named non-modal dialog the trigger points at, never aria-hidden; Escape closes it at once without reopening', async () => {
    render(<Popup preset={hoverCardPreset} name="card" />);
    const trigger = $('[data-t="card"]');
    await act(async () => {
      markKeyboard(document);
      trigger.focus();
    });
    const card = $('[data-c="card"]');
    expect(card.getAttribute('role')).toBe('dialog');
    expect(card.getAttribute('aria-modal')).toBeNull();
    expect(card.getAttribute('aria-hidden')).toBeNull();
    expect(card.getAttribute('aria-labelledby')).toBeTruthy();
    expect(trigger.getAttribute('aria-details')).toBe(card.id);
    expect(trigger.getAttribute('aria-describedby')).toBe(card.id.replace(/-content$/, '-description'));
    await press(document, 'Tab', run);
    expect(document.activeElement).toBe($('[data-inner="card"]'));
    await press(document, 'Escape', run);
    expect(document.querySelector('[data-c="card"]')).toBeNull();
    expect(document.activeElement).toBe(trigger);
    expect(trigger.getAttribute('aria-describedby')).toBeNull();
  });

  it('the pointer crossing onto a card keeps it, and leaving it closes after the grace', async () => {
    render(<Popup preset={hoverCardPreset} name="card" />);
    const trigger = $('[data-t="card"]');
    await hoverOpen(ctx(), trigger);
    const card = $('[data-c="card"]');
    await crossOnto(ctx(), trigger, card);
    expect(card.isConnected).toBe(true);
    await leaveFar(ctx(), card);
    expect(document.querySelector('[data-c="card"]')).toBeNull();
  });
});

describe('hover geometry', () => {
  const trigger = { left: 100, top: 100, width: 40, height: 20 };
  const tip = { left: 60, top: 126, width: 120, height: 30 };

  it('insideBridge: the hull between a trigger and its tooltip, nothing beside it', () => {
    expect(insideBridge({ x: 120, y: 123 }, trigger, tip)).toBe(true);
    expect(insideBridge({ x: 70, y: 110 }, trigger, tip)).toBe(false);
    expect(insideBridge({ x: 300, y: 300 }, trigger, tip)).toBe(false);
    expect(insideBridge({ x: 61, y: 127 }, trigger, tip)).toBe(true);
  });

  it('glideOffset: neighbours glide by the kept edge; far surfaces open in place', () => {
    const a = { left: 0, top: 0, width: 200, height: 100 };
    const b = { left: 250, top: 0, width: 200, height: 100 };
    expect(glideOffset(a, b, { x: 'start', y: 'top' })).toEqual({ dx: -250, dy: 0 });
    expect(glideOffset(a, { ...b, left: 2000 }, { x: 'start', y: 'top' })).toBeNull();
    expect(glideOffset(null, b, { x: 'start', y: 'top' })).toBeNull();
  });
});

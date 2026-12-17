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

// The core review findings, one test each. Every test failed on
// the earlier code and passes on the fix.
import React, { useRef, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { bindLayer } from '../bindLayer.ts';
import { createFocusReturn } from '../focusReturn.ts';
import { insideLayerTree } from '../layers.ts';
import { createPresence } from '../presence.ts';
import { useFocusReturn } from '../../../react/useFocusReturn.ts';
import { useLayer } from '../../../react/useLayer.ts';
import { usePresence } from '../../../react/usePresence.ts';

const cleanups: (() => void)[] = [];
afterEach(() => {
  cleanups.splice(0).forEach((fn) => fn());
  cleanup();
  document.body.innerHTML = '';
});

const html = (markup: string) => {
  document.body.innerHTML = markup;
  return (selector: string) => document.querySelector<HTMLElement>(selector) as HTMLElement;
};
const key = (target: EventTarget, init: KeyboardEventInit = {}) => {
  const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
};
const pointer = (type: string, target: Element) => {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, detail: 1 });
  target.dispatchEvent(event);
  return event;
};
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('P1: focus return never records the element the layer focused on mount', () => {
  const Inner = () => (
    <div>
      <button autoFocus>inside</button>
    </div>
  );
  const Host = ({ open }: { open: boolean }) => {
    const within = useRef<HTMLDivElement | null>(null);
    useFocusReturn({ open, within });
    return (
      <div>
        <button id="trigger">trigger</button>
        {open ? (
          <div ref={within}>
            <Inner />
          </div>
        ) : null}
      </div>
    );
  };

  it('returns focus to the trigger after a child autoFocus moved it in during the commit', () => {
    const view = render(<Host open={false} />);
    const trigger = document.getElementById('trigger') as HTMLElement;
    trigger.focus();
    view.rerender(<Host open />);
    expect(document.activeElement?.textContent).toBe('inside');
    view.rerender(<Host open={false} />);
    expect(document.activeElement).toBe(trigger);
  });
});

describe('P2: useFocusReturn without `within` restores while the layer is still mounted', () => {
  const Host = ({ open }: { open: boolean }) => {
    useFocusReturn({ open });
    return (
      <div>
        <button id="trigger">trigger</button>
        <div>
          <button id="item">item</button>
        </div>
      </div>
    );
  };

  it('puts focus back on the trigger when open turns false, with focus still on an item', () => {
    const view = render(<Host open={false} />);
    const trigger = document.getElementById('trigger') as HTMLElement;
    trigger.focus();
    view.rerender(<Host open />);
    (document.getElementById('item') as HTMLElement).focus();
    view.rerender(<Host open={false} />);
    expect(document.activeElement).toBe(trigger);
  });
});

describe('P3: a CSS exit waits for script and subtree animations', () => {
  it('holds closing past 300 ms for an animation with 600 ms to go and no CSS duration', async () => {
    const $ = html('<div id="pop"></div>');
    const el = $('#pop');
    const animation = {
      timeline: null,
      finished: new Promise(() => {}),
      effect: { getComputedTiming: () => ({ endTime: 600, localTime: 0 }) },
    };
    Object.assign(el, { getAnimations: () => [animation] });
    const presence = createPresence({ open: true });
    cleanups.push(() => presence.destroy());
    presence.bind(el);
    presence.set(false);
    await wait(300);
    expect(presence.phase()).toBe('closing');
  });
});

describe('P4: Escape in content outside the top layer reaches that content first', () => {
  it('lets a field outside a non-modal layer handle Escape, and closes the layer only when nobody did', () => {
    const $ = html('<div id="pop"></div><input id="field" />');
    const onDismiss = vi.fn();
    cleanups.push(bindLayer($('#pop'), { onDismiss }));
    const field = $('#field');
    let seenPrevented: boolean | null = null;
    const clears = (event: Event) => {
      seenPrevented = event.defaultPrevented;
      event.preventDefault();
    };
    field.addEventListener('keydown', clears);
    key(field);
    expect(seenPrevented).toBe(false);
    expect(onDismiss).not.toHaveBeenCalled();
    field.removeEventListener('keydown', clears);
    const unhandled = key(field);
    expect(onDismiss).toHaveBeenCalledWith('escape-key', unhandled);
  });
});

describe('P5: a kit modal above an SDK layer keeps Escape and presses', () => {
  it('leaves Escape with focus on the page body to a modal shown after the layer', () => {
    const $ = html('<div id="pop"></div>');
    const onDismiss = vi.fn();
    cleanups.push(bindLayer($('#pop'), { onDismiss }));
    const modal = document.createElement('div');
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    document.body.append(modal);
    const event = key(document.body);
    expect(onDismiss).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });

  it('lets a press inside that modal reach its button, under a modal SDK layer', () => {
    const $ = html('<div id="pop"></div>');
    const onDismiss = vi.fn();
    cleanups.push(bindLayer($('#pop'), { onDismiss, modal: true }));
    const modal = document.createElement('div');
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    const button = document.createElement('button');
    modal.append(button);
    document.body.append(modal);
    const clicked = vi.fn();
    button.addEventListener('click', clicked);
    const down = pointer('pointerdown', button);
    pointer('click', button);
    expect(onDismiss).not.toHaveBeenCalled();
    expect(down.defaultPrevented).toBe(false);
    expect(clicked).toHaveBeenCalled();
  });
});

describe('P6: focus return through nested layers', () => {
  it('returns focus to the parent trigger when a pick in a portaled submenu closes the whole tree', () => {
    const $ = html('<button id="trigger"></button><div id="menu"><button id="row"></button></div><div id="sub"><button id="item"></button></div>');
    cleanups.push(bindLayer($('#menu'), { onDismiss: () => {}, trigger: $('#trigger') }));
    cleanups.push(bindLayer($('#sub'), { onDismiss: () => {}, trigger: $('#row') }));
    const parent = createFocusReturn();
    const child = createFocusReturn();
    parent.capture($('#trigger'));
    child.capture($('#row'));
    $('#item').focus();
    // The whole tree starts closing: the parent menu goes inert.
    $('#menu').setAttribute('inert', '');
    child.restore({ within: (node) => insideLayerTree($('#sub'), node) });
    parent.restore({ within: (node) => insideLayerTree($('#menu'), node) });
    expect(document.activeElement).toBe($('#trigger'));
  });
});

describe('P7: useLayer reads its flags on every event', () => {
  const Host = ({ modal }: { modal: boolean }) => {
    const ref = useLayer({ modal, onDismiss: () => {} });
    return (
      <div>
        <div ref={ref} id="pop" />
        <button id="page">page</button>
      </div>
    );
  };

  it('swallows the outside press once `modal` turns true after the element attached', () => {
    const view = render(<Host modal={false} />);
    view.rerender(<Host modal />);
    const press = pointer('pointerdown', document.getElementById('page') as HTMLElement);
    expect(press.defaultPrevented).toBe(true);
  });
});

describe('P8: a layer closed during a dismissal is not dismissed again', () => {
  it('skips the parent once the child dismissal already closed it', () => {
    const $ = html('<div id="parent"><button id="row"></button></div><div id="child"></div><button id="page"></button>');
    let parentOpen = true;
    const onParent = vi.fn(() => {
      parentOpen = false;
    });
    cleanups.push(bindLayer($('#parent'), { onDismiss: onParent, active: () => parentOpen }));
    cleanups.push(bindLayer($('#child'), { onDismiss: () => onParent(), trigger: $('#row') }));
    pointer('pointerdown', $('#page'));
    expect(onParent).toHaveBeenCalledTimes(1);
  });
});

describe('P9: usePresence reads exit, timeout and feedback when an exit starts', () => {
  const Host = ({ open, exit }: { open: boolean; exit: 'css' | 'external' }) => {
    const presence = usePresence(open, { exit, timeout: 5000 });
    return <span id="phase">{presence.phase}</span>;
  };

  it('closes at once after `exit` changed from external to css (nothing bound to animate)', async () => {
    const view = render(<Host open exit="external" />);
    view.rerender(<Host open exit="css" />);
    await act(async () => view.rerender(<Host open={false} exit="css" />));
    expect(document.getElementById('phase')?.textContent).toBe('closed');
  });
});

describe('Hook sanity', () => {
  it('useState-based opener capture survives StrictMode', () => {
    const Host = () => {
      const [open, setOpen] = useState(false);
      useFocusReturn({ open });
      return (
        <button id="t" onClick={() => setOpen((v) => !v)}>
          t
        </button>
      );
    };
    render(
      <React.StrictMode>
        <Host />
      </React.StrictMode>,
    );
    const t = document.getElementById('t') as HTMLElement;
    t.focus();
    act(() => t.click());
    act(() => t.click());
    expect(document.activeElement).toBe(t);
  });
});

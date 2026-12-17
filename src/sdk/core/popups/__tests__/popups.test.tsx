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

// bindLayer, createPresence and createFocusReturn against plain DOM (dom project).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { bindLayer } from '../bindLayer.ts';
import { createFocusReturn } from '../focusReturn.ts';
import { openLayers } from '../layers.ts';
import { createPresence } from '../presence.ts';

const cleanups: (() => void)[] = [];
afterEach(() => {
  cleanups.splice(0).forEach((cleanup) => cleanup());
  document.body.innerHTML = '';
});

const escape = (target: Element, init: KeyboardEventInit = {}) => {
  const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
};
const pointerDown = (target: Element) => {
  const event = new MouseEvent('pointerdown', { bubbles: true, cancelable: true });
  target.dispatchEvent(event);
  return event;
};
const html = (markup: string) => {
  document.body.innerHTML = markup;
  return (selector: string) => document.querySelector<HTMLElement>(selector) as HTMLElement;
};

describe('bindLayer', () => {
  it('sends Escape to the topmost layer only, nesting a layer under the one its trigger sits in', () => {
    const $ = html('<div id="menu"><button id="sub-trigger"></button></div><div id="submenu"></div><button id="page"></button>');
    const onMenu = vi.fn();
    const onSub = vi.fn();
    cleanups.push(bindLayer($('#menu'), { onDismiss: onMenu }));
    cleanups.push(bindLayer($('#submenu'), { onDismiss: onSub, trigger: $('#sub-trigger') }));
    const event = escape($('#submenu'));
    expect(onSub).toHaveBeenCalledWith('escape-key', event);
    expect(onMenu).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(true);
    pointerDown($('#submenu'));
    expect(onMenu).not.toHaveBeenCalled();
    pointerDown($('#page'));
    expect(onSub).toHaveBeenLastCalledWith('outside-press', expect.anything());
    expect(onMenu).toHaveBeenLastCalledWith('outside-press', expect.anything());
  });

  it('treats presses on the trigger as inside, and a modal layer swallows the press and shields the layer beneath', () => {
    const $ = html('<div id="base"></div><button id="trigger"></button><div id="dialog"></div><button id="page"></button>');
    const onBase = vi.fn();
    const onDialog = vi.fn();
    cleanups.push(bindLayer($('#base'), { onDismiss: onBase }));
    cleanups.push(bindLayer($('#dialog'), { onDismiss: onDialog, modal: true, trigger: $('#trigger') }));
    pointerDown($('#trigger'));
    expect(onDialog).not.toHaveBeenCalled();
    const press = pointerDown($('#page'));
    expect(onDialog).toHaveBeenCalledWith('outside-press', press);
    expect(press.defaultPrevented).toBe(true);
    expect(onBase).not.toHaveBeenCalled();
  });

  it('ignores a closing layer, refuses a non-dismissible one with an attempt, and skips IME Escape', () => {
    const $ = html('<div id="a"></div><div id="b"></div>');
    let open = true;
    const onA = vi.fn();
    const onB = vi.fn();
    const attempt = vi.fn();
    cleanups.push(bindLayer($('#a'), { onDismiss: onA, dismissible: () => false, onDismissAttempt: attempt }));
    cleanups.push(bindLayer($('#b'), { onDismiss: onB, active: () => open }));
    expect(openLayers()).toHaveLength(2);
    open = false;
    expect(openLayers()).toHaveLength(1);
    escape($('#b'), { isComposing: true });
    expect(attempt).not.toHaveBeenCalled();
    const event = escape($('#b'));
    expect(onB).not.toHaveBeenCalled();
    expect(onA).not.toHaveBeenCalled();
    expect(attempt).toHaveBeenCalledWith('escape-key', event);
    expect(event.defaultPrevented).toBe(true);
  });

  it('leaves Escape to a foreign modal above it and to content marked data-sdk-own-escape', () => {
    const $ = html('<div id="layer"><input id="search" data-sdk-own-escape /></div><div role="dialog" aria-modal="true"><button id="in-dialog"></button></div>');
    const onDismiss = vi.fn();
    cleanups.push(bindLayer($('#layer'), { onDismiss }));
    escape($('#in-dialog'));
    escape($('#search'));
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it('closes on focus moving out when asked', () => {
    const $ = html('<div id="pop"><button id="inside"></button></div><button id="outside"></button>');
    const onDismiss = vi.fn();
    cleanups.push(bindLayer($('#pop'), { onDismiss, closeOnFocusOut: true }));
    $('#inside').focus();
    expect(onDismiss).not.toHaveBeenCalled();
    $('#outside').focus();
    expect(onDismiss).toHaveBeenCalledWith('focus-out', expect.anything());
  });
});

describe('createPresence', () => {
  it('closes at once with no element to animate, and announces each phase', () => {
    const phases: string[] = [];
    const presence = createPresence({ open: true });
    presence.subscribe((phase) => phases.push(phase));
    presence.set(false);
    expect(phases).toEqual(['closing', 'closed']);
    expect(presence.mounted()).toBe(false);
  });

  it('holds closing for a frame while it reads the element animations, and reopening cancels the exit', async () => {
    document.body.innerHTML = '<div id="pop"></div>';
    const presence = createPresence({ open: true });
    presence.bind(document.getElementById('pop') as HTMLElement);
    presence.set(false);
    expect(presence.phase()).toBe('closing');
    presence.set(true);
    expect(presence.phase()).toBe('open');
    presence.set(false);
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(presence.phase()).toBe('closed');
  });

  it('waits for done() with an external exit, up to the timeout', async () => {
    const presence = createPresence({ open: true, exit: 'external', timeout: 30 });
    presence.set(false);
    expect(presence.phase()).toBe('closing');
    presence.done();
    expect(presence.phase()).toBe('closed');
    presence.set(true);
    presence.set(false);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(presence.phase()).toBe('closed');
  });

  it('skips the closing phase under reduced motion', () => {
    const presence = createPresence({ open: true, exit: 'external', feedback: { reducedMotion: () => true } });
    presence.set(false);
    expect(presence.phase()).toBe('closed');
  });
});

describe('createFocusReturn', () => {
  it('returns focus to the trigger when focus is inside the closing layer', () => {
    const $ = html('<button id="trigger"></button><div id="layer"><button id="item"></button></div>');
    const focusReturn = createFocusReturn();
    focusReturn.capture($('#trigger'));
    $('#item').focus();
    expect(focusReturn.restore({ within: $('#layer') })).toBe(true);
    expect(document.activeElement).toBe($('#trigger'));
  });

  it('finds a re-rendered trigger by id, then by data-sdk-return, then the fallback, then a focusable ancestor', () => {
    const focusReturn = createFocusReturn();
    let $ = html('<button id="t1"></button>');
    focusReturn.capture($('#t1'));
    $ = html('<button id="t1"></button>');
    focusReturn.restore();
    expect(document.activeElement).toBe($('#t1'));

    $ = html('<button data-sdk-return="row-7"></button>');
    focusReturn.capture($('[data-sdk-return]'));
    $ = html('<button data-sdk-return="row-7" id="again"></button>');
    focusReturn.restore();
    expect(document.activeElement).toBe($('#again'));

    $ = html('<div id="row" tabindex="-1"><button id="gone"></button></div><button id="fallback"></button>');
    focusReturn.capture($('#gone'));
    $('#gone').remove();
    focusReturn.restore({ fallback: () => $('#fallback') });
    expect(document.activeElement).toBe($('#fallback'));

    const inRow = document.createElement('button');
    $('#row').append(inRow);
    focusReturn.capture(inRow);
    inRow.remove();
    focusReturn.restore();
    expect(document.activeElement).toBe($('#row'));
  });

  it('leaves focus that moved somewhere else on purpose', () => {
    const $ = html('<button id="trigger"></button><div id="layer"></div><input id="field" />');
    const focusReturn = createFocusReturn();
    focusReturn.capture($('#trigger'));
    $('#field').focus();
    expect(focusReturn.restore({ within: $('#layer') })).toBe(false);
    expect(document.activeElement).toBe($('#field'));
  });
});

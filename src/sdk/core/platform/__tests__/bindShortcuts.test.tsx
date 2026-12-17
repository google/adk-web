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

// bindShortcuts and createShortcutSequence on a real jsdom page: guards, sequences, capture, frames and cleanup.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ACC_SHORTCUTS, ACC_SHORTCUT_SKIP, bindShortcuts, createShortcutSequence, isAltGraphPress, isTypingTarget, matchesShortcut, setShortcutPlatform } from '../shortcuts.ts';

const cleanups: (() => void)[] = [];
const bind = (...args: Parameters<typeof bindShortcuts>) => {
  const stop = bindShortcuts(...args);
  cleanups.push(stop);
  return stop;
};

function key(target: EventTarget, name: string, init: KeyboardEventInit & { keyCode?: number } = {}) {
  const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, composed: true, ...init });
  if (init.keyCode !== undefined) Object.defineProperty(event, 'keyCode', { value: init.keyCode });
  target.dispatchEvent(event);
  return event;
}

beforeEach(() => setShortcutPlatform('apple'));
afterEach(() => {
  cleanups.splice(0).forEach((stop) => stop());
  setShortcutPlatform();
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('bindShortcuts', () => {
  it('runs the first matching entry once and marks the key handled', () => {
    const first = vi.fn();
    const second = vi.fn();
    bind(window, [
      { keys: 'mod+k', run: first },
      { keys: 'mod+k', run: second },
    ]);
    const event = key(document.body, 'k', { metaKey: true });
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(true);
  });

  it('keeps plain and Option shortcuts out of text fields, and lets Command shortcuts through', () => {
    const plain = vi.fn();
    const option = vi.fn();
    const command = vi.fn();
    bind(window, [
      { keys: 'j', run: plain },
      { keys: 'alt+l', run: option },
      { keys: 'mod+k', run: command },
    ]);
    const input = document.createElement('input');
    const editor = document.createElement('div');
    editor.setAttribute('contenteditable', 'true');
    const inner = document.createElement('span');
    editor.append(inner);
    const checkbox = Object.assign(document.createElement('input'), { type: 'checkbox' });
    document.body.append(input, editor, checkbox);
    key(input, 'j');
    // Option+L types @ on a German Mac: a field keeps it (ACC's clear-storage guard).
    key(input, '@', { code: 'KeyL', altKey: true });
    key(inner, 'j');
    key(input, 'k', { metaKey: true });
    expect(plain).not.toHaveBeenCalled();
    expect(option).not.toHaveBeenCalled();
    expect(command).toHaveBeenCalledTimes(1);
    key(checkbox, 'j');
    expect(plain).toHaveBeenCalledTimes(1);
  });

  it('runs in a field when allowInInput is set', () => {
    const run = vi.fn();
    bind(window, [{ keys: 'escape', run, allowInInput: true }]);
    const input = document.createElement('textarea');
    document.body.append(input);
    key(input, 'Escape');
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('ignores a held key unless repeat is set', () => {
    const once = vi.fn();
    const held = vi.fn();
    bind(window, [
      { keys: 'j', run: once },
      { keys: 'k', run: held, repeat: true },
    ]);
    key(document.body, 'j', { repeat: true });
    key(document.body, 'k', { repeat: true });
    expect(once).not.toHaveBeenCalled();
    expect(held).toHaveBeenCalledTimes(1);
  });

  it('ignores a key an input method is composing (IME)', () => {
    const run = vi.fn();
    bind(window, [{ keys: 'enter', run }]);
    key(document.body, 'Enter', { isComposing: true });
    key(document.body, 'Process', { keyCode: 229 });
    expect(run).not.toHaveBeenCalled();
  });

  it('skips a key another handler already handled, unless ignorePrevented', () => {
    const run = vi.fn();
    const first = (event: KeyboardEvent) => event.preventDefault();
    document.body.addEventListener('keydown', first);
    bind(window, [{ keys: 'j', run }]);
    key(document.body, 'j');
    expect(run).not.toHaveBeenCalled();
    bind(window, [{ keys: 'j', run }], { ignorePrevented: true });
    key(document.body, 'j');
    expect(run).toHaveBeenCalledTimes(1);
    document.body.removeEventListener('keydown', first);
  });

  it('applies ACC guards: skipInside for controls with their own keys, skipWhilePresent for an open dialog or menu', () => {
    const step = vi.fn();
    const next = vi.fn();
    bind(window, [
      { keys: ACC_SHORTCUTS.stepNext, run: step, skipInside: ACC_SHORTCUT_SKIP.ownKeys },
      { keys: ACC_SHORTCUTS.nextTrace, run: next, skipWhilePresent: ACC_SHORTCUT_SKIP.dialogOrMenu },
    ]);
    const slider = document.createElement('div');
    slider.setAttribute('role', 'slider');
    slider.tabIndex = 0;
    document.body.append(slider);
    key(slider, 'ArrowRight');
    key(document.body, 'ArrowRight', { shiftKey: true });
    expect(step).toHaveBeenCalledTimes(1);
    const menu = document.createElement('div');
    menu.setAttribute('role', 'menu');
    document.body.append(menu);
    key(document.body, 'j');
    expect(next).not.toHaveBeenCalled();
    menu.remove();
    key(document.body, 'J', { shiftKey: true });
    expect(next).toHaveBeenCalledTimes(1);
  });

  it('checks when on every press', () => {
    let on = false;
    const run = vi.fn();
    bind(window, [{ keys: 'e', run, when: () => on }]);
    key(document.body, 'e');
    on = true;
    key(document.body, 'e');
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('runs before a focused toolbar consumes an arrow key when capture is set', () => {
    const toolbar = document.createElement('div');
    toolbar.setAttribute('role', 'toolbar');
    const button = document.createElement('button');
    toolbar.append(button);
    document.body.append(toolbar);
    toolbar.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowRight') {
        event.preventDefault();
        event.stopPropagation();
      }
    });
    const bubbling = vi.fn();
    const capturing = vi.fn();
    bind(window, [{ keys: 'right', run: bubbling }]);
    bind(window, [{ keys: 'right', run: capturing, preventDefault: false }], { capture: true });
    key(button, 'ArrowRight');
    expect(capturing).toHaveBeenCalledTimes(1);
    expect(bubbling).not.toHaveBeenCalled();
  });

  it('runs a two-key sequence ("g i") and times out after one second', () => {
    vi.useFakeTimers();
    const run = vi.fn();
    bind(window, [{ keys: 'g i', run }]);
    key(document.body, 'g');
    key(document.body, 'i');
    expect(run).toHaveBeenCalledTimes(1);
    key(document.body, 'g');
    vi.advanceTimersByTime(1001);
    key(document.body, 'i');
    expect(run).toHaveBeenCalledTimes(1);
    key(document.body, 'g');
    vi.advanceTimersByTime(900);
    key(document.body, 'i');
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('binds to a frame window, so a frame keeps its own shortcuts', () => {
    const frame = document.createElement('iframe');
    document.body.append(frame);
    const inner = frame.contentWindow!;
    const outer = vi.fn();
    const own = vi.fn();
    bind(window, [{ keys: 'j', run: outer }]);
    bind(inner, [{ keys: 'j', run: own }]);
    const event = new (inner as Window & typeof globalThis).KeyboardEvent('keydown', { key: 'j', bubbles: true, cancelable: true });
    inner.document.body.dispatchEvent(event);
    expect(own).toHaveBeenCalledTimes(1);
    expect(outer).not.toHaveBeenCalled();
  });

  it('leaves no listener or timer after cleanup', () => {
    vi.useFakeTimers();
    const add = vi.spyOn(window, 'addEventListener');
    const remove = vi.spyOn(window, 'removeEventListener');
    const run = vi.fn();
    const stop = bindShortcuts(window, [{ keys: 'g i', run }]);
    key(document.body, 'g');
    expect(vi.getTimerCount()).toBe(1);
    stop();
    expect(vi.getTimerCount()).toBe(0);
    expect(add.mock.calls.filter(([type]) => type === 'keydown')).toHaveLength(1);
    expect(remove.mock.calls.filter(([type]) => type === 'keydown')).toHaveLength(1);
    key(document.body, 'i');
    expect(run).not.toHaveBeenCalled();
  });
});

describe('createShortcutSequence', () => {
  it('reports partial, match and miss; a breaking key may start it again ("g g i")', () => {
    const sequence = createShortcutSequence('g i', { apple: false });
    const ev = (name: string) => new KeyboardEvent('keydown', { key: name });
    expect(sequence.keydown(ev('g'))).toBe('partial');
    expect(sequence.pending()).toBe(true);
    expect(sequence.keydown(ev('g'))).toBe('partial');
    expect(sequence.keydown(ev('i'))).toBe('match');
    expect(sequence.pending()).toBe(false);
    expect(sequence.keydown(ev('x'))).toBe('miss');
    sequence.destroy();
  });

  it('lets a bare modifier and a composing key pass without breaking the sequence', () => {
    const sequence = createShortcutSequence('g shift+?', { apple: false });
    expect(sequence.keydown(new KeyboardEvent('keydown', { key: 'g' }))).toBe('partial');
    expect(sequence.keydown(new KeyboardEvent('keydown', { key: 'Shift', shiftKey: true }))).toBeUndefined();
    expect(sequence.keydown(new KeyboardEvent('keydown', { key: 'a', isComposing: true }))).toBeUndefined();
    expect(sequence.keydown(new KeyboardEvent('keydown', { key: '?', shiftKey: true }))).toBe('match');
    sequence.destroy();
  });

  it('takes its own timeout', () => {
    vi.useFakeTimers();
    const sequence = createShortcutSequence('g i', { timeout: 300, apple: false });
    sequence.keydown(new KeyboardEvent('keydown', { key: 'g' }));
    vi.advanceTimersByTime(301);
    expect(sequence.pending()).toBe(false);
    sequence.destroy();
  });
});

describe('isTypingTarget', () => {
  it('knows fields, selects and editable content, inside shadow roots too', () => {
    const host = document.createElement('div');
    document.body.append(host);
    const root = host.attachShadow({ mode: 'open' });
    const field = document.createElement('input');
    root.append(field);
    field.focus();
    expect(isTypingTarget(host)).toBe(true);
    expect(isTypingTarget(document.createElement('select'))).toBe(true);
    expect(isTypingTarget(Object.assign(document.createElement('input'), { type: 'range' }))).toBe(false);
    expect(isTypingTarget(document.createElement('button'))).toBe(false);
    expect(isTypingTarget(null)).toBe(false);
  });
});

describe('bindShortcuts, review wave 1 (B1, m9)', () => {
  it('B1: AltGr typing in a field never runs a Ctrl+Alt shortcut (AltGr+L types ł on a Polish layout)', () => {
    setShortcutPlatform('other');
    document.body.innerHTML = '<input id="field" />';
    const field = document.getElementById('field') as HTMLInputElement;
    field.focus();
    const clear = vi.fn();
    const euro = vi.fn();
    bind(window, [
      { keys: ACC_SHORTCUTS.clearStorage, run: clear },
      { keys: 'ctrl+alt+e', run: euro },
    ]);
    const l = key(field, 'ł', { code: 'KeyL', ctrlKey: true, altKey: true });
    const e = key(field, '€', { code: 'KeyE', ctrlKey: true, altKey: true });
    expect(clear).not.toHaveBeenCalled();
    expect(euro).not.toHaveBeenCalled();
    expect(l.defaultPrevented).toBe(false);
    expect(e.defaultPrevented).toBe(false);
    // A Ctrl+Alt chord whose layout reports the plain letter stays out of a field too, as ACC's handler did.
    key(field, 'l', { code: 'KeyL', ctrlKey: true, altKey: true });
    expect(clear).not.toHaveBeenCalled();
  });

  it('B1: AltGr characters never match a letter shortcut by physical key, in a field or not', () => {
    setShortcutPlatform('other');
    expect(matchesShortcut(new KeyboardEvent('keydown', { key: 'ł', code: 'KeyL', ctrlKey: true, altKey: true }), 'ctrl+alt+l')).toBe(false);
    expect(isAltGraphPress(new KeyboardEvent('keydown', { key: 'ł', code: 'KeyL', ctrlKey: true, altKey: true }))).toBe(true);
    // The real chord on a US layout reports the letter itself and still matches outside fields.
    expect(matchesShortcut(new KeyboardEvent('keydown', { key: 'l', code: 'KeyL', ctrlKey: true, altKey: true }), 'ctrl+alt+l')).toBe(true);
    const clear = vi.fn();
    bind(window, [{ keys: ACC_SHORTCUTS.clearStorage, run: clear }]);
    key(document.body, 'ł', { code: 'KeyL', ctrlKey: true, altKey: true });
    expect(clear).not.toHaveBeenCalled();
    key(document.body, 'l', { code: 'KeyL', ctrlKey: true, altKey: true });
    expect(clear).toHaveBeenCalledTimes(1);
    // Apple's Option+L still matches by physical key (the debug toggles), since Option never means AltGr there.
    setShortcutPlatform('apple');
    expect(matchesShortcut(new KeyboardEvent('keydown', { key: '¬', code: 'KeyL', altKey: true }), 'alt+l')).toBe(true);
  });

  it('B1: Command and Control shortcuts still run in a field', () => {
    setShortcutPlatform('other');
    document.body.innerHTML = '<input id="field" />';
    const field = document.getElementById('field') as HTMLInputElement;
    const run = vi.fn();
    bind(window, [{ keys: ACC_SHORTCUTS.commandBar, run }]);
    key(field, 'k', { code: 'KeyK', ctrlKey: true });
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('m9: every sequence hears every press, so an earlier match never leaves a later sequence stale', () => {
    const first = vi.fn();
    const sequence = vi.fn();
    bind(window, [
      { keys: 'x', run: first },
      { keys: 'g i', run: sequence },
    ]);
    key(document.body, 'g');
    key(document.body, 'x'); // the "x" entry wins; before the fix "g i" never heard it and stayed at its second step
    key(document.body, 'i');
    expect(first).toHaveBeenCalledTimes(1);
    expect(sequence).not.toHaveBeenCalled();
  });

  it('m9: a sequence keeps counting while its entry is skipped, so it never resumes from an older press', () => {
    let enabled = true;
    const run = vi.fn();
    bind(window, [{ keys: 'g i', run, when: () => enabled }]);
    key(document.body, 'g');
    enabled = false;
    key(document.body, 'x'); // breaks it while the entry is off
    enabled = true;
    key(document.body, 'i'); // before the fix the "x" was never heard, "g" was still pending and this matched
    expect(run).not.toHaveBeenCalled();
    key(document.body, 'g');
    key(document.body, 'i');
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('m9: a key typed into a field starts a page sequence over', () => {
    document.body.innerHTML = '<input id="field" />';
    const field = document.getElementById('field') as HTMLInputElement;
    const run = vi.fn();
    bind(window, [{ keys: 'g i', run }]);
    key(document.body, 'g');
    key(field, 'x');
    key(document.body, 'i');
    expect(run).not.toHaveBeenCalled();
  });
});

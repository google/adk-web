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

// Shortcut text: parsing, aria-keyshortcuts, hints, and matching key presses on several keyboard layouts (pure).
import { afterEach, describe, expect, it } from 'vitest';
import {
  ACC_SHORTCUTS,
  ariaKeyshortcuts,
  formatShortcut,
  isApplePlatform,
  matchesShortcut,
  parseShortcut,
  setShortcutPlatform,
} from '../shortcuts.ts';

type Init = Partial<Pick<KeyboardEvent, 'key' | 'code' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'isComposing' | 'keyCode'>>;
/** A key press as a plain object: the matcher reads only these fields. */
const press = (init: Init) =>
  ({ metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, isComposing: false, code: '', ...init }) as unknown as KeyboardEvent;

const LTR = (text: string) => `\u2066${text}\u2069`;

afterEach(() => setShortcutPlatform());

describe('ariaKeyshortcuts', () => {
  it('maps mod to Meta on Apple and Control elsewhere', () => {
    expect(ariaKeyshortcuts('mod+shift+n', true)).toBe('Shift+Meta+N');
    expect(ariaKeyshortcuts('mod+shift+n', false)).toBe('Control+Shift+N');
  });

  it('normalizes aliases and orders modifiers first (Control, Alt, Shift, Meta)', () => {
    expect(ariaKeyshortcuts('shift+cmd+up', true)).toBe('Shift+Meta+ArrowUp');
    expect(ariaKeyshortcuts('option+pgdn', true)).toBe('Alt+PageDown');
    expect(ariaKeyshortcuts('esc', false)).toBe('Escape');
    expect(ariaKeyshortcuts('ctrl+f5', false)).toBe('Control+F5');
  });

  it('writes the plus key as Plus and the space bar as Space, since ARIA splits on both', () => {
    expect(ariaKeyshortcuts('mod++', true)).toBe('Meta+Plus');
    expect(ariaKeyshortcuts('ctrl+plus', false)).toBe('Control+Plus');
    expect(ariaKeyshortcuts('shift+space', false)).toBe('Shift+Space');
  });

  it('joins alternatives with a space and leaves out a sequence, which aria-keyshortcuts cannot express', () => {
    expect(ariaKeyshortcuts(['meta+k', 'ctrl+k'], true)).toBe('Meta+K Control+K');
    expect(ariaKeyshortcuts('g i', false)).toBe('');
    expect(ariaKeyshortcuts(['g i', 'mod+i'], false)).toBe('Control+I');
  });

  it('uppercases single letters and keeps punctuation', () => {
    expect(ariaKeyshortcuts('shift+?', false)).toBe('Shift+?');
    expect(ariaKeyshortcuts('j', false)).toBe('J');
  });
});

describe('formatShortcut', () => {
  it('shows Apple glyphs on Apple and Ctrl+ names elsewhere, in a left-to-right isolate for RTL pages', () => {
    expect(formatShortcut('mod+k', true)).toBe(LTR('⌘K'));
    expect(formatShortcut('mod+k', false)).toBe(LTR('Ctrl+K'));
    expect(formatShortcut('mod+shift+alt+n', true)).toBe(LTR('⌥⇧⌘N'));
    expect(formatShortcut('escape', false)).toBe(LTR('Esc'));
  });

  it('gives a + and a ? shortcut the right glyphs in the hint', () => {
    expect(formatShortcut('mod++', true)).toBe(LTR('⌘+'));
    expect(formatShortcut('mod++', false)).toBe(LTR('Ctrl++'));
    expect(formatShortcut('?', true)).toBe(LTR('?'));
    expect(formatShortcut('shift+?', false)).toBe(LTR('Shift+?'));
  });

  it('formats a sequence through the copy file, and an empty shortcut as an empty hint', () => {
    expect(formatShortcut('g i', false)).toBe(LTR('G then I'));
    expect(formatShortcut('', true)).toBe('');
    expect(formatShortcut('   ', false)).toBe('');
  });

  it('takes messages to translate key names and the sequence joiner', () => {
    const hint = formatShortcut('mod+k g', { apple: false, messages: { keyName: (key) => (key === 'Control' ? 'Strg' : key), sequence: (steps) => steps.join(', dann ') } });
    expect(hint).toBe(LTR('Strg+K, dann G'));
  });

  it('defaults to the detected platform, which a test can pin', () => {
    setShortcutPlatform('apple');
    expect(isApplePlatform()).toBe(true);
    expect(formatShortcut('mod+k')).toBe(LTR('⌘K'));
    setShortcutPlatform('other');
    expect(formatShortcut('mod+k')).toBe(LTR('Ctrl+K'));
  });
});

describe('matchesShortcut', () => {
  it('matches mod per platform, with exact modifiers', () => {
    expect(matchesShortcut(press({ key: 'k', metaKey: true }), 'mod+k', true)).toBe(true);
    expect(matchesShortcut(press({ key: 'k', ctrlKey: true }), 'mod+k', true)).toBe(false);
    expect(matchesShortcut(press({ key: 'k', ctrlKey: true }), 'mod+k', false)).toBe(true);
    expect(matchesShortcut(press({ key: 'K', metaKey: true, shiftKey: true }), 'mod+k', true)).toBe(false);
    expect(matchesShortcut(press({ key: 'k', metaKey: true, altKey: true }), 'mod+k', true)).toBe(false);
  });

  it('matches a letter by physical key when the layout types another character (Option+N, Cyrillic)', () => {
    expect(matchesShortcut(press({ key: '˜', code: 'KeyN', altKey: true }), 'alt+n', true)).toBe(true);
    expect(matchesShortcut(press({ key: 'л', code: 'KeyK', ctrlKey: true }), 'mod+k', false)).toBe(true);
    // A Latin letter that isn't this key is another key on this layout (AZERTY's A sits on the Q key).
    expect(matchesShortcut(press({ key: 'a', code: 'KeyQ', ctrlKey: true }), 'mod+q', false)).toBe(false);
    // ACC's Option+A: å on a Mac still toggles.
    expect(ACC_SHORTCUTS.assistOverlay.some((keys) => matchesShortcut(press({ key: 'å', code: 'KeyA', altKey: true }), keys, true))).toBe(true);
  });

  it('matches a digit by physical key on AZERTY, where the digit row types symbols', () => {
    expect(matchesShortcut(press({ key: '&', code: 'Digit1', ctrlKey: true }), 'mod+1', false)).toBe(true);
  });

  it('matches + and ? on US, German and French layouts, whatever Shift the layout needs', () => {
    // US: ? is Shift+/, + is Shift+=. German: ? is Shift+ß, + has its own key. French: ? is Shift+, and + is Shift+=.
    const question = [press({ key: '?', code: 'Slash', shiftKey: true }), press({ key: '?', code: 'Minus', shiftKey: true }), press({ key: '?', code: 'KeyM', shiftKey: true })];
    for (const event of question) expect(matchesShortcut(event, '?', false)).toBe(true);
    const plus = [press({ key: '+', code: 'Equal', shiftKey: true, metaKey: true }), press({ key: '+', code: 'BracketRight', metaKey: true }), press({ key: '+', code: 'Equal', shiftKey: true, metaKey: true })];
    for (const event of plus) expect(matchesShortcut(event, 'mod++', true)).toBe(true);
    expect(matchesShortcut(press({ key: '+', code: 'NumpadAdd', metaKey: true }), 'mod+plus', true)).toBe(true);
  });

  it('compares Shift for punctuation only when the shortcut writes it', () => {
    expect(matchesShortcut(press({ key: '?', shiftKey: true }), 'shift+?', false)).toBe(true);
    expect(matchesShortcut(press({ key: '?', shiftKey: false }), 'shift+?', false)).toBe(false);
    expect(matchesShortcut(press({ key: '/', shiftKey: false }), '?', false)).toBe(false);
  });

  it('matches Space and named keys case-insensitively', () => {
    expect(matchesShortcut(press({ key: ' ' }), 'space', false)).toBe(true);
    expect(matchesShortcut(press({ key: 'ArrowRight', shiftKey: true }), 'shift+right', false)).toBe(true);
    expect(matchesShortcut(press({ key: 'Escape' }), 'esc', false)).toBe(true);
  });

  it('ignores a keydown with no key (Chrome autofill) and a key an input method is composing', () => {
    expect(matchesShortcut({ type: 'keydown' } as unknown as KeyboardEvent, 'mod+k', true)).toBe(false);
    expect(matchesShortcut(press({ key: 'k', metaKey: true, isComposing: true }), 'mod+k', true)).toBe(false);
    expect(matchesShortcut(press({ key: 'Process', keyCode: 229 }), 'enter', true)).toBe(false);
  });

  it('never matches a sequence against a single press', () => {
    expect(matchesShortcut(press({ key: 'g' }), 'g i', false)).toBe(false);
  });

  it('parses each shortcut once per platform', () => {
    expect(parseShortcut('mod+shift+p', true)).toBe(parseShortcut('mod+shift+p', true));
    expect(parseShortcut('mod+shift+p', true)).not.toBe(parseShortcut('mod+shift+p', false));
    expect(parseShortcut('g i', false).map((step) => step.key)).toEqual(['G', 'I']);
  });
});

describe('ACC shortcuts table', () => {
  it('keeps ACC exact modifiers: the command bar takes Command or Control on any platform', () => {
    const ran = (event: KeyboardEvent, keys: readonly string[], apple: boolean) => keys.some((k) => matchesShortcut(event, k, apple));
    expect(ran(press({ key: 'k', ctrlKey: true }), ACC_SHORTCUTS.commandBar, true)).toBe(true);
    expect(ran(press({ key: 'k', metaKey: true }), ACC_SHORTCUTS.commandBar, false)).toBe(true);
    expect(ran(press({ key: 'k', metaKey: true, shiftKey: true }), ACC_SHORTCUTS.commandBar, true)).toBe(false);
    expect(ran(press({ key: 'O', code: 'KeyO', metaKey: true, shiftKey: true }), ACC_SHORTCUTS.newChat, true)).toBe(true);
    expect(ran(press({ key: '¬', code: 'KeyL', altKey: true, ctrlKey: true }), ACC_SHORTCUTS.clearStorage, true)).toBe(true);
    expect(ran(press({ key: 'J', shiftKey: true }), ACC_SHORTCUTS.nextTrace, false)).toBe(true);
    expect(ran(press({ key: 'J', shiftKey: true }), ACC_SHORTCUTS.nextCase, false)).toBe(false);
    expect(ran(press({ key: 'E', shiftKey: true }), ACC_SHORTCUTS.previousProblem, false)).toBe(true);
  });
});

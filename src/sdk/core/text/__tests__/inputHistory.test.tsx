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

// createInputHistory on real jsdom fields, and the useInputHistory hook.
import React, { StrictMode, useState } from 'react';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createInputHistory, type InputHistoryDetails, type InputHistoryOptions } from '../inputHistory.ts';
import { handleEnterKey } from '../enterKey.ts';
import { useInputHistory } from '../../../react/useInputHistory.ts';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
  localStorage.clear();
});

function field(tag?: 'input', type?: string): HTMLInputElement;
function field(tag: 'textarea'): HTMLTextAreaElement;
function field(tag: 'input' | 'textarea' = 'input', type = 'text'): HTMLInputElement | HTMLTextAreaElement {
  const el = document.createElement(tag);
  if (el instanceof HTMLInputElement) el.type = type;
  document.body.append(el);
  el.focus();
  return el;
}

/** A field whose value the history writes directly, as a vanilla caller does. */
function setup(el: HTMLInputElement | HTMLTextAreaElement, options: Partial<InputHistoryOptions<string>> = {}) {
  const writes: InputHistoryDetails[] = [];
  const history = createInputHistory<string>({
    read: () => el.value,
    write: (value, details) => {
      writes.push(details);
      el.value = value;
    },
    ...options,
  });
  return { history, writes };
}

function key(el: Element, name: string, init: KeyboardEventInit & { keyCode?: number } = {}) {
  const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...init });
  if (init.keyCode !== undefined) Object.defineProperty(event, 'keyCode', { value: init.keyCode });
  el.dispatchEvent(event);
  return event;
}

const ENTRIES = ['first', 'second', 'third'];
// Test-only names for fields, kept out of JSX literals.
const NAMES = { message: 'Message', controlled: 'Controlled', guarded: 'Guarded', synced: 'Synced' } as const;

describe('createInputHistory in an input', () => {
  it('ArrowUp steps back, ArrowDown forward, and past the newest brings back the draft', () => {
    const el = field();
    const { history } = setup(el, { entries: () => ENTRIES });
    el.addEventListener('keydown', (event) => history.keydown(event as KeyboardEvent));
    el.value = 'draft';
    key(el, 'ArrowUp');
    expect(el.value).toBe('third');
    key(el, 'ArrowUp');
    key(el, 'ArrowUp');
    expect(el.value).toBe('first');
    const stuck = key(el, 'ArrowUp');
    expect(el.value).toBe('first');
    expect(stuck.defaultPrevented).toBe(false);
    key(el, 'ArrowDown');
    expect(el.value).toBe('second');
    key(el, 'ArrowDown');
    key(el, 'ArrowDown');
    expect(el.value).toBe('draft');
    expect(key(el, 'ArrowDown').defaultPrevented).toBe(false);
  });

  it('puts the caret at the end of the recalled value', async () => {
    const el = field();
    const { history } = setup(el, { entries: () => ['a long earlier entry'] });
    el.addEventListener('keydown', (event) => history.keydown(event as KeyboardEvent));
    key(el, 'ArrowUp');
    await Promise.resolve();
    expect(el.selectionStart).toBe(el.value.length);
    expect(el.selectionEnd).toBe(el.value.length);
  });

  it('keeps edits to a recalled value while browsing, also when an entry arrives (review wave 2 xfamily XG-10)', () => {
    const el = field();
    let entries = [...ENTRIES];
    const { history } = setup(el, { entries: () => entries });
    el.addEventListener('keydown', (event) => history.keydown(event as KeyboardEvent));
    key(el, 'ArrowUp');
    el.value = 'third, edited';
    key(el, 'ArrowUp');
    key(el, 'ArrowDown');
    expect(el.value).toBe('third, edited');
    // An entry that arrives keeps the place: the edited entry stays shown, the new one is one step down.
    entries = [...ENTRIES, 'fourth'];
    key(el, 'ArrowDown');
    expect(el.value).toBe('fourth');
    key(el, 'ArrowUp');
    expect(el.value).toBe('third, edited');
  });

  it('notices entries added to the same array', () => {
    const el = field();
    const entries = ['one'];
    const { history } = setup(el, { entries: () => entries });
    el.addEventListener('keydown', (event) => history.keydown(event as KeyboardEvent));
    entries.push('two');
    key(el, 'ArrowUp');
    expect(el.value).toBe('two');
  });

  it('with keyOf, entries rebuilt from the same messages keep their place and edits, and a new one does not move it', () => {
    const el = field();
    type Message = { id: string; text: string };
    let messages: Message[] = [
      { id: 'a', text: 'alpha' },
      { id: 'b', text: 'beta' },
    ];
    const history = createInputHistory<string>({
      entries: () => messages.map((message) => `${message.id}:${message.text}`),
      keyOf: (entry) => entry.split(':')[0] ?? entry,
      read: () => el.value,
      write: (value) => {
        el.value = value;
      },
    });
    el.addEventListener('keydown', (event) => history.keydown(event as KeyboardEvent));
    key(el, 'ArrowUp');
    key(el, 'ArrowUp');
    expect(el.value).toBe('a:alpha');
    el.value = 'a:alpha, edited';
    key(el, 'ArrowDown');
    messages = [{ id: 'z', text: 'zeta' }, ...messages.map((message) => ({ ...message }))];
    key(el, 'ArrowUp');
    expect(el.value).toBe('a:alpha, edited');
    expect(history.position()).toEqual({ index: 1, count: 3, draft: false });
  });

  it('a canceled write keeps the value and leaves the key to the browser', () => {
    const el = field();
    const history = createInputHistory<string>({
      entries: () => ENTRIES,
      read: () => el.value,
      write: (_value, details) => details.cancel(),
    });
    el.value = 'mine';
    const event = key(el, 'ArrowUp');
    expect(history.keydown(event)).toBe(false);
    expect(el.value).toBe('mine');
    const refused = createInputHistory<string>({ entries: () => ENTRIES, read: () => el.value, write: () => false });
    expect(refused.keydown(key(el, 'ArrowUp'))).toBe(false);
    expect(refused.position().draft).toBe(true);
  });

  it('leaves the keys alone with a modifier, while read-only or disabled, with a popup open, or on a number, email or password field', () => {
    const cases: [HTMLInputElement, KeyboardEventInit][] = [];
    const plain = field();
    cases.push([plain, { shiftKey: true }], [plain, { altKey: true }], [plain, { metaKey: true }], [plain, { ctrlKey: true }]);
    const readOnly = field();
    readOnly.readOnly = true;
    const disabled = field();
    disabled.disabled = true;
    const expanded = field();
    expanded.setAttribute('aria-expanded', 'true');
    const marked = field();
    marked.setAttribute('data-open', '');
    cases.push([readOnly, {}], [disabled, {}], [expanded, {}], [marked, {}], [field('input', 'number'), {}]);
    cases.push([field('input', 'email'), {}], [field('input', 'password'), {}]);
    for (const [el, init] of cases) {
      const { history } = setup(el, { entries: () => ENTRIES });
      el.focus();
      expect(history.keydown(key(el, 'ArrowUp', init)), el.outerHTML).toBe(false);
      expect(el.value).not.toBe('third');
    }
  });

  it('ignores ArrowUp while an input method composes (isComposing, or key code 229 in Safari)', () => {
    const el = field();
    const { history } = setup(el, { entries: () => ENTRIES });
    expect(history.keydown(key(el, 'ArrowUp', { isComposing: true }))).toBe(false);
    expect(history.keydown(key(el, 'ArrowUp', { keyCode: 229 }))).toBe(false);
    expect(el.value).toBe('');
  });

  it('leaves a key another handler already prevented', () => {
    const el = field();
    const { history } = setup(el, { entries: () => ENTRIES });
    el.addEventListener('keydown', (event) => event.preventDefault(), { capture: true });
    expect(history.keydown(key(el, 'ArrowUp'))).toBe(false);
  });

  it('reads ArrowUp the same in a right-to-left field', () => {
    const el = field();
    el.dir = 'rtl';
    const { history } = setup(el, { entries: () => ['سلام'] });
    expect(history.keydown(key(el, 'ArrowUp'))).toBe(true);
    expect(el.value).toBe('سلام');
  });

  it('does nothing without entries', () => {
    const el = field();
    const { history } = setup(el, { entries: () => undefined });
    expect(history.keydown(key(el, 'ArrowUp'))).toBe(false);
  });

  it('hands write the details: reason, source, direction, index, count and draft', () => {
    const el = field();
    const { history, writes } = setup(el, { entries: () => ENTRIES });
    history.keydown(key(el, 'ArrowUp'));
    history.step('down');
    expect(writes[0]).toMatchObject({ reason: 'input-history', source: 'keyboard', direction: 'up', index: 2, count: 3, draft: false });
    expect(writes[1]).toMatchObject({ reason: 'input-history', source: 'programmatic', direction: 'down', index: 3, draft: true });
  });
});

describe('createInputHistory in a textarea', () => {
  it('reaches the entries only from the first line going up and the last going down', () => {
    const el = field('textarea');
    const { history } = setup(el, { entries: () => ENTRIES });
    el.value = 'line one\nline two';
    el.setSelectionRange(12, 12);
    expect(history.keydown(key(el, 'ArrowUp'))).toBe(false);
    expect(history.keydown(key(el, 'ArrowDown'))).toBe(false);
    el.setSelectionRange(3, 3);
    expect(history.keydown(key(el, 'ArrowUp'))).toBe(true);
    expect(el.value).toBe('third');
  });

  it('leaves the keys alone while text is selected', () => {
    const el = field('textarea');
    const { history } = setup(el, { entries: () => ENTRIES });
    el.value = 'hello';
    el.setSelectionRange(0, 3);
    expect(history.keydown(key(el, 'ArrowUp'))).toBe(false);
  });

  it('treats only the first visual row of a wrapped line as the edge', () => {
    const el = field('textarea');
    // Fake layout: 10 characters per 20px row.
    vi.spyOn(el, 'clientWidth', 'get').mockReturnValue(100);
    // Each character's row comes from a range over it in the mirror (jsdom has no range layout of its own).
    const saved = Object.getOwnPropertyDescriptor(Range.prototype, 'getBoundingClientRect');
    Object.defineProperty(Range.prototype, 'getBoundingClientRect', {
      configurable: true,
      value(this: Range) {
        const top = Math.floor(this.startOffset / 10) * 20;
        return { top, bottom: top + 20, left: 0, right: 10, width: 10, height: 20, x: 0, y: top, toJSON: () => ({}) } as DOMRect;
      },
    });
    onTestFinished(() => {
      if (saved) Object.defineProperty(Range.prototype, 'getBoundingClientRect', saved);
      else delete (Range.prototype as unknown as Record<string, unknown>).getBoundingClientRect;
    });
    const { history } = setup(el, { entries: () => ENTRIES });
    el.value = 'a long line that wraps onto three rows';
    el.setSelectionRange(15, 15);
    expect(history.keydown(key(el, 'ArrowUp'))).toBe(false);
    el.setSelectionRange(5, 5);
    expect(history.keydown(key(el, 'ArrowUp'))).toBe(true);
    expect(document.body.querySelectorAll('div').length).toBe(0);
  });
});

describe('the own log', () => {
  it('logs pushed values, skips blanks, drops an equal earlier entry, and keeps the limit', () => {
    const el = field();
    const { history } = setup(el, { limit: 3 });
    for (const value of ['a', '  ', 'b', 'a', 'c', 'd']) history.push(value);
    expect(history.entries()).toEqual(['a', 'c', 'd']);
    history.keydown(key(el, 'ArrowUp'));
    expect(el.value).toBe('d');
  });

  it('dedupes only the newest with consecutive, and keeps every entry with none', () => {
    const consecutive = createInputHistory<string>({ read: () => '', write: () => undefined, dedupe: 'consecutive' });
    for (const value of ['a', 'a', 'b', 'a']) consecutive.push(value);
    expect(consecutive.entries()).toEqual(['a', 'b', 'a']);
    const none = createInputHistory<string>({ read: () => '', write: () => undefined, dedupe: 'none' });
    for (const value of ['a', 'a']) none.push(value);
    expect(none.entries()).toEqual(['a', 'a']);
  });

  it('keeps the log across reloads in localStorage, and drops entries that are not strings', () => {
    const persist = { key: 'acc.test.history' };
    const first = createInputHistory<string>({ read: () => '', write: () => undefined, persist });
    first.push('hello');
    first.push('world');
    expect(JSON.parse(localStorage.getItem('acc.test.history') ?? '[]')).toEqual(['hello', 'world']);
    localStorage.setItem('acc.test.history', JSON.stringify(['kept', 42, null, 'also kept']));
    const second = createInputHistory<string>({ read: () => '', write: () => undefined, persist });
    expect(second.entries()).toEqual(['kept', 'also kept']);
    second.clear();
    expect(localStorage.getItem('acc.test.history')).toBeNull();
  });

  it('falls back to memory when storage throws (private mode) or holds bad JSON', () => {
    const broken = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('quota');
      },
      removeItem: () => {
        throw new Error('denied');
      },
    };
    const history = createInputHistory<string>({ read: () => '', write: () => undefined, persist: { key: 'k', storage: () => broken } });
    history.push('still here');
    expect(history.entries()).toEqual(['still here']);
    expect(() => history.clear()).not.toThrow();
    localStorage.setItem('bad', '{not json');
    expect(createInputHistory<string>({ read: () => '', write: () => undefined, persist: { key: 'bad' } }).entries()).toEqual([]);
  });

  it('follows writes from another tab with sync, and removes the listener on destroy', () => {
    const add = vi.spyOn(window, 'addEventListener');
    const remove = vi.spyOn(window, 'removeEventListener');
    const history = createInputHistory<string>({ read: () => '', write: () => undefined, persist: { key: 'acc.sync', sync: true } });
    localStorage.setItem('acc.sync', JSON.stringify(['from another tab']));
    window.dispatchEvent(new StorageEvent('storage', { key: 'acc.sync' }));
    expect(history.entries()).toEqual(['from another tab']);
    const listener = add.mock.calls.find(([type]) => type === 'storage')?.[1];
    history.destroy();
    expect(remove).toHaveBeenCalledWith('storage', listener);
  });
});

describe('recall: unedited (the composer choice)', () => {
  it('never replaces a typed draft, but steps on from an empty field or an unchanged recalled entry', () => {
    const el = field();
    const { history } = setup(el, { entries: () => ENTRIES, recall: 'unedited' });
    el.value = 'my draft';
    expect(history.keydown(key(el, 'ArrowUp'))).toBe(false);
    el.value = '';
    expect(history.keydown(key(el, 'ArrowUp'))).toBe(true);
    expect(history.keydown(key(el, 'ArrowUp'))).toBe(true);
    expect(el.value).toBe('second');
    el.value = 'second, edited';
    expect(history.keydown(key(el, 'ArrowUp'))).toBe(false);
  });
});

describe('announcements and cleanup', () => {
  it('reads the position out with announce, from copy, and takes overrides', () => {
    const el = field();
    const spoken: string[] = [];
    const { history } = setup(el, { entries: () => ['a', 'b'], announce: true, speak: (message: string) => spoken.push(message) } as Partial<InputHistoryOptions<string>>);
    history.keydown(key(el, 'ArrowUp'));
    history.keydown(key(el, 'ArrowDown'));
    expect(spoken).toEqual(['Earlier message 2 of 2', 'Back to your draft']);
    const custom: string[] = [];
    const other = createInputHistory<string>({
      entries: () => ['a'],
      read: () => '',
      write: () => undefined,
      announce: true,
      speak: (message) => custom.push(message),
      messages: { recalled: ({ position }) => `#${position}` },
    });
    other.step('up');
    expect(custom).toEqual(['#1']);
  });

  it('is silent by default and stops moving the caret after destroy', async () => {
    const el = field();
    const { history } = setup(el, { entries: () => ['abc'] });
    const spy = vi.spyOn(el, 'setSelectionRange');
    history.keydown(key(el, 'ArrowUp'));
    expect(spy).toHaveBeenCalledTimes(1);
    history.destroy();
    await Promise.resolve();
    expect(spy).toHaveBeenCalledTimes(1);
    expect(history.step('down')).toBe(false);
  });
});

function Composer({ onSend }: { onSend: (text: string) => void }) {
  const field = useInputHistory({ defaultValue: '' });
  return (
    <textarea
      aria-label={NAMES.message}
      {...field.inputProps}
      onKeyDown={(event) => {
        if (field.onKeyDown(event)) return;
        handleEnterKey(event, {
          policy: 'composer',
          submit: () => {
            onSend(field.value);
            field.push();
            field.setValue('');
          },
        });
      }}
    />
  );
}

describe('useInputHistory', () => {
  it('gives a kit textarea input history in one hook: send, then ArrowUp brings it back (StrictMode)', () => {
    const sent: string[] = [];
    render(
      <StrictMode>
        <Composer onSend={(text) => sent.push(text)} />
      </StrictMode>,
    );
    const box = screen.getByRole('textbox', { name: 'Message' }) as HTMLTextAreaElement;
    act(() => box.focus());
    fireEvent.change(box, { target: { value: 'hello agent' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(sent).toEqual(['hello agent']);
    expect(box.value).toBe('');
    fireEvent.keyDown(box, { key: 'ArrowUp' });
    expect(box.value).toBe('hello agent');
    fireEvent.keyDown(box, { key: 'ArrowDown' });
    expect(box.value).toBe('');
  });

  it('does not send on the Enter that confirms an input method candidate', () => {
    const sent: string[] = [];
    render(<Composer onSend={(text) => sent.push(text)} />);
    const box = screen.getByRole('textbox', { name: 'Message' });
    fireEvent.change(box, { target: { value: 'きょう' } });
    fireEvent.keyDown(box, { key: 'Enter', isComposing: true });
    fireEvent.keyDown(box, { key: 'Enter', keyCode: 229 });
    expect(sent).toEqual([]);
  });

  it('controlled: reports a recall to onValueChange with its reason, and shows the value the app passes back', () => {
    const changes: [string, string][] = [];
    function Controlled() {
      const [text, setText] = useState('');
      const field = useInputHistory({
        value: text,
        entries: () => ['earlier'],
        onValueChange: (value, details) => {
          changes.push([value, details.reason]);
          setText(value.toUpperCase());
        },
      });
      return <input aria-label={NAMES.controlled} {...field.inputProps} />;
    }
    render(<Controlled />);
    const input = screen.getByRole('textbox', { name: 'Controlled' }) as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'ab' } });
    expect(input.value).toBe('AB');
    fireEvent.keyDown(input, { key: 'ArrowUp' });
    expect(changes).toEqual([
      ['ab', 'input'],
      ['earlier', 'input-history'],
    ]);
    expect(input.value).toBe('EARLIER');
  });

  it('a canceled change keeps an uncontrolled value', () => {
    function Guarded() {
      const field = useInputHistory({ defaultValue: 'fixed', onValueChange: (_value, details) => details.cancel() });
      return <input aria-label={NAMES.guarded} {...field.inputProps} />;
    }
    render(<Guarded />);
    const input = screen.getByRole('textbox', { name: 'Guarded' }) as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'changed' } });
    expect(input.value).toBe('fixed');
  });

  it('removes its cross-tab listener when the component unmounts', async () => {
    const remove = vi.spyOn(window, 'removeEventListener');
    function Synced() {
      const field = useInputHistory({ persist: { key: 'acc.hook', sync: true } });
      return <input aria-label={NAMES.synced} {...field.inputProps} />;
    }
    const { unmount } = render(<Synced />);
    unmount();
    await act(async () => {
      await Promise.resolve();
    });
    expect(remove.mock.calls.some(([type]) => type === 'storage')).toBe(true);
  });
});

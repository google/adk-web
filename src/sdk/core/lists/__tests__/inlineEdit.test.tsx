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

// createInlineEdit against plain DOM (dom project).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createStore } from '../../kernel/store.ts';
import { ACC_RENAME, createInlineEdit, type InlineEditOptions, type InlineEditing } from '../inlineEdit.ts';

type State = { editing: InlineEditing | null };
const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const key = (k: string, init: KeyboardEventInit = {}) => new KeyboardEvent('keydown', { key: k, cancelable: true, bubbles: true, ...init });

function setup(options: Partial<InlineEditOptions<State>> = {}) {
  document.body.innerHTML = '<div id="cell" tabindex="0">Checkout</div><button id="rename">Rename</button><div id="host"></div>';
  const values: Record<string, string> = { a: 'Checkout' };
  const store = createStore<State>({ editing: null });
  const destroyers: (() => void)[] = [];
  const commit = vi.fn((id: string, text: string) => {
    values[id] = text;
    return true;
  });
  const edit = createInlineEdit<State>({ store, onDestroy: (c) => destroyers.push(c) }, { key: 'editing', value: (id) => values[id] ?? '', commit, ...options });
  const cell = document.getElementById('cell') as HTMLElement;
  let input: HTMLInputElement | null = null;
  let unbind: (() => void) | null = null;
  // A tiny renderer: an input exists while editing.
  store.subscribe((state) => {
    if (state.editing && !input) {
      input = document.createElement('input');
      document.getElementById('host')?.append(input);
      unbind = edit.bindInput(input);
    } else if (!state.editing && input) {
      unbind?.();
      input.remove();
      input = null;
    }
  });
  const type = (text: string) => {
    if (!input) throw new Error('not editing');
    input.value = text;
    edit.input({ target: input } as unknown as Event);
  };
  return { store, edit, cell, commit, values, type, input: () => input, destroy: () => destroyers.forEach((c) => c()) };
}

afterEach(() => {
  document.body.innerHTML = '';
  vi.useRealTimers();
});

describe('createInlineEdit', () => {
  it('Enter or F2 starts with the text selected; Enter saves and focus returns where editing started', async () => {
    const { edit, cell, store, input, type, commit } = setup();
    cell.focus();
    expect(edit.keydown(key('F2'), 'a')).toBe(true);
    const field = input() as HTMLInputElement;
    expect(document.activeElement).toBe(field);
    expect([field.selectionStart, field.selectionEnd]).toEqual([0, 8]);
    type('Checkout v2');
    expect(store.get().editing?.draft).toBe('Checkout v2');
    expect(edit.inputKeydown(key('Enter'))).toBe('saved');
    expect(commit).toHaveBeenCalledWith('a', 'Checkout v2', expect.objectContaining({ reason: 'enter-key' }));
    await flush();
    expect(document.activeElement).toBe(cell);
  });

  it('a printable character starts over with it, caret at the end, like a spreadsheet', () => {
    const { edit, cell, input } = setup();
    cell.focus();
    edit.keydown(key('x'), 'a');
    const field = input() as HTMLInputElement;
    expect(field.value).toBe('x');
    expect(field.selectionStart).toBe(1);
    expect(edit.keydown(key(' '), 'a')).toBe(false);
  });

  it('Escape puts the value back and stops the press, so a popup around stays open', async () => {
    const { edit, cell, type, commit, values } = setup();
    cell.focus();
    edit.start('a');
    type('Nope');
    const escape = key('Escape');
    const stop = vi.spyOn(escape, 'stopPropagation');
    expect(edit.inputKeydown(escape)).toBe('canceled');
    expect(escape.defaultPrevented).toBe(true);
    expect(stop).toHaveBeenCalled();
    expect(commit).not.toHaveBeenCalled();
    expect(values.a).toBe('Checkout');
    await flush();
    expect(document.activeElement).toBe(cell);
  });

  it('ignores Enter and Escape while an IME composes', () => {
    const { edit, cell, store } = setup();
    cell.focus();
    edit.start('a');
    expect(edit.inputKeydown(key('Enter', { isComposing: true }))).toBeUndefined();
    expect(edit.inputKeydown(key('Escape', { keyCode: 229 } as KeyboardEventInit))).toBeUndefined();
    expect(store.get().editing).not.toBeNull();
  });

  it('Tab saves and reports tab so a grid can move on, keeping focus where the grid put it', async () => {
    const { edit, cell, type } = setup();
    cell.focus();
    edit.start('a');
    type('Next');
    expect(edit.inputKeydown(key('Tab'))).toBe('tab');
    (document.getElementById('rename') as HTMLElement).focus();
    await flush();
    expect(document.activeElement?.id).toBe('rename');
  });

  it('a refused commit keeps editing on Enter, and leaving puts the value back', () => {
    const { edit, cell, type, store } = setup({ commit: () => false });
    cell.focus();
    edit.start('a');
    type('Bad');
    expect(edit.inputKeydown(key('Enter'))).toBe('kept');
    expect(store.get().editing).not.toBeNull();
    edit.blur();
    expect(store.get().editing).toBeNull();
  });

  it('follows ACC RenameDialog: trims, never saves empty, and an unchanged name ends without a save', () => {
    const { edit, cell, type, store, commit } = setup(ACC_RENAME);
    cell.focus();
    edit.start('a');
    type('   ');
    expect(edit.inputKeydown(key('Enter'))).toBe('kept');
    type('  Checkout  ');
    expect(edit.inputKeydown(key('Enter'))).toBe('saved');
    expect(commit).not.toHaveBeenCalled();
    expect(store.get().editing).toBeNull();
  });

  it('waits 60 ms before focusing and selecting with the ACC rename preset', () => {
    vi.useFakeTimers();
    const { edit, cell, input } = setup(ACC_RENAME);
    cell.focus();
    edit.start('a');
    expect(document.activeElement).toBe(cell);
    vi.advanceTimersByTime(60);
    expect(document.activeElement).toBe(input());
  });

  it('returns focus to the focusable element around the field, then to the fallback id, when the origin is gone', async () => {
    const { edit, store } = setup({ fallback: 'rename' });
    const rename = document.getElementById('rename') as HTMLElement;
    rename.focus();
    edit.start('a');
    rename.remove();
    edit.cancel();
    await flush();
    expect(store.get().editing).toBeNull();
    expect(document.activeElement).toBe(document.body);
    document.body.insertAdjacentHTML('beforeend', '<button id="rename">Rename</button>');
    const again = document.getElementById('rename') as HTMLElement;
    const gone = document.createElement('button');
    document.body.append(gone);
    gone.focus();
    edit.start('a');
    gone.remove();
    edit.cancel();
    await flush();
    expect(document.activeElement).toBe(again);
  });

  it('refuses a disabled id and double click starts editing', () => {
    const { edit } = setup({ disabled: (id) => id === 'a' });
    expect(edit.start('a')).toBe(false);
    const other = setup();
    expect(other.edit.dblclick(new MouseEvent('dblclick'), 'a')).toBe(true);
  });

  it('cancels the pending focus timer on destroy', () => {
    vi.useFakeTimers();
    const { edit, cell, destroy } = setup(ACC_RENAME);
    cell.focus();
    edit.start('a');
    destroy();
    vi.advanceTimersByTime(100);
    expect(document.activeElement).toBe(cell);
  });
});

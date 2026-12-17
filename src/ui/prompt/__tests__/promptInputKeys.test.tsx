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

// The chat composer's keys (`PromptInput`, through the SDK text family): Enter sends and Shift+Enter is a new line, but
// the Enter that confirms an input method's candidate sends nothing. ArrowUp and ArrowDown at the
// text's edge step through earlier prompts, as in a terminal, and ArrowDown past the newest brings back the draft.
import React, { useState } from 'react';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { press } from '../../../sdk/testing/input.ts';
import { COMPOSER_HISTORY_KEY, PromptInput } from '../PromptInput.tsx';

const run = (step: () => Promise<void>) => act(step);

beforeEach(() => window.localStorage.removeItem(COMPOSER_HISTORY_KEY));
afterEach(() => {
  cleanup();
  window.localStorage.removeItem(COMPOSER_HISTORY_KEY);
});

function mount(ui: React.ReactElement): HTMLTextAreaElement {
  const { container } = render(<MemoryRouter>{ui}</MemoryRouter>);
  const field = container.querySelector('textarea');
  if (!field) throw new Error('no composer field');
  act(() => field.focus());
  return field;
}

/** Types a value the way the composer hears it (`onInput`), with the caret at the end. */
function type(field: HTMLTextAreaElement, value: string) {
  fireEvent.input(field, { target: { value } });
  field.setSelectionRange(value.length, value.length);
}

/** An Enter or arrow pressed while an input method composes: `isComposing`, or Safari's key code 229. */
function composingKey(field: HTMLElement, key: string, how: 'isComposing' | 'keyCode229') {
  if (how === 'isComposing') {
    act(() => {
      field.dispatchEvent(new KeyboardEvent('keydown', { key, isComposing: true, bubbles: true, cancelable: true }));
    });
  } else {
    fireEvent.keyDown(field, { key, keyCode: 229 });
  }
}

/** A host that owns the draft, as the Playground does (`value` + `onPromptChange`). */
function Host({ onSubmit }: { onSubmit: (prompt: string) => void }) {
  const [draft, setDraft] = useState('');
  return <PromptInput value={draft} onPromptChange={setDraft} onSubmit={(prompt) => onSubmit(prompt)} />;
}

describe('composer Enter', () => {
  it.each(['isComposing', 'keyCode229'] as const)('sends nothing on the Enter that confirms a composition (%s)', async (how) => {
    const onSubmit = vi.fn();
    const field = mount(<PromptInput onSubmit={onSubmit} />);
    type(field, 'こんにちは');
    composingKey(field, 'Enter', how);
    expect(onSubmit).not.toHaveBeenCalled();
    expect(field.value).toBe('こんにちは');
    // The next, plain Enter sends.
    await press(document, 'Enter', run);
    expect(onSubmit).toHaveBeenCalledWith('こんにちは', []);
    expect(field.value).toBe('');
  });

  it('keeps Shift+Enter as a new line and sends once for a held-down Enter', async () => {
    const onSubmit = vi.fn();
    const field = mount(<PromptInput onSubmit={onSubmit} />);
    type(field, 'hello');
    await press(document, 'Shift+Enter', run);
    expect(onSubmit).not.toHaveBeenCalled();
    await press(document, 'Enter', run);
    type(field, 'again');
    fireEvent.keyDown(field, { key: 'Enter', repeat: true });
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });
});

describe('composer history', () => {
  // Default: `recall: 'unedited'`. ArrowUp recalls only while the field is empty or shows a
  // recalled prompt unchanged, so a typed draft is never replaced by an arrow press.
  it.each([
    ['an uncontrolled composer', (onSubmit: (p: string) => void) => <PromptInput onSubmit={onSubmit} />],
    ['a host that owns the draft', (onSubmit: (p: string) => void) => <Host onSubmit={onSubmit} />],
  ])('%s: ArrowUp from an empty field brings back earlier prompts, ArrowDown returns to the empty draft', async (_name, ui) => {
    const onSubmit = vi.fn();
    const field = mount(ui(onSubmit));
    for (const prompt of ['first', 'second']) {
      type(field, prompt);
      await press(document, 'Enter', run);
    }
    expect(onSubmit.mock.calls.map((c) => c[0])).toEqual(['first', 'second']);

    await press(document, 'ArrowUp', run);
    expect(field.value).toBe('second');
    await press(document, 'ArrowUp', run);
    expect(field.value).toBe('first');
    // No older prompt: the field stays.
    await press(document, 'ArrowUp', run);
    expect(field.value).toBe('first');
    await press(document, 'ArrowDown', run);
    expect(field.value).toBe('second');
    await press(document, 'ArrowDown', run);
    expect(field.value).toBe('');
    expect(onSubmit).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['an uncontrolled composer', (onSubmit: (p: string) => void) => <PromptInput onSubmit={onSubmit} />],
    ['a host that owns the draft', (onSubmit: (p: string) => void) => <Host onSubmit={onSubmit} />],
  ])('%s: a typed draft survives ArrowUp on its first row, and so does an edited recalled prompt (XG-10)', async (_name, ui) => {
    const field = mount(ui(vi.fn()));
    type(field, 'sent');
    await press(document, 'Enter', run);
    // A long draft that wraps to two rows in the browser, the caret on its first row.
    const draft = 'Please check the latency of the case router agent over the last seven days abcdefghijklmnop';
    type(field, draft);
    field.setSelectionRange(13, 13);
    await press(document, 'ArrowUp', run);
    expect(field.value).toBe(draft);
    field.setSelectionRange(0, 0);
    await press(document, 'ArrowUp', run);
    expect(field.value).toBe(draft);
    await press(document, 'ArrowDown', run);
    expect(field.value).toBe(draft);

    // Recall from an empty field, then edit: the arrows leave the edited text alone.
    type(field, '');
    await press(document, 'ArrowUp', run);
    expect(field.value).toBe('sent');
    type(field, 'sent, edited');
    field.setSelectionRange(0, 0);
    await press(document, 'ArrowUp', run);
    await press(document, 'ArrowDown', run);
    expect(field.value).toBe('sent, edited');
  });

  it('a prompt sent from another composer while one browses keeps the place and the draft (XG-10)', async () => {
    const { container } = render(
      <MemoryRouter>
        <PromptInput onSubmit={vi.fn()} />
        <PromptInput onSubmit={vi.fn()} />
      </MemoryRouter>,
    );
    const [one, two] = [...container.querySelectorAll('textarea')] as HTMLTextAreaElement[];
    act(() => one!.focus());
    for (const prompt of ['first', 'second']) {
      type(one!, prompt);
      await press(document, 'Enter', run);
    }
    act(() => one!.focus());
    await press(document, 'ArrowUp', run);
    expect(one!.value).toBe('second');
    // The other composer sends while the first shows a recalled prompt.
    act(() => two!.focus());
    type(two!, 'third');
    await press(document, 'Enter', run);
    // The composer that sent takes focus back 50ms after its send; let that land before returning to the first.
    await act(() => new Promise((done) => setTimeout(done, 80)));
    act(() => one!.focus());
    one!.setSelectionRange(0, 0);
    await press(document, 'ArrowUp', run);
    expect(one!.value).toBe('first');
    await press(document, 'ArrowDown', run);
    expect(one!.value).toBe('second');
    await press(document, 'ArrowDown', run);
    expect(one!.value).toBe('');
  });

  it('a host that clears the field itself starts the history again from the newest prompt (XG-10)', async () => {
    // The host's own button outside the composer sends and clears the field.
    function ClearingHost() {
      const [draft, setDraft] = useState('');
      return (
        <>
          <PromptInput value={draft} onPromptChange={setDraft} onSubmit={vi.fn()} />
          <button type="button" data-host-send onClick={() => setDraft('')} />
        </>
      );
    }
    const field = mount(<ClearingHost />);
    for (const prompt of ['first', 'second']) {
      type(field, prompt);
      await press(document, 'Enter', run);
    }
    await press(document, 'ArrowUp', run);
    expect(field.value).toBe('second');
    // The host sends the recalled prompt its own way (a chip, a button outside) and clears the field.
    act(() => document.querySelector<HTMLButtonElement>('[data-host-send]')!.click());
    expect(field.value).toBe('');
    act(() => field.focus());
    await press(document, 'ArrowUp', run);
    expect(field.value).toBe('second');
  });

  it('leaves the arrows to the caret away from the edge, to an input method, and to modifiers', async () => {
    const field = mount(<PromptInput onSubmit={vi.fn()} />);
    type(field, 'sent');
    await press(document, 'Enter', run);
    composingKey(field, 'ArrowUp', 'isComposing');
    await press(document, 'Shift+ArrowUp', run);
    expect(field.value).toBe('');
    await press(document, 'ArrowUp', run);
    expect(field.value).toBe('sent');
    // A recalled prompt of two lines, the caret on its second line: ArrowUp moves the caret, not into the history.
    type(field, '');
    type(field, 'line one\nline two');
    await press(document, 'Enter', run);
    await press(document, 'ArrowUp', run);
    expect(field.value).toBe('line one\nline two');
    field.setSelectionRange(field.value.length, field.value.length);
    await press(document, 'ArrowUp', run);
    expect(field.value).toBe('line one\nline two');
    field.setSelectionRange(0, 0);
    await press(document, 'ArrowUp', run);
    expect(field.value).toBe('sent');
  });

  it('keeps sent prompts across a remount, newest last', async () => {
    const field = mount(<PromptInput onSubmit={vi.fn()} />);
    type(field, 'kept');
    await press(document, 'Enter', run);
    cleanup();
    expect(JSON.parse(window.localStorage.getItem(COMPOSER_HISTORY_KEY) ?? '[]')).toEqual(['kept']);
    const again = mount(<PromptInput onSubmit={vi.fn()} />);
    await press(document, 'ArrowUp', run);
    expect(again.value).toBe('kept');
  });
});

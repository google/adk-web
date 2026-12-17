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

import { describe, expect, it, vi } from 'vitest';
import { createCommittedInput } from '../committedInput.ts';
import { enterIntent, handleEnterKey, isSubmitKey } from '../enterKey.ts';
import * as legacyPath from '../inputHints.ts';
import { inputHintProps, inputHints } from '../inputHints.ts';

type Key = Parameters<typeof enterIntent>[0];
const key = (init: Partial<Key> & { key: string }): Key & { preventDefault: () => void; stopPropagation: () => void; prevented: boolean; stopped: boolean } => {
  const event = {
    shiftKey: false,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    repeat: false,
    defaultPrevented: false,
    isComposing: false,
    keyCode: init.key === 'Enter' ? 13 : 0,
    prevented: false,
    stopped: false,
    ...init,
    preventDefault() {
      event.prevented = true;
      event.defaultPrevented = true;
    },
    stopPropagation() {
      event.stopped = true;
    },
  };
  return event;
};

describe('inputHints', () => {
  it('gives each kind its keyboard, Return key, autofill and corrections, spelled for the DOM', () => {
    expect(inputHints('search')).toEqual({
      inputmode: 'search',
      enterkeyhint: 'search',
      autocomplete: 'off',
      autocapitalize: 'none',
      autocorrect: 'off',
      spellcheck: 'false',
    });
    expect(inputHints('email')).toMatchObject({ inputmode: 'email', autocomplete: 'email', spellcheck: 'false' });
    expect(inputHints('one-time-code')).toMatchObject({ inputmode: 'numeric', autocomplete: 'one-time-code' });
    expect(inputHints('message')).toMatchObject({ enterkeyhint: 'send', autocapitalize: 'sentences', spellcheck: 'true' });
    expect(inputHints('new-password').autocomplete).toBe('new-password');
  });

  it('has the Ask bar preset: Return says go, no autofill, no spelling marks', () => {
    expect(inputHints('command')).toEqual({ enterkeyhint: 'go', autocomplete: 'off', autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false' });
  });

  it('takes the Return key label without changing the kind preset', () => {
    expect(inputHints('email', { enter: 'next' }).enterkeyhint).toBe('next');
    expect(inputHints('email').enterkeyhint).toBeUndefined();
  });

  it('spells the same hints as React props for JSX', () => {
    expect(inputHintProps('search', { enter: 'go' })).toEqual({
      inputMode: 'search',
      enterKeyHint: 'go',
      autoComplete: 'off',
      autoCapitalize: 'none',
      autoCorrect: 'off',
      spellCheck: 'false',
    });
  });
});

describe('enterIntent', () => {
  it('never reads Enter while an input method composes (isComposing, or key code 229 in Safari)', () => {
    for (const policy of ['commit', 'composer', 'command', 'modifier'] as const) {
      expect(enterIntent(key({ key: 'Enter', isComposing: true }), policy)).toBeUndefined();
      expect(enterIntent(key({ key: 'Enter', keyCode: 229 }), policy)).toBeUndefined();
    }
    expect(enterIntent({ key: 'Enter', nativeEvent: { key: 'Enter', isComposing: true } })).toBeUndefined();
  });

  it('commit: Enter submits with or without a modifier (rename, settings, search fields today)', () => {
    expect(enterIntent(key({ key: 'Enter' }))).toBe('submit');
    expect(enterIntent(key({ key: 'Enter', shiftKey: true }))).toBe('submit');
    expect(enterIntent(key({ key: 'Enter', metaKey: true }))).toBe('submit');
    expect(enterIntent(key({ key: 'a' }))).toBeUndefined();
  });

  it('composer: Shift+Enter is a new line, Enter with any other modifier or none sends (PromptInput today)', () => {
    expect(enterIntent(key({ key: 'Enter' }), 'composer')).toBe('submit');
    expect(enterIntent(key({ key: 'Enter', shiftKey: true }), 'composer')).toBe('newline');
    expect(enterIntent(key({ key: 'Enter', ctrlKey: true }), 'composer')).toBe('submit');
    expect(enterIntent(key({ key: 'Enter', altKey: true }), 'composer')).toBe('submit');
  });

  it('command: Enter goes, Cmd or Ctrl+Enter is the alternate action (the Ask bar new tab)', () => {
    expect(enterIntent(key({ key: 'Enter' }), 'command')).toBe('submit');
    expect(enterIntent(key({ key: 'Enter', metaKey: true }), 'command')).toBe('alternate');
    expect(enterIntent(key({ key: 'Enter', ctrlKey: true }), 'command')).toBe('alternate');
  });

  it('modifier: Cmd or Ctrl+Enter submits, Enter alone is a new line', () => {
    expect(enterIntent(key({ key: 'Enter' }), 'modifier')).toBe('newline');
    expect(enterIntent(key({ key: 'Enter', metaKey: true }), 'modifier')).toBe('submit');
  });

  it('leaves a key another handler prevented, unless asked (MenuSearchField and InlineSearch rule)', () => {
    expect(enterIntent(key({ key: 'Enter', defaultPrevented: true }))).toBeUndefined();
    expect(enterIntent(key({ key: 'Enter', defaultPrevented: true }), { handled: true })).toBe('submit');
  });

  it('takes more commit keys, with the full-width comma for a listed comma (the chip input)', () => {
    expect(enterIntent(key({ key: ',' }), { keys: [','] })).toBe('submit');
    expect(enterIntent(key({ key: '，' }), { keys: [','] })).toBe('submit');
    expect(enterIntent(key({ key: ',', isComposing: true }), { keys: [','] })).toBeUndefined();
    expect(enterIntent(key({ key: ',', metaKey: true }), { keys: [','] })).toBeUndefined();
    expect(enterIntent(key({ key: ',' }))).toBeUndefined();
  });

  it('isSubmitKey is the one-line IME-safe replacement for e.key === "Enter"', () => {
    expect(isSubmitKey(key({ key: 'Enter' }))).toBe(true);
    expect(isSubmitKey(key({ key: 'Enter', isComposing: true }))).toBe(false);
    expect(isSubmitKey(key({ key: 'Enter', shiftKey: true }), 'composer')).toBe(false);
  });
});

describe('handleEnterKey', () => {
  it('prevents the default and submits; leaves a new line to the browser', () => {
    const submit = vi.fn();
    const send = key({ key: 'Enter' });
    expect(handleEnterKey(send, { policy: 'composer', submit })).toBe('submit');
    expect(send.prevented).toBe(true);
    expect(submit).toHaveBeenCalledTimes(1);
    const line = key({ key: 'Enter', shiftKey: true });
    expect(handleEnterKey(line, { policy: 'composer', submit })).toBe('newline');
    expect(line.prevented).toBe(false);
    expect(submit).toHaveBeenCalledTimes(1);
  });

  it('runs the alternate action and stops propagation when asked (settings fields)', () => {
    const alternate = vi.fn();
    const event = key({ key: 'Enter', ctrlKey: true });
    handleEnterKey(event, { policy: 'command', alternate, stop: true });
    expect(alternate).toHaveBeenCalledTimes(1);
    expect(event.stopped).toBe(true);
  });

  it('a held-down Enter is prevented but sends once, not once per repeat', () => {
    const submit = vi.fn();
    const held = key({ key: 'Enter', repeat: true });
    expect(handleEnterKey(held, { submit })).toBeUndefined();
    expect(held.prevented).toBe(true);
    expect(submit).not.toHaveBeenCalled();
    handleEnterKey(key({ key: 'Enter', repeat: true }), { submit, repeat: true });
    expect(submit).toHaveBeenCalledTimes(1);
  });

  it('does nothing at all while composing', () => {
    const submit = vi.fn();
    const event = key({ key: 'Enter', isComposing: true });
    expect(handleEnterKey(event, { submit })).toBeUndefined();
    expect(event.prevented).toBe(false);
    expect(submit).not.toHaveBeenCalled();
  });
});

describe('createCommittedInput', () => {
  const composingInput = { isComposing: true } as unknown as Event;
  const plainInput = { isComposing: false } as unknown as Event;

  it('reports every plain keystroke', () => {
    const onCommit = vi.fn();
    const committed = createCommittedInput({ onCommit });
    committed.input(plainInput, 'b');
    committed.input(plainInput, 'bi');
    expect(onCommit.mock.calls.map(([value]) => value)).toEqual(['b', 'bi']);
  });

  it('keeps a Japanese IME composition out of the filter until committed, then filters once (Chrome order)', () => {
    const onCommit = vi.fn();
    const committed = createCommittedInput({ onCommit });
    committed.compositionStart();
    committed.input(composingInput, 'k');
    committed.input(composingInput, 'き');
    committed.input(composingInput, '京');
    expect(committed.composing()).toBe(true);
    expect(onCommit).not.toHaveBeenCalled();
    committed.compositionEnd(undefined, '京');
    expect(onCommit.mock.calls.map(([value]) => value)).toEqual(['京']);
  });

  it('drops the echo input after compositionend (Safari and Firefox order), and reports a later change', () => {
    const onCommit = vi.fn();
    const committed = createCommittedInput({ onCommit });
    committed.compositionStart();
    committed.input(composingInput, 'とう');
    committed.compositionEnd(undefined, '東');
    committed.input(plainInput, '東');
    committed.input(plainInput, '東京');
    expect(onCommit.mock.calls.map(([value]) => value)).toEqual(['東', '東京']);
  });

  it('treats a combining sequence typed as two key events (a dead key) as one committed character', () => {
    const onCommit = vi.fn();
    const committed = createCommittedInput({ onCommit });
    committed.compositionStart();
    committed.input(composingInput, '´');
    committed.compositionEnd(undefined, 'é');
    committed.input(plainInput, 'é');
    expect(onCommit.mock.calls.map(([value]) => value)).toEqual(['é']);
  });

  it('takes React synthetic events (their nativeEvent) and resets', () => {
    const onCommit = vi.fn();
    const committed = createCommittedInput({ onCommit });
    committed.input({ nativeEvent: composingInput }, 'x');
    expect(onCommit).not.toHaveBeenCalled();
    committed.compositionStart();
    committed.reset();
    expect(committed.composing()).toBe(false);
    committed.input({ nativeEvent: plainInput }, 'y');
    expect(onCommit).toHaveBeenCalledWith('y', plainInput);
  });
});

describe('the inputHints module split (wave 2)', () => {
  it('keeps every old export on the old path, the same functions as the new modules', () => {
    expect(legacyPath.handleEnterKey).toBe(handleEnterKey);
    expect(legacyPath.enterIntent).toBe(enterIntent);
    expect(legacyPath.isSubmitKey).toBe(isSubmitKey);
    expect(legacyPath.createCommittedInput).toBe(createCommittedInput);
    expect(typeof legacyPath.bindCommittedInput).toBe('function');
    expect(legacyPath.inputHints).toBe(inputHints);
  });
});

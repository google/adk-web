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

// "A hook reads its options at mount only" checked
// on useInputHistory. Each test renders the hook, renders it again with one option changed, and drives the keys.
import React, { useLayoutEffect } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { useInputHistory, type UseInputHistoryOptions, type UseInputHistoryResult } from '../../../react/useInputHistory.ts';
import { press } from '../../../testing/input.ts';

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  localStorage.clear();
});

const run = (step: () => Promise<void>) => act(step);
const NAMES = { message: 'Message' } as const;
let last: UseInputHistoryResult | null = null;

function Field(options: UseInputHistoryOptions) {
  const field = useInputHistory(options);
  useLayoutEffect(() => {
    last = field;
  });
  return <input aria-label={NAMES.message} {...field.inputProps} />;
}

const input = () => screen.getByRole('textbox', { name: NAMES.message }) as HTMLInputElement;
const focus = () => act(async () => input().focus());
const send = (value: string) =>
  act(async () => {
    last?.setValue(value);
    last?.push();
    last?.setValue('');
  });

describe('useInputHistory reads its options when it uses them (wave 3)', () => {
  it('recall: a switch from edge to unedited keeps a typed draft on ArrowUp', async () => {
    const view = render(<Field recall="edge" />);
    await send('first');
    await act(async () => last?.setValue('my draft'));
    view.rerender(<Field recall="unedited" />);
    await focus();
    await press(document, 'ArrowUp', run);
    expect(input().value).toBe('my draft');
  });

  it('announce and messages: turned on after mount, the next step speaks with the new message', async () => {
    const recalled = vi.fn(() => 'recalled');
    const view = render(<Field />);
    await send('first');
    view.rerender(<Field announce messages={{ recalled }} />);
    await focus();
    await press(document, 'ArrowUp', run);
    expect(input().value).toBe('first');
    expect(recalled).toHaveBeenCalledTimes(1);
  });

  it('entries: a thread that arrives after mount is what ArrowUp walks', async () => {
    const view = render(<Field />);
    view.rerender(<Field entries={() => ['from the thread']} />);
    await focus();
    await press(document, 'ArrowUp', run);
    expect(input().value).toBe('from the thread');
  });

  it('limit and dedupe: new values apply to the next push', async () => {
    const view = render(<Field limit={50} dedupe="all" />);
    view.rerender(<Field limit={2} dedupe="none" />);
    await send('x');
    await send('y');
    await send('y');
    expect(last?.history.entries()).toEqual(['y', 'y']);
  });

  it('isEmpty and keyOf: given after mount, they rule the next push', async () => {
    const view = render(<Field />);
    view.rerender(<Field isEmpty={(value) => value.startsWith('/')} keyOf={(value) => value.toLowerCase()} />);
    await send('/help');
    await send('Hello');
    await send('hello');
    expect(last?.history.entries()).toEqual(['hello']);
  });

  it('persist: a new key (another agent) reads and writes that key\'s log', async () => {
    localStorage.setItem('acc.test.history.b', JSON.stringify(['from b']));
    const view = render(<Field persist={{ key: 'acc.test.history.a' }} />);
    await send('for a');
    view.rerender(<Field persist={{ key: 'acc.test.history.b' }} />);
    await focus();
    await press(document, 'ArrowUp', run);
    expect(input().value).toBe('from b');
    await send('for b');
    expect(JSON.parse(localStorage.getItem('acc.test.history.a') ?? '[]')).toEqual(['for a']);
    expect(JSON.parse(localStorage.getItem('acc.test.history.b') ?? '[]')).toEqual(['from b', 'for b']);
  });
});

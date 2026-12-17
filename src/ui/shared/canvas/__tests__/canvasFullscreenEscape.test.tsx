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

// The canvas leaves full screen on Escape: not while a dialog, menu or listbox owns the key, not
// from a text field, and not while an input method composes.
import React from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { press } from '../../../../sdk/testing/input.ts';
import { CanvasFullscreenFrame } from '../CanvasFullscreenFrame.tsx';

const run = (step: () => Promise<void>) => act(step);

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

function mount(onExit: () => void, expanded = true) {
  return render(
    <CanvasFullscreenFrame expanded={expanded} onExit={onExit}>
      <button type="button">inside</button>
      <textarea aria-label="composer" />
    </CanvasFullscreenFrame>,
  );
}

describe('CanvasFullscreenFrame Escape', () => {
  it('leaves full screen on Escape from the page', async () => {
    const onExit = vi.fn();
    mount(onExit);
    await press(document, 'Escape', run);
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it('does nothing when not expanded', async () => {
    const onExit = vi.fn();
    mount(onExit, false);
    await press(document, 'Escape', run);
    expect(onExit).not.toHaveBeenCalled();
  });

  it('leaves the key to an open menu, a text field and an input method', async () => {
    const onExit = vi.fn();
    mount(onExit);
    const menu = document.createElement('div');
    menu.setAttribute('role', 'menu');
    document.body.append(menu);
    await press(document, 'Escape', run);
    menu.remove();
    act(() => document.querySelector<HTMLTextAreaElement>('textarea')!.focus());
    await press(document, 'Escape', run);
    act(() => {
      document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', isComposing: true, bubbles: true, cancelable: true }));
    });
    expect(onExit).not.toHaveBeenCalled();
    act(() => document.querySelector<HTMLButtonElement>('button')!.focus());
    await press(document, 'Escape', run);
    expect(onExit).toHaveBeenCalledTimes(1);
  });
});

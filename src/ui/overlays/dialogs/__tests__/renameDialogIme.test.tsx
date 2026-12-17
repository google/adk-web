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

// The Rename dialog hears Enter through the SDK text family: the Enter that confirms an input method's
// candidate renames nothing and keeps the dialog open; the next, plain Enter renames.
import React from 'react';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { press } from '../../../../sdk/testing/input.ts';
import { RenameDialog } from '../RenameDialog.tsx';

afterEach(cleanup);

const run = (step: () => Promise<void>) => act(step);
const field = () => document.querySelector<HTMLInputElement>('[role="dialog"] input')!;

describe('RenameDialog Enter', () => {
  it.each(['isComposing', 'keyCode229'] as const)('renames nothing on the Enter that confirms a composition (%s)', async (how) => {
    const onRename = vi.fn();
    const onClose = vi.fn();
    render(<RenameDialog open onClose={onClose} currentName="alpha" onRename={onRename} />);
    fireEvent.change(field(), { target: { value: '新しい名前' } });
    act(() => field().focus());
    if (how === 'isComposing') {
      act(() => {
        field().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true }));
      });
    } else {
      fireEvent.keyDown(field(), { key: 'Enter', keyCode: 229 });
    }
    expect(onRename).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    await press(document, 'Enter', run);
    expect(onRename).toHaveBeenCalledWith('新しい名前');
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

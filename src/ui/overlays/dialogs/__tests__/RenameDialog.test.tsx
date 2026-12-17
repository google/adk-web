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

// The Rename dialog's field starts from the current name each time the dialog opens, and a name that changes while
// the dialog is open never overwrites what the person is typing.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { RenameDialog } from '../RenameDialog.tsx';

afterEach(cleanup);

const field = () => document.querySelector<HTMLInputElement>('[role="dialog"] input');
const dialog = (open: boolean, currentName: string, onRename = vi.fn()) => (
  <RenameDialog open={open} onClose={() => {}} currentName={currentName} onRename={onRename} />
);

describe('RenameDialog', () => {
  it('opens on the current name', () => {
    const { rerender } = render(dialog(false, 'alpha'));
    expect(field()).toBeNull();
    rerender(dialog(true, 'alpha'));
    expect(field()?.value).toBe('alpha');
  });

  it('keeps what is typed when the name changes while it is open', () => {
    const { rerender } = render(dialog(true, 'alpha'));
    fireEvent.change(field()!, { target: { value: 'typed' } });
    rerender(dialog(true, 'beta'));
    expect(field()?.value).toBe('typed');
  });

  it('starts from the current name again the next time it opens', () => {
    const { rerender } = render(dialog(true, 'alpha'));
    fireEvent.change(field()!, { target: { value: 'typed' } });
    rerender(dialog(false, 'alpha'));
    rerender(dialog(false, 'beta'));
    rerender(dialog(true, 'beta'));
    expect(field()?.value).toBe('beta');
  });
});

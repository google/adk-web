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

import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { useKeyboardFocus } from '../useKeyboardFocus.ts';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const Probe: React.FC = () => {
  const { focused, focusProps } = useKeyboardFocus();
  return (
    <button type="button" data-testid="btn" data-kb-focused={focused ? 'true' : 'false'} {...focusProps} />
  );
};

describe('useKeyboardFocus', () => {
  it('sets focused only when :focus-visible matches and clears on blur', () => {
    const { getByTestId } = render(<Probe />);
    const btn = getByTestId('btn');

    // Pointer focus (:focus-visible is false) stays false.
    vi.spyOn(btn, 'matches').mockReturnValue(false);
    fireEvent.focus(btn);
    expect(btn.getAttribute('data-kb-focused')).toBe('false');

    // Keyboard focus (:focus-visible is true) flips true, then clears on blur.
    vi.spyOn(btn, 'matches').mockImplementation((sel) => sel === ':focus-visible');
    fireEvent.focus(btn);
    expect(btn.getAttribute('data-kb-focused')).toBe('true');

    fireEvent.blur(btn);
    expect(btn.getAttribute('data-kb-focused')).toBe('false');
  });

  it('does not stick after drag-off, right-click, or clicking an already-focused element', () => {
    const { getByTestId } = render(<Probe />);
    const btn = getByTestId('btn');
    vi.spyOn(btn, 'matches').mockImplementation((sel) => sel === ':focus-visible');

    // Drag-off or right-click fires pointerDown without focus: next keyboard focus still succeeds.
    fireEvent.pointerDown(btn, { button: 2 });
    fireEvent.focus(btn);
    expect(btn.getAttribute('data-kb-focused')).toBe('true');

    // Clicking the already-focused element clears focused without poisoning the next keyboard focus.
    fireEvent.pointerDown(btn, { button: 0 });
    expect(btn.getAttribute('data-kb-focused')).toBe('false');

    fireEvent.blur(btn);
    fireEvent.focus(btn);
    expect(btn.getAttribute('data-kb-focused')).toBe('true');
  });
});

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

// A MenuItem's trailing switch takes its value and its handler as optional props. With neither, the switch reads as
// off and a click on it does nothing; with both, a click reports the flipped value.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ADK_NAV_HOME } from '../../../copy.ts';
import { MenuItem } from '../MenuItem.tsx';

afterEach(cleanup);

describe('MenuItem trailing switch', () => {
  it('reads as off and ignores a click when it has no value and no handler', () => {
    const thrown: unknown[] = [];
    const onError = (event: ErrorEvent) => {
      thrown.push(event.error);
      event.preventDefault();
    };
    window.addEventListener('error', onError);
    try {
      render(<MenuItem headline={ADK_NAV_HOME} trailingSwitch />);
      const control = screen.getByRole('switch');
      expect(control.getAttribute('aria-checked')).toBe('false');
      fireEvent.click(control);
      expect(thrown).toEqual([]);
    } finally {
      window.removeEventListener('error', onError);
    }
  });

  it('reports the flipped value to its handler', () => {
    const onChange = vi.fn();
    render(<MenuItem headline={ADK_NAV_HOME} trailingSwitch trailingSwitchChecked onTrailingSwitchChange={onChange} />);
    const control = screen.getByRole('switch');
    expect(control.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(control);
    expect(onChange).toHaveBeenCalledExactlyOnceWith(false);
  });
});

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
import { fireEvent, render, screen } from '@testing-library/react';
import { OptionCard } from '../OptionCard.tsx';

describe('OptionCard', () => {
  it('draws a radio button with glyph, title, description, optional tag and selected outline', () => {
    const onSelect = vi.fn();
    const aria = 'Choices';
    const firstTitle = 'You';
    const secondTitle = 'Custom';
    render(
      <div role="radiogroup" aria-label={aria}>
        <OptionCard id="opt-a" selected glyph="person" title={firstTitle} description="Acts as you" tag="Default" onSelect={onSelect} />
        <OptionCard id="opt-b" selected={false} glyph={<span data-testid="mark">M</span>} title={secondTitle} onSelect={onSelect} />
      </div>,
    );

    const a = screen.getByRole('radio', { name: /You/ });
    const b = screen.getByRole('radio', { name: /Custom/ });
    expect(a).toHaveAttribute('aria-checked', 'true');
    expect(a.className).toContain('ring-ui-on-surface');
    expect(screen.getByText('Default')).toBeInTheDocument();
    expect(b).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByTestId('mark')).toBeInTheDocument();

    fireEvent.focus(a);
    expect(a.className).toContain('ring-ui-on-surface');

    fireEvent.click(b);
    expect(onSelect).toHaveBeenCalledTimes(1);
  });
});

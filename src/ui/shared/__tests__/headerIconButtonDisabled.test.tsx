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

// `disabledReason`: an icon action that cannot run now stays focusable, says why in its
// tooltip, paints the disabled ink with no state layer, and a press does nothing. Unset, the button acts as before.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { HeaderIconButton } from '../HeaderIconButton.tsx';

afterEach(cleanup);

const LABEL = 'Delete Cost & usage';
const REASON = 'A view keeps at least one section';

describe('HeaderIconButton disabledReason', () => {
  it('is aria-disabled, focusable, in the disabled ink with no state layer, and a press does nothing', () => {
    const onClick = vi.fn();
    render(<HeaderIconButton id="b" icon="delete" label={LABEL} disabledReason={REASON} onClick={onClick} />);
    const button = screen.getByRole('button', { name: LABEL });
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(button.hasAttribute('disabled')).toBe(false);
    const classes = button.className.split(' ');
    expect(classes).toContain('aria-disabled:text-ui-state-disabled-label');
    expect(classes).toContain('aria-disabled:after:!opacity-0');
    act(() => button.focus());
    expect(document.activeElement).toBe(button);
    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('shows the reason as its tooltip, in place of the label', () => {
    render(<HeaderIconButton id="b" icon="delete" label={LABEL} disabledReason={REASON} />);
    fireEvent.mouseEnter(screen.getByRole('button', { name: LABEL }));
    expect(screen.getByRole('tooltip')).toHaveTextContent(REASON);
  });

  it('acts as before without a reason: no aria-disabled, the label as its tooltip, a press runs', () => {
    const onClick = vi.fn();
    render(<HeaderIconButton id="b" icon="delete" label={LABEL} onClick={onClick} />);
    const button = screen.getByRole('button', { name: LABEL });
    expect(button.hasAttribute('aria-disabled')).toBe(false);
    expect(button.className).not.toContain('aria-disabled:text-ui-state-disabled-label');
    fireEvent.mouseEnter(button);
    expect(screen.getByRole('tooltip')).toHaveTextContent(LABEL);
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});

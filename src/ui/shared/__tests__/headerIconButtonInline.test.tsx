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

// `look="inline"`: an icon action that follows a label as one unit with it (a view tab's More)
// is a look of the icon button owner, not a hand-rolled button: no circle, fill or state layer, muted ink at rest, a
// 20px by 36px target with a 36px reach, and the owner's tooltip, `disabledReason`, `pressed` and touch reach.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ACC_INLINE_ACTION, HeaderIconButton } from '../HeaderIconButton.tsx';

afterEach(cleanup);

const LABEL = 'More for Ops';

describe('HeaderIconButton look="inline"', () => {
  it('keeps the action look by default: the kit button with its state layer', () => {
    render(<HeaderIconButton id="b" icon="more_vert" label={LABEL} />);
    const cls = screen.getByRole('button', { name: LABEL }).className.split(/\s+/);
    expect(cls).toContain('ui-state-layer');
    expect(cls).not.toContain('w-5');
  });

  it('draws no circle, fill or state layer: muted at rest, full ink on hover, focus and open, a 36px reach', () => {
    const onClick = vi.fn();
    render(<HeaderIconButton id="b" icon="more_vert" label={LABEL} look="inline" aria-expanded={false} onClick={onClick} />);
    const button = screen.getByRole('button', { name: LABEL });
    const cls = button.className.split(/\s+/);
    expect(cls).toEqual(expect.arrayContaining(ACC_INLINE_ACTION.split(' ')));
    expect(cls).toEqual(
      expect.arrayContaining(['h-9', 'w-5', 'text-ui-on-surface-variant', 'hover:text-ui-on-surface', 'aria-expanded:text-ui-on-surface', 'focus-visible:text-ui-on-surface', 'after:w-9', 'acc-touch-coarse']),
    );
    expect(cls.some((c) => c === 'ui-state-layer' || /(^|:)bg-/.test(c))).toBe(false);
    expect(button.querySelector('span')?.style.fontSize || button.querySelector('span')?.getAttribute('style') || '').toContain('20');
    fireEvent.mouseEnter(button);
    expect(screen.getByRole('tooltip')).toHaveTextContent(LABEL);
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('takes the owner’s pressed state: full ink and no tooltip while its popup is open', () => {
    render(<HeaderIconButton id="b" icon="more_vert" label={LABEL} look="inline" pressed />);
    const button = screen.getByRole('button', { name: LABEL });
    expect(button.className.split(/\s+/)).toContain('!text-ui-on-surface');
    fireEvent.mouseEnter(button);
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('takes the owner’s disabledReason: aria-disabled, the reason as its tooltip, a press does nothing', () => {
    const onClick = vi.fn();
    render(<HeaderIconButton id="b" icon="more_vert" label={LABEL} look="inline" disabledReason="Not now" onClick={onClick} />);
    const button = screen.getByRole('button', { name: LABEL });
    expect(button.getAttribute('aria-disabled')).toBe('true');
    fireEvent.mouseEnter(button);
    expect(screen.getByRole('tooltip')).toHaveTextContent('Not now');
    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });
});

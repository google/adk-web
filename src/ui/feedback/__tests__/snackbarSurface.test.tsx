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

// Guards the product toast: the surface snackbar floats on the level-1 elevation
// token, which deepens in dark (`shadow-ui-1`: 4% light, 28% dark), and its 36px icon buttons draw 20px glyphs on the
// Icon ramp, with no call-site weight (icons-states-hover 2a and 2c).
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { UI_OPTICAL_BALANCE, uiIconWeight } from '../../../styles/Icons.tsx';
import { ACC_ACTION_GLYPH } from '../../shared/HeaderIconButton.tsx';
import { BUTTON_DISMISS } from '../../../copy.ts';
import { SnackbarSurface } from '../Snackbar.tsx';

afterEach(cleanup);

describe('SnackbarSurface', () => {
  it('floats on the level-1 elevation token, not the light-only shadow', () => {
    const { container } = render(<SnackbarSurface message="Saved" />);
    const toast = container.firstElementChild as HTMLElement;
    expect(toast.className.split(' ')).toContain('shadow-ui-1');
    expect(toast.className).not.toContain('shadow-elevation-1');
  });

  it('draws its action and dismiss glyphs at 20px on the ramp weight', () => {
    const { container } = render(<SnackbarSurface message="Saved" actionIcon="undo" onActionIconClick={() => {}} showDismiss onDismiss={() => {}} />);
    const glyphs = [...(container.firstElementChild as HTMLElement).querySelectorAll<HTMLElement>('button [aria-hidden="true"]')];
    expect(glyphs.map((g) => g.textContent)).toEqual(['undo', 'close']);
    for (const g of glyphs) {
      const name = g.textContent ?? '';
      const expectedWeight = uiIconWeight(ACC_ACTION_GLYPH) + (UI_OPTICAL_BALANCE[name]?.weight ?? 0);
      expect(g.style.fontSize).toBe(`${ACC_ACTION_GLYPH}px`);
      expect(g.style.fontVariationSettings).toContain(`'wght' ${expectedWeight}`);
    }
    expect(screen.getByRole('button', { name: BUTTON_DISMISS })).toBeTruthy();
  });

  it('is no live region: the toast host announces each message once (F-09)', () => {
    const { container } = render(<SnackbarSurface message="Saved" />);
    const box = container.firstElementChild as HTMLElement;
    expect(box.getAttribute('role')).toBeNull();
    expect(box.getAttribute('aria-live')).toBeNull();
  });
});

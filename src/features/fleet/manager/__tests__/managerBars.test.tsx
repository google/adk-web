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

// Manager proportion bars own their palette: the one largest row in the accent, the others a
// lighter step, status ink only for a row's own state.
import React from 'react';
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ManagerBars, type ManagerBarItem } from '../ManagerParts.tsx';
import { VIZ_INK } from '../../../../ui/shared/dataviz/viz.ts';

const row = (id: string, count: number, extra: Partial<ManagerBarItem> = {}): ManagerBarItem => ({
  id,
  label: id,
  count,
  value: String(count),
  ...extra,
});

function fills(rows: ManagerBarItem[]) {
  const { container } = render(<ManagerBars id="bars" rows={rows} />);
  const els = [...container.querySelectorAll<HTMLElement>('[data-bar-fill]')];
  return { container, els, colors: els.map((el) => el.style.backgroundColor) };
}

describe('ManagerBars colors', () => {
  it('draws the lead row in the accent and the others a lighter step', () => {
    const { els, colors } = fills([row('a', 9), row('b', 4), row('c', 2)]);
    expect(colors).toEqual([VIZ_INK.accent, VIZ_INK.accentStep, VIZ_INK.accentStep]);
    expect(els[0].hasAttribute('data-bar-lead')).toBe(true);
    expect(els[1].hasAttribute('data-bar-lead')).toBe(false);
  });

  it('gives a tie at the top no lead', () => {
    const { container, colors } = fills([row('a', 5), row('b', 5), row('c', 2)]);
    expect(colors.every((c) => c === VIZ_INK.accentStep)).toBe(true);
    expect(container.querySelector('[data-bar-lead]')).toBeNull();
  });

  it('paints a row with a state in its status ink', () => {
    const { els, colors } = fills([row('a', 9), row('b', 4, { state: 'warn' })]);
    expect(colors[1]).toBe(VIZ_INK.warning);
    expect(els[1].getAttribute('data-bar-state')).toBe('warn');
    expect(colors[0]).toBe(VIZ_INK.accent);
  });

  it('keeps the 12% ink track', () => {
    const { els } = fills([row('a', 9), row('b', 4)]);
    expect((els[0].parentElement as HTMLElement).style.backgroundColor).toBe(VIZ_INK.track);
  });

  it('gives the accent lead to the largest named item and draws unattributed rows in neutral ink', () => {
    const { els, colors } = fills([
      row('gemini-4-hydrogen', 2),
      row('gemini-2.5-flash-lite', 1),
      row('Other / not attributed', 96, { unattributed: true }),
    ]);
    expect(colors).toEqual([VIZ_INK.accent, VIZ_INK.accentStep, VIZ_INK.secondary]);
    expect(els[0].hasAttribute('data-bar-lead')).toBe(true);
    expect(els[2].hasAttribute('data-bar-lead')).toBe(false);
    expect(els[2].hasAttribute('data-bar-unattributed')).toBe(true);
  });
});

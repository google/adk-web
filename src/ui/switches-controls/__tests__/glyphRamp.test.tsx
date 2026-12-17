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

// Guards that a control's glyph takes its weight from the
// Icon ramp for its size, never from a call-site `fontVariationSettings` wght or opsz. The checkbox tick drew 300 at
// 20px (ramp 320). The kit RadioButton (radio glyph 200 at 24px, ramp 300) was deleted with ListItem, its
// only importer.
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { Icon, uiIconWeight } from '../../../styles/Icons.tsx';
import { Checkbox } from '../Checkbox.tsx';

afterEach(cleanup);

const LABEL = 'Pick';

const glyphOf = (root: HTMLElement) => root.querySelector<HTMLElement>('[aria-hidden="true"].ui-symbols, [aria-hidden="true"].material-symbols-rounded')!;
const weightOf = (el: HTMLElement) => Number(/'wght' (\d+)/.exec(el.style.fontVariationSettings)?.[1]);

describe('control glyphs follow the Icon ramp', () => {
  it.each([
    ['m', 24],
    ['s', 20],
  ] as const)('a checked %s checkbox draws its tick at %ipx on the ramp weight', (size, px) => {
    const { container } = render(<Checkbox checked onChange={() => {}} size={size} aria-label={LABEL} />);
    const tick = glyphOf(container);
    expect(tick.textContent).toBe('check_small');
    expect(tick.style.fontSize).toBe(`${px}px`);
    expect(weightOf(tick)).toBe(uiIconWeight(px));
    expect(tick.style.fontVariationSettings).not.toContain("'opsz' 24");
  });

  it('an indeterminate checkbox draws its dash as a bare 20px Icon does (the ramp, with its font offset)', () => {
    const { container } = render(<Checkbox checked indeterminate onChange={() => {}} size="s" aria-label={LABEL} />);
    const dash = glyphOf(container);
    expect(dash.textContent).toBe('remove');
    const bare = glyphOf(render(<Icon size={20}>remove</Icon>).container);
    expect(dash.style.fontVariationSettings).toBe(bare.style.fontVariationSettings);
  });
});

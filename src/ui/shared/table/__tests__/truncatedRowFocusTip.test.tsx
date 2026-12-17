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

// The row-focus tooltip of a cut cell (`TruncatedText` with `open`, the Traces table's asked cell) obeys the tooltip
// rules (review wave4-xfamily XJ-05): Escape takes it down and focus stays on the row, a scroll takes it down, and it
// is the page's one tooltip: a hovered tooltip takes it down, and it takes a hovered one down.
import React, { useState } from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TruncatedText } from '../TruncatedText.tsx';
import { Tooltip } from '../../../tooltip/Tooltip.tsx';
import { resetTooltipsForTests } from '../../../tooltip/tooltipWarmth.ts';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { hover, press, settle } from '../../../../sdk/testing/input.ts';

const run = (step: () => Promise<void>) => act(step);
const ASKED = 'What is the refund window for a gift card bought abroad?';
const HINT = 'Back to Home';

/** A trace row as the Traces table draws it: the row is the Tab stop, the cut cell shows its tip while it has focus. */
const Row: React.FC = () => {
  const [focused, setFocused] = useState(false);
  return (
    <div>
      <button id="other" type="button" aria-label={HINT}>
        x
      </button>
      <Tooltip content={HINT} placement="top">
        <button id="hinted" type="button" aria-label={HINT}>
          y
        </button>
      </Tooltip>
      <div id="row" role="link" tabIndex={0} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}>
        <TruncatedText id="asked" text={ASKED} focusable={false} open={focused} />
      </div>
    </div>
  );
};

/** Every tooltip on the page: one hidden by a style but still mounted counts, since the next render shows it again. */
const tips = () => [...document.querySelectorAll('[role="tooltip"]')].map((t) => t.textContent);
const focusRow = async () => {
  act(() => document.getElementById('row')!.focus());
  await settle(run);
};

beforeEach(() => {
  Object.defineProperty(HTMLElement.prototype, 'scrollWidth', { configurable: true, get: () => 180 });
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 90 });
  resetTooltipsForTests();
});
afterEach(cleanup);

describe('a cut cell\u2019s row-focus tooltip obeys the tooltip rules (XJ-05)', () => {
  const mount = () =>
    render(
      <ThemeProvider>
        <Row />
      </ThemeProvider>,
    );

  it('Escape takes it down and focus stays on the row; the next focus shows it again', async () => {
    mount();
    await focusRow();
    expect(tips()).toEqual([ASKED]);
    await press(document, 'Escape', run);
    expect(tips()).toEqual([]);
    expect(document.activeElement?.id).toBe('row');
    act(() => document.getElementById('other')!.focus());
    await settle(run);
    await focusRow();
    expect(tips()).toEqual([ASKED]);
  });

  it('a scroll takes it down', async () => {
    mount();
    await focusRow();
    expect(tips()).toEqual([ASKED]);
    await run(async () => {
      document.dispatchEvent(new Event('scroll', { bubbles: true }));
    });
    await settle(run);
    expect(tips()).toEqual([]);
  });

  it('a hovered tooltip takes it down: one tooltip at a time', async () => {
    mount();
    await focusRow();
    await hover(document.getElementById('hinted')!, {}, run);
    await settle(run);
    expect(tips()).toEqual([HINT]);
  });

  it('focus on the row takes a hovered tooltip down: one tooltip at a time', async () => {
    mount();
    await hover(document.getElementById('hinted')!, {}, run);
    await settle(run);
    expect(tips()).toEqual([HINT]);
    await focusRow();
    expect(tips()).toEqual([ASKED]);
  });
});

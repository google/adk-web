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

// A Status card that a press or Enter opened (the `HoverTrigger` card,
// `aria-haspopup="dialog"`) goes away at once when the page scrolls, as every hover surface does.
// On the baseline the pinned card stayed and came off its cell. What closes it: a pinned card still takes
// the page's one hover slot (`FleetHoverProvider.open` -> `useHover.show` -> `claimAccHover`), and the slot's scroll
// listener (`sdk/core/popups/hover.ts`, `installHover`) lets its holder go. A scroll inside the card itself keeps it.
import React from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { pointer, press } from '../../../../sdk/testing/input.ts';
import { resetAccHoverForTests } from '../../../../ui/shared/calm/hover.ts';
import { resetTooltipsForTests } from '../../../../ui/tooltip/tooltipWarmth.ts';
import { SDK_HOVER_TEST as T } from '../../../../copy/sdkHover.ts';
import { FleetHoverProvider, HoverTrigger } from '../FleetHoverCard.tsx';

const run = (step: () => Promise<void>) => act(step);
const trigger = () => document.querySelector<HTMLButtonElement>('[data-fleet-hover="status-a"]')!;
/** The card on screen: null once it left, or once the slot hid it. */
const card = () => {
  const el = document.querySelector<HTMLElement>('[data-fleet-hovercard="status-a"]');
  return el && !el.hasAttribute('data-acc-hover-gone') ? el : null;
};

const Status: React.FC = () => (
  <ThemeProvider>
    <FleetHoverProvider>
      <div data-test="scroller" style={{ overflow: 'auto', height: 40 }}>
        <HoverTrigger
          hoverKey="status-a"
          label={T.deploy}
          card={() => (
            <div data-test="card-body" style={{ overflow: 'auto', maxHeight: 40 }}>
              <p>{T.failed}</p>
              <button type="button">{T.retry}</button>
            </div>
          )}
        >
          {T.deploy}
        </HoverTrigger>
      </div>
    </FleetHoverProvider>
  </ThemeProvider>
);

beforeEach(() => {
  resetAccHoverForTests();
  resetTooltipsForTests();
});
afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

const scroll = (target: EventTarget) => act(async () => void target.dispatchEvent(new Event('scroll')));

describe('w4-lead-01: a pressed-open Status card leaves on a page scroll', () => {
  it('a press opens the card; a page scroll takes it down at once and the trigger reads collapsed', async () => {
    render(<Status />);
    await pointer(trigger(), {}, run);
    expect(card(), 'the press opens the card').not.toBeNull();
    expect(card()!.getAttribute('role')).toBe('dialog');
    expect(trigger().getAttribute('aria-expanded')).toBe('true');

    await scroll(window);
    expect(card(), 'gone at once on the scroll').toBeNull();
    expect(trigger().getAttribute('aria-expanded')).toBe('false');
  });

  it('a scroll of a region the trigger sits in takes it down too', async () => {
    render(<Status />);
    await pointer(trigger(), {}, run);
    expect(card()).not.toBeNull();
    await scroll(document.querySelector('[data-test="scroller"]')!);
    expect(card()).toBeNull();
    expect(trigger().getAttribute('aria-expanded')).toBe('false');
  });

  it('Enter opens the card with focus inside; a page scroll takes it down at once', async () => {
    render(<Status />);
    trigger().focus();
    await press(document, 'Enter', run);
    expect(card(), 'Enter opens the card').not.toBeNull();
    expect(card()!.contains(document.activeElement), 'focus on its first control').toBe(true);
    expect(trigger().getAttribute('aria-expanded')).toBe('true');

    await scroll(window);
    expect(card()).toBeNull();
    expect(trigger().getAttribute('aria-expanded')).toBe('false');
  });

  it('a scroll inside the card itself keeps it', async () => {
    render(<Status />);
    await pointer(trigger(), {}, run);
    expect(card()).not.toBeNull();
    await scroll(document.querySelector('[data-test="card-body"]')!);
    expect(card(), 'a long card scrolls without closing').not.toBeNull();
    expect(trigger().getAttribute('aria-expanded')).toBe('true');
  });
});

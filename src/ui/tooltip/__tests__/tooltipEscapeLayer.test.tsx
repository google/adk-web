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


// One Escape closes the
// top float only. A kit tooltip or a kit hover card open inside a dialog closes on the first Escape; the dialog stays and
// focus does not move; the next Escape closes the dialog. Escape an input method composes closes nothing.
import React, { useState } from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { hover, press } from '../../../sdk/testing/input.ts';
import { Dialog } from '../../overlays/Dialog.tsx';
import { HoverCard, useHoverCard } from '../../shared/calm/hoverCard.tsx';
import { resetAccHoverForTests } from '../../shared/calm/hover.ts';
import { Tooltip } from '../Tooltip.tsx';
import { resetTooltipsForTests } from '../tooltipWarmth.ts';
import { SDK_HOVER_TEST as T } from '../../../copy/sdkHover.ts';

const run = (step: () => Promise<void>) => act(step);
const tip = () => document.querySelector<HTMLElement>('[role="tooltip"]');
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
const kitCard = () => document.querySelector<HTMLElement>('[data-kit-card]:not([data-acc-hover-gone])');
const wait = (ms: number) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));

beforeEach(() => {
  closes = 0;
  resetAccHoverForTests();
  resetTooltipsForTests();
});
afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

const CardInDialog: React.FC = () => {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const card = useHoverCard();
  return (
    <>
      <button type="button" ref={setAnchor} data-test="owner" onPointerEnter={(e) => card.enter(e.currentTarget)} onPointerLeave={card.leave}>
        {T.owner}
      </button>
      {card.open && anchor && (
        <HoverCard title={T.owner} anchor={anchor} marker="data-kit-card" onPointerEnter={card.hold} onPointerLeave={card.leave}>
          {T.ownerBody}
        </HoverCard>
      )}
    </>
  );
};

let closes = 0;
const Host: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [open, setOpen] = useState(true);
  return (
    <ThemeProvider>
      <Dialog
        open={open}
        onClose={() => {
          closes += 1;
          setOpen(false);
        }}
        title={T.deploy}
      >
        {children}
      </Dialog>
    </ThemeProvider>
  );
};

describe('XH-05: Escape closes the top float only', () => {
  it('a kit tooltip in a dialog: the first Escape closes the tip, the dialog stays, focus stays; the next closes the dialog', async () => {
    render(
      <Host>
        <Tooltip content={T.pin}>
          <button type="button" data-test="pin">
            {T.pin}
          </button>
        </Tooltip>
      </Host>,
    );
    await wait(50);
    const pin = document.querySelector<HTMLElement>('[data-test="pin"]')!;
    pin.focus();
    await hover(pin, {}, run);
    expect(tip()?.textContent).toBe(T.pin);
    await press(document, 'Escape', run);
    expect(tip(), 'the tip is gone').toBeNull();
    expect(closes, 'the dialog was not asked to close').toBe(0);
    await wait(400);
    expect(dialog(), 'the dialog stays').not.toBeNull();
    expect(document.activeElement, 'focus stays').toBe(pin);
    await press(document, 'Escape', run);
    await wait(400);
    expect(closes).toBe(1);
    expect(dialog(), 'the next Escape closes the dialog').toBeNull();
  });

  it('a kit hover card in a dialog: the first Escape closes the card, the dialog stays; the next closes the dialog', async () => {
    render(
      <Host>
        <CardInDialog />
      </Host>,
    );
    await wait(50);
    const owner = document.querySelector<HTMLElement>('[data-test="owner"]')!;
    owner.focus();
    await hover(owner, {}, run);
    expect(kitCard()).not.toBeNull();
    await press(document, 'Escape', run);
    expect(kitCard(), 'the card is gone').toBeNull();
    expect(closes, 'the dialog was not asked to close').toBe(0);
    await wait(400);
    expect(dialog(), 'the dialog stays').not.toBeNull();
    expect(document.activeElement).toBe(owner);
    await press(document, 'Escape', run);
    await wait(400);
    expect(dialog()).toBeNull();
  });

  it('an Escape an input method composes closes neither the tip nor the card', async () => {
    render(
      <ThemeProvider>
        <Tooltip content={T.pin}>
          <button type="button" data-test="pin">
            {T.pin}
          </button>
        </Tooltip>
      </ThemeProvider>,
    );
    const pin = document.querySelector<HTMLElement>('[data-test="pin"]')!;
    await hover(pin, {}, run);
    expect(tip()).not.toBeNull();
    await act(async () => {
      pin.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true, isComposing: true }));
    });
    expect(tip(), 'composing: the tip stays').not.toBeNull();
    await press(document, 'Escape', run);
    expect(tip()).toBeNull();
  });
});

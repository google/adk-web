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

// A kit hover float and a rich tooltip opened inside a Dialog belong to
// it. Each binds its layer with its anchor (`bindLayer`'s `anchor`), so the dialog's focus trap counts a
// control in the card as inside: focus lands and stays there, the card is not made inert, and Escape still closes the
// card first, with the dialog left open (the lead default after wave3-xfamily XH-05).
import React, { useState } from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { Dialog } from '../../../overlays/Dialog.tsx';
import { hover, press } from '../../../../sdk/testing/input.ts';
import { resetTooltipsForTests } from '../../../tooltip/tooltipWarmth.ts';
import { Tooltip } from '../../../tooltip/Tooltip.tsx';
import { resetAccHoverForTests } from '../hover.ts';
import { HoverFloat, hoverUnder, useHoverCard } from '../hoverCard.tsx';
import { SDK_HOVER_TEST as T } from '../../../../copy/sdkHover.ts';

const run = (step: () => Promise<void>) => act(step);
const tick = (ms = 30) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));
const byTest = (name: string) => document.querySelector<HTMLElement>(`[data-test="${name}"]`);

beforeEach(() => {
  resetAccHoverForTests();
  resetTooltipsForTests();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

const KitCardInDialog: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const hc = useHoverCard();
  return (
    <Dialog open onClose={onClose} title={T.owner}>
      <button type="button" data-test="first">
        {T.pin}
      </button>
      <button type="button" ref={setAnchor} data-test="owner" onFocus={() => hc.show()}>
        {T.owner}
      </button>
      {hc.open && anchor && (
        <HoverFloat anchor={anchor} place={(own, a) => hoverUnder(own, a)} describes={false} data-test="card">
          <button type="button" data-test="chat">
            {T.chat}
          </button>
        </HoverFloat>
      )}
    </Dialog>
  );
};

describe('XJ-02: a kit hover float inside a Dialog', () => {
  it('focus moved to the card’s action lands and stays; the card is not inert', async () => {
    render(
      <ThemeProvider>
        <KitCardInDialog onClose={() => undefined} />
      </ThemeProvider>,
    );
    await tick();
    await act(async () => byTest('owner')!.focus());
    await tick(20);
    expect(byTest('card'), 'the card shows').not.toBeNull();
    await act(async () => byTest('chat')!.focus());
    await tick(20);
    expect(document.activeElement, 'focus stays on the card’s action').toBe(byTest('chat'));
    expect(byTest('card')!.closest('[inert]'), 'the card is not inert').toBeNull();
  });

  it('Escape with focus in the card closes the card first; the dialog stays open', async () => {
    const onClose = vi.fn();
    render(
      <ThemeProvider>
        <KitCardInDialog onClose={onClose} />
      </ThemeProvider>,
    );
    await tick();
    await act(async () => byTest('owner')!.focus());
    await tick(20);
    await act(async () => byTest('chat')!.focus());
    await tick(20);
    await press(document, 'Escape', run);
    expect(byTest('card') === null || byTest('card')!.hasAttribute('data-acc-hover-gone'), 'the card is gone').toBe(true);
    expect(onClose, 'the dialog stays').not.toHaveBeenCalled();
  });
});

describe('XJ-02: a rich tooltip inside a Dialog', () => {
  it('a pointer opened the tip and pressed its action: focus lands on the action and stays', async () => {
    render(
      <ThemeProvider>
        <Dialog open onClose={() => undefined} title={T.owner}>
          <button type="button" data-test="first">
            {T.pin}
          </button>
          <Tooltip
            rich
            content={T.ownerBody}
            actions={
              <button type="button" data-test="tip-action">
                {T.chat}
              </button>
            }
          >
            <button type="button" data-test="owner">
              {T.owner}
            </button>
          </Tooltip>
        </Dialog>
      </ThemeProvider>,
    );
    await tick();
    // A pointer opens the rich tip and travels onto it; a press on its action gives that action focus.
    await hover(byTest('owner')!, {}, run);
    await tick(50);
    const action = byTest('tip-action');
    expect(action, 'the rich tip shows on a rest').not.toBeNull();
    await act(async () => action!.focus());
    await tick(20);
    expect(document.activeElement, 'focus stays on the tip’s action').toBe(action);
    expect(action!.closest('[inert]')).toBeNull();
  });
});

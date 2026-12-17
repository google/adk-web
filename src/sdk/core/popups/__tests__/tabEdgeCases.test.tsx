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

// Popup edge cases: a WebKit Tab that skips a trap's buttons and Tab
// out of a popover that opened without a trigger.
import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { press, settle } from '../../../testing/input.ts';
import { usePopup } from '../../../react/usePopup.ts';
import { trapFocus } from '../modal.ts';
import { popoverPreset } from '../presets.ts';

const run = (step: () => Promise<void>) => act(step);
const wait = (ms: number) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));

afterEach(async () => {
  cleanup();
  await wait(10);
  document.body.innerHTML = '';
});

describe('a trap when WebKit Tab skips its buttons (UI SDK #1021)', () => {
  it('brings focus back to the first stop when Tab from the last field drops it on the page', async () => {
    const outside = document.body.appendChild(document.createElement('button'));
    const el = document.body.appendChild(document.createElement('div'));
    el.innerHTML = '<input id="name" aria-label="Name"><button id="cancel" type="button">Cancel</button><button id="save" type="button">Save</button>';
    const release = trapFocus(el);
    const field = el.querySelector<HTMLInputElement>('#name')!;
    field.focus();
    // WebKit's default Tab moves only between text fields: from the last one it skips the buttons and leaves the page's
    // focus on the body. jsdom moves no focus, so the test sends the keydown and drops focus as WebKit does.
    const down = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    field.dispatchEvent(down);
    expect(down.defaultPrevented).toBe(false);
    field.blur();
    await wait(5);
    expect(document.activeElement?.id).toBe('name');
    release();
    outside.remove();
  });

  it('leaves a Tab that stays inside alone', async () => {
    const el = document.body.appendChild(document.createElement('div'));
    el.innerHTML = '<input id="name" aria-label="Name"><button id="save" type="button">Save</button>';
    const release = trapFocus(el);
    el.querySelector<HTMLInputElement>('#name')!.focus();
    await press(document, 'Tab');
    await wait(5);
    expect(document.activeElement?.id).toBe('save');
    release();
  });
});

// Test fixtures, not product copy.
const T = { open: 'Open', next: 'Next', details: 'Details', inner: 'Inner' };

/** A popover opened from a page button that is not its trigger (a command, a shortcut). */
const Untriggered: React.FC = () => {
  const [open, setOpen] = useState(false);
  const pop = usePopup(popoverPreset, { open, onOpenChange: (next) => setOpen(next) });
  return (
    <>
      <button id="opener" type="button" onClick={() => setOpen(true)}>
        {T.open}
      </button>
      <button id="next" type="button">
        {T.next}
      </button>
      {pop.mounted &&
        createPortal(
          <div {...pop.props('content')} aria-label={T.details}>
            <button id="inner" type="button">
              {T.inner}
            </button>
          </div>,
          document.body,
        )}
    </>
  );
};

describe('Tab out of a popover with no trigger (UI SDK #1092)', () => {
  it('goes on from where it opened', async () => {
    render(<Untriggered />);
    await act(async () => document.getElementById('opener')!.focus());
    await press(document, 'Enter', run);
    await settle(run);
    expect(document.activeElement?.id).toBe('inner');
    await press(document, 'Tab', run);
    await wait(20);
    expect(document.querySelector('[aria-label="Details"]')).toBeNull();
    expect(document.activeElement?.id).toBe('next');
  });
});

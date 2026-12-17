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

// When the trigger's row left the page, the author's pick (`restore`'s `fallback`,
// a popup's `finalFocus` function) wins over the same control in the next row; the next row stays ahead of the default
// (`defaultTarget`: the modal now on top), which a confirm opened over a dialog needs.
import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { createFocusReturn } from '../focusReturn.ts';
import { usePopup } from '../../../react/usePopup.ts';
import { dialogPreset } from '../presets.ts';
import { pointer } from '../../../testing/input.ts';
import { resetInputTracking } from '../../kernel/index.ts';

const run = (step: () => Promise<void>) => act(step);
const wait = (ms: number) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));
// Test fixtures, not product copy.
const T = { remove: 'Remove', pick: 'pick' };
const $ = (selector: string) => document.querySelector<HTMLElement>(selector)!;

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  resetInputTracking();
});

const rows = () => {
  document.body.innerHTML = '<ul><li id="r1"><button id="b1"></button></li><li id="r2"><button id="b2"></button></li></ul><button id="pick"></button><div id="panel" tabindex="-1"></div>';
};

describe('V5F-05: the author pick wins over the neighbor row', () => {
  it('restore({ fallback }) lands on the pick after the row left (the review probe)', () => {
    rows();
    const focusReturn = createFocusReturn();
    focusReturn.capture($('#b1'));
    $('#r1').remove();
    focusReturn.restore({ fallback: () => $('#pick') });
    expect(document.activeElement).toBe($('#pick'));
  });

  it('the neighbor row stays ahead of the default target', () => {
    rows();
    const focusReturn = createFocusReturn();
    focusReturn.capture($('#b1'));
    $('#r1').remove();
    focusReturn.restore({ defaultTarget: () => $('#panel') });
    expect(document.activeElement).toBe($('#b2'));
  });

  it('a dialog with a finalFocus function, opened from a row that leaves, returns focus to the pick', async () => {
    const Page: React.FC = () => {
      const [names, setNames] = useState(['alpha', 'beta']);
      const [open, setOpen] = useState(false);
      const popup = usePopup(dialogPreset, { open, onOpenChange: setOpen, finalFocus: () => document.getElementById('pick') });
      return (
        <>
          <ul>
            {names.map((name) => (
              <li key={name}>
                <button type="button" data-row={name} {...(name === 'alpha' ? popup.props('trigger') : {})}>
                  {name}
                </button>
              </li>
            ))}
          </ul>
          <button type="button" id="pick">
            {T.pick}
          </button>
          {popup.mounted &&
            createPortal(
              <div {...popup.props('content')}>
                <h2 {...popup.props('title')}>{T.remove}</h2>
                <button
                  type="button"
                  id="confirm"
                  onClick={() => {
                    setNames((list) => list.filter((n) => n !== 'alpha'));
                    setOpen(false);
                  }}
                >
                  {T.remove}
                </button>
              </div>,
              document.body,
            )}
        </>
      );
    };
    render(<Page />);
    await pointer($('[data-row="alpha"]'), {}, run);
    expect($('#confirm')).toBeTruthy();
    await pointer($('#confirm'), {}, run);
    await wait(400);
    expect(document.activeElement).toBe($('#pick'));
  });
});

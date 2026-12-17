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

// An open layer takes Escape before a page shortcut, even when the shortcut listened first.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { press } from '../../../testing/input.ts';
import { bindLayer } from '../../popups/bindLayer.ts';
import { bindShortcuts } from '../shortcuts.ts';

const cleanups: (() => void)[] = [];
afterEach(() => {
  cleanups.splice(0).reverse().forEach((stop) => stop());
  document.body.innerHTML = '';
});

/** A non-modal layer (a popover) bound after the page's shortcuts. */
function openLayer() {
  const el = document.body.appendChild(document.createElement('div'));
  const onDismiss = vi.fn();
  cleanups.push(bindLayer(el, { onDismiss }));
  return onDismiss;
}

describe('Escape with a page shortcut and an open layer (UI SDK #1028)', () => {
  it('goes to the layer, not to a shortcut bound earlier in the capture phase', async () => {
    const shortcut = vi.fn();
    cleanups.push(bindShortcuts(window, [{ keys: 'escape', run: shortcut }], { capture: true }));
    const onDismiss = openLayer();
    await press(document, 'Escape');
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(shortcut).not.toHaveBeenCalled();
  });

  it('goes to the layer when focus is on the page outside it, as the product binds its Escape shortcuts', async () => {
    const shortcut = vi.fn();
    cleanups.push(bindShortcuts(window, [{ keys: 'escape', run: shortcut, preventDefault: false }]));
    const page = document.body.appendChild(document.createElement('button'));
    page.focus();
    const onDismiss = openLayer();
    await press(document, 'Escape');
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(shortcut).not.toHaveBeenCalled();
  });

  it('reaches the shortcut again once the layer is gone', async () => {
    const shortcut = vi.fn();
    cleanups.push(bindShortcuts(window, [{ keys: 'escape', run: shortcut }], { capture: true }));
    openLayer();
    cleanups.pop()!();
    await press(document, 'Escape');
    expect(shortcut).toHaveBeenCalledTimes(1);
  });
});

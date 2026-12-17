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

// On the layer stack: a submenu opened by hover leaves focus on its row in the parent menu, and
// Escape closes the submenu first. Passes on our stack; kept as the guard for nested menus.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { press } from '../../../testing/input.ts';
import { bindLayer } from '../bindLayer.ts';

const cleanups: (() => void)[] = [];
afterEach(() => {
  cleanups.splice(0).reverse().forEach((stop) => stop());
  document.body.innerHTML = '';
});

function menu() {
  const el = document.body.appendChild(document.createElement('div'));
  el.innerHTML = '<button type="button">Share</button>';
  const onDismiss = vi.fn();
  cleanups.push(bindLayer(el, { onDismiss }));
  return { el, row: el.querySelector('button')!, onDismiss };
}

describe('nested layers', () => {
  it('#1007: Escape with focus on the submenu row closes the submenu only', async () => {
    const parent = menu();
    const sub = document.body.appendChild(document.createElement('div'));
    const onSub = vi.fn();
    cleanups.push(bindLayer(sub, { trigger: parent.row, onDismiss: onSub }));
    parent.row.focus();
    await press(document, 'Escape');
    expect(onSub).toHaveBeenCalledTimes(1);
    expect(parent.onDismiss).not.toHaveBeenCalled();
  });
});

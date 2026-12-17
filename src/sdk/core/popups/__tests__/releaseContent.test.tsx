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

// A closed popup lets go of the content it unmounted, so a trigger that stays on the page does
// not keep a closed popup's subtree in memory. Driven on the core instance: React and jsdom keep detached nodes of
// their own for a while, which would hide what the popup holds.
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { afterEach, expect, it } from 'vitest';
import { definePopup, popoverPreset } from '../presets.ts';

setFlagsFromString('--expose-gc');
const gc = runInNewContext('gc') as () => void;
const tick = (ms = 0) => new Promise<void>((resolve) => setTimeout(resolve, ms));

afterEach(() => {
  document.body.innerHTML = '';
});

it('a closed popover lets go of the content it unmounted', async () => {
  const instance = definePopup(popoverPreset).create({ initialFocus: 'none' });
  const trigger = document.body.appendChild(document.createElement('button'));
  const unbindTrigger = instance.bindPart('trigger', '', trigger);
  // The content lives only inside this function, so nothing but the popup can hold it after it returns.
  const showAndClose = async () => {
    const el = document.createElement('div');
    el.innerHTML = '<p>Profile</p>';
    trigger.after(el);
    const unbind = instance.bindPart('content', '', el);
    instance.api.open();
    await tick(10);
    instance.api.close();
    await tick(50);
    expect(instance.store.get().phase).toBe('closed');
    unbind();
    el.remove();
    return new WeakRef(el);
  };
  const content = await showAndClose();
  for (let round = 0; round < 3; round++) {
    gc();
    await tick(5);
  }
  expect(content.deref()).toBeUndefined();
  unbindTrigger();
  instance.destroy();
});

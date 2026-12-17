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

// The registry half: an owner first heard with no element (a standalone
// hook changed by code) takes its element's ref once a change names the element, so `elementOf`, `observe({ within })`
// and an agent's snapshot agree. The test marked "failed before" failed on the earlier code.
import { afterEach, describe, expect, it } from 'vitest';
import { createChange } from '../../kernel/change.ts';
import { createStore } from '../../kernel/store.ts';
import { elementOf, observe, refOf, type ObservedChange } from '../observe.ts';

const stops: (() => void)[] = [];
afterEach(() => {
  stops.splice(0).forEach((stop) => stop());
  document.body.innerHTML = '';
});

describe('XH-14: an owner with no element takes its element ref once one is known', () => {
  it('a code change gives an o ref; a change from a press inside the list gives the list ref (failed before: o ref kept)', () => {
    document.body.innerHTML = '<div role="listbox" id="list"><div role="option" id="opt">A</div></div>';
    const heard: ObservedChange[] = [];
    stops.push(observe((change) => heard.push(change)));
    const store = createStore({ value: 'a' });
    const change = createChange({ store, options: () => ({}) });
    change('value', 'b', { reason: 'imperative' });
    expect(heard[0]!.ref).toMatch(/^o\d+$/);
    expect(elementOf(heard[0]!.ref)).toBeUndefined();
    const press = new MouseEvent('click', { bubbles: true });
    document.getElementById('opt')!.dispatchEvent(press);
    change('value', 'c', { reason: 'item-press', event: press });
    const list = document.getElementById('list')!;
    expect(heard[1]!.ref).toBe(refOf(list));
    expect(elementOf(heard[1]!.ref)).toBe(list);
    // Later code changes keep the element ref.
    change('value', 'd', { reason: 'imperative' });
    expect(heard[2]!.ref).toBe(refOf(list));
  });
});

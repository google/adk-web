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

// The second-family review: one test per finding fixed, each the reviewer's own reproduction where the review gave one. Every test failed on the code it reviewed.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createChange } from '../change.ts';
import { createStore } from '../store.ts';
import { canFocus, tabbables } from '../dom.ts';
import { definePrimitive } from '../primitive.ts';
import { createModal } from '../../popups/modal.ts';
import { bindLayer } from '../../popups/bindLayer.ts';
import { createPresence } from '../../popups/presence.ts';
import { mergeProps } from '../../../react/mergeProps.ts';

afterEach(() => {
  document.body.innerHTML = '';
});

describe('XF-01: the modal trap yields to a kit Dialog above it', () => {
  it('yields focus and Tab to a kit modal dialog opened above an SDK modal', () => {
    document.body.innerHTML = `
      <div id="sdk-modal"><button id="sdk-btn">SDK</button></div>
      <div id="kit-modal" role="dialog" aria-modal="true"><input id="kit-input" /><button id="kit-ok">OK</button></div>
    `;
    const sdkModal = document.getElementById('sdk-modal') as HTMLElement;
    const kitInput = document.getElementById('kit-input') as HTMLElement;
    const release = createModal({ inert: false, scrollLock: false }).hold(sdkModal);
    try {
      kitInput.focus();
      expect(document.activeElement).toBe(kitInput);
      const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
      kitInput.dispatchEvent(tab);
      expect(tab.defaultPrevented).toBe(false);
    } finally {
      release();
    }
  });
});

describe('XF-02: what can take focus', () => {
  it('excludes CSS-hidden controls, hidden inputs and disabled-fieldset controls from canFocus and tabbables', () => {
    document.body.innerHTML = `
      <div id="wrap">
        <button id="visible">Visible</button>
        <button id="disp-none" style="display: none">Hidden</button>
        <div style="display: none"><button id="in-hidden">In a hidden box</button></div>
        <button id="vis-hidden" style="visibility: hidden">Invisible</button>
        <input id="inp-hidden" type="hidden" />
        <fieldset disabled><button id="fs-btn">Disabled by fieldset</button></fieldset>
      </div>
    `;
    expect(tabbables(document.getElementById('wrap')!).map((el) => el.id)).toEqual(['visible']);
    expect(canFocus(document.getElementById('fs-btn'))).toBe(false);
  });
});

describe('XF-04: re-entrant change', () => {
  it('handles re-entrant same-value and redirecting changes inside on<Key>Change', () => {
    type O = { onValueChange?: (v: string) => void };
    type S = { value: string };
    const s1 = createStore<S>({ value: 'a' });
    let change1!: ReturnType<typeof createChange<O, S>>;
    const opts1: O = { onValueChange: (v) => change1('value', v, { reason: 'imperative' }) };
    change1 = createChange<O, S>({ store: s1, options: () => opts1 });
    expect(() => change1('value', 'b', { reason: 'item-press' })).not.toThrow();
    expect(s1.get().value).toBe('b');

    const s2 = createStore<S>({ value: 'a' });
    let change2!: typeof change1;
    const opts2: O = {
      onValueChange: (v) => {
        if (v === 'b') change2('value', 'c', { reason: 'imperative' });
      },
    };
    change2 = createChange<O, S>({ store: s2, options: () => opts2 });
    change2('value', 'b', { reason: 'item-press' });
    expect(s2.get().value).toBe('c');
  });
});

describe('XF-07: focus into a kit Dialog above a layer', () => {
  it('does not dismiss an SDK layer that closes on focus out when focus moves into a kit Dialog above it', () => {
    document.body.innerHTML = `
      <div id="layer"><button id="inside">Inside</button></div>
      <div id="kit" role="dialog" aria-modal="true"><button id="kit-ok">OK</button></div>
    `;
    const onDismiss = vi.fn();
    const unbind = bindLayer(document.getElementById('layer') as HTMLElement, { onDismiss, closeOnFocusOut: true });
    try {
      (document.getElementById('kit-ok') as HTMLElement).focus();
      expect(onDismiss).not.toHaveBeenCalled();
    } finally {
      unbind();
    }
  });
});

describe('XF-10: mergeProps honors the user preventDefault', () => {
  it('skips the part handler when the user handler prevented the default', () => {
    const ours = vi.fn();
    const merged = mergeProps({ onClick: ours }, { onClick: (e: { preventDefault(): void }) => e.preventDefault() });
    const event = new MouseEvent('click', { cancelable: true });
    (merged.onClick as (e: Event) => void)(event);
    expect(ours).not.toHaveBeenCalled();
    const plain = mergeProps({ onClick: ours }, { onClick: () => {} });
    (plain.onClick as (e: Event) => void)(new MouseEvent('click', { cancelable: true }));
    expect(ours).toHaveBeenCalledTimes(1);
  });
});

describe('XF-13: presence never hands out a stale phase', () => {
  it('ends every subscriber on closed, never closed twice, when one calls done() on closing', () => {
    const presence = createPresence({ open: true, exit: 'external' });
    const first: string[] = [];
    const second: string[] = [];
    presence.subscribe((phase) => {
      first.push(phase);
      if (phase === 'closing') presence.done();
    });
    presence.subscribe((phase) => second.push(phase));
    presence.set(false);
    expect(first.at(-1)).toBe('closed');
    expect(second.at(-1)).toBe('closed');
    expect(second.filter((p) => p === 'closed')).toHaveLength(1);
  });
});

describe('XF-14: press ignores modifier chords', () => {
  it('Ctrl+Enter and Meta+Enter on a non-native part press nothing; plain Enter presses', () => {
    const onPress = vi.fn();
    const list = definePrimitive({
      name: 'xf14-list',
      state: () => ({}),
      api: () => ({}),
      parts: (part) => ({ option: part({ role: 'option', focus: 'roving', press: () => onPress() }) }),
    });
    const inst = list.create({});
    const el = document.createElement('div');
    el.tabIndex = -1;
    document.body.append(el);
    const keydown = (init: KeyboardEventInit) => {
      const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, ...init });
      Object.defineProperty(event, 'target', { value: el });
      inst.part('option').handlers.keydown!(event, el);
      return event;
    };
    expect(keydown({ ctrlKey: true }).defaultPrevented).toBe(false);
    keydown({ metaKey: true });
    expect(onPress).not.toHaveBeenCalled();
    keydown({});
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});

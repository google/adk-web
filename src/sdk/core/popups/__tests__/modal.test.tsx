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

// createModal and its pieces (trap, inert, scroll lock) and bindPersistentLayer against plain DOM.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { press } from '../../../testing/input.ts';
import { bindLayer } from '../bindLayer.ts';
import { createModal, inertOutside, lockScroll, modalTrapCount, trapFocus } from '../modal.ts';
import { bindPersistentLayer } from '../persistentLayer.ts';

const cleanups: (() => void)[] = [];
afterEach(() => {
  cleanups.splice(0).reverse().forEach((fn) => fn());
  document.body.innerHTML = '';
  document.documentElement.removeAttribute('style');
});

const html = (markup: string) => {
  document.body.innerHTML = markup;
  return (selector: string) => document.querySelector<HTMLElement>(selector) as HTMLElement;
};

describe('trapFocus', () => {
  it('wraps Tab and Shift+Tab inside, and pulls focus that lands behind back in', async () => {
    const $ = html('<button id="page">page</button><div id="dlg"><button id="a">a</button><button id="b">b</button></div><button id="after">after</button>');
    cleanups.push(trapFocus($('#dlg')));
    $('#b').focus();
    await press(document, 'Tab');
    expect(document.activeElement).toBe($('#a'));
    await press(document, 'Shift+Tab');
    expect(document.activeElement).toBe($('#b'));
    $('#page').focus();
    expect(document.activeElement).toBe($('#a'));
  });

  it('traps only with the topmost modal, and leaves a layer it opened its own Tab', async () => {
    const $ = html('<div id="one"><button id="x">x</button></div><div id="two"><button id="y">y</button><button id="z">z</button></div><div id="menu"><button id="m">m</button></div>');
    cleanups.push(trapFocus($('#one')));
    cleanups.push(trapFocus($('#two')));
    expect(modalTrapCount()).toBe(2);
    // As createPopup binds it: the modal is a layer, so a menu its button opens nests under it.
    cleanups.push(bindLayer($('#two'), { onDismiss: () => {}, modal: true }));
    cleanups.push(bindLayer($('#menu'), { onDismiss: () => {}, trigger: $('#y') }));
    $('#m').focus();
    // Focus in a layer the top modal opened stays there.
    expect(document.activeElement).toBe($('#m'));
    $('#z').focus();
    await press(document, 'Tab');
    expect(document.activeElement).toBe($('#y'));
  });
});

describe('inertOutside', () => {
  it('makes the page beside the modal inert, keeps persistent layers live, and counts holders', () => {
    const $ = html('<main id="main"><button>m</button></main><aside id="panel"><button>p</button></aside><div id="portal"><div id="dlg"></div><p id="sib">x</p></div>');
    cleanups.push(bindPersistentLayer($('#panel')));
    const first = inertOutside($('#dlg'));
    const second = inertOutside($('#dlg'));
    expect($('#main').hasAttribute('inert')).toBe(true);
    expect($('#sib').hasAttribute('inert')).toBe(true);
    expect($('#panel').hasAttribute('inert')).toBe(false);
    expect($('#portal').hasAttribute('inert')).toBe(false);
    first();
    expect($('#main').hasAttribute('inert')).toBe(true);
    second();
    expect($('#main').hasAttribute('inert')).toBe(false);
  });

  it('leaves alone an element that was inert before, and lets go of a persistent layer added while it holds', () => {
    const $ = html('<section id="already" inert></section><main id="main"><div id="toast"></div></main><div id="dlg"></div>');
    const release = inertOutside($('#dlg'));
    expect($('#main').hasAttribute('inert')).toBe(true);
    const unpersist = bindPersistentLayer($('#toast'));
    expect($('#main').hasAttribute('inert')).toBe(false);
    unpersist();
    expect($('#main').hasAttribute('inert')).toBe(true);
    release();
    expect($('#already').hasAttribute('inert')).toBe(true);
    expect($('#main').hasAttribute('inert')).toBe(false);
  });
});

describe('lockScroll', () => {
  it('hides overflow on the first lock and restores it on the last release', () => {
    document.documentElement.style.overflow = 'scroll';
    const a = lockScroll(document);
    const b = lockScroll(document);
    expect(document.documentElement.style.overflow).toBe('hidden');
    a();
    a();
    expect(document.documentElement.style.overflow).toBe('hidden');
    b();
    expect(document.documentElement.style.overflow).toBe('scroll');
  });
});

describe('createModal', () => {
  it('holds trap, inert and scroll lock together, and releases them once', async () => {
    const $ = html('<main id="main"><button>m</button></main><div id="dlg"><button id="a">a</button></div>');
    const modal = createModal();
    const release = modal.hold($('#dlg'));
    expect(modal.held()).toBe(true);
    expect($('#main').hasAttribute('inert')).toBe(true);
    expect(document.documentElement.style.overflow).toBe('hidden');
    $('#a').focus();
    await press(document, 'Tab');
    expect(document.activeElement).toBe($('#a'));
    release();
    release();
    expect(modal.held()).toBe(false);
    expect($('#main').hasAttribute('inert')).toBe(false);
    expect(document.documentElement.style.overflow).toBe('');
    expect(modalTrapCount()).toBe(0);
  });

  it('can leave out each effect', () => {
    const $ = html('<main id="main"></main><div id="dlg"></div>');
    const release = createModal({ inert: false, scrollLock: false }).hold($('#dlg'));
    expect($('#main').hasAttribute('inert')).toBe(false);
    expect(document.documentElement.style.overflow).toBe('');
    expect(modalTrapCount()).toBe(1);
    release();
  });
});

describe('bindPersistentLayer', () => {
  it('keeps presses and focus there from dismissing any layer', () => {
    const $ = html('<div id="pop"><button>in</button></div><aside id="panel"><button id="p">p</button></aside>');
    const onDismiss = vi.fn();
    cleanups.push(bindLayer($('#pop'), { onDismiss, closeOnFocusOut: true }));
    cleanups.push(bindPersistentLayer($('#panel')));
    $('#p').dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, cancelable: true }));
    $('#p').focus();
    expect(onDismiss).not.toHaveBeenCalled();
  });
});

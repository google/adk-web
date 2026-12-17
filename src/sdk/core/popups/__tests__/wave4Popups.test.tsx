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

// The layer stack and the modal effects, one test each, written to fail on the earlier code:
// - a persistent layer inside the app root never exempts the whole app from a modal's inert.
// - one Escape closes one layer: a non-modal layer inside a modal (a tooltip or hover float bound with `bindLayer`)
//   takes Escape first, and focus stays; a side panel (persistent) with focus inside takes its own Escape.
// - `useLayer` nests again when a ref trigger's element changes while active.
import React, { useRef, useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { press } from '../../../testing/input.ts';
import { useLayer } from '../../../react/useLayer.ts';
import { bindLayer } from '../bindLayer.ts';
import { openLayers } from '../layers.ts';
import { createModal } from '../modal.ts';
import { bindPersistentLayer } from '../persistentLayer.ts';

const cleanups: (() => void)[] = [];
afterEach(() => {
  cleanups.splice(0).reverse().forEach((fn) => fn());
  cleanup();
  document.body.innerHTML = '';
  document.documentElement.removeAttribute('style');
});

const html = (markup: string) => {
  document.body.innerHTML = markup;
  return (selector: string) => document.querySelector<HTMLElement>(selector) as HTMLElement;
};
const run = (step: () => Promise<void>) => act(step);

const PAGE = `
  <div id="root">
    <main id="main"><button id="bg">Background</button></main>
    <div id="shell"><nav id="nav"><button id="nav-btn">Nav</button></nav><aside id="side"><button id="side-btn">Side</button></aside></div>
  </div>
  <div id="portal"><div id="modal"><button id="m-btn">Modal</button></div></div>`;

describe('wave3-xfamily XH-03: a persistent layer inside the app root', () => {
  it('a modal makes the rest of the app inert while the persistent layer inside it stays live', () => {
    const $ = html(PAGE);
    cleanups.push(bindPersistentLayer($('#side')));
    cleanups.push(createModal({ scrollLock: false, trap: false }).hold($('#modal')));
    expect($('#bg').closest('[inert]')).not.toBeNull();
    expect($('#nav-btn').closest('[inert]')).not.toBeNull();
    expect($('#side-btn').closest('[inert]')).toBeNull();
    expect($('#m-btn').closest('[inert]')).toBeNull();
  });

  it('a persistent layer that mounts while a modal holds the page frees itself only', () => {
    const $ = html(PAGE);
    const release = createModal({ scrollLock: false, trap: false }).hold($('#modal'));
    cleanups.push(release);
    expect($('#side-btn').closest('[inert]')).not.toBeNull();
    const unbind = bindPersistentLayer($('#side'));
    expect($('#side-btn').closest('[inert]')).toBeNull();
    expect($('#bg').closest('[inert]')).not.toBeNull();
    expect($('#nav-btn').closest('[inert]')).not.toBeNull();
    // It leaves: the whole page is held again.
    unbind();
    expect($('#side-btn').closest('[inert]')).not.toBeNull();
    release();
    expect(document.querySelectorAll('[inert]').length).toBe(0);
  });
});

describe('one Escape closes one layer', () => {
  it('a non-modal layer inside a modal takes Escape first; focus stays; the next Escape closes the modal', async () => {
    const $ = html('<div id="modal"><button id="anchor">Anchor</button><div id="tip">Tip</div></div>');
    let modalClosed = 0;
    let tipClosed = 0;
    cleanups.push(createModal({ scrollLock: false }).hold($('#modal')));
    cleanups.push(bindLayer($('#modal'), { modal: true, onDismiss: () => (modalClosed += 1) }));
    const unTip = bindLayer($('#tip'), { trigger: $('#anchor'), closeOnOutsidePress: false, onDismiss: () => (tipClosed += 1) });
    $('#anchor').focus();
    await press(document, 'Escape', run);
    expect(tipClosed).toBe(1);
    expect(modalClosed).toBe(0);
    expect(document.activeElement).toBe($('#anchor'));
    unTip();
    await press(document, 'Escape', run);
    expect(modalClosed).toBe(1);
  });

  it('a side panel (persistent) with focus inside takes the Escape, also under a modal opened after it; the modal stays', async () => {
    const $ = html('<aside id="side"><button id="side-btn">Side</button></aside><div id="modal"><button id="m-btn">M</button></div>');
    let modalClosed = 0;
    let sideClosed = 0;
    cleanups.push(bindLayer($('#side'), { closeOnEscape: 'inside', closeOnOutsidePress: false, onDismiss: () => (sideClosed += 1) }));
    cleanups.push(bindPersistentLayer($('#side')));
    cleanups.push(bindLayer($('#modal'), { modal: true, onDismiss: () => (modalClosed += 1) }));
    $('#side-btn').focus();
    await press(document, 'Escape', run);
    expect(sideClosed).toBe(1);
    expect(modalClosed).toBe(0);
  });
});

describe('wave3-xfamily XF-09 rest: useLayer and a ref trigger that moves', () => {
  it('nests under the layer its trigger sits in now, after the ref moved while the layer stayed active', async () => {
    const App: React.FC = () => {
      const [inPanel, setInPanel] = useState(false);
      const trigger = useRef<HTMLButtonElement>(null);
      const panelRef = useLayer({ onDismiss: () => {} });
      const floatRef = useLayer({ trigger, onDismiss: () => {} });
      return (
        <>
          {!inPanel && (
            <button type="button" ref={trigger} data-trigger="page" onClick={() => setInPanel(true)}>
              t
            </button>
          )}
          <div ref={panelRef} data-panel="">
            {inPanel && (
              <button type="button" ref={trigger} data-trigger="panel">
                t
              </button>
            )}
          </div>
          <div ref={floatRef} data-float="">
            f
          </div>
        </>
      );
    };
    render(<App />);
    const parentOf = () => openLayers().find((layer) => layer.el.hasAttribute('data-float'))?.parent?.el ?? null;
    expect(parentOf()).toBeNull();
    await act(async () => document.querySelector<HTMLElement>('[data-trigger="page"]')!.click());
    expect(document.querySelector('[data-trigger="panel"]')).not.toBeNull();
    expect(parentOf()).toBe(document.querySelector('[data-panel]'));
  });
});

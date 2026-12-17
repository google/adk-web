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

// Trying an option before choosing it: a theme, a density, a generated variant. The preview is its own state beside
// the value, so the page renders `preview ?? value`. A pointer presses an option and slides across the others, each
// previewing in turn; letting go on one chooses it, off them puts the page back. Arrows preview from the keyboard
// (call `show` as roving focus moves), Enter keeps, Escape puts back.

import { sdkPreviewing } from '../../../copy/sdkManipulation.ts';
import { announce } from '../kernel/announce.ts';
import { isComposing } from '../kernel/events.ts';
import { messagesOf } from '../kernel/messages.ts';
import { createDragSession } from '../drag/bindDrag.ts';
import { detailsOf, type ManipulationContext, type ManipulationDetails } from './common.ts';

export type PreviewReason = 'item-hover' | 'list-navigation' | 'escape-key' | 'focus-out' | 'item-press' | 'imperative';
export type PreviewSetDetails = ManipulationDetails<PreviewReason>;
export type PreviewMessages = { previewing: (label: string) => string };

export interface PreviewOptions<S extends object> {
  /** The state key holding the previewed option's key, or null. */
  key: keyof S & string;
  /** Asks for a new preview. Defaults to writing `key`. */
  set?: (value: string | null, details: PreviewSetDetails) => boolean;
  /** Chooses an option; pass the primitive's change for its value. */
  choose: (key: string, details: PreviewSetDetails) => boolean;
  /** The chosen option now, which previews as nothing. */
  value?: () => string | null;
  disabled?: (key: string) => boolean;
  /** An option's name for screen readers. Defaults to its key. */
  label?: (key: string) => string;
  messages?: Partial<PreviewMessages>;
}

export interface Preview<S extends object> {
  /** The previewed key in a state. */
  previewing(state: S): string | null;
  /** Shows an option without choosing it. The chosen option and disabled ones preview as nothing. */
  show(key: string | null, init?: { reason?: PreviewReason; event?: Event }): boolean;
  clear(init?: { reason?: PreviewReason; event?: Event }): boolean;
  /** Chooses the previewed option, or `key`, and ends the preview. */
  choose(key?: string, event?: Event): boolean;
  /** Whether a pointer is pressed and sliding across the options. */
  sliding(): boolean;
  /** Joins an option's element, so a slide finds it. Return the cleanup from a ref. */
  bindOption(el: HTMLElement, key: string): () => void;
  pointerdown(event: PointerEvent, key: string, surface: HTMLElement): void;
  /** Enter or Space keeps (or chooses `key`), Escape puts back. Returns whether it took the key. */
  keydown(event: KeyboardEvent, key: string): boolean;
}

/** Lets people preview options before choosing one. */
export function createPreview<S extends object>(context: ManipulationContext<S>, options: PreviewOptions<S>): Preview<S> {
  const { store } = context;
  const messages = messagesOf<PreviewMessages>({ previewing: sdkPreviewing }, options.messages);
  const elements = new Map<string, HTMLElement>();
  const current = () => (store.get()[options.key] ?? null) as string | null;
  const write = (value: string | null, details: PreviewSetDetails) =>
    options.set ? options.set(value, details) : (store.set({ [options.key]: value } as Partial<S>), true);
  const label = (key: string) => options.label?.(key) ?? key;
  const session = createDragSession(context.onDestroy);
  let sliding = false;

  const api: Preview<S> = {
    previewing: (state) => (state[options.key] ?? null) as string | null,
    show(key, init = {}) {
      const reason = init.reason ?? 'imperative';
      const next = key && !options.disabled?.(key) && key !== options.value?.() ? key : null;
      if (next === current()) return false;
      const done = write(next, detailsOf(reason, init.event));
      if (done && next && reason === 'list-navigation') announce(messages.previewing(label(next)));
      return done;
    },
    clear(init = {}) {
      return current() !== null && write(null, detailsOf(init.reason ?? 'imperative', init.event));
    },
    choose(key, event) {
      const target = key ?? current();
      if (!target || options.disabled?.(target)) return false;
      const done = options.choose(target, detailsOf('item-press', event));
      api.clear({ reason: 'item-press', event });
      return done;
    },
    sliding: () => sliding,
    bindOption(el, key) {
      elements.set(key, el);
      return () => {
        if (elements.get(key) === el) elements.delete(key);
      };
    },
    pointerdown(event, key, surface) {
      if (!session.accepts(event)) return;
      event.preventDefault();
      // Boxes are read once, on press, so sliding measures nothing.
      const boxes = [...elements.entries()].filter(([, el]) => el.isConnected).map(([k, el]) => ({ key: k, box: el.getBoundingClientRect() }));
      const under = (x: number, y: number) => boxes.find(({ box }) => x >= box.left && x <= box.right && y >= box.top && y <= box.bottom)?.key ?? null;
      sliding = true;
      api.show(key, { reason: 'item-hover', event });
      session.start(surface, event, {
        onMove: ({ x, y, event: move }) => {
          const next = under(x, y);
          if (next !== current()) api.show(next, { reason: 'item-hover', event: move });
        },
        onEnd: (end, { canceled }) => {
          sliding = false;
          const landed = canceled ? null : under(end.clientX, end.clientY);
          if (landed && landed !== options.value?.()) api.choose(landed, end);
          else api.clear({ reason: landed ? 'item-press' : canceled ? 'escape-key' : 'focus-out', event: end });
        },
      });
    },
    keydown(event, key) {
      if (isComposing(event)) return false;
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        api.choose(current() ?? key, event);
        return true;
      }
      if (event.key === 'Escape' && current()) {
        event.preventDefault();
        api.clear({ reason: 'escape-key', event });
        return true;
      }
      return false;
    },
  };
  return api;
}

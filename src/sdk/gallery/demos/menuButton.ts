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

// The exemplar primitive: a menu button composed from the kernel (definePrimitive, createChange), the focus family
// (createRovingFocus with typeahead) and the popups family (bindLayer, createPresence, createFocusReturn). It is a
// demo, not the kit's menu: the menu lane builds the real one on the same shape.

import { presenceAttrs, type PresencePhase } from '../../core/kernel/attrs.ts';
import { createChange, type ChangeDetails } from '../../core/kernel/change.ts';
import { definePrimitive, propsOf } from '../../core/kernel/primitive.ts';
import { createRovingFocus } from '../../core/focus/rovingFocus.ts';
import { bindLayer } from '../../core/popups/bindLayer.ts';
import { createFocusReturn } from '../../core/popups/focusReturn.ts';
import { createPresence } from '../../core/popups/presence.ts';
import type { Feedback } from '../../core/kernel/feedback.ts';

export type MenuButtonReason = 'trigger-press' | 'item-press' | 'escape-key' | 'outside-press' | 'tab-key' | 'list-navigation';

export interface MenuButtonOptions {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean, details: ChangeDetails<MenuButtonReason>) => void;
  /** Runs with the item key when an enabled item is chosen. */
  onAction?: (key: string) => void;
  feedback?: Feedback;
}

interface MenuButtonState {
  open: boolean;
  phase: PresencePhase;
  /** The item key with the roving tab stop. */
  focused: string | null;
}

export const menuButton = definePrimitive({
  name: 'menu-button',
  state: (options: MenuButtonOptions): MenuButtonState => {
    const open = options.open ?? options.defaultOpen ?? false;
    return { open, phase: open ? 'open' : 'closed', focused: null };
  },
  sync: (options) => (options.open === undefined ? {} : { open: options.open }),
  api: (context) => {
    const { store } = context;
    const change = createChange(context);
    const presence = createPresence({ open: store.get().open, feedback: context.options().feedback });
    const focusReturn = createFocusReturn();
    let focusOnOpen: 'first' | 'last' | null = null;

    // Focus goes in once the items can take it: when they bind, or, for a menu reopened during its exit (still
    // mounted, so nothing binds), once the render that drops `inert` has committed.
    const focusEdge = () => {
      const items = roving.items();
      if (!focusOnOpen || !items.length || store.get().phase !== 'open') return;
      const target = focusOnOpen === 'last' ? items.at(-1) : items[0];
      focusOnOpen = null;
      if (target) roving.focus(target.key);
    };
    const roving = createRovingFocus(context, {
      key: 'focused',
      remember: false,
      loop: () => true,
      typeahead: true,
      disabled: (item) => !!(item.props as { disabled?: boolean } | undefined)?.disabled,
      onItemsChange: focusEdge,
    });

    const setOpen = (open: boolean, reason: MenuButtonReason, event?: Event, edge: 'first' | 'last' = 'first') => {
      if (open) {
        focusReturn.capture(context.element('trigger'));
        focusOnOpen = edge;
      }
      change('open', open, { reason, event });
      if (open) queueMicrotask(focusEdge);
    };

    // Open state drives presence; presence drives the rendered phase and focus return.
    context.onDestroy(
      store.subscribe((state, previous) => {
        if (state.open !== previous.open) presence.set(state.open);
      }),
    );
    context.onDestroy(
      presence.subscribe((phase) => {
        store.set({ phase, ...(phase === 'closed' ? { focused: null } : {}) });
        if (phase !== 'open') focusReturn.restore({ within: context.element('popup') });
      }),
    );
    context.onDestroy(() => presence.destroy());

    return {
      roving,
      presence,
      open: (event?: Event, edge: 'first' | 'last' = 'first') => setOpen(true, 'trigger-press', event, edge),
      close: (reason: MenuButtonReason, event?: Event) => setOpen(false, reason, event),
      toggle: (event?: Event) => setOpen(!store.get().open, 'trigger-press', event),
      choose(key: string, disabled: boolean, event: Event) {
        if (disabled) return;
        context.options().onAction?.(key);
        setOpen(false, 'item-press', event);
      },
      triggerKeydown(event: KeyboardEvent) {
        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
        event.preventDefault();
        setOpen(true, 'trigger-press', event, event.key === 'ArrowUp' ? 'last' : 'first');
      },
      menuKeydown(event: KeyboardEvent) {
        if (event.key === 'Tab') {
          setOpen(false, 'tab-key', event);
          return;
        }
        if (event.target instanceof HTMLElement) roving.keydown(event, event.target);
      },
    };
  },
  parts: (part) => ({
    trigger: part({
      role: 'button',
      focus: 'native',
      press: ({ api }, event) => api.toggle(event),
      attrs: (state, { id, partId }) => ({
        id,
        type: 'button',
        'aria-haspopup': 'menu',
        'aria-expanded': state.phase === 'open' ? 'true' : 'false',
        'aria-controls': state.phase === 'closed' ? undefined : partId('popup'),
      }),
      on: { keydown: (event, { api }) => api.triggerKeydown(event) },
    }),
    popup: part({
      role: 'menu',
      keys: ['ArrowUp', 'ArrowDown', 'Home', 'End', 'Tab', 'typeahead'],
      present: (state) => state.phase !== 'closed',
      attrs: (state, { id, partId }) => ({
        id,
        'aria-labelledby': partId('trigger'),
        ...presenceAttrs(state.phase),
      }),
      on: { keydown: (event, { api }) => api.menuKeydown(event) },
      bind: (el, { api, store, partId }) => {
        const unbindPresence = api.presence.bind(el);
        const unbindLayer = bindLayer(el, {
          // References follow an author id on the trigger (K3), so look it up by its part id.
          trigger: el.ownerDocument.getElementById(partId('trigger')),
          active: () => store.get().phase === 'open',
          onDismiss: (reason, event) => api.close(reason === 'escape-key' ? 'escape-key' : 'outside-press', event),
        });
        return () => {
          unbindLayer();
          unbindPresence();
        };
      },
    }),
    item: part({
      props: propsOf<{ disabled?: boolean }>(),
      role: 'menuitem',
      focus: 'roving',
      press: ({ api, key, props }, event) => api.choose(key, !!props?.disabled, event),
      attrs: (state, item) => ({
        type: 'button',
        tabindex: item.api.roving.tabIndex(state, item),
        'aria-disabled': item.props?.disabled ? 'true' : undefined,
      }),
      bind: (el, item) => item.api.roving.bind(el, item),
    }),
  }),
});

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

// The parts every popup has: one builder each, and `popupSlots` for all of them. They read the preset and call the
// api `createPopup` returned, so a primitive whose api is (or spreads) a `Popup` can use any of them.

import { presenceAttrs } from '../kernel/attrs.ts';
import type { PartFactory, PartSpec } from '../kernel/primitive.ts';
import type { Popup, PopupState } from './createPopup.ts';

type Factory<S extends PopupState, A extends Popup> = PartFactory<S, A>;

/**
 * The phase the parts render: `open` as soon as `open` is true. A controlled `open` that just turned true is previewed
 * before the presence phase follows, and the content must mount on that render, not one pass later (review XG-02).
 */
export const renderPhase = (state: Pick<PopupState, 'open' | 'phase'>) => (state.open ? 'open' : state.phase);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Spec<S extends PopupState, A extends Popup> = PartSpec<S, A, any>;

/**
 * The trigger: a button for a press preset (`aria-haspopup`, `aria-expanded`, `aria-controls`); for a hover preset
 * any focusable element (a button or a link) that points at the content with `aria-describedby` (a tooltip) or
 * `aria-details` (a hover card). Keyboard focus opens a hover preset; a press closes a tooltip.
 */
export function popupTrigger<S extends PopupState, A extends Popup>(part: Factory<S, A>): Spec<S, A> {
  return part({
    role: (_state, { api }) => (api.preset.opens === 'press' ? 'button' : undefined),
    roles: ['button'],
    focus: (_state, { api }) =>
      api.preset.opens === 'press' ? 'tab-stop' : { none: 'A hover trigger keeps its own element and role: a button or a link.' },
    press: ({ api }, event) => api.parts.triggerPress(event),
    // Every reference goes through `partId`, so an author's own `id` on the content or a part keeps it (review F-01).
    attrs: (state, { id, partId, api }) => {
      const mounted = renderPhase(state) !== 'closed';
      const link = api.preset.link;
      const content = partId('content');
      return {
        id,
        'data-state': state.open ? 'open' : 'closed',
        'aria-haspopup': link === 'controls' ? api.preset.haspopup : undefined,
        'aria-expanded': link === 'controls' ? (state.open ? 'true' : 'false') : undefined,
        'aria-controls': link === 'controls' && mounted ? content : undefined,
        'aria-details': link === 'details' && mounted ? content : undefined,
        // A hover card's description describes its trigger while open. In `attrs`, not `live`: an author's own
        // `aria-describedby` on the trigger wins over it and is never wiped (review XG-01).
        ...(link === 'describedby' || link === 'details'
          ? { 'aria-describedby': link === 'describedby' ? (state.open ? content : undefined) : state.open && state.described ? partId('description') : undefined }
          : {}),
      };
    },
    on: {
      pointerdown: (event, { api }) => api.parts.triggerPointerDown(event),
      keydown: (event, { api, el }) => api.parts.triggerKeydown(event, el),
      focusin: (event, { api }) => api.parts.focusIn(event, 'trigger'),
      focusout: (event, { api }) => api.parts.focusOut(event, 'trigger'),
    },
    bind: (el, { api }) => api.parts.bindTrigger(el),
  });
}

/**
 * The content: the preset's role (`dialog`, `alertdialog`, `tooltip`), named by the title part and described by the
 * description part, `aria-modal` when modal, the presence phase as `data-state`, and `data-exit` (`instant` for an
 * exit with no fade). Present until its exit ends. It joins the layer stack, holds the modal effects and is placed
 * beside the trigger when the preset places it. Never `aria-hidden` while open.
 */
export function popupContent<S extends PopupState, A extends Popup>(part: Factory<S, A>): Spec<S, A> {
  return part({
    role: (_state, { api }) => api.preset.role,
    roles: ['dialog', 'alertdialog', 'tooltip'],
    present: (state) => renderPhase(state) !== 'closed',
    attrs: (state, { id, partId, api }) => {
      const tooltip = api.preset.role === 'tooltip';
      return {
        id,
        tabindex: tooltip ? undefined : -1,
        'aria-modal': api.modal() ? 'true' : undefined,
        'data-sdk-preset': api.preset.name,
        'data-exit': state.exit,
        ...presenceAttrs(renderPhase(state)),
        // A hover card fading after the pointer left still takes the pointer: one that comes back keeps it.
        // Every other exit stays inert.
        ...(api.preset.exit === 'fade-on-leave' && state.exit === 'fade' && renderPhase(state) === 'closing' ? { inert: undefined } : {}),
        // A plain tooltip takes no pointer: the pointer never rests on it, so it leaves with the
        // pointer. Only the `hoverable` option lets the pointer onto it.
        style: tooltip && !api.hoverable() ? { 'pointer-events': 'none' } : undefined,
        // The title and description name the content. In `attrs`, not `live`: a content with no title part keeps an
        // author's own `aria-labelledby` or `aria-describedby`, which the merge lets win (review XG-01).
        'aria-labelledby': state.titled && !tooltip ? partId('title') : undefined,
        'aria-describedby': state.described && !tooltip && api.preset.link !== 'details' ? partId('description') : undefined,
      };
    },
    on: {
      keydown: (event, { api, el }) => api.parts.contentKeydown(event, el),
      focusout: (event, { api }) => api.parts.focusOut(event, 'content'),
    },
    bind: (el, { api }) => api.parts.bindContent(el),
  });
}

/** A button inside the content that closes it (`close-press`). */
export function popupClose<S extends PopupState, A extends Popup>(part: Factory<S, A>): Spec<S, A> {
  return part({
    role: 'button',
    focus: 'tab-stop',
    press: ({ api }, event) => {
      api.close('close-press', event);
    },
  });
}

/** The title: names the content (`aria-labelledby`). Render it as a heading. */
export function popupTitle<S extends PopupState, A extends Popup>(part: Factory<S, A>): Spec<S, A> {
  return part({
    attrs: (_state, { id }) => ({ id }),
    bind: (_el, { api }) => api.parts.bindTitle(),
  });
}

/** The description: describes the content (`aria-describedby`); a hover card's describes its trigger. */
export function popupDescription<S extends PopupState, A extends Popup>(part: Factory<S, A>): Spec<S, A> {
  return part({
    attrs: (_state, { id }) => ({ id }),
    bind: (_el, { api }) => api.parts.bindDescription(),
  });
}

/** An arrow inside the content, placed along the edge facing the trigger (`--sdk-arrow-offset`). Decorative. */
export function popupArrow<S extends PopupState, A extends Popup>(part: Factory<S, A>): Spec<S, A> {
  return part({
    attrs: () => ({ 'aria-hidden': 'true' }),
    bind: (el, { api }) => api.parts.bindArrow(el),
  });
}

/** The scrim behind a modal. Decorative; a press on it is a press outside the content, so it dismisses. */
export function popupBackdrop<S extends PopupState, A extends Popup>(part: Factory<S, A>): Spec<S, A> {
  return part({
    present: (state) => renderPhase(state) !== 'closed',
    attrs: (state) => ({ 'aria-hidden': 'true', ...presenceAttrs(renderPhase(state)) }),
  });
}

/** The box that centres a dialog in the window (and scrolls a tall one). A press on it, outside the content, dismisses. */
export function popupViewport<S extends PopupState, A extends Popup>(part: Factory<S, A>): Spec<S, A> {
  return part({
    present: (state) => renderPhase(state) !== 'closed',
    attrs: (state) => ({ 'data-state': presenceAttrs(renderPhase(state))['data-state'] }),
  });
}

/** Every popup part: `parts: popupSlots` in `definePrimitive`. */
export function popupSlots<S extends PopupState, A extends Popup>(part: Factory<S, A>) {
  return {
    trigger: popupTrigger(part),
    content: popupContent(part),
    close: popupClose(part),
    title: popupTitle(part),
    description: popupDescription(part),
    arrow: popupArrow(part),
    backdrop: popupBackdrop(part),
    viewport: popupViewport(part),
  };
}

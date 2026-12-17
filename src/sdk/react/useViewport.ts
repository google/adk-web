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

import { useLayoutEffect, useState, useSyncExternalStore, type KeyboardEvent, type PointerEvent, type Ref, type RefCallback } from 'react';
import { sdkViewportZoom } from '../../copy/sdkManipulation.ts';
import { createChange, type ChangeDetails } from '../core/kernel/change.ts';
import { listen } from '../core/kernel/events.ts';
import { reducedMotionOf, type Feedback } from '../core/kernel/feedback.ts';
import { createStore } from '../core/kernel/store.ts';
import { createViewport, type CanvasRect, type Viewport, type ViewportApi, type ViewportInset, type ViewportReason } from '../core/canvas/viewport.ts';
import { setRef } from './composeRefs.ts';
import { mergeProps } from './mergeProps.ts';
import { attrsToProps, styleObject, syncSynthetic } from './reactProps.ts';
import { useDestroyOnUnmount } from './useDestroyOnUnmount.ts';

type ViewportState = { value: Viewport; panning: boolean };
type UserProps = Record<string, unknown> & { ref?: Ref<HTMLElement> };

export interface UseViewportOptions {
  /** The viewport, controlled. Pass with `onValueChange`. */
  value?: Viewport;
  defaultValue?: Viewport;
  onValueChange?: (value: Viewport, details: ChangeDetails<ViewportReason>) => void;
  minZoom?: number;
  maxZoom?: number;
  /** Zoom buttons and keys add this (ACC's graph: 0.2). Without it they multiply by 1.25. */
  zoomStep?: number;
  zoomPrecision?: number;
  /** Screen pixels a press travels before it pans (ACC's graph: 4), so a click on empty space stays a click. */
  threshold?: number;
  /** A press on empty space that never panned. */
  onTap?: (event: globalThis.PointerEvent) => void;
  /** Presses that start on these (nodes, ports, corner controls) are left to them. Defaults to `[data-sdk-canvas-item]`. */
  itemSelector?: string;
  message?: (percent: number) => string;
  /** Whether the wheel pans and Ctrl or Command with it zooms. Defaults to true; ACC's graph today has no wheel. */
  wheel?: boolean;
  feedback?: Feedback;
}

export interface UseViewportResult {
  viewport: Viewport;
  panning: boolean;
  /** Props for the surface that clips the canvas: the ref (wheel, non-passive), pointer, keys, `data-panning`. */
  surfaceProps(user?: UserProps): Record<string, unknown> & { ref: RefCallback<HTMLElement> };
  /** Props for the one world layer every item sits in: the transform. */
  worldProps(user?: Record<string, unknown>): Record<string, unknown>;
  zoomIn(): void;
  zoomOut(): void;
  canZoomIn: boolean;
  canZoomOut: boolean;
  fit(rect: CanvasRect, options?: { padding?: number; maxZoom?: number; minZoom?: number; inset?: ViewportInset }): void;
  api: ViewportApi<ViewportState>;
}

function createKit(initial: UseViewportOptions) {
  let options = initial;
  let surface: HTMLElement | null = null;
  let userRef: Ref<HTMLElement> | undefined;
  const destroyers: (() => void)[] = [];
  const store = createStore<ViewportState>({ value: initial.value ?? initial.defaultValue ?? { x: 0, y: 0, zoom: 1 }, panning: false });
  const change = createChange<UseViewportOptions, ViewportState>({
    store,
    options: () => options,
    isControlled: (key) => key === 'value' && options.value !== undefined,
  });
  const api = createViewport(
    { store, onDestroy: (cleanup) => void destroyers.push(cleanup) },
    {
      key: 'value',
      panning: 'panning',
      surface: () => surface,
      set: (value, details) => change('value', value, details),
      minZoom: () => options.minZoom ?? 0.1,
      maxZoom: () => options.maxZoom ?? 4,
      zoomStep: () => options.zoomStep,
      // Read on each use, so options changed after mount apply (XG-14).
      get zoomPrecision() {
        return options.zoomPrecision;
      },
      get threshold() {
        return options.threshold;
      },
      onTap: (event) => options.onTap?.(event),
      message: (percent) => (options.message ?? sdkViewportZoom)(percent),
      feedback: {
        cue: (cue) => options.feedback?.cue?.(cue),
        prime: () => options.feedback?.prime?.(),
        reducedMotion: () => reducedMotionOf(options.feedback),
      },
    },
  );
  // A forwarder (the kit Tooltip) may call the ref with null, or with a new element, instead of running the cleanup
  // React gave it: the old binding goes first either way, so the surface never holds two wheel listeners (XG-05).
  let teardown: (() => void) | undefined;
  const ref: RefCallback<HTMLElement> = (el) => {
    teardown?.();
    if (!el) return;
    surface = el;
    // React's wheel listener is passive, so a zoom could not stop the page from scrolling; this one is not.
    const offWheel = listen(
      el,
      'wheel',
      (event) => {
        if (options.wheel !== false) api.wheel(event);
      },
      { passive: false },
    );
    const attached = userRef;
    const cleanup = setRef(attached, el);
    let done = false;
    const mine = () => {
      if (done) return;
      done = true;
      if (teardown === mine) teardown = undefined;
      offWheel();
      if (surface === el) surface = null;
      if (cleanup) cleanup();
      else setRef(attached, null);
    };
    teardown = mine;
    return mine;
  };
  // The actions keep their identity across renders, so an effect can list them (XG-14).
  const actions = {
    zoomIn: () => void api.zoomIn(),
    zoomOut: () => void api.zoomOut(),
    fit: (rect: CanvasRect, fitOptions?: Parameters<ViewportApi<ViewportState>['fit']>[1]) => void api.fit(rect, fitOptions),
  };
  return {
    store,
    api,
    ref,
    actions,
    options: () => options,
    setUserRef(next: Ref<HTMLElement> | undefined) {
      userRef = next;
    },
    setOptions(next: UseViewportOptions) {
      options = next;
      if (next.value !== undefined && store.get().value !== next.value) store.set({ value: next.value });
    },
    destroy: () => destroyers.splice(0).forEach((cleanup) => cleanup()),
  };
}

/**
 * Pan and zoom for a canvas without a primitive: ACC's agent graph stage. Spread `surfaceProps()` on the clipping
 * element and `worldProps()` on the one layer that holds every item; mark items `data-sdk-canvas-item` so presses on
 * them are theirs. `ACC_GRAPH_VIEWPORT` holds the graph's numbers.
 */
export function useViewport(options: UseViewportOptions = {}): UseViewportResult {
  const [kit] = useState(() => createKit(options));
  useLayoutEffect(() => {
    kit.setOptions(options);
  });
  const state = useSyncExternalStore(kit.store.subscribe, kit.store.get, kit.store.get);
  useDestroyOnUnmount(kit.destroy);
  const viewport = options.value ?? state.value;
  const shown = { ...state, value: viewport };
  const selector = options.itemSelector ?? '[data-sdk-canvas-item]';

  return {
    viewport,
    panning: state.panning,
    api: kit.api,
    canZoomIn: kit.api.canZoomIn(shown),
    canZoomOut: kit.api.canZoomOut(shown),
    zoomIn: kit.actions.zoomIn,
    zoomOut: kit.actions.zoomOut,
    fit: kit.actions.fit,
    surfaceProps(user) {
      const { ref: ownRef, ...rest } = user ?? {};
      kit.setUserRef(ownRef);
      const ours = {
        ...attrsToProps(kit.api.surfaceAttrs(shown)),
        // A key or press the viewport handled reaches React handlers above as handled.
        onPointerDown: (event: PointerEvent<HTMLElement>) => {
          if ((event.target as Element).closest?.(selector)) return;
          kit.api.pointerdown(event.nativeEvent);
          syncSynthetic(event);
        },
        onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
          kit.api.keydown(event.nativeEvent);
          syncSynthetic(event);
        },
      };
      return { ...mergeProps(ours, rest), ref: kit.ref };
    },
    worldProps(user) {
      return mergeProps({ style: styleObject(kit.api.style(shown)) }, user);
    },
  };
}

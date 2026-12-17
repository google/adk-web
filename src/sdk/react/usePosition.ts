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

import { useLayoutEffect, useState, useSyncExternalStore, type RefCallback, type RefObject } from 'react';
import { createStore } from '../core/kernel/store.ts';
import { position, type Anchor, type PositionOptions, type PositionResult, type Positioner } from '../core/positioning/position.ts';
import { useDestroyOnUnmount } from './useDestroyOnUnmount.ts';

export interface UsePositionOptions extends PositionOptions {
  /** What to place against: an element, a ref to one, a point (`{ x, y }`) or a rectangle. Null places nothing. */
  anchor?: Anchor | RefObject<Element | null> | null;
}

/** What a component may render from: where the popup ended up, without its pixel values (those go straight to the element). */
export interface PositionSummary {
  side: PositionResult['side'];
  align: PositionResult['align'];
  flipped: boolean;
  alignFlipped: boolean;
  shifted: boolean;
  inside: boolean;
  /** Set when `onAnchorHidden` is given: the anchor is out of sight (scrolled away or gone). */
  anchorHidden: boolean;
}

export interface UsePositionResult {
  /** Put it on the popup element. It binds `position` while the element is mounted. */
  ref: RefCallback<HTMLElement>;
  /** The last placement's side and alignment; re-renders only when they change, never on each pixel move. */
  placement: PositionSummary | null;
  /** Places it now (after a content change the observers can't see). */
  update(): void;
}

type Held = { placement: PositionSummary | null };

const isRefObject = (value: unknown): value is RefObject<Element | null> =>
  typeof value === 'object' && value !== null && 'current' in value && !('nodeType' in value);

function summaryOf(result: PositionResult, anchorHidden: boolean): PositionSummary {
  return {
    side: result.side,
    align: result.align,
    flipped: result.flipped,
    alignFlipped: result.alignFlipped,
    shifted: result.shifted,
    inside: result.inside,
    anchorHidden,
  };
}

const sameSummary = (a: PositionSummary | null, b: PositionSummary) =>
  !!a && (Object.keys(b) as (keyof PositionSummary)[]).every((key) => a[key] === b[key]);

// Everything the hook keeps across renders, made once. Options are read fresh through it.
function createKit(initial: UsePositionOptions) {
  let options = initial;
  let positioner: Positioner | null = null;
  let hidden = false;
  let last: PositionResult | null = null;
  const store = createStore<Held>({ placement: null });
  const anchorOf = () => (isRefObject(options.anchor) ? options.anchor.current : options.anchor) ?? null;
  const publish = () => {
    if (!last) return;
    const next = summaryOf(last, hidden);
    if (!sameSummary(store.get().placement, next)) store.set({ placement: next });
  };
  const resolved = (): PositionOptions => {
    const { anchor: _anchor, ...rest } = options;
    void _anchor;
    return {
      ...rest,
      onPlace(result) {
        last = result;
        options.onPlace?.(result);
        publish();
      },
      onAnchorHidden: options.onAnchorHidden
        ? (isHidden, reason) => {
            hidden = isHidden;
            options.onAnchorHidden?.(isHidden, reason);
            publish();
          }
        : undefined,
    };
  };
  // A ref forwarder (the kit Tooltip clones its child with its own ref) may call the ref with null, or with a new
  // element, instead of running the cleanup it was given: stop the old positioner first either way.
  let teardown: (() => void) | undefined;
  const ref: RefCallback<HTMLElement> = (el) => {
    teardown?.();
    if (!el) return;
    const bound = position(anchorOf, el, resolved);
    positioner = bound;
    let done = false;
    const own = () => {
      if (done) return;
      done = true;
      if (teardown === own) teardown = undefined;
      bound();
      if (positioner === bound) positioner = null;
    };
    teardown = own;
    return own;
  };
  return {
    store,
    ref,
    setOptions(next: UsePositionOptions) {
      options = next;
      // A render may change what no event reports (a new anchor, new rules, a `dir` flip): check now. `position`
      // writes nothing when the measured inputs are unchanged.
      positioner?.update();
    },
    update: () => positioner?.update(),
    destroy: () => {
      positioner?.();
      positioner = null;
    },
  };
}

/**
 * `position` as a hook: a ref for the popup, the placement's side and alignment as state, and `update`. Options and
 * the anchor (an element, a ref, a point) are read fresh, and each render of the owner checks the placement once
 * (a write only when something moved); between renders the page's own events wake it.
 *
 * ```tsx
 * const { ref, placement } = usePosition({ anchor: triggerRef, ...hoverCardPlacement({ align: 'fit' }) });
 * return <div ref={ref} data-flipped={placement?.flipped}>…</div>;
 * ```
 */
export function usePosition(options: UsePositionOptions): UsePositionResult {
  const [kit] = useState(() => createKit(options));
  useLayoutEffect(() => {
    kit.setOptions(options);
  });
  const placement = useSyncExternalStore(kit.store.subscribe, () => kit.store.get().placement, () => kit.store.get().placement);
  useDestroyOnUnmount(kit.destroy);
  return { ref: kit.ref, placement, update: kit.update };
}

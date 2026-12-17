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

/**
 * A scroll ends every hover surface, and nothing opens again until the pointer really moves (hover menus
 * disappear instantly when the person scrolls away).
 *
 * Chrome does not update hover while a page scrolls; once the scroll settles it sends the pointer's enter to whatever
 * now sits under it, with no movement. With hover surfaces that open at once, every pause in a scroll would pop the card
 * under the pointer. So a scroll makes hover QUIET: a pointer's arrival during it is kept, not acted on, and the first
 * pointer move that changes position opens it, if that move lands on its trigger. Keyboard focus never waits.
 *
 * The quiet state is the SDK's (`sdk/core/popups/hover.ts`: `isHoverQuiet`, `whenPointerMoves`, `cancelPointerWait`),
 * so the UI kit `Tooltip`, the kit hover cards and every SDK popup on `tooltipPreset` or `hoverCardPreset` wait on the
 * same scroll. This module keeps the kit's names and adds `onScrollAway`, a page scroll subscription for hosts that close
 * themselves on a scroll (a controlled tooltip).
 */
import {
  cancelPointerWait,
  installHover,
  isHoverQuiet as sdkIsHoverQuiet,
  resetHoverForTests,
  whenPointerMoves,
} from '../../sdk/core/popups/hover.ts';

type ScrollAway = (target: EventTarget | null) => void;

let installed = false;
const scrollAway = new Set<ScrollAway>();

function install() {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  installHover();
  window.addEventListener(
    'scroll',
    (e) => {
      scrollAway.forEach((fn) => fn(e.target));
    },
    { capture: true, passive: true },
  );
}

/** True from a scroll until the pointer next moves: a pointer's arrival waits (`openWhenPointerMoves`). */
export function isHoverQuiet(): boolean {
  install();
  return sdkIsHoverQuiet();
}

/** Keep a pointer's arrival on `el` until the pointer moves; the latest arrival replaces any earlier one. */
export function openWhenPointerMoves(el: Element, run: () => void): void {
  install();
  whenPointerMoves(el, run);
}

/** Drop a kept arrival: all of them, or only `el`'s (the pointer left it). */
export function cancelPendingOpen(el?: Element | null): void {
  cancelPointerWait(el);
}

/** For tests: hover is not quiet, nothing waits and the page's one hover slot is empty (the listeners stay). */
export function resetHoverQuietForTests(): void {
  resetHoverForTests();
}

/** Call `fn` on every scroll anywhere on the page, with what scrolled; returns the unsubscribe. */
export function onScrollAway(fn: ScrollAway): () => void {
  install();
  scrollAway.add(fn);
  return () => {
    scrollAway.delete(fn);
  };
}

install();

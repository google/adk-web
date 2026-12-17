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
 * Shared coordinator for uncontrolled `<Tooltip>` instances.
 *
 * Every `Tooltip` renders its own portal, and `activeTooltips` tracks all mounted uncontrolled holders so
 * opening any tooltip (`claimTooltip`) or dismissing globally (`dismissTooltip` — e.g. when a hover card/menu
 * opens or a drag begins) deterministically sweeps and dismisses every other active tooltip. Two uncontrolled
 * tooltips can never coexist or stack on screen.
 *
 *   OPEN    once a tooltip is open or within `WARM_MS` of one closing, adjacent tooltips skip `enterDelay` and
 *           open crisply in place (`TOOLTIP_TRAVEL_MS = 0`).
 *   LEAVE   plain hover tooltips (`pointer-events-none`) leave the instant the pointer leaves, presses, drags,
 *           scrolls, or the anchor moves/disables (`TOOLTIP_GRACE_MS = 0`, `TOOLTIP_EXIT_MS = 0` — zero linger,
 *           zero exit fade). Interactive `rich` tooltips keep a short bridge (`TOOLTIP_RICH_GRACE_MS`) only so
 *           the pointer can cross the 6px gap onto the popup (WCAG 1.4.13).
 *   SCROLL  any outside scroll dismisses immediately, cools the warm window, and suppresses hover re-open until
 *           the pointer genuinely moves (`hoverQuiet.ts`).
 *   SLOT    an open tip holds the page's one hover slot, the SDK's (`sdk/core/popups/hover.ts` `claimHover`), so a tip
 *           and a hover card never show together: a card
 *           that opens takes the tip down, and a tip that opens takes the card down — even when the tip's trigger sits
 *           inside the open card's anchor (such as a Key metrics card's footer, grip, or sparkline). Only a tip whose
 *           anchor sits inside the portaled hover surface itself (such as an icon button inside an open interactive
 *           hover dialog) leaves that surface open so the control remains clickable. A tip never warms the slot, so a
 *           card that opens after a tip opens in place rather than gliding.
 */
import { claimHover, forgetHover, holdsHoverTarget } from '../../sdk/core/popups/hover.ts';
import { duration } from '../../styles/motion-gm3.ts';

/** Plain tooltips open crisply in place with zero travel (`portable-motion-design`). */
export const TOOLTIP_TRAVEL_MS = 0;
/** Plain tooltips disappear in the same frame with zero exit fade. */
export const TOOLTIP_EXIT_MS = 0;
/** Plain tooltips leave the moment the pointer leaves with zero grace period. */
export const TOOLTIP_GRACE_MS = 0;
/** Bridge window for interactive `rich` tooltips only, so the pointer can cross the 6px gap onto the card. */
export const TOOLTIP_RICH_GRACE_MS = duration.short2;
/** The Design Layer's `easeReveal` curve. */
export const TOOLTIP_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)';
/** How long the slot stays warm after a tip closes so adjacent controls skip `enterDelay`. */
const WARM_MS = duration.medium2;
/** "Nearby": within this many tip heights, edge to edge. */
const NEAR = 2;

export interface TipRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface Holder {
  token: symbol;
  dismiss: () => void;
  measure: () => TipRect | null;
  /** Marked released once closing begins so `isTooltipWarm` uses `warmUntil`. */
  released: boolean;
}

const activeTooltips = new Map<symbol, Holder>();
let lastRect: TipRect | null = null;
let warmUntil = 0;
/** The tip that holds the page's one hover slot (the SDK's), if one does. */
let slotHolder: symbol | null = null;

/** The hover surfaces a tip can sit inside: a kit hover card or hover menu, an SDK hover card, a fleet table card. */
const HOVER_SURFACE = '[data-acc-hover-surface], [data-sdk-preset="hovercard"], [data-fleet-hovercard]';

/** Whether a tip holds the page's hover slot now: a hover card opening after it takes no glide origin from it. */
export const tooltipHoldsHoverSlot = (): boolean => slotHolder !== null;

function letGoOfSlot(token?: symbol) {
  if (slotHolder === null || (token && slotHolder !== token)) return;
  const held = slotHolder;
  slotHolder = null;
  forgetHover(held);
}

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

export const isTooltipWarm = (): boolean => {
  for (const h of activeTooltips.values()) {
    if (!h.released) return true;
  }
  return now() < warmUntil;
};

export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Become the sole shown tooltip. Sweeps and dismisses every other active holder so orphaned or rapid-sweep
 * tooltips can never stack, and returns the previous rect when the hand-off is warm.
 */
export function claimTooltip(
  token: symbol,
  dismiss: () => void,
  measure: () => TipRect | null,
  anchor?: Element | null,
): TipRect | null {
  const warm = isTooltipWarm();
  for (const [prevToken, prev] of activeTooltips) {
    if (prevToken !== token) lastRect = prev.measure() ?? lastRect;
  }
  // Only a tip triggered by a control inside the open floating hover surface itself (such as an icon button inside an
  // open interactive hover dialog) leaves that surface open so the control remains clickable. Any tip on the page —
  // even inside the open hover card's trigger or card container (such as a Key metrics footer, grip, or sparkline) —
  // claims the page's one hover slot and dismisses the hover card in the same frame.
  if (!anchor?.closest(HOVER_SURFACE) && !holdsHoverTarget(anchor)) {
    // Marked first, so the hover card it takes down knows a tip, not a card, follows it (gone at once, no hand-off).
    slotHolder = token;
    claimHover(token, {
      dismiss: () => {
        if (slotHolder === token) slotHolder = null;
        activeTooltips.delete(token);
        dismiss();
      },
      el: () => null,
    });
  }
  let sameInstance = false;
  for (const [prevToken, prev] of [...activeTooltips.entries()]) {
    if (prevToken === token) {
      sameInstance = true;
      continue;
    }
    lastRect = prev.measure() ?? lastRect;
    activeTooltips.delete(prevToken);
    prev.dismiss();
  }
  activeTooltips.set(token, { token, dismiss, measure, released: false });
  return warm && !sameInstance ? lastRect : null;
}

/** Record the warm window when a tooltip closes. */
export function releaseTooltip(token: symbol): void {
  const current = activeTooltips.get(token);
  if (!current || current.released) return;
  lastRect = current.measure() ?? lastRect;
  current.released = true;
  warmUntil = now() + WARM_MS;
  letGoOfSlot(token);
}

/** Remove an unmounted or dismissed instance from the active registry without extending the warm window. */
export function forgetTooltip(token: symbol): void {
  activeTooltips.delete(token);
  letGoOfSlot(token);
}

/** Cool the warm window after a scroll or window blur so the next tooltip opens fresh. */
export function coolTooltip(): void {
  lastRect = null;
  warmUntil = 0;
}

/** Take every active uncontrolled tooltip down immediately with no grace and no fade (drag start, hover card open). */
export function dismissTooltip(): void {
  const entries = [...activeTooltips.values()];
  activeTooltips.clear();
  letGoOfSlot();
  for (const prev of entries) {
    prev.dismiss();
  }
}

/** Number of currently registered uncontrolled tooltips (at most 1 when open, 0 at rest). */
export function activeTooltipCount(): number {
  return activeTooltips.size;
}

/** Test helper: dismiss all active tooltips and reset warm state. */
export function resetTooltipsForTests(): void {
  const entries = [...activeTooltips.values()];
  activeTooltips.clear();
  letGoOfSlot();
  lastRect = null;
  warmUntil = 0;
  for (const prev of entries) {
    prev.dismiss();
  }
}

/**
 * The FLIP offset for a tip landing at `to` after one displayed at `from`:
 * centre-to-centre, so tips of different widths hand off symmetrically.
 * Null when the two aren't neighbours — an unrelated tip opens in place.
 */
export function travelOffset(from: TipRect | null, to: TipRect): { dx: number; dy: number } | null {
  if (!from) return null;
  const gapX = Math.max(0, from.left - (to.left + to.width), to.left - (from.left + from.width));
  const gapY = Math.max(0, from.top - (to.top + to.height), to.top - (from.top + from.height));
  if (Math.hypot(gapX, gapY) > Math.min(from.height, to.height) * NEAR) return null;
  const dx = from.left + from.width / 2 - (to.left + to.width / 2);
  const dy = from.top + from.height / 2 - (to.top + to.height / 2);
  if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return null;
  return { dx, dy };
}

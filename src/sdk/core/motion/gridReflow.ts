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
 * Organic, non-distracting motion choreography for connected card grids (`MetricGrid`, `BoardCards`) when cards are
 * resized, deleted, added, or restored (Undo / Cancel):
 *
 * - Same-row sibling resizes and shifts glide in lockstep on one critically damped spring (`glideFrames` on the grid
 *   item + `sizeFrames` on its card box), keeping 4px seams exact with zero overlap, zero white holes, and zero text
 *   `scaleX` distortion.
 * - Cross-row wraps (`|dy| > 40px` and `|dx| > 160px`) use a calm handoff (the old slot dissolves gently behind
 *   siblings while the card arrives softly in its new slot at `scale(0.97) -> 1`) instead of streaking diagonally across
 *   other cards.
 * - Deleted cards leave an inert, stripped clone receding behind the expanding siblings (`opacity 1 -> 0`,
 *   `scale 1 -> 0.96`, 150ms) so siblings immediately close the gap.
 * - Newly added or undone cards arrive calmly (`opacity 0 -> 1`, `scale 0.96 -> 1`, 220ms after a 45ms beat) once
 *   siblings begin opening room.
 * - Vertical grid height changes (row wrap/unwrap, `rowSpan` toggle, card deletion removing a row) smoothly transition
 *   the outer height shell on the exact same spring so ghost rows and content below the section glide without snapping.
 * - Mid-flight interruptions read live rendered geometry (`box.getBoundingClientRect()`) and retarget cleanly with
 *   per-element generation tokens so stale animation completions never strip active styles.
 */
import { ACC_GLIDE, glideFrames, glideProgress, sizeFrames, type SpringGlide } from '../drag/dragPreview.ts';
import { prefersReducedMotion } from '../kernel/env.ts';

/** Animation id for item translation / entrance / exit choreography. */
export const GRID_REFLOW_MOVE_ID = 'acc-grid-reflow-move';
/** Animation id for card box width/height interpolation (`sizeFrames`). */
export const GRID_REFLOW_SIZE_ID = 'acc-grid-reflow-size';
/** Animation id for the outer vertical height shell transition. */
export const GRID_REFLOW_HEIGHT_ID = 'acc-grid-reflow-height';
/** Attribute marking an inert receding clone during card delete or cross-row wrap handoff. */
export const GRID_REFLOW_GHOST_ATTR = 'data-grid-reflow-ghost';

/** Critically damped spring for discrete card deletes, adds, and keyboard resizes (`ACC_GLIDE`, 320ms). */
export const GRID_REFLOW_SPRING: SpringGlide = ACC_GLIDE;
/** Snappier critically damped spring during active pointer drag resizing (240ms, stiffness 780). */
export const GRID_DRAG_RESIZE_SPRING: SpringGlide = { duration: 240, steps: 20, stiffness: 780 };

const FADE_EASE = 'cubic-bezier(0.23, 1, 0.32, 1)';
const EXIT_CARD_MS = 150;
const ENTER_CARD_MS = 220;
const ENTER_CARD_DELAY_MS = 45;
const WRAP_EXIT_MS = 130;
const WRAP_ENTER_MS = 200;
const WRAP_ENTER_DELAY_MS = 45;
const WRAP_DY_THRESHOLD = 40;
const WRAP_DX_THRESHOLD = 160;
const MOVE_EPSILON = 0.75;
const HEIGHT_EPSILON = 2;

/** Hooks stripped from receding visual clones so queries, tests, and drag engines never match them. */
const GHOST_STRIP_ATTR =
  /^data-(acc-status-item|acc-status-tail|acc-col|acc-group-cell|acc-status-frame|sdk-reorder|sdk-part|card-resize|card-edit|card-delete|testid)(-|$)/;

/** One trackable card item inside a connected card grid. */
export interface GridReflowItem {
  readonly key: string;
  /** The grid or flex slot element (`<li>` in `MetricGrid`, `[data-acc-col]` in `BoardCards`). */
  readonly el: HTMLElement;
  /** The card frame inside `el` whose width and height interpolate without distorting grid tracks. */
  readonly box: HTMLElement;
}

interface CapturedItem {
  readonly rect: DOMRect;
  readonly clone: HTMLElement;
}

/** Pre-commit visual geometry captured synchronously before React mutates the DOM. */
export interface GridReflowSnapshot {
  readonly hostRect: DOMRect;
  readonly shellHeight: number;
  readonly items: Map<string, CapturedItem>;
}

export interface GridReflowOptions {
  /** Honor `prefers-reduced-motion`: jump cleanly with no travel or size glide. */
  readonly reduce: boolean;
  /** True during continuous pointer drag resizing for tighter, responsive settling. */
  readonly fast?: boolean;
}

/** Per-element generation counter preventing cancelled animations from clearing styles of a newer animation. */
const activeToken = new WeakMap<Element, number>();
let nextTokenId = 1;
const bumpToken = (el: Element): number => {
  const token = nextTokenId++;
  activeToken.set(el, token);
  return token;
};

/** Samples height keyframes on a critically damped spring, played with linear easing so shell and cards stay locked. */
export function heightFrames(fromHeight: number, toHeight: number, glide: SpringGlide = GRID_REFLOW_SPRING): Keyframe[] {
  return Array.from({ length: glide.steps + 1 }, (_, i) => {
    const p = i === glide.steps ? 1 : glideProgress((i / glide.steps) * glide.duration, glide.stiffness);
    const h = fromHeight + (toHeight - fromHeight) * p;
    return { offset: i / glide.steps, height: `${Math.max(0, Math.round(h * 100) / 100)}px` };
  });
}

function makeClone(box: HTMLElement, rect: DOMRect): HTMLElement {
  const clone = box.cloneNode(true) as HTMLElement;
  const strip = (node: Element) => {
    // Keep internal SVG ids (<defs>, gradients, clipPaths) so sparklines and charts keep their fills while fading.
    if (node.id && !node.closest('svg')) node.removeAttribute('id');
    for (const attr of [...node.attributes]) {
      if (GHOST_STRIP_ATTR.test(attr.name)) node.removeAttribute(attr.name);
    }
  };
  strip(clone);
  clone.querySelectorAll('*').forEach(strip);
  clone.setAttribute('aria-hidden', 'true');
  clone.inert = true;
  Object.assign(clone.style, {
    margin: '0',
    width: `${rect.width}px`,
    height: `${rect.height}px`,
    flex: 'none',
    transform: 'none',
    pointerEvents: 'none',
  });
  return clone;
}

function cancelReflowAnims(el: Element): void {
  for (const a of el.getAnimations?.() ?? []) {
    if (a.id === GRID_REFLOW_MOVE_ID || a.id === GRID_REFLOW_SIZE_ID || a.id === GRID_REFLOW_HEIGHT_ID) {
      a.cancel();
    }
  }
}

function releaseItemStyles(el: HTMLElement, box: HTMLElement): void {
  box.style.removeProperty('flex');
  el.style.removeProperty('height');
  el.style.removeProperty('position');
  el.style.removeProperty('z-index');
}

function clearGhosts(host: HTMLElement, keepKeys?: ReadonlySet<string>): void {
  for (const ghost of host.querySelectorAll<HTMLElement>(`:scope > [${GRID_REFLOW_GHOST_ATTR}]`)) {
    const key = ghost.getAttribute(GRID_REFLOW_GHOST_ATTR);
    if (keepKeys && key && keepKeys.has(key)) continue;
    cancelReflowAnims(ghost);
    ghost.remove();
  }
}

/**
 * Captures the live rendered geometry and visual clones of every card in `host` immediately before React updates the
 * DOM. Reading `box.getBoundingClientRect()` naturally includes any mid-flight translation or size glide.
 */
export function captureGridReflow(
  host: HTMLElement,
  shell: HTMLElement | null,
  queryItems: (host: HTMLElement) => readonly GridReflowItem[],
): GridReflowSnapshot {
  const hostRect = host.getBoundingClientRect();
  const shellHeight = shell ? shell.getBoundingClientRect().height : hostRect.height;
  const items = new Map<string, CapturedItem>();
  for (const { key, box } of queryItems(host)) {
    const rect = box.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) continue;
    items.set(key, { rect, clone: makeClone(box, rect) });
  }
  return { hostRect, shellHeight, items };
}

/**
 * Releases any in-flight reflow animations and removes receding clones inside `host` (e.g. on unmount or pointer
 * reorder drag start).
 */
export function disposeGridReflow(
  host: HTMLElement | null,
  shell: HTMLElement | null,
  queryItems: (host: HTMLElement) => readonly GridReflowItem[],
): void {
  if (shell) {
    bumpToken(shell);
    cancelReflowAnims(shell);
    shell.style.removeProperty('overflow-y');
  }
  if (!host) return;
  clearGhosts(host);
  for (const { el, box } of queryItems(host)) {
    bumpToken(el);
    cancelReflowAnims(el);
    cancelReflowAnims(box);
    releaseItemStyles(el, box);
  }
}

function mountRecedingGhost(
  host: HTMLElement,
  key: string,
  clone: HTMLElement,
  rect: DOMRect,
  hostRect: DOMRect,
  durationMs: number,
  endScale: number,
): void {
  clone.setAttribute(GRID_REFLOW_GHOST_ATTR, key);
  Object.assign(clone.style, {
    position: 'absolute',
    left: `${rect.left - hostRect.left}px`,
    top: `${rect.top - hostRect.top}px`,
    width: `${rect.width}px`,
    height: `${rect.height}px`,
    zIndex: '0',
    pointerEvents: 'none',
    transformOrigin: 'center center',
  });
  host.appendChild(clone);
  const anim = clone.animate(
    [
      { opacity: 1, transform: 'scale(1)' },
      { opacity: 0, transform: `scale(${endScale})` },
    ],
    { duration: durationMs, easing: FADE_EASE, fill: 'forwards', id: GRID_REFLOW_MOVE_ID },
  );
  const remove = () => clone.remove();
  anim.addEventListener('finish', remove, { once: true });
  anim.addEventListener('cancel', remove, { once: true });
}

/**
 * Plays organic card reflow choreography after React commits a card delete, add/undo, or resize.
 */
export function playGridReflow(
  host: HTMLElement,
  shell: HTMLElement | null,
  snap: GridReflowSnapshot,
  queryItems: (host: HTMLElement) => readonly GridReflowItem[],
  options: GridReflowOptions,
): void {
  const current = queryItems(host);
  const currentKeys = new Set(current.map((item) => item.key));

  // Cancel any in-flight reflow animations and release temporary inline styles BEFORE measuring settled targets.
  if (shell) {
    bumpToken(shell);
    cancelReflowAnims(shell);
    shell.style.removeProperty('overflow-y');
  }
  for (const { el, box } of current) {
    bumpToken(el);
    cancelReflowAnims(el);
    cancelReflowAnims(box);
    releaseItemStyles(el, box);
  }

  // Remove stale ghosts for any key that returned (e.g. rapid Undo) or if motion is disabled.
  if (options.reduce || prefersReducedMotion() || typeof Element === 'undefined' || typeof Element.prototype.animate !== 'function') {
    clearGhosts(host);
    return;
  }
  for (const ghost of host.querySelectorAll<HTMLElement>(`:scope > [${GRID_REFLOW_GHOST_ATTR}]`)) {
    const key = ghost.getAttribute(GRID_REFLOW_GHOST_ATTR);
    if (key && currentKeys.has(key)) {
      cancelReflowAnims(ghost);
      ghost.remove();
    }
  }

  const spring = options.fast ? GRID_DRAG_RESIZE_SPRING : GRID_REFLOW_SPRING;
  const nextHostRect = host.getBoundingClientRect();
  const nextShellHeight = shell ? shell.getBoundingClientRect().height : nextHostRect.height;

  // Measure every settled item target before mutating any style so layout reads stay batched.
  const measured = current.map((item) => ({
    ...item,
    nextSlotRect: item.el.getBoundingClientRect(),
    nextBoxRect: item.box.getBoundingClientRect(),
  }));

  // 1. Smoothly transition the outer height shell when row count or card height changes so content below glides.
  if (shell && Math.abs(snap.shellHeight - nextShellHeight) >= HEIGHT_EPSILON && (snap.items.size > 0 || current.length > 0)) {
    const token = bumpToken(shell);
    shell.style.overflowY = 'clip';
    const anim = shell.animate(heightFrames(snap.shellHeight, nextShellHeight, spring), {
      duration: spring.duration,
      easing: 'linear',
      id: GRID_REFLOW_HEIGHT_ID,
    });
    const done = () => {
      if (activeToken.get(shell) === token) shell.style.removeProperty('overflow-y');
    };
    anim.addEventListener('finish', done, { once: true });
    anim.addEventListener('cancel', done, { once: true });
  }

  // 2. Deleted cards recede softly behind expanding siblings while siblings close the gap immediately.
  for (const [key, prev] of snap.items) {
    if (currentKeys.has(key)) continue;
    mountRecedingGhost(host, key, prev.clone, prev.rect, snap.hostRect, EXIT_CARD_MS, 0.96);
  }

  // 3. Surviving cards glide seamlessly (same-row / vertical) or hand off calmly (cross-row wrap); added cards arrive softly.
  for (const { key, el, box, nextSlotRect, nextBoxRect } of measured) {
    const prev = snap.items.get(key);
    if (!prev) {
      // Newly added or undone card: arrive calmly once siblings begin opening space.
      if (nextBoxRect.width <= 0 || nextBoxRect.height <= 0) continue;
      el.animate(
        [
          { opacity: 0, transform: 'scale(0.96)' },
          { opacity: 1, transform: 'scale(1)' },
        ],
        {
          duration: ENTER_CARD_MS,
          delay: ENTER_CARD_DELAY_MS,
          easing: FADE_EASE,
          fill: 'backwards',
          id: GRID_REFLOW_MOVE_ID,
        },
      );
      continue;
    }

    const dx = prev.rect.left - snap.hostRect.left - (nextBoxRect.left - nextHostRect.left);
    const dy = prev.rect.top - snap.hostRect.top - (nextBoxRect.top - nextHostRect.top);
    const dw = prev.rect.width - nextBoxRect.width;
    const dh = prev.rect.height - nextBoxRect.height;
    const moved = Math.abs(dx) >= MOVE_EPSILON || Math.abs(dy) >= MOVE_EPSILON;
    const resized = Math.abs(dw) >= MOVE_EPSILON || Math.abs(dh) >= MOVE_EPSILON;
    if (!moved && !resized) continue;

    const wrapped = Math.abs(dy) > WRAP_DY_THRESHOLD && Math.abs(dx) > WRAP_DX_THRESHOLD;
    if (wrapped) {
      mountRecedingGhost(host, key, prev.clone, prev.rect, snap.hostRect, WRAP_EXIT_MS, 0.97);
      el.animate(
        [
          { opacity: 0, transform: 'scale(0.97)' },
          { opacity: 1, transform: 'scale(1)' },
        ],
        {
          duration: WRAP_ENTER_MS,
          delay: WRAP_ENTER_DELAY_MS,
          easing: FADE_EASE,
          fill: 'backwards',
          id: GRID_REFLOW_MOVE_ID,
        },
      );
      continue;
    }

    const token = bumpToken(el);
    el.style.position = 'relative';
    el.style.zIndex = '2';

    let pending = 0;
    const settle = () => {
      pending--;
      if (pending <= 0 && activeToken.get(el) === token) {
        releaseItemStyles(el, box);
      }
    };

    if (moved) {
      pending++;
      const moveAnim = el.animate(glideFrames(dx, dy, spring), {
        duration: spring.duration,
        easing: 'linear',
        id: GRID_REFLOW_MOVE_ID,
      });
      moveAnim.addEventListener('finish', settle, { once: true });
      moveAnim.addEventListener('cancel', settle, { once: true });
    }

    if (resized) {
      pending++;
      el.style.height = `${nextSlotRect.height}px`;
      box.style.flex = 'none';
      const sizeAnim = box.animate(sizeFrames(prev.rect, nextBoxRect, spring), {
        duration: spring.duration,
        easing: 'linear',
        id: GRID_REFLOW_SIZE_ID,
      });
      sizeAnim.addEventListener('finish', settle, { once: true });
      sizeAnim.addEventListener('cancel', settle, { once: true });
    }
  }
}

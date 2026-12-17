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
 * The icon effect player: one delegated listener on the document plays every live icon's
 * story when a mouse or pen pointer settles on its hover host (a glyph with no story plays nothing). Nothing per call site: a host opts in with one attribute
 * (`ICON_FX_HOST_ATTR`, or spread `iconFxHostProps`), and every live element inside it (`[data-icon-fx]`: `LiveIcon`,
 * `LiveMark`) plays. A live element with no host ancestor is its own host.
 *
 * The rules a play follows:
 * - It starts when the pointer has stayed on the host for `ICON_FX_INTENT_MS`; a pointer that only crosses plays nothing.
 * - Mouse and pen only: touch never plays, and keyboard focus never plays.
 * - `prefers-reduced-motion: reduce`, read when the play would start, plays nothing.
 * - It never restarts while it runs; the next entry after it ended plays again. Leaving mid-gesture lets a one-shot
 *   finish: it ends at rest, so nothing snaps.
 * - A HOLDING telling (`holds`: marks that arrive and stay) is a state: its arrival plays and its end state
 *   stays (`fill: 'forwards'`) while the pointer stays on the host; when the pointer leaves the host (or the document),
 *   the arrival runs backward from where it is, `ICON_FX_LEAVE_RATE` times as fast, and once back at rest its
 *   animations are cancelled (nothing remains). Coming back while it leaves turns it round from where it is, at once.
 * - When a live element's form changes (selected or not) or it unmounts, `stopIconEffect` cancels whatever it plays or
 *   holds, at once: no mark is ever left on the new form.
 * - It runs on the Web Animations API, imperatively: no React state, no re-render. Its animations use `fill: 'none'`,
 *   so once finished nothing of them remains on the element.
 *
 * The listener lives on `window` under one key, so React StrictMode's double effects and vite's module reloads replace
 * it rather than add a second one (never two listeners, never a double play).
 */
import { ICON_FX_INTENT_MS, ICON_FX_LEAVE_RATE, buildIconEffect, resolveIconEffect, type IconEffectName } from './iconEffects.ts';
import { sourceOf } from '../../sdk/core/kernel/inputSource.ts';

/** The attribute that makes an element a hover host: every live icon inside it plays when the pointer settles on it. */
export const ICON_FX_HOST_ATTR = 'data-icon-fx-host';
/** Spread on a host element: `<button {...iconFxHostProps}>`. */
export const iconFxHostProps = { [ICON_FX_HOST_ATTR]: '' } as const;
/** The attribute every live element carries; its value is the effect it plays. */
export const ICON_FX_ATTR = 'data-icon-fx';
/** The glyph name a live icon draws (`data-icon-fx-glyph`), read to find its registry parameters. */
export const ICON_FX_GLYPH_ATTR = 'data-icon-fx-glyph';
/** Present on a non-glyph mark (`LiveMark`), which plays `ICON_FX_MARK`'s parameters. */
export const ICON_FX_MARK_ATTR = 'data-icon-fx-mark';
/** Present on a live icon drawn in its selected form: it plays its story's selected telling. */
export const ICON_FX_SELECTED_ATTR = 'data-icon-fx-selected';
/** On each layer inside a live element: `glyph` (the glyph, whose clip a story animates) or `extras` (the story's SVG). */
export const ICON_FX_LAYER_ATTR = 'data-icon-fx-layer';
/** On each path of the extras' SVG: its index in the story's `extras`. */
export const ICON_FX_EXTRA_ATTR = 'data-icon-fx-extra';
/** On each part's clipped copy inside the glyph layer (`parts`): its index in the story's `parts`. */
export const ICON_FX_PART_ATTR = 'data-icon-fx-part';

const HOST_SELECTOR = `[${ICON_FX_HOST_ATTR}]`;
const LIVE_SELECTOR = `[${ICON_FX_ATTR}]`;

/** Live elements whose effect is running: a play never restarts one. */
const playing = new WeakSet<Element>();

/** A held play (`holds`): its animations (one clock, in step) and whether it is leaving (running backward). */
interface HeldPlay { anims: Animation[]; leaving: boolean }
const held = new Map<Element, HeldPlay>();

/** Ends a held play at once: its animations cancelled, nothing left on the element. */
const endHeld = (el: Element) => {
  const h = held.get(el);
  if (!h) return;
  held.delete(el);
  for (const a of h.anims) { a.onfinish = null; a.cancel(); }
};

/** Runs a held play's animations at `rate` from where they are (forward 1, backward to leave). */
const runAt = (h: HeldPlay, rate: number) => {
  for (const a of h.anims) {
    a.updatePlaybackRate(rate);
    if (a.playState !== 'running') a.play();
  }
};

/** Starts a held play's leave: backward from where it is, or ends it when it has not begun. */
const releaseIconEffect = (el: Element): void => {
  const h = held.get(el);
  if (!h || h.leaving) return;
  if (Number(h.anims[0]?.currentTime ?? 0) <= 0) { endHeld(el); return; }
  h.leaving = true;
  runAt(h, -ICON_FX_LEAVE_RATE);
};

/** Turns a leaving held play round, from where it is. Returns false when `el` has no leaving play. */
const turnRound = (el: Element): boolean => {
  const h = held.get(el);
  if (!h?.leaving) return false;
  h.leaving = false;
  runAt(h, 1);
  return true;
};

/** Stops whatever a live element plays or holds, at once (its form changed, or it unmounts). */
export const stopIconEffect = (el: Element | null): void => {
  if (!el) return;
  endHeld(el);
  playing.delete(el);
  if (typeof (el as HTMLElement).getAnimations === 'function') for (const a of (el as HTMLElement).getAnimations({ subtree: true })) a.cancel();
};

const reducedMotion = (win: Window | null) => !!win?.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Plays one live element's effect now (no intent wait). Returns false when it did not start. */
const playIconEffect = (el: Element): boolean => {
  if (held.has(el)) return turnRound(el);
  if (playing.has(el) || !el.isConnected) return false;
  const win = el.ownerDocument.defaultView;
  if (reducedMotion(win)) return false;
  const spec = resolveIconEffect(el.getAttribute(ICON_FX_GLYPH_ATTR) ?? undefined, (el.getAttribute(ICON_FX_ATTR) || undefined) as IconEffectName | undefined, el.hasAttribute(ICON_FX_MARK_ATTR), el.hasAttribute(ICON_FX_SELECTED_ATTR));
  const animations: Animation[] = [];
  const tracks = buildIconEffect(spec);
  // The extras draw in the glyph's own ink: the glyph span's colour, read now (theme and state included).
  const extras = el.querySelector(`:scope > [${ICON_FX_LAYER_ATTR}="extras"]`) as SVGElement | null;
  const glyphSpan = el.querySelector(`:scope > [${ICON_FX_LAYER_ATTR}="glyph"] > *`);
  if (extras && glyphSpan && win) extras.style.color = win.getComputedStyle(glyphSpan).color;
  const holds = tracks.some((t) => t.holds);
  for (const track of tracks) {
    const layer = (track.layer === 'extra'
      ? extras?.querySelector(`:scope > [${ICON_FX_EXTRA_ATTR}="${track.index}"]`)
      : track.layer === 'part'
        ? el.querySelector(`:scope > [${ICON_FX_LAYER_ATTR}="glyph"] > [${ICON_FX_PART_ATTR}="${track.index}"]`)
        : el.querySelector(`:scope > [${ICON_FX_LAYER_ATTR}="glyph"]`)) as HTMLElement | null;
    if (!layer || typeof layer.animate !== 'function') continue;
    // A holding telling keeps its end state until the pointer leaves; a one-shot leaves nothing behind.
    animations.push(layer.animate(track.keyframes, { duration: track.duration, easing: 'linear', fill: holds ? 'forwards' : 'none' }));
  }
  if (!animations.length) return false;
  if (holds) {
    const h: HeldPlay = { anims: animations, leaving: false };
    held.set(el, h);
    // Back at rest after a leave: cancel, so nothing remains.
    const done = () => { if (held.get(el) === h && h.leaving && h.anims.every((a) => a.playState === 'finished' || Number(a.currentTime ?? 0) <= 0)) endHeld(el); };
    for (const a of animations) a.onfinish = done;
    return true;
  }
  playing.add(el);
  void Promise.allSettled(animations.map((a) => a.finished)).then(() => playing.delete(el));
  return true;
};

/** Plays every live element in a host (the host included when it is one). Returns how many started. */
const playIconEffectsIn = (host: Element): number => {
  if (reducedMotion(host.ownerDocument.defaultView)) return 0;
  const live = host.matches(LIVE_SELECTOR) ? [host, ...host.querySelectorAll(LIVE_SELECTOR)] : [...host.querySelectorAll(LIVE_SELECTOR)];
  return live.filter(playIconEffect).length;
};

/** The live elements of a host (the host included when it is one). */
const liveIn = (host: Element): Element[] => (host.matches(LIVE_SELECTOR) ? [host, ...host.querySelectorAll(LIVE_SELECTOR)] : [...host.querySelectorAll(LIVE_SELECTOR)]);

/** The hover host of a pointer target: the nearest opted-in host, else the nearest live element (its own host). */
const iconFxHostOf = (target: EventTarget | null): Element | null => {
  if (!target || typeof (target as Element).closest !== 'function') return null;
  const el = target as Element;
  return el.closest(HOST_SELECTOR) ?? el.closest(LIVE_SELECTOR);
};

const GLOBAL_KEY = '__accIconFxListener';
interface Installed { owner: unknown; remove: () => void }

/**
 * Installs the delegated listener on `doc`, once. Safe to call from every live element's effect: a second call from
 * this module is a no-op, and a call from a reloaded module replaces the old listener.
 */
export const installIconEffects = (doc: Document = document): void => {
  const win = doc.defaultView as (Window & { [GLOBAL_KEY]?: Installed }) | null;
  if (!win) return;
  const prev = win[GLOBAL_KEY];
  if (prev?.owner === installIconEffects) return;
  prev?.remove();

  let current: Element | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const settleOn = (host: Element | null) => {
    if (host === current) return;
    const left = current;
    current = host;
    clearTimeout(timer);
    timer = undefined;
    // Held marks leave with the pointer, at once.
    if (left) for (const el of liveIn(left)) releaseIconEffect(el);
    if (!host) return;
    // Coming back while they leave turns them round at once; anything else waits for the pointer to settle.
    for (const el of liveIn(host)) turnRound(el);
    timer = setTimeout(() => {
      timer = undefined;
      if (current === host) playIconEffectsIn(host);
    }, ICON_FX_INTENT_MS);
  };
  // The kernel's input source names the device: only a mouse or a pen hovers.
  const isHoverPointer = (e: PointerEvent) => {
    const source = sourceOf(e);
    return source === 'mouse' || source === 'pen';
  };
  const over = (e: PointerEvent) => {
    if (isHoverPointer(e)) settleOn(iconFxHostOf(e.target));
  };
  const out = (e: PointerEvent) => {
    // Leaving the document; moving to another element is handled by that element's pointerover.
    if (isHoverPointer(e) && !e.relatedTarget) settleOn(null);
  };
  doc.addEventListener('pointerover', over, { passive: true });
  doc.addEventListener('pointerout', out, { passive: true });
  win[GLOBAL_KEY] = {
    owner: installIconEffects,
    remove: () => {
      doc.removeEventListener('pointerover', over);
      doc.removeEventListener('pointerout', out);
      clearTimeout(timer);
    },
  };
};

/** Removes the listener (tests). */
export const uninstallIconEffects = (doc: Document = document): void => {
  const win = doc.defaultView as (Window & { [GLOBAL_KEY]?: Installed }) | null;
  win?.[GLOBAL_KEY]?.remove();
  if (win) delete win[GLOBAL_KEY];
};

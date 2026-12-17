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
 * What a phone's screen leaves for the page: the on-screen keyboard over the bottom of the layout viewport, the
 * visual viewport iOS pans to keep a field in view, pinch zoom, and the safe areas around a notch. Every
 * `bindViewport` and `bindAvoidKeyboard` on a window shares one set of listeners and one measurement per event.
 */

export interface ViewportState {
  /** The on-screen keyboard's height while a field has focus, in CSS pixels. 0 without one (a hardware keyboard too). */
  keyboard: number;
  /** How much of the layout viewport's bottom the keyboard covers: less while iOS pans, 0 where the browser resizes the page. */
  keyboardInset: number;
  /** The visual viewport: what is on screen. */
  width: number;
  height: number;
  /** How far the visual viewport is scrolled down (iOS panning a field into view) and across the layout viewport. */
  offsetTop: number;
  offsetLeft: number;
  /** Pinch zoom, 1 when not zoomed. */
  scale: number;
  /** The safe-area insets. All 0 without `viewport-fit=cover`. */
  safeArea: { top: number; right: number; bottom: number; left: number };
}

interface Size {
  width: number;
  layoutHeight: number;
  height: number;
  offsetTop: number;
  offsetLeft: number;
  scale: number;
}

function measure(view: Window): Size {
  const visual = view.visualViewport;
  if (visual) {
    return {
      width: visual.width,
      layoutHeight: view.innerHeight,
      height: visual.height,
      offsetTop: visual.offsetTop,
      offsetLeft: visual.offsetLeft,
      scale: visual.scale || 1,
    };
  }
  return { width: view.innerWidth, layoutHeight: view.innerHeight, height: view.innerHeight, offsetTop: 0, offsetLeft: 0, scale: 1 };
}

const NO_KEYBOARD = new Set(['button', 'checkbox', 'color', 'file', 'hidden', 'image', 'radio', 'range', 'reset', 'submit']);

/** Whether focus on this element opens an on-screen keyboard. A focused frame counts: its field can't be seen. */
export function opensKeyboard(target: EventTarget | null | undefined): boolean {
  let el = target as HTMLElement | null | undefined;
  while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement as HTMLElement;
  if (!el?.tagName) return false;
  if (el.isContentEditable || el.tagName === 'TEXTAREA' || el.tagName === 'IFRAME') return true;
  if (typeof el.closest === 'function' && el.closest('[contenteditable=""], [contenteditable="true"]')) return true;
  return el.tagName === 'INPUT' && !NO_KEYBOARD.has((el as HTMLInputElement).type);
}

/**
 * The keyboard's height: how much less of the screen the page has while a field has focus than before. Compared in
 * screen pixels, so zoom doesn't fake one. Focus moving between fields keeps it; turning the phone measures again.
 */
function keyboardMeter(view: Window) {
  let rest = { width: 0, height: 0 };
  return (size: Size, event?: Event): number => {
    const now = { width: size.width * size.scale, height: size.height * size.scale };
    const moving = event?.type === 'focusout' && opensKeyboard((event as FocusEvent).relatedTarget);
    if (!opensKeyboard(view.document.activeElement) && !moving) {
      // Focus leaves before the keyboard closes: only a resize or a scroll measures the page without it.
      if (!event || !event.type.startsWith('focus')) rest = now;
      return 0;
    }
    if (Math.abs(now.width - rest.width) > 1) rest = { width: now.width, height: size.layoutHeight * size.scale };
    return Math.max(0, Math.round((rest.height - now.height) / size.scale));
  };
}

/** The part of the layout viewport's bottom under the keyboard. No keyboard (none open, or a hardware one): 0. */
function insetOf(size: Size, keyboard: number): number {
  if (keyboard <= 0) return 0;
  const covered = Math.max(0, size.layoutHeight - size.offsetTop - size.height);
  return Math.round(Math.min(keyboard, covered));
}

type Follower = (size: Size, keyboard: number, event?: Event) => void;

interface SharedViewport {
  followers: Set<Follower>;
  keyboard: number;
  stop: () => void;
}

const byView = new WeakMap<Window, SharedViewport>();

// Made in its own function, so its closures never hold a follower or its element.
function share(view: Window): SharedViewport {
  const meter = keyboardMeter(view);
  const followers = new Set<Follower>();
  const shared: SharedViewport = { followers, keyboard: 0, stop: () => {} };
  const onEvent = (event: Event) => {
    const size = measure(view);
    shared.keyboard = meter(size, event);
    for (const follow of [...followers]) follow(size, shared.keyboard, event);
  };
  const visual = view.visualViewport;
  visual?.addEventListener('resize', onEvent);
  visual?.addEventListener('scroll', onEvent);
  view.addEventListener('resize', onEvent);
  view.document.addEventListener('focusin', onEvent);
  view.document.addEventListener('focusout', onEvent);
  shared.stop = () => {
    visual?.removeEventListener('resize', onEvent);
    visual?.removeEventListener('scroll', onEvent);
    view.removeEventListener('resize', onEvent);
    view.document.removeEventListener('focusin', onEvent);
    view.document.removeEventListener('focusout', onEvent);
    byView.delete(view);
  };
  shared.keyboard = meter(measure(view));
  byView.set(view, shared);
  return shared;
}

function follow(view: Window, follower: Follower): () => void {
  const shared = byView.get(view) ?? share(view);
  shared.followers.add(follower);
  // A late joiner hears the keyboard as it stands: measuring anew between one field's blur and the next one's focus
  // would read the page under an open keyboard as the page without one.
  follower(measure(view), shared.keyboard);
  return () => {
    if (shared.followers.delete(follower) && shared.followers.size === 0) shared.stop();
  };
}

/** How many viewport followers a window has (a count gate for tests). */
export const viewportFollowers = (view: Window): number => byView.get(view)?.followers.size ?? 0;

const SIDES = ['top', 'right', 'bottom', 'left'] as const;

// `env()` can't be read from script, so a hidden element pads itself with it.
function safeAreaProbe(doc: Document): HTMLElement {
  const probe = doc.createElement('div');
  probe.setAttribute('aria-hidden', 'true');
  probe.setAttribute('data-sdk-safe-area-probe', '');
  probe.style.cssText = `position:fixed;top:0;left:0;width:0;height:0;visibility:hidden;pointer-events:none;${SIDES.map((side) => `padding-${side}:env(safe-area-inset-${side},0px)`).join(';')}`;
  doc.body.append(probe);
  return probe;
}

function safeAreaOf(view: Window, probe: HTMLElement): ViewportState['safeArea'] {
  const style = view.getComputedStyle(probe);
  const side = (name: (typeof SIDES)[number]) => Math.round(Number.parseFloat(style.getPropertyValue(`padding-${name}`)) || 0);
  return { top: side('top'), right: side('right'), bottom: side('bottom'), left: side('left') };
}

const VARIABLES = ['--keyboard-inset', '--visual-viewport-width', '--visual-viewport-height', '--visual-viewport-top'] as const;

export interface BindViewportOptions {
  /** Hears every change, and once at the start. */
  onChange?: (viewport: ViewportState) => void;
}

/**
 * Follows the viewport on `el`: `--keyboard-inset`, `--visual-viewport-width`, `--visual-viewport-height` and
 * `--visual-viewport-top`, plus `data-keyboard` while a keyboard covers part of the page. Returns a cleanup that
 * removes what it wrote.
 */
export function bindViewport(el: HTMLElement, options: BindViewportOptions = {}): () => void {
  const doc = el.ownerDocument;
  const view = doc.defaultView;
  if (!view || !doc.body) return () => {};
  const probe = safeAreaProbe(doc);
  let safeArea = safeAreaOf(view, probe);
  let last = '';
  const write = (name: string, px: number) => {
    const value = `${px}px`;
    if (el.style.getPropertyValue(name) !== value) el.style.setProperty(name, value);
  };
  const stop = follow(view, (size, keyboard, event) => {
    // Safe areas change only with the window's size, and reading them costs a style pass.
    if (event?.type === 'resize') safeArea = safeAreaOf(view, probe);
    const state: ViewportState = {
      keyboard,
      keyboardInset: insetOf(size, keyboard),
      width: Math.round(size.width),
      height: Math.round(size.height),
      offsetTop: Math.round(size.offsetTop),
      offsetLeft: Math.round(size.offsetLeft),
      scale: size.scale,
      safeArea,
    };
    write('--keyboard-inset', state.keyboardInset);
    write('--visual-viewport-width', state.width);
    write('--visual-viewport-height', state.height);
    write('--visual-viewport-top', state.offsetTop);
    el.toggleAttribute('data-keyboard', state.keyboardInset > 0);
    const key = JSON.stringify(state);
    if (key === last) return;
    last = key;
    options.onChange?.(state);
  });
  return () => {
    stop();
    probe.remove();
    for (const name of VARIABLES) el.style.removeProperty(name);
    el.removeAttribute('data-keyboard');
  };
}

type Length = { percent: number; px: number };

/** A translate's length as computed style keeps it: `-50%`, `12px`, or `calc(-50% - 120px)`. */
function lengthOf(value: string): Length {
  const length: Length = { percent: 0, px: 0 };
  for (const match of value.replace(/\s+/g, '').matchAll(/([+-]?[\d.]+(?:e[+-]?\d+)?)(%|px)?/gi)) {
    const amount = Number.parseFloat(match[1] ?? '0');
    if (match[2] === '%') length.percent += amount;
    else length.px += amount;
  }
  return length;
}

const cssLength = ({ percent, px }: Length) => (percent ? `calc(${percent}% ${px < 0 ? '-' : '+'} ${Math.abs(px)}px)` : `${px}px`);

export interface AvoidKeyboardOptions {
  /** Hears the lift in CSS pixels each time it changes (0 when the keyboard closes). */
  onLift?: (lift: number) => void;
}

/**
 * Keeps `el` above the on-screen keyboard (a composer, a bottom toolbar): while a keyboard is open, it lifts `el`
 * through its `translate` by as much of it as lies below what is on screen, and sets `data-keyboard`. Its own
 * translate stays, percentages too. An element below the layout viewport stays put; a scroll of the page or any
 * container measures again, once a frame. Returns a cleanup that puts `el`'s own `translate` back.
 */
export function bindAvoidKeyboard(el: HTMLElement, options: AvoidKeyboardOptions = {}): () => void {
  const doc = el.ownerDocument;
  const view = doc.defaultView;
  const visual = view?.visualViewport;
  if (!view || !visual || !doc.body) return () => {};
  const own = el.style.translate;
  const computed = view.getComputedStyle(el).translate;
  const [restX = '0px', restY = '0px', restZ] = !computed || computed === 'none' ? [] : computed.split(/ (?![^(]*\))/);
  const rest = lengthOf(restY);
  // iOS measures boxes from the visual viewport while it pans, others from the layout viewport: a fixed element at
  // the top marks where the layout starts.
  const origin = doc.createElement('div');
  origin.setAttribute('aria-hidden', 'true');
  origin.setAttribute('data-sdk-viewport-origin', '');
  origin.style.cssText = 'position:fixed;top:0;left:0;width:0;height:0;visibility:hidden;pointer-events:none';
  doc.body.append(origin);

  let keyboard = 0;
  let lifted = 0;
  const covered = () => {
    const box = el.getBoundingClientRect();
    const shift = origin.getBoundingClientRect().top - lifted;
    const top = box.top - shift;
    if (top >= view.innerHeight) return 0;
    const bottom = Math.min(box.bottom - shift, view.innerHeight);
    return Math.round(Math.max(0, bottom - visual.offsetTop - visual.height));
  };
  const update = () => {
    el.toggleAttribute('data-keyboard', keyboard > 0);
    const next = keyboard ? covered() : 0;
    if (next === lifted) return;
    lifted = next;
    el.style.translate = lifted ? [restX, cssLength({ percent: rest.percent, px: rest.px - lifted }), restZ].filter(Boolean).join(' ') : own;
    options.onLift?.(lifted);
  };
  let frame = 0;
  const scrolled = () => {
    if (!keyboard && !lifted) return;
    view.cancelAnimationFrame(frame);
    frame = view.requestAnimationFrame(update);
  };
  const stop = follow(view, (_, height, event) => {
    keyboard = height;
    if (event?.type === 'scroll') scrolled();
    else update();
  });
  // A container's scroll doesn't bubble: the window hears each one on the way down.
  view.addEventListener('scroll', scrolled, { capture: true, passive: true });
  return () => {
    view.cancelAnimationFrame(frame);
    stop();
    view.removeEventListener('scroll', scrolled, { capture: true });
    origin.remove();
    el.style.translate = own;
    el.removeAttribute('data-keyboard');
  };
}

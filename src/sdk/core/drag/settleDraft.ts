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

// What every move through a draft shares, in a list, a grid, a tree or between lists: the draft in state that
// renders as the item moves, a drop that commits through the caller's change and waits for a controlled value, a
// cancel that puts it back, focus that follows a keyboard move, coalesced announcements, and gesture cues.

import { announce, type Politeness } from '../kernel/announce.ts';
import type { InputSource } from '../kernel/inputSource.ts';
import { cueOf, type Feedback, type GesturePhase } from '../kernel/feedback.ts';
import type { Store } from '../kernel/store.ts';

/**
 * Keeps a draft on screen until a controlled value catches up with a drop: `clear` runs at once when `value()`
 * already moved off `before`, else on the next store change that moves it, else after `timeout` ms (the owner
 * kept its value). Returns a cleanup that drops the wait without clearing, so a destroyed owner leaves no timer.
 */
export function settleDraft(
  store: { subscribe: (listener: () => void) => () => void },
  value: () => unknown,
  before: unknown,
  clear: () => void,
  options: { timeout?: number } = {},
): () => void {
  if (value() !== before) {
    clear();
    return () => {};
  }
  let live = true;
  const done = () => {
    if (!live) return;
    stop();
    clear();
  };
  const unsubscribe = store.subscribe(() => {
    if (value() !== before) done();
  });
  const timer = setTimeout(done, options.timeout ?? 0);
  function stop() {
    live = false;
    unsubscribe();
    clearTimeout(timer);
  }
  return stop;
}

/** How long move announcements wait for the next move, so keys held down are read once, at the final place. */
export const MOVE_ANNOUNCE_MS = 150;

export interface Announcer {
  /** Reads `text` now, dropping any move still waiting. */
  now(text: string): void;
  /** Reads `text` once no newer move arrives for `delay` ms. */
  later(text: string): void;
  /** Drops a waiting move. */
  clear(): void;
}

/** How long a dropped draft waits for a controlled owner to take the new value before it lets go (ACC's columns). */
export const SETTLE_TIMEOUT_MS = 800;

export function createAnnouncer(options: {
  politeness: () => Politeness;
  delay: () => number;
  /** Speaks instead of the SDK's live regions, for an owner with its own (`role="status"` beside the list). */
  say?: () => ((text: string) => void) | undefined;
}): Announcer {
  const speak = (text: string) => {
    const own = options.say?.();
    if (own) own(text);
    else announce(text, { politeness: options.politeness() });
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const clear = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };
  return {
    now(text) {
      clear();
      speak(text);
    },
    later(text) {
      clear();
      const delay = options.delay();
      if (delay <= 0) {
        speak(text);
        return;
      }
      timer = setTimeout(() => {
        timer = undefined;
        speak(text);
      }, delay);
    },
    clear,
  };
}

const FOCUSABLE = 'button, input, select, textarea, a[href], [tabindex]';

/**
 * The name screen readers hear for an item: its `aria-label`, else its text without hidden parts and without the
 * controls inside it (a grip's glyph, a checkbox), so "Move Cost" and "drag_indicator" never leak into the name.
 */
export function itemLabel(el: Element | undefined): string {
  if (!el) return '';
  const own = el.getAttribute('aria-label');
  if (own) return own;
  let text = '';
  const walker = el.ownerDocument.createTreeWalker(el, 4 /* NodeFilter.SHOW_TEXT */);
  while (walker.nextNode()) {
    const parent = walker.currentNode.parentElement;
    const skipped = parent?.closest('[aria-hidden="true"], [hidden], button, input, select, textarea, [role="button"], [data-sdk-drag-ignore]');
    if (skipped && skipped !== el && el.contains(skipped)) continue;
    text += walker.currentNode.textContent ?? '';
  }
  return text.replace(/\s+/g, ' ').trim();
}

/**
 * Keeps focus where it was in an item that a framework moves or renders again: on the same element if it is still
 * in the page, else on the element at the same place inside the item's new element. Checks after the render
 * (a microtask) and again on the next frame. `reveal` scrolls the item into view, nearest edge.
 */
export function followFocus(element: (key: string) => HTMLElement | undefined, key: string, reveal = false): (() => void) | undefined {
  const item = element(key);
  const doc = item?.ownerDocument ?? (typeof document === 'undefined' ? null : document);
  const active = doc?.activeElement as HTMLElement | null | undefined;
  if (!doc || !item || !active || !item.contains(active)) return undefined;
  const at = active === item ? -1 : [...item.querySelectorAll<HTMLElement>(FOCUSABLE)].indexOf(active);
  const restore = () => {
    const now = element(key);
    if (!now) return;
    const target = active.isConnected && now.contains(active) ? active : at === -1 ? now : now.querySelectorAll<HTMLElement>(FOCUSABLE)[at];
    if (!target) return;
    if (doc.activeElement !== target && (doc.activeElement === doc.body || doc.activeElement === null || !doc.activeElement.isConnected || doc.activeElement === active)) {
      target.focus({ preventScroll: true });
    }
    if (reveal) target.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  };
  queueMicrotask(restore);
  const view = doc.defaultView;
  if (view?.requestAnimationFrame) view.requestAnimationFrame(restore);
  // The owner may call it again after the render that moved the item (a layout effect), before anyone sees the blur.
  return restore;
}

/** The phase of a draft: following the pointer or keys, or landing (the ghost glides; the value may be settling). */
export type DraftPhase = 'moving' | 'landing';

/** What every draft carries. */
export interface DraftBase {
  key: string;
  /** Whether a pointer moves it, rather than the keyboard. */
  pointer: boolean;
  phase: DraftPhase;
}

export type DropReason = 'drag' | 'keyboard-move' | 'imperative';

export interface DraftMoveConfig<S extends object, D extends DraftBase, V> {
  store: Store<S>;
  draft: keyof S & string;
  value: keyof S & string;
  shown: (draft: D) => V;
  same: (a: V, b: V) => boolean;
  /** The draft over a value the owner changed mid-move, or null when the item is gone. */
  rebase: (draft: D, value: V, moved: boolean) => D | null;
  /** The draft put back on the value it started from (for a cancel). */
  restore: (draft: D, value: V) => D;
  /** Commits a moved draft. False when the change was canceled. */
  commit: (draft: D, init: { reason: DropReason; event?: Event; source: InputSource }) => boolean;
  /** `stay` is a drop where the item started; `cancel` also speaks for a drop the owner refused. */
  message: (type: 'grab' | 'move' | 'drop' | 'cancel' | 'stay', draft: D, shown: V) => string;
  element: (key: string) => HTMLElement | undefined;
  announcer: Announcer;
  feedback?: () => Feedback | undefined;
  target: () => string;
  onDestroy(cleanup: () => void): void;
  /** Runs when a draft goes away for good (landed and settled, or dropped by a rebase). */
  onCleared?: (draft: D) => void;
  /** How long a drop waits for a controlled value before the draft lets go. Defaults to `SETTLE_TIMEOUT_MS`. */
  settleTimeout?: () => number | undefined;
  /** Runs just before a draft is put back (a cancel, a refused drop), so the owner measures for the glide home. */
  onRestore?: () => void;
}

/** The engine behind createReorder, createTreeReorder and createTransfer. */
export function createDraftMove<S extends object, D extends DraftBase, V>(config: DraftMoveConfig<S, D, V>) {
  const { store } = config;
  const draft = () => (store.get()[config.draft] as D | null) ?? null;
  const value = () => store.get()[config.value] as V;
  let moved = false;
  let generation = 0;
  let stopSettle: (() => void) | null = null;
  let destroyed = false;

  const write = (next: D | null) => store.set({ [config.draft]: next } as unknown as Partial<S>);
  const setDraft = (next: D | null) => {
    moved = !!next && !!draft() && next.phase === 'moving';
    write(next);
  };
  const cue = (phase: GesturePhase, source: InputSource) =>
    cueOf(config.feedback?.(), { phase, target: config.target(), source });

  function clear(expected: D) {
    const current = draft();
    if (!current || current.key !== expected.key) return;
    write(null);
    config.onCleared?.(current);
  }

  // A controlled owner that changes the value mid-move (an item added or removed) moves the draft with it.
  config.onDestroy(
    store.subscribe((state, previous) => {
      const current = state[config.draft] as D | null;
      if (!current || current.phase !== 'moving' || Object.is(state[config.value], previous[config.value])) return;
      const next = config.rebase(current, state[config.value] as V, moved);
      if (!next) {
        write(null);
        config.onCleared?.(current);
        return;
      }
      if (!config.same(config.shown(next), config.shown(current))) write(next);
    }),
  );
  config.onDestroy(() => {
    destroyed = true;
    stopSettle?.();
    config.announcer.clear();
  });

  /** Ends a draft: waits for `landing` (the ghost's glide) and for a controlled value, then clears. */
  function settle(next: D, before: V, changed: boolean, landing?: Promise<void>) {
    const ticket = ++generation;
    stopSettle?.();
    stopSettle = null;
    const afterLanding = () => {
      if (destroyed || ticket !== generation) return;
      if (!changed) {
        clear(next);
        return;
      }
      stopSettle = settleDraft(store, value, before, () => clear(next), { timeout: config.settleTimeout?.() ?? SETTLE_TIMEOUT_MS });
    };
    if (landing) landing.then(afterLanding, afterLanding);
    else afterLanding();
  }

  /** Puts a draft back on the value, says so and cues `cancel`. The owner measures first, so the neighbors glide home. */
  function putBack(from: D, source: InputSource): D {
    config.onRestore?.();
    const back = { ...config.restore(from, value()), phase: 'landing' as const };
    write(back);
    config.announcer.now(config.message('cancel', back, config.shown(back)));
    cue('cancel', source);
    return back;
  }

  /**
   * A committed drop whose controlled value has not moved yet: nothing is said or cued until the owner answers. The
   * value arriving says the drop and cues `rest`; an owner that kept its value through the settle wait refused it,
   * so the draft goes back with the cancel's words, cue and glide (XF-05). The draft clears once the ghost has landed.
   */
  function awaitOwner(landed: D, before: V, say: () => void, source: InputSource, landing?: Promise<void>) {
    const ticket = ++generation;
    stopSettle?.();
    let decided = false;
    let landedDone = !landing;
    let last = landed;
    const finish = () => {
      if (destroyed || ticket !== generation || !decided || !landedDone) return;
      clear(last);
    };
    stopSettle = settleDraft(
      store,
      value,
      before,
      () => {
        if (destroyed || ticket !== generation) return;
        decided = true;
        if (!Object.is(value(), before)) say();
        else last = putBack(landed, source);
        finish();
      },
      { timeout: config.settleTimeout?.() ?? SETTLE_TIMEOUT_MS },
    );
    landing?.then(
      () => {
        landedDone = true;
        finish();
      },
      () => {
        landedDone = true;
        finish();
      },
    );
  }

  return {
    draft,
    value,
    setDraft,
    cue,
    /** Picks an item up: writes the draft, says so, and plays `trigger` for a pointer. */
    start(next: D, source: InputSource) {
      generation++;
      stopSettle?.();
      stopSettle = null;
      moved = false;
      write(next);
      config.announcer.now(config.message('grab', next, config.shown(next)));
      cue('trigger', source);
    },
    /** A step: writes the draft, says where it is (coalesced), and plays `nudge` for a pointer unless `quiet` (the drop's own frame). */
    step(next: D, source: InputSource, quiet = false) {
      setDraft(next);
      config.announcer.later(config.message('move', next, config.shown(next)));
      if (!quiet) cue('nudge', source);
    },
    /**
     * Drops the draft where it is. Returns whether a change committed. A controlled value that has not moved yet is
     * waited for before the drop is said (see `awaitOwner`).
     */
    drop(reason: DropReason, init: { event?: Event; source: InputSource; landing?: (draft: D) => Promise<void> }) {
      const current = draft();
      if (!current || current.phase !== 'moving') return false;
      const before = value();
      const changed = !config.same(config.shown(current), before);
      const committed = changed && config.commit(current, { reason, event: init.event, source: init.source });
      if (changed && !committed) {
        const back = putBack(current, init.source);
        settle(back, before, false, init.landing?.(back));
        return false;
      }
      const landed = { ...current, phase: 'landing' as const };
      write(landed);
      // A drop where the item started says it did not move; a moved one says where it is now.
      const say = () => {
        config.announcer.now(config.message(changed ? 'drop' : 'stay', landed, config.shown(landed)));
        cue('rest', init.source);
      };
      if (committed && Object.is(value(), before)) {
        awaitOwner(landed, before, say, init.source, init.landing?.(landed));
        return true;
      }
      say();
      settle(landed, before, committed, init.landing?.(landed));
      return committed;
    },
    /** Puts the draft back where it started. */
    cancel(init: { source: InputSource; landing?: (draft: D) => Promise<void> }) {
      const current = draft();
      if (!current || current.phase !== 'moving') return false;
      const back = putBack(current, init.source);
      settle(back, value(), false, init.landing?.(back));
      return true;
    },
    /** Clears a draft at once, whatever its phase (an owner gone, a destroy). */
    abandon() {
      generation++;
      stopSettle?.();
      stopSettle = null;
      const current = draft();
      if (current) {
        write(null);
        config.onCleared?.(current);
      }
    },
  };
}

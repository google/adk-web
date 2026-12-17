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

import { isInertOrHidden } from '../kernel/dom.ts';
import { reducedMotionOf, type Feedback } from '../kernel/feedback.ts';
import { focusTemporarily, lostReason } from './focusRecovery.ts';

/** How a `keepFocus` call ended. */
export type KeepFocusResult = 'focused' | 'fallback' | 'moved' | 'timeout' | 'canceled';

export interface KeepFocusOptions {
  /**
   * How long to keep trying, in ms, for an element that renders late (actions that load after a switch). `0` (the
   * default) tries a microtask and a task after the call, enough for a framework to re-render a moved element.
   */
  within?: number;
  /** Keeps putting focus back whenever it falls to the page, for the whole `within` window (a page still settling). */
  hold?: boolean;
  /** Focused when `within` ends and the element never took focus, like the page heading (given `tabindex="-1"` until it blurs). */
  fallback?: () => HTMLElement | null | undefined;
  /** Where a late element appears, watched for changes. Defaults to the document body. */
  root?: () => Node | null | undefined;
  /** Scrolls the element into view (nearest edge), smoothly unless motion is reduced. Defaults to false. */
  scroll?: boolean;
  /** Reduced motion for `scroll`; defaults to the media query. */
  feedback?: Feedback;
  /** Hears how the call ended. */
  onDone?: (result: KeepFocusResult) => void;
}

/** ACC's arrival rule: wait up to 3000 ms for the element, then focus the page heading (fleet actions after a switch). */
export const ACC_KEEP_FOCUS_ARRIVAL: KeepFocusOptions = {
  within: 3000,
  fallback: () => (typeof document === 'undefined' ? null : document.querySelector<HTMLElement>('h1')),
};

/** ACC's settle rule: for 1500 ms after a page swap, focus that falls to the page goes back to the element (onboarding done). */
export const ACC_KEEP_FOCUS_SETTLE: KeepFocusOptions = { within: 1500, hold: true };

/**
 * The first element with an id that a person can reach: a view leaving the page keeps its copy of an id through its
 * exit (inert or hidden), and `getElementById` returns that copy first.
 */
export function elementById(id: string, doc: Document | undefined = typeof document === 'undefined' ? undefined : document): HTMLElement | null {
  if (!doc) return null;
  const first = doc.getElementById(id);
  if (!first || !isInertOrHidden(first)) return first;
  const escaped = typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(id) : id.replace(/["\\]/g, '\\$&');
  return [...doc.querySelectorAll<HTMLElement>(`[id="${escaped}"]`)].find((el) => !isInertOrHidden(el)) ?? null;
}

/**
 * Puts focus on the element `element()` returns once it can take it: after a framework moved or re-rendered the
 * focused element, or when the element renders late (`within`). Acts only while focus sits where it can't stay (the
 * page body, a removed, disabled or inert element, an ancestor of the target) or is still where it was at the call,
 * so a person who moves focus first wins. Returns a cancel; no timer or observer outlives it.
 */
export function keepFocus(element: () => HTMLElement | null | undefined, options: KeepFocusOptions = {}): () => void {
  if (typeof document === 'undefined') return () => undefined;
  const within = Math.max(0, options.within ?? 0);
  const doc = element()?.ownerDocument ?? document;
  let from: Element | null = doc.activeElement;
  let done = false;
  let succeeded = false;
  const timers: ReturnType<typeof setTimeout>[] = [];
  let observer: MutationObserver | null = null;

  const onFocusOut = () => queueMicrotask(attempt);

  function finish(result: KeepFocusResult) {
    if (done) return;
    done = true;
    timers.forEach(clearTimeout);
    observer?.disconnect();
    doc.removeEventListener('focusout', onFocusOut, true);
    options.onDone?.(result);
  }

  /** Whether focus may be moved now: it fell, sits on an unusable element or an ancestor, or hasn't moved since the call. */
  function free(el: HTMLElement | null): boolean {
    const active = doc.activeElement;
    if (!active || active === doc.body || active === doc.documentElement) return true;
    if (active === from) return true;
    if (lostReason(active)) return true;
    return !!el && active !== el && active.contains(el);
  }

  function attempt() {
    if (done) return;
    const el = element() ?? null;
    if (el && doc.activeElement === el) {
      succeeded = true;
      from = el;
      if (!options.hold) finish('focused');
      return;
    }
    if (!free(el)) return finish('moved');
    if (!el || lostReason(el)) return;
    if (!focusTemporarily(el)) return;
    succeeded = true;
    from = el;
    if (options.scroll && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: reducedMotionOf(options.feedback) ? 'auto' : 'smooth' });
    }
    if (!options.hold) finish('focused');
  }

  queueMicrotask(attempt);
  timers.push(setTimeout(attempt));
  if (within > 0) {
    const root = options.root?.() ?? doc.body;
    if (typeof MutationObserver !== 'undefined' && root) {
      observer = new MutationObserver(attempt);
      observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled', 'hidden', 'inert'] });
    }
    doc.addEventListener('focusout', onFocusOut, true);
    timers.push(
      setTimeout(() => {
        if (done) return;
        if (succeeded) return finish('focused');
        const fallback = options.fallback?.();
        if (fallback && free(fallback) && focusTemporarily(fallback)) return finish('fallback');
        finish('timeout');
      }, within),
    );
  } else {
    // Without a window, the task attempt is the last one.
    timers.push(setTimeout(() => finish(succeeded ? 'focused' : 'timeout')));
  }
  return () => finish('canceled');
}

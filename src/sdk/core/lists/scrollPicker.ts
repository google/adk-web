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

import { isRTL } from '../kernel/env.ts';
import { isComposing } from '../kernel/events.ts';
import { cueOf, reducedMotionOf, type Feedback } from '../kernel/feedback.ts';
import type { InputSource } from '../kernel/inputSource.ts';
import { stepFor } from '../focus/collection.ts';
import { createTypeahead, isTypeaheadKey, labelOf, type TypeaheadOptions } from '../focus/typeahead.ts';

export type ScrollPickerReason = 'scroll' | 'drag' | 'list-navigation' | 'item-press';

export interface ScrollPickerSelectDetails {
  element: HTMLElement;
  reason: ScrollPickerReason;
  source: InputSource;
  event?: Event;
}

export interface ScrollPickerOptions {
  /** Defaults to the list's `aria-orientation`, else vertical. */
  orientation?: 'vertical' | 'horizontal';
  /** The options inside the list. Defaults to `[role="option"]`. */
  selector?: string;
  /** Hears the option that comes to rest at the center. Write `aria-selected` from it; the picker follows that attribute. */
  onSelect?: (index: number, details: ScrollPickerSelectDetails) => void;
  /** Ms of scroll silence that count as rest where `scrollend` is missing. Defaults to 120. */
  restDelay?: number;
  /** Px a mouse must travel before a press becomes a drag. Defaults to 3. */
  dragSlop?: number;
  /** Cues at `trigger` (a drag starts), `nudge` (a new option crosses the center), `rest` and `cancel`; reduced motion. */
  feedback?: Feedback;
  /** The cue target word. Defaults to `picker`. */
  target?: string;
  /** Typing a character moves to the next option whose label starts with it (APG listbox). Defaults to true. */
  typeahead?: boolean | TypeaheadOptions;
}

/** The fractional option index at a scroll center, from the options' centers. Pure. */
export function pickerPosition(centers: readonly number[], at: number): number {
  if (!centers.length) return 0;
  if (at <= (centers[0] as number)) return 0;
  const last = centers.length - 1;
  if (at >= (centers[last] as number)) return last;
  let low = 0;
  let high = last;
  while (high - low > 1) {
    const middle = (low + high) >> 1;
    if ((centers[middle] as number) <= at) low = middle;
    else high = middle;
  }
  const from = centers[low] as number;
  const to = centers[high] as number;
  return low + (to === from ? 0 : (at - from) / (to - from));
}

const isDisabledOption = (el: Element) => el.getAttribute('aria-disabled') === 'true';

/**
 * A wheel: the option at the center of a scrolling list is the value. Rest is read from `scrollend`, with a timer
 * where it is missing; it settles on the nearest enabled option. A mouse drags it (scroll snap off during the drag,
 * the list's own inline styles put back after, and the click that ends a drag ignored); touch and wheel scroll
 * natively and interrupt the picker's own scroll. Centers are measured in layout pixels, so a scale transform (a
 * popup opening) never skews them; RTL horizontal lists run from the right; a list bound while hidden centers its
 * value once it gets a size. Each option gets `--picker-offset` (its distance from the center, in options).
 */
export function bindScrollPicker(list: HTMLElement, options: ScrollPickerOptions = {}): () => void {
  const doc = list.ownerDocument;
  const view = doc.defaultView;
  const restDelay = options.restDelay ?? 120;
  const slop = options.dragSlop ?? 3;
  const cueTarget = options.target ?? 'picker';
  const supportsScrollEnd = 'onscrollend' in list;
  const typeahead = options.typeahead === false ? null : createTypeahead(typeof options.typeahead === 'object' ? options.typeahead : {});
  let vertical = true;
  let rtl = false;
  let items: HTMLElement[] = [];
  let centers: number[] = [];
  let sized = false;
  let selected = -1;
  let crossed = -1;
  let target: number | null = null;
  let source: InputSource = 'programmatic';
  let touching = false;
  let restTimer: ReturnType<typeof setTimeout> | undefined;
  let frame: number | null = null;
  let suppressClick = false;
  let dragged = false;
  let drag: { id: number; from: number; scroll: number; moved: boolean; start: number } | null = null;
  let destroyed = false;
  const saved = new Map<string, [string, string]>();
  const painted: string[] = [];

  function override(name: string, value: string) {
    if (!saved.has(name)) saved.set(name, [list.style.getPropertyValue(name), list.style.getPropertyPriority(name)]);
    list.style.setProperty(name, value);
  }
  function restoreStyles() {
    for (const [name, [value, priority]] of saved) {
      if (value) list.style.setProperty(name, value, priority);
      else list.style.removeProperty(name);
    }
    saved.clear();
  }

  const readScroll = () => (vertical ? list.scrollTop : rtl ? -list.scrollLeft : list.scrollLeft);
  const viewSize = () => (vertical ? list.clientHeight : list.clientWidth);
  const maxScroll = () => Math.max(0, vertical ? list.scrollHeight - list.clientHeight : list.scrollWidth - list.clientWidth);
  function writeScroll(to: number, behavior: ScrollBehavior = 'auto') {
    const value = Math.min(maxScroll(), Math.max(0, to));
    if (typeof list.scrollTo === 'function') list.scrollTo(vertical ? { top: value, behavior } : { left: rtl ? -value : value, behavior });
    else if (vertical) list.scrollTop = value;
    else list.scrollLeft = rtl ? -value : value;
  }

  function measure() {
    const orientation = options.orientation ?? list.getAttribute('aria-orientation');
    vertical = orientation !== 'horizontal';
    rtl = !vertical && isRTL(list);
    items = [...list.querySelectorAll<HTMLElement>(options.selector ?? '[role="option"]')];
    const box = list.getBoundingClientRect();
    const size = vertical ? box.height : box.width;
    sized = size > 0;
    // A transform scales boxes but not scroll positions, so centers are scaled back to layout pixels.
    const layout = vertical ? list.offsetHeight : list.offsetWidth;
    const scale = sized && layout > 0 && Math.abs(layout - size) > 0.5 ? layout / size : 1;
    const at = readScroll();
    centers = items.map((item) => {
      const rect = item.getBoundingClientRect();
      const offset = vertical ? (rect.top + rect.height / 2 - box.top) * scale - list.clientTop : (rect.left + rect.width / 2 - box.left) * scale - list.clientLeft;
      return (rtl ? list.clientWidth - offset : offset) + at;
    });
    painted.length = 0;
  }

  const position = () => pickerPosition(centers, readScroll() + viewSize() / 2);

  function paint() {
    frame = null;
    if (destroyed) return;
    const at = position();
    items.forEach((item, index) => {
      const offset = String(Math.round((index - at) * 1000) / 1000);
      if (painted[index] !== offset) {
        painted[index] = offset;
        item.style.setProperty('--picker-offset', offset);
      }
    });
    const nearest = Math.round(at);
    if (nearest !== crossed) {
      if (crossed !== -1 && target === null) cueOf(options.feedback, { phase: 'nudge', target: cueTarget, source });
      crossed = nearest;
    }
  }
  function schedulePaint() {
    if (frame !== null) return;
    frame = typeof requestAnimationFrame === 'function' ? requestAnimationFrame(paint) : (setTimeout(paint, 16) as unknown as number);
  }

  /** The enabled option nearest a fractional position, the closer side first. */
  function nearestEnabled(at: number): number {
    if (!items.length) return -1;
    const clamped = Math.min(items.length - 1, Math.max(0, at));
    const below = Math.floor(clamped);
    for (let step = 0; step < items.length; step++) {
      const low = below - step;
      const high = below + 1 + step;
      const pair = clamped - low <= high - clamped ? [low, high] : [high, low];
      for (const candidate of pair) {
        const item = items[candidate];
        if (item && !isDisabledOption(item)) return candidate;
      }
    }
    return -1;
  }

  function centerOn(index: number, animate: boolean) {
    const center = centers[index];
    if (center === undefined) return;
    const to = Math.min(maxScroll(), Math.max(0, center - viewSize() / 2));
    if (Math.abs(to - readScroll()) < 1) {
      target = null;
      return;
    }
    target = to;
    writeScroll(to, animate && !reducedMotionOf(options.feedback) ? 'smooth' : 'auto');
  }

  function select(index: number, reason: ScrollPickerReason, event?: Event) {
    const element = items[index];
    if (!element || index === selected) return;
    selected = index;
    options.onSelect?.(index, { element, reason, source: reason === 'list-navigation' ? 'keyboard' : source, event });
    const active = doc.activeElement;
    if (active && active !== element && items.includes(active as HTMLElement) && element.hasAttribute('tabindex')) element.focus({ preventScroll: true });
  }

  function rest(event?: Event) {
    if (drag?.moved || touching || destroyed) return;
    // The picker's own smooth scroll is still on its way.
    if (target !== null && Math.abs(readScroll() - target) >= 1) return;
    clearTimeout(restTimer);
    target = null;
    measure();
    const pick = nearestEnabled(position());
    if (pick === -1) return;
    const center = centers[pick] as number;
    if (Math.abs(center - (readScroll() + viewSize() / 2)) >= 1) {
      // Settle on the nearest enabled option first; rest runs again when that scroll lands.
      centerOn(pick, true);
      if (target !== null) return;
    }
    const reason: ScrollPickerReason = dragged ? 'drag' : 'scroll';
    dragged = false;
    select(pick, reason, event);
    cueOf(options.feedback, { phase: 'rest', target: cueTarget, source });
    source = 'programmatic';
  }

  function onScroll() {
    schedulePaint();
    // The picker's own scroll arrived; rest still runs, so a scroll that needed settling selects.
    if (target !== null && Math.abs(readScroll() - target) < 1) target = null;
    if (!supportsScrollEnd) {
      clearTimeout(restTimer);
      restTimer = setTimeout(() => rest(), restDelay);
    }
  }
  const onScrollEnd = (event: Event) => {
    if (target !== null && Math.abs(readScroll() - target) >= 1) return;
    rest(event);
  };

  function interrupt(next: InputSource) {
    target = null;
    source = next;
  }
  const onWheel = () => interrupt('mouse');
  const onTouchStart = () => {
    touching = true;
    interrupt('touch');
  };
  const onTouchEnd = () => {
    touching = false;
    clearTimeout(restTimer);
    restTimer = setTimeout(() => rest(), restDelay);
  };

  function stepTo(index: number, reason: ScrollPickerReason, event?: Event) {
    measure();
    const pick = nearestEnabledToward(index, index >= selected ? 1 : -1);
    if (pick === -1) return;
    select(pick, reason, event);
    centerOn(pick, true);
  }
  function nearestEnabledToward(index: number, direction: 1 | -1): number {
    for (let i = Math.min(items.length - 1, Math.max(0, index)); i >= 0 && i < items.length; i += direction) {
      if (!isDisabledOption(items[i] as Element)) return i;
    }
    return nearestEnabled(index);
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.defaultPrevented || isComposing(event) || event.altKey || event.ctrlKey || event.metaKey) return;
    if (!items.length) return;
    const from = selected === -1 ? Math.round(position()) : selected;
    if (typeahead && isTypeaheadKey(event) && (event.key !== ' ' || typeahead.active())) {
      const enabled = items.map((item, index) => ({ item, index })).filter(({ item }) => !isDisabledOption(item));
      const at = typeahead.search(event.key, enabled.map(({ item }) => labelOf(item)), enabled.findIndex(({ index }) => index === from));
      if (at === -1) return;
      event.preventDefault();
      source = 'keyboard';
      stepTo((enabled[at] as { index: number }).index, 'list-navigation', event);
      return;
    }
    const itemSize = items.length > 1 ? Math.abs((centers[1] as number) - (centers[0] as number)) : viewSize();
    const page = Math.max(1, Math.floor(viewSize() / Math.max(1, itemSize)) - 1);
    let next: number | undefined;
    if (event.key === 'PageDown') next = from + page;
    else if (event.key === 'PageUp') next = from - page;
    else {
      const step = stepFor(event.key, vertical ? 'vertical' : 'horizontal', rtl);
      if (step === 'first') next = 0;
      else if (step === 'last') next = items.length - 1;
      else if (step !== undefined) next = from + step;
    }
    if (next === undefined) return;
    event.preventDefault();
    source = 'keyboard';
    stepTo(Math.min(items.length - 1, Math.max(0, next)), 'list-navigation', event);
  }

  function onClick(event: MouseEvent) {
    if (suppressClick) {
      // WebKit fires a click on the option a drag started on: the drag already chose.
      suppressClick = false;
      event.preventDefault();
      return;
    }
    const item = (event.target as Element | null)?.closest?.(options.selector ?? '[role="option"]') as HTMLElement | null;
    const index = item ? items.indexOf(item) : -1;
    if (index === -1 || isDisabledOption(item as HTMLElement)) return;
    source = event.detail === 0 ? 'keyboard' : 'mouse';
    measure();
    select(index, 'item-press', event);
    centerOn(index, true);
  }

  const along = (event: PointerEvent) => (vertical ? event.clientY : rtl ? -event.clientX : event.clientX);
  function onPointerDown(event: PointerEvent) {
    if (event.pointerType !== 'mouse' || event.button !== 0) return;
    // A press on the scrollbar is the browser's.
    const rect = list.getBoundingClientRect();
    const onBar = vertical ? event.clientX - rect.left > list.clientWidth + list.clientLeft : event.clientY - rect.top > list.clientHeight + list.clientTop;
    if (onBar) return;
    interrupt('mouse');
    suppressClick = false;
    drag = { id: event.pointerId, from: along(event), scroll: readScroll(), moved: false, start: readScroll() };
    doc.addEventListener('pointermove', onPointerMove);
    doc.addEventListener('pointerup', onPointerUp);
    doc.addEventListener('pointercancel', onPointerCancel);
  }
  function onPointerMove(event: PointerEvent) {
    if (!drag || event.pointerId !== drag.id) return;
    const delta = along(event) - drag.from;
    if (!drag.moved && Math.abs(delta) < slop) return;
    if (!drag.moved) {
      drag.moved = true;
      override('scroll-snap-type', 'none');
      override('scroll-behavior', 'auto');
      measure();
      cueOf(options.feedback, { phase: 'trigger', target: cueTarget, source: 'mouse' });
    }
    event.preventDefault();
    writeScroll(drag.scroll - delta);
    schedulePaint();
  }
  function endDrag() {
    doc.removeEventListener('pointermove', onPointerMove);
    doc.removeEventListener('pointerup', onPointerUp);
    doc.removeEventListener('pointercancel', onPointerCancel);
    restoreStyles();
  }
  function onPointerUp(event: PointerEvent) {
    if (!drag || event.pointerId !== drag.id) return;
    const moved = drag.moved;
    endDrag();
    drag = null;
    if (!moved) return;
    suppressClick = true;
    setTimeout(() => {
      suppressClick = false;
    }, 0);
    source = 'mouse';
    dragged = true;
    rest(event);
  }
  function onPointerCancel(event: PointerEvent) {
    if (!drag || event.pointerId !== drag.id) return;
    const { moved, start } = drag;
    endDrag();
    drag = null;
    if (!moved) return;
    cueOf(options.feedback, { phase: 'cancel', target: cueTarget, source: 'mouse' });
    source = 'programmatic';
    target = start;
    writeScroll(start);
  }

  // `aria-selected` written by the app (or a value set while open) brings that option to the center.
  const mutations = view?.MutationObserver
    ? new view.MutationObserver(() => {
        if (destroyed) return;
        measure();
        const marked = items.findIndex((item) => item.getAttribute('aria-selected') === 'true');
        if (marked !== -1 && marked !== selected && !drag?.moved && !touching) {
          selected = marked;
          centerOn(marked, true);
        }
        schedulePaint();
      })
    : null;
  mutations?.observe(list, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-selected', 'aria-disabled', 'aria-orientation'] });

  // Bound while hidden (a closed drawer): center the value once the list has a size.
  const sizes = view?.ResizeObserver
    ? new view.ResizeObserver(() => {
        const was = sized;
        measure();
        if (!was && sized && selected !== -1) centerOn(selected, false);
        schedulePaint();
      })
    : null;
  sizes?.observe(list);

  list.addEventListener('scroll', onScroll, { passive: true });
  if (supportsScrollEnd) list.addEventListener('scrollend', onScrollEnd);
  list.addEventListener('wheel', onWheel, { passive: true });
  list.addEventListener('touchstart', onTouchStart, { passive: true });
  list.addEventListener('touchend', onTouchEnd, { passive: true });
  list.addEventListener('touchcancel', onTouchEnd, { passive: true });
  list.addEventListener('keydown', onKeyDown);
  list.addEventListener('click', onClick);
  list.addEventListener('pointerdown', onPointerDown);

  measure();
  selected = items.findIndex((item) => item.getAttribute('aria-selected') === 'true');
  if (selected !== -1 && sized) centerOn(selected, false);
  target = null;
  paint();

  return () => {
    destroyed = true;
    clearTimeout(restTimer);
    if (frame !== null) {
      if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame);
      clearTimeout(frame);
    }
    endDrag();
    mutations?.disconnect();
    sizes?.disconnect();
    list.removeEventListener('scroll', onScroll);
    list.removeEventListener('scrollend', onScrollEnd);
    list.removeEventListener('wheel', onWheel);
    list.removeEventListener('touchstart', onTouchStart);
    list.removeEventListener('touchend', onTouchEnd);
    list.removeEventListener('touchcancel', onTouchEnd);
    list.removeEventListener('keydown', onKeyDown);
    list.removeEventListener('click', onClick);
    list.removeEventListener('pointerdown', onPointerDown);
  };
}

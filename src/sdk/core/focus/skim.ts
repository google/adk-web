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

import type { Store } from '../kernel/store.ts';
import { hasModifier, isComposing } from '../kernel/events.ts';
import { sourceOf, type InputSource } from '../kernel/inputSource.ts';

/**
 * The chart skim: one active bucket on a plot that is a
 * single focusable image. The pointer puts it on the bucket under it; Left and Right step it, Home and End jump to the
 * ends, Escape clears it, and keyboard focus starts it on the latest bucket. The first arrow press with nothing active
 * lands on the latest bucket too. Leaving the plot (pointer out, blur) clears it. The chart draws the marks (a guideline,
 * a dot on each line) and the readout from the active index; the behavior owns only which bucket is active.
 *
 * Time runs left to right on every ACC chart, in right-to-left text too, so Left always steps back in time.
 */

/** Why the active bucket changed. */
export type SkimReason = 'pointer' | 'step' | 'home' | 'end' | 'focus' | 'escape' | 'leave' | 'blur' | 'programmatic';

/** What a key or focus did: the new active bucket (null cleared it) and why. */
export interface SkimMove {
  index: number | null;
  reason: SkimReason;
}

export interface SkimChangeDetails {
  reason: SkimReason;
  source: InputSource;
}

export interface SkimOptions<S extends object> {
  /** The state key holding the active bucket (`number | null`); start it at null. */
  key: keyof S & string;
  /** How many buckets the plot has. */
  count: () => number;
  /** Buckets the skim may land on (a sparkline skips buckets with no value). Defaults to every bucket. */
  defined?: (index: number) => boolean;
  /**
   * `horizontal` (the default): Left and Right step. `both`: Up steps forward like Right and Down back like Left, for a
   * chart read as a group of marks (the Manager section charts, the experiments climb).
   */
  orientation?: () => 'horizontal' | 'both';
  /** `last` (the default): focus from the keyboard starts the skim on the latest bucket. `none`: the first key does. */
  focusStart?: () => 'last' | 'none';
  /** Escape clears the skim (the default). False leaves Escape to the page. */
  escape?: () => boolean;
  /** While false the skim ignores every input (no data yet). Defaults to true. */
  enabled?: () => boolean;
  /** Hears each change of the active bucket. */
  onChange?: (index: number | null, details: SkimChangeDetails) => void;
}

export interface Skim<S extends object> {
  /** The active bucket in a state. */
  active(state: S): number | null;
  /** Steps, jumps or clears on a key; returns the move, or undefined for a key the skim leaves alone. */
  keydown(event: KeyboardEvent, el?: Element): SkimMove | undefined;
  /** On the plot's focus: from the keyboard (`:focus-visible`) it starts on the latest bucket (`focusStart`). */
  focus(event: FocusEvent, el: Element): SkimMove | undefined;
  /** The pointer is on a bucket: the nearest bucket the skim may land on becomes active. Null clears. */
  point(index: number | null, event?: Event): void;
  /** Clears the skim (the pointer left the plot, or the plot lost focus). */
  clear(reason?: Extract<SkimReason, 'leave' | 'blur' | 'escape' | 'programmatic'>, event?: Event): void;
  /** Sets the active bucket directly (a host's own control), clamped to a bucket the skim may land on. */
  set(index: number | null, reason?: SkimReason, event?: Event): void;
  /** The buckets the skim may land on, in order. */
  stops(): number[];
}

/** The bucket under an offset along the plot (from the plot's left edge), or null outside it. */
export function skimBucketAt(offset: number, plot: { start: number; step: number; count: number }): number | null {
  if (!(plot.step > 0) || plot.count <= 0) return null;
  const i = Math.floor((offset - plot.start) / plot.step);
  return i >= 0 && i < plot.count ? i : null;
}

/** Of `stops` (sorted), the one nearest a fractional bucket position; the earlier one on a tie. Null when empty. */
export function nearestSkimStop(stops: readonly number[], at: number): number | null {
  if (stops.length === 0) return null;
  return stops.reduce((best, i) => (Math.abs(i - at) < Math.abs(best - at) ? i : best), stops[0]);
}

/** Whether focus that just arrived came from the keyboard: the browser's own `:focus-visible` on the element. */
export function isSkimFocusVisible(el: Element): boolean {
  try {
    return el.matches(':focus-visible');
  } catch {
    return false;
  }
}

const BACK = new Set(['ArrowLeft']);
const FORWARD = new Set(['ArrowRight']);
const BACK_BOTH = new Set(['ArrowLeft', 'ArrowDown']);
const FORWARD_BOTH = new Set(['ArrowRight', 'ArrowUp']);

/** Creates the skim over a store key. Framework-free: `useSkim` binds it in React. */
export function createSkim<S extends object>(context: { store: Store<S> }, options: SkimOptions<S>): Skim<S> {
  const { store } = context;
  const read = (state: S) => (state[options.key] as unknown as number | null | undefined) ?? null;
  const enabled = () => options.enabled?.() ?? true;
  const stops = () => {
    const n = Math.max(0, options.count());
    const out: number[] = [];
    for (let i = 0; i < n; i++) if (!options.defined || options.defined(i)) out.push(i);
    return out;
  };
  const write = (index: number | null, reason: SkimReason, event?: Event) => {
    if (read(store.get()) === index) return;
    store.set({ [options.key]: index } as unknown as Partial<S>);
    options.onChange?.(index, { reason, source: event ? sourceOf(event) : 'programmatic' });
  };
  const nearest = (index: number) => nearestSkimStop(stops(), index);

  const keydown: Skim<S>['keydown'] = (event) => {
    if (!enabled() || event.defaultPrevented || isComposing(event) || hasModifier(event)) return undefined;
    const all = stops();
    if (all.length === 0) return undefined;
    const both = options.orientation?.() === 'both';
    const back = (both ? BACK_BOTH : BACK).has(event.key);
    const forward = (both ? FORWARD_BOTH : FORWARD).has(event.key);
    const last = all[all.length - 1];
    const current = read(store.get());
    let move: SkimMove | undefined;
    if (back || forward) {
      // Nothing active: the first arrow lands on the latest bucket; then each press walks one stop, held at the ends.
      const pos = current === null ? -1 : all.indexOf(nearest(current) ?? last);
      const index = current === null ? last : all[Math.min(all.length - 1, Math.max(0, pos + (back ? -1 : 1)))];
      move = { index, reason: 'step' };
    } else if (event.key === 'Home') move = { index: all[0], reason: 'home' };
    else if (event.key === 'End') move = { index: last, reason: 'end' };
    else if (event.key === 'Escape' && (options.escape?.() ?? true)) {
      // Escape is not prevented: a dialog around the chart still hears it.
      write(null, 'escape', event);
      return { index: null, reason: 'escape' };
    } else return undefined;
    event.preventDefault();
    write(move.index, move.reason, event);
    return move;
  };

  return {
    active: read,
    keydown,
    focus(event, el) {
      if (!enabled() || event.target !== el || (options.focusStart?.() ?? 'last') !== 'last' || !isSkimFocusVisible(el)) return undefined;
      const all = stops();
      if (all.length === 0) return undefined;
      const index = all[all.length - 1];
      write(index, 'focus', event);
      return { index, reason: 'focus' };
    },
    point(index, event) {
      if (!enabled()) return;
      write(index === null ? null : nearest(index), 'pointer', event);
    },
    clear(reason = 'programmatic', event) {
      write(null, reason, event);
    },
    set(index, reason = 'programmatic', event) {
      write(index === null ? null : nearest(index), reason, event);
    },
    stops,
  };
}

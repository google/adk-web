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

// Ranges laid on tracks: runs on a timeline's rows, events in a week's days, bars in a Gantt chart. A drag on an empty
// stretch of a track draws a range, a drag on a range moves it (along its track and to others), a drag on one of its
// edges (`data-sdk-span-edge="start" | "end"`) resizes it. Values snap to a step. The spans live in a draft while a
// pointer drags and only the drop commits, so a drag is one change and one undo. Each arrow key commits at once.

import { sdkSpanLabel, sdkSpansMessage, type SdkSpansSay } from '../../../copy/sdkManipulation.ts';
import { announce } from '../kernel/announce.ts';
import type { Attrs, CssDeclarations } from '../kernel/attrs.ts';
import { isRTL } from '../kernel/env.ts';
import { isComposing } from '../kernel/events.ts';
import { cueOf, type Feedback } from '../kernel/feedback.ts';
import { isTypingTarget } from '../kernel/dom.ts';
import { ACC_DRAG_SLOP, createDragSession } from '../drag/bindDrag.ts';
import { createAutoScroll, type AutoScrollOptions } from '../drag/autoScroll.ts';
import { settleDraft } from '../drag/settleDraft.ts';
import { keepFocus } from '../focus/keepFocus.ts';
import { clamp, detailsOf, onGrid, type ManipulationContext, type ManipulationDetails } from './common.ts';

/** A range on a track, from `start` to `end` in the track's units (minutes, days, percent). */
export interface Span {
  id: string;
  track: string;
  start: number;
  end: number;
}

export type SpanAction = 'draw' | 'move' | 'resize' | 'delete';
export type SpansReason = 'drag' | 'keyboard-move' | 'remove-press' | 'imperative';

export interface SpansSetDetails extends ManipulationDetails<SpansReason> {
  id: string;
  action: SpanAction;
}

/** The spans as they show while a pointer drags, kept in state under `SpansOptions.draft`. */
export interface SpansDraft<T extends Span = Span> {
  id: string;
  action: SpanAction;
  spans: T[];
}

export type SpansMessages = { say: (say: SdkSpansSay) => string };

export interface SpansOptions<S extends object, T extends Span = Span> {
  /** The state key holding the spans, an array. */
  key: keyof S & string;
  /** The state key holding the `SpansDraft` while a pointer drags. Start it at null. */
  draft: keyof S & string;
  /** Asks for new spans; return whether they went through. Defaults to writing `key`. */
  set?: (value: T[], details: SpansSetDetails) => boolean;
  /** Where tracks start. Defaults to 0. */
  min?: () => number;
  /** Where tracks end. Defaults to 100. */
  max?: () => number;
  /** What starts and ends snap to and what arrows move by. Defaults to 1. */
  step?: () => number;
  /** Defaults to the step. */
  minSize?: () => number;
  maxSize?: () => number;
  /** `x` across (a timeline's rows), or `y` down (a calendar's days). Defaults to `x`. */
  axis?: 'x' | 'y';
  /** Tracks in the order arrows across them go. Defaults to the bound tracks in page order. */
  tracks?: () => readonly string[];
  /** Whether spans on one track may overlap; when not, a drag stops where it would. Defaults to true. */
  overlap?: boolean;
  /** Makes the span a press on an empty stretch draws, with a fresh `id`, or null to draw nothing. Without it, nothing is drawn. */
  create?: (span: Span) => T | null;
  /** How long a span a click on an empty track makes. Without it, a click makes none. */
  size?: () => number | undefined;
  disabled?: (span: T) => boolean;
  /** What screen readers call a span. Defaults to its track and range. */
  label?: (span: T) => string;
  messages?: Partial<SpansMessages>;
  /** How a drag near a scroller's edge scrolls it, or false. */
  autoScroll?: Omit<AutoScrollOptions, 'onScroll' | 'ignore'> | false;
  /** Cues `trigger`, `rest`, `cancel` for pointer drags. */
  feedback?: Feedback;
}

export interface Spans<S extends object, T extends Span = Span> {
  bindTrack(el: HTMLElement, track: string): () => void;
  bindSpan(el: HTMLElement, id: string): () => void;
  /** The spans to render: the draft's while a pointer drags, else the value. */
  spans(state: S): T[];
  spansOn(state: S, track: string): T[];
  action(state: S, id: string): SpanAction | undefined;
  /** A span's place in its track: start and length in percent along the axis, its lane across from `stackSpans`. */
  spanStyle(span: Span, lane?: { lane: number; lanes: number }): CssDeclarations;
  spanAttrs(state: S, id: string): Attrs;
  /** The snapped value under a point on a track (a hover line, a "new at" menu). */
  valueAt(track: string, x: number, y: number): number;
  trackPointerdown(event: PointerEvent, track: string): void;
  spanPointerdown(event: PointerEvent, id: string): void;
  /** Arrows along the axis move (Shift resizes the end), across move to the next track, Delete removes. */
  keydown(event: KeyboardEvent, id: string): boolean;
  update(id: string, patch: Partial<Omit<T, 'id'>>): boolean;
  remove(id: string): boolean;
  /** Ends a drag and puts its span back. */
  cancel(): void;
}

/** The announcement `createSpans` makes unless `messages.say` replaces it. */
export const spansMessage = (say: SdkSpansSay): string => sdkSpansMessage(say);

/** Whether `span` overlaps no other span on its track. Touching ends do not overlap. */
export function isSpanFree(spans: readonly Span[], span: Span): boolean {
  return spans.every((other) => other.id === span.id || other.track !== span.track || other.end <= span.start || other.start >= span.end);
}

/**
 * Where each span sits beside the ones it overlaps on its track: lane `lane` of `lanes`, so overlapping spans share
 * the track's breadth. Spans that overlap one another, directly or through others, share one lane count.
 */
export function stackSpans(spans: readonly Span[]): Map<string, { lane: number; lanes: number }> {
  const result = new Map<string, { lane: number; lanes: number }>();
  const byTrack = new Map<string, Span[]>();
  for (const span of spans) byTrack.set(span.track, [...(byTrack.get(span.track) ?? []), span]);
  for (const list of byTrack.values()) {
    list.sort((a, b) => a.start - b.start || b.end - a.end);
    let cluster: Span[] = [];
    let laneEnds: number[] = [];
    let clusterEnd = -Infinity;
    const flush = () => {
      for (const span of cluster) (result.get(span.id) as { lanes: number }).lanes = laneEnds.length;
      cluster = [];
      laneEnds = [];
    };
    for (const span of list) {
      if (span.start >= clusterEnd) flush();
      let lane = laneEnds.findIndex((end) => end <= span.start);
      if (lane === -1) lane = laneEnds.push(span.end) - 1;
      else laneEnds[lane] = span.end;
      result.set(span.id, { lane, lanes: 0 });
      cluster.push(span);
      clusterEnd = Math.max(clusterEnd, span.end);
    }
    flush();
  }
  return result;
}

/** Lets people draw, move and resize spans on tracks, by dragging and with the keyboard. */
export function createSpans<S extends object, T extends Span = Span>(context: ManipulationContext<S>, options: SpansOptions<S, T>): Spans<S, T> {
  const { store } = context;
  const tracks = new Map<string, HTMLElement>();
  const elements = new Map<string, HTMLElement>();
  const messages = { say: options.messages?.say ?? spansMessage };
  const value = () => (store.get()[options.key] ?? []) as T[];
  const draft = () => (store.get()[options.draft] ?? null) as SpansDraft<T> | null;
  const setDraft = (next: SpansDraft<T> | null) => store.set({ [options.draft]: next } as Partial<S>);
  const write = (spans: T[], details: SpansSetDetails) =>
    options.set ? options.set(spans, details) : (store.set({ [options.key]: spans } as Partial<S>), true);
  const min = () => options.min?.() ?? 0;
  const max = () => options.max?.() ?? 100;
  const step = () => options.step?.() ?? 1;
  const minSize = () => Math.max(options.minSize?.() ?? step(), step());
  const axis = options.axis ?? 'x';
  const session = createDragSession(context.onDestroy);
  let settling: (() => void) | undefined;
  context.onDestroy(() => settling?.());

  const tidy = (n: number) => onGrid(n, step() / 1000);
  const snap = (n: number, round: (n: number) => number = Math.round) => clamp(tidy(min() + round((n - min()) / step()) * step()), min(), max());
  // Holds a span in range and size, keeping the edge that did not move.
  const fit = (span: T, keep: 'start' | 'end' | 'size'): T => {
    let { start, end } = span;
    const longest = options.maxSize?.() ?? max() - min();
    if (keep === 'size') {
      const size = end - start;
      start = Math.min(Math.max(start, min()), max() - size);
      end = start + size;
    } else if (keep === 'start') end = Math.min(max(), start + longest, Math.max(end, start + minSize()));
    else start = Math.max(min(), end - longest, Math.min(start, end - minSize()));
    return { ...span, start: tidy(start), end: tidy(end) };
  };
  const label = (span: T) => options.label?.(span) ?? sdkSpanLabel(span.track, span.start, span.end);
  const say = (type: SdkSpansSay['type'], span: T) => announce(messages.say({ type, label: label(span) }));
  const replaced = (spans: T[], span: T) => (spans.some((s) => s.id === span.id) ? spans.map((s) => (s.id === span.id ? span : s)) : [...spans, span]);
  const allowed = (spans: T[], span: T) => options.overlap !== false || isSpanFree(spans, span);
  const order = () =>
    [...(options.tracks?.() ??
      [...tracks.entries()]
        .filter(([, el]) => el.isConnected)
        .sort(([, a], [, b]) => (a.compareDocumentPosition(b) & 4 ? -1 : 1))
        .map(([track]) => track))];

  const fractionAt = (track: string, x: number, y: number) => {
    const el = tracks.get(track);
    if (!el) return 0;
    const box = el.getBoundingClientRect();
    let f = axis === 'y' ? (box.height ? (y - box.top) / box.height : 0) : box.width ? (x - box.left) / box.width : 0;
    if (axis === 'x' && isRTL(el)) f = 1 - f;
    return clamp(f, 0, 1);
  };
  const rawAt = (track: string, x: number, y: number) => min() + fractionAt(track, x, y) * (max() - min());
  // The track under a point across the axis: the one holding it, else the nearest.
  const trackAt = (x: number, y: number) => {
    let best: { track: string; distance: number } | undefined;
    for (const [track, el] of tracks) {
      if (!el.isConnected) continue;
      const box = el.getBoundingClientRect();
      const [at, from, to] = axis === 'x' ? [y, box.top, box.bottom] : [x, box.left, box.right];
      const distance = at < from ? from - at : at > to ? at - to : 0;
      if (!best || distance < best.distance) best = { track, distance };
    }
    return best?.track;
  };

  const commit = (spans: T[], details: SpansSetDetails) => {
    const span = spans.find((s) => s.id === details.id) ?? value().find((s) => s.id === details.id);
    if (!write(spans, details)) return false;
    if (span) say(details.action, span);
    return true;
  };

  let held = false;
  let moved = false;
  // The owner may change the spans mid-drag: the draft takes them, with the held span where the drag put it, or ends
  // when that span is gone or would overlap one the owner added.
  context.onDestroy(
    store.subscribe((state, previous) => {
      if (!held || state[options.key] === previous[options.key]) return;
      const current = draft();
      if (!current) return;
      const now = (state[options.key] ?? []) as T[];
      if (current.action !== 'draw' && !now.some((s) => s.id === current.id)) return api.cancel();
      const span = moved ? current.spans.find((s) => s.id === current.id) : undefined;
      const spans = span ? replaced(now, span) : now;
      if (span && !allowed(spans, span)) return api.cancel();
      setDraft({ ...current, spans });
    }),
  );

  const drag = (el: HTMLElement, event: PointerEvent, id: string, action: SpanAction, next: (x: number, y: number) => T | undefined, click?: () => void) => {
    const before = value();
    const source = detailsOf('drag', event).source;
    let point = { x: event.clientX, y: event.clientY };
    let last: PointerEvent | undefined;
    const update = () => {
      const span = next(point.x, point.y);
      const current = draft();
      if (!span || !current) return;
      const spans = replaced(current.spans, span);
      if (!allowed(spans, span)) return;
      moved = true;
      setDraft({ id, action, spans });
    };
    const scroller = options.autoScroll === false ? undefined : createAutoScroll({ ...options.autoScroll, ignore: () => elements.get(id), onScroll: update });
    options.feedback?.prime?.();
    session.start(el, event, {
      threshold: ACC_DRAG_SLOP,
      onStart: () => {
        if (draft()) return false;
        settling?.();
        held = true;
        moved = false;
        setDraft({ id, action, spans: value() });
        cueOf(options.feedback, { phase: 'trigger', target: 'span', source });
      },
      onMove: ({ x, y, event: move }) => {
        move.preventDefault();
        last = move;
        point = { x, y };
        scroller?.update(x, y);
        update();
      },
      onEnd: (end, { canceled, started }) => {
        scroller?.stop();
        const wasHeld = held;
        held = false;
        if (!started || !wasHeld) {
          if (!canceled) click?.();
          return;
        }
        const current = draft();
        if (canceled) {
          cueOf(options.feedback, { phase: 'cancel', target: 'span', source });
          const span = before.find((s) => s.id === id);
          if (span && action !== 'draw') say('cancel', span);
        }
        if (!current || canceled || !moved) return setDraft(null);
        const base = value();
        if (!commit(current.spans, { ...detailsOf('drag', last ?? end), id, action })) return setDraft(null);
        cueOf(options.feedback, { phase: 'rest', target: 'span', source });
        // A controlled owner's new spans arrive later; the draft stays until they do.
        settling = settleDraft(store, value, base, () => {
          settling = undefined;
          if (draft() === current) setDraft(null);
        });
      },
    });
  };

  const api: Spans<S, T> = {
    bindTrack(el, track) {
      tracks.set(track, el);
      return () => {
        if (tracks.get(track) === el) tracks.delete(track);
      };
    },
    bindSpan(el, id) {
      elements.set(id, el);
      return () => {
        if (elements.get(id) === el) elements.delete(id);
      };
    },
    spans: (state) => ((state[options.draft] as SpansDraft<T> | null)?.spans ?? ((state[options.key] ?? []) as T[])),
    spansOn: (state, track) => api.spans(state).filter((span) => span.track === track),
    action(state, id) {
      const current = state[options.draft] as SpansDraft<T> | null;
      return current?.id === id ? current.action : undefined;
    },
    spanStyle(span, lane) {
      const range = max() - min() || 1;
      const from = (span.start - min()) / range;
      const size = (span.end - span.start) / range;
      const percent = (n: number) => `${Math.round(n * 1e4) / 100}%`;
      const [along, length, across, breadth] = axis === 'y' ? ['top', 'height', 'inset-inline-start', 'width'] : ['inset-inline-start', 'width', 'top', 'height'];
      return {
        position: 'absolute',
        [along]: percent(from),
        [length]: percent(size),
        ...(lane ? { [across]: percent(lane.lane / lane.lanes), [breadth]: percent(1 / lane.lanes) } : {}),
        '--sdk-span-start': from,
        '--sdk-span-size': size,
      };
    },
    spanAttrs(state, id) {
      const action = api.action(state, id);
      return {
        'data-sdk-span-id': id,
        'data-dragging': action === 'move' ? '' : undefined,
        'data-resizing': action === 'resize' ? '' : undefined,
        'data-drawing': action === 'draw' ? '' : undefined,
      };
    },
    valueAt: (track, x, y) => snap(rawAt(track, x, y)),
    trackPointerdown(event, track) {
      const el = tracks.get(track);
      if (!el || !options.create || (event.target as Element | null)?.closest?.('[data-sdk-span-id]') || !session.accepts(event)) return;
      const at = snap(rawAt(track, event.clientX, event.clientY), Math.floor);
      const base = options.create({ id: '', track, start: at, end: at + step() });
      if (!base) return;
      event.preventDefault();
      drag(
        el,
        event,
        base.id,
        'draw',
        (x, y) => {
          const raw = rawAt(track, x, y);
          return raw >= at ? fit({ ...base, track, start: at, end: snap(raw, Math.ceil) }, 'start') : fit({ ...base, track, start: snap(raw, Math.floor), end: at + step() }, 'end');
        },
        () => {
          const size = options.size?.();
          if (size === undefined) return;
          const span = fit({ ...base, track, start: at, end: at + size }, 'size');
          const next = replaced(value(), span);
          if (allowed(next, span)) commit(next, { ...detailsOf('drag', event), id: span.id, action: 'draw' });
        },
      );
    },
    spanPointerdown(event, id) {
      const el = elements.get(id);
      const span = value().find((s) => s.id === id);
      if (!el || !span || options.disabled?.(span) || !session.accepts(event)) return;
      const edge = (event.target as Element | null)?.closest?.<HTMLElement>('[data-sdk-span-edge]')?.getAttribute('data-sdk-span-edge');
      const grabbed = rawAt(span.track, event.clientX, event.clientY) - span.start;
      if (edge === 'start' || edge === 'end') {
        drag(el, event, id, 'resize', (x, y) => {
          const v = snap(rawAt(span.track, x, y));
          return edge === 'start' ? fit({ ...span, start: v }, 'end') : fit({ ...span, end: v }, 'start');
        });
        return;
      }
      drag(el, event, id, 'move', (x, y) => {
        const track = trackAt(x, y) ?? span.track;
        const start = snap(rawAt(track, x, y) - grabbed);
        return fit({ ...span, track, start, end: start + span.end - span.start }, 'size');
      });
    },
    keydown(event, id) {
      const span = value().find((s) => s.id === id);
      if (!span || event.defaultPrevented || draft() || event.altKey || event.ctrlKey || event.metaKey || isComposing(event)) return false;
      // Keys typed in a field inside the span (its title) are the field's.
      if (options.disabled?.(span) || isTypingTarget(event.target)) return false;
      const rtl = event.target instanceof Element && isRTL(event.target);
      const keys =
        axis === 'y'
          ? { back: 'ArrowUp', forward: 'ArrowDown', before: rtl ? 'ArrowRight' : 'ArrowLeft', after: rtl ? 'ArrowLeft' : 'ArrowRight' }
          : { back: rtl ? 'ArrowRight' : 'ArrowLeft', forward: rtl ? 'ArrowLeft' : 'ArrowRight', before: 'ArrowUp', after: 'ArrowDown' };
      let next: T | undefined;
      let action: SpanAction = 'move';
      if (event.key === 'Delete' || event.key === 'Backspace') {
        event.preventDefault();
        return commit(
          value().filter((s) => s.id !== id),
          { ...detailsOf('remove-press', event), id, action: 'delete' },
        );
      }
      if (event.key === keys.back || event.key === keys.forward) {
        const by = event.key === keys.forward ? step() : -step();
        if (event.shiftKey) {
          action = 'resize';
          next = fit({ ...span, end: span.end + by }, 'start');
        } else next = fit({ ...span, start: span.start + by, end: span.end + by }, 'size');
      } else if ((event.key === keys.before || event.key === keys.after) && !event.shiftKey) {
        const names = order();
        const track = names[names.indexOf(span.track) + (event.key === keys.after ? 1 : -1)];
        if (track !== undefined) next = { ...span, track };
      }
      if (!next) return false;
      event.preventDefault();
      if (next.start === span.start && next.end === span.end && next.track === span.track) return true;
      const result = replaced(value(), next);
      if (allowed(result, next) && commit(result, { ...detailsOf('keyboard-move', event), id, action }) && next.track !== span.track) {
        // A span on another track renders as a new element there; focus follows it.
        keepFocus(() => elements.get(id));
      }
      return true;
    },
    update(id, patch) {
      const span = value().find((s) => s.id === id);
      if (!span) return false;
      const keep = patch.start === undefined ? 'start' : patch.end === undefined ? 'end' : 'size';
      const next = fit({ ...span, ...patch } as T, keep);
      const result = replaced(value(), next);
      return allowed(result, next) && commit(result, { ...detailsOf('imperative'), id, action: 'move' });
    },
    remove(id) {
      if (!value().some((s) => s.id === id)) return false;
      return commit(
        value().filter((s) => s.id !== id),
        { ...detailsOf('imperative'), id, action: 'delete' },
      );
    },
    cancel() {
      held = false;
      session.cancel();
      setDraft(null);
    },
  };
  return api;
}

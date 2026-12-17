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

// Reordering a tree: an outline, a sidebar of pages, an agent and its tools. The tree is a flat list of rows in
// reading order, each with its depth, so an item and its children are one block. A drag moves the block between the
// rows on screen and sideways in and out of levels; the keys do the same. `accepts` decides which parent takes which
// item, so a tool never lands at the top level or under another tool.

import { SDK_TREE_REORDER_MESSAGES, type SdkTreeSay } from '../../../copy/sdkDrag.ts';
import type { Politeness } from '../kernel/announce.ts';
import { isRTL } from '../kernel/env.ts';
import { hasModifier, isComposing } from '../kernel/events.ts';
import { reducedMotionOf, type Feedback } from '../kernel/feedback.ts';
import { sourceOf, type InputSource } from '../kernel/inputSource.ts';
import { messagesOf } from '../kernel/messages.ts';
import type { Store } from '../kernel/store.ts';
import { createAutoScroll, type AutoScroll, type AutoScrollOptions } from './autoScroll.ts';
import { ACC_DRAG_SLOP, createDragSession } from './bindDrag.ts';
import { ACC_GLIDE, ACC_LAND, bindDragPreview, flipFrom, layoutRectOf, measureRects, stopGlide, type DragPreview, type EasedGlide, type SpringGlide } from './dragPreview.ts';
import { dropIndex } from './reorder.ts';
import { createAnnouncer, createDraftMove, followFocus, itemLabel, MOVE_ANNOUNCE_MS, type DraftBase, type DropReason } from './settleDraft.ts';

/** One row of a tree in reading order: its key and depth, from 0. */
export interface TreeReorderRow {
  key: string;
  depth: number;
}

export interface TreeReorderDraft extends DraftBase {
  /** The item and every row under it. */
  keys: string[];
  rows: TreeReorderRow[];
  /** The rows at pickup. */
  origin: TreeReorderRow[];
}

/** Where an item sits: under which parent (`null` at the top) and its place among that parent's children. */
export interface TreePlace {
  parent: string | null;
  index: number;
}

export type TreeReorderMessageType = 'grab' | 'move' | 'drop' | 'cancel' | 'stay' | 'moved';

export interface TreeReorderMessage extends SdkTreeSay {
  type: TreeReorderMessageType;
  key: string;
}

export type TreeReorderMessages = Record<TreeReorderMessageType, (say: TreeReorderMessage) => string>;

export const treeReorderMessage = (message: TreeReorderMessage): string => SDK_TREE_REORDER_MESSAGES[message.type](message);

// ── Pure helpers ──────────────────────────────────────────────────────────────────────────────────

/** The index past the last row under `rows[index]`. */
export function subtreeEnd(rows: readonly TreeReorderRow[], index: number): number {
  let end = index + 1;
  while (end < rows.length && rows[end].depth > rows[index].depth) end++;
  return end;
}

/** The parent row index of `rows[index]` (undefined at the top) and its place among its siblings. */
export function placeOf(rows: readonly TreeReorderRow[], index: number): { parent: number | undefined; position: number } {
  const depth = rows[index].depth;
  let parent: number | undefined;
  let position = 0;
  for (let i = index - 1; i >= 0 && parent === undefined; i--) {
    if (rows[i].depth === depth) position++;
    else if (rows[i].depth < depth) parent = i;
  }
  return { parent, position };
}

/**
 * The depths a block can take between two rows without changing anyone else's parent: no deeper than the row
 * above's child, and no shallower than the row below, which would adopt it.
 */
export function depthRange(above: TreeReorderRow | undefined, below: TreeReorderRow | undefined, maxDepth = Infinity) {
  const max = Math.min(maxDepth, above ? above.depth + 1 : 0);
  const min = below ? below.depth : 0;
  return { min: Math.min(min, max), max };
}

/** The deepest an item can go so the deepest row under it stays within `maxDepth`. */
function blockMaxDepth(rows: readonly TreeReorderRow[], keys: ReadonlySet<string>, maxDepth?: number) {
  if (maxDepth === undefined) return undefined;
  const block = rows.filter((row) => keys.has(row.key));
  if (!block.length) return maxDepth;
  return Math.max(0, maxDepth - (Math.max(...block.map((row) => row.depth)) - block[0].depth));
}

/** The rows with the block at `key` moved before the row `before` (or to the end) at `depth`. Same array when already there. */
export function movedRows(rows: readonly TreeReorderRow[], key: string, before: string | null, depth: number): TreeReorderRow[] {
  const from = rows.findIndex((row) => row.key === key);
  if (from < 0) return rows as TreeReorderRow[];
  const end = subtreeEnd(rows, from);
  const shift = depth - rows[from].depth;
  const block = rows.slice(from, end).map((row) => (shift ? { key: row.key, depth: row.depth + shift } : row));
  const rest = [...rows.slice(0, from), ...rows.slice(end)];
  const at = before === null ? rest.length : rest.findIndex((row) => row.key === before);
  if (at < 0 || (!shift && at === from)) return rows as TreeReorderRow[];
  rest.splice(at, 0, ...block);
  return rest;
}

/** The key of the parent a block would get at `depth` with `above` as the row before it. */
function parentFor(rest: readonly TreeReorderRow[], at: number, depth: number): string | null {
  for (let i = at - 1; i >= 0; i--) if (rest[i].depth < depth) return rest[i].key;
  return null;
}

const sameRows = (a: readonly TreeReorderRow[], b: readonly TreeReorderRow[]) =>
  a.length === b.length && a.every((row, i) => row.key === b[i].key && row.depth === b[i].depth);

export interface TreeReorderSetDetails extends TreePlace {
  reason: DropReason;
  event?: Event;
  source: InputSource;
  key: string;
}

export interface TreeReorderOptions<S extends object> {
  key: keyof S & string;
  draft: keyof S & string;
  set?: (rows: TreeReorderRow[], details: TreeReorderSetDetails) => boolean;
  /** Sideways px per level for a drag. Defaults to 24. */
  indent?: () => number;
  /** The deepest an item and the rows under it can go, from 0. */
  maxDepth?: () => number;
  /** Whether `parent` (null for the top level) takes `key` as a child. Places it refuses are skipped. */
  accepts?: (key: string, parent: string | null) => boolean;
  disabled?: (key: string) => boolean;
  label?: (key: string) => string | undefined;
  messages?: Partial<TreeReorderMessages>;
  politeness?: Politeness;
  announceDelay?: number;
  slop?: number;
  hold?: number | false;
  /** A ghost follows the pointer. Defaults to true. */
  preview?: boolean;
  autoScroll?: AutoScrollOptions | false;
  glide?: SpringGlide | EasedGlide | false;
  land?: EasedGlide | false;
  feedback?: Feedback;
  cueTarget?: string;
}

export interface TreeReorder<S extends object> {
  bind(el: HTMLElement, key: string): () => void;
  rows(state: S): readonly TreeReorderRow[];
  moving(state: S, key: string): boolean;
  dragging(state: S, key: string): boolean;
  itemAttrs(state: S, key: string): Record<string, string | undefined>;
  keydown(event: KeyboardEvent, key: string): { type: 'grab' | 'move' | 'drop' | 'cancel' | 'swallow'; key: string } | undefined;
  pointerdown(event: PointerEvent, key: string, handle?: HTMLElement): boolean;
  layout(): void;
  grab(key: string): boolean;
  /** Moves the picked-up block to `slot` among the other rows on screen, as near `depth` as fits and is accepted. */
  place(slot: number, depth: number): boolean;
  drop(event?: Event): boolean;
  cancel(): boolean;
  /** Moves an item with its children before `before` (or to the end) at `depth`, like an "Indent" menu item. */
  move(key: string, before: string | null, depth: number, init?: { source?: InputSource }): boolean;
}

/**
 * Lets people reorder and nest a tree's rows by dragging and with keys. Render the rows from `rows(state)`, each
 * indented by its depth, leaving out rows inside collapsed items: only rows with an element take part. Space picks
 * a row up with everything under it; Up and Down move it between the rows on screen, Left and Right out a level and
 * in one (mirrored right to left), Space drops it, Escape puts it back. An item never takes another's children.
 */
export function createTreeReorder<S extends object>(
  context: { store: Store<S>; onDestroy(cleanup: () => void): void },
  options: TreeReorderOptions<S>,
): TreeReorder<S> {
  const { store } = context;
  const elements = new Map<string, HTMLElement>();
  const value = () => (store.get()[options.key] as TreeReorderRow[] | undefined) ?? [];
  const reduced = () => reducedMotionOf(options.feedback);
  const element = (key: string) => elements.get(key);
  const accepts = (key: string, parent: string | null) => options.accepts?.(key, parent) ?? true;
  const messages = messagesOf<TreeReorderMessages>(
    { grab: treeReorderMessage, move: treeReorderMessage, drop: treeReorderMessage, cancel: treeReorderMessage, stay: treeReorderMessage, moved: treeReorderMessage },
    options.messages,
  );
  const announcer = createAnnouncer({ politeness: () => options.politeness ?? 'polite', delay: () => options.announceDelay ?? MOVE_ANNOUNCE_MS });
  const name = (key: string) => options.label?.(key) ?? (itemLabel(elements.get(key)) || key);

  function say(type: TreeReorderMessageType, key: string, rows: readonly TreeReorderRow[]) {
    const index = rows.findIndex((row) => row.key === key);
    if (index < 0) return '';
    const { parent, position } = placeOf(rows, index);
    const depth = rows[index].depth;
    let total = 0;
    for (let i = parent === undefined ? 0 : parent + 1; i < rows.length && rows[i].depth >= depth; i++) if (rows[i].depth === depth) total++;
    return messages[type]({
      type,
      key,
      label: name(key),
      parent: parent === undefined ? undefined : name(rows[parent].key),
      level: depth + 1,
      position: position + 1,
      total,
    });
  }

  function commit(rows: TreeReorderRow[], key: string, init: { reason: DropReason; event?: Event; source: InputSource }) {
    const index = rows.findIndex((row) => row.key === key);
    const { parent, position } = placeOf(rows, index);
    const details: TreeReorderSetDetails = { ...init, key, parent: parent === undefined ? null : rows[parent].key, index: position };
    if (options.set) return options.set(rows, details);
    store.set({ [options.key]: rows } as unknown as Partial<S>);
    return true;
  }

  /** The block placed before `before` as near `depth` as fits there and is accepted, or null when no depth is. */
  function placed(rows: readonly TreeReorderRow[], key: string, before: string | null, depth: number): TreeReorderRow[] | null {
    const from = rows.findIndex((row) => row.key === key);
    if (from < 0) return null;
    const block = new Set(rows.slice(from, subtreeEnd(rows, from)).map((row) => row.key));
    const rest = rows.filter((row) => !block.has(row.key));
    const at = before === null ? rest.length : rest.findIndex((row) => row.key === before);
    if (at < 0) return null;
    const range = depthRange(rest[at - 1], rest[at], blockMaxDepth(rows, block, options.maxDepth?.()));
    const want = Math.max(range.min, Math.min(range.max, depth));
    // Nearest accepted depth first, preferring the shallower one on a tie.
    const tries = [want];
    for (let d = 1; d <= range.max - range.min; d++) tries.push(want - d, want + d);
    for (const candidate of tries) {
      if (candidate < range.min || candidate > range.max) continue;
      if (accepts(key, parentFor(rest, at, candidate))) return movedRows(rows, key, before, candidate);
    }
    return null;
  }

  const engine = createDraftMove<S, TreeReorderDraft, TreeReorderRow[]>({
    store,
    draft: options.draft,
    value: options.key,
    shown: (draft) => draft.rows,
    same: sameRows,
    rebase(draft, now, moved) {
      const index = now.findIndex((row) => row.key === draft.key);
      if (index < 0) return null;
      const keys = now.slice(index, subtreeEnd(now, index)).map((row) => row.key);
      if (!moved) return { ...draft, keys, rows: now, origin: now };
      const present = new Set(now.map((row) => row.key));
      const at = draft.rows.findIndex((row) => row.key === draft.key);
      const before = draft.rows.slice(at).find((row) => present.has(row.key) && !draft.keys.includes(row.key) && !keys.includes(row.key));
      const rows = placed(now, draft.key, before?.key ?? null, draft.rows[at].depth) ?? now;
      return { ...draft, keys, rows, origin: now };
    },
    restore: (draft, now) => ({ ...draft, rows: now.some((row) => row.key === draft.key) ? now : draft.origin }),
    commit: (draft, init) => commit(draft.rows, draft.key, init),
    message: (type, draft, rows) => say(type, draft.key, rows),
    element,
    announcer,
    feedback: () => options.feedback,
    target: () => options.cueTarget ?? 'card',
    onDestroy: context.onDestroy,
  });

  const shown = (row: TreeReorderRow) => !!elements.get(row.key)?.isConnected;

  // ── Glide ─────────────────────────────────────────────────────────────────────────────────────
  let before: Map<Element, DOMRect> | null = null;
  let flipFrame = 0;
  const glideTiming = () => (options.glide === undefined ? ACC_GLIDE : options.glide);
  function snapshot() {
    if (!glideTiming() || reduced()) return;
    const now = measureRects(elements.values());
    if (before) {
      for (const [el, rect] of now) if (!before.has(el)) before.set(el, rect);
    } else {
      before = now;
    }
    if (!flipFrame && typeof window !== 'undefined' && window.requestAnimationFrame) {
      flipFrame = window.requestAnimationFrame(() => {
        flipFrame = 0;
        layout();
      });
    }
  }
  function layout() {
    const first = before;
    before = null;
    const timing = glideTiming();
    if (first && timing) flipFrom(first, timing);
  }
  context.onDestroy(() => {
    if (flipFrame && typeof window !== 'undefined') window.cancelAnimationFrame(flipFrame);
    before = null;
  });

  // The depth the keys aim for: where the item started, or where Left and Right last put it.
  let aim = 0;

  function grab(key: string, pointer: boolean, source: InputSource) {
    const current = engine.draft();
    if (current?.phase === 'moving') return false;
    if (current) engine.abandon();
    const rows = value();
    const index = rows.findIndex((row) => row.key === key);
    if (index < 0 || options.disabled?.(key)) return false;
    aim = rows[index].depth;
    const keys = rows.slice(index, subtreeEnd(rows, index)).map((row) => row.key);
    engine.start({ key, keys, rows, origin: rows, pointer, phase: 'moving' }, source);
    return true;
  }

  function slots(draft: TreeReorderDraft) {
    const others = draft.rows.filter((row) => !draft.keys.includes(row.key) && shown(row));
    const at = draft.rows.findIndex((row) => row.key === draft.key);
    const slot = draft.rows.slice(0, at).filter((row) => !draft.keys.includes(row.key) && shown(row)).length;
    return { others, slot, depth: draft.rows[at].depth };
  }

  function place(slot: number, depth: number, source: InputSource) {
    const current = engine.draft();
    if (!current || current.phase !== 'moving') return false;
    const { others } = slots(current);
    const to = Math.max(0, Math.min(others.length, slot));
    const rows = placed(current.rows, current.key, others[to]?.key ?? null, depth);
    if (!rows || rows === current.rows || sameRows(rows, current.rows)) return false;
    snapshot();
    engine.step({ ...current, rows }, source);
    if (!current.pointer) followFocus(element, current.key);
    return true;
  }

  function keydown(event: KeyboardEvent, key: string): ReturnType<TreeReorder<S>['keydown']> {
    if (event.defaultPrevented || isComposing(event)) return undefined;
    const current = engine.draft();
    if (current?.phase === 'moving') {
      if (current.pointer) return undefined;
      if (event.key === 'Tab') {
        engine.cancel({ source: 'keyboard' });
        return { type: 'cancel', key: current.key };
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        engine.cancel({ source: 'keyboard' });
        followFocus(element, current.key);
        return { type: 'cancel', key: current.key };
      }
      if (event.key === ' ' || event.key === 'Enter') {
        event.preventDefault();
        engine.drop('keyboard-move', { event, source: 'keyboard' });
        followFocus(element, current.key);
        return { type: 'drop', key: current.key };
      }
      if (hasModifier(event)) return { type: 'swallow', key: current.key };
      const { slot, depth, others } = slots(current);
      const rtl = isRTL(event.target instanceof Element ? event.target : (element(key) ?? null));
      const inward = event.key === (rtl ? 'ArrowLeft' : 'ArrowRight');
      const outward = event.key === (rtl ? 'ArrowRight' : 'ArrowLeft');
      if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
        event.preventDefault();
        // A slot whose every depth `accepts` refuses (inside another agent's tools) is skipped, not a dead end.
        const step = event.key === 'ArrowUp' ? -1 : 1;
        for (let to = slot + step; to >= 0 && to <= others.length; to += step) if (place(to, aim, 'keyboard')) break;
        return { type: 'move', key: current.key };
      }
      if (event.key === 'Home' || event.key === 'End') {
        event.preventDefault();
        place(event.key === 'Home' ? 0 : others.length, aim, 'keyboard');
        return { type: 'move', key: current.key };
      }
      if (inward || outward) {
        event.preventDefault();
        if (place(slot, depth + (inward ? 1 : -1), 'keyboard')) {
          const after = engine.draft();
          if (after) aim = slots(after).depth;
        }
        return { type: 'move', key: current.key };
      }
      return { type: 'swallow', key: current.key };
    }
    if (hasModifier(event) || (event.key !== ' ' && event.key !== 'Enter')) return undefined;
    if (!grab(key, false, 'keyboard')) return undefined;
    event.preventDefault();
    return { type: 'grab', key };
  }

  // Registered before the session, so a drag the destroy cancels knows not to land.
  let destroying = false;
  context.onDestroy(() => {
    destroying = true;
  });
  const session = createDragSession(context.onDestroy);
  let drag: { key: string; preview?: DragPreview; scroller?: AutoScroll; start: { x: number; y: number }; point: { x: number; y: number }; depth: number; source: InputSource } | null = null;

  function track() {
    const current = engine.draft();
    if (!drag || !current || current.phase !== 'moving') return;
    const { others } = slots(current);
    const middles = others.map((row) => {
      // Layout boxes: a neighbor still gliding is hit where it sits (XF-18).
      const node = elements.get(row.key);
      const rect = node ? layoutRectOf(node) : undefined;
      return rect ? rect.top + rect.height / 2 : 0;
    });
    const el = elements.get(drag.key);
    const sideways = (drag.point.x - drag.start.x) * (isRTL(el ?? null) ? -1 : 1);
    place(dropIndex(middles, drag.point.y), drag.depth + Math.round(sideways / (options.indent?.() ?? 24)), drag.source);
  }

  const nextFrame = () =>
    new Promise<void>((resolve) => {
      if (typeof window === 'undefined' || !window.requestAnimationFrame) resolve();
      else window.requestAnimationFrame(() => resolve());
    });

  function pointerdown(event: PointerEvent, key: string, handle?: HTMLElement): boolean {
    const el = elements.get(key);
    if (!el || engine.draft()?.phase === 'moving' || options.disabled?.(key) || !session.accepts(event)) return false;
    options.feedback?.prime?.();
    const source = sourceOf(event);
    session.start(handle ?? el, event, {
      threshold: options.slop ?? ACC_DRAG_SLOP,
      hold: options.hold,
      onStart: () => {
        const start = { x: event.clientX, y: event.clientY };
        const current: NonNullable<typeof drag> = { key, start, point: start, depth: value().find((row) => row.key === key)?.depth ?? 0, source };
        if (options.preview !== false) current.preview = bindDragPreview(el, start, { reducedMotion: reduced });
        drag = current;
        if (!grab(key, true, source)) {
          current.preview?.remove();
          drag = null;
          return false;
        }
        if (options.autoScroll !== false) {
          current.scroller = createAutoScroll({ ...options.autoScroll, ignore: () => current.preview?.el ?? elements.get(key), onScroll: track });
        }
        return true;
      },
      onMove: (sample) => {
        if (!drag) return;
        sample.event.preventDefault();
        drag.point = { x: sample.x, y: sample.y };
        drag.preview?.move(sample.x, sample.y);
        drag.scroller?.update(sample.x, sample.y);
        track();
      },
      onEnd: (endEvent, end) => {
        const current = drag;
        if (!current) return;
        drag = null;
        current.scroller?.stop();
        const draft = engine.draft();
        if (destroying || !end.started || !draft || draft.phase !== 'moving') {
          current.preview?.remove();
          return;
        }
        const landing = (next: TreeReorderDraft) => {
          const preview = current.preview;
          if (!preview) return Promise.resolve();
          return nextFrame()
            .then(() => {
              layout();
              const target = elements.get(next.key);
              if (target) stopGlide(target);
              return preview.land(target, options.land === undefined ? ACC_LAND : options.land);
            })
            .then(() => preview.remove());
        };
        if (end.canceled) engine.cancel({ source, landing });
        else engine.drop('drag', { event: endEvent, source, landing });
      },
    });
    return true;
  }

  context.onDestroy(() => {
    drag?.preview?.remove();
    drag?.scroller?.stop();
    drag = null;
  });

  const draftOf = (state: S) => (state[options.draft] as TreeReorderDraft | null | undefined) ?? null;

  return {
    bind(el, key) {
      elements.set(key, el);
      return () => {
        if (elements.get(key) === el) elements.delete(key);
      };
    },
    rows: (state) => draftOf(state)?.rows ?? (state[options.key] as TreeReorderRow[] | undefined) ?? [],
    moving: (state, key) => !!draftOf(state)?.keys.includes(key),
    dragging(state, key) {
      const draft = draftOf(state);
      return !!draft?.pointer && draft.keys.includes(key);
    },
    itemAttrs(state, key) {
      const draft = draftOf(state);
      const mine = !!draft?.keys.includes(key);
      return {
        'data-moving': mine && draft?.phase === 'moving' ? '' : undefined,
        'data-dragging': mine && draft?.pointer ? '' : undefined,
        'data-landing': mine && draft?.phase === 'landing' ? '' : undefined,
      };
    },
    keydown,
    pointerdown,
    layout,
    grab: (key) => grab(key, false, 'programmatic'),
    place: (slot, depth) => place(slot, depth, 'programmatic'),
    drop: (event) => engine.drop(engine.draft()?.pointer ? 'drag' : 'keyboard-move', { event, source: event ? sourceOf(event) : 'programmatic' }),
    cancel: () => {
      if (drag) {
        session.cancel();
        return true;
      }
      return engine.cancel({ source: 'programmatic' });
    },
    move(key, beforeKey, depth, init = {}) {
      const rows = value();
      const next = placed(rows, key, beforeKey, depth);
      if (!next || next === rows || sameRows(next, rows)) return false;
      snapshot();
      if (!commit(next, key, { reason: 'imperative', source: init.source ?? 'programmatic' })) {
        before = null;
        return false;
      }
      announcer.later(say('moved', key, next));
      return true;
    },
  };
}

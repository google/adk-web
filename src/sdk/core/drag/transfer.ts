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

// Moving items between lists: cards across a board's columns, tools between agents. Reordering across containers,
// with the same rules as `createReorder`: a draft that renders as it changes, a drop that commits, a cancel that
// puts it back, announcements and cues. Up and Down move within a list; Left and Right to the next list that takes
// the item. Files and text dropped from the operating system arrive through `bindExternalDrop`.

import { SDK_TRANSFER_MESSAGES, type SdkTransferSay } from '../../../copy/sdkDrag.ts';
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

/** Every list's item keys, in order, by list key. */
export type TransferLists = Record<string, string[]>;

/** The item being moved and every list as it shows now. */
export interface TransferDraft extends DraftBase {
  /** The list it started in. */
  from: string;
  lists: TransferLists;
  /** The lists at pickup. */
  origin: TransferLists;
}

export type TransferMessageType = 'grab' | 'move' | 'drop' | 'cancel' | 'stay' | 'moved' | 'refused';

export interface TransferMessage extends SdkTransferSay {
  type: TransferMessageType;
  key: string;
}

export type TransferMessages = Record<TransferMessageType, (say: TransferMessage) => string>;

/** The default announcement, from the copy lane file. */
export const transferMessage = (message: TransferMessage): string => SDK_TRANSFER_MESSAGES[message.type](message);

export interface TransferSetDetails {
  reason: DropReason;
  event?: Event;
  source: InputSource;
  key: string;
  from: string;
  to: string;
  index: number;
}

export interface TransferOptions<S extends object> {
  /** The state key that holds every list, a `TransferLists`. */
  key: keyof S & string;
  /** The state key that holds the `TransferDraft`. Start it at `null`. */
  draft: keyof S & string;
  /** Asks for the new lists; returns whether they went through. Defaults to writing the store. */
  set?: (lists: TransferLists, details: TransferSetDetails) => boolean;
  /** The lists in the order Left and Right walk them. Defaults to the value's key order. */
  order?: () => readonly string[];
  /** Whether a list takes an item (a column at its limit says no). A list that doesn't is skipped. */
  accepts?: (key: string, list: string) => boolean;
  disabled?: (key: string) => boolean;
  label?: (key: string) => string | undefined;
  listLabel?: (list: string) => string | undefined;
  messages?: Partial<TransferMessages>;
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

export interface Transfer<S extends object> {
  bindList(el: HTMLElement, list: string): () => void;
  bindItem(el: HTMLElement, key: string): () => void;
  /** The lists to render: the draft's while an item moves or lands, else the value. Pure. */
  lists(state: S): TransferLists;
  moving(state: S, key: string): boolean;
  dragging(state: S, key: string): boolean;
  itemAttrs(state: S, key: string): Record<string, string | undefined>;
  keydown(event: KeyboardEvent, key: string): { type: 'grab' | 'move' | 'drop' | 'cancel' | 'refused' | 'swallow'; key: string } | undefined;
  pointerdown(event: PointerEvent, key: string, handle?: HTMLElement): boolean;
  layout(): void;
  grab(key: string): boolean;
  moveTo(list: string, index: number): boolean;
  drop(event?: Event): boolean;
  cancel(): boolean;
  /** Moves an item at once, like a "Move to Done" menu item. */
  move(key: string, list: string, index: number, init?: { source?: InputSource }): boolean;
  /** Takes files and text dropped from outside the page onto a list (see `bindExternalDrop`). */
  bindExternalDrop(el: HTMLElement, list: string, options: Omit<ExternalDropOptions, 'items'>): () => void;
}

/** The lists with `key` taken out and put in `list` at `index`. */
export function transferred(lists: TransferLists, key: string, list: string, index: number): TransferLists {
  const next: TransferLists = {};
  for (const [name, keys] of Object.entries(lists)) next[name] = keys.filter((k) => k !== key);
  const target = [...(next[list] ?? [])];
  target.splice(Math.max(0, Math.min(target.length, index)), 0, key);
  next[list] = target;
  return next;
}

export const listWith = (lists: TransferLists, key: string): string | undefined =>
  Object.keys(lists).find((list) => lists[list].includes(key));

export const sameLists = (a: TransferLists, b: TransferLists): boolean => {
  const names = Object.keys(a);
  return (
    names.length === Object.keys(b).length &&
    names.every((list) => a[list].length === b[list]?.length && a[list].every((key, i) => b[list][i] === key))
  );
};

/**
 * Lets people move items between lists by dragging and with keys. Render each list's items from `lists(state)`,
 * bind lists and items, and wire `keydown` and `pointerdown` on each item. A drag over no list that takes the item
 * leaves the draft where it last was, so a release there drops it in the last list that took it.
 */
export function createTransfer<S extends object>(
  context: { store: Store<S>; onDestroy(cleanup: () => void): void },
  options: TransferOptions<S>,
): Transfer<S> {
  const { store } = context;
  const items = new Map<string, HTMLElement>();
  const listEls = new Map<string, HTMLElement>();
  const value = () => (store.get()[options.key] as TransferLists | undefined) ?? {};
  const order = () => options.order?.() ?? Object.keys(value());
  const reduced = () => reducedMotionOf(options.feedback);
  const accepts = (key: string, list: string) => options.accepts?.(key, list) ?? true;
  const messages = messagesOf<TransferMessages>(
    { grab: transferMessage, move: transferMessage, drop: transferMessage, cancel: transferMessage, stay: transferMessage, moved: transferMessage, refused: transferMessage },
    options.messages,
  );
  const announcer = createAnnouncer({ politeness: () => options.politeness ?? 'polite', delay: () => options.announceDelay ?? MOVE_ANNOUNCE_MS });
  const element = (key: string) => items.get(key);
  const say = (type: TransferMessageType, key: string, lists: TransferLists, inList?: string) => {
    const list = inList ?? listWith(lists, key) ?? '';
    return messages[type]({
      type,
      key,
      label: options.label?.(key) ?? (itemLabel(items.get(key)) || key),
      list: options.listLabel?.(list) ?? list,
      position: (lists[list]?.indexOf(key) ?? -1) + 1,
      total: lists[list]?.length ?? 0,
    });
  };
  const commit = (lists: TransferLists, details: TransferSetDetails) => {
    if (options.set) return options.set(lists, details);
    store.set({ [options.key]: lists } as unknown as Partial<S>);
    return true;
  };

  const engine = createDraftMove<S, TransferDraft, TransferLists>({
    store,
    draft: options.draft,
    value: options.key,
    shown: (draft) => draft.lists,
    same: sameLists,
    rebase(draft, now, moved) {
      const from = listWith(now, draft.key);
      if (from === undefined) return null;
      if (!moved) return { ...draft, from, lists: now, origin: now };
      const list = listWith(draft.lists, draft.key) ?? from;
      if (!now[list] || (list !== from && !accepts(draft.key, list))) return { ...draft, from, lists: now, origin: now };
      const keys = draft.lists[list];
      const index = keys.slice(0, keys.indexOf(draft.key)).filter((key) => now[list].includes(key)).length;
      return { ...draft, from, lists: transferred(now, draft.key, list, index), origin: now };
    },
    restore: (draft, now) => ({ ...draft, lists: listWith(now, draft.key) === undefined ? draft.origin : now }),
    commit(draft, init) {
      const to = listWith(draft.lists, draft.key) ?? draft.from;
      return commit(draft.lists, { ...init, key: draft.key, from: draft.from, to, index: draft.lists[to]?.indexOf(draft.key) ?? 0 });
    },
    message: (type, draft, lists) => say(type, draft.key, lists),
    element,
    announcer,
    feedback: () => options.feedback,
    target: () => options.cueTarget ?? 'card',
    onDestroy: context.onDestroy,
  });

  // ── Glide ─────────────────────────────────────────────────────────────────────────────────────
  let before: Map<Element, DOMRect> | null = null;
  let flipFrame = 0;
  const glideTiming = () => (options.glide === undefined ? ACC_GLIDE : options.glide);
  function snapshot() {
    if (!glideTiming() || reduced()) return;
    const now = measureRects(items.values());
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

  function grab(key: string, pointer: boolean, source: InputSource) {
    const current = engine.draft();
    if (current?.phase === 'moving') return false;
    if (current) engine.abandon();
    const now = value();
    const from = listWith(now, key);
    if (from === undefined || options.disabled?.(key)) return false;
    engine.start({ key, from, lists: now, origin: now, pointer, phase: 'moving' }, source);
    return true;
  }

  function moveTo(list: string, index: number, source: InputSource) {
    const current = engine.draft();
    if (!current || current.phase !== 'moving' || !current.lists[list]) return false;
    const changesList = list !== listWith(current.lists, current.key);
    if (changesList && !accepts(current.key, list)) return false;
    const next = transferred(current.lists, current.key, list, index);
    if (sameLists(next, current.lists)) return false;
    snapshot();
    engine.step({ ...current, lists: next }, source);
    if (!current.pointer) followFocus(element, current.key);
    return true;
  }

  function keydown(event: KeyboardEvent, key: string): ReturnType<Transfer<S>['keydown']> {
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
      const list = listWith(current.lists, current.key) ?? current.from;
      const index = current.lists[list].indexOf(current.key);
      const rtl = isRTL(event.target instanceof Element ? event.target : (element(key) ?? null));
      const across = event.key === 'ArrowRight' ? (rtl ? -1 : 1) : event.key === 'ArrowLeft' ? (rtl ? 1 : -1) : 0;
      if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
        event.preventDefault();
        moveTo(list, index + (event.key === 'ArrowUp' ? -1 : 1), 'keyboard');
        return { type: 'move', key: current.key };
      }
      if (event.key === 'Home' || event.key === 'End') {
        event.preventDefault();
        moveTo(list, event.key === 'Home' ? 0 : current.lists[list].length, 'keyboard');
        return { type: 'move', key: current.key };
      }
      if (across) {
        event.preventDefault();
        const names = order();
        for (let i = names.indexOf(list) + across; i >= 0 && i < names.length; i += across) {
          if (moveTo(names[i], index, 'keyboard')) return { type: 'move', key: current.key };
        }
        const next = names[names.indexOf(list) + across];
        if (next !== undefined) announcer.now(say('refused', current.key, current.lists, next));
        return { type: 'refused', key: current.key };
      }
      return { type: 'swallow', key: current.key };
    }
    if (hasModifier(event) || (event.key !== ' ' && event.key !== 'Enter')) return undefined;
    if (!grab(key, false, 'keyboard')) return undefined;
    event.preventDefault();
    return { type: 'grab', key };
  }

  /** The list under a point: the one containing it, else the nearest. */
  function listAt(x: number, y: number) {
    let best: { list: string; distance: number } | undefined;
    for (const [list, el] of listEls) {
      if (!el.isConnected) continue;
      const rect = el.getBoundingClientRect();
      const dx = x < rect.left ? rect.left - x : x > rect.right ? x - rect.right : 0;
      const dy = y < rect.top ? rect.top - y : y > rect.bottom ? y - rect.bottom : 0;
      const distance = Math.hypot(dx, dy);
      if (!best || distance < best.distance) best = { list, distance };
    }
    return best?.list;
  }

  // Registered before the session, so a drag the destroy cancels knows not to land.
  let destroying = false;
  context.onDestroy(() => {
    destroying = true;
  });
  const session = createDragSession(context.onDestroy);
  let drag: { key: string; preview?: DragPreview; scroller?: AutoScroll; point: { x: number; y: number }; source: InputSource } | null = null;

  function track() {
    const current = engine.draft();
    if (!drag || !current || current.phase !== 'moving') return;
    const { x, y } = drag.point;
    const list = listAt(x, y);
    // Over no list, or one that refuses the item: the draft stays where it last was.
    if (list === undefined || (list !== listWith(current.lists, current.key) && !accepts(current.key, list))) return;
    const others = (current.lists[list] ?? []).filter((k) => k !== current.key);
    const middles = others.map((k) => {
      // Layout boxes: a neighbor still gliding is hit where it sits (XF-18).
      const node = items.get(k);
      const rect = node ? layoutRectOf(node) : undefined;
      return rect ? rect.top + rect.height / 2 : 0;
    });
    moveTo(list, dropIndex(middles, y), drag.source);
  }

  const nextFrame = () =>
    new Promise<void>((resolve) => {
      if (typeof window === 'undefined' || !window.requestAnimationFrame) resolve();
      else window.requestAnimationFrame(() => resolve());
    });

  function pointerdown(event: PointerEvent, key: string, handle?: HTMLElement): boolean {
    const start = items.get(key);
    if (!start || engine.draft()?.phase === 'moving' || options.disabled?.(key) || !session.accepts(event)) return false;
    options.feedback?.prime?.();
    const source = sourceOf(event);
    let focused = false;
    session.start(handle ?? start, event, {
      threshold: options.slop ?? ACC_DRAG_SLOP,
      hold: options.hold,
      onStart: () => {
        const current: NonNullable<typeof drag> = { key, point: { x: event.clientX, y: event.clientY }, source };
        if (options.preview !== false) current.preview = bindDragPreview(start, { x: event.clientX, y: event.clientY }, { reducedMotion: reduced });
        focused = start.contains(start.ownerDocument.activeElement);
        drag = current;
        if (!grab(key, true, source)) {
          current.preview?.remove();
          drag = null;
          return false;
        }
        if (options.autoScroll !== false) {
          current.scroller = createAutoScroll({ ...options.autoScroll, ignore: () => current.preview?.el ?? items.get(key), onScroll: track });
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
        const landing = (next: TransferDraft) => {
          const preview = current.preview;
          if (!preview) return Promise.resolve();
          return nextFrame()
            .then(() => {
              layout();
              const target = items.get(next.key);
              if (target) stopGlide(target);
              return preview.land(target, options.land === undefined ? ACC_LAND : options.land);
            })
            .then(() => preview.remove());
        };
        if (end.canceled) engine.cancel({ source, landing });
        else engine.drop('drag', { event: endEvent, source, landing });
        // The item renders as a new element in its new list; focus follows it there.
        if (focused) followFocus(() => items.get(key), key);
      },
    });
    return true;
  }

  context.onDestroy(() => {
    drag?.preview?.remove();
    drag?.scroller?.stop();
    drag = null;
  });

  const draftOf = (state: S) => (state[options.draft] as TransferDraft | null | undefined) ?? null;

  const transfer: Transfer<S> = {
    bindList(el, list) {
      listEls.set(list, el);
      return () => {
        if (listEls.get(list) === el) listEls.delete(list);
      };
    },
    bindItem(el, key) {
      items.set(key, el);
      return () => {
        if (items.get(key) === el) items.delete(key);
      };
    },
    lists: (state) => draftOf(state)?.lists ?? (state[options.key] as TransferLists | undefined) ?? {},
    moving: (state, key) => draftOf(state)?.key === key,
    dragging(state, key) {
      const draft = draftOf(state);
      return draft?.key === key && draft.pointer;
    },
    itemAttrs(state, key) {
      const draft = draftOf(state);
      const mine = draft?.key === key;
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
    moveTo: (list, index) => moveTo(list, index, 'programmatic'),
    drop: (event) => engine.drop(engine.draft()?.pointer ? 'drag' : 'keyboard-move', { event, source: event ? sourceOf(event) : 'programmatic' }),
    cancel: () => {
      if (drag) {
        session.cancel();
        return true;
      }
      return engine.cancel({ source: 'programmatic' });
    },
    move(key, list, index, init = {}) {
      const now = value();
      const from = listWith(now, key);
      if (from === undefined || !now[list] || (from !== list && !accepts(key, list))) return false;
      const next = transferred(now, key, list, index);
      if (sameLists(next, now)) return false;
      snapshot();
      if (!commit(next, { reason: 'imperative', source: init.source ?? 'programmatic', key, from, to: list, index: next[list].indexOf(key) })) {
        before = null;
        return false;
      }
      announcer.later(say('moved', key, next));
      return true;
    },
    bindExternalDrop: (el, list, external) =>
      bindExternalDrop(el, {
        ...external,
        items: () => (transfer.lists(store.get())[list] ?? []).map((key) => items.get(key)).filter((item): item is HTMLElement => !!item),
      }),
  };
  return transfer;
}

/** What arrived from outside the page. */
export interface ExternalDrop {
  files: File[];
  /** `text/plain`, or `text/uri-list` when there is no plain text. */
  text: string;
  /** Where among the list's items it landed, from 0. */
  index: number;
  event: DragEvent;
}

export interface ExternalDropOptions {
  /** The list's item elements in order, to find the index under the pointer. */
  items: () => readonly HTMLElement[];
  /** Whether the list takes what is being dragged (read from its types: `Files`, `text/plain`). Defaults to files and text. */
  accept?: (types: readonly string[]) => boolean;
  /** The pointer moved over the list (`index`) or left it (`null`), so the list can draw where it would land. */
  onOver?: (index: number | null) => void;
  onDrop: (drop: ExternalDrop) => void;
  /** Items run in a row rather than a column. */
  horizontal?: boolean;
}

/**
 * Takes files and text dragged in from the operating system or another page onto a list, through the browser's
 * drag and drop (`dataTransfer`). It finds the index under the pointer, reports it while over, and hands the
 * files and text to `onDrop`. Drags that start inside the page through the SDK never fire these events.
 */
export function bindExternalDrop(el: HTMLElement, options: ExternalDropOptions): () => void {
  let inside = 0;
  const typesOf = (event: DragEvent) => [...(event.dataTransfer?.types ?? [])];
  const takes = (event: DragEvent) => {
    const types = typesOf(event);
    return options.accept ? options.accept(types) : types.includes('Files') || types.includes('text/plain') || types.includes('text/uri-list');
  };
  const indexAt = (event: DragEvent) => {
    const rects = options.items().map((item) => item.getBoundingClientRect());
    const middles = rects.map((rect) => (options.horizontal ? rect.left + rect.width / 2 : rect.top + rect.height / 2));
    return dropIndex(middles, options.horizontal ? event.clientX : event.clientY, !!options.horizontal && isRTL(el));
  };
  const onEnter = (event: DragEvent) => {
    if (!takes(event)) return;
    event.preventDefault();
    inside++;
  };
  const onOver = (event: DragEvent) => {
    if (!takes(event)) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    options.onOver?.(indexAt(event));
  };
  const onLeave = (event: DragEvent) => {
    if (!takes(event)) return;
    inside = Math.max(0, inside - 1);
    if (!inside) options.onOver?.(null);
  };
  const onDrop = (event: DragEvent) => {
    if (!takes(event)) return;
    event.preventDefault();
    inside = 0;
    options.onOver?.(null);
    const data = event.dataTransfer;
    const files = [...(data?.files ?? [])];
    const text = data?.getData('text/plain') || data?.getData('text/uri-list') || '';
    options.onDrop({ files, text, index: indexAt(event), event });
  };
  el.addEventListener('dragenter', onEnter);
  el.addEventListener('dragover', onOver);
  el.addEventListener('dragleave', onLeave);
  el.addEventListener('drop', onDrop);
  return () => {
    el.removeEventListener('dragenter', onEnter);
    el.removeEventListener('dragover', onOver);
    el.removeEventListener('dragleave', onLeave);
    el.removeEventListener('drop', onDrop);
  };
}

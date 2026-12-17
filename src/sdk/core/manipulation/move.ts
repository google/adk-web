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

// Moving items in two dimensions: nodes on a canvas, cards on a board. A pointer drags one item, or its group, through
// a draft offset in state (list it in `live`, so a drag renders nothing); the drop commits every position in one
// change, and Escape puts them back. Alt with an arrow nudges from the keyboard, and screen readers hear where it went.

import { SDK_MOVE_MESSAGES, type SdkMoveSay } from '../../../copy/sdkManipulation.ts';
import { announce } from '../kernel/announce.ts';
import type { CssDeclarations } from '../kernel/attrs.ts';
import { isComposing } from '../kernel/events.ts';
import { cueOf, type Feedback } from '../kernel/feedback.ts';
import { messagesOf } from '../kernel/messages.ts';
import { ACC_DRAG_SLOP, createDragSession } from '../drag/bindDrag.ts';
import { ARROWS, detailsOf, type ManipulationContext, type ManipulationDetails } from './common.ts';

export interface MovePoint {
  x: number;
  y: number;
}

/** The items a pointer drags and how far, in position units, kept in state under `MoveOptions.draft`. */
export interface MoveDraft {
  keys: string[];
  dx: number;
  dy: number;
}

export type MoveReason = 'drag' | 'keyboard-move' | 'imperative';

export interface MoveSetDetails extends ManipulationDetails<MoveReason> {
  /** The keys that moved. */
  keys: string[];
}

export type MoveMessages = {
  moved: (say: SdkMoveSay) => string;
};

export interface MoveOptions<S extends object> {
  /** The state key holding every position, a `Record<string, MovePoint>`. */
  key: keyof S & string;
  /** The state key holding the `MoveDraft` while a pointer drags. Start it at `null`. */
  draft: keyof S & string;
  /** Asks for new positions; return whether they went through. Defaults to writing `key`. */
  set?: (value: Record<string, MovePoint>, details: MoveSetDetails) => boolean;
  /** The keys that move with the pressed one, like the selection. Defaults to that key. */
  group?: (key: string) => readonly string[];
  /** The grid a drop lands on, and an Alt+arrow nudge. Defaults to 1. */
  step?: () => number;
  /** Alt+Shift+arrow. Defaults to ten steps. */
  largeStep?: () => number;
  /** Screen pixels per position unit, like a canvas zoom, so a drag keeps up with the pointer. Defaults to 1. */
  scale?: () => number;
  /** Keeps a position inside a box. */
  bounds?: (key: string) => { minX: number; minY: number; maxX: number; maxY: number } | undefined;
  disabled?: (key: string) => boolean;
  /** The name screen readers hear. Defaults to the key. */
  label?: (key: string) => string | undefined;
  messages?: Partial<MoveMessages>;
  /** How far a press travels before it is a drag. Defaults to ACC's 6px slop, so a click stays a click. */
  threshold?: number;
  /** Cues `trigger` at lift, `rest` at the drop, `cancel` on Escape. Keyboard nudges stay silent. */
  feedback?: Feedback;
  /** What moves, for the sound layer. Defaults to `card`. */
  target?: string;
}

export interface Move<S extends object> {
  moveBy(keys: readonly string[], dx: number, dy: number, init?: { reason?: MoveReason; event?: Event }): boolean;
  moveTo(key: string, point: MovePoint, init?: { reason?: MoveReason; event?: Event }): boolean;
  /** Alt with an arrow nudges the item's group. Returns whether it took the key. */
  keydown(event: KeyboardEvent, key: string): boolean;
  /** Follows a press that may become a drag of the item (and its group). */
  pointerdown(event: PointerEvent, key: string, el: HTMLElement): void;
  /** Ends a drag and puts the items back. */
  cancel(): void;
  /** Whether a pointer drags the item now. */
  dragging(state: S, key: string): boolean;
  /** Where an item shows now: its position plus the draft's offset while it is dragged. */
  pointOf(state: S, key: string): MovePoint;
  /** Live style for a dragged item: `translate` and `--sdk-move-x`/`-y`; undefined at rest. */
  style(state: S, key: string): CssDeclarations | undefined;
}

/** The announcement `createMove` makes unless `messages.moved` replaces it. */
export const moveMessage = (say: SdkMoveSay): string => SDK_MOVE_MESSAGES.moved(say);

/** Lets people move items in two dimensions by dragging them and with Alt and the arrow keys. */
export function createMove<S extends object>(context: ManipulationContext<S>, options: MoveOptions<S>): Move<S> {
  const { store } = context;
  const messages = messagesOf<MoveMessages>({ moved: moveMessage }, options.messages);
  const positions = () => (store.get()[options.key] ?? {}) as Record<string, MovePoint>;
  const draftOf = (state: S) => (state[options.draft] ?? null) as MoveDraft | null;
  const setDraft = (draft: MoveDraft | null) => store.set({ [options.draft]: draft } as Partial<S>);
  const write = (value: Record<string, MovePoint>, details: MoveSetDetails) =>
    options.set ? options.set(value, details) : (store.set({ [options.key]: value } as Partial<S>), true);
  const session = createDragSession(context.onDestroy);
  const target = () => options.target ?? 'card';
  const step = () => options.step?.() ?? 1;

  const groupOf = (key: string) => [...(options.group?.(key) ?? [key])].filter((k) => !options.disabled?.(k));
  const place = (key: string, x: number, y: number, grid: number): MovePoint => {
    let point = { x: Math.round(x / grid) * grid, y: Math.round(y / grid) * grid };
    const box = options.bounds?.(key);
    if (box) point = { x: Math.min(box.maxX, Math.max(box.minX, point.x)), y: Math.min(box.maxY, Math.max(box.minY, point.y)) };
    return point;
  };

  const api: Move<S> = {
    moveBy(keys, dx, dy, init = {}) {
      const reason = init.reason ?? 'imperative';
      const current = positions();
      const next = { ...current };
      const grid = reason === 'imperative' ? 1 : step();
      const moved = keys.filter((key) => !options.disabled?.(key) || reason === 'imperative');
      for (const key of moved) {
        const at = current[key] ?? { x: 0, y: 0 };
        next[key] = place(key, at.x + dx, at.y + dy, grid);
      }
      if (!moved.length || moved.every((key) => next[key].x === current[key]?.x && next[key].y === current[key]?.y)) return false;
      const done = write(next, { ...detailsOf(reason, init.event), keys: moved });
      if (done) {
        const first = moved[0] as string;
        const at = next[first] as MovePoint;
        announce(messages.moved({ keys: moved, label: options.label?.(first) ?? first, x: at.x, y: at.y }));
      }
      return done;
    },
    moveTo(key, point, init) {
      const at = positions()[key] ?? { x: 0, y: 0 };
      return api.moveBy([key], point.x - at.x, point.y - at.y, init);
    },
    keydown(event, key) {
      const direction = ARROWS[event.key];
      if (!direction || !event.altKey || event.ctrlKey || event.metaKey || isComposing(event) || options.disabled?.(key)) return false;
      event.preventDefault();
      const by = event.shiftKey ? (options.largeStep?.() ?? step() * 10) : step();
      api.moveBy(groupOf(key), direction[0] * by, direction[1] * by, { reason: 'keyboard-move', event });
      return true;
    },
    pointerdown(event, key, el) {
      if (options.disabled?.(key) || !session.accepts(event)) return;
      options.feedback?.prime?.();
      const startX = event.clientX;
      const startY = event.clientY;
      const source = detailsOf('drag', event).source;
      session.start(el, event, {
        threshold: options.threshold ?? ACC_DRAG_SLOP,
        onStart: () => {
          const keys = groupOf(key);
          if (!keys.length) return false;
          setDraft({ keys, dx: 0, dy: 0 });
          cueOf(options.feedback, { phase: 'trigger', target: target(), source });
        },
        onMove: ({ x, y }) => {
          const draft = draftOf(store.get());
          const scale = options.scale?.() ?? 1;
          if (draft) setDraft({ ...draft, dx: (x - startX) / scale, dy: (y - startY) / scale });
        },
        onEnd: (end, { canceled, started }) => {
          const draft = draftOf(store.get());
          setDraft(null);
          if (!started || !draft) return;
          if (canceled) {
            cueOf(options.feedback, { phase: 'cancel', target: target(), source });
            return;
          }
          if (draft.dx || draft.dy) api.moveBy(draft.keys, draft.dx, draft.dy, { reason: 'drag', event: end });
          cueOf(options.feedback, { phase: 'rest', target: target(), source });
        },
      });
    },
    cancel() {
      session.cancel();
      setDraft(null);
    },
    dragging: (state, key) => !!draftOf(state)?.keys.includes(key),
    pointOf(state, key) {
      const at = ((state[options.key] ?? {}) as Record<string, MovePoint>)[key] ?? { x: 0, y: 0 };
      const draft = draftOf(state);
      return draft?.keys.includes(key) ? { x: at.x + draft.dx, y: at.y + draft.dy } : at;
    },
    style(state, key) {
      const draft = draftOf(state);
      if (!draft?.keys.includes(key)) return undefined;
      // In position units: an item inside a scaled world layer moves with its parent's scale.
      const x = `${draft.dx}px`;
      const y = `${draft.dy}px`;
      return { translate: `${x} ${y}`, '--sdk-move-x': x, '--sdk-move-y': y };
    },
  };
  return api;
}

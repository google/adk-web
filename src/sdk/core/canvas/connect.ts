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

// Drawing a connection from one port to another: wiring agents in a graph, linking steps of a flow. A pointer drags a
// loose line out of a port and it snaps to the nearest port that can take it; letting go there connects. From the
// keyboard, `start(port)` begins, arrows go to the nearest port that can take it in their direction, Enter connects,
// Escape and Tab let go. The loose line lives in state; port boxes are read when a connection starts.

import { sdkConnectMessage, type SdkConnectSay } from '../../../copy/sdkManipulation.ts';
import { announce } from '../kernel/announce.ts';
import { isComposing } from '../kernel/events.ts';
import { cueOf, type Feedback } from '../kernel/feedback.ts';
import { createDragSession } from '../drag/bindDrag.ts';
import { nearestInDirection } from '../focus/spatial.ts';
import { ARROWS, detailsOf, type ManipulationContext, type ManipulationDetails } from '../manipulation/common.ts';

/** The connection being drawn: its start, the port it would land on, and its loose end in the caller's units. */
export interface ConnectDraft {
  from: string;
  to: string | null;
  x: number;
  y: number;
  keyboard: boolean;
}

export type ConnectReason = 'drag' | 'connect-key';
export type ConnectSetDetails = ManipulationDetails<ConnectReason>;
/** Port keys, by step; `connectMessage` turns them into names. */
export type ConnectMessage = SdkConnectSay;
export type ConnectMessages = { say: (say: SdkConnectSay) => string };
/** A port's part in the connection being drawn. */
export type ConnectRole = 'source' | 'target' | 'candidate';

export interface ConnectOptions<S extends object> {
  /** The state key holding the `ConnectDraft` while one is drawn. Start it at null. */
  draft: keyof S & string;
  /** Makes the connection; return whether it went through. */
  connect: (from: string, to: string, details: ConnectSetDetails) => boolean;
  /** Whether `from` may connect to `to`. Defaults to any other port. */
  canConnect?: (from: string, to: string) => boolean;
  /** Turns a screen point into the caller's units, like a viewport's `toCanvas`. Defaults to client pixels. */
  point?: (clientX: number, clientY: number) => { x: number; y: number };
  /** How near, in screen px, a pointer comes to a port to snap. Defaults to 28. */
  radius?: () => number;
  /** A port's name for screen readers. Defaults to its key. */
  label?: (key: string) => string;
  messages?: Partial<ConnectMessages>;
  /** Cues `trigger` when a line leaves a port, `nudge` when it snaps to a new one, `rest` on connect, `cancel`. */
  feedback?: Feedback;
}

export interface Connect<S extends object> {
  active(): boolean;
  /** Joins a port's element. Return the cleanup from a ref. */
  bindPort(el: HTMLElement, key: string): () => void;
  /** Starts a connection from a port with the keyboard. */
  start(from: string): boolean;
  /** Points the connection at a port, or at none. */
  target(to: string | null): boolean;
  /** Makes the connection the draft points at and ends it. */
  commit(init?: { reason?: ConnectReason; event?: Event }): boolean;
  cancel(): void;
  /** While connecting from the keyboard: arrows, Enter or Space, Escape and Tab. Returns whether it took the key. */
  keydown(event: KeyboardEvent): boolean;
  /** Drags a loose line out of a port. */
  pointerdown(event: PointerEvent, from: string, el: HTMLElement): void;
  role(state: S, key: string): ConnectRole | undefined;
}

/** The announcement `createConnect` makes, with port keys turned into names. */
export const connectMessage = (say: SdkConnectSay, label: (key: string) => string = (key) => key): string => {
  if (say.type === 'start' || say.type === 'cancel') return sdkConnectMessage({ ...say, from: label(say.from) });
  return sdkConnectMessage({ ...say, from: label(say.from), to: label(say.to) });
};

const centerOf = (el: Element) => {
  const box = el.getBoundingClientRect();
  return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
};

/** Lets people connect ports by dragging from one to another, or with the keyboard. */
export function createConnect<S extends object>(context: ManipulationContext<S>, options: ConnectOptions<S>): Connect<S> {
  const { store } = context;
  const ports = new Map<string, HTMLElement>();
  const draft = () => (store.get()[options.draft] ?? null) as ConnectDraft | null;
  const setDraft = (value: ConnectDraft | null) => store.set({ [options.draft]: value } as Partial<S>);
  const point = (x: number, y: number) => options.point?.(x, y) ?? { x, y };
  const label = (key: string) => options.label?.(key) ?? key;
  const say = (message: SdkConnectSay) => {
    const text = options.messages?.say ? options.messages.say(message) : connectMessage(message, label);
    announce(text, { politeness: 'assertive' });
  };
  const can = (from: string, to: string) => from !== to && (options.canConnect?.(from, to) ?? true);
  const live = () => [...ports.entries()].filter(([, el]) => el.isConnected);
  const session = createDragSession(context.onDestroy);

  const api: Connect<S> = {
    active: () => !!draft(),
    bindPort(el, key) {
      ports.set(key, el);
      return () => {
        if (ports.get(key) === el) ports.delete(key);
      };
    },
    start(from) {
      const el = ports.get(from);
      if (!el || !live().some(([key]) => can(from, key))) return false;
      const at = centerOf(el);
      setDraft({ from, to: null, ...point(at.x, at.y), keyboard: true });
      say({ type: 'start', from });
      return true;
    },
    target(to) {
      const current = draft();
      if (!current || (to && !can(current.from, to))) return false;
      const el = to ? ports.get(to) : undefined;
      const at = el ? centerOf(el) : undefined;
      setDraft({ ...current, to, ...(at ? point(at.x, at.y) : {}) });
      if (to) say({ type: 'target', from: current.from, to });
      return true;
    },
    commit(init = {}) {
      const current = draft();
      setDraft(null);
      if (!current?.to) return false;
      const done = options.connect(current.from, current.to, detailsOf(init.reason ?? 'connect-key', init.event));
      if (done) say({ type: 'connect', from: current.from, to: current.to });
      return done;
    },
    cancel() {
      const current = draft();
      session.cancel();
      setDraft(null);
      if (current?.keyboard) say({ type: 'cancel', from: current.from });
    },
    keydown(event) {
      const current = draft();
      if (!current || isComposing(event)) return false;
      const direction = ARROWS[event.key];
      if (direction) {
        event.preventDefault();
        const fromEl = ports.get(current.to ?? current.from);
        if (!fromEl) return true;
        const candidates = live()
          .filter(([key]) => key !== current.to && can(current.from, key))
          .map(([key, el]) => ({ key, rect: el.getBoundingClientRect() }));
        const next = nearestInDirection(fromEl.getBoundingClientRect(), candidates, direction);
        if (next) api.target(next);
        return true;
      }
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        if (current.to) api.commit({ reason: 'connect-key', event });
        return true;
      }
      if (event.key === 'Escape' || event.key === 'Tab') {
        if (event.key === 'Escape') event.preventDefault();
        api.cancel();
        return true;
      }
      return false;
    },
    pointerdown(event, from, el) {
      if (!session.accepts(event)) return;
      event.preventDefault();
      event.stopPropagation();
      options.feedback?.prime?.();
      const radius = options.radius?.() ?? 28;
      const source = detailsOf('drag', event).source;
      const targets = live()
        .filter(([key]) => can(from, key))
        .map(([key, port]) => ({ key, at: centerOf(port) }));
      const nearest = (x: number, y: number) => {
        let best: { key: string; at: { x: number; y: number }; distance: number } | undefined;
        for (const target of targets) {
          const distance = Math.hypot(target.at.x - x, target.at.y - y);
          if (distance <= radius && (!best || distance < best.distance)) best = { ...target, distance };
        }
        return best;
      };
      setDraft({ from, to: null, ...point(event.clientX, event.clientY), keyboard: false });
      cueOf(options.feedback, { phase: 'trigger', target: 'connection', source });
      session.start(el, event, {
        onMove: ({ x, y }) => {
          const near = nearest(x, y);
          const before = draft()?.to ?? null;
          // Near a port, the loose end snaps onto it.
          setDraft({ from, to: near?.key ?? null, ...(near ? point(near.at.x, near.at.y) : point(x, y)), keyboard: false });
          if (near && near.key !== before) cueOf(options.feedback, { phase: 'nudge', target: 'connection', source });
        },
        onEnd: (end, { canceled }) => {
          if (canceled) {
            setDraft(null);
            cueOf(options.feedback, { phase: 'cancel', target: 'connection', source });
            return;
          }
          const done = api.commit({ reason: 'drag', event: end });
          cueOf(options.feedback, { phase: done ? 'rest' : 'cancel', target: 'connection', source });
        },
      });
    },
    role(state, key) {
      const current = (state[options.draft] ?? null) as ConnectDraft | null;
      if (!current) return undefined;
      if (current.from === key) return 'source';
      if (current.to === key) return 'target';
      return can(current.from, key) ? 'candidate' : undefined;
    },
  };
  return api;
}

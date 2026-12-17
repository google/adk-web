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

// Every change to an SDK component on the page, from a person or an agent, with the component's ref, name, reason and
// source: for logs, analytics, audit trails and undo. Opt in: a page that never calls `observe` pays one `size` read
// per change on the kernel's change bus.

import { runWithCause } from '../kernel/change.ts';
import type { InputSource } from '../kernel/inputSource.ts';
import { componentRootOf, elementByRef, listen, type ObservedChange } from './registry.ts';

export type { ObservedChange } from './registry.ts';

export interface ObserveOptions {
  /** Hears only components inside this element, or the element it returns now. */
  within?: Element | (() => Element | null | undefined);
  /** Hears every step of an interaction (each drag move) instead of one change when it commits. */
  live?: boolean;
}

/** The root a `within` option names now. */
export const withinOf = (within: ObserveOptions['within']): Element | null | undefined => (typeof within === 'function' ? within() : within);

/**
 * Calls `listener` with every change to a component that goes through, made by a person or an agent, until the
 * returned function runs. A change an interaction makes in steps and then commits (a resize drag) comes once, at its
 * commit, with the value from before it began; `live: true` hears every step instead. Private values read
 * `"[redacted]"`. Dispatched actions (`onDelete`) come too, with `kind: 'dispatch'`.
 *
 * ```ts
 * const stop = observe((change) => log(`${change.label}: ${change.previous} to ${change.value} (${change.source})`));
 * ```
 */
export function observe(listener: (change: ObservedChange) => void, options: ObserveOptions = {}): () => void {
  const { within, live } = options;
  return listen((change) => {
    if (within) {
      const root = withinOf(within);
      const el = elementOf(change.ref);
      if (!root || !el || !root.contains(el)) return;
    }
    listener(change);
  }, live ?? false);
}

/**
 * The element of a component, by the ref `observe` and the agent bridge give it: the component's root, for pointing
 * at it (a highlight around what an agent just changed). Undefined once it left the page.
 */
export function elementOf(ref: string): Element | undefined {
  const el = elementByRef(ref);
  if (!el || !el.isConnected) return undefined;
  return el;
}

/** The ref of the component an element belongs to, the same `observe` reports for it. */
export { refOf } from './registry.ts';

/** The root element of the component an element belongs to, read from its `data-sdk-part` marks. */
export const componentOf = componentRootOf;

/**
 * Runs `run` as part of an interaction made with `source`, and returns what it returns. The changes it makes report
 * that source, so an agent's stay the agent's for `observe` and `undoSource('agent')`. An agent's source wins over an
 * event's; any other fills in only where no event or explicit source names one. Synchronous: wrap what an action
 * changes after an `await` again.
 *
 * ```ts
 * withSource('agent', () => button.click());
 * ```
 */
export function withSource<T>(source: InputSource | undefined, run: () => T): T {
  return runWithCause(source, run);
}

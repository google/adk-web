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

// How a text field reports what was typed: `createCommittedInput` reports a field's value only once a composition is
// committed, so a filter runs once per committed word, not once per candidate.

import { isComposing } from '../kernel/events.ts';

export interface CommittedInputOptions {
  /** Hears the field's value whenever typing settles into committed text. */
  onCommit: (value: string, event: Event | undefined) => void;
}

export interface CommittedInput {
  /** Call from the field's `input` (React `onChange`) handler. */
  input(event: Event | { nativeEvent: unknown } | undefined, value: string): void;
  compositionStart(): void;
  /** Call from `compositionend` with the field's value. */
  compositionEnd(event: Event | { nativeEvent: unknown } | undefined, value: string): void;
  /** Whether an input method is composing now. */
  composing(): boolean;
  reset(): void;
}

const toEvent = (event: Event | { nativeEvent: unknown } | undefined): Event | undefined =>
  event && 'nativeEvent' in event ? (event.nativeEvent as Event) : event;

/**
 * Reports a field's value only when it is committed: every plain keystroke, and once per finished composition.
 * Browsers order the last events of a composition differently (Chrome: `input` still composing, then
 * `compositionend`; Safari and Firefox: `compositionend`, then a plain `input` with the same value), so the value
 * is reported at `compositionend` and the echo after it is dropped.
 */
export function createCommittedInput(options: CommittedInputOptions): CommittedInput {
  let composing = false;
  let echo: string | null = null;
  return {
    input(event, value) {
      const native = toEvent(event);
      if (composing || (native && isComposing(native as unknown as { isComposing?: boolean }))) return;
      if (echo !== null && value === echo) {
        echo = null;
        return;
      }
      echo = null;
      options.onCommit(value, native);
    },
    compositionStart() {
      composing = true;
      echo = null;
    },
    compositionEnd(event, value) {
      composing = false;
      echo = value;
      options.onCommit(value, toEvent(event));
    },
    composing: () => composing,
    reset() {
      composing = false;
      echo = null;
    },
  };
}

/** `createCommittedInput` bound to a field's events. Returns the cleanup that removes every listener. */
export function bindCommittedInput(el: HTMLInputElement | HTMLTextAreaElement, options: CommittedInputOptions): () => void {
  const committed = createCommittedInput(options);
  const onInput = (event: Event) => committed.input(event, el.value);
  const onStart = () => committed.compositionStart();
  const onEnd = (event: Event) => committed.compositionEnd(event, el.value);
  el.addEventListener('input', onInput);
  el.addEventListener('compositionstart', onStart);
  el.addEventListener('compositionend', onEnd);
  return () => {
    el.removeEventListener('input', onInput);
    el.removeEventListener('compositionstart', onStart);
    el.removeEventListener('compositionend', onEnd);
  };
}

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

import { useLayoutEffect, useState, useSyncExternalStore, type ChangeEvent, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { createDetails, type ChangeDetails } from '../core/kernel/change.ts';
import { createStore } from '../core/kernel/store.ts';
import { createInputHistory, type InputHistory, type InputHistoryOptions } from '../core/text/inputHistory.ts';
import { useDestroyOnUnmount } from './useDestroyOnUnmount.ts';

export interface UseInputHistoryOptions extends Omit<InputHistoryOptions<string>, 'read' | 'write' | 'speak'> {
  /** The field's value, when the app controls it. */
  value?: string;
  defaultValue?: string;
  /** Hears typing (`reason: 'input'`) and recalls (`reason: 'input-history'`); `details.cancel()` refuses one. */
  onValueChange?: (value: string, details: ChangeDetails) => void;
}

type FieldElement = HTMLInputElement | HTMLTextAreaElement;

export interface UseInputHistoryResult {
  value: string;
  /** Sets the value as typing does (`reason: 'input'`). */
  setValue(value: string, event?: Event): void;
  /** Call from the field's `onKeyDown`; returns whether the arrow brought back an entry. */
  onKeyDown(event: ReactKeyboardEvent<FieldElement>): boolean;
  /** Logs a sent value (the current one by default) and starts again from the newest. */
  push(value?: string): void;
  reset(): void;
  /** `value`, `onChange` and `onKeyDown` for a text field, spread first. */
  inputProps: {
    value: string;
    onChange: (event: ChangeEvent<FieldElement>) => void;
    onKeyDown: (event: ReactKeyboardEvent<FieldElement>) => void;
  };
  history: InputHistory<string>;
}

type ValueState = { value: string };

// Everything the hook keeps across renders, made once. Options are read fresh through it.
function createKit(initial: UseInputHistoryOptions) {
  let options = initial;
  const store = createStore<ValueState>({ value: initial.value ?? initial.defaultValue ?? '' });
  const controlled = () => options.value !== undefined;
  const read = () => options.value ?? store.get().value;
  const apply = (value: string, details: ChangeDetails) => {
    options.onValueChange?.(value, details);
    if (details.canceled) return false;
    if (!controlled()) store.set({ value });
    return true;
  };
  // A live view of the props: the core reads each option when it uses it, so every option may change after mount.
  const history = createInputHistory<string>({
    get entries() {
      return options.entries;
    },
    get atEdge() {
      return options.atEdge;
    },
    get keyOf() {
      return options.keyOf;
    },
    get isEmpty() {
      return options.isEmpty;
    },
    get recall() {
      return options.recall;
    },
    get limit() {
      return options.limit;
    },
    get dedupe() {
      return options.dedupe;
    },
    get persist() {
      return options.persist;
    },
    get announce() {
      return options.announce;
    },
    get messages() {
      return options.messages;
    },
    read,
    write: (value, details) => apply(value, details),
  });
  return {
    store,
    history,
    read,
    setOptions(next: UseInputHistoryOptions) {
      options = next;
    },
    setValue(value: string, event?: Event) {
      if (value === read()) return;
      apply(value, createDetails({ reason: 'input', event }));
    },
    destroy: () => history.destroy(),
  };
}

/**
 * A text field with input history and nothing else to wire: ArrowUp and ArrowDown bring back earlier entries, `push`
 * logs a sent one. Controlled (`value` + `onValueChange`) or uncontrolled (`defaultValue`). For a field that already
 * owns its value, call `createInputHistory` with its own `read` and `write` instead.
 */
export function useInputHistory(options: UseInputHistoryOptions = {}): UseInputHistoryResult {
  const [kit] = useState(() => createKit(options));
  useLayoutEffect(() => {
    kit.setOptions(options);
  });
  const stored = useSyncExternalStore(kit.store.subscribe, () => kit.store.get().value, () => kit.store.get().value);
  useDestroyOnUnmount(kit.destroy);
  const value = options.value ?? stored;

  const onKeyDown = (event: ReactKeyboardEvent<FieldElement>) => kit.history.keydown(event.nativeEvent);
  return {
    value,
    setValue: (next, event) => kit.setValue(next, event),
    onKeyDown,
    push: (sent) => kit.history.push(sent ?? kit.read()),
    reset: () => kit.history.reset(),
    inputProps: {
      value,
      onChange: (event) => kit.setValue(event.target.value, event.nativeEvent),
      onKeyDown: (event) => {
        onKeyDown(event);
      },
    },
    history: kit.history,
  };
}

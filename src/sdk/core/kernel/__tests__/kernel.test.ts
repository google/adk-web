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

// Pure kernel helpers, in the node project: store, changes, commits, dispatch, controller, undo, attrs, IME guard.
import { describe, expect, it, vi } from 'vitest';
import { checkedAttrs, css, idPart, openAttrs, presenceAttrs } from '../attrs.ts';
import { createChange, createCommit, dispatch, isDismissal, type ChangeContext, type ChangeDetails } from '../change.ts';
import { createController } from '../controller.ts';
import { isComposing } from '../events.ts';
import { messagesOf } from '../messages.ts';
import { createStore } from '../store.ts';
import { createUndoStack } from '../undoStack.ts';

describe('createStore', () => {
  it('merges patches, skips equal values and notifies with the previous state', () => {
    const store = createStore({ a: 1, b: 'x' });
    const heard = vi.fn();
    store.subscribe(heard);
    store.set({ a: 1 });
    expect(heard).not.toHaveBeenCalled();
    store.set((state) => ({ a: state.a + 1 }));
    expect(store.get()).toEqual({ a: 2, b: 'x' });
    expect(heard).toHaveBeenCalledWith({ a: 2, b: 'x' }, { a: 1, b: 'x' });
  });

  it('batches changes into one notification', () => {
    const store = createStore({ a: 1, b: 1 });
    const heard = vi.fn();
    store.subscribe(heard);
    store.batch(() => {
      store.set({ a: 2 });
      store.set({ b: 2 });
    });
    expect(heard).toHaveBeenCalledTimes(1);
    expect(heard).toHaveBeenCalledWith({ a: 2, b: 2 }, { a: 1, b: 1 });
  });
});

describe('createChange, createCommit, dispatch', () => {
  type Options = { value?: number; onValueChange?: (value: number, details: ChangeDetails) => void; onValueCommit?: (value: number) => void };
  const contextOf = (options: Options): ChangeContext<Options, { value: number }> & { store: ReturnType<typeof createStore<{ value: number }>> } => {
    const store = createStore({ value: options.value ?? 0 });
    return { store, options: () => options, isControlled: (key: string) => key === 'value' && options.value !== undefined };
  };

  it('calls the callback first, then writes an uncontrolled value', () => {
    const onValueChange = vi.fn();
    const context = contextOf({ onValueChange });
    const change = createChange(context);
    expect(change('value', 3, { reason: 'item-press' })).toBe(true);
    expect(onValueChange).toHaveBeenCalledWith(3, expect.objectContaining({ reason: 'item-press', source: 'programmatic', canceled: false }));
    expect(context.store.get().value).toBe(3);
    expect(change('value', 3, { reason: 'item-press' })).toBe(false);
  });

  it('refuses a canceled change and never writes a controlled one', () => {
    const canceling = contextOf({ onValueChange: (_value, details) => details.cancel() });
    expect(createChange(canceling)('value', 5, { reason: 'item-press' })).toBe(false);
    expect(canceling.store.get().value).toBe(0);

    const onValueChange = vi.fn();
    const controlled = contextOf({ value: 1, onValueChange });
    expect(createChange(controlled)('value', 2, { reason: 'item-press', source: 'agent' })).toBe(true);
    expect(onValueChange.mock.calls[0]?.[1].source).toBe('agent');
    expect(controlled.store.get().value).toBe(1);
  });

  it('reports a commit without writing, and dispatch tells whether an action was canceled', () => {
    const onValueCommit = vi.fn();
    const context = contextOf({ onValueCommit });
    createCommit(context)('value', 9, { reason: 'drag' });
    expect(onValueCommit).toHaveBeenCalledWith(9, expect.objectContaining({ reason: 'drag' }));
    expect(context.store.get().value).toBe(0);

    const cancel = { options: () => ({ onDelete: (_v: unknown, details: ChangeDetails) => details.cancel() }) };
    expect(dispatch(cancel, 'onDelete', 'readme', { reason: 'item-press' })).toBe(true);
    expect(dispatch({ options: () => ({}) }, 'onDelete', 'readme', { reason: 'item-press' })).toBe(false);
  });

  it('groups dismissal reasons', () => {
    expect(['escape-key', 'outside-press', 'focus-out', 'window-blur', 'swipe'].every(isDismissal)).toBe(true);
    expect(isDismissal('item-press')).toBe(false);
  });
});

describe('createController', () => {
  it('forwards to the attached methods and returns undefined while detached', () => {
    const controller = createController<{ open: (edge: string) => string }>();
    expect(controller.open('first')).toBeUndefined();
    const detach = controller.attach({ open: (edge) => `opened ${edge}` });
    expect(controller.attached).toBe(true);
    expect(controller.open('last')).toBe('opened last');
    detach();
    expect(controller.open('last')).toBeUndefined();
  });
});

describe('createUndoStack', () => {
  it('undoes, redoes and drops the redo branch on a new record', () => {
    const stack = createUndoStack('a');
    stack.record('b');
    stack.record('c');
    expect(stack.undo()).toBe('b');
    expect(stack.redo()).toBe('c');
    expect(stack.redo()).toBeUndefined();
    stack.undo();
    stack.record('d');
    expect(stack.canRedo()).toBe(false);
    expect(stack.undo()).toBe('b');
  });

  it('groups edits of one group inside the delay, and seal ends the group', () => {
    const stack = createUndoStack('', { groupDelay: 100 });
    stack.record('h', { group: 'typing', time: 0 });
    stack.record('he', { group: 'typing', time: 50 });
    stack.record('hey', { group: 'typing', time: 300 });
    expect(stack.undo()).toBe('he');
    stack.reset('x');
    stack.record('xy', { group: 'typing', time: 0 });
    stack.seal();
    stack.record('xyz', { group: 'typing', time: 10 });
    expect(stack.undo()).toBe('xy');
    stack.map((value) => value.toUpperCase());
    expect(stack.current()).toBe('XY');
  });

  it('keeps at most `limit` entries', () => {
    const stack = createUndoStack(0, { limit: 3 });
    [1, 2, 3, 4].forEach((n) => stack.record(n));
    expect(stack.undo()).toBe(3);
    expect(stack.undo()).toBe(2);
    expect(stack.undo()).toBeUndefined();
  });
});

describe('attrs', () => {
  it('writes open, presence and checked states', () => {
    expect(openAttrs(true)).toEqual({ 'data-state': 'open' });
    expect(openAttrs('closing')).toEqual({ 'data-state': 'closing' });
    expect(presenceAttrs('closing')).toEqual({ 'data-state': 'closing', inert: '', 'aria-hidden': 'true' });
    expect(presenceAttrs('open')).toEqual({ 'data-state': 'open', inert: undefined, 'aria-hidden': undefined });
    expect(checkedAttrs('mixed')).toEqual({ 'data-checked': 'mixed' });
  });

  it('escapes keys into distinct, selector-safe id parts', () => {
    const keys = ['a b', 'a_20_b', 'a%b', 'Ünïcode', 'plain-key'];
    const parts = keys.map(idPart);
    expect(new Set(parts).size).toBe(keys.length);
    expect(parts.every((part) => /^[A-Za-z0-9_-]+$/.test(part))).toBe(true);
    expect(idPart('plain-key')).toBe('plain-key');
  });

  it('drops empty declarations', () => {
    expect(css({ left: '4px', top: undefined, '--sdk-x': '', '--sdk-y': 2 })).toEqual({ left: '4px', '--sdk-y': 2 });
  });
});

describe('isComposing and messagesOf', () => {
  it('treats IME composition and key code 229 as composing, for DOM and React events', () => {
    expect(isComposing({ isComposing: true })).toBe(true);
    expect(isComposing({ keyCode: 229 })).toBe(true);
    expect(isComposing({ nativeEvent: { isComposing: true } })).toBe(true);
    expect(isComposing({ isComposing: false, keyCode: 40 })).toBe(false);
  });

  it('lays overrides over the copy defaults', () => {
    const defaults = { moved: (label: string) => `moved ${label}`, done: () => 'done' };
    const merged = messagesOf(defaults, { done: () => 'finished' });
    expect(merged.moved('a')).toBe('moved a');
    expect(merged.done()).toBe('finished');
  });
});

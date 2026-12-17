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

// createHistory, describeEntry and useHistory: a real listbox's selection, recorded app state, undo, redo, seek,
// undoSource and coalescing, driven with the testing kit's input helpers.
import React, { useEffect, useState } from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createChange } from '../../kernel/change.ts';
import { resetInputTracking } from '../../kernel/inputSource.ts';
import { createStore } from '../../kernel/store.ts';
import { withSource } from '../../observe/observe.ts';
import { useHistory, type UseHistoryResult } from '../../../react/useHistory.ts';
import { useListbox, type ListboxValue } from '../../../react/useListbox.ts';
import { pointer, press, type StepRunner } from '../../../testing/input.ts';
import { createHistory, describeEntry, type History, type HistoryEntry } from '../history.ts';

const run: StepRunner = async (step) => {
  await act(step);
};

const histories: History[] = [];
afterEach(() => {
  while (histories.length) histories.pop()?.destroy();
  cleanup();
  document.body.innerHTML = '';
  resetInputTracking();
});

const make = (options: Parameters<typeof createHistory>[0] = {}) => {
  const history = createHistory(options);
  histories.push(history);
  return history;
};

const REGIONS = ['iowa', 'tokyo', 'sydney'];
// Test fixture text, not product copy.
const T = { region: 'Region', undo: 'Undo', redo: 'Redo' };
const NAMES: Record<string, string> = { iowa: 'Iowa', tokyo: 'Tokyo', sydney: 'Sydney' };
const seen: { history: UseHistoryResult | null } = { history: null };

function Harness({ controlled = false, onValue }: { controlled?: boolean; onValue?: (value: ListboxValue) => void }) {
  const [value, setValue] = useState<ListboxValue>('iowa');
  const history = useHistory({ coalesce: false });
  const lb = useListbox(
    controlled
      ? {
          value,
          onValueChange: (next) => {
            setValue(next);
            onValue?.(next);
          },
        }
      : { defaultValue: 'iowa', onValueChange: (next) => onValue?.(next) },
  );
  useEffect(() => {
    seen.history = history;
  });
  return (
    <div>
      <span id="region-label">{T.region}</span>
      <div {...lb.listProps({ 'aria-labelledby': 'region-label' })} data-sdk-part="listbox">
        {REGIONS.map((key) => (
          <div key={key} {...lb.optionProps(key)} data-sdk-part="listbox-option">
            {NAMES[key]}
          </div>
        ))}
      </div>
      <output data-testid="value">{String(lb.value)}</output>
      <button type="button" onClick={(event) => history.undo(event)} disabled={!history.canUndo}>
        {T.undo}
      </button>
      <button type="button" onClick={(event) => history.redo(event)} disabled={!history.canRedo}>
        {T.redo}
      </button>
      <ol data-testid="log">
        {history.entries.map((entry, i) => (
          <li key={entry.id} data-applied={i < history.position}>
            {describeEntry(entry)}
          </li>
        ))}
      </ol>
    </div>
  );
}

const option = (container: HTMLElement, key: string) => container.querySelector(`[role="option"][id$="${key}"]`) as HTMLElement;
const button = (container: HTMLElement, name: string) => [...container.querySelectorAll('button')].find((b) => b.textContent === name) as HTMLButtonElement;
const shown = (container: HTMLElement) => container.querySelector('[data-testid="value"]')?.textContent;
const log = (container: HTMLElement) => [...container.querySelectorAll('[data-testid="log"] li')].map((li) => `${li.textContent}${li.getAttribute('data-applied') === 'true' ? '' : ' (undone)'}`);

describe('useHistory over a real listbox selection', () => {
  for (const controlled of [false, true]) {
    it(`records a press, undoes and redoes it through the listbox's own change (${controlled ? 'controlled' : 'uncontrolled'})`, async () => {
      const onValue = vi.fn();
      const { container } = render(<Harness controlled={controlled} onValue={onValue} />);
      await pointer(option(container, 'tokyo'), {}, run);
      expect(shown(container)).toBe('tokyo');
      expect(log(container)).toEqual(['You set Region to Tokyo']);

      await pointer(button(container, 'Undo'), {}, run);
      expect(shown(container)).toBe('iowa');
      expect(log(container)).toEqual(['You set Region to Tokyo (undone)']);
      // The owner heard the undo as a change with reason `history`, so a controlled app follows it.
      expect(onValue).toHaveBeenLastCalledWith('iowa');

      await pointer(button(container, 'Redo'), {}, run);
      expect(shown(container)).toBe('tokyo');
      expect(log(container)).toEqual(['You set Region to Tokyo']);
    });
  }

  it('a change made after an undo drops the undone entries; keyboard selection records its source', async () => {
    const { container } = render(<Harness />);
    await pointer(option(container, 'tokyo'), {}, run);
    await pointer(option(container, 'sydney'), {}, run);
    await pointer(button(container, 'Undo'), {}, run);
    expect(log(container)).toEqual(['You set Region to Tokyo', 'You set Region to Sydney (undone)']);
    act(() => option(container, 'tokyo').focus());
    await press(document, 'ArrowUp', run);
    await press(document, ' ', run);
    expect(shown(container)).toBe('iowa');
    expect(log(container)).toEqual(['You set Region to Tokyo', 'You set Region to Iowa']);
    expect(seen.history?.entries[1]?.source).toBe('keyboard');
  });

  it('Undo announces what it put back', async () => {
    const { container } = render(<Harness />);
    await pointer(option(container, 'sydney'), {}, run);
    await pointer(button(container, 'Undo'), {}, run);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 200));
    });
    const said = [...document.querySelectorAll('[data-sdk-announcer]')].map((region) => region.textContent).join(' ');
    expect(said).toContain('Undone: You set Region to Sydney');
  });
});

describe('createHistory', () => {
  const owner = (initial = 'a') => {
    const store = createStore({ value: initial });
    const change = createChange({ store, options: () => ({}) });
    return { store, change };
  };

  it('seek goes back to the start and forward again over several owners', () => {
    const a = owner('a');
    const b = owner('x');
    const history = make({ coalesce: false });
    a.change('value', 'b', { reason: 'item-press' });
    b.change('value', 'y', { reason: 'item-press' });
    a.change('value', 'c', { reason: 'item-press' });
    expect(history.entries()).toHaveLength(3);
    expect(history.seek(0)).toEqual([]);
    expect([a.store.get().value, b.store.get().value]).toEqual(['a', 'x']);
    expect(history.position()).toBe(0);
    history.seek(2);
    expect([a.store.get().value, b.store.get().value]).toEqual(['b', 'y']);
    history.seek(3);
    expect(a.store.get().value).toBe('c');
  });

  it('folds a run of changes on one control within the window, never item presses', () => {
    const a = owner('a');
    const history = make({ coalesce: 1000 });
    a.change('value', 'b', { reason: 'list-navigation' });
    a.change('value', 'c', { reason: 'list-navigation' });
    expect(history.entries()).toHaveLength(1);
    expect(history.entries()[0]).toMatchObject({ previous: 'a', value: 'c' });
    a.change('value', 'd', { reason: 'item-press' });
    a.change('value', 'e', { reason: 'item-press' });
    expect(history.entries()).toHaveLength(3);
    history.undo();
    history.undo();
    history.undo();
    expect(a.store.get().value).toBe('a');
  });

  it('undoSource("agent") reverts only what the agent did and keeps a person’s later change', () => {
    const a = owner('a');
    const b = owner('x');
    const history = make({ coalesce: false });
    withSource('agent', () => a.change('value', 'agent-a', { reason: 'imperative' }));
    b.change('value', 'person-b', { reason: 'item-press', source: 'mouse' });
    withSource('agent', () => b.change('value', 'agent-b', { reason: 'imperative' }));
    expect(history.undoSource('agent')).toEqual([]);
    expect([a.store.get().value, b.store.get().value]).toEqual(['a', 'person-b']);
    expect(history.entries().map((e) => !!e.reverted)).toEqual([true, false, true]);
    expect(describeEntry(history.entries()[0])).toBe('Agent set value to agent-a');
  });

  it('records app state through record(), restores it, and ignores the record its own restore causes', () => {
    let order = ['a', 'b', 'c'];
    const history = make();
    const setOrder = (next: string[]) => {
      const previous = order;
      order = next;
      history.record({ ref: 'steps', label: 'Steps', key: 'order', value: next, previous, valueText: next.join(', '), reason: 'drop', source: 'mouse' }, (value) => {
        setOrder(value as string[]);
      });
    };
    setOrder(['b', 'a', 'c']);
    expect(describeEntry(history.entries()[0])).toBe('You set Steps to b, a, c');
    history.undo();
    expect(order).toEqual(['a', 'b', 'c']);
    expect(history.entries()).toHaveLength(1);
    history.redo();
    expect(order).toEqual(['b', 'a', 'c']);
  });

  it('a canceled restore stays where it was and reports the entry', () => {
    const store = createStore({ value: 'a' });
    let refuse = false;
    const change = createChange({ store, options: () => ({ onValueChange: (_v: string, d: { cancel(): void }) => refuse && d.cancel() }) });
    const history = make();
    change('value', 'b', { reason: 'item-press' });
    refuse = true;
    const failed = history.undo();
    expect(failed.map((e: HistoryEntry) => e.value)).toEqual(['b']);
    expect(history.position()).toBe(1);
    expect(store.get().value).toBe('b');
  });

  it('never puts back a redacted value', () => {
    document.body.innerHTML = '<div data-agent-secret><div data-sdk-part="token"></div></div>';
    const store = createStore({ value: 'old' });
    const change = createChange({ store, options: () => ({}), element: () => document.querySelector('[data-sdk-part="token"]') as HTMLElement });
    const history = make();
    change('value', 'new', { reason: 'imperative' });
    expect(history.entries()[0]).toMatchObject({ redacted: true, value: '[redacted]' });
    expect(history.undo()).toHaveLength(1);
    expect(store.get().value).toBe('new');
  });

  it('records only the keys it is asked for and drops the oldest past the limit', () => {
    const store = createStore({ value: 0, open: false });
    const change = createChange({ store, options: () => ({}) });
    const history = make({ coalesce: false, limit: 2 });
    change('open', true, { reason: 'trigger-press' });
    expect(history.entries()).toHaveLength(0);
    change('value', 1, { reason: 'item-press' });
    change('value', 2, { reason: 'item-press' });
    change('value', 3, { reason: 'item-press' });
    expect(history.entries().map((e) => e.value)).toEqual([2, 3]);
    expect(history.position()).toBe(2);
  });

  it('stops recording after destroy', () => {
    const a = owner();
    const history = createHistory();
    history.destroy();
    a.change('value', 'b', { reason: 'item-press' });
    expect(history.entries()).toHaveLength(0);
  });
});

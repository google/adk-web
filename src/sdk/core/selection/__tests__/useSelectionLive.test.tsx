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

// "A hook reads its options at mount only" checked on useSelection.
// Each test renders the hook, renders it again with options changed, and drives it with the testing kit's keys.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useSelection, type UseSelectionOptions } from '../../../react/useSelection.ts';
import { press } from '../../../testing/input.ts';
import { ACC_TABLE_SELECTION } from '../selection.ts';

afterEach(cleanup);

const run = (step: () => Promise<void>) => act(step);

const Table: React.FC<Partial<UseSelectionOptions> & { rows: string[] }> = ({ rows, ...options }) => {
  const sel = useSelection({ ...ACC_TABLE_SELECTION, order: rows, ...options });
  const header = sel.headerCheckboxProps();
  return (
    <div tabIndex={-1} data-testid="table" onKeyDown={sel.onKeyDown}>
      <input type="checkbox" aria-label="all" checked={header.checked} disabled={header.disabled} onChange={(e) => header.onChange(e.target.checked)} />
      {rows.map((key) => {
        const box = sel.checkboxProps(key);
        return <input key={key} type="checkbox" aria-label={key} checked={box.checked} disabled={box.disabled} onChange={(e) => box.onChange(e.target.checked)} onClick={box.onClick} />;
      })}
      <output aria-label="count">{sel.count}</output>
    </div>
  );
};

const box = (name: string) => screen.getByLabelText(name) as HTMLInputElement;
const count = () => screen.getByLabelText('count').textContent;
const focusTable = () => act(async () => screen.getByTestId('table').focus());

describe('useSelection reads its options when it uses them (wave 3)', () => {
  it('multiple: turned on after mount, the header and Ctrl+A select every row', async () => {
    const view = render(<Table rows={['a', 'b', 'c']} multiple={false} />);
    expect(box('all').disabled).toBe(true);
    view.rerender(<Table rows={['a', 'b', 'c']} multiple />);
    expect(box('all').disabled).toBe(false);
    await focusTable();
    await press(document, 'Control+a', run);
    expect(count()).toBe('3');
  });

  it('order: rows that arrive after mount are what Ctrl+A and a Shift range reach', async () => {
    const view = render(<Table rows={['a']} multiple />);
    view.rerender(<Table rows={['a', 'b', 'c', 'd']} multiple />);
    fireEvent.click(box('a'));
    fireEvent.click(box('c'), { shiftKey: true });
    expect(['a', 'b', 'c', 'd'].map((key) => box(key).checked)).toEqual([true, true, true, false]);
    await focusTable();
    await press(document, 'Control+a', run);
    expect(count()).toBe('4');
  });

  it('disabled and selectable: given after mount, they refuse the next press', async () => {
    const view = render(<Table rows={['a', 'b']} multiple />);
    view.rerender(<Table rows={['a', 'b']} multiple selectable={(key) => key !== 'b'} />);
    expect(box('b').disabled).toBe(true);
    await focusTable();
    await press(document, 'Control+a', run);
    expect(count()).toBe('1');
    view.rerender(<Table rows={['a', 'b']} multiple disabled />);
    await focusTable();
    await press(document, 'Escape', run);
    expect(count()).toBe('1');
  });

  it('onValueChange and clearOnEscape: the newest ones rule', async () => {
    const first = vi.fn();
    const second = vi.fn();
    const view = render(<Table rows={['a', 'b']} multiple onValueChange={first} />);
    view.rerender(<Table rows={['a', 'b']} multiple onValueChange={second} clearOnEscape={false} />);
    fireEvent.click(box('a'));
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
    await focusTable();
    await press(document, 'Escape', run);
    expect(count()).toBe('1');
  });
});

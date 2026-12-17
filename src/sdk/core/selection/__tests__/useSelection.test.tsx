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

// useSelection in React (dom project): ACC's table selection expressed with createSelection.
import React, { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useSelection, type UseSelectionOptions } from '../../../react/useSelection.ts';
import { ACC_TABLE_SELECTION, type SelectionValue } from '../selection.ts';

afterEach(cleanup);

const ROWS = ['a', 'b', 'c', 'd', 'e'];

const Table: React.FC<Partial<UseSelectionOptions> & { rows?: string[] }> = ({ rows = ROWS, ...options }) => {
  const sel = useSelection({ ...ACC_TABLE_SELECTION, order: rows, ...options });
  const header = sel.headerCheckboxProps();
  return (
    <div onKeyDown={sel.onKeyDown}>
      <input
        type="checkbox"
        aria-label="all"
        checked={header.checked}
        disabled={header.disabled}
        ref={(el) => {
          if (el) el.indeterminate = header.indeterminate;
        }}
        onChange={(e) => header.onChange(e.target.checked)}
      />
      {rows.map((key) => {
        const box = sel.checkboxProps(key);
        return <input key={key} id={`box-${key}`} type="checkbox" aria-label={key} checked={box.checked} disabled={box.disabled} onChange={(e) => box.onChange(e.target.checked)} onClick={box.onClick} />;
      })}
      <output aria-label="count">{sel.count}</output>
      {sel.count > 0 ? (
        <button type="button" onClick={(e) => sel.clear(e, (key) => document.getElementById(`box-${key}`))}>
          clear
        </button>
      ) : null}
    </div>
  );
};

const box = (name: string) => screen.getByLabelText(name) as HTMLInputElement;
const count = () => screen.getByLabelText('count').textContent;

describe('useSelection', () => {
  it('row checkboxes toggle, Shift+click selects the range from the last box, and the header goes mixed then all', () => {
    render(<Table />);
    fireEvent.click(box('b'));
    expect(box('b').checked).toBe(true);
    expect(box('all').indeterminate).toBe(true);
    fireEvent.click(box('d'), { shiftKey: true });
    expect(['a', 'b', 'c', 'd', 'e'].map((k) => box(k).checked)).toEqual([false, true, true, true, false]);
    fireEvent.click(box('all'));
    expect(count()).toBe('5');
    expect(box('all').checked).toBe(true);
    fireEvent.click(box('all'));
    expect(count()).toBe('0');
  });

  it('a locked row is disabled and the header skips it', () => {
    render(<Table selectable={(key) => key !== 'c'} />);
    expect(box('c').disabled).toBe(true);
    fireEvent.click(box('all'));
    expect(count()).toBe('4');
    expect(box('all').checked).toBe(true);
  });

  it('Escape on the wrapper clears and reads the change out; Escape with nothing picked is left alone', async () => {
    render(<Table />);
    fireEvent.click(box('a'));
    fireEvent.click(box('b'));
    await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
    expect(document.querySelector('[data-sdk-announcer="polite"]')?.textContent).toBe('2 selected');
    const esc = fireEvent.keyDown(box('b'), { key: 'Escape' });
    expect(esc).toBe(false); // prevented
    expect(count()).toBe('0');
    await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
    expect(document.querySelector('[data-sdk-announcer="polite"]')?.textContent).toBe('Selection cleared');
    expect(fireEvent.keyDown(box('b'), { key: 'Escape' })).toBe(true);
  });

  it('Ctrl+A selects every row shown, and again clears them', () => {
    render(<Table />);
    fireEvent.keyDown(box('a'), { key: 'a', ctrlKey: true });
    expect(count()).toBe('5');
    fireEvent.keyDown(box('a'), { key: 'a', metaKey: true });
    expect(count()).toBe('0');
  });

  it('a clear pressed from the keys hands focus to the first box that was checked, on the next frame; a mouse press does not', async () => {
    render(<Table />);
    fireEvent.click(box('d'));
    fireEvent.click(box('b'));
    const clear = screen.getByText('clear');
    clear.focus();
    fireEvent.keyDown(clear, { key: 'Enter' });
    fireEvent.click(clear, { detail: 0 });
    await act(async () => new Promise((resolve) => requestAnimationFrame(() => resolve(undefined))));
    expect(document.activeElement).toBe(box('b'));

    fireEvent.click(box('c'));
    const again = screen.getByText('clear');
    again.focus();
    fireEvent.pointerDown(again, { pointerType: 'mouse' });
    fireEvent.click(again, { detail: 1 });
    await act(async () => new Promise((resolve) => requestAnimationFrame(() => resolve(undefined))));
    expect(document.activeElement).not.toBe(box('c'));
  });

  it('controlled: the owner holds the value and sees each request with its reason', () => {
    const seen: string[] = [];
    const Owner = () => {
      const [value, setValue] = useState<SelectionValue>(['a']);
      return (
        <Table
          value={value}
          onValueChange={(next, details) => {
            seen.push(details.reason);
            if (!(next as string[]).includes('e')) setValue(next);
          }}
        />
      );
    };
    render(<Owner />);
    expect(box('a').checked).toBe(true);
    fireEvent.click(box('c'));
    expect(box('c').checked).toBe(true);
    fireEvent.click(box('e')); // the owner refuses
    expect(box('e').checked).toBe(false);
    expect(seen).toEqual(['item-press', 'item-press']);
  });

  it('filtered rows: picks the filter hides stay picked, and the header works over the rows shown', () => {
    const Filtered = () => {
      const [rows, setRows] = useState(ROWS);
      return (
        <>
          <button type="button" onClick={() => setRows(['a', 'b'])}>
            filter
          </button>
          <Table rows={rows} />
        </>
      );
    };
    render(<Filtered />);
    fireEvent.click(box('e'));
    fireEvent.click(screen.getByText('filter'));
    fireEvent.click(box('all'));
    expect(count()).toBe('3');
  });

  it('disabled refuses changes while a bulk action runs', () => {
    render(<Table disabled />);
    fireEvent.click(box('a'));
    expect(count()).toBe('0');
    expect(box('a').disabled).toBe(true);
  });

  it('cleanup: unmount cancels a pending focus frame', async () => {
    const cancel = vi.spyOn(window, 'cancelAnimationFrame');
    const { unmount } = render(<Table />);
    fireEvent.click(box('a'));
    const clear = screen.getByText('clear');
    clear.focus();
    fireEvent.keyDown(clear, { key: 'Enter' });
    fireEvent.click(clear, { detail: 0 });
    unmount();
    await act(async () => Promise.resolve());
    expect(cancel).toHaveBeenCalled();
    cancel.mockRestore();
  });
});

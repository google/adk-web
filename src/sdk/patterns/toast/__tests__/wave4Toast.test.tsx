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

// The toast, one test each:
// - The remove and Undo recipe never drops keyboard focus to the page body. After Remove, focus
//   goes to the row that took the removed row's place (else the row before, else the empty state's action); after
//   Undo, to the row that came back.
// - A toast that replaces one under a resting pointer keeps the pointer pause; a second host that
//   takes over announces nothing again.
import React, { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { ToastHost } from '../Toast.tsx';
import { createToaster, type Toaster } from '../toastStore.ts';
import { focusAfterRemoval, removeForUndo } from '../removeForUndo.ts';
import { hover, press, settle } from '../../../testing/input.ts';
import { resetInputTracking } from '../../../core/kernel/index.ts';

const run = (step: () => Promise<void>) => act(step);

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  resetInputTracking();
});

// Test fixtures, not product copy.
const T = { removed: 'Removed', undo: 'Undo', remove: 'Remove', empty: 'Add an agent', saved: 'Saved', other: 'Copied' };
const AGENTS = ['Invoice triage', 'Billing assistant', 'Support router'];

/** The docs recipe (`patterns-toast.md`, "Example"), as an agent copies it. */
const Recipe: React.FC<{ toaster: Toaster; initial?: string[] }> = ({ toaster, initial = AGENTS }) => {
  const [rows, setRows] = useState(initial);
  const removeId = (name: string) => `remove-${name.replace(/\s+/g, '-')}`;
  const remove = (name: string) => {
    const removal = removeForUndo(rows, (row) => row, name);
    if (!removal) return;
    setRows(removal.items);
    focusAfterRemoval(() => document.getElementById(removal.neighbor === null ? 'empty-action' : removeId(removal.neighbor)));
    toaster.show(`${T.removed} ${name}`, {
      action: {
        label: T.undo,
        onClick: () => {
          setRows((now) => removal.restore(now));
          focusAfterRemoval(() => document.getElementById(removeId(name)));
        },
      },
    });
  };
  return (
    <>
      {rows.length ? (
        <ul>
          {rows.map((name) => (
            <li key={name}>
              {name}
              <button type="button" id={removeId(name)} onClick={() => remove(name)}>
                {T.remove}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <button type="button" id="empty-action">
          {T.empty}
        </button>
      )}
      <ToastHost toaster={toaster} />
    </>
  );
};

const focusedId = () => (document.activeElement === document.body ? 'BODY' : (document.activeElement as HTMLElement | null)?.id);

describe('wave3-patterns P3-10: the remove and Undo recipe keeps keyboard focus', () => {
  it('after Remove, focus is on the row that took its place; after F6 and Undo, on the row that came back', async () => {
    const toaster = createToaster();
    render(<Recipe toaster={toaster} />);
    await act(async () => document.getElementById('remove-Billing-assistant')!.focus());
    await press(document, 'Enter', run);
    expect(focusedId()).toBe('remove-Support-router');
    await press(document, 'F6', run);
    expect(document.activeElement?.textContent).toBe(T.undo);
    await press(document, 'Enter', run);
    await settle(run);
    expect(focusedId()).toBe('remove-Billing-assistant');
  });

  it('the last row removed: focus goes to the row before; the only row removed: to the empty state action', async () => {
    const toaster = createToaster();
    render(<Recipe toaster={toaster} initial={['Invoice triage', 'Support router']} />);
    await act(async () => document.getElementById('remove-Support-router')!.focus());
    await press(document, 'Enter', run);
    expect(focusedId()).toBe('remove-Invoice-triage');
    await press(document, 'Enter', run);
    expect(focusedId()).toBe('empty-action');
  });

  it('removeForUndo names the neighbor: the item now at the index, else the one before, else null', () => {
    const key = (s: string) => s;
    expect(removeForUndo(['a', 'b', 'c'], key, 'b')?.neighbor).toBe('c');
    expect(removeForUndo(['a', 'b', 'c'], key, 'c')?.neighbor).toBe('b');
    expect(removeForUndo(['a'], key, 'a')?.neighbor).toBeNull();
  });
});

describe('wave3-xfamily XH-11: the toast timer and announcements across a hand-off', () => {
  it('a toast that replaces one under a resting pointer keeps the countdown paused', async () => {
    const toaster = createToaster();
    render(<ToastHost toaster={toaster} />);
    act(() => void toaster.show(T.saved));
    await settle(run);
    await hover(document.querySelector('[data-sdk-pattern="toast"]')!, {}, run);
    expect(toaster.paused()).toBe(true);
    act(() => void toaster.show(T.other));
    await settle(run);
    expect(toaster.paused()).toBe(true);
  });

  it('a second host that takes over the toast on screen does not announce it again', async () => {
    const toaster = createToaster();
    const First: React.FC<{ on: boolean }> = ({ on }) => (on ? <ToastHost toaster={toaster} /> : null);
    const view = render(
      <>
        <First on />
        <ToastHost toaster={toaster} />
      </>,
    );
    const written: string[] = [];
    const observer = new MutationObserver((records) => {
      for (const record of records)
        for (const node of record.addedNodes) if (node instanceof HTMLElement && node.closest('[data-sdk-announcer="polite"]')) written.push(node.textContent ?? '');
    });
    observer.observe(document.body, { childList: true, subtree: true });
    act(() => void toaster.show(T.saved));
    await settle(run);
    view.rerender(
      <>
        <First on={false} />
        <ToastHost toaster={toaster} />
      </>,
    );
    await settle(run);
    observer.disconnect();
    expect(written.filter((text) => text.includes(T.saved))).toHaveLength(1);
  });
});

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

// Focus after a removal confirmed in a dialog.
// - More, Delete, confirm with no caller code: the opener left with its row, so focus goes to the control that now
//   stands where it was (the next row's More), never to the page.
// - `focusAfterRemoval` called in `onConfirm`, before the dialog's own focus return: the dialog's return is not the
//   person moving focus, so the named control takes focus, with no timer in the caller. Both orders are covered.
import React, { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { press, settle } from '../../../sdk/testing/input.ts';
import { resetInputTracking } from '../../../sdk/core/kernel/index.ts';
import { Table, actionsColumn } from '../../../sdk/patterns/table/Table.tsx';
import { focusAfterRemoval, removeForUndo } from '../../../sdk/patterns/toast/removeForUndo.ts';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { Button } from '../../foundation/Button.tsx';
import { DeleteConfirmDialog } from '../dialogs/DeleteConfirmDialog.tsx';
import { Dialog } from '../Dialog.tsx';

const run = (step: () => Promise<void>) => act(step);
const wait = (ms: number) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));
const focused = () => {
  const el = document.activeElement as HTMLElement | null;
  if (!el || el === document.body) return 'BODY';
  return el.getAttribute('aria-label') ?? el.id ?? el.textContent ?? el.tagName;
};

afterEach(async () => {
  cleanup();
  await wait(20);
  document.body.innerHTML = '';
  document.documentElement.removeAttribute('style');
  resetInputTracking();
});

// Test fixtures, not product copy.
const T = { title: 'Agents', agent: 'Agent', open: 'Open', remove: 'Delete', archive: 'Archive', add: 'Add agent', keys: 'Keys', done: 'Done', empty: 'Add a key' };
const NAMES = ['alpha', 'beta', 'gamma'];
const moreOf = (name: string) => `More for ${name}`;

type Focus = 'none' | 'neighbor' | 'add' | 'neighbor-later';

/** A table with a More per row and a delete confirmation; `focus` says what the caller does after the removal. */
const Agents: React.FC<{ focus: Focus }> = ({ focus }) => {
  const [names, setNames] = useState(NAMES);
  const [pending, setPending] = useState<string | null>(null);
  const confirm = () => {
    const removal = pending ? removeForUndo(names, (n) => n, pending) : null;
    if (!removal) return;
    setNames(removal.items);
    const find = () =>
      focus === 'add' ? document.getElementById('add') : removal.neighbor ? document.querySelector<HTMLElement>(`[aria-label="${moreOf(removal.neighbor)}"]`) : null;
    if (focus === 'neighbor' || focus === 'add') focusAfterRemoval(find);
    // The other order: called after the dialog gave focus back.
    if (focus === 'neighbor-later') setTimeout(() => focusAfterRemoval(find), 0);
  };
  return (
    <>
      <Button id="add" variant="on-surface" size="ui-small">
        {T.add}
      </Button>
      <Table
        id="o5-agents"
        title={T.title}
        count={names.length}
        columns={[
          { key: 'agent', label: T.agent, value: (n: string) => n, cell: (n: string) => n },
          actionsColumn<string>({
            id: 'o5-agents',
            rowKey: (n) => n,
            actions: () => [],
            more: (n) => [
              { id: 'open', label: T.open, onSelect: () => undefined },
              { id: 'delete', label: T.remove, onSelect: () => setPending(n) },
            ],
            moreLabel: moreOf,
          }),
        ]}
        rows={names}
        rowKey={(n) => n}
      />
      <DeleteConfirmDialog open={pending !== null} onClose={() => setPending(null)} onConfirm={confirm} />
    </>
  );
};

/** More on beta, Delete, Tab to the confirm, Enter: the keyboard path a person takes. */
async function deleteBetaByKeyboard() {
  const more = document.querySelector<HTMLElement>(`[aria-label="${moreOf('beta')}"]`)!;
  expect(more).not.toBeNull();
  await act(async () => more.focus());
  await press(document, 'Enter', run);
  await settle(run);
  await press(document, 'ArrowDown', run);
  await press(document, 'Enter', run);
  await settle(run);
  expect(document.querySelector('[role="alertdialog"]')).not.toBeNull();
  await press(document, 'Tab', run);
  expect(document.activeElement?.textContent).toBe(T.remove);
  await press(document, 'Enter', run);
  await settle(run);
  await wait(400);
  await settle(run);
  expect(document.querySelector(`[aria-label="${moreOf('beta')}"]`)).toBeNull();
}

/** A selection bar's Archive opens the confirm and stays on screen: the dialog gives focus back to it. */
const Bulk: React.FC<{ later: boolean }> = ({ later }) => {
  const [names, setNames] = useState(NAMES);
  const [open, setOpen] = useState(false);
  const confirm = () => {
    const removal = removeForUndo(names, (n) => n, 'alpha');
    if (!removal) return;
    setNames(removal.items);
    const find = () => document.getElementById(`box-${removal.neighbor}`);
    if (later) setTimeout(() => focusAfterRemoval(find), 0);
    else focusAfterRemoval(find);
  };
  return (
    <>
      <ul>
        {names.map((n) => (
          <li key={n}>
            <input id={`box-${n}`} type="checkbox" aria-label={n} />
          </li>
        ))}
      </ul>
      <Button id="archive" variant="on-surface" size="ui-small" onClick={() => setOpen(true)}>
        {T.archive}
      </Button>
      <DeleteConfirmDialog open={open} onClose={() => setOpen(false)} onConfirm={confirm} />
    </>
  );
};

async function archiveByKeyboard() {
  const archive = document.getElementById('archive')!;
  await act(async () => archive.focus());
  await press(document, 'Enter', run);
  await settle(run);
  expect(document.querySelector('[role="alertdialog"]')).not.toBeNull();
  await press(document, 'Tab', run);
  await press(document, 'Enter', run);
  await settle(run);
  await wait(400);
  await settle(run);
  expect(document.getElementById('box-alpha')).toBeNull();
}

describe('V4G-13: focus after a removal confirmed in a dialog', () => {
  it('with no caller code, focus goes to the More of the row that took the removed row\'s place, not the page', async () => {
    render(<ThemeProvider><Agents focus="none" /></ThemeProvider>);
    await deleteBetaByKeyboard();
    expect(focused()).toBe(moreOf('gamma'));
  });

  it('focusAfterRemoval in onConfirm (before the dialog returns focus) moves focus to the control it names', async () => {
    render(<ThemeProvider><Agents focus="add" /></ThemeProvider>);
    await deleteBetaByKeyboard();
    expect(focused()).toBe('add');
  });

  it('focusAfterRemoval in onConfirm naming the neighbor: focus on the neighbor\'s More', async () => {
    render(<ThemeProvider><Agents focus="neighbor" /></ThemeProvider>);
    await deleteBetaByKeyboard();
    expect(focused()).toBe(moreOf('gamma'));
  });

  it('focusAfterRemoval after the dialog returned focus (the other order) still moves it', async () => {
    render(<ThemeProvider><Agents focus="neighbor-later" /></ThemeProvider>);
    await deleteBetaByKeyboard();
    expect(focused()).toBe(moreOf('gamma'));
  });

  it('an opener that stays on screen: focusAfterRemoval in onConfirm does not read the dialog\'s return as the person\'s move', async () => {
    render(<ThemeProvider><Bulk later={false} /></ThemeProvider>);
    await archiveByKeyboard();
    expect(focused()).toBe('beta');
  });

  it('an opener that stays on screen, the other order: called after the return, it moves focus too', async () => {
    render(<ThemeProvider><Bulk later /></ThemeProvider>);
    await archiveByKeyboard();
    expect(focused()).toBe('beta');
  });
});

/** A list of rows with a Delete each, inside a dialog: the confirm opens over that dialog. */
const KeysDialog: React.FC<{ call: boolean }> = ({ call }) => {
  const [names, setNames] = useState(NAMES);
  const [pending, setPending] = useState<string | null>(null);
  const deleteOf = (n: string) => document.getElementById(`del-${n}`);
  const confirm = () => {
    const removal = pending ? removeForUndo(names, (n) => n, pending) : null;
    if (!removal) return;
    setNames(removal.items);
    if (call) focusAfterRemoval(() => (removal.neighbor ? deleteOf(removal.neighbor) : null));
  };
  return (
    <>
      <Dialog open onClose={() => undefined} title={T.keys} actions={<Button variant="on-surface" size="ui-small">{T.done}</Button>}>
        <ul>
          {names.map((n) => (
            <li key={n}>
              {n}
              <Button id={`del-${n}`} variant="on-surface" size="ui-small" onClick={() => setPending(n)}>
                {T.remove}
              </Button>
            </li>
          ))}
        </ul>
      </Dialog>
      <DeleteConfirmDialog open={pending !== null} onClose={() => setPending(null)} onConfirm={confirm} />
    </>
  );
};

/** One row left; when it goes, the list shows its empty state action in its place. */
const LastRow: React.FC = () => {
  const [names, setNames] = useState(['alpha']);
  const [pending, setPending] = useState<string | null>(null);
  return (
    <>
      <Button id="far" variant="on-surface" size="ui-small">
        {T.add}
      </Button>
      <section id="keys">
        {names.length ? (
          <ul>
            {names.map((n) => (
              <li key={n}>
                <Button id={`del-${n}`} variant="on-surface" size="ui-small" onClick={() => setPending(n)}>
                  {T.remove}
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <Button id="empty-action" variant="on-surface" size="ui-small">
            {T.empty}
          </Button>
        )}
      </section>
      <DeleteConfirmDialog open={pending !== null} onClose={() => setPending(null)} onConfirm={() => setNames([])} />
    </>
  );
};

async function confirmFrom(id: string) {
  await act(async () => document.getElementById(id)!.focus());
  await press(document, 'Enter', run);
  await settle(run);
  expect(document.querySelector('[role="alertdialog"]')).not.toBeNull();
  await press(document, 'Tab', run);
  await press(document, 'Enter', run);
  await settle(run);
  await wait(400);
  await settle(run);
  expect(document.querySelector('[role="alertdialog"]')).toBeNull();
  expect(document.getElementById(id)).toBeNull();
}

describe('V4G-13 edges', () => {
  it('the last row went: focus goes to the list region (its empty state action), never the page', async () => {
    render(<ThemeProvider><LastRow /></ThemeProvider>);
    await confirmFrom('del-alpha');
    expect(focused()).toBe('empty-action');
  });

  it('a confirm over a dialog, no caller code: focus on the neighbor row inside that dialog, not its panel', async () => {
    render(<ThemeProvider><KeysDialog call={false} /></ThemeProvider>);
    await settle(run);
    await confirmFrom('del-beta');
    expect(focused()).toBe('del-gamma');
  });

  it('a confirm over a dialog, focusAfterRemoval in onConfirm: the return into the dialog under it is not a new dialog', async () => {
    render(<ThemeProvider><KeysDialog call /></ThemeProvider>);
    await settle(run);
    await confirmFrom('del-beta');
    expect(focused()).toBe('del-gamma');
  });
});

describe('focusAfterRemoval waits for a target drawn later', () => {
  // An Undo puts the item back, and its control draws some frames later (a view's added section mounts its body first).
  it('focuses a target that appears 120ms after the call', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    focusAfterRemoval(() => document.getElementById('late-target'));
    await wait(120);
    const late = document.createElement('button');
    late.id = 'late-target';
    host.appendChild(late);
    await wait(120);
    expect(focused()).toBe('late-target');
  });

  it('leaves focus alone when the person moved it while it waited', async () => {
    const own = document.createElement('button');
    own.id = 'own-choice';
    document.body.appendChild(own);
    focusAfterRemoval(() => document.getElementById('late-target-2'));
    await wait(60);
    act(() => own.focus());
    const late = document.createElement('button');
    late.id = 'late-target-2';
    document.body.appendChild(late);
    await wait(120);
    expect(focused()).toBe('own-choice');
  });
});

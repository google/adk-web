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

// A table with `onOpen` opens the row only for a press on the row itself. A press
// on or inside a control in a cell (a hover card trigger, a button, a link), or inside a popup that a cell opened (a
// React click crosses the portal), never opens it. Kept: a press on plain cell text, Enter on the row, the row's More.
import React from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { hover, pointer, press, settle } from '../../../testing/input.ts';
import { resetInputTracking } from '../../../core/kernel/index.ts';
import { HoverCard } from '../../hover-card/HoverCard.tsx';
import { Table, actionsColumn } from '../Table.tsx';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';

const run = (step: () => Promise<void>) => act(step);

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  resetInputTracking();
});

// Test fixtures, not product copy.
const T = { label: 'Agents', owner: 'Owner', name: 'Name', profile: 'Profile', bio: 'Owns routing.', ping: 'Ping', docs: 'Docs', more: 'More for alpha', rename: 'Rename', note: 'routing' };
type Row = { id: string; owner: string };

function Agents({ opened, renamed }: { opened: string[]; renamed?: string[] }) {
  return (
    <ThemeProvider>
      <Table<Row>
        id="t-press"
        label={T.label}
        rows={[{ id: 'alpha', owner: 'Ada' }]}
        rowKey={(r) => r.id}
        rowLabel={(r) => r.id}
        onOpen={(r) => opened.push(r.id)}
        columns={[
          { key: 'name', label: T.name, cell: (r) => <span>{r.id}</span> },
          {
            key: 'owner',
            label: T.owner,
            cell: (r) => (
              <span>
                <HoverCard
                  title={r.owner}
                  actions={[{ label: T.profile, href: '#ada' }]}
                  trigger={(props) => (
                    <button type="button" {...props}>
                      {r.owner}
                    </button>
                  )}
                >
                  {T.bio}
                </HoverCard>{' '}
                <button type="button">{T.ping}</button>{' '}
                <a href="#docs">{T.docs}</a> <em>{T.note}</em>
              </span>
            ),
          },
          actionsColumn<Row>({
            id: 't-press',
            rowKey: (r) => r.id,
            actions: () => [],
            more: (r) => [{ id: 'rename', label: T.rename, onSelect: () => renamed?.push(r.id) }],
            moreLabel: () => T.more,
          }),
        ]}
      />
    </ThemeProvider>
  );
}

const noNavigation = (el: Element) => el.addEventListener('click', (e) => e.preventDefault());

describe('XK-01: a press opens the row only on the row itself', () => {
  it('a hover card trigger and a link in its card do not open the row', async () => {
    const opened: string[] = [];
    render(<Agents opened={opened} />);
    const trigger = screen.getByRole('button', { name: 'Ada' });
    await hover(trigger, {}, run);
    await settle(run);
    const link = screen.getByRole('link', { name: T.profile });
    noNavigation(link);
    await pointer(link, {}, run);
    await pointer(trigger, {}, run);
    expect(opened).toEqual([]);
  });

  it('a button or a link in a cell does not open the row, by pointer or by Enter', async () => {
    const opened: string[] = [];
    render(<Agents opened={opened} />);
    const ping = screen.getByRole('button', { name: T.ping });
    const docs = screen.getByRole('link', { name: T.docs });
    noNavigation(docs);
    await pointer(ping, {}, run);
    await pointer(docs, {}, run);
    ping.focus();
    await press(document, 'Enter', run);
    // Enter on a button presses it: the browser sends it a click.
    await act(async () => void ping.click());
    expect(opened).toEqual([]);
  });

  it('keeps: a press on plain cell text and Enter on the row open it; the row More and its item do not', async () => {
    const opened: string[] = [];
    const renamed: string[] = [];
    render(<Agents opened={opened} renamed={renamed} />);
    await pointer(screen.getByText('alpha'), {}, run);
    await pointer(screen.getByText(T.note), {}, run);
    expect(opened).toEqual(['alpha', 'alpha']);
    const row = document.getElementById('t-press-row-alpha')!;
    row.focus();
    await press(document, 'Enter', run);
    expect(opened).toEqual(['alpha', 'alpha', 'alpha']);
    await pointer(screen.getByRole('button', { name: T.more }), {}, run);
    await pointer(await screen.findByRole('menuitem', { name: T.rename }), {}, run);
    expect(renamed).toEqual(['alpha']);
    expect(opened).toEqual(['alpha', 'alpha', 'alpha']);
  });
});

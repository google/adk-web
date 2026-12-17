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

// Guards the table keys (`../tableGrid.ts`, wired by `ScrollX`): every kit table keeps the Tab order it has without the
// kit (every link, button, checkbox, menu button, row target and header control a Tab stop, the role `table`), and the
// row keys are an addition. From a control in a body row, ArrowDown and ArrowUp reach the matching control of the next
// and the previous row, Home and End the first and the last row, Page Down and Page Up a page. Fields, modifiers,
// composition, menu buttons and a cell's own handlers keep their keys. Also covered: inert rows, header reach,
// hidden controls, Control+Page keys and a cell that stops keys.
import React from 'react';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { press, settle } from '../../../../sdk/testing/input.ts';
import { tabbables } from '../../../../sdk/core/kernel/dom.ts';
import { ScrollX } from '../ScrollX.tsx';
import { TABLE_GRID_ON } from '../tableGrid.ts';

const run = (step: () => Promise<void>) => act(step);
const key = (combo: string) => press(document, combo, run);
const active = () => document.activeElement as HTMLElement;
const focus = (id: string) => act(() => document.getElementById(id)!.focus());
const ids = (els: HTMLElement[]) => els.map((el) => el.id);

/** Test labels (not product copy). */
const L = { name: 'Name', links: 'Links', actions: 'Actions', note: 'Note', copy: 'Copy', mail: 'Mail', more: 'More', select: 'Select', find: 'Find', none: 'no control here' };

const NAMES = ['alpha', 'bravo', 'charlie', 'delta', 'echo', 'foxtrot', 'golf', 'hotel', 'india', 'juliet', 'kilo', 'lima'];

/**
 * A table whose rows open something (the Home agents table's shape): a sort button and a resize edge in the head, then
 * per row a row target, a checkbox, a link, two buttons, a menu button and a plain cell. `bare` drops the row target.
 */
const RowTable: React.FC<{ onOpen?: (name: string) => void; show?: boolean; grid?: boolean; names?: string[]; stopAll?: boolean }> = ({
  onOpen = () => {},
  show = true,
  grid = true,
  names = NAMES,
  stopAll = false,
}) =>
  show ? (
    <ScrollX grid={grid}>
      <table id="t" aria-label={L.name}>
        <thead>
          <tr>
            <th>
              <button type="button" id="sort-name">
                {L.name}
              </button>
              <div role="separator" aria-orientation="vertical" aria-valuenow={120} tabIndex={0} id="edge-name" />
            </th>
            <th>{L.select}</th>
            <th>{L.links}</th>
            <th>{L.actions}</th>
            <th>{L.more}</th>
            <th>{L.note}</th>
          </tr>
        </thead>
        <tbody>
          {names.map((name) => (
            <tr
              key={name}
              id={`row-${name}`}
              tabIndex={0}
              onClick={() => onOpen(name)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && e.target === e.currentTarget) onOpen(name);
              }}
            >
              <td>{name}</td>
              <td
                onKeyDown={(e) => {
                  // The right shape: the checkbox stops Enter and Space only.
                  if (stopAll || e.key === 'Enter' || e.key === ' ') e.stopPropagation();
                }}
              >
                <input type="checkbox" id={`check-${name}`} aria-label={L.select} />
              </td>
              <td>
                <a id={`link-${name}`} href={`#/${name}`}>
                  open
                </a>
              </td>
              <td id={`actions-${name}`}>
                <button type="button" id={`copy-${name}`} aria-label={L.copy}>
                  c
                </button>
                <button type="button" id={`mail-${name}`} aria-label={L.mail}>
                  m
                </button>
              </td>
              <td>
                <button type="button" id={`more-${name}`} aria-haspopup="menu" aria-expanded="false" aria-label={L.more}>
                  ⋮
                </button>
              </td>
              <td id={`note-${name}`}>quiet</td>
            </tr>
          ))}
        </tbody>
      </table>
    </ScrollX>
  ) : null;

/**
 * Cells with popup triggers: a hover-card trigger (`aria-haspopup="dialog"`, the fleet
 * Status and Owner cells), a menu button that opens on ArrowDown, a value picker's trigger, and an open popup trigger.
 */
const PopupTable: React.FC = () => (
  <ScrollX>
    <table id="p" aria-label={L.name}>
      <thead>
        <tr>
          <th>{L.name}</th>
          <th>{L.note}</th>
          <th>{L.more}</th>
          <th>{L.find}</th>
          <th>{L.actions}</th>
        </tr>
      </thead>
      <tbody>
        {NAMES.slice(0, 3).map((name) => (
          <tr key={name}>
            <td>
              <button type="button" id={`status-${name}`} aria-haspopup="dialog" aria-expanded="false">
                {name}
              </button>
            </td>
            <td>
              <button type="button" id={`owner-${name}`} aria-haspopup="dialog">
                {L.note}
              </button>
            </td>
            <td>
              <button
                type="button"
                id={`menu-${name}`}
                aria-haspopup="menu"
                aria-expanded="false"
                aria-label={L.more}
                onKeyDown={(e) => {
                  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
                  e.preventDefault();
                  e.currentTarget.setAttribute('data-opened', e.key);
                }}
              >
                m
              </button>
            </td>
            <td>
              <button type="button" id={`pick-${name}`} aria-haspopup="listbox" aria-expanded="false" aria-label={L.find}>
                p
              </button>
            </td>
            <td>
              <button type="button" id={`open-${name}`} aria-haspopup="menu" aria-expanded="true" aria-label={L.actions}>
                o
              </button>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  </ScrollX>
);

/** A table drawn by hand with no row target: links in the first column, a field, a row with no control, a wide row. */
const CellTable: React.FC = () => (
  <ScrollX>
    <table id="c" aria-label={L.name}>
      <thead>
        <tr>
          <th>{L.name}</th>
          <th>{L.find}</th>
          <th>{L.note}</th>
        </tr>
      </thead>
      <tbody>
        {NAMES.slice(0, 3).map((name) => (
          <tr key={name}>
            <td>
              <a id={`c-link-${name}`} href={`#/${name}`}>
                {name}
              </a>
            </td>
            <td>
              <input id={`c-field-${name}`} aria-label={L.find} />
            </td>
            <td>quiet</td>
          </tr>
        ))}
        <tr id="c-empty">
          <td colSpan={3}>{L.none}</td>
        </tr>
        <tr>
          <td colSpan={2}>
            <button type="button" id="c-wide">
              {L.more}
            </button>
          </td>
          <td />
        </tr>
      </tbody>
    </table>
  </ScrollX>
);

afterEach(cleanup);

describe('[table keys] a kit table keeps its Tab order', () => {
  it('changes no tabindex: the Tab stops equal the same table without the kit', async () => {
    const { unmount } = render(<RowTable grid={false} names={NAMES.slice(0, 3)} />);
    await settle(run);
    const before = ids(tabbables(document.getElementById('t')!));
    unmount();
    render(<RowTable names={NAMES.slice(0, 3)} />);
    await settle(run);
    const table = document.getElementById('t')!;
    expect(table.hasAttribute(TABLE_GRID_ON)).toBe(true);
    expect(table.getAttribute('role')).toBeNull();
    expect(ids(tabbables(table))).toEqual(before);
    // The header's sort button and resize edge, each row, its checkbox, link, buttons and menu button.
    expect(before.slice(0, 9)).toEqual(['sort-name', 'edge-name', 'row-alpha', 'check-alpha', 'link-alpha', 'copy-alpha', 'mail-alpha', 'more-alpha', 'row-bravo']);
    expect(document.querySelectorAll('#t [tabindex="-1"]')).toHaveLength(0);
  });

  it('walks every control with trusted-order Tab presses, header first (XG-04: the header is reachable)', async () => {
    render(<RowTable names={NAMES.slice(0, 2)} />);
    await settle(run);
    focus('sort-name');
    const seen = ['sort-name'];
    for (let i = 0; i < 14; i++) {
      const was = active();
      await key('Tab');
      if (active() === was || !document.getElementById('t')!.contains(active())) break;
      seen.push(active().id);
    }
    expect(seen).toEqual(ids(tabbables(document.getElementById('t')!)));
    // Shift+Tab from the first row reaches the header's controls.
    focus('row-alpha');
    await key('Shift+Tab');
    expect(active().id).toBe('edge-name');
    await key('Shift+Tab');
    expect(active().id).toBe('sort-name');
  });
});

describe('[table keys] row keys are an addition', () => {
  it('moves row to row from a row target, and Enter still opens the row', async () => {
    const onOpen = vi.fn();
    render(<RowTable onOpen={onOpen} />);
    await settle(run);
    focus('row-alpha');
    await key('ArrowDown');
    expect(active().id).toBe('row-bravo');
    await key('ArrowUp');
    expect(active().id).toBe('row-alpha');
    await key('End');
    expect(active().id).toBe('row-lima');
    await key('Home');
    expect(active().id).toBe('row-alpha');
    await key('PageDown');
    expect(active().id).toBe('row-kilo');
    await key('PageUp');
    expect(active().id).toBe('row-alpha');
    await key('Enter');
    expect(onOpen).toHaveBeenCalledWith('alpha');
  });

  it('keeps the column and the place in the cell', async () => {
    render(<RowTable />);
    await settle(run);
    focus('link-alpha');
    await key('ArrowDown');
    expect(active().id).toBe('link-bravo');
    focus('mail-bravo');
    await key('ArrowDown');
    expect(active().id).toBe('mail-charlie');
    await key('End');
    expect(active().id).toBe('mail-lima');
    await key('Home');
    expect(active().id).toBe('mail-alpha');
    // ArrowLeft and ArrowRight are not the kit's: nothing moves.
    await key('ArrowRight');
    expect(active().id).toBe('mail-alpha');
  });

  it('moves from a checkbox whose cell stops Enter and Space (FT-01)', async () => {
    render(<RowTable />);
    await settle(run);
    focus('check-alpha');
    await key('ArrowDown');
    expect(active().id).toBe('check-bravo');
    await key(' ');
    expect((document.getElementById('check-bravo') as HTMLInputElement).checked).toBe(true);
    await key('ArrowDown');
    expect(active().id).toBe('check-charlie');
  });

  it('a cell that stops every keydown blocks the keys (the contract the guard keeps: FT-02)', async () => {
    render(<RowTable stopAll />);
    await settle(run);
    focus('check-alpha');
    await key('ArrowDown');
    expect(active().id).toBe('check-alpha');
  });

  it('moves rows from a closed menu button that does not open on the arrows (review wave3-xfamily XH-09)', async () => {
    render(<RowTable />);
    await settle(run);
    focus('more-bravo');
    await key('ArrowDown');
    expect(active().id).toBe('more-charlie');
    await key('ArrowUp');
    expect(active().id).toBe('more-bravo');
    await key('End');
    expect(active().id).toBe('more-lima');
  });

  it('moves rows from a hover-card or dialog trigger in a cell (Status and Owner cells, XH-09)', async () => {
    render(<PopupTable />);
    await settle(run);
    focus('status-alpha');
    await key('ArrowDown');
    expect(active().id).toBe('status-bravo');
    focus('owner-bravo');
    await key('ArrowUp');
    expect(active().id).toBe('owner-alpha');
  });

  it('leaves the arrows to a menu button that opens on them, to a select trigger, and to an open popup (XH-09 rule)', async () => {
    render(<PopupTable />);
    await settle(run);
    // A menu button that opens its menu on ArrowDown takes the key (APG menu button): focus stays on it.
    focus('menu-alpha');
    await key('ArrowDown');
    expect(active().id).toBe('menu-alpha');
    expect(document.getElementById('menu-alpha')?.getAttribute('data-opened')).toBe('ArrowDown');
    // A value picker's trigger opens on ArrowDown by its pattern, even before its own handler runs.
    focus('pick-alpha');
    await key('ArrowDown');
    expect(active().id).toBe('pick-alpha');
    // An open popup owns its keys.
    focus('open-alpha');
    await key('ArrowDown');
    expect(active().id).toBe('open-alpha');
  });

  it('does nothing with a modifier: Control+Page keys switch browser tabs (XG-16), Shift extends a selection', async () => {
    render(<RowTable />);
    await settle(run);
    focus('link-alpha');
    for (const combo of ['Control+PageDown', 'Meta+PageDown', 'Shift+ArrowDown', 'Alt+ArrowDown', 'Control+End']) {
      const seen: boolean[] = [];
      const spy = (e: KeyboardEvent) => seen.push(e.defaultPrevented);
      document.addEventListener('keydown', spy);
      await key(combo);
      document.removeEventListener('keydown', spy);
      expect(active().id).toBe('link-alpha');
      expect(seen).toEqual([false]);
    }
  });

  it('does nothing during composition or in the head', async () => {
    render(<RowTable />);
    await settle(run);
    focus('link-alpha');
    act(() => {
      fireEvent.keyDown(active(), { key: 'ArrowDown', isComposing: true });
    });
    expect(active().id).toBe('link-alpha');
    focus('sort-name');
    await key('ArrowDown');
    expect(active().id).toBe('sort-name');
    focus('edge-name');
    await key('Home');
    expect(active().id).toBe('edge-name');
  });

  it('leaves a field its keys, passes over a row with no control and reaches a wide cell', async () => {
    render(<CellTable />);
    await settle(run);
    focus('c-field-alpha');
    await key('ArrowDown');
    expect(active().id).toBe('c-field-alpha');
    focus('c-link-bravo');
    await key('End');
    expect(active().id).toBe('c-wide');
    await key('ArrowUp');
    expect(active().id).toBe('c-link-charlie');
    await key('ArrowDown');
    expect(active().id).toBe('c-wide');
  });

  it('honors a cell handler that took the key first', async () => {
    render(
      <ScrollX>
        <table id="p" aria-label={L.name}>
          <tbody>
            {['a', 'b'].map((n) => (
              <tr key={n}>
                <td onKeyDown={(e) => e.key === 'ArrowDown' && e.preventDefault()}>
                  <button type="button" id={`p-${n}`}>
                    {n}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollX>,
    );
    await settle(run);
    focus('p-a');
    await key('ArrowDown');
    expect(active().id).toBe('p-a');
  });
});

describe('[table keys] XG-04: no stale model', () => {
  it('works after an ancestor was inert while the table mounted and changed', async () => {
    const shell = document.createElement('main');
    shell.setAttribute('inert', '');
    document.body.appendChild(shell);
    const { rerender } = render(<RowTable names={NAMES.slice(0, 3)} />, { container: shell });
    await settle(run);
    rerender(<RowTable names={NAMES.slice(0, 4)} />);
    await settle(run);
    act(() => shell.removeAttribute('inert'));
    await settle(run);
    expect(document.querySelectorAll('#t [tabindex="-1"]')).toHaveLength(0);
    focus('link-alpha');
    await key('ArrowDown');
    expect(active().id).toBe('link-bravo');
    await key('End');
    expect(active().id).toBe('link-delta');
    cleanup();
    shell.remove();
  });

  it('never targets a control that CSS hides, nor a disabled one', async () => {
    render(
      <ScrollX>
        <table id="h" aria-label={L.name}>
          <tbody>
            <tr>
              <td>
                <button type="button" id="h-a">
                  a
                </button>
              </td>
            </tr>
            <tr>
              <td>
                <button type="button" id="h-b-hidden" style={{ display: 'none' }}>
                  b
                </button>
                <button type="button" id="h-b-off" disabled>
                  b
                </button>
              </td>
              <td>
                <a id="h-b-link" href="#/b">
                  b
                </a>
              </td>
            </tr>
            <tr>
              <td style={{ display: 'none' }}>
                <button type="button" id="h-c-gone">
                  c
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </ScrollX>,
    );
    await settle(run);
    focus('h-a');
    await key('ArrowDown');
    expect(active().id).toBe('h-b-link');
    await key('ArrowDown');
    expect(active().id).toBe('h-b-link');
  });
});

describe('[table keys] binding', () => {
  it('leaves a table that moves itself alone, and drops the marker when the table leaves', async () => {
    render(<RowTable grid={false} names={NAMES.slice(0, 2)} />);
    await settle(run);
    expect(document.getElementById('t')!.hasAttribute(TABLE_GRID_ON)).toBe(false);
    focus('row-alpha');
    await key('ArrowDown');
    expect(active().id).toBe('row-alpha');
  });

  it('marks a table that mounts later inside the scroller', async () => {
    const { rerender } = render(<RowTable show={false} />);
    await settle(run);
    rerender(<RowTable names={NAMES.slice(0, 2)} />);
    await settle(run);
    expect(document.getElementById('t')!.hasAttribute(TABLE_GRID_ON)).toBe(true);
  });
});

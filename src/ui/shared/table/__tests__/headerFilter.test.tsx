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

// The generic header filter (`AccHeaderFilter.tsx`): a column of a shared table that passes `filter`
// gets the funnel after its label, one measured unit with it; a pick calls `onChange` and the menu stays open; Clear
// empties the picks; applied, the funnel's name says them, the funnel fills, a pill counts the picks and the cell's icons
// rest shown together.
import path from 'node:path';
import React, { useState } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readSource, sourcePaths, PRODUCT_ROOTS, SRC } from '../../../../../test/sourceIndex.ts';
import { ColGroup, TableHead, tableLayout, useTable, type TableColumn } from '../Table.tsx';
import { HeaderFilter, formFilter, type HeaderFilterSpec } from '../HeaderFilter.tsx';
import { ACC_TABLE_MEASURING } from '../headIcons.ts';
import { LABEL_NAME, LABEL_STATUS, accO28hFilterTitle } from '../../../../copy.ts';
import { expectHoverAnatomy } from '../../calm/__tests__/hoverAnatomy.ts';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';

afterEach(() => {
  window.sessionStorage.clear();
  window.localStorage.clear();
});

interface Row {
  id: string;
  name: string;
  status: 'open' | 'closed';
}
const ROWS: Row[] = [
  { id: 'a', name: 'alpha', status: 'open' },
  { id: 'b', name: 'beta', status: 'closed' },
];

const Harness: React.FC<{ onChange?: (next: Set<string>) => void; initial?: string[] }> = ({ onChange, initial = [] }) => {
  const [picked, setPicked] = useState<Set<string>>(new Set(initial));
  const filter: HeaderFilterSpec = {
    id: 't-status',
    label: LABEL_STATUS,
    options: [
      { id: 'open', label: 'Open', count: 1 },
      { id: 'closed', label: 'Closed', count: 1 },
    ],
    picked,
    onChange: (next) => {
      onChange?.(next);
      setPicked(next);
    },
  };
  const columns: TableColumn<Row>[] = [
    { key: 'name', label: LABEL_NAME, value: (r) => r.name },
    { key: 'status', label: LABEL_STATUS, value: (r) => r.status, filter },
  ];
  const rows = picked.size ? ROWS.filter((r) => picked.has(r.status)) : ROWS;
  const { tableRef, ...parts } = useTable({ id: 't', columns, rows, rowKey: (r) => r.id, initialSort: null, measureRows: ROWS });
  const table = { ...parts, tableRef };
  // A key or assistive close hands focus back to the funnel, whose tooltip reads the theme.
  return (
    <ThemeProvider>
    <table ref={tableRef} {...tableLayout(parts.widths)}>
      <ColGroup columns={parts.widths} />
      <TableHead id="t" table={table} />
      <tbody>
        {parts.rows.map((r) => (
          <tr key={r.id} data-row={r.id}>
            <td>{r.name}</td>
            <td>{r.status}</td>
          </tr>
        ))}
      </tbody>
    </table>
    </ThemeProvider>
  );
};

const funnel = () => document.getElementById('t-filter-status')!;

describe('AccHeaderFilter', () => {
  it('puts the funnel in the filtered column’s header, measured with its label, hidden at rest', () => {
    render(<Harness />);
    expect(funnel()).toBeTruthy();
    expect(funnel().getAttribute('aria-label')).toBe('Filter by Status');
    expect(funnel().getAttribute('aria-haspopup')).toBe('menu');
    // One measured unit with the sort button: the outer `data-acc-head` holds both.
    const head = funnel().closest('[data-acc-head]')!;
    expect(head.contains(document.getElementById('t-sort-status'))).toBe(true);
    // Transparent at rest, shown on the header cell's hover in full ink, the label's and the sort arrow's; no state
    // layer.
    expect(funnel().className).toMatch(/(^|\s)opacity-0(\s|$)/);
    expect(funnel().className).toMatch(/group-hover\/th:opacity-100/);
    expect(funnel().className).toMatch(/group-has-\[:focus-visible\]\/th:opacity-100/);
    expect(funnel().className).toMatch(/(^|\s)group-hover\/th:text-ui-on-surface(\s|$)/);
    expect(funnel().className).toMatch(/(^|\s)focus-visible:text-ui-on-surface(\s|$)/);
    expect(funnel().className).toMatch(/group-has-\[:focus-visible\]\/th:text-ui-on-surface/);
    expect(funnel().className).not.toMatch(/state-hover|ui-state-layer/);
    // Every header cell is `group/th`, filtered or not.
    for (const th of document.querySelectorAll('th')) expect(th.className).toMatch(/group\/th/);
    // Only the filtered column has one.
    expect(document.getElementById('t-filter-name')).toBeNull();
  });

  it('a pick calls onChange and keeps the menu open; Clear empties it; applied, the name says the picks', async () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    fireEvent.click(funnel());
    const rows = await screen.findAllByRole('menuitemcheckbox');
    expect(rows.map((r) => r.id)).toEqual(['t-filter-status-open', 't-filter-status-closed']);
    expect(document.getElementById('t-filter-status-clear')).toBeNull();
    fireEvent.click(document.getElementById('t-filter-status-closed')!);
    expect(onChange).toHaveBeenLastCalledWith(new Set(['closed']));
    // The menu stays open for more picks, its row checked, and Clear shows.
    expect(document.getElementById('t-filter-status-closed')!.getAttribute('aria-checked')).toBe('true');
    expect(document.getElementById('t-filter-status-clear')).toBeTruthy();
    expect(funnel().getAttribute('aria-label')).toBe('Filter by Status: Closed');
    expect(funnel().hasAttribute('data-filtered')).toBe(true);
    expect(document.querySelectorAll('[data-row]').length).toBe(1);
    fireEvent.click(document.getElementById('t-filter-status-clear')!);
    expect(onChange).toHaveBeenLastCalledWith(new Set());
    expect(funnel().getAttribute('aria-label')).toBe('Filter by Status');
    expect(document.querySelectorAll('[data-row]').length).toBe(2);
  });

  // The applied filter's hover card is the header's title, then a body of the picks.
  it('an applied filter’s funnel opens its hover card on the pointer: the title, then the picks, in the hover card parts', () => {
    render(<Harness initial={['open']} />);
    expect(document.querySelector('[data-hovercard="filter"]')).toBeNull();
    fireEvent.pointerEnter(funnel(), { pointerType: 'mouse' });
    const card = document.querySelector<HTMLElement>('[data-hovercard="filter"]')!;
    expect(card.querySelector('[data-hover-title]')!.textContent).toBe(accO28hFilterTitle(LABEL_STATUS));
    expect([...card.querySelectorAll<HTMLElement>('[data-hover-body] [data-filter-pick]')].map((p) => [p.dataset.filterPick, p.textContent])).toEqual([['open', 'Open']]);
    expectHoverAnatomy(card);
  });

  it('a press on the funnel never sorts the column', () => {
    render(<Harness initial={['open']} />);
    fireEvent.click(funnel());
    expect(funnel().closest('th')!.getAttribute('aria-sort')).toBe('none');
  });
});

// Once a filter is applied, a number pill sits next to the filter icon, the icon turns filled and stays shown, and the
// sort icon stays shown with it.
describe('[header filter count] an applied filter fills, counts its picks and pins its cell’s icons', () => {
  const CC_ROOT = SRC;
  const code = (file: string) =>
    readSource(file)
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/(^|\s)\/\/.*$/gm, '$1');

  it('applied: the filled funnel in full ink, the count in a Label pill, and the sort arrow resting beside it in muted ink', async () => {
    render(<Harness initial={['open', 'closed']} />);
    const glyph = funnel().querySelector<HTMLElement>('[data-icon-filled]')!;
    expect(glyph.textContent).toBe('filter_alt');
    expect(glyph.dataset.iconFilled).toBe('fill');
    // The fill sits at 40% under the outlined glyph, never a solid wedge in full ink.
    expect(glyph.closest('[data-funnel-fill]')!.className.split(/\s+/)).toContain('opacity-40');
    const glyphs = [...funnel().querySelectorAll<HTMLElement>('.ui-symbols, [class*="symbols"]')].filter((g) => g.textContent === 'filter_alt');
    expect(glyphs.filter((g) => !g.hasAttribute('data-icon-filled'))).toHaveLength(1);
    const pill = funnel().querySelector<HTMLElement>('[data-filter-count]')!;
    expect(pill.textContent).toBe('2');
    // Inside the funnel's target, read through its name, which already says the picks.
    expect(pill.getAttribute('aria-hidden')).toBe('true');
    expect(funnel().getAttribute('aria-label')).toBe('Filter by Status: Open, Closed');
    // the UI kit's Label pill, one label line tall, so the header row keeps its height.
    for (const cls of ['bg-ui-on-surface-low', 'text-ui-on-surface', 'body-small', 'tabular-nums', 'rounded-full', 'h-[1lh]', 'min-w-[1lh]', 'inline-flex']) {
      expect(pill.className.split(/\s+/)).toContain(cls);
    }
    // Shown at rest in full ink, and it pins its cell.
    expect(funnel().hasAttribute('data-head-pin')).toBe(true);
    expect(funnel().className.split(/\s+/)).toEqual(expect.arrayContaining(['opacity-100', 'text-ui-on-surface']));
    expect(funnel().className).not.toMatch(/text-ui-on-surface-variant|(^|\s)opacity-0(\s|$)/);
    // The arrow a press would apply rests shown beside it in muted ink; the cell's hover turns it full ink.
    const th = funnel().closest('th')!;
    expect([...th.querySelectorAll('[data-head-pin]')]).toEqual([funnel()]);
    const arrow = th.querySelector<HTMLElement>('[data-sort-arrow="preview"]')!;
    expect(arrow.className).toMatch(/(^|\s)group-has-\[\[data-head-pin\]\]\/th:opacity-100(\s|$)/);
    expect(arrow.className).toMatch(/(^|\s)text-ui-on-surface-variant(\s|$)/);
    expect(arrow.className).toMatch(/(^|\s)group-hover\/th:text-ui-on-surface(\s|$)/);
    // Another column's icons stay hidden: the pin reaches its own cell only.
    const nameTh = document.querySelector<HTMLElement>('th[data-col="name"]')!;
    expect(nameTh.querySelector('[data-head-pin]')).toBeNull();

    // Cleared: the outlined funnel, no count, nothing pinned.
    fireEvent.click(funnel());
    await screen.findAllByRole('menuitemcheckbox');
    fireEvent.click(document.getElementById('t-filter-status-clear')!);
    expect(funnel().querySelector('[data-icon-filled]')).toBeNull();
    expect(funnel().querySelector('[data-filter-count]')).toBeNull();
    expect(th.querySelector('[data-head-pin]')).toBeNull();
  });

  it('idle: hidden at rest, and resting shown in muted ink while the sorted arrow pins its cell', () => {
    render(<Harness />);
    const th = funnel().closest('th')!;
    expect(funnel().hasAttribute('data-head-pin')).toBe(false);
    expect(th.querySelector('[data-head-pin]')).toBeNull();
    expect(funnel().querySelector('[data-icon-filled]')).toBeNull();
    expect(funnel().className).toMatch(/(^|\s)opacity-0(\s|$)/);
    expect(funnel().className).toMatch(/(^|\s)group-has-\[\[data-head-pin\]\]\/th:opacity-100(\s|$)/);
    expect(funnel().className).toMatch(/(^|\s)text-ui-on-surface-variant(\s|$)/);
    // Sorting the column pins its cell: the sorted arrow is the pin, so the idle funnel rests shown beside it.
    fireEvent.click(document.getElementById('t-sort-status')!);
    expect(th.getAttribute('aria-sort')).toBe('ascending');
    expect([...th.querySelectorAll('[data-head-pin]')]).toEqual([th.querySelector('[data-sort-arrow="sorted"]')]);
  });

  it('holds an idle funnel’s count slot while its table measures, so a filter never widens a column', () => {
    const base = { roomRef: () => {}, pad: 16, handle: () => undefined };
    expect(tableLayout({ ...base, measuring: true, shown: ['a'], widths: null }).className.split(/\s+/)).toContain(ACC_TABLE_MEASURING);
    expect(tableLayout({ ...base, measuring: false, shown: ['a'], widths: { a: 120 } }).className.split(/\s+/)).not.toContain(ACC_TABLE_MEASURING);
    render(<Harness />);
    const slot = funnel().lastElementChild as HTMLElement;
    expect(slot.getAttribute('aria-hidden')).toBe('true');
    expect(slot.className.split(/\s+/)).toEqual(expect.arrayContaining(['hidden', 'invisible', `[.${ACC_TABLE_MEASURING}_&]:inline-flex`]));
  });

  it('census: one header filter owner draws the funnel, its menu and its card; the fleet filter adapts it', () => {
    const owners = sourcePaths(PRODUCT_ROOTS, { ext: /\.tsx$/ }).filter((f) => /\bdata-filtered=/.test(code(f)));
    const rel = owners.map((f) => path.relative(CC_ROOT, f)).sort();
    // The population is not empty, and it is one file (a second copy drew a 177px menu of 40px checkbox rows and a
    // hover card with no grace).
    expect(rel).toEqual([path.join('ui', 'shared', 'table', 'HeaderFilter.tsx')]);
    const src = code(owners[0] as string);
    expect(src).toMatch(/<FilterFunnel count=\{/);
    expect(src).toMatch(/\{\.\.\.headPin\(active \|\| open\)\}/);
    // The fleet tables' filter is an adapter: it draws no menu, row, card, funnel or glyph of its own.
    const fleet = code(path.join(CC_ROOT, 'features', 'fleet', 'tables', 'FleetHeaderFilter.tsx'));
    expect(fleet).toMatch(/from '\.\.\/\.\.\/\.\.\/ui\/shared\/table\/HeaderFilter\.tsx'/);
    expect(fleet).not.toMatch(/<Menu\b|<MenuItem\b|<HoverFloat\b|ACC_HOVER_CARD|<FilterFunnel\b|\bfilter_(?:alt|list)\b|minWidth/);
  });
});

// The one owner takes grouped options (the fleet Runtime column's Runtime and Region), a form's Clear is
// a plain button in its dialog, and the kit Menu hands focus back after a key close with no card.
describe('HeaderFilter as the one owner (wave 2 F5a)', () => {
  const Grouped: React.FC<{ initial?: string[] }> = ({ initial = [] }) => {
    const [picked, setPicked] = useState<Set<string>>(new Set(initial));
    const [anchor, setAnchor] = useState<HTMLSpanElement | null>(null);
    const filter: HeaderFilterSpec = {
      id: 'g-runtime',
      label: 'Runtime',
      options: [],
      groups: [
        { id: 'runtime', label: 'Runtime', options: [{ id: 'cloud-run', label: 'Cloud Run', count: 1200 }] },
        { id: 'region', label: 'Region', options: [{ id: 'r:us', label: 'us-central1', count: 3 }] },
      ],
      picked,
      onChange: setPicked,
    };
    return (
      <span ref={setAnchor} data-acc-head="">
        <HeaderFilter id="g-filter" filter={filter} anchor={anchor} />
      </span>
    );
  };

  it('draws labeled groups as named groups with a divider, counts in en-US digits, and the check in the trailing slot', async () => {
    render(<Grouped initial={['r:us']} />);
    fireEvent.click(document.getElementById('g-filter')!);
    const groups = await screen.findAllByRole('group');
    expect(groups.map((g) => document.getElementById(g.getAttribute('aria-labelledby')!)?.textContent)).toEqual(['Runtime', 'Region']);
    const rows = screen.getAllByRole('menuitemcheckbox');
    expect(rows.map((r) => r.id)).toEqual(['g-filter-cloud-run', 'g-filter-r-us']);
    expect(rows[0]!.textContent).toContain('1,200');
    // No drawn multi-pick box: the check sits after the count, 36px rows.
    expect(document.querySelector('[role="menu"] input[type="checkbox"]')).toBeNull();
    expect(rows[1]!.querySelector('.ui-symbols, [class*="symbols"]')?.textContent).toBe('check');
    expect(rows.every((r) => r.className.split(/\s+/).includes('min-h-[36px]'))).toBe(true);
    // The menu frame every header filter shares.
    expect(document.getElementById('g-filter-menu')!.className.split(/\s+/)).toContain('min-w-[240px]');
  });

  it('the hover card lists picks under their group label, keeps its width to its words, and holds through the grace', async () => {
    vi.useFakeTimers();
    try {
      render(<Grouped initial={['r:us']} />);
      fireEvent.pointerEnter(document.getElementById('g-filter')!, { pointerType: 'mouse' });
      const card = document.querySelector<HTMLElement>('[data-hovercard="filter"]')!;
      expect(card.querySelector('[data-filter-group="region"]')!.textContent).toBe('Regionus-central1');
      expect(card.style.minWidth).toBe('');
      expectHoverAnatomy(card);
      fireEvent.pointerLeave(document.getElementById('g-filter')!, { pointerType: 'mouse' });
      // 100ms of grace (`ACC_HOVER_GRACE_MS`) before the fade starts: the card is still there at 50ms.
      act(() => {
        vi.advanceTimersByTime(50);
      });
      expect(document.querySelector('[data-hovercard="filter"]')).not.toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('a form filter’s Clear row is a plain button in its dialog, not a menu item (review B2)', async () => {
    const Form: React.FC = () => {
      const [anchor, setAnchor] = useState<HTMLSpanElement | null>(null);
      const filter = formFilter('f-range', 'Score', { picks: ['0.8 to 1'], body: <input aria-label={LABEL_NAME} />, onClear: () => {} });
      return (
        <span ref={setAnchor}>
          <HeaderFilter id="f-filter" filter={filter} anchor={anchor} />
        </span>
      );
    };
    render(<Form />);
    fireEvent.click(document.getElementById('f-filter')!);
    const clear = await waitFor(() => document.getElementById('f-filter-clear')!);
    expect(clear.getAttribute('role')).toBeNull();
    expect(document.getElementById('f-filter-menu')!.getAttribute('role')).toBe('dialog');
    expect(document.getElementById('f-filter')!.getAttribute('aria-haspopup')).toBe('dialog');
  });

  it('Escape from a row closes the menu and the kit Menu hands focus back to the funnel, which opens no card', async () => {
    render(<Grouped initial={['r:us']} />);
    const f = document.getElementById('g-filter')!;
    await act(async () => f.focus());
    // The keyboard's focus opens the card; Enter opens the menu and closes the card.
    await act(async () => {
      fireEvent.keyDown(f, { key: 'Enter' });
      fireEvent.click(f, { detail: 0 });
    });
    const rows = await screen.findAllByRole('menuitemcheckbox');
    await waitFor(() => expect(rows).toContain(document.activeElement));
    await act(async () => {
      (document.activeElement as HTMLElement).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    });
    expect(document.activeElement).toBe(f);
    expect(document.querySelector('[data-hovercard="filter"]')).toBeNull();
  });
});

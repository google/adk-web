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

// The fleet tables' header filter is a thin adapter over the shared one:
// with the same options it draws the same menu frame, rows, marks and card as the shared owner, its props are unchanged,
// and its Clear row is a menu item (review M5: it was `role="button"` inside `role="menu"`).
import React, { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { FleetFilterHead, type FleetFilterGroup } from '../FleetHeaderFilter.tsx';
import { FilterHead, type HeaderFilterSpec } from '../../../../ui/shared/table/HeaderFilter.tsx';
import { checkPattern } from '../../../../sdk/testing/checkPattern.ts';
import { formatReport } from '../../../../sdk/testing/engine.ts';
import { press, settle } from '../../../../sdk/testing/input.ts';
import { expectHoverAnatomy } from '../../../../ui/shared/calm/__tests__/hoverAnatomy.ts';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';

const run = (step: () => Promise<void>) => act(step);

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

// Test fixtures, not product copy.
const STATUS = 'Status';
const GROUPS: FleetFilterGroup[] = [
  { id: 'status', options: [{ value: 'healthy', label: 'Healthy', count: 4 }, { value: 'failed', label: 'Deploy failed', count: 1 }] },
];

const Fleet: React.FC<{ onToggle?: (v: string) => void; onClear?: () => void; initial?: string[] }> = ({ onToggle, onClear, initial = [] }) => {
  const [selected, setSelected] = useState<string[]>(initial);
  return (
    <FleetFilterHead
      id="fleet-filter"
      label={STATUS}
      groups={GROUPS}
      selected={selected}
      onToggle={(v) => {
        onToggle?.(v);
        setSelected((s) => (s.includes(v) ? s.filter((x) => x !== v) : [...s, v]));
      }}
      onClear={() => {
        onClear?.();
        setSelected([]);
      }}
    >
      <span>{STATUS}</span>
    </FleetFilterHead>
  );
};

const Shared: React.FC = () => {
  const filter: HeaderFilterSpec = {
    id: 'shared',
    label: STATUS,
    options: GROUPS[0]!.options.map((o) => ({ id: o.value, label: o.label, count: o.count })),
    picked: new Set(),
    onChange: () => {},
  };
  return (
    <FilterHead id="shared-filter" filter={filter}>
      <span>{STATUS}</span>
    </FilterHead>
  );
};

/** The facts a header filter's look rests on: the menu's classes, each row's classes and trailing marks. */
function menuFacts(menuId: string) {
  const menu = document.getElementById(menuId)!;
  const rows = [...menu.querySelectorAll<HTMLElement>('[role="menuitemcheckbox"]')];
  return {
    menu: menu.className.split(/\s+/).filter((c) => /^(min-w|rounded|px-|py-)/.test(c)).sort(),
    rows: rows.map((r) => r.className),
    boxes: menu.querySelectorAll('input[type="checkbox"]').length,
    counts: rows.map((r) => r.querySelector('.tabular-nums')?.textContent),
  };
}

describe('FleetHeaderFilter adapts the shared header filter', () => {
  it('with the same options it draws the shared menu frame, rows and marks (dl3-04)', async () => {
    render(
      <>
        <Fleet />
        <Shared />
      </>,
    );
    fireEvent.click(document.getElementById('fleet-filter')!);
    await screen.findAllByRole('menuitemcheckbox');
    const fleet = menuFacts('fleet-filter-menu');
    fireEvent.click(document.getElementById('fleet-filter')!);
    fireEvent.click(document.getElementById('shared-filter')!);
    await screen.findAllByRole('menuitemcheckbox');
    const shared = menuFacts('shared-filter-menu');
    expect(fleet).toEqual(shared);
    expect(fleet.menu).toContain('min-w-[240px]');
    expect(fleet.boxes).toBe(0);
    expect(fleet.counts).toEqual(['4', '1']);
  });

  it('keeps its props: a pick calls onToggle with the value, Clear calls onClear; Clear is a menu item (review M5)', async () => {
    const onToggle = vi.fn();
    const onClear = vi.fn();
    render(
      <ThemeProvider>
        <Fleet onToggle={onToggle} onClear={onClear} />
      </ThemeProvider>,
    );
    fireEvent.click(document.getElementById('fleet-filter')!);
    fireEvent.click(await screen.findByRole('menuitemcheckbox', { name: /^Deploy failed/ }));
    expect(onToggle).toHaveBeenLastCalledWith('failed');
    const clear = document.getElementById('fleet-filter-clear')!;
    expect(clear.getAttribute('role')).toBe('menuitem');
    fireEvent.click(clear);
    expect(onClear).toHaveBeenCalledTimes(1);
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it('passes checkPattern("menu") with a pick applied (the Clear row included)', async () => {
    render(
      <ThemeProvider>
        <Fleet initial={['failed']} />
      </ThemeProvider>,
    );
    const funnel = document.getElementById('fleet-filter')!;
    await act(async () => funnel.focus());
    await press(document, 'Enter', run);
    await settle(run);
    const report = await checkPattern(document.body, 'menu', { run, trigger: funnel });
    expect(report.failures, formatReport(report)).toEqual([]);
  });

  it('its applied-filter hover card is the shared card: anatomy, no fixed min width, the hover slot (dl3-05)', () => {
    render(<Fleet initial={['failed']} />);
    fireEvent.pointerEnter(document.getElementById('fleet-filter')!, { pointerType: 'mouse' });
    const card = document.querySelector<HTMLElement>('[data-hovercard="filter"]')!;
    expect(card).toBeTruthy();
    expect(card.style.minWidth).toBe('');
    expect(card.className.split(/\s+/)).toContain('max-w-[320px]');
    expectHoverAnatomy(card);
  });
});

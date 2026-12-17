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

// The rail's rows on the ACC UI SDK's roving focus: the rows are links in a navigation landmark, so
// every shown, enabled row is its own Tab stop, as on the frozen tree; the
// SDK adds ArrowUp and ArrowDown over the shown, enabled rows and Home and End to the ends; a popout's rows stay the
// popout menu's own. No composite role is added.
import React, { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { UiStateProvider } from '../../../contexts/UiStateContext.tsx';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { NavRail } from '../NavRail.tsx';
import { NavRailListItem } from '../NavRailListItem.tsx';
import { Icon } from '../../../styles/Icons.tsx';
import { press } from '../../../sdk/testing/input.ts';

const run = (step: () => Promise<void>) => act(step);

// Test fixtures, not product copy.
const T = {
  rail: 'Main',
  nav: 'Agent pages',
  overview: 'Overview',
  traces: 'Traces',
  evals: 'Evals',
  datasets: 'Datasets',
  deployments: 'Deployments',
  hidden: 'Hidden page',
  more: 'More',
  child: 'Child page',
  after: 'After the rail',
};

const ROWS = [T.overview, T.traces, T.evals, T.datasets, T.deployments] as const;

/** A rail as the shell draws it: a nav landmark of groups of rows, one current, one off, one under a closed group. */
const Harness: React.FC<{ start?: string; withPopout?: boolean; page?: string }> = ({ start = T.evals, withPopout, page }) => {
  const [picked, setCurrent] = useState(start);
  // A page the host navigated to by other means (a link in the page) wins over the last pick.
  const current = page ?? picked;
  const row = (label: string, extra: Partial<React.ComponentProps<typeof NavRailListItem>> = {}) => (
    <NavRailListItem
      key={label}
      headline={label}
      leadingContent={<Icon>circle</Icon>}
      navCollapsed={false}
      selectedStyle="workspace"
      selected={label === current}
      aria-current={label === current ? 'page' : undefined}
      onClick={() => setCurrent(label)}
      {...extra}
    />
  );
  return (
    <MemoryRouter>
      <ThemeProvider>
        <UiStateProvider>
          <NavRail isExpanded headerTitle={T.rail} onToggleExpand={() => {}} showHeader={false}>
            <nav aria-label={T.nav}>
              <div role="group">
                {row(T.overview)}
                {row(T.traces)}
              </div>
              <div role="group">
                {row(T.evals)}
                {row(T.datasets, { disabled: true })}
                <div hidden>{row(T.hidden)}</div>
                {row(T.deployments)}
              </div>
              {withPopout && (
                <NavRailListItem headline={T.more} variant="expandable" leadingContent={<Icon>more</Icon>} navCollapsed={false}>
                  <NavRailListItem headline={T.child} onClick={() => {}} />
                </NavRailListItem>
              )}
            </nav>
          </NavRail>
          <button type="button">{T.after}</button>
        </UiStateProvider>
      </ThemeProvider>
    </MemoryRouter>
  );
};

const rowOf = (label: string) => screen.getByText(label).closest<HTMLElement>('[data-nav-row]')!;
const focusedLabel = () => {
  const active = document.activeElement as HTMLElement | null;
  return ROWS.find((label) => active === rowOf(label)) ?? active?.textContent ?? null;
};
const strict = (ui: React.ReactElement) => render(<React.StrictMode>{ui}</React.StrictMode>);

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('Tab: every row is its own Tab stop, as on the frozen tree (wave 3 lead default, Phil can reverse)', () => {
  it('Tab visits every shown, enabled row in page order, then leaves the rail', async () => {
    strict(<Harness />);
    act(() => rowOf(T.overview).focus());
    const visited = [focusedLabel()];
    for (let i = 0; i < 4; i++) {
      await press(document, 'Tab', run);
      visited.push(focusedLabel());
    }
    // Datasets is off and the hidden page is under a closed group: Tab passes both, as a browser does.
    expect(visited).toEqual([T.overview, T.traces, T.evals, T.deployments, T.after]);
    await press(document, 'Shift+Tab', run);
    expect(focusedLabel()).toBe(T.deployments);
  });

  it('renders every row as a Tab stop on the first paint, before any ref attaches (review XG-13)', () => {
    const host = document.createElement('div');
    host.innerHTML = renderToStaticMarkup(<Harness />);
    const rows = [...host.querySelectorAll<HTMLElement>('[data-nav-row-key]')];
    expect(rows.length).toBe(5);
    for (const row of rows) expect(row.getAttribute('tabindex'), row.textContent ?? '').not.toBe('-1');
  });

  it('keeps every row a Tab stop while focus moves into a row menu or leaves the list (review XG-13)', async () => {
    strict(<Harness />);
    act(() => rowOf(T.evals).focus());
    await press(document, 'ArrowDown', run);
    expect(focusedLabel()).toBe(T.deployments);
    // A row's menu is portaled outside the list: focus going there changes no Tab stop.
    const portal = document.createElement('button');
    document.body.appendChild(portal);
    act(() => portal.focus());
    expect(ROWS.map((label) => rowOf(label).tabIndex)).toEqual([0, 0, 0, -1, 0]);
    portal.remove();
  });
});

describe('keys', () => {
  it('keeps navigation semantics: no role on the rows, the current one marked as the page, the off row not joined', () => {
    strict(<Harness />);
    const rows = ROWS.map(rowOf);
    for (const r of rows) expect(r.getAttribute('role')).toBeNull();
    expect(rowOf(T.evals)).toHaveAttribute('aria-current', 'page');
    for (const label of [T.overview, T.traces, T.evals, T.deployments]) expect(rowOf(label)).toHaveAttribute('data-sdk-part', 'nav-rail-row');
    expect(rowOf(T.datasets)).not.toHaveAttribute('data-sdk-part');
  });

  it('walks the shown, enabled rows with ArrowUp and ArrowDown, without wrapping; Home and End go to the ends', async () => {
    strict(<Harness />);
    act(() => rowOf(T.evals).focus());
    await press(document, 'ArrowDown', run);
    // Datasets is off and the hidden page is under a closed group: both are passed.
    expect(focusedLabel()).toBe(T.deployments);
    await press(document, 'ArrowDown', run);
    expect(focusedLabel()).toBe(T.deployments);
    await press(document, 'ArrowUp', run);
    expect(focusedLabel()).toBe(T.evals);
    await press(document, 'Home', run);
    expect(focusedLabel()).toBe(T.overview);
    await press(document, 'ArrowUp', run);
    expect(focusedLabel()).toBe(T.overview);
    await press(document, 'End', run);
    expect(focusedLabel()).toBe(T.deployments);
    // Left and Right are not the rail's keys.
    await press(document, 'ArrowLeft', run);
    expect(focusedLabel()).toBe(T.deployments);
  });

  it('passes a row under visibility: hidden with the arrows (review XG-13)', async () => {
    const Hidden: React.FC = () => (
      <MemoryRouter>
        <ThemeProvider>
          <UiStateProvider>
            <NavRail isExpanded headerTitle={T.rail} onToggleExpand={() => {}} showHeader={false}>
              <nav aria-label={T.nav}>
                <NavRailListItem headline={T.overview} leadingContent={<Icon>circle</Icon>} navCollapsed={false} onClick={() => {}} />
                <div style={{ visibility: 'hidden' }}>
                  <NavRailListItem headline={T.hidden} leadingContent={<Icon>circle</Icon>} navCollapsed={false} onClick={() => {}} />
                </div>
                <NavRailListItem headline={T.traces} leadingContent={<Icon>circle</Icon>} navCollapsed={false} onClick={() => {}} />
              </nav>
            </NavRail>
          </UiStateProvider>
        </ThemeProvider>
      </MemoryRouter>
    );
    strict(<Hidden />);
    act(() => rowOf(T.overview).focus());
    await press(document, 'ArrowDown', run);
    expect(focusedLabel()).toBe(T.traces);
  });

  it("joins a caller's onKeyDown to the row's keys instead of replacing them (review XG-13)", async () => {
    const onKeyDown = vi.fn();
    const Keyed: React.FC = () => (
      <MemoryRouter>
        <ThemeProvider>
          <UiStateProvider>
            <NavRail isExpanded headerTitle={T.rail} onToggleExpand={() => {}} showHeader={false}>
              <nav aria-label={T.nav}>
                <NavRailListItem headline={T.overview} leadingContent={<Icon>circle</Icon>} navCollapsed={false} onClick={() => {}} onKeyDown={onKeyDown} />
                <NavRailListItem headline={T.traces} leadingContent={<Icon>circle</Icon>} navCollapsed={false} onClick={() => {}} />
              </nav>
            </NavRail>
          </UiStateProvider>
        </ThemeProvider>
      </MemoryRouter>
    );
    strict(<Keyed />);
    act(() => rowOf(T.overview).focus());
    await press(document, 'ArrowDown', run);
    expect(onKeyDown).toHaveBeenCalled();
    expect(focusedLabel()).toBe(T.traces);
  });

  it('moves focus only; Enter opens the focused row', async () => {
    strict(<Harness />);
    act(() => rowOf(T.evals).focus());
    await press(document, 'ArrowUp', run);
    expect(focusedLabel()).toBe(T.traces);
    expect(rowOf(T.evals)).toHaveAttribute('aria-current', 'page');
    act(() => rowOf(T.traces).click());
    expect(rowOf(T.traces)).toHaveAttribute('aria-current', 'page');
    expect(ROWS.map((label) => rowOf(label).tabIndex)).toEqual([0, 0, 0, -1, 0]);
  });

  it('keeps a popout flyout out of the group: its rows stay the popout menu own', async () => {
    strict(<Harness withPopout />);
    const more = screen.getByText(T.more).closest<HTMLElement>('[data-nav-row]')!;
    // The expandable row is a row of the rail; its flyout opens on hover.
    expect(more).toHaveAttribute('data-sdk-part', 'nav-rail-row');
    fireEvent.mouseEnter(more);
    const child = await screen.findByText(T.child);
    const childRow = child.closest<HTMLElement>('[data-nav-row]')!;
    expect(childRow).not.toHaveAttribute('data-sdk-part', 'nav-rail-row');
    expect(childRow).not.toHaveAttribute('data-nav-row-key');
  });

  it('leaves a NavRailListItem outside a rail as it was: its own Tab stop', () => {
    render(
      <MemoryRouter>
        <ThemeProvider>
          <UiStateProvider>
            <NavRailListItem headline={T.overview} leadingContent={<Icon>circle</Icon>} onClick={() => {}} />
          </UiStateProvider>
        </ThemeProvider>
      </MemoryRouter>,
    );
    const r = rowOf(T.overview);
    expect(r.tabIndex).toBe(0);
    expect(r).not.toHaveAttribute('data-sdk-part');
  });
});

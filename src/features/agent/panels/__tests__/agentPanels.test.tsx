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

// Extension panels: ACC draws an extension's read pages from the blocks its panels hook sends. The blocks
// render as text with ACC's components, only https links survive, a kind ACC doesn't know is skipped, and the page
// has loading, failure and not-found states. A panel with a tab's id replaces that tab's link-out.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { ROUTES } from '../../../../routes.ts';
import { fixtureSession, type AgentPanelsDoc, type PanelBlock } from '../../../../hub/index.ts';
import { HubError } from '../../../../hub/index.ts';
import { createFakeHubClient } from '../../../../hub/testing/createFakeHubClient.ts';
import { refreshAccModeSession, resetAccModeForTests } from '../../../../platform/shared/mode.ts';
import { FAKE_FLEET, FLEET_WHERE, SUBSTRATE_AS_SERVED, servedActions, servedPanel, servedPanels, servedRows, servedTabs } from '../../../../platform/core/__tests__/fixtures/fakeFleetExtension.ts';
import { AgentPanelPage } from '../AgentPanelPage.tsx';
import { CrumbBack } from '../../../../ui/shared/testing/crumbBack.tsx';
import { TrailProbe } from '../../../navigation/__tests__/trailProbe.tsx';
import { ExtensionEntryPage } from '../../../extensions/entries/ExtensionEntryPage.tsx';
import { AgentPanelBlocks, CONNECTION_EDGE_STROKE, meterNumber } from '../../../../platform/extensions/AgentPanelBlocks.tsx';
import { PANEL_CAPS, drawable, itemCrumbLabel, uncoveredTabs } from '../../../../platform/extensions/agentPanelsSource.ts';

import { PlatformQueryProvider, type HubClient } from '../../../../platform/query/index.ts';

type AgentPanelQuery = Parameters<HubClient['getAgentPanel']>[2];
let testHubClient: HubClient | undefined;
afterEach(() => {
  cleanup();
  localStorage.clear();
  testHubClient = undefined;
  resetAccModeForTests();
  vi.unstubAllGlobals();
});

const withBody = (blocks: PanelBlock[], notes: string[] = []): AgentPanelsDoc => ({
  ...servedPanel(FAKE_FLEET, 'ivy', 'budget'),
  panel: { extension: FAKE_FLEET.name, id: 'budget', title: 'Budget', blocks },
  notes,
});

function serve(getAgentPanel: (agent: string, id: string, query?: AgentPanelQuery) => Promise<AgentPanelsDoc>, overrides: Partial<HubClient> = {}) {
  const client = createFakeHubClient({
    transport: 'http',
    listAgents: async () => ({ schema: 'agents-list/v1', rows: servedRows(FAKE_FLEET) }),
    listAgentTabs: async (agent: string) => servedTabs(FAKE_FLEET, agent),
    listAgentPanels: async (agent: string) => servedPanels(FAKE_FLEET, agent),
    getAgentPanel: vi.fn(getAgentPanel),
    ...overrides,
  });
  testHubClient = client;
  return client;
}

const WhereProbe: React.FC = () => {
  const { pathname, search } = useLocation();
  return <output data-testid="where">{pathname + decodeURIComponent(search)}</output>;
};

const renderPage = (path: string, extra?: React.ReactNode) =>
  render(
    <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}>
        <CrumbBack />
        <TrailProbe />
        <WhereProbe />
        {extra}
        <Routes>
          <Route path="/agents/:app/ext/:extension/:page" element={<AgentPanelPage />} />
          <Route path="/entry/:extension/:mode/:page?" element={<ExtensionEntryPage />} />
        </Routes>
      </MemoryRouter>
    </PlatformQueryProvider>,
  );

describe('panel blocks', () => {
  it('draws every kind with ACC components, as text', () => {
    render(
      <AgentPanelBlocks
        id="b"
        blocks={[
          { type: 'meter', label: 'Spend', value: 5.5, max: 5, unit: 'USD', tone: 'error', detail: 'Over.' },
          { type: 'kv', title: 'Usage', items: [{ label: 'Tokens', value: 1200 }, { label: 'Owner', value: '<b>ann</b>' }] },
          { type: 'table', title: 'By day', columns: ['Day', 'Spend'], rows: [['Mon', 1.5]] },
          { type: 'timeline', items: [{ time: '2026-11-05T09:00:00Z', title: 'Refused', detail: 'Budget spent', tone: 'warning' }] },
          { type: 'notice', tone: 'error', text: 'Over budget.' },
        ]}
      />,
    );

    // Past the max the bar is full and the figure says how far: no percent repeats it.
    expect(screen.getByRole('progressbar', { name: 'Spend: $5.50 of $5.00' }).getAttribute('aria-valuenow')).toBe('100');
    expect(screen.getByText('$5.50')).toBeTruthy();
    expect(screen.getByText('of $5.00')).toBeTruthy();
    expect(screen.queryByText('110%')).toBeNull();
    // The meter's state is the mark before its detail, never the bar's color.
    expect(document.querySelector('[data-block="meter"] [data-tone="error"]')).toBeTruthy();
    expect((document.querySelector('[data-meter-fill]') as HTMLElement).style.background).toBe('var(--sys-color-accent-fixed)');
    expect(screen.getByText('1,200')).toBeTruthy();
    expect(screen.getByText('<b>ann</b>')).toBeTruthy();
    expect(document.querySelector('b')).toBeNull();
    const table = screen.getByRole('table', { name: 'By day' });
    expect(within(table).getByText('Mon')).toBeTruthy();
    expect(within(table).getByText('1.5')).toBeTruthy();
    expect(screen.getByText('Refused')).toBeTruthy();
    expect(document.querySelector('time')?.getAttribute('datetime')).toBe('2026-11-05T09:00:00Z');
    expect(screen.getByRole('alert').textContent).toBe('Over budget.');
  });

  it('says so when a timeline or a table has nothing in it', () => {
    render(
      <AgentPanelBlocks
        id="b"
        blocks={[
          { type: 'timeline', items: [] },
          { type: 'table', columns: ['A'], rows: [] },
        ]}
      />,
    );

    expect(screen.getByText('No events yet.')).toBeTruthy();
    expect(screen.getByText('No rows yet.')).toBeTruthy();
  });

  it("offers a table's row action on the rows the page can run it for, under an Actions column", () => {
    const run = vi.fn();
    render(
      <AgentPanelBlocks
        id="b"
        blocks={[{ type: 'table', title: 'Templates', columns: ['Template'], rows: [['basic'], ['retired']], action: { id: 'add-agent', param: 'template' } }]}
        rowAction={(action, cell) => (cell === 'basic' && action.id === 'add-agent' ? { label: 'Add an agent', run } : null)}
      />,
    );

    const table = screen.getByRole('table', { name: 'Templates' });
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Template', 'Actions']);
    fireEvent.click(within(table).getByRole('button', { name: 'Add an agent: basic' }));
    expect(run).toHaveBeenCalledTimes(1);
    expect(within(table).getAllByRole('button')).toHaveLength(1);
  });

  it("keys a row action on the row's hidden key and opens a row's link on a click, not on its button", () => {
    const run = vi.fn();
    const openLink = vi.fn();
    const rowAction = vi.fn((_action: unknown, key: unknown) => (key === 'basic' ? { label: 'Add an agent', run } : null));
    render(
      <AgentPanelBlocks
        id="b"
        blocks={[
          {
            type: 'table',
            title: 'Templates',
            columns: ['Template'],
            rows: [['Basic'], ['Plain']],
            row_keys: ['basic', 'plain'],
            row_links: [{ agent: 'ivy', page: 'traces', trace: 't1' }, null],
            action: { id: 'add-agent', param: 'template' },
          },
        ]}
        rowAction={rowAction}
        openLink={openLink}
      />,
    );

    const table = screen.getByRole('table', { name: 'Templates' });
    expect(rowAction.mock.calls.map((c) => c[1])).toEqual(['basic', 'plain']);
    // The key is never shown; the button names the row by its first cell.
    expect(within(table).queryByText('basic')).toBeNull();
    fireEvent.click(within(table).getByRole('button', { name: 'Add an agent: Basic' }));
    expect(run).toHaveBeenCalledTimes(1);
    expect(openLink).not.toHaveBeenCalled();
    // The link is the chevron at the row's end, named for the row; the row stays a row, with no control inside a link.
    const link = within(table).getByRole('link', { name: 'Open Basic' });
    expect(link.closest('tr')!.getAttribute('role')).toBeNull();
    fireEvent.click(link);
    // A pointer anywhere on the row opens it too.
    fireEvent.click(within(table).getByText('Basic'));
    expect(openLink.mock.calls).toEqual([[{ agent: 'ivy', page: 'traces', trace: 't1' }], [{ agent: 'ivy', page: 'traces', trace: 't1' }]]);
    // A row without a link does nothing.
    expect(within(table).getAllByRole('link')).toHaveLength(1);
  });

  it("opens a row's link to a panel of its extension, with the item, as the extension's own page", () => {
    const openLink = vi.fn();
    const link = { agent: 'ivy', panel: 'insights', item: 'ins-4c20abee5c8a' };
    render(<AgentPanelBlocks id="b" blocks={[{ type: 'table', title: 'Insights', columns: ['Insight'], rows: [['Slow replies']], row_links: [link] }]} openLink={openLink} />);

    fireEvent.click(within(screen.getByRole('table', { name: 'Insights' })).getByText('Slow replies'));

    expect(openLink.mock.calls).toEqual([[link]]);
  });

  it('draws no row as a link where the page opens no links', () => {
    render(<AgentPanelBlocks id="b" blocks={[{ type: 'table', title: 'T', columns: ['A'], rows: [['x']], row_links: [{ agent: 'ivy' }] }]} />);

    expect(within(screen.getByRole('table', { name: 'T' })).queryByRole('link')).toBeNull();
  });

  it('draws no Actions column when the page can run the row action on no row', () => {
    render(<AgentPanelBlocks id="b" blocks={[{ type: 'table', title: 'T', columns: ['A'], rows: [['x']], action: { id: 'gone', param: 'p' } }]} rowAction={() => null} />);

    expect(within(screen.getByRole('table', { name: 'T' })).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['A']);
  });

  it('puts the summary first as one connected group, then each record under its own header (`[panel blocks]`)', () => {
    render(
      <AgentPanelBlocks
        id="b"
        blocks={[
          { type: 'table', title: 'Failure clusters', columns: ['Cluster', 'Runs', 'Root cause'], rows: [['Expired card', 6, 'Prompt v5 no longer sends decline code 54 to ask_new_method']] },
          { type: 'notice', tone: 'warning', text: '2 new failure clusters in staging.' },
          { type: 'meter', title: 'Quality score', label: 'Runs with no failure cluster', value: 98.7, max: 100, unit: '%', tone: 'positive', detail: '10 of 756 runs fell in a cluster.' },
          { type: 'timeline', title: 'Events', items: [{ time: '2026-11-05T09:00:00Z', title: 'Woke', detail: 'From a warm worker' }] },
          { type: 'kv', title: 'Usage', items: [{ label: 'Model', value: 'gemini-3.1' }] },
        ]}
      />,
    );

    const root = document.getElementById('b')!;
    // The summary leads; the records follow in the extension's order.
    expect([...root.children].map((c) => c.getAttribute('data-panel-summary') !== null || c.id)).toEqual([true, 'b-0', expect.any(String)]);
    const group = root.querySelector('[data-panel-summary]')!;
    expect([...group.children].map((c) => c.getAttribute('data-block'))).toEqual(['notice', 'meter', 'kv']);
    // Key metrics' shape: 4px seams, the notice a full-width lead with the card corner on top, small where it meets the tiles.
    expect(group.className.split(/\s+/)).toContain('gap-[4px]');
    const lead = group.children[0];
    expect(lead.className.split(/\s+/)).toEqual(expect.arrayContaining(['col-span-full', 'rounded-ss-card', 'rounded-se-card', 'rounded-es-small']));
    const meterCell = group.children[1].firstElementChild!;
    expect(meterCell.className.split(/\s+/)).toEqual(expect.arrayContaining(['rounded-ss-small', 'rounded-es-card']));
    // A percent of 100 names what it counts on the figure's baseline, never "of 100%".
    expect(within(group.children[1] as HTMLElement).getByText('98.7%')).toBeTruthy();
    expect(within(group.children[1] as HTMLElement).getByText('runs with no failure cluster')).toBeTruthy();
    expect(within(group.children[1] as HTMLElement).queryByText(/^of /)).toBeNull();
    // A table sits under its header: the title in Headline S and its row count; the longest words wrap to two lines.
    const heading = screen.getByRole('heading', { name: 'Failure clusters' });
    expect(heading.className).toContain('headline-small');
    expect(document.getElementById('b-0-count')?.textContent).toBe('1');
    const cause = within(screen.getByRole('table', { name: 'Failure clusters' })).getByText(/^Prompt v5/);
    expect(cause.className).toContain('line-clamp-2');
    expect(cause.getAttribute('title')).toBe('Prompt v5 no longer sends decline code 54 to ask_new_method');
    // A timeline sits under its title, one line per event.
    expect(screen.getByRole('heading', { name: 'Events' })).toBeTruthy();
    expect(document.getElementById('b-3-events')?.querySelectorAll('li')).toHaveLength(1);
  });

  it('lays a lone tile across the whole row, so it ends where its notice ends (`[panel blocks]` rule 1)', () => {
    render(
      <AgentPanelBlocks
        id="b"
        blocks={[
          { type: 'notice', tone: 'neutral', text: '1 recurring failure cluster in dev.' },
          { type: 'meter', title: 'Quality score', label: 'Runs with no failure cluster', value: 99.4, max: 100, unit: '%', detail: '2 of 326 dev runs fell in a cluster.' },
        ]}
      />,
    );

    const group = document.querySelector<HTMLElement>('[data-panel-summary]')!;
    expect(group.style.gridTemplateColumns).toBe('repeat(1, minmax(0, 1fr))');
    // The notice meets the tile along its whole bottom edge; the tile's bottom corners sit on the group's outline.
    expect(group.children[0].className.split(/\s+/)).toEqual(expect.arrayContaining(['rounded-es-small', 'rounded-ee-small']));
    const meterCell = group.children[1].firstElementChild!;
    expect(meterCell.className.split(/\s+/)).toEqual(expect.arrayContaining(['rounded-ss-small', 'rounded-se-small', 'rounded-es-card', 'rounded-ee-card']));
  });

  it.each([
    [5, 'USD', '$5.00'],
    [98.7, '%', '98.7%'],
    [1200, 'tokens', '1,200 tokens'],
    [0.125, undefined, '0.13'],
  ])('writes %s %s as %s', (value, unit, text) => {
    expect(meterNumber(value, unit)).toBe(text);
  });

  it('keeps only https links and skips a kind it does not know', () => {
    const notice = drawable({ type: 'notice', tone: 'neutral', text: 'x', link: { label: 'Go', url: 'javascript:alert(1)' } });
    const kv = drawable({ type: 'kv', items: [{ label: 'L', value: 'v', link: { label: 'Go', url: 'https://x.test/a' } }] });

    expect(notice).toEqual({ type: 'notice', tone: 'neutral', text: 'x', link: undefined });
    expect(kv).toEqual({ type: 'kv', items: [{ label: 'L', value: 'v', link: { label: 'Go', url: 'https://x.test/a' } }] });
    expect(drawable({ type: 'html', html: '<b>' } as unknown as PanelBlock)).toBeNull();
    expect(drawable({ type: 'meter', label: 'x', value: 1, max: 0 })).toBeNull();
    expect(
      drawable({
        type: 'scorecards',
        items: [
          { label: 'Published agents', value: 3, tab: 'agents' },
          { label: 'Bad reserved', value: 1, tab: 'overview' },
          { label: 'Bad syntax', value: 1, tab: 'Not A Tab' },
        ],
      }),
    ).toEqual({
      type: 'scorecards',
      items: [
        { label: 'Published agents', value: 3, tab: 'agents' },
        { label: 'Bad reserved', value: 1 },
        { label: 'Bad syntax', value: 1 },
      ],
    });
    expect(drawable({ type: 'meter', label: 'Agents', value: 2, max: 5, tab: 'agents' })).toEqual({
      type: 'meter',
      label: 'Agents',
      value: 2,
      max: 5,
      tab: 'agents',
    });
    expect(drawable({ type: 'meter', label: 'Agents', value: 2, max: 5, tab: 'overview' })).toEqual({
      type: 'meter',
      label: 'Agents',
      value: 2,
      max: 5,
    });
  });

  it('passes disabled to blockAction and rowAction buttons and updates on rerender', () => {
    const runBlock = vi.fn();
    const runConnection = vi.fn();
    const runRow = vi.fn();
    const blocks: PanelBlock[] = [
      { type: 'notice', tone: 'neutral', text: 'Goal configured.', action: { id: 'edit-goal' } },
      {
        type: 'connections',
        title: 'Connections',
        sources: [{ label: 'triage', state: 'connected' }],
        targets: [{ label: 'WhatsApp', state: 'available', action: { id: 'connect-wa' } }],
      },
      { type: 'table', title: 'Items', columns: ['Item'], rows: [['item-1']], action: { id: 'review', param: 'item' } },
    ];
    const blockActionFor = (disabled: boolean) => (a: { id: string }) => {
      if (a.id === 'edit-goal') return { label: 'Edit goal', run: runBlock, disabled };
      if (a.id === 'connect-wa') return { label: 'Connect', run: runConnection, disabled };
      return null;
    };
    const { rerender } = render(
      <AgentPanelBlocks
        id="b"
        blocks={blocks}
        blockAction={blockActionFor(true)}
        rowAction={(a) => (a.id === 'review' ? { label: 'Review', run: runRow, disabled: true } : null)}
      />,
    );

    const blockBtn = screen.getByRole('button', { name: 'Edit goal' });
    const connectionBtn = screen.getByRole('button', { name: 'Connect' });
    const rowBtn = screen.getByRole('button', { name: /Review/ });
    expect(blockBtn).toBeDisabled();
    expect(connectionBtn).toBeDisabled();
    expect(rowBtn).toBeDisabled();

    rerender(
      <AgentPanelBlocks
        id="b"
        blocks={blocks}
        blockAction={blockActionFor(false)}
        rowAction={(a) => (a.id === 'review' ? { label: 'Review', run: runRow, disabled: false } : null)}
      />,
    );
    expect(blockBtn).not.toBeDisabled();
    expect(connectionBtn).not.toBeDisabled();
    expect(rowBtn).not.toBeDisabled();
    fireEvent.click(blockBtn);
    fireEvent.click(connectionBtn);
    fireEvent.click(rowBtn);
    expect(runBlock).toHaveBeenCalledOnce();
    expect(runConnection).toHaveBeenCalledOnce();
    expect(runRow).toHaveBeenCalledOnce();
  });

  it('does not open the row link when clicking a disabled row action button or its cell', () => {
    const openLink = vi.fn();
    const runRow = vi.fn();
    render(
      <AgentPanelBlocks
        id="b"
        blocks={[
          {
            type: 'table',
            title: 'Items',
            columns: ['Item'],
            rows: [['item-1']],
            row_links: [{ agent: 'ivy', page: 'overview' }],
            action: { id: 'review', param: 'item' },
          },
        ]}
        openLink={openLink}
        rowAction={(a) => (a.id === 'review' ? { label: 'Review', run: runRow, disabled: true } : null)}
      />,
    );

    const rowBtn = screen.getByRole('button', { name: /Review/ });
    expect(rowBtn).toBeDisabled();
    fireEvent.click(rowBtn);
    fireEvent.click(rowBtn.closest('td')!);
    expect(openLink).not.toHaveBeenCalled();
    expect(runRow).not.toHaveBeenCalled();
  });

  it('runs an enabled row action on click without opening the row link and keeps Enter and Space off the row while ArrowDown reaches the table', () => {
    const openLink = vi.fn();
    const runRow = vi.fn();
    const seenKeys: string[] = [];
    render(
      <div onKeyDown={(e) => seenKeys.push(e.key)}>
        <AgentPanelBlocks
          id="b"
          blocks={[
            {
              type: 'table',
              title: 'Items',
              columns: ['Item'],
              rows: [['item-1'], ['item-2']],
              row_links: [{ agent: 'ivy', page: 'overview' }, { agent: 'oak', page: 'overview' }],
              action: { id: 'review', param: 'item' },
            },
          ]}
          openLink={openLink}
          rowAction={(a) => (a.id === 'review' ? { label: 'Review', run: runRow } : null)}
        />
      </div>,
    );

    const rowButtons = screen.getAllByRole('button', { name: /Review/ });
    const firstBtn = rowButtons[0];
    const secondBtn = rowButtons[1];
    fireEvent.click(firstBtn);
    expect(runRow).toHaveBeenCalledTimes(1);
    expect(openLink).not.toHaveBeenCalled();

    firstBtn.focus();
    fireEvent.keyDown(firstBtn, { key: 'Enter' });
    fireEvent.keyDown(firstBtn, { key: ' ' });
    expect(seenKeys).toEqual([]);
    expect(openLink).not.toHaveBeenCalled();

    fireEvent.keyDown(firstBtn, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(secondBtn);
    expect(seenKeys).toEqual(['ArrowDown']);
  });
});

describe('the page checks again what it draws', () => {
  const block = (raw: unknown) => drawable(raw as PanelBlock);

  it('keeps only string or finite number cells and items with string labels, titles and times', () => {
    expect(block({ type: 'kv', items: [{ label: 'A', value: 1 }, { label: 2, value: 'x' }, { label: 'B', value: { html: '<b>' } }, { label: 'C', value: Infinity }, 'junk'] })).toEqual({
      type: 'kv',
      items: [{ label: 'A', value: 1 }],
    });
    expect(block({ type: 'kv', items: [{ label: 'B', value: null }] })).toBeNull();
    expect(block({ type: 'table', columns: ['A', 7, 'B'], rows: [['x', NaN, 2, { a: 1 }, 'extra'], 'junk'] })).toEqual({
      type: 'table',
      columns: ['A', 'B'],
      rows: [['x', 2]],
    });
    expect(block({ type: 'timeline', items: [{ time: '2026-11-05T09:00:00Z', title: 'Woke', detail: 3, tone: 'loud' }, { time: 1, title: 'Bad' }] })).toEqual({
      type: 'timeline',
      items: [{ time: '2026-11-05T09:00:00Z', title: 'Woke' }],
    });
  });

  it("keeps a table's row action only when its id and param fit the actions contract", () => {
    const table = (action: unknown) => block({ type: 'table', columns: ['A'], rows: [['x']], action });
    expect(table({ id: 'add-agent', param: 'template' })).toEqual({ type: 'table', columns: ['A'], rows: [['x']], action: { id: 'add-agent', param: 'template' } });
    for (const bad of ['add-agent', { id: 'Add Agent', param: 'template' }, { id: 'add-agent', param: 'Template' }, { id: 'add-agent' }, null]) {
      expect(table(bad)).toEqual({ type: 'table', columns: ['A'], rows: [['x']] });
    }
  });

  it("keeps each row's key and link with its row, and drops a link that is no ACC page", () => {
    expect(
      block({
        type: 'table',
        columns: ['A'],
        rows: [['x'], 'junk', ['y'], ['z']],
        row_keys: ['kx', 'kjunk', 'ky', 'kz'],
        row_links: [{ agent: 'ivy', page: 'traces', trace: 't1' }, null, { url: 'https://evil.test' }, { agent: 'oak', page: 'javascript:alert(1)' }],
      }),
    ).toEqual({ type: 'table', columns: ['A'], rows: [['x'], ['y'], ['z']], row_keys: ['kx', 'ky', 'kz'], row_links: [{ agent: 'ivy', page: 'traces', trace: 't1' }, null, null] });
    // Lists that don't have one entry per row are dropped.
    expect(block({ type: 'table', columns: ['A'], rows: [['x']], row_keys: ['a', 'b'], row_links: 'nope' })).toEqual({ type: 'table', columns: ['A'], rows: [['x']] });
  });

  it("keeps a row link to a panel of the extension, with or without an item, and drops any mix of the two forms", () => {
    const rows = [['a'], ['b'], ['c'], ['d'], ['e'], ['f'], ['g'], ['h'], ['i'], ['j'], ['k']];
    const kept = block({
      type: 'table',
      columns: ['A'],
      rows,
      row_links: [
        { agent: 'ivy', panel: 'insights', item: 'ins-1' },
        { agent: 'ivy', panel: 'insights' },
        { agent: 'ivy', panel: 'insights', page: 'traces' },
        { agent: 'ivy', panel: 'insights', trace: 't1' },
        { agent: 'ivy', item: 'ins-1' },
        { agent: 'ivy', panel: 'traces' },
        { agent: 'ivy', panel: 'insights', item: 'a/b' },
        { agent: 'ivy', panel: 'Insights' },
        { agent: 'ivy', panel: 'insights', item: 'a..b' },
        { agent: 'ivy', panel: 'insights', item: '' },
        { agent: 'ivy', panel: 'x'.repeat(41) },
      ],
    });

    expect(kept?.type === 'table' && kept.row_links).toEqual([
      { agent: 'ivy', panel: 'insights', item: 'ins-1' },
      { agent: 'ivy', panel: 'insights' },
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
    ]);
  });

  it('cuts rows, items and columns to the caps core keeps', () => {
    const many = (n: number, make: (i: number) => unknown) => Array.from({ length: n }, (_, i) => make(i));
    const table = block({ type: 'table', columns: many(10, (i) => `c${i}`), rows: many(60, () => many(10, (i) => i)) });
    const timeline = block({ type: 'timeline', items: many(120, () => ({ time: '2026-11-05T09:00:00Z', title: 'Turn' })) });
    const kv = block({ type: 'kv', items: many(30, (i) => ({ label: `L${i}`, value: i })) });

    expect(table?.type === 'table' && [table.columns.length, table.rows.length, table.rows[0].length]).toEqual([PANEL_CAPS.columns, PANEL_CAPS.rows, PANEL_CAPS.columns]);
    expect(timeline?.type === 'timeline' && timeline.items.length).toBe(PANEL_CAPS.timelineItems);
    expect(kv?.type === 'kv' && kv.items.length).toBe(PANEL_CAPS.kvItems);
  });

  it('shows a value link under its own label, beside the value', () => {
    render(<AgentPanelBlocks id="b" blocks={[{ type: 'kv', items: [{ label: 'Policy', value: '$5 per agent', link: { label: 'Open the policy', url: 'https://x.test/policy' } }] }]} />);

    expect(screen.getByRole('link', { name: /Open the policy/ }).getAttribute('href')).toBe('https://x.test/policy');
    expect(screen.getByText('$5 per agent')).toBeTruthy();
  });

  it('draws scorecards with sparklines and allowlisted logos on table and timeline rows', () => {
    const { container } = render(
      <AgentPanelBlocks
        id="b"
        blocks={[
          {
            type: 'scorecards',
            items: [
              { label: 'Turns (24 h)', value: 5, unit: 'turns', detail: '5 ok · 0 failed', tone: 'positive', sparkline: [0, 1, 4], points: ['19:00', '20:00', '21:00'] },
              { label: 'First reply', value: '2.7 s', unit: 'p50', detail: 'p95 4.3 s' },
            ],
          },
          {
            type: 'table',
            title: 'Active channels',
            columns: ['Channel', 'Turns'],
            rows: [['Slack', 5]],
            row_icons: ['symbol:forum'],
            row_tones: ['positive'],
          },
          {
            type: 'timeline',
            title: 'Recent turns',
            items: [{ time: '2026-11-17T21:05:00Z', title: 'Slack DM · ok', detail: 'first reply 2.7 s', tone: 'positive', icon: 'symbol:forum' }],
          },
        ]}
      />,
    );

    expect(screen.getByText('Turns (24 h)')).toBeTruthy();
    // Redundant header unit ('turns') and ok/failed split ('5 ok · 0 failed') are dropped at the scorecard boundary.
    expect(screen.getByRole('img', { name: 'Turns (24 h): 5' })).toBeTruthy();
    expect(screen.queryByText('turns')).toBeNull();
    expect(screen.queryByText('5 ok · 0 failed')).toBeNull();
    // Non-redundant unit ('p50') and second metric ('p95 4.3 s') stay intact.
    expect(screen.getByText('p50')).toBeTruthy();
    expect(screen.getByText('p95 4.3 s')).toBeTruthy();
    const marks = Array.from(container.querySelectorAll('[data-extension-mark]')).map((el) =>
      el.getAttribute('data-extension-mark'),
    );
    expect(marks).toEqual(['forum', 'forum']);
  });

  it('sanitizes scorecards and drops disallowed icons or malformed sparklines', () => {
    expect(
      block({
        type: 'scorecards',
        items: [
          { label: 'OK', value: 4, sparkline: [1, 2], points: ['a', 'b'] },
          { label: 'BadSpark', value: 1, sparkline: [1], points: ['a'] },
          { label: 'BadPts', value: 2, sparkline: [1, 2], points: ['only-one'] },
        ],
      }),
    ).toEqual({
      type: 'scorecards',
      items: [
        { label: 'OK', value: 4, sparkline: [1, 2], points: ['a', 'b'] },
        { label: 'BadSpark', value: 1 },
        { label: 'BadPts', value: 2, sparkline: [1, 2] },
      ],
    });
    expect(
      block({
        type: 'table',
        columns: ['Channel'],
        rows: [['Slack'], ['Unknown']],
        row_icons: ['symbol:forum', '../evil'],
        row_tones: ['positive', 'loud'],
      }),
    ).toEqual({
      type: 'table',
      columns: ['Channel'],
      rows: [['Slack'], ['Unknown']],
      row_icons: ['symbol:forum', null],
      row_tones: ['positive', null],
    });
  });

  it('draws a connections pipeline with sources, via, targets, whatsapp icon, and bounded available overflow', () => {
    const run = vi.fn();
    const { container } = render(
      <AgentPanelBlocks
        id="b"
        blockAction={(a) => (a.id === 'connect-wa' ? { label: 'Connect', run } : null)}
        blocks={[
          {
            type: 'connections',
            title: 'Connections',
            sources: [
              { label: 'github', detail: 'Agent · A2A', state: 'connected' },
              { label: 'triage', detail: 'Agent · ADK', state: 'connected' },
            ],
            via: {
              label: 'shared-gw',
              detail: 'us-central1',
              state: 'connected',
              metric: 'ready',
              link: { label: 'Cloud Run', url: 'https://console.cloud.google.com/run' },
            },
            targets: [
              { label: 'Slack', icon: 'symbol:forum', state: 'connected', metric: '5 turns' },
              { label: 'Google Chat', icon: 'symbol:chat_bubble', state: 'available' },
              { label: 'Microsoft Teams', icon: 'symbol:groups', state: 'available' },
              { label: 'WhatsApp', icon: 'symbol:phone', state: 'available', action: { id: 'connect-wa' } },
              { label: 'Extra 1', state: 'available' },
              { label: 'Extra 2', state: 'available' },
            ],
          },
        ]}
      />,
    );

    expect(screen.getByRole('heading', { name: 'Connections' })).toBeTruthy();
    expect(screen.getByText('github')).toBeTruthy();
    expect(screen.getByText('triage')).toBeTruthy();
    expect(screen.getByText('shared-gw')).toBeTruthy();
    expect(screen.getByText('5 turns')).toBeTruthy();
    const marks = Array.from(container.querySelectorAll('[data-extension-mark]')).map((el) =>
      el.getAttribute('data-extension-mark'),
    );
    expect(marks).toContain('phone');
    // Only 4 available targets show inline; the 5th is behind the toggle.
    expect(screen.getByText('Extra 1')).toBeTruthy();
    expect(screen.queryByText('Extra 2')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show more' }));
    expect(screen.getByText('Extra 2')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
    expect(run).toHaveBeenCalledOnce();
  });

  it('keeps notices first and renders visual hero blocks before trailing joined kv tiles with concise section titles', () => {
    render(
      <AgentPanelBlocks
        id="h"
        blocks={[
          { type: 'connections', sources: [{ label: 'github' }], targets: [{ label: 'Slack', icon: 'symbol:forum' }] },
          { type: 'scorecards', items: [{ label: 'Turns', value: 5 }] },
          { type: 'notice', tone: 'warning', text: 'Ephemeral store.' },
          { type: 'kv', title: 'Gateway', items: [{ label: 'Name', value: 'github-channels' }] },
          { type: 'kv', title: 'Runtime', items: [{ label: 'Protocol', value: 'A2A' }] },
        ]}
      />,
    );

    const root = document.getElementById('h')!;
    // Notice leads, then Connections -> Key metrics -> Configuration (holding the 2 joined kv tiles with h3 titles).
    expect(root.children).toHaveLength(4);
    expect(root.children[0].id).toBe('h-summary');
    expect([...root.querySelectorAll('h2')].map((h) => h.textContent)).toEqual(['Connections', 'Key metrics', 'Configuration']);
    expect([...root.querySelectorAll('h3')].map((h) => h.textContent)).toEqual(['Gateway', 'Runtime']);
    expect(root.querySelector('#h-tiles-3')?.querySelectorAll('[data-block="kv"]')).toHaveLength(2);
  });

  it('sanitizes connections blocks and drops invalid icons, states, and links', () => {
    expect(
      block({
        type: 'connections',
        title: 'Routes',
        sources: [{ label: 'a', state: 'connected' }, { label: '' }],
        via: { label: 'gw', link: { label: 'Bad', url: 'javascript:alert(1)' } },
        targets: [
          { label: 'Slack', icon: 'symbol:phone', state: 'available' },
          { label: 'Bad', icon: '../evil', state: 'loud', action: { id: 'Bad Id' } },
        ],
      }),
    ).toEqual({
      type: 'connections',
      title: 'Routes',
      sources: [{ label: 'a', state: 'connected' }],
      via: { label: 'gw' },
      targets: [
        { label: 'Slack', icon: 'symbol:phone', state: 'available' },
        { label: 'Bad' },
      ],
    });
    expect(block({ type: 'connections', sources: [], targets: [{ label: 'x' }] })).toBeNull();
    // Explicit edges are validated against bounds, deduplicated, and sanitized.
    expect(
      block({
        type: 'connections',
        sources: [{ label: 'Slack', icon: 'symbol:forum' }],
        targets: [{ label: 'checkout_assistant' }, { label: 'order_status_bot' }],
        edges: [
          { source: 0, target: 1, state: 'connected' },
          { source: 0, target: 1, state: 'error' },
          { source: 0, target: 9 },
          { source: -1, target: 0 },
          { source: 0, target: 0, state: 'bogus' },
        ],
      }),
    ).toEqual({
      type: 'connections',
      sources: [{ label: 'Slack', icon: 'symbol:forum' }],
      targets: [{ label: 'checkout_assistant' }, { label: 'order_status_bot' }],
      edges: [
        { source: 0, target: 1, state: 'connected' },
        { source: 0, target: 0 },
      ],
    });
  });

  it('highlights connected nodes and dims unrelated nodes on pointer hover and keyboard focus', () => {
    const { container } = render(
      <AgentPanelBlocks
        id="conn"
        blocks={[
          {
            type: 'connections',
            sources: [
              { label: 'Slack', icon: 'slack', state: 'connected', metric: '2 agents' },
              { label: 'Google Chat', icon: 'google-chat', state: 'connected', metric: '1 agent' },
            ],
            targets: [
              { label: 'checkout_assistant', state: 'connected' },
              { label: 'order_status_bot', state: 'connected' },
              { label: 'returns_assistant', state: 'connected' },
            ],
            edges: [
              { source: 0, target: 0, state: 'connected' },
              { source: 0, target: 1, state: 'connected' },
              { source: 1, target: 2, state: 'connected' },
            ],
          },
        ]}
      />,
    );

    const slack = container.querySelector('#conn-0-source-0')!;
    const chat = container.querySelector('#conn-0-source-1')!;
    const checkout = container.querySelector('#conn-0-target-0')!;
    const orders = container.querySelector('#conn-0-target-1')!;
    const returns = container.querySelector('#conn-0-target-2')!;

    // Hover Slack: Slack + checkout_assistant + order_status_bot active; Google Chat + returns_assistant dimmed.
    fireEvent.pointerEnter(slack);
    expect(slack.getAttribute('data-connection-highlight')).toBe('active');
    expect(checkout.getAttribute('data-connection-highlight')).toBe('active');
    expect(orders.getAttribute('data-connection-highlight')).toBe('active');
    expect(chat.getAttribute('data-connection-highlight')).toBe('dimmed');
    expect(returns.getAttribute('data-connection-highlight')).toBe('dimmed');

    // Leave restores all nodes to rest state.
    fireEvent.pointerLeave(slack);
    expect(slack.getAttribute('data-connection-highlight')).toBeNull();
    expect(chat.getAttribute('data-connection-highlight')).toBeNull();

    // Keyboard focus on returns_assistant highlights returns_assistant + Google Chat and dims the rest.
    fireEvent.focus(returns);
    expect(returns.getAttribute('data-connection-highlight')).toBe('active');
    expect(chat.getAttribute('data-connection-highlight')).toBe('active');
    expect(slack.getAttribute('data-connection-highlight')).toBe('dimmed');
    expect(checkout.getAttribute('data-connection-highlight')).toBe('dimmed');
    expect(orders.getAttribute('data-connection-highlight')).toBe('dimmed');
  });

  it('draws scorecards through StatusCard cells consistent with Home and wires tab drill links', () => {
    const onOpen = vi.fn();
    const { container } = render(
      <AgentPanelBlocks
        id="sc"
        openTab={(tab) => (tab === 'agents' ? { href: '#/extensions/agent-channels?tab=agents', label: 'Open Agents', onOpen } : null)}
        blocks={[
          {
            type: 'scorecards',
            items: [
              { label: 'Published agents', value: 3, tone: 'positive', tab: 'agents' },
              { label: 'Undelivered replies (24 h)', value: 2, tone: 'warning' },
            ],
          },
        ]}
      />,
    );

    // Every scorecard uses StatusCard frame="cell" (Display M figure, inline warning/error mark only — no positive dot).
    expect(container.querySelectorAll('[data-acc-status-size="xl"]')).toHaveLength(2);
    expect(container.querySelector('#sc-0-item-0-mark')).toBeNull();
    expect(container.querySelector('#sc-0-item-1-mark')).not.toBeNull();
    const link = screen.getByRole('link', { name: /3, Open Agents/ });
    fireEvent.click(link);
    expect(onOpen).toHaveBeenCalledOnce();
  });

  it('uses Fleet map blue for connected edges and omits redundant green dots on connected nodes and healthy table rows', () => {
    expect(CONNECTION_EDGE_STROKE.connected.stroke).toBe('var(--acc-map-stage-4)');
    const { container } = render(
      <AgentPanelBlocks
        id="blue-conn"
        blocks={[
          {
            type: 'connections',
            title: 'Connections',
            sources: [
              { label: 'Google Chat', icon: 'symbol:chat_bubble', state: 'connected', metric: '665 turns' },
              { label: 'Slack', icon: 'symbol:forum', state: 'warning', metric: '12 turns' },
              { label: 'WhatsApp', icon: 'symbol:phone', state: 'available' },
            ],
            via: { label: 'returns-gw', detail: 'us-central1', state: 'connected' },
            targets: [{ label: 'returns_assistant', detail: 'A2A', state: 'connected' }],
          },
          {
            type: 'table',
            title: 'Channel activity',
            columns: ['Channel', 'Turns'],
            rows: [
              ['Google Chat', 665],
              ['Slack', 12],
            ],
            row_icons: ['symbol:chat_bubble', 'symbol:forum'],
            row_tones: ['positive', 'warning'],
          },
        ]}
      />,
    );

    // Connected nodes omit green dots; warning nodes keep their anomaly dot.
    expect(container.querySelector('#blue-conn-0-source-0 [data-tone]')).toBeNull();
    expect(container.querySelector('#blue-conn-0-via [data-tone]')).toBeNull();
    expect(container.querySelector('#blue-conn-0-target-0 [data-tone]')).toBeNull();
    expect(container.querySelector('#blue-conn-0-source-1 [data-tone="warning"]')).not.toBeNull();
    expect(container.querySelectorAll('[data-tone="positive"]')).toHaveLength(0);
    // Legend swatch uses Fleet map blue, never green.
    const legendLine = container.querySelector('[data-block="connections"] line');
    expect(legendLine?.getAttribute('stroke')).toBe('var(--acc-map-stage-4)');
    // Healthy table row omits green dot; warning row keeps warning dot.
    expect(container.querySelector('#blue-conn-1-row-0 [data-tone]')).toBeNull();
    expect(container.querySelector('#blue-conn-1-row-1 [data-tone="warning"]')).not.toBeNull();
  });
});

describe('a line with an action', () => {
  const blocks: PanelBlock[] = [
    { type: 'notice', tone: 'warning', text: '2 approvals waiting.', action: { id: 'approve' } },
    { type: 'kv', items: [{ label: 'Build', value: 'Older build', action: { id: 'move-to-latest' } }, { label: 'Harness', value: 'ADK' }] },
  ];

  it('draws a button beside the line when the page can run the action, and runs it', () => {
    const run = vi.fn();
    render(<AgentPanelBlocks id="b" blocks={blocks} blockAction={(a) => (a.id === 'approve' ? { label: 'Approve', run } : null)} />);

    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    expect(run).toHaveBeenCalledOnce();
    // The page doesn't offer Move to latest: its line stays plain text.
    expect(screen.queryByRole('button', { name: 'Move to latest' })).toBeNull();
    expect(screen.getByText('Older build')).toBeTruthy();
  });

  it('draws no action button on a page that runs no action', () => {
    render(<AgentPanelBlocks id="b" blocks={blocks} />);
    // The summary is a fixed group like Key metrics: no grip, no button.
    expect(screen.queryAllByRole('button')).toEqual([]);
  });

  it('keeps an action ref that fits the actions contract, and drops one that does not', () => {
    const kept = drawable({ type: 'notice', tone: 'neutral', text: 'x', action: { id: 'approve' } });
    expect(kept).toMatchObject({ action: { id: 'approve' } });
    expect(drawable({ type: 'notice', tone: 'neutral', text: 'x', action: { id: 'Not An Id' } })).not.toHaveProperty('action');
    expect(drawable({ type: 'kv', items: [{ label: 'a', value: 'b', action: { id: 'end' } }] })).toMatchObject({ items: [{ action: { id: 'end' } }] });
  });
});

describe('a panel covers the tab with its id', () => {
  const panels = [{ extension: 'fakefleet', id: 'budget', title: 'Budget', placement: { mode: 'agent' as const, group: 'operate' } }];

  it.each([
    [{ id: 'budget', extension: 'fakefleet' }, false],
    [{ id: 'budget', extension: 'other' }, true],
    [{ id: 'session', extension: 'fakefleet' }, true],
  ])('tab %o stays a link: %s', (tab, kept) => {
    expect(uncoveredTabs([tab], panels).length === 1).toBe(kept);
  });
});

describe('an agent’s page of an extension', () => {
  it('draws the body and the hub notes, and refreshes on request past the hub cache', async () => {
    const client = serve(async () => withBody([{ type: 'notice', tone: 'neutral', text: 'Fine.' }], ['Skipped block 1 of panel budget: tone must be one of neutral.']));
    renderPage(`/agents/ivy${ROUTES.DEV_TOOLS_ADK_EXT}/${FAKE_FLEET.name}/budget`);

    expect(await screen.findByText('Fine.')).toBeTruthy();
    expect(screen.getByText(/Skipped block 1/)).toBeTruthy();
    const row = { target: FAKE_FLEET.target, fleet: FLEET_WHERE };
    expect(client.getAgentPanel).toHaveBeenCalledWith('ivy', 'budget', row, expect.anything());
    fireEvent.click(document.getElementById('adk-extension-entry-refresh')!);
    await vi.waitFor(() => expect(client.getAgentPanel).toHaveBeenCalledTimes(2));
    expect(client.getAgentPanel).toHaveBeenLastCalledWith('ivy', 'budget', { ...row, refresh: true }, expect.anything());
  });

  it("opens in the extension's page, named after the extension and tagged as one", async () => {
    serve(async () => withBody([{ type: 'notice', tone: 'neutral', text: 'Fine.' }]));
    renderPage(`/agents/ivy${ROUTES.DEV_TOOLS_ADK_EXT}/${FAKE_FLEET.name}/budget`);

    expect(await screen.findByRole('heading', { level: 1, name: FAKE_FLEET.label })).toBeTruthy();
    await waitFor(() => expect(document.getElementById('adk-extension-entry-tag')?.textContent).toBe('Extension'));
    expect(await screen.findByText('Fine.')).toBeTruthy();
    expect(document.getElementById('adk-agent-panel-tag')).toBeNull();
  });

  it('says why a read failed and tries again', async () => {
    const client = serve(async () => {
      throw new HubError('its hook took longer than 20s.', 502, 'command_failed');
    });
    renderPage(`/agents/ivy${ROUTES.DEV_TOOLS_ADK_EXT}/${FAKE_FLEET.name}/budget`);

    expect((await screen.findByRole('alert')).textContent).toContain('Couldn’t read the page: its hook took longer than 20s.');
    fireEvent.click(document.getElementById('adk-extension-entry-panel-error-retry')!);
    await vi.waitFor(() => expect(client.getAgentPanel).toHaveBeenCalledTimes(2));
  });

  it("says it couldn't read the extension, with Refresh, when its hook timed out, never that the page isn't there", async () => {
    const unread = [{ source: 'fakefleet', label: 'Fake Fleet', fleet: null, reason: 'its hook took longer than 20s.' }];
    const client = serve(async () => ({ ...servedPanel(FAKE_FLEET, 'ivy', 'tasks'), notes: ['Skipped panel tasks of extension fakefleet: its hook took longer than 20s.'], unread }));
    renderPage(`/agents/ivy${ROUTES.DEV_TOOLS_ADK_EXT}/${FAKE_FLEET.name}/tasks`);

    expect((await screen.findByRole('alert')).textContent).toContain('Couldn’t read Fake Fleet: its hook took longer than 20s.');
    expect(screen.queryByText('This page isn’t available')).toBeNull();
    fireEvent.click(document.getElementById('adk-extension-entry-panel-error-retry')!);
    await vi.waitFor(() => expect(client.getAgentPanel).toHaveBeenCalledTimes(2));
  });

  it("says the page isn't available, with the hub's reason in place of its own", async () => {
    serve(async () => ({ ...servedPanel(FAKE_FLEET, 'ivy', 'nope'), notes: ['Extension fakefleet has no panel budget for ivy.'] }));
    renderPage(`/agents/ivy${ROUTES.DEV_TOOLS_ADK_EXT}/${FAKE_FLEET.name}/budget`);

    expect(await screen.findByText('This page isn’t available')).toBeTruthy();
    expect(screen.getByText('Extension fakefleet has no panel budget for ivy.')).toBeTruthy();
    expect(screen.queryByText('The Fake Fleet extension has no such page for ivy.')).toBeNull();
  });

  it('says the extension has no such page when the hub gives no reason', async () => {
    serve(async () => servedPanel(FAKE_FLEET, 'ivy', 'nope'));
    renderPage(`/agents/ivy${ROUTES.DEV_TOOLS_ADK_EXT}/${FAKE_FLEET.name}/budget`);

    expect(await screen.findByText('The Fake Fleet extension has no such page for ivy.')).toBeTruthy();
  });

  it('says the actions are unavailable in an agent-scoped entry, with Try again, when the actions read fails', async () => {
    const client = serve(async () => withBody([{ type: 'notice', tone: 'neutral', text: 'Fine.' }]));
    const actions = vi.fn(async () => {
      throw new HubError('hub down', 502, 'command_failed');
    });
    client.listAgentActions = actions;
    renderPage(`/agents/ivy${ROUTES.DEV_TOOLS_ADK_EXT}/${FAKE_FLEET.name}/budget`);

    expect(await screen.findByText('Fine.')).toBeTruthy();
    await waitFor(() => expect(document.getElementById('adk-extension-entry-actions-error')?.textContent).toContain('Actions unavailable'));
    expect(document.getElementById('adk-extension-entry-actions-off')).toBeNull();
    fireEvent.click(document.getElementById('adk-extension-entry-actions-retry')!);
    await vi.waitFor(() => expect(actions.mock.calls.length).toBeGreaterThan(1));
  });

  it('says no extension serves an agent it has no row for, and asks for no panel', async () => {
    const client = serve(async () => withBody([]));
    renderPage(`/agents/ghost${ROUTES.DEV_TOOLS_ADK_EXT}/${FAKE_FLEET.name}/budget`);

    expect(await screen.findByText(/doesn’t serve ghost/)).toBeTruthy();
    expect(client.getAgentPanel).not.toHaveBeenCalled();
  });
});

describe('the breadcrumb leaf of an item page', () => {
  it('is the body title, else the key, else the worded key, so it never repeats the panel title', () => {
    expect(itemCrumbLabel('Insights', 'Slow replies', 'ins-1')).toBe('Slow replies');
    expect(itemCrumbLabel('Insights', undefined, 'ins-1')).toBe('ins-1');
    expect(itemCrumbLabel('Insights', 'Insights', 'ins-1')).toBe('ins-1');
    expect(itemCrumbLabel('Insights', 'Insights', 'Insights')).toBe('Item Insights');
  });
});

describe('the page of one item of a panel', () => {
  const INSIGHTS = { extension: FAKE_FLEET.name, id: 'insights', title: 'Insights', placement: { mode: 'agent' as const, group: 'operate' } };
  const row = { target: FAKE_FLEET.target, fleet: FLEET_WHERE };
  const listBody = (): AgentPanelsDoc => ({
    ...servedPanel(FAKE_FLEET, 'ivy', 'insights'),
    panel: {
      extension: FAKE_FLEET.name,
      id: 'insights',
      title: 'Insights',
      blocks: [{ type: 'table', title: 'Open insights', columns: ['Insight'], rows: [['Slow replies']], row_links: [{ agent: 'ivy', panel: 'insights', item: 'ins-1' }] }],
    },
  });
  const itemBody = (): AgentPanelsDoc => ({
    ...servedPanel(FAKE_FLEET, 'ivy', 'insights'),
    panel: { extension: FAKE_FLEET.name, id: 'insights', title: 'Slow replies', blocks: [{ type: 'notice', tone: 'warning', text: 'Replies took 9 s.' }] },
  });
  const serveInsights = (answer: (query?: AgentPanelQuery) => AgentPanelsDoc) => {
    return serve(async (_agent, _id, query) => answer(query), {
      listAgentPanels: async (agent: string) => {
        const doc = servedPanels(FAKE_FLEET, agent);
        return { ...doc, panels: [...doc.panels, INSIGHTS] };
      },
    });
  };
  const insightsAddress = `/agents/ivy${ROUTES.DEV_TOOLS_ADK_EXT}/${FAKE_FLEET.name}/insights`;

  it("opens from a row's link, reads the panel with the item, titles the page with the item and keeps the panel's tab selected", async () => {
    const client = serveInsights((query) => (query?.item ? itemBody() : listBody()));
    renderPage(insightsAddress);

    fireEvent.click(await screen.findByText('Slow replies'));

    expect(await screen.findByText('Replies took 9 s.')).toBeTruthy();
    expect(client.getAgentPanel).toHaveBeenLastCalledWith('ivy', 'insights', { ...row, item: 'ins-1' }, expect.anything());
    expect(screen.getByRole('heading', { level: 1, name: 'Slow replies' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Insights' }).getAttribute('aria-selected')).toBe('true');
    // No list body under the item's address.
    expect(screen.queryByText('Open insights')).toBeNull();
  });

  it('replaces the body and heading when ?item= changes to another item on a mounted page', async () => {
    const secondBody = (): AgentPanelsDoc => ({
      ...servedPanel(FAKE_FLEET, 'ivy', 'insights'),
      panel: { extension: FAKE_FLEET.name, id: 'insights', title: 'Tool retries', blocks: [{ type: 'notice', tone: 'neutral', text: 'Retried 4 times.' }] },
    });
    const SwitchItemButton: React.FC<{ to: string }> = ({ to }) => {
      const navigate = useNavigate();
      return (
        <button type="button" data-testid="switch-item" onClick={() => navigate(to)}>
          switch
        </button>
      );
    };
    const client = serveInsights((query) => (query?.item === 'ins-2' ? secondBody() : query?.item ? itemBody() : listBody()));
    renderPage(`${insightsAddress}?item=ins-1`, <SwitchItemButton to={`${insightsAddress}?item=ins-2`} />);

    expect(await screen.findByText('Replies took 9 s.')).toBeTruthy();
    fireEvent.click(screen.getByTestId('switch-item'));

    expect(await screen.findByText('Retried 4 times.')).toBeTruthy();
    expect(screen.queryByText('Replies took 9 s.')).toBeNull();
    expect(screen.getByRole('heading', { level: 1, name: 'Tool retries' })).toBeTruthy();
    expect(screen.getByTestId('trail').textContent).toBe('Home / ivy / Insights / Tool retries');
    expect(client.getAgentPanel).toHaveBeenLastCalledWith('ivy', 'insights', { ...row, item: 'ins-2' }, expect.anything());
  });

  it('refreshes the same item past the hub cache', async () => {
    const client = serveInsights((query) => (query?.item ? itemBody() : listBody()));
    renderPage(`${insightsAddress}?item=ins-1`);

    expect(await screen.findByText('Replies took 9 s.')).toBeTruthy();
    fireEvent.click(document.getElementById('adk-extension-entry-refresh')!);

    await vi.waitFor(() => expect(client.getAgentPanel).toHaveBeenCalledTimes(2));
    expect(client.getAgentPanel).toHaveBeenLastCalledWith('ivy', 'insights', { ...row, item: 'ins-1', refresh: true }, expect.anything());
  });

  it('hands the item page to the top bar: the trail reads Home / agent / panel / item, and Back opens the panel without the item', async () => {
    const client = serveInsights((query) => (query?.item ? itemBody() : listBody()));
    renderPage(`${insightsAddress}?target=${FAKE_FLEET.target}&fleet=${encodeURIComponent(FLEET_WHERE)}&item=ins-1`);

    expect(await screen.findByText('Replies took 9 s.')).toBeTruthy();
    expect(screen.getByTestId('trail').textContent).toBe('Home / ivy / Insights / Slow replies');
    // The page draws no way up of its own: the bar's Back (here the test helper) is the only one.
    expect(screen.queryByRole('button', { name: /^Back to/ })).toBeNull();
    expect(screen.queryByRole('link', { name: /^Back to/ })).toBeNull();
    expect(document.querySelector('[id$="back-to-panel"]')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));

    expect(await screen.findByText('Open insights')).toBeTruthy();
    expect(client.getAgentPanel).toHaveBeenLastCalledWith('ivy', 'insights', row, expect.anything());
    expect(screen.getByTestId('where').textContent).toBe(`/agents/ivy${ROUTES.DEV_TOOLS_ADK_EXT}/${FAKE_FLEET.name}/insights?fleet=${FLEET_WHERE}&target=${FAKE_FLEET.target}`);
    expect(screen.getByTestId('trail').textContent).toBe('Home / ivy');
    expect(screen.getByRole('heading', { level: 1, name: FAKE_FLEET.label })).toBeTruthy();
  });

  it('draws the whole item title as the h1 on its own lines, with the controls on the line below and no tag', async () => {
    const label = 'calls file_expense with a category the policy does not allow, after the agent was told twice to use the travel category';
    serveInsights((query) => (query?.item ? { ...itemBody(), panel: { ...itemBody().panel!, title: label } } : listBody()));
    renderPage(`${insightsAddress}?item=ins-1`);

    const h1 = await screen.findByRole('heading', { level: 1, name: label });
    // Unclamped wrap: no line limit, no truncation, no cut text in a title attribute.
    expect(h1.getAttribute('data-sdk-title-wrap')).toBe('unclamped');
    expect(h1.className).not.toMatch(/line-clamp|truncate|whitespace-nowrap/);
    expect(h1.hasAttribute('title')).toBe(false);
    expect(h1.textContent).toBe(label);
    // The header has no row that shares the title's line: the controls follow the h1.
    const header = h1.closest('[data-sdk-pattern="page-header"]')!;
    expect(header.querySelector('[data-sdk-part="page-header-row"]')).toBeNull();
    expect(h1.nextElementSibling).toBe(header.querySelector('[data-adk-header-controls]'));
    expect(document.getElementById('adk-extension-entry-tag')).toBeNull();
    expect(screen.getByTestId('trail').textContent).toBe(`Home / ivy / Insights / ${label}`);
  });

  it('draws an item title of exactly 200 characters whole in the h1', async () => {
    const title200 = 'a'.repeat(200);
    serveInsights((query) => (query?.item ? { ...itemBody(), panel: { ...itemBody().panel!, title: title200 } } : listBody()));
    renderPage(`${insightsAddress}?item=ins-1`);

    const h1 = await screen.findByRole('heading', { level: 1, name: title200 });
    expect(h1.textContent).toBe(title200);
    expect(h1.getAttribute('data-sdk-title-wrap')).toBe('unclamped');
    expect(h1.className).toContain('break-words');
    expect(h1.hasAttribute('title')).toBe(false);
  });

  it('keeps the way back to the panel when the item title repeats the panel title, naming the crumb by the key', async () => {
    const client = serveInsights((query) => (query?.item ? { ...itemBody(), panel: { ...itemBody().panel!, title: 'Insights' } } : listBody()));
    renderPage(`${insightsAddress}?item=ins-1`);

    expect(await screen.findByText('Replies took 9 s.')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1, name: 'Insights' })).toBeTruthy();
    expect(screen.getByTestId('trail').textContent).toBe('Home / ivy / Insights / ins-1');
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));

    expect(await screen.findByText('Open insights')).toBeTruthy();
    expect(client.getAgentPanel).toHaveBeenLastCalledWith('ivy', 'insights', row, expect.anything());
  });

  it('keeps the list page as it is: one title line with the tag and the controls beside it', async () => {
    serveInsights(() => listBody());
    renderPage(insightsAddress);

    expect(await screen.findByText('Open insights')).toBeTruthy();
    const h1 = screen.getByRole('heading', { level: 1, name: FAKE_FLEET.label });
    expect(h1.hasAttribute('data-sdk-title-wrap')).toBe(false);
    expect(h1.className).toContain('truncate');
    expect(h1.closest('[data-sdk-pattern="page-header"]')!.querySelector('[data-sdk-part="page-header-row"]')).toBeTruthy();
    expect(document.getElementById('adk-extension-entry-tag')).toBeTruthy();
    expect(screen.getByTestId('trail').textContent).toBe('Home / ivy');
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
  });

  it('says the page is not available when the hook has no such item, with no list body under its address, and keeps the way back in the trail', async () => {
    serveInsights((query) => (query?.item ? { ...servedPanel(FAKE_FLEET, 'ivy', 'nope'), notes: ['Extension fakefleet has no item gone of panel insights for ivy.'] } : listBody()));
    renderPage(`${insightsAddress}?item=gone`);

    expect(await screen.findByText('This page isn’t available')).toBeTruthy();
    expect(screen.getByText('Extension fakefleet has no item gone of panel insights for ivy.')).toBeTruthy();
    expect(screen.queryByText('Open insights')).toBeNull();
    // The entry's title holds the heading; the trail names the panel and the key, and Back opens the panel.
    expect(screen.getByRole('heading', { level: 1, name: 'Insights' })).toBeTruthy();
    expect(screen.getByTestId('trail').textContent).toBe('Home / ivy / Insights / gone');
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByText('Open insights')).toBeTruthy();
  });

  it.each(['a%2Fb', 'a..b', '-x'])('says the page is not available for an item key no item can have (%s), with no request and the way back in the trail', async (item) => {
    const client = serveInsights(() => listBody());
    renderPage(`${insightsAddress}?item=${item}`);

    expect(await screen.findByText('This page isn’t available')).toBeTruthy();
    expect(screen.getByText(/isn’t a valid item key/)).toBeTruthy();
    expect(screen.queryByText('Open insights')).toBeNull();
    expect(screen.getByTestId('trail').textContent).toMatch(/^Home \/ ivy \/ Insights \/ /);
    expect(screen.getByRole('button', { name: 'Back' })).toBeTruthy();
    expect(client.getAgentPanel).not.toHaveBeenCalled();
  });

  it('reads the panel itself when the address has no item', async () => {
    const client = serveInsights(() => listBody());
    renderPage(insightsAddress);

    expect(await screen.findByText('Open insights')).toBeTruthy();
    expect(client.getAgentPanel).toHaveBeenCalledWith('ivy', 'insights', row, expect.anything());
    expect(screen.queryByRole('button', { name: /^Back/ })).toBeNull();
  });
});

describe('Identity section on the agent page (#846)', () => {
  const identityEntry = `/agents/ivy${ROUTES.DEV_TOOLS_ADK_EXT}/substrate/identity?target=substrate&fleet=${encodeURIComponent(FLEET_WHERE)}`;
  const configEntry = `/agents/ivy${ROUTES.DEV_TOOLS_ADK_EXT}/substrate/configuration?target=substrate&fleet=${encodeURIComponent(FLEET_WHERE)}`;
  const identityPanels = (agent: string) => ({
    ...servedPanels(SUBSTRATE_AS_SERVED, agent),
    panels: [
      ...servedPanels(SUBSTRATE_AS_SERVED, agent).panels,
      { extension: 'substrate', id: 'configuration', title: 'Configuration', placement: { mode: 'agent' as const, group: 'operate' } },
      { extension: 'substrate', id: 'identity', title: 'Identity', placement: { mode: 'agent' as const, group: 'operate' } },
    ],
  });

  const makeIdentityPanel = (overrides: Partial<NonNullable<AgentPanelsDoc['panel']>['identity']> = {}): AgentPanelsDoc => ({
    ...servedPanel(SUBSTRATE_AS_SERVED, 'ivy', 'identity'),
    panel: {
      extension: 'substrate',
      id: 'identity',
      title: 'Identity',
      updated: '2026-11-15T12:00:00Z',
      blocks: [{ type: 'kv', items: [{ label: 'Runs as', value: 'ivy@example.com' }] }],
      identity: {
        kind: 'personal',
        runs_as: { mode: 'person', email: 'ivy@example.com', label: 'ivy@example.com' },
        presets: ['storage-read'],
        buckets: ['b1'],
        scopes: ['https://www.googleapis.com/auth/devstorage.read_only'],
        hosts: ['storage.googleapis.com'],
        who: 'Only you. Off when someone else drives it. Never in tasks.',
        is_owner: true,
        blocked: null,
        grant: {
          configured: true,
          granted: true,
          email: 'ivy@example.com',
          granted_at: 1_793_000_000,
          presets: ['storage-read'],
          scopes: ['https://www.googleapis.com/auth/devstorage.read_only'],
          broken_reason: null,
          broken_at: null,
        },
        preset_map: {
          'storage-read': {
            scope: 'https://www.googleapis.com/auth/devstorage.read_only',
            hosts: ['storage.googleapis.com'],
            label: 'Cloud Storage: Read',
          },
          'storage-write': {
            scope: 'https://www.googleapis.com/auth/devstorage.read_write',
            hosts: ['storage.googleapis.com'],
            label: 'Cloud Storage: Read and write',
          },
          'bigquery-read': {
            scope: 'https://www.googleapis.com/auth/cloud-platform.read-only',
            hosts: ['bigquery.googleapis.com'],
            label: 'BigQuery: Read',
          },
          'bigquery-write': {
            scope: 'https://www.googleapis.com/auth/bigquery',
            hosts: ['bigquery.googleapis.com'],
            label: 'BigQuery: Read and write',
          },
          everything: {
            scope: 'https://www.googleapis.com/auth/cloud-platform',
            hosts: ['oauth2.googleapis.com', '*.googleapis.com'],
            label: 'All of Google Cloud',
          },
        },
        token_events: [
          {
            time: '2026-11-15T10:00:00Z',
            kind: 'google_token_minted',
            title: 'Token minted',
            detail: 'scopes=devstorage.read_only',
            tone: 'positive',
          },
          {
            time: '2026-11-15T09:00:00Z',
            kind: 'google_token_refused',
            title: 'Token refused',
            detail: 'invalid_rapt',
            tone: 'warning',
          },
        ],
        ...overrides,
      },
    },
  });

  const setupRemote = async (
    panelDoc: AgentPanelsDoc,
    runAgentAction = vi.fn(async () => ({
      schema: 'agent-action-result/v1' as const,
      agent: 'ivy',
      extension: 'substrate',
      action: 'google-access',
      outcome: 'ok' as const,
      message: 'saved Google access settings for ivy',
    })),
  ) => {
    const baseSession = await fixtureSession();
    const client = createFakeHubClient({
      transport: 'http',
      getSession: async () => ({
        ...baseSession,
        host: 'remote',
        credential_source: 'iap_user',
        capabilities: { cloud_writes: false, extension_actions: ['substrate'] },
      }),
      listAgents: async () => ({ schema: 'agents-list/v1', rows: servedRows(SUBSTRATE_AS_SERVED) }),
      listAgentTabs: async (agent: string) => servedTabs(SUBSTRATE_AS_SERVED, agent),
      listAgentPanels: async (agent: string) => identityPanels(agent),
      getAgentPanel: async () => panelDoc,
      listAgentActions: async (agent: string) => servedActions(SUBSTRATE_AS_SERVED, agent),
      runAgentAction,
    });
    testHubClient = client;
    await refreshAccModeSession(testHubClient);
    testHubClient = client;
    return { client, runAgentAction };
  };

  it('shows runs as, shared access controls, Google grant, recent token activity, and Revoke confirm noting ACC sign-out', async () => {
    const { runAgentAction } = await setupRemote(makeIdentityPanel());
    renderPage(identityEntry);

    // Tab strip shows Identity next to Configuration, and body renders after getAgentPanel resolves.
    expect(await screen.findByRole('tab', { name: 'Identity' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Configuration' })).toBeTruthy();
    expect(await screen.findByText('Token minted')).toBeTruthy();

    // Grant card shows connected as, granted when, and Revoke button.
    expect(document.getElementById('adk-agent-identity-grant-connected')?.textContent).toBe('ivy@example.com');
    expect(document.getElementById('adk-agent-identity-grant-when')?.textContent).toBeTruthy();
    expect(screen.getByText('Token refused')).toBeTruthy();

    // Update Cloud Storage to Read and write -> requires Google OAuth ("Grant with Google").
    const storageGroup = screen.getByRole('radiogroup', { name: 'Cloud Storage' });
    fireEvent.click(within(storageGroup).getByRole('radio', { name: 'Read and write' }));
    const saveBtn = screen.getByRole('button', { name: 'Grant with Google' });
    fireEvent.click(saveBtn);

    await waitFor(() =>
      expect(runAgentAction).toHaveBeenCalledWith(
        'ivy',
        'google-access',
        { google_storage: 'write', google_bigquery: 'off', google_other: 'off', google_buckets: 'b1' },
        { target: 'substrate', fleet: FLEET_WHERE },
        undefined,
        { confirmed: false },
      ),
    );

    // Clicking Revoke opens confirm dialog stating it also signs out of ACC while the fleet shares ACC's client.
    fireEvent.click(screen.getByRole('button', { name: 'Revoke Google access' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain('signs you out of Agent Command Center');
    expect(dialog.textContent).toContain('shares Agent Command Center’s OAuth client');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Revoke Google access' }));

    await waitFor(() =>
      expect(runAgentAction).toHaveBeenCalledWith(
        'ivy',
        'revoke-google-access',
        {},
        { target: 'substrate', fleet: FLEET_WHERE },
        undefined,
        { confirmed: true },
      ),
    );
  });

  it('shows blocked states in plain words without editable access controls', async () => {
    await setupRemote(
      makeIdentityPanel({
        presets: [],
        buckets: [],
        blocked: {
          code: 'legacy_team_access',
          reason: 'ivy is a legacy team-access source; remove team access before enabling personal Google access.',
        },
      }),
    );
    renderPage(identityEntry);

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(document.getElementById('adk-agent-identity-blocked')?.textContent).toContain('legacy team-access source');
    expect(screen.queryByRole('radiogroup', { name: 'Cloud Storage' })).toBeNull();
  });

  it('shows team agent service account runs as, hosts, who, and no Google access blocks on Configuration', async () => {
    await setupRemote(
      makeIdentityPanel({
        kind: 'team',
        runs_as: {
          mode: 'team',
          email: 'acli-agent-digest@proj.iam.gserviceaccount.com',
          label: 'acli-agent-digest@proj.iam.gserviceaccount.com',
        },
        presets: [],
        buckets: [],
        hosts: ['oauth2.googleapis.com', '*.googleapis.com'],
        who: 'Anyone in the fleet, unattended, after the creator leaves.',
        is_owner: false,
        blocked: { code: 'team_agent', reason: 'Team agent identities are defined in the fleet’s code.' },
        grant: null,
        token_events: [],
      }),
    );
    renderPage(identityEntry);

    expect(await screen.findByText('acli-agent-digest@proj.iam.gserviceaccount.com')).toBeTruthy();
    expect(screen.getByText('*.googleapis.com')).toBeTruthy();
    expect(screen.getByText('No token activity recorded for this agent yet.')).toBeTruthy();

    cleanup();
    const configDoc: AgentPanelsDoc = {
      ...servedPanel(SUBSTRATE_AS_SERVED, 'ivy', 'configuration'),
      panel: {
        extension: 'substrate',
        id: 'configuration',
        title: 'Configuration',
        blocks: [
          { type: 'notice', tone: 'neutral', text: 'Fixed when the agent was created.' },
          { type: 'kv', items: [{ label: 'Harness', value: 'ADK' }] },
        ],
      },
    };
    await setupRemote(configDoc);
    renderPage(configEntry);
    expect(await screen.findByText('Fixed when the agent was created.')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Google access' })).toBeNull();
  });

  it('shows CLI commands on local ACC', async () => {
    const client = createFakeHubClient({
      transport: 'http',
      listAgents: async () => ({ schema: 'agents-list/v1', rows: servedRows(SUBSTRATE_AS_SERVED) }),
      listAgentTabs: async (agent: string) => servedTabs(SUBSTRATE_AS_SERVED, agent),
      listAgentPanels: async (agent: string) => identityPanels(agent),
      getAgentPanel: async () => makeIdentityPanel(),
      listAgentActions: async (agent: string) => servedActions(SUBSTRATE_AS_SERVED, agent),
    });
    testHubClient = client;
    renderPage(identityEntry);

    expect(await screen.findByText('Grant and enable')).toBeTruthy();
    expect(document.body.textContent).toContain('agents-cli substrate google-access grant --agent ivy');
  });

  it('preserves feedback and open Revoke dialog across panel.updated refetches (#846)', async () => {
    let stamp = '2026-11-15T12:00:00Z';
    const baseSession = await fixtureSession();
    const client = createFakeHubClient({
      transport: 'http',
      getSession: async () => ({
        ...baseSession,
        host: 'remote',
        credential_source: 'iap_user',
        capabilities: { cloud_writes: false, extension_actions: ['substrate'] },
      }),
      listAgents: async () => ({ schema: 'agents-list/v1', rows: servedRows(SUBSTRATE_AS_SERVED) }),
      listAgentTabs: async (agent: string) => servedTabs(SUBSTRATE_AS_SERVED, agent),
      listAgentPanels: async (agent: string) => identityPanels(agent),
      getAgentPanel: async () => {
        const doc = makeIdentityPanel();
        return { ...doc, panel: doc.panel ? { ...doc.panel, updated: stamp } : null };
      },
      listAgentActions: async (agent: string) => servedActions(SUBSTRATE_AS_SERVED, agent),
      runAgentAction: vi.fn(async () => ({
        schema: 'agent-action-result/v1' as const,
        agent: 'ivy',
        extension: 'substrate',
        action: 'google-access',
        outcome: 'ok' as const,
        message: 'saved Google access settings for ivy',
      })),
    });
    testHubClient = client;
    await refreshAccModeSession(testHubClient);
    testHubClient = client;

    renderPage(identityEntry);
    const revokeBtn = await screen.findByRole('button', { name: 'Revoke Google access' });
    fireEvent.click(revokeBtn);
    expect(await screen.findByRole('dialog')).toBeTruthy();

    // Simulate a panel refetch returning a newer `updated` timestamp.
    stamp = '2026-11-15T12:05:00Z';
    fireEvent(window, new Event('focus'));
    await waitFor(() => expect(screen.getByRole('dialog')).toBeTruthy());
  });
});

describe('CoreAgentPanelView actions and Freshness (#2123)', () => {
  const coreRow = {
    agent: 'billing',
    target: 'cloud_run' as const,
    where: 'acme / us-central1',
    state: 'serving',
    state_kind: 'serving' as const,
    stage: 'Prod' as const,
    you_can: ['view' as const],
  };

  function setupCorePanel(opts: {
    actions?: Array<{
      extension: string;
      id: string;
      title: string;
      destructive: boolean;
      result: 'state' | 'url' | 'info' | 'job';
      primary?: true;
      params: Array<{ name: string; label: string; text?: true; required?: boolean; choices?: string[] }>;
    }>;
    blocks: PanelBlock[];
  }) {
    const getAgentPanel = vi.fn(
      async (_agent: string, id: string, query?: { target?: string; fleet?: string; refresh?: boolean }): Promise<AgentPanelsDoc> => ({
        schema: 'agent-panels/v1',
        agent: 'billing',
        extension: 'review-ext',
        panels: [],
        panel: {
          extension: 'review-ext',
          id,
          title: 'Reviews',
          blocks: opts.blocks,
          updated: query?.refresh ? '2026-11-20T12:05:00Z' : '2026-11-20T12:00:00Z',
        },
        notes: [],
      }),
    );
    const runAgentAction = vi.fn(async (_agent: string, action: string, params: Record<string, string>) => ({
      schema: 'agent-action-result/v1' as const,
      agent: 'billing',
      extension: 'review-ext',
      action,
      outcome: 'ok' as const,
      message: `Ran ${action} (${JSON.stringify(params)})`,
    }));
    const client = createFakeHubClient({
      transport: 'http',
      listAgents: async () => ({ schema: 'agents-list/v1', rows: [coreRow] }),
      listAgentPanels: async () => ({
        schema: 'agent-panels/v1',
        agent: 'billing',
        extension: 'review-ext',
        panels: [{ extension: 'review-ext', id: 'queue', title: 'Reviews', placement: { mode: 'agent' as const, group: 'evaluate' } }],
        panel: null,
        notes: [],
      }),
      getAgentPanel,
      listAgentActions: async () => ({
        schema: 'agent-actions/v1',
        agent: 'billing',
        actions: opts.actions ?? [],
        notes: [],
      }),
      runAgentAction,
    });
    testHubClient = client;
    return { client, getAgentPanel, runAgentAction };
  }

  it('runs block, table row, and header actions through the standard dialog and refreshes the panel', async () => {
    const { getAgentPanel, runAgentAction } = setupCorePanel({
      actions: [
        {
          extension: 'review-ext',
          id: 'add-note',
          title: 'Add note',
          destructive: false,
          result: 'state',
          primary: true,
          params: [{ name: 'body', label: 'Note', text: true, required: true }],
        },
        {
          extension: 'review-ext',
          id: 'score-item',
          title: 'Score item',
          destructive: false,
          result: 'state',
          params: [
            { name: 'item_id', label: 'Item', text: true, required: true },
            { name: 'verdict', label: 'Verdict', text: true, required: true },
          ],
        },
        {
          extension: 'review-ext',
          id: 'triage-all',
          title: 'Triage pending',
          destructive: false,
          result: 'state',
          params: [{ name: 'reason', label: 'Reason', text: true, required: true }],
        },
      ],
      blocks: [
        {
          type: 'notice',
          tone: 'warning',
          text: '2 items waiting for review.',
          action: { id: 'triage-all' },
        },
        {
          type: 'table',
          title: 'Queue',
          columns: ['Item', 'Status'],
          rows: [['item-42', 'pending']],
          action: { id: 'score-item', param: 'item_id' },
        },
      ],
    });

    renderPage('/agents/billing/ext/review-ext/queue');

    // Header primary action renders and runs via dialog.
    const primaryBtn = await screen.findByRole('button', { name: 'Add note' });
    fireEvent.click(primaryBtn);
    const headerDialog = await screen.findByRole('dialog');
    fireEvent.change(within(headerDialog).getByRole('textbox'), { target: { value: 'Looks solid' } });
    fireEvent.click(within(headerDialog).getByRole('button', { name: 'Add note' }));
    await waitFor(() =>
      expect(runAgentAction).toHaveBeenCalledWith(
        'billing',
        'add-note',
        { body: 'Looks solid' },
        { target: 'cloud_run' },
        undefined,
        { confirmed: false },
      ),
    );
    await waitFor(() =>
      expect(getAgentPanel.mock.calls.some((c) => c[2]?.refresh === true)).toBe(true),
    );

    // Block action opens the standard action dialog, executes, and refreshes.
    const refreshCountBeforeBlock = getAgentPanel.mock.calls.filter((c) => c[2]?.refresh === true).length;
    fireEvent.click(await screen.findByRole('button', { name: 'Triage pending' }));
    const blockDialog = await screen.findByRole('dialog');
    fireEvent.change(within(blockDialog).getByRole('textbox'), { target: { value: 'Batch review' } });
    fireEvent.click(within(blockDialog).getByRole('button', { name: 'Triage pending' }));
    await waitFor(() =>
      expect(runAgentAction).toHaveBeenCalledWith(
        'billing',
        'triage-all',
        { reason: 'Batch review' },
        { target: 'cloud_run' },
        undefined,
        { confirmed: false },
      ),
    );
    await waitFor(() =>
      expect(getAgentPanel.mock.calls.filter((c) => c[2]?.refresh === true).length).toBeGreaterThan(refreshCountBeforeBlock),
    );

    // Table row action opens dialog prefilled with row key, executes, and refreshes.
    const refreshCountBeforeRow = getAgentPanel.mock.calls.filter((c) => c[2]?.refresh === true).length;
    fireEvent.click(await screen.findByRole('button', { name: /Score item/ }));
    const rowDialog = await screen.findByRole('dialog');
    const boxes = within(rowDialog).getAllByRole('textbox') as HTMLInputElement[];
    expect(boxes[0].value).toBe('item-42');
    fireEvent.change(boxes[1], { target: { value: 'pass' } });
    fireEvent.click(within(rowDialog).getByRole('button', { name: 'Score item' }));
    await waitFor(() =>
      expect(runAgentAction).toHaveBeenCalledWith(
        'billing',
        'score-item',
        { item_id: 'item-42', verdict: 'pass' },
        { target: 'cloud_run' },
        undefined,
        { confirmed: false },
      ),
    );
    await waitFor(() =>
      expect(getAgentPanel.mock.calls.filter((c) => c[2]?.refresh === true).length).toBeGreaterThan(refreshCountBeforeRow),
    );

    // Header Freshness refresh control triggers a panel re-read with refresh: true.
    const refreshCountBeforeClick = getAgentPanel.mock.calls.filter((c) => c[2]?.refresh === true).length;
    const refreshBtn = document.getElementById('adk-agent-panel-refresh')!;
    expect(refreshBtn).toBeTruthy();
    fireEvent.click(refreshBtn);
    await waitFor(() =>
      expect(getAgentPanel.mock.calls.filter((c) => c[2]?.refresh === true).length).toBeGreaterThan(refreshCountBeforeClick),
    );
  });

  it('renders core agent panels with no declared actions cleanly without primary or More action buttons', async () => {
    const { getAgentPanel } = setupCorePanel({
      actions: [],
      blocks: [{ type: 'notice', tone: 'neutral', text: 'Read-only panel body.' }],
    });

    renderPage('/agents/billing/ext/review-ext/queue');
    expect(await screen.findByText('Read-only panel body.')).toBeTruthy();
    expect(document.getElementById('adk-agent-panel-primary')).toBeNull();
    expect(document.getElementById('adk-agent-panel-more')).toBeNull();
    const refreshBtn = document.getElementById('adk-agent-panel-refresh')!;
    expect(refreshBtn).toBeTruthy();
    fireEvent.click(refreshBtn);
    await waitFor(() =>
      expect(getAgentPanel.mock.calls.some((c) => c[2]?.refresh === true)).toBe(true),
    );
  });

  it('disables block and table row action buttons while an action request is running and enables them after', async () => {
    let finishAction: (() => void) | undefined;
    const { runAgentAction } = setupCorePanel({
      actions: [
        {
          extension: 'review-ext',
          id: 'triage-all',
          title: 'Triage pending',
          destructive: false,
          result: 'state',
          params: [],
        },
        {
          extension: 'review-ext',
          id: 'score-item',
          title: 'Score item',
          destructive: false,
          result: 'state',
          params: [{ name: 'item_id', label: 'Item', text: true, required: true }],
        },
      ],
      blocks: [
        {
          type: 'notice',
          tone: 'warning',
          text: '2 items waiting for review.',
          action: { id: 'triage-all' },
        },
        {
          type: 'table',
          title: 'Queue',
          columns: ['Item', 'Status'],
          rows: [['item-42', 'pending']],
          action: { id: 'score-item', param: 'item_id' },
        },
      ],
    });
    runAgentAction.mockImplementation(
      (_agent: string, action: string) =>
        new Promise((resolve) => {
          finishAction = () =>
            resolve({
              schema: 'agent-action-result/v1' as const,
              agent: 'billing',
              extension: 'review-ext',
              action,
              outcome: 'ok' as const,
              message: `Ran ${action}`,
            });
        }),
    );

    renderPage('/agents/billing/ext/review-ext/queue');

    const blockBtn = await screen.findByRole('button', { name: 'Triage pending' });
    const rowBtn = await screen.findByRole('button', { name: /Score item/ });
    expect(blockBtn).not.toBeDisabled();
    expect(rowBtn).not.toBeDisabled();

    fireEvent.click(blockBtn);
    await waitFor(() => {
      expect(blockBtn).toBeDisabled();
      expect(rowBtn).toBeDisabled();
    });
    fireEvent.click(blockBtn);
    fireEvent.click(rowBtn);
    expect(runAgentAction).toHaveBeenCalledTimes(1);

    finishAction?.();
    await waitFor(() => {
      expect(blockBtn).not.toBeDisabled();
      expect(rowBtn).not.toBeDisabled();
    });
  });

  it('sanitizes and renders declarative extension icon URLs and symbol:<name> marks across panel blocks', () => {
    const deskIcon = '/brand/extensions/desk-ext/icons/zendesk?v=11223344&dark=55667788';
    const rawTable = {
      type: 'table',
      title: 'Sources',
      columns: ['Source', 'Count'],
      rows: [['Zendesk', 4], ['Email', 1], ['Unsafe', 2]],
      row_icons: [deskIcon, 'symbol:mail', 'https://evil.example/x.svg'],
      row_children: [
        [{ cells: ['Urgent', 2], icon: 'symbol:warning' }],
        [],
        [],
      ],
    } as unknown as PanelBlock;
    const rawTimeline = {
      type: 'timeline',
      items: [
        { time: '2026-12-10T10:00:00Z', title: 'Synced', icon: deskIcon },
        { time: '2026-12-10T09:00:00Z', title: 'Dropped icon', icon: 'javascript:alert(1)' },
      ],
    } as unknown as PanelBlock;
    const rawConnections = {
      type: 'connections',
      sources: [{ label: 'Agent', icon: 'symbol:smart_toy', state: 'connected' }],
      targets: [{ label: 'Zendesk', icon: deskIcon, state: 'connected' }],
    } as unknown as PanelBlock;

    const cleanTable = drawable(rawTable)!;
    expect(cleanTable).toMatchObject({
      row_icons: [deskIcon, 'symbol:mail', null],
    });
    const cleanTimeline = drawable(rawTimeline)!;
    expect(cleanTimeline).toMatchObject({
      items: [
        { title: 'Synced', icon: deskIcon },
        { title: 'Dropped icon' },
      ],
    });
    expect((cleanTimeline as Extract<PanelBlock, { type: 'timeline' }>).items[1].icon).toBeUndefined();
    const cleanConnections = drawable(rawConnections)!;

    const { container } = render(
      <AgentPanelBlocks id="decl-icons" blocks={[cleanTable, cleanTimeline, cleanConnections]} />,
    );
    const deskImgs = container.querySelectorAll('img[data-extension-mark="zendesk"]');
    expect(deskImgs).toHaveLength(3);
    expect(deskImgs[0].getAttribute('src')).toBe('/brand/extensions/desk-ext/icons/zendesk?v=11223344');
    expect(container.querySelector('[data-extension-mark="mail"]')?.textContent).toBe('mail');
    expect(container.querySelector('[data-extension-mark="smart_toy"]')?.textContent).toBe('smart_toy');
  });
});

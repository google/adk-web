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

// The table pattern (dom project): its treatment contract passes on the pattern and fails on a hand-built table of the
// same look, the header with its total, a status as words, row actions as named glyph buttons under "Actions" that
// never open the row, a header filter on its column with the no-match line in the card, no resize edge with
// `resize={false}`, and the keyboard: the Tab order of a plain table plus the row keys.
import React from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { checkTreatment } from '../../../testing/treatment.ts';
import { press, settle } from '../../../testing/input.ts';
import { tabbables } from '../../../core/kernel/dom.ts';
import { DataTableCell, DataTableRow } from '../../../../ui/data-display/DataTable.tsx';
import { ScrollX } from '../../../../ui/shared/table/ScrollX.tsx';
import { SectionCard } from '../../../../ui/shared/calm/SectionCard.tsx';
import { PageTableHead } from '../../../../platform/shared/PageTable.tsx';
import { TABLE_DEMO_AGENTS, TableDemo, TableSelectionDemo, demo } from '../../../gallery/demos/table.demo.tsx';
import { Table, TableSectionFrame, actionsColumn } from '../Table.tsx';
import { focusAfterRemoval, removeForUndo } from '../../toast/removeForUndo.ts';
import { DeleteConfirmDialog } from '../../../../ui/overlays/dialogs/DeleteConfirmDialog.tsx';
import { SDK_DEMO_ALERT_BODY, SDK_DEMO_ALERT_CONFIRM, SDK_DEMO_ALERT_HEADING } from '../../../../copy/sdkPopups.ts';
import {
  SDK_DEMO_TABLE_CHAT,
  SDK_DEMO_TABLE_COL_AGENT,
  SDK_DEMO_TABLE_STATUS_FAILED,
  SDK_TABLE_ACTIONS,
  SDK_TABLE_SELECT_COLUMN,
  sdkDemoTableCopied,
  sdkDemoTableMore,
  sdkDemoTableOpened,
  sdkDemoTablePausedMany,
} from '../../../../copy/sdkTable.ts';
import { sdkDemoSelectRow, sdkSelectionCount } from '../../../../copy/sdkSelection.ts';
import { tableTreatment } from '../treatment.ts';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';

const run = (step: () => Promise<void>) => act(step);
const key = (combo: string) => press(document, combo, run);
const active = () => document.activeElement as HTMLElement;
const ID = 'sdk-demo-table';

afterEach(cleanup);

/** The delete flow of `docs/patterns-table.md` ("Delete with a confirmation"), as the page writes it. */
const DEL = 'acc-my-agents';
const moreOf = (name: string) => document.getElementById(`${DEL}-${name}-action-more`);
const AgentsWithDelete: React.FC<{ initial: readonly { name: string }[]; onOpen: (name: string) => void }> = ({ initial, onOpen }) => {
  const [agents, setAgents] = React.useState(initial);
  const [asked, setAsked] = React.useState<string | null>(null);
  const confirm = () => {
    if (asked === null) return;
    const next = removeForUndo(agents, (a) => a.name, asked)?.neighbor ?? null;
    setAgents((list) => list.filter((a) => a.name !== asked));
    focusAfterRemoval(() => (next ? moreOf(next.name) : null));
  };
  return (
    <>
      <Table
        id={DEL}
        title={SDK_DEMO_TABLE_COL_AGENT}
        columns={[
          { key: 'agent', label: SDK_DEMO_TABLE_COL_AGENT, value: (a) => a.name, cell: (a) => a.name },
          actionsColumn<{ name: string }>({
            id: DEL,
            rowKey: (a) => a.name,
            actions: () => [],
            more: (a) => [{ id: 'delete', label: SDK_DEMO_ALERT_CONFIRM, onSelect: () => setAsked(a.name) }],
            moreLabel: (a) => sdkDemoTableMore(a.name),
          }),
        ]}
        rows={agents}
        rowKey={(a) => a.name}
        onOpen={(a) => onOpen(a.name)}
      />
      <DeleteConfirmDialog
        open={asked !== null}
        onClose={() => setAsked(null)}
        onConfirm={confirm}
        title={SDK_DEMO_ALERT_HEADING}
        body={SDK_DEMO_ALERT_BODY}
        confirmLabel={SDK_DEMO_ALERT_CONFIRM}
      />
    </>
  );
};

describe('table pattern', () => {
  it('passes its treatment contract (class and attribute facts in jsdom)', async () => {
    render(<TableDemo />);
    await settle(run);
    const report = checkTreatment(document.body, tableTreatment);
    expect(report.failures.map((f) => `${f.id}: ${f.message}`)).toEqual([]);
    expect(report.results.filter((r) => r.status === 'pass').length).toBeGreaterThanOrEqual(10);
  });

  it('fails the contract on a hand-built table that copies the look', async () => {
    render(
      <section>
        <SectionCard>
          <ScrollX>
            <table>
              <PageTableHead columns={[SDK_DEMO_TABLE_COL_AGENT]} />
              <tbody>
                <DataTableRow>
                  <DataTableCell>{TABLE_DEMO_AGENTS[0]!.name}</DataTableCell>
                </DataTableRow>
              </tbody>
            </table>
          </ScrollX>
        </SectionCard>
      </section>,
    );
    await settle(run);
    const report = checkTreatment(document.body, tableTreatment);
    expect(report.passed).toBe(false);
    expect(report.failures.map((f) => f.id)).toContain('table/root/data-sdk-pattern');
    expect(report.failures.map((f) => f.id)).toContain('table/cell/class:h-12');
  });

  it('draws the header with its total, the card around the table alone, and the parts', async () => {
    render(<TableDemo />);
    await settle(run);
    const root = document.querySelector('[data-sdk-pattern="table"]')!;
    expect(root.tagName).toBe('SECTION');
    expect(root.querySelector('[data-sdk-part="table-header"] h2')!.textContent).toBe('Agents');
    expect(document.getElementById(`${ID}-count`)!.textContent).toContain('5');
    const card = root.querySelector('[data-sdk-part="table-card"]')!;
    expect(card.hasAttribute('data-section-card')).toBe(true);
    // The card holds the table alone: its room's first child is the table's scroller.
    expect(card.firstElementChild!.firstElementChild!.hasAttribute('data-acc-scrollx')).toBe(true);
    expect(root.querySelectorAll('[data-sdk-part="table-row"]')).toHaveLength(5);
    expect(root.querySelectorAll('[data-sdk-part="table-row"].acc-tr-act')).toHaveLength(5);
    expect(document.getElementById(`${ID}-table`)!.getAttribute('aria-labelledby')).toBe(`${ID}-title`);
  });

  it('shows a status as its words, error and warning in their ink, with no glyph', async () => {
    render(<TableDemo />);
    await settle(run);
    const statuses = [...document.querySelectorAll<HTMLElement>('[data-sdk-part="table-status"]')];
    const failed = statuses.find((s) => s.textContent === SDK_DEMO_TABLE_STATUS_FAILED)!;
    expect(failed.className).toContain('text-ui-error');
    expect(statuses.filter((s) => s.dataset.tone === 'neutral').every((s) => s.className.includes('text-ui-on-surface'))).toBe(true);
    for (const s of statuses) expect(s.querySelector('svg, [class*="material"], .size-2')).toBeNull();
  });

  it('puts row actions under an Actions header as named glyph buttons that do not open the row', async () => {
    render(<TableDemo />);
    await settle(run);
    const heads = [...document.querySelectorAll('[data-sdk-part="table-head"]')].map((th) => th.textContent);
    expect(heads.at(-1)).toBe(SDK_TABLE_ACTIONS);
    const chat = screen.getAllByRole('button', { name: SDK_DEMO_TABLE_CHAT });
    expect(chat).toHaveLength(5);
    act(() => chat[1]!.click());
    expect(document.getElementById(`${ID}-note`)!.textContent).toBe(sdkDemoTableOpened(TABLE_DEMO_AGENTS[1]!.name));
  });

  it('draws no resize edge with resize={false} and keeps every column', async () => {
    render(<TableDemo />);
    await settle(run);
    expect(document.querySelectorAll('[role="separator"]')).toHaveLength(0);
    expect(document.querySelectorAll('[data-sdk-part="table-head"]')).toHaveLength(5);
  });

  it('keeps its Tab order and adds row keys: row to row, Enter opens, End, then the same action down the rows', async () => {
    render(
      <ThemeProvider>
        <TableDemo />
      </ThemeProvider>,
    );
    await settle(run);
    const table = document.getElementById(`${ID}-table`)!;
    const stops = tabbables(table);
    // Every row and each row's action button stay Tab stops (the Tab order of a table without the kit).
    const rows = stops.filter((el) => el.tagName === 'TR');
    expect(rows).toHaveLength(TABLE_DEMO_AGENTS.length);
    expect(stops.filter((el) => el.getAttribute('aria-label') === SDK_DEMO_TABLE_CHAT)).toHaveLength(TABLE_DEMO_AGENTS.length);
    expect(table.querySelectorAll('[tabindex="-1"]')).toHaveLength(0);
    act(() => rows[0]!.focus());
    await key('ArrowDown');
    expect(active().id).toBe(`${ID}-row-${TABLE_DEMO_AGENTS[1]!.name}`);
    await key('Enter');
    expect(document.getElementById(`${ID}-note`)!.textContent).toBe(sdkDemoTableOpened(TABLE_DEMO_AGENTS[1]!.name));
    await key('End');
    expect(active().id).toBe(`${ID}-row-${TABLE_DEMO_AGENTS.at(-1)!.name}`);
    // Tab from the row reaches its action; ArrowUp takes the same action one row up.
    await key('Tab');
    expect(active().getAttribute('aria-label')).toBe(SDK_DEMO_TABLE_CHAT);
    await key('ArrowUp');
    expect(active().getAttribute('aria-label')).toBe(SDK_DEMO_TABLE_CHAT);
    expect(active().closest('tr')!.id).toBe(`${ID}-row-${TABLE_DEMO_AGENTS.at(-2)!.name}`);
  });

  it('passes its contract with no rows, no status and no actions: those parts are optional', async () => {
    render(<Table id="t-empty" label={SDK_DEMO_TABLE_COL_AGENT} columns={[{ key: 'a', label: SDK_DEMO_TABLE_COL_AGENT, cell: () => 'x' }]} rows={[] as string[]} rowKey={(r) => r} resize={false} />);
    await settle(run);
    const report = checkTreatment(document.body, tableTreatment);
    expect(report.failures.map((f) => `${f.id}: ${f.message}`)).toEqual([]);
    // Without a title the card is the root, and the table is named by `label`.
    expect(document.getElementById('t-empty-table')!.getAttribute('aria-label')).toBe(SDK_DEMO_TABLE_COL_AGENT);
  });

  it('puts a row More menu in the Actions column after the glyph button; it never opens the row (r2 eval)', async () => {
    render(
      <ThemeProvider>
        <TableDemo />
      </ThemeProvider>,
    );
    await settle(run);
    const agent = TABLE_DEMO_AGENTS[1]!.name;
    const more = screen.getByRole('button', { name: sdkDemoTableMore(agent) });
    expect(more.getAttribute('aria-haspopup')).toBe('menu');
    const cell = more.closest('[data-sdk-part="table-actions"]')!;
    expect([...cell.querySelectorAll('button')].map((b) => b.getAttribute('aria-label'))).toEqual([SDK_DEMO_TABLE_CHAT, sdkDemoTableMore(agent)]);
    // The menu button keeps its ArrowDown: the row keys leave it alone.
    act(() => more.focus());
    await key('ArrowDown');
    expect(document.getElementById(`${ID}-note`)!.textContent).toBe('');
    act(() => more.click());
    await settle(run);
    const copy = await screen.findByRole('menuitem', { name: /Copy link/ });
    act(() => copy.click());
    await settle(run);
    expect(document.getElementById(`${ID}-note`)!.textContent).toBe(sdkDemoTableCopied(agent));
  });

  it('selects rows with a box per row, no select-all box, and shows the selection row while rows are picked (r2 eval)', async () => {
    render(
      <ThemeProvider>
        <TableSelectionDemo />
      </ThemeProvider>,
    );
    await settle(run);
    const PICK = 'sdk-demo-table-pick';
    const table = document.getElementById(`${PICK}-table`)!;
    // The header names the column for a screen reader and holds no checkbox.
    expect(table.querySelector('thead input[type="checkbox"]')).toBeNull();
    expect(table.querySelector('thead [data-col="select"]')!.textContent).toBe(SDK_TABLE_SELECT_COLUMN);
    expect(document.getElementById(`${PICK}-bulk`)).toBeNull();
    const first = screen.getByRole('checkbox', { name: sdkDemoSelectRow(TABLE_DEMO_AGENTS[0]!.name) });
    const second = screen.getByRole('checkbox', { name: sdkDemoSelectRow(TABLE_DEMO_AGENTS[1]!.name) });
    act(() => first.focus());
    await key(' ');
    // The row keys move to the next row's box; Space picks it.
    await key('ArrowDown');
    expect(active()).toBe(second);
    await key(' ');
    await settle(run);
    expect(document.getElementById(`${PICK}-row-${TABLE_DEMO_AGENTS[1]!.name}`)!.getAttribute('aria-selected')).toBe('true');
    const bulk = document.getElementById(`${PICK}-bulk`)!;
    expect(bulk.getAttribute('role')).toBe('toolbar');
    expect(bulk.textContent).toContain(sdkSelectionCount(2));
    act(() => document.getElementById(`${PICK}-pause`)!.click());
    await settle(run);
    expect(document.getElementById(`${PICK}-note`)!.textContent).toBe(sdkDemoTablePausedMany(2));
    expect(screen.getAllByRole('checkbox').every((b) => !(b as HTMLInputElement).checked)).toBe(true);
  });

  it('draws its title line through the section header, with the total in its count slot (FT-09)', async () => {
    render(
      <TableSectionFrame id="f" title={SDK_DEMO_TABLE_COL_AGENT} count={3}>
        <p>body</p>
      </TableSectionFrame>,
    );
    await settle(run);
    const row = document.querySelector('#f [data-sdk-part="section-header-row"]')!;
    expect(row.closest('[data-sdk-part="table-header"]')).not.toBeNull();
    expect(row.querySelector('h2#f-title')!.textContent).toBe(SDK_DEMO_TABLE_COL_AGENT);
    expect(document.getElementById('f-count')!.hasAttribute('data-section-count')).toBe(true);
    expect(document.getElementById('f')!.getAttribute('aria-labelledby')).toBe('f-title');
  });

  it('after More, Delete, confirm by keyboard, focus is on the neighbor row\u2019s More, not the page (V4G-13)', async () => {
    const opened: string[] = [];
    render(
      <ThemeProvider>
        <AgentsWithDelete initial={[{ name: 'alpha' }, { name: 'beta' }, { name: 'gamma' }]} onOpen={(name) => opened.push(name)} />
      </ThemeProvider>,
    );
    await settle(run);
    act(() => moreOf('beta')!.focus());
    await key('Enter');
    await settle(run);
    expect(active().getAttribute('role')).toBe('menuitem');
    await key('Enter');
    await settle(run);
    // The alert dialog opens on Cancel; Tab reaches Delete, Enter confirms.
    expect(active().closest('[role="alertdialog"]')).not.toBeNull();
    await key('Tab');
    expect(active().textContent).toBe(SDK_DEMO_ALERT_CONFIRM);
    await key('Enter');
    await settle(run);
    await settle(run);
    expect(document.getElementById(`${DEL}-row-beta`)).toBeNull();
    expect(active()).not.toBe(document.body);
    expect(active()).toBe(moreOf('gamma'));
    // It stays there once the dialog's 300ms exit is over and the dialog has left the page.
    await run(() => new Promise((resolve) => setTimeout(resolve, 350)));
    expect(document.querySelector('[role="alertdialog"]')).toBeNull();
    expect(active()).toBe(moreOf('gamma'));
    // `more` on `actionsColumn`: no press on More or its menu opened the row.
    expect(opened).toEqual([]);
  });

  it('registers its gallery demo as a pattern', () => {
    expect(demo.kind).toBe('pattern');
    expect(demo.family).toBe('table');
  });
});

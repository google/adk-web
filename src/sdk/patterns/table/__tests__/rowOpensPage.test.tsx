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

// The table pattern's row link. Design spec: "do not show another card
// when selecting an item on the table. You should always lead to a details view, like a subpage." A row with `onOpen`
// is a Tab stop that opens its item's page by Enter, Space or a press; a row without it is no control; no press opens
// a card beside the table. The item page states its facts with `FactList`, and hand-built facts lists only fall.
import fs from 'node:fs';
import path from 'node:path';
import React, { useState } from 'react';
import { MemoryRouter, Route, Routes, useNavigate, useParams } from 'react-router-dom';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { readSource, sourcePaths, PRODUCT_ROOTS, SRC } from '../../../../../test/sourceIndex.ts';
import { internalAllowlist } from '../../../../../test/internalConfig.ts';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { Fact, FactList } from '../../../../ui/shared/FactList.tsx';
import { resetInputTracking } from '../../../core/kernel/index.ts';
import { checkTreatment } from '../../../testing/treatment.ts';
import { pointer, press } from '../../../testing/input.ts';
import { Table } from '../Table.tsx';
import { SIDE_CARD_SELECTOR, rowOpensFaults, tableRowOpensTreatment } from '../rowOpens.ts';

const run = (step: () => Promise<void>) => act(step);

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  resetInputTracking();
});

// Test fixtures, not product copy.
const T = { label: 'Deployments', name: 'Deployment', region: 'Region', back: 'Deployments' };
type Row = { id: string; region: string };
const ROWS: Row[] = [
  { id: 'prod', region: 'us-central1' },
  { id: 'staging', region: 'europe-west4' },
];

const List: React.FC<{ open: boolean }> = ({ open }) => {
  const navigate = useNavigate();
  return (
    <Table<Row>
      id="t-open"
      label={T.label}
      rows={ROWS}
      rowKey={(r) => r.id}
      rowLabel={(r) => r.id}
      onOpen={open ? (r) => navigate(`/deployments/${r.id}`) : undefined}
      columns={[
        { key: 'name', label: T.name, cell: (r) => r.id },
        { key: 'region', label: T.region, cell: (r) => r.region },
      ]}
    />
  );
};

const Detail: React.FC = () => {
  const { id } = useParams();
  const row = ROWS.find((r) => r.id === id)!;
  return (
    <section>
      <h1>{row.id}</h1>
      <FactList>
        <Fact label={T.name}>{row.id}</Fact>
        <Fact label={T.region}>{row.region}</Fact>
      </FactList>
    </section>
  );
};

const App: React.FC<{ open?: boolean }> = ({ open = true }) => (
  <ThemeProvider>
    <MemoryRouter initialEntries={['/deployments']}>
      <Routes>
        <Route path="/deployments" element={<List open={open} />} />
        <Route path="/deployments/:id" element={<Detail />} />
      </Routes>
    </MemoryRouter>
  </ThemeProvider>
);

describe('a table row opens its item page (`[row opens a page]`)', () => {
  it('rows say they open a page, and meet the row contract', () => {
    const { container } = render(<App />);
    expect(checkTreatment(container, tableRowOpensTreatment).failures).toEqual([]);
    expect([...container.querySelectorAll('[data-sdk-row-opens]')].map((r) => r.getAttribute('data-sdk-row-opens'))).toEqual(['page', 'page']);
    expect(rowOpensFaults(container)).toEqual([]);
  });

  it('Enter on a row goes to its page, with its facts, and opens no card beside the table', async () => {
    const { container } = render(<App />);
    const cards = document.querySelectorAll(SIDE_CARD_SELECTOR).length;
    const row = document.getElementById('t-open-row-staging')!;
    row.focus();
    await press(document, 'Enter', run);
    expect(rowOpensFaults(container, cards)).toEqual([]);
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.getByRole('heading', { name: 'staging' })).toBeTruthy();
    expect(container.querySelector('dl')!.textContent).toContain('europe-west4');
  });

  it('a press on a row does the same', async () => {
    render(<App />);
    await pointer(document.getElementById('t-open-row-prod')!.querySelector('td')!, {}, run);
    expect(screen.getByRole('heading', { name: 'prod' })).toBeTruthy();
  });

  it('a row with nothing more to show is no control: no stop, hover layer or name, and Enter does nothing', async () => {
    const { container } = render(<App open={false} />);
    expect([...container.querySelectorAll('[data-sdk-row-opens]')].map((r) => r.getAttribute('data-sdk-row-opens'))).toEqual(['nothing', 'nothing']);
    expect(rowOpensFaults(container)).toEqual([]);
    const row = document.getElementById('t-open-row-prod')!;
    expect(row.hasAttribute('tabindex')).toBe(false);
    row.focus();
    await press(document, 'Enter', run);
    expect(screen.getByRole('table')).toBeTruthy();
  });

  it('the faults are live: a row that opens a card beside the table fails', async () => {
    const Bad: React.FC = () => {
      const [picked, setPicked] = useState<Row | null>(null);
      return (
        <ThemeProvider>
          <Table<Row> id="t-bad" label={T.label} rows={ROWS} rowKey={(r) => r.id} onOpen={setPicked} columns={[{ key: 'name', label: T.name, cell: (r) => r.id }]} />
          {picked && <aside>{picked.region}</aside>}
        </ThemeProvider>
      );
    };
    const { container } = render(<Bad />);
    const cards = document.querySelectorAll(SIDE_CARD_SELECTOR).length;
    document.getElementById('t-bad-row-prod')!.focus();
    await press(document, 'Enter', run);
    expect(rowOpensFaults(container, cards)).toHaveLength(1);
  });
});

/**
 * Facts lists drawn by hand (`<dl>`) from before rows opened pages, by file. A page that a row opens states its
 * item's facts with `FactList` (`ui/shared/FactList.tsx`); dialogs and hover cards keep their one-column facts. May only
 * fall: move a site onto `FactList` when you work in its file, then lower its line.
 */
const DL_DEBT: Readonly<Record<string, number>> = {
  'features/agent/overview/AgentExtensionOverview.tsx': 1,
  'features/evals/experiments/ExperimentCompare.tsx': 3,
  'features/traces/trajectory/TrajectoryDetail.tsx': 1,
  'platform/extensions/AgentPanelBlocks.tsx': 1,
  'platform/fleet/AgentIdentitySection.tsx': 2,
  'platform/fleet/GoogleAccessControls.tsx': 1,
};
const allDlDebt: Readonly<Record<string, number>> = {
  ...DL_DEBT,
  ...internalAllowlist<Record<string, number>>('rowOpensPage', 'DL_DEBT', {}),
};

describe('item pages state their facts with `FactList`', () => {
  const product = sourcePaths(PRODUCT_ROOTS, { ext: /\.tsx$/ })
    .filter((file) => !file.includes('__tests__'))
    .map((file) => [path.relative(SRC, file).split(path.sep).join('/'), readSource(file)] as const);

  it('the pages a row opens use it', () => {
    const uses = product.filter(([, text]) => /<FactList\b/.test(text)).map(([file]) => file);
    const expected = [
      'features/deployments/DeploymentOverview.tsx',
      ...(fs.existsSync(path.join(SRC, '_internal'))
        ? internalAllowlist<string[]>('rowOpensPage', 'FACT_LIST_PAGES', [])
        : []),
    ];
    expect(uses).toEqual(expect.arrayContaining(expected));
  });

  it('no file draws more hand-built facts lists (`<dl>`) than its debt', () => {
    const over = product
      .filter(([file]) => file !== 'ui/shared/FactList.tsx')
      .map(([file, text]) => [file, text.match(/<dl\b/g)?.length ?? 0] as const)
      .filter(([file, n]) => n > (allDlDebt[file] ?? 0))
      .map(([file, n]) => `${file}: ${n} (debt ${allDlDebt[file] ?? 0})`);
    expect(over).toEqual([]);
  });
});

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

// A Key metrics footer row that names an agent is a link to that agent's Overview.
// The whole row opens it; a plain press goes in place, a modified press follows the href; rows
// that name no agent stay text, and the ghost a drag lifts draws no link.
import React from 'react';
import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { ROUTES } from '../../../../routes.ts';
import { StatusCard, type Status } from '../../../../platform/shared/calm/StatusCard.tsx';
import { breakdownRows } from '../../../../platform/metrics/fleetKpis.ts';
import { resetHoverQuietForTests } from '../../../tooltip/hoverQuiet.ts';
import { resetAccHoverForTests } from '../hover.ts';

beforeEach(() => {
  resetHoverQuietForTests();
  resetAccHoverForTests();
});

const ERRORS: Status = {
  id: 'k-errors',
  title: 'Error rate',
  value: '1.2%',
  footer: {
    label: 'Highest error rates',
    rows: [
      { label: 'inventory_agent', value: '6.8%', share: 1, agent: 'inventory_agent' },
      { label: 'product_recommender', value: '2.4%', share: 0.35, agent: 'agt_00254' },
    ],
  },
};
const MODELS: Status = {
  id: 'k-tokens',
  title: 'Tokens',
  value: '13.4B',
  footer: { label: 'Top models by tokens', rows: [{ label: 'gemini-3.8-flash', value: '8.2B', share: 1 }] },
};

const Where: React.FC = () => {
  const { pathname, search } = useLocation();
  return <output data-testid="where">{`${pathname}${search}`}</output>;
};

const draw = (node: React.ReactNode, at = `${ROUTES.DEV_TOOLS_ADK_HOME}?userId=u1`) =>
  render(
    <MemoryRouter initialEntries={[at]}>
      <Routes>
        <Route
          path="*"
          element={
            <>
              {node}
              <Where />
            </>
          }
        />
      </Routes>
    </MemoryRouter>,
  );

describe('a Key metrics footer row that names an agent', () => {
  it('is a link over the whole row to the agent’s Overview, named by its label and value, keeping the user', () => {
    draw(<StatusCard status={ERRORS} frame="cell" />);
    const link = screen.getByRole('link', { name: 'inventory_agent 6.8%' });
    expect(link.getAttribute('href')).toBe('/agents/inventory_agent?userId=u1');
    expect(screen.getByRole('link', { name: 'product_recommender 2.4%' }).getAttribute('href')).toContain('/agents/agt_00254');
    // The row itself is the link with hover highlight, bleed and no underline.
    const row = link.closest('[data-acc-footer-row]')!;
    expect(row).toBeTruthy();
    expect(link.className.split(/\s+/)).toEqual(expect.arrayContaining(['-mx-2', 'px-2', 'cursor-pointer', 'hover:bg-ui-state-hover']));
    expect(link.className).not.toMatch(/underline/);
    // The rows still read as label | value.
    expect([link.firstElementChild?.textContent, link.querySelector('[data-acc-footer-value]')?.textContent]).toEqual(['inventory_agent', '6.8%']);
  });

  it('goes in place on a plain press and leaves a modified press to the href', () => {
    draw(<StatusCard status={ERRORS} frame="cell" />);
    const link = screen.getByRole('link', { name: 'inventory_agent 6.8%' });
    expect(fireEvent.click(link, { metaKey: true })).toBe(true);
    expect(screen.getByTestId('where').textContent).toBe(`${ROUTES.DEV_TOOLS_ADK_HOME}?userId=u1`);
    fireEvent.click(link);
    expect(screen.getByTestId('where').textContent).toBe('/agents/inventory_agent?userId=u1');
  });

  it('leaves rows that name no agent as text, and draws no link in the ghost a drag lifts', () => {
    draw(
      <>
        <StatusCard status={MODELS} frame="cell" />
        <StatusCard status={{ ...ERRORS, id: 'k-errors-ghost' }} frame="cell" lifted />
      </>,
    );
    expect(document.querySelector('#k-tokens a')).toBeNull();
    expect(document.querySelector('#k-errors-ghost-ghost a')).toBeNull();
    expect(screen.queryAllByRole('link')).toHaveLength(0);
  });

  it('is set by the builders on a row of one agent only', () => {
    const rows = breakdownRows(
      [
        { label: 'inventory_agent', value: 3, agent: 'inventory_agent' },
        { label: 'gemini-3.8-flash', value: 2 },
      ],
      String,
    );
    expect(rows.map((r) => r.agent)).toEqual(['inventory_agent', undefined]);
  });
});

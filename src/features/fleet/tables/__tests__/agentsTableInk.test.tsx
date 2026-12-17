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

// Every text in an agents table's rows uses primary ink and regular row weight (Body M 400):
// no muted cell text (`text-ui-on-surface-variant`) on runtimes, dash cells, or pick facts,
// and no emphasized figures. Glyphs keep their own ink (a status color, the muted pin), so symbols are skipped.
// A running total's Spend cell is its figure alone, like every other row; its hover card names
// the period (`ACC_METRIC_TO_DATE`).
import React from 'react';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { settle } from '../../../../sdk/testing/input.ts';
import type { AgentRow } from '../../../../hub/types.ts';
import { createFakeFleetHubClient } from '../../../../hub/testing/createFakeHubClient.ts';
import { ACC_HV2_COL_SPEND, ACC_METRIC_TO_DATE, ADK_DATA_UNMEASURED, accO28xCardPeriod } from '../../../../copy.ts';
import { PickFigure, PickNone, PickTime } from '../../../navigation/AgentPickPage.tsx';
import { AllAgentsTable } from '../AllAgentsTable.tsx';
import { writeStoredAllAgentsColumns } from '../allAgentsColumnsStore.ts';
import { groupRowsByAgent } from '../../../../platform/fleet/allAgentsModel.ts';
import type { AgentMetricColumns } from '../../../../platform/metrics/agentMetricColumns.ts';

// The table reads the signed-in email from the cloud status query; these suites render it without a QueryClient.
vi.mock('../../../../platform/core/state.ts', async (orig) => ({ ...(await orig<typeof import('../../../../platform/core/state.ts')>()), useCloudStatus: () => ({ data: undefined }) }));

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OFF_STYLE = /^(text-ui-on-surface-variant|.+-emphasized)$/;

function readTexts(table: HTMLElement): { checked: number; off: string[] } {
  let checked = 0;
  const off: string[] = [];
  for (const td of table.querySelectorAll<HTMLElement>('tbody td')) {
    const walker = document.createTreeWalker(td, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const el = n.parentElement!;
      if (!n.textContent!.trim() || el.closest('[class*="symbols"], .sr-only, [hidden]')) continue;
      checked += 1;
      for (let at: Element | null = el; at && at !== td.parentElement; at = at.parentElement) {
        const hit = [...at.classList].find((c) => OFF_STYLE.test(c));
        if (hit) {
          off.push(`${td.dataset.col}: ${n.textContent} (${hit})`);
          break;
        }
      }
    }
  }
  return { checked, off };
}

describe('agents table row ink ([table ink])', () => {
  afterEach(() => {
    cleanup();
    writeStoredAllAgentsColumns('acc-trunc-test', null);
  });

  it('AllAgentsTable uses primary on-surface ink across runtime, pass/spend dashes, and running-total spend', async () => {
    const scenario = await createFakeFleetHubClient({ scenario: 'growing', now: Date.UTC(2026, 10, 8) }).listAgents();
    const extraDash: AgentRow = {
      agent: 'quiet-agent',
      target: 'cloud_run',
      env: 'dev',
      where: 'proj / us-central1',
      state: 'deployed',
      you_can: ['view'],
      stage: 'Dev',
    };
    const byAgent = groupRowsByAgent([...scenario.rows.slice(0, 12), extraDash]);
    const metricColumns: AgentMetricColumns = {
      columns: [
        { unit: 'usd', title: 'Spend' },
        { unit: 'tokens', title: 'Tokens' },
      ],
      value: (agent, unit) => (agent === 'quiet-agent' ? null : unit === 'usd' ? 12800 : 420000),
      cell: (agent, unit) =>
        agent === 'quiet-agent'
          ? null
          : {
              text: unit === 'usd' ? '$12.8k' : '420k',
              value: unit === 'usd' ? 12800 : 420000,
              title: unit === 'usd' ? '$12,800' : '420,000',
              toDate: true,
            },
    };

    render(
      <MemoryRouter>
        <AllAgentsTable
          id="acc-ink-test"
          byAgent={byAgent}
          evals={{ 'quiet-agent': undefined }}
          metricColumns={metricColumns}
          onOpen={vi.fn()}
        />
      </MemoryRouter>,
    );

    const table = document.getElementById('acc-ink-test-table')!;
    const { checked, off } = readTexts(table);
    expect(checked).toBeGreaterThan(15);
    expect(off).toEqual([]);
    expect(table.textContent).toContain(ADK_DATA_UNMEASURED);

    // Every row carries a running total here: no cell says "to date", each card does.
    expect(table.textContent).not.toContain(ACC_METRIC_TO_DATE);
    const spend = table.querySelector<HTMLElement>('[data-fleet-hover^="cost-"]')!;
    expect(spend.textContent).toBe('$12.8k');
    fireEvent.pointerEnter(spend);
    const card = document.querySelector<HTMLElement>(`[data-fleet-hovercard="${spend.dataset.fleetHover}"]`)!;
    // The metric is the title and its window the subtitle.
    expect(card.querySelector('[data-hovercard-title]')?.textContent).toBe(ACC_HV2_COL_SPEND);
    expect(card.querySelector('[data-hover-meta]')?.textContent).toBe(accO28xCardPeriod(ACC_METRIC_TO_DATE));
  });

  it('catches muted or emphasized row text while allowing muted glyph icons', () => {
    const sampleRuntime = 'Cloud Run';
    const sampleSpend = '$12.8k';
    const { container } = render(
      <table>
        <tbody>
          <tr>
            <td data-col="runtime">
              <span className="truncate text-ui-on-surface-variant">{sampleRuntime}</span>
            </td>
            <td data-col="spend">
              <span className="body-medium-emphasized">{sampleSpend}</span>
              <span className="material-symbols-rounded text-ui-on-surface-variant">push_pin</span>
            </td>
          </tr>
        </tbody>
      </table>,
    );
    expect(readTexts(container.querySelector('table')!)).toEqual({
      checked: 2,
      off: ['runtime: Cloud Run (text-ui-on-surface-variant)', 'spend: $12.8k (body-medium-emphasized)'],
    });
  });

  it('keeps PickFigure, PickNone, PickTime, and AccSectionPicks cells free of muted variant ink', () => {
    const { container } = render(
      <p>
        <PickFigure text="12" />
        <PickFigure text="0" />
        <PickNone />
        <PickTime text="5 minutes ago" />
      </p>,
    );
    const spans = [...container.querySelectorAll('span')];
    expect(spans).toHaveLength(4);
    for (const s of spans) {
      expect([...s.classList].filter((c) => OFF_STYLE.test(c))).toEqual([]);
    }
    const picksSource = readFileSync(path.resolve(HERE, '../../../../features/navigation/SectionPicks.tsx'), 'utf8');
    expect(picksSource).not.toMatch(/on-surface-variant/);
  });

  it('draws Agent, Model, Runtime and undeployed Revision cells with TruncatedText (`[tooltip text fits]` rule 2)', () => {
    const rows: AgentRow[] = [
      {
        agent: 'very_long_agent_name_for_tooltip_check',
        target: 'local',
        where: 'local',
        state: 'linked',
        you_can: ['view'],
        stage: 'Build',
        details: [{ label: 'Model', value: 'gemini-2.5-pro-preview' }],
      },
      {
        agent: 'deployed_agent_with_revision',
        target: 'cloud_run',
        env: 'prod',
        ref: 'a9cd1c6deadbeef',
        where: 'proj / us-central1',
        state: 'ready',
        you_can: ['view'],
        stage: 'Prod',
      },
    ];
    writeStoredAllAgentsColumns('acc-trunc-test', ['runtime', 'revision', 'model']);
    const byAgent = groupRowsByAgent(rows);
    render(
      <MemoryRouter initialEntries={['/?model=gemini-2.5-pro-preview']}>
        <AllAgentsTable id="acc-trunc-test" byAgent={byAgent} onOpen={vi.fn()} />
      </MemoryRouter>,
    );
    const table = document.getElementById('acc-trunc-test-table')!;
    const localRow = table.querySelector('tbody tr[data-agent="very_long_agent_name_for_tooltip_check"]')!;
    expect(localRow.querySelector('[data-col="agent"] [data-sdk-pattern="truncated-text"]')?.textContent).toBe(
      'very_long_agent_name_for_tooltip_check',
    );
    expect(localRow.querySelector('[data-col="agent"] [data-agent-name]')?.textContent).toBe(
      'very_long_agent_name_for_tooltip_check',
    );
    expect(localRow.querySelector('[data-col="model"] [data-sdk-pattern="truncated-text"]')?.textContent).toBe(
      'gemini-2.5-pro-preview',
    );
    expect(localRow.querySelector('[data-col="framework"]')).toBeNull();
    expect(localRow.querySelector('[data-col="runtime"] [data-sdk-pattern="truncated-text"]')).toBeTruthy();
    expect(localRow.querySelector('[data-col="revision"] [data-sdk-pattern="truncated-text"]')).toBeTruthy();
  });

  it('opens the truncated Agent name tooltip when its focusable row receives keyboard focus', async () => {
    const prevScroll = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollWidth');
    const prevClient = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
    Object.defineProperty(HTMLElement.prototype, 'scrollWidth', { configurable: true, get: () => 220 });
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 110 });
    try {
      const rows: AgentRow[] = [
        {
          agent: 'very_long_agent_name_for_row_focus_tooltip',
          target: 'local',
          where: 'local',
          state: 'linked',
          you_can: ['view'],
          stage: 'Build',
        },
      ];
      render(
        <ThemeProvider>
          <MemoryRouter>
            <AllAgentsTable id="acc-focus-tip-test" byAgent={groupRowsByAgent(rows)} onOpen={vi.fn()} />
          </MemoryRouter>
        </ThemeProvider>,
      );
      const row = document.querySelector<HTMLElement>('#acc-focus-tip-test-table tbody tr[data-agent="very_long_agent_name_for_row_focus_tooltip"]')!;
      act(() => {
        fireEvent.focus(row);
      });
      await settle((step) => act(step));
      expect(document.querySelector('[role="tooltip"]')?.textContent).toBe('very_long_agent_name_for_row_focus_tooltip');
    } finally {
      if (prevScroll) Object.defineProperty(HTMLElement.prototype, 'scrollWidth', prevScroll);
      else delete (HTMLElement.prototype as { scrollWidth?: number }).scrollWidth;
      if (prevClient) Object.defineProperty(HTMLElement.prototype, 'clientWidth', prevClient);
      else delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth;
    }
  });
});

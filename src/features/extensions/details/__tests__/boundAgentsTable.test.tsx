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

/**
 * Tests for the unified binding-extension Agents tab (`BoundExtensionAgentsTable`):
 * - Combines configured and unconfigured agents into one table titled "Agents with this extension".
 * - Shows channel info and Overview key metrics only (no Stage, Status, Runtime, p95 latency, or Spend).
 * - Unconfigured agents show "Not configured" and "–" with a hover card (obeying `expectHoverAnatomy`, with no icons
 *   in the hover body) and a primary "Enable extension" CTA that opens the bind flow for that agent.
 * - Satisfies `tableTreatment` (row count, header filters only, sticky header).
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import type { AgentRow, ExtensionBindingsDoc } from '../../../../hub/index.ts';
import { resetHoverForTests } from '../../../../sdk/core/popups/hover.ts';
import { tableTreatment } from '../../../../sdk/patterns/table/treatment.ts';
import { checkTreatment } from '../../../../sdk/testing/treatment.ts';
import { expectHoverAnatomy } from '../../../../ui/shared/calm/__tests__/hoverAnatomy.ts';
import { resetAccHoverForTests } from '../../../../ui/shared/calm/hover.ts';
import { resetHoverQuietForTests } from '../../../../ui/tooltip/hoverQuiet.ts';
import { ExtensionAgentsList, boundModelOf, type AgentsTable, type ExtensionAgentsModel } from '../ExtensionAgentsTab.tsx';
import {
  ACC_EXT_AGENTS_TITLE,
  ACC_EXT_BOUND_CONNECTED,
  ACC_EXT_BOUND_ENABLE_CTA,
  ACC_EXT_BOUND_NOT_CONFIGURED,
  ACC_NAV_SEARCH,
  ADK_DATA_UNMEASURED,
  accExtBoundNotConfiguredBody,
} from '../../../../copy.ts';

const StubTable: AgentsTable = () => <div data-testid="stub-table" />;

const deployedRow = (agent: string, url: string): AgentRow =>
  ({ agent, target: 'cloud_run', where: 'acme / us-central1', state: 'serving', state_kind: 'serving', env: 'prod', url }) as AgentRow;

const ROWS: AgentRow[] = [
  deployedRow('checkout_assistant', 'https://checkout.run.app'),
  deployedRow('returns_assistant', 'https://returns.run.app'),
  deployedRow('payment_retry_agent', 'https://payment.run.app'),
  deployedRow('shipping_options_agent', 'https://shipping.run.app'),
];

const BINDINGS_DOC: ExtensionBindingsDoc = {
  schema: 'extension-bindings/v1',
  extension: 'agent-channels',
  applies_to: 'binds',
  column: { title: 'Channels' },
  bind: { title: 'Publish an agent', bound: 'Published agents', ready: 'Ready to publish' },
  metric_columns: [
    { key: 'turns_24h', label: 'Turns (24 h)', numeric: true },
    { key: 'people_24h', label: 'People reached (24 h)', numeric: true },
    { key: 'undelivered_24h', label: 'Undelivered replies (24 h)', numeric: true },
  ],
  bindings: [
    {
      agent: 'checkout_assistant',
      target: 'agent-channels',
      fleet: 'acme/us-central1/checkout-assistant-channels',
      summary: 'Gateway checkout-assistant-channels in us-central1',
      status: 'ready',
      panel: 'channels',
      items: [
        { id: 'slack', label: 'Slack', icon: 'symbol:forum' },
        { id: 'google-chat', label: 'Google Chat', icon: 'symbol:chat_bubble' },
      ],
      metrics: { turns_24h: 1470, people_24h: 353, undelivered_24h: 0 },
    },
    {
      agent: 'returns_assistant',
      target: 'agent-channels',
      fleet: 'acme/us-central1/returns-assistant-channels',
      summary: 'Gateway returns-assistant-channels in us-central1',
      status: 'ready',
      panel: 'channels',
      items: [{ id: 'google-chat', label: 'Google Chat', icon: 'symbol:chat_bubble' }],
      metrics: { turns_24h: 665, people_24h: 160, undelivered_24h: 2 },
    },
  ],
  notes: [],
};

function renderBoundTab(opts: {
  rows?: readonly AgentRow[];
  doc?: ExtensionBindingsDoc;
  pending?: boolean;
  onOpenAgent?: (agent: string) => void;
  onBind?: (agent?: string) => void;
} = {}) {
  const rows = opts.rows ?? ROWS;
  const doc = opts.doc ?? BINDINGS_DOC;
  const base: ExtensionAgentsModel = { kind: 'all', enabled: rows.map((r) => r.agent), candidates: [] };
  const model = boundModelOf(base, doc, rows);
  const onOpenAgent = opts.onOpenAgent ?? vi.fn();
  const onBind = opts.onBind ?? vi.fn();
  const rendered = render(
    <ThemeProvider>
      <MemoryRouter>
        <ExtensionAgentsList
          id="acc-ext-details-agents"
          name="Agent Channels"
          table={StubTable}
          rows={rows}
          pending={opts.pending ?? false}
          model={model}
          onOpenAgent={onOpenAgent}
          onBind={onBind}
          bindingsDoc={doc}
        />
      </MemoryRouter>
    </ThemeProvider>,
  );
  return { ...rendered, onOpenAgent, onBind };
}

beforeEach(() => {
  window.sessionStorage.clear();
  resetHoverForTests();
  resetAccHoverForTests();
  resetHoverQuietForTests();
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

describe('BoundExtensionAgentsTable (unified channel-focused Agents tab)', () => {
  it('renders one combined table titled "Agents with this extension" with channel metrics only and passes tableTreatment', () => {
    const { container } = renderBoundTab();

    // Only one table (no separate "Published agents" and "Ready to publish" tables).
    const tables = container.querySelectorAll('table');
    expect(tables).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe(ACC_EXT_AGENTS_TITLE);
    expect(screen.queryByText('Published agents')).toBeNull();
    expect(screen.queryByText('Ready to publish')).toBeNull();

    // Header row count matches the combined 4 rows.
    const countEl = container.querySelector('[data-sdk-part="section-header-count"]');
    expect(countEl?.querySelector('[aria-hidden="true"]')?.textContent).toBe('4');

    // Channel + Overview key metric columns only; generic fleet columns are absent.
    const headers = [...container.querySelectorAll('thead th')].map((th) => th.getAttribute('data-col'));
    expect(headers).toEqual(['agent', 'binding', 'metric-turns_24h', 'metric-people_24h', 'metric-undelivered_24h']);
    for (const removed of ['Stage', 'Status', 'Runtime', 'p95 latency', 'Spend']) {
      expect(within(tables[0]).queryByText(removed)).toBeNull();
    }

    // Configured rows lead with channel names + metrics; unconfigured rows show "Not configured" + "–".
    const bodyRows = [...tables[0].querySelectorAll('tbody tr')];
    expect(bodyRows.map((tr) => tr.querySelector('[data-col="agent"]')?.textContent)).toEqual([
      'checkout_assistant',
      'returns_assistant',
      'payment_retry_agent',
      'shipping_options_agent',
    ]);
    expect(bodyRows[0].querySelector('[data-col="binding"]')?.textContent).toContain('Slack');
    expect(bodyRows[0].querySelector('[data-col="binding"]')?.textContent).toContain('Google Chat');
    expect(bodyRows[0].querySelector('[data-col="metric-turns_24h"]')?.textContent).toBe('1,470');
    expect(bodyRows[0].querySelector('[data-col="metric-people_24h"]')?.textContent).toBe('353');
    expect(bodyRows[0].querySelector('[data-col="metric-undelivered_24h"]')?.textContent).toBe('0');

    expect(bodyRows[2].querySelector('[data-col="binding"]')?.textContent).toBe(ACC_EXT_BOUND_NOT_CONFIGURED);
    expect(bodyRows[2].querySelector('[data-col="metric-turns_24h"]')?.textContent).toBe(ADK_DATA_UNMEASURED);
    expect(bodyRows[2].querySelector('[data-col="metric-people_24h"]')?.textContent).toBe(ADK_DATA_UNMEASURED);
    expect(bodyRows[2].querySelector('[data-col="metric-undelivered_24h"]')?.textContent).toBe(ADK_DATA_UNMEASURED);

    // Passes the SDK table treatment contract.
    const report = checkTreatment(container, tableTreatment);
    expect(report.failures.map((f) => `${f.id}: ${f.message}`)).toEqual([]);
  });

  it('opens an anatomy-compliant hover card on an unconfigured agent and enables it via the CTA', () => {
    const onBind = vi.fn();
    const onOpenAgent = vi.fn();
    renderBoundTab({ onBind, onOpenAgent });

    const trigger = document.querySelector<HTMLButtonElement>('[data-ext-binding-trigger="payment_retry_agent"]')!;
    expect(trigger).toBeTruthy();

    fireEvent.pointerEnter(trigger, { pointerType: 'mouse' });
    const float = document.querySelector<HTMLElement>('[data-ext-bound-hovercard="payment_retry_agent"]');
    expect(float).toBeTruthy();
    const surface = float!.firstElementChild as HTMLElement;
    expectHoverAnatomy(surface);

    expect(within(surface).getByText(ACC_EXT_BOUND_NOT_CONFIGURED)).toBeTruthy();
    expect(surface.querySelector('[data-hover-meta]')).toBeNull();
    expect(within(surface).queryByText('payment_retry_agent')).toBeNull();
    expect(within(surface).getByText(accExtBoundNotConfiguredBody('Agent Channels'))).toBeTruthy();

    const cta = within(surface).getByRole('button', { name: ACC_EXT_BOUND_ENABLE_CTA });
    fireEvent.click(cta);
    expect(onBind).toHaveBeenCalledWith('payment_retry_agent');
    expect(onOpenAgent).not.toHaveBeenCalled();
  });

  it('shows gateway summary in an anatomy-compliant hover card on configured agents with no redundant CTA', () => {
    const onOpenAgent = vi.fn();
    renderBoundTab({ onOpenAgent });

    const trigger = document.querySelector<HTMLButtonElement>('[data-ext-binding-trigger="checkout_assistant"]')!;
    fireEvent.pointerEnter(trigger, { pointerType: 'mouse' });

    const float = document.querySelector<HTMLElement>('[data-ext-bound-hovercard="checkout_assistant"]');
    expect(float).toBeTruthy();
    const surface = float!.firstElementChild as HTMLElement;
    expectHoverAnatomy(surface);
    expect(within(surface).getByText(ACC_EXT_BOUND_CONNECTED)).toBeTruthy();
    expect(surface.querySelector('[data-hover-meta]')).toBeNull();
    expect(within(surface).queryByText('checkout_assistant')).toBeNull();
    expect(within(surface).getByText('Gateway checkout-assistant-channels in us-central1')).toBeTruthy();
    expect(within(surface).queryByRole('button')).toBeNull();

    // Clicking the row opens the agent page.
    fireEvent.click(document.getElementById('acc-ext-details-agents-row-checkout_assistant')!);
    expect(onOpenAgent).toHaveBeenCalledWith('checkout_assistant');
  });

  it('filters rows by Channels header filter and search, updating the header row count', () => {
    const { container } = renderBoundTab();

    // Filter by "Slack" via column header filter.
    fireEvent.click(screen.getByRole('button', { name: 'Filter by Channels' }));
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: /Slack/ }));
    expect(container.querySelectorAll('tbody tr')).toHaveLength(1);
    expect(container.querySelector('[data-sdk-part="section-header-count"] [aria-hidden="true"]')?.textContent).toBe('1');
    expect(checkTreatment(container, tableTreatment).failures).toEqual([]);

    // Switch to "Not configured".
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: /Slack/ }));
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: new RegExp(ACC_EXT_BOUND_NOT_CONFIGURED) }));
    expect(container.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(container.querySelector('[data-sdk-part="section-header-count"] [aria-hidden="true"]')?.textContent).toBe('2');

    // Search narrows further and Clear restores all 4 rows.
    fireEvent.click(screen.getByRole('button', { name: ACC_NAV_SEARCH }));
    const input = screen.getByRole('searchbox');
    fireEvent.change(input, { target: { value: 'does_not_exist' } });
    expect(container.querySelectorAll('tbody tr')).toHaveLength(0);
    expect(container.querySelector('[data-sdk-part="section-header-count"]')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(container.querySelectorAll('tbody tr')).toHaveLength(4);
    expect(container.querySelector('[data-sdk-part="section-header-count"] [aria-hidden="true"]')?.textContent).toBe('4');
  });

  it('shows the page empty state only when there are neither bound nor candidate agents', () => {
    const onBind = vi.fn();
    renderBoundTab({ rows: [], doc: { ...BINDINGS_DOC, bindings: [] }, onBind });

    expect(screen.getByText('No agent is connected through Agent Channels yet')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Publish an agent' }));
    expect(onBind).toHaveBeenCalledWith();
  });

  it('renders self-describing binding items ordered by column.order and filters dynamically', () => {
    const customDoc: ExtensionBindingsDoc = {
      schema: 'extension-bindings/v1',
      extension: 'ext-sync',
      applies_to: 'binds',
      column: { title: 'Sync targets', order: ['gcs', 'bq'] },
      bind: { title: 'Connect target', ready: 'Ready', pick_label: 'Destination' },
      bindings: [
        {
          agent: 'checkout_assistant',
          summary: 'BigQuery export active',
          items: [
            { id: 'bq', label: 'BigQuery', icon: 'symbol:chat_bubble' },
            { id: 's3', label: 'S3 Mirror' },
          ],
        },
        {
          agent: 'returns_assistant',
          summary: 'GCS archive active',
          items: [{ id: 'gcs', label: 'Cloud Storage', icon: '/brand/extensions/ext-sync/icons/gcs?v=1234abcd' }],
        },
      ],
      notes: [],
    };
    const { container } = renderBoundTab({ doc: customDoc });

    const bodyRows = [...container.querySelectorAll('tbody tr')];
    expect(bodyRows[0].querySelector('[data-col="binding"]')?.textContent).toContain('BigQuery');
    expect(bodyRows[0].querySelector('[data-col="binding"]')?.textContent).toContain('S3 Mirror');
    expect(bodyRows[1].querySelector('[data-extension-mark="gcs"]')?.getAttribute('src')).toBe(
      '/brand/extensions/ext-sync/icons/gcs?v=1234abcd',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Filter by Sync targets' }));
    const options = [...screen.getAllByRole('menuitemcheckbox')].map((el) => el.textContent);
    expect(options[0]).toContain('Cloud Storage');
    expect(options[1]).toContain('BigQuery');
    expect(options[2]).toContain('S3 Mirror');

    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: /BigQuery/ }));
    expect(container.querySelectorAll('tbody tr')).toHaveLength(1);
    expect(container.querySelector('tbody tr [data-col="agent"]')?.textContent).toBe('checkout_assistant');
  });
});

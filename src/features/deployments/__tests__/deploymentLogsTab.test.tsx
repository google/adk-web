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

// Deployments' Logs tab: a deep link's trace opens as the search
// in the page header and its window as the range; the entries are the shared table on a section card with nothing above
// it; every filter sits in the head of the column it filters (Severity on the server and in the table, Revision once
// the entries name two); Copy Cloud Logging link is the header's icon; the tabs switch in place; an empty stream shows
// the telemetry command.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { createFakeHubClient } from '../../../hub/testing/index.ts';
import { withHubOverrides, type AgentRow, type HubClient, type ReadQuery } from '../../../hub/index.ts';
import { PlatformQueryProvider } from '../../../platform/query/index.ts';
import { DeploymentsView } from '../DeploymentsView.tsx';
import {
  ACC_DEP_LOGS_COPY_LINK,
  ACC_DEP_LOGS_RETRY,
  ACC_DEP_TAB_LOGS,
  ACC_DEP_TAB_OVERVIEW,
  ACC_O28S_RANGE_30D,
  ACC_O28S_RANGE_7D,
  ADK_LOGS_ENABLED_EMPTY_BODY,
  ADK_LOGS_TELEMETRY_OFF_TITLE,
  ADK_LOGS_V2_EMPTY_TITLE,
  ADK_PAGE_LOADING,
  adkLogsV2EmptyCommand,
} from '../../../copy.ts';

const byId = (id: string) => document.getElementById(id);
const NOW = Date.now();
const at = (msAgo: number) => new Date(NOW - msAgo).toISOString();
const ENTRIES = [
  { id: 'e1', timestamp: at(60_000), severity: 'INFO', log: 'run.googleapis.com/stdout', message: 'Invocation e-1 started for session sess-7', revision: 'run-00002', trace: 'sess-7' },
  { id: 'e2', timestamp: at(50_000), severity: 'ERROR', log: 'run.googleapis.com/stderr', message: 'Tool lookup_invoice failed: timeout', revision: 'run-00002', trace: 'sess-7' },
  { id: 'e3', timestamp: at(40_000), severity: 'WARNING', log: 'run.googleapis.com/stdout', message: 'Retrying LLM request', revision: 'run-00001', trace: 'sess-8' },
];
const logCalls: ReadQuery[] = [];
let customEntries: typeof ENTRIES | null = null;

let testHubClient: HubClient = createFakeHubClient();

function stubBackend() {
  logCalls.length = 0;
  customEntries = null;
  const rows: AgentRow[] = [
    {
      agent: 'billing_assistant',
      env: 'run',
      target: 'cloud_run',
      where: 'p / us-central1',
      state: 'ready',
      you_can: ['view', 'chat'],
      stage: 'Prod',
      id: 'billing_assistant-run',
      project: 'p',
      region: 'us-central1',
      resource: 'projects/p/locations/us-central1/services/billing_assistant-run',
      display_name: 'billing_assistant_run',
    } as unknown as AgentRow,
  ];
  testHubClient = createFakeHubClient({
    listAgents: async () => ({ schema: 'agents-list/v1', rows, notes: [] }),
    listRevisions: async (agent, opts) => ({ schema: 'revisions/v1', agent, env: opts?.env ?? 'run', current: 'run-00002', traffic: [], revisions: [] }),
    listLogs: async (agent, opts) => {
      const q = opts ?? {};
      logCalls.push(q);
      const source = customEntries ?? ENTRIES;
      const min = q.severity === 'ERROR' ? ['ERROR'] : null;
      return {
        schema: 'deployments-logs/v1',
        agent,
        filter: 'resource.type="cloud_run_revision"',
        consoleUrl: '',
        entries: source.filter((e) => !min || min.includes(e.severity)).reverse(),
      };
    },
  });
}

const renderAt = (path: string, ui: React.ReactNode = <DeploymentsView />) =>
  render(
    <ThemeProvider>
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>
      </PlatformQueryProvider>
    </ThemeProvider>,
  );

const LOGS = 'adk-deployment-billing_assistant-run-logs';
const TABLE = `${LOGS}-table`;
const rowIds = () => [...document.querySelectorAll(`#${TABLE} tbody tr[data-log-row]`)].map((r) => r.getAttribute('data-log-row'));
const funnel = (col: string) => byId(`${TABLE}-filter-${col}`)!;

describe('a deployment’s Overview | Logs', () => {
  beforeEach(stubBackend);
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    window.sessionStorage.clear();
    window.localStorage.clear();
  });

  it('a deep link opens the deployment’s Logs tab with its trace as the search and its window as the range', async () => {
    const from = NOW - 90_000;
    renderAt(`/agents/billing_assistant/deployments?deployment=billing_assistant-run&view=logs&trace=sess-7&from=${from}&to=${NOW}`);
    await waitFor(() => expect(byId(TABLE)).toBeTruthy());
    const tabs = screen.getByRole('tablist', { name: 'Deployment details' });
    expect(within(tabs).getByRole('tab', { name: ACC_DEP_TAB_LOGS }).getAttribute('aria-selected')).toBe('true');
    expect(logCalls.some((c) => c.since === new Date(from).toISOString())).toBe(true);
    await waitFor(() => expect(rowIds().sort()).toEqual(['e1', 'e2']));
    expect((byId(`${LOGS}-search`) as HTMLInputElement).value).toBe('sess-7');
    // The search, the range and the link live in the page header; nothing sits between the tabs and the card.
    expect(byId(`${LOGS}-search`)!.closest('[data-adk-header-controls]')).toBeTruthy();
    expect(byId(`${LOGS}-range`)!.closest('[data-adk-header-controls]')).toBeTruthy();
    expect(document.querySelector('[data-deployment-logs] [role="toolbar"]')).toBeNull();
    expect(byId(`${LOGS}-card`)!.hasAttribute('data-section-card')).toBe(true);
    fireEvent.click(byId(`${LOGS}-search-clear`)!);
    await waitFor(() => expect(rowIds().sort()).toEqual(['e1', 'e2', 'e3']));
  });

  it('filters in the column heads: Severity asks the server, Revision shows once two are named, and no match keeps the head', async () => {
    renderAt('/agents/billing_assistant/deployments?deployment=billing_assistant-run&view=logs');
    await waitFor(() => expect(rowIds()).toHaveLength(3));
    // Body text is Body M in ink: the severity a word after its mark, the log its own name.
    const e2 = byId(`${LOGS}-row-e2`)!;
    expect(e2.querySelector('[data-col="severity"]')!.textContent).toBe('Error');
    expect(e2.querySelector('[data-col="log"]')!.textContent).toBe('stderr');
    fireEvent.click(funnel('revision'));
    fireEvent.click(await waitFor(() => byId(`${TABLE}-filter-revision-run-00001`)!));
    expect(rowIds()).toEqual(['e3']);
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    fireEvent.click(funnel('severity'));
    fireEvent.click(await waitFor(() => byId(`${TABLE}-filter-severity-ERROR`)!));
    await waitFor(() => expect(logCalls.some((c) => c.severity === 'ERROR')).toBe(true));
    // Error and run-00001 match nothing: the head stays, with one line and Clear filters in the card.
    await waitFor(() => expect(byId(`${LOGS}-no-match`)).toBeTruthy());
    expect(byId(TABLE)!.querySelector('thead')).toBeTruthy();
    fireEvent.click(byId(`${LOGS}-clear`)!);
    await waitFor(() => expect(rowIds()).toHaveLength(3));
  });

  it('copies the Cloud Logging link from the header icon', async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    renderAt('/agents/billing_assistant/deployments?deployment=billing_assistant-run&view=logs');
    await waitFor(() => expect(rowIds()).toHaveLength(3));
    const copy = byId(`${LOGS}-copy-link`)!;
    expect(copy.getAttribute('aria-label')).toBe(ACC_DEP_LOGS_COPY_LINK);
    fireEvent.click(copy);
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('https://console.cloud.google.com/logs/query;query='));
  });

  it('a press on an entry opens its JSON under it', async () => {
    renderAt('/agents/billing_assistant/deployments?deployment=billing_assistant-run&view=logs');
    await waitFor(() => expect(rowIds()).toHaveLength(3));
    const row = byId(`${LOGS}-row-e2`)!;
    expect(row.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(row.querySelector('td')!);
    await waitFor(() => expect(document.querySelector('[data-log-detail]')).toBeTruthy());
    expect(row.getAttribute('aria-expanded')).toBe('true');
    expect(document.querySelector('[data-log-detail]')!.textContent).toContain('lookup_invoice');
  });

  it('opens on Overview; the Logs tab writes `view=logs` and Overview leaves the entries', async () => {
    renderAt('/agents/billing_assistant/deployments?deployment=billing_assistant-run');
    await waitFor(() => expect(byId('adk-deployment-canvas')).toBeTruthy());
    const tabs = screen.getByRole('tablist', { name: 'Deployment details' });
    expect(within(tabs).getByRole('tab', { name: ACC_DEP_TAB_OVERVIEW }).getAttribute('aria-selected')).toBe('true');
    fireEvent.click(within(tabs).getByRole('tab', { name: ACC_DEP_TAB_LOGS }));
    await waitFor(() => expect(byId(TABLE)).toBeTruthy());
    fireEvent.click(within(tabs).getByRole('tab', { name: ACC_DEP_TAB_OVERVIEW }));
    await waitFor(() => expect(byId(TABLE)).toBeNull());
    expect(byId(`${LOGS}-range`)).toBeNull();
  });

  it('shows AdkEmptyState with the telemetry command when the log stream is empty', async () => {
    customEntries = [];
    renderAt('/agents/billing_assistant/deployments?view=logs');
    await waitFor(() => expect(byId(`${LOGS}-empty`)).toBeTruthy());
    expect(byId(`${LOGS}-empty`)!.textContent).toContain(adkLogsV2EmptyCommand('billing_assistant'));
  });

  it('shows loading and never shows the empty state while the log stream read is pending', async () => {
    testHubClient = withHubOverrides(testHubClient, {
      listLogs: () => new Promise(() => {}),
    });
    renderAt('/agents/billing_assistant/deployments?deployment=billing_assistant-run&view=logs');
    await waitFor(() => expect(byId(`${LOGS}-loading`)).toBeTruthy());
    expect(screen.getByRole('status', { name: ADK_PAGE_LOADING })).toBeTruthy();
    expect(byId(`${LOGS}-empty`)).toBeNull();
    expect(screen.queryByText(ADK_LOGS_V2_EMPTY_TITLE)).toBeNull();
  });

  it('formats Cloud Run request entries from httpRequest when message is empty', async () => {
    testHubClient = withHubOverrides(testHubClient, {
      listLogs: async (agent) => ({
        schema: 'deployments-logs/v1',
        agent,
        filter: 'resource.type="cloud_run_revision"',
        consoleUrl: '',
        entries: [
          {
            id: 'req-1',
            timestamp: at(30_000),
            severity: 'INFO',
            log: 'requests',
            message: '',
            revision: 'run-00002',
            httpRequest: { method: 'POST', path: '/a2a/app', status: 200, latencyMs: 3394.26 },
          },
            {
              id: 'req-no-status',
              timestamp: at(20_000),
              severity: 'INFO',
              log: 'requests',
              message: '',
              revision: 'run-00002',
              httpRequest: { method: 'GET', path: '/health' },
            },
          ],
        }),
    });
    renderAt('/agents/billing_assistant/deployments?deployment=billing_assistant-run&view=logs');
    await waitFor(() => expect(byId(`${LOGS}-row-req-1`)).toBeTruthy());
    const msg1 = byId(`${LOGS}-row-req-1`)!.querySelector('[data-col="message"]')!.textContent ?? '';
    expect(msg1).toContain('POST');
    expect(msg1).toContain('200');
    expect(msg1).toContain('/a2a/app');
    expect(msg1).toContain('3394 ms');

    const msg2 = byId(`${LOGS}-row-req-no-status`)!.querySelector('[data-col="message"]')!.textContent ?? '';
    expect(msg2).toContain('GET');
    expect(msg2).toContain('/health');
    expect(byId(`${LOGS}-row-req-1`)!.querySelector('[data-col="message"] [data-sdk-pattern="truncated-text"]')?.textContent).toBe('/a2a/app');
  });

  it('draws Message and Revision cells with TruncatedText so cut text shows its full value in a tooltip', async () => {
    renderAt('/agents/billing_assistant/deployments?deployment=billing_assistant-run&view=logs');
    await waitFor(() => expect(rowIds()).toHaveLength(3));
    const e1 = byId(`${LOGS}-row-e1`)!;
    expect(e1.querySelector('[data-col="message"] [data-sdk-pattern="truncated-text"]')?.textContent).toBe('Invocation e-1 started for session sess-7');
    expect(e1.querySelector('[data-col="revision"] [data-sdk-pattern="truncated-text"]')?.textContent).toBe('run-00002');
  });

  it('offers 7d and 30d ranges bounded to anchor, sends link to as until, and refreshes anchor cleanly', async () => {
    let fakeNow = NOW;
    const nowSpy = vi.spyOn(Date, 'now').mockImplementation(() => fakeNow);
    try {
      const from = fakeNow - 90_000;
      const to = fakeNow - 10_000;
      renderAt(`/agents/billing_assistant/deployments?deployment=billing_assistant-run&view=logs&from=${from}&to=${to}`);
      await waitFor(() => expect(logCalls.length).toBeGreaterThanOrEqual(1));
      expect(logCalls[0].since).toBe(new Date(from).toISOString());
      expect(logCalls[0].until).toBe(new Date(to).toISOString());

      cleanup();
      logCalls.length = 0;

      renderAt('/agents/billing_assistant/deployments?deployment=billing_assistant-run&view=logs');
      await waitFor(() => expect(logCalls.length).toBeGreaterThanOrEqual(1));
      expect(logCalls[0].since).toBe(new Date(fakeNow - 3_600_000).toISOString());
      expect(logCalls[0].until).toBe(new Date(fakeNow).toISOString());

      fakeNow += 5_000;
      const callsBefore7d = logCalls.length;
      fireEvent.click(byId(`${LOGS}-range`)!);
      fireEvent.click(await screen.findByRole('option', { name: ACC_O28S_RANGE_7D }));
      await waitFor(() => expect(logCalls.length).toBe(callsBefore7d + 1));
      const call7d = logCalls[logCalls.length - 1];
      expect(call7d.until).toBe(new Date(fakeNow).toISOString());
      expect(call7d.since).toBe(new Date(fakeNow - 7 * 86_400_000).toISOString());

      fakeNow += 5_000;
      const callsBefore30d = logCalls.length;
      fireEvent.click(byId(`${LOGS}-range`)!);
      fireEvent.click(await screen.findByRole('option', { name: ACC_O28S_RANGE_30D }));
      await waitFor(() => expect(logCalls.length).toBe(callsBefore30d + 1));
      const call30d = logCalls[logCalls.length - 1];
      expect(call30d.until).toBe(new Date(fakeNow).toISOString());
      expect(call30d.since).toBe(new Date(fakeNow - 30 * 86_400_000).toISOString());
    } finally {
      nowSpy.mockRestore();
    }
  });

  it('refreshes the window anchor on Retry without double-fetching and formats dates across multi-day or 7d/30d ranges', async () => {
    let fakeNow = NOW;
    const nowSpy = vi.spyOn(Date, 'now').mockImplementation(() => fakeNow);
    try {
      let shouldFail = true;
      testHubClient = withHubOverrides(testHubClient, {
        listLogs: async (agent, opts) => {
          const q = opts ?? {};
          logCalls.push(q);
          if (shouldFail) throw new Error('temporary failure');
          return {
            schema: 'deployments-logs/v1',
            agent,
            filter: 'resource.type="cloud_run_revision"',
            consoleUrl: '',
            entries: [
              { id: 'old', timestamp: new Date(fakeNow - 2 * 86_400_000).toISOString(), severity: 'INFO', log: 'stdout', message: 'Older entry', revision: 'run-00001' },
            ],
          };
        },
      });
      renderAt('/agents/billing_assistant/deployments?deployment=billing_assistant-run&view=logs');
      await waitFor(() => expect(byId(`${LOGS}-retry`)).toBeTruthy());
      expect(byId(`${LOGS}-retry`)!.textContent).toBe(ACC_DEP_LOGS_RETRY);
      const callsBeforeRetry = logCalls.length;
      fakeNow += 12_000;
      shouldFail = false;
      fireEvent.click(byId(`${LOGS}-retry`)!);
      await waitFor(() => expect(byId(`${LOGS}-row-old`)).toBeTruthy());
      expect(logCalls.length).toBe(callsBeforeRetry + 1);
      expect(logCalls[logCalls.length - 1].since).toBe(new Date(fakeNow - 3_600_000).toISOString());

      const timeText = byId(`${LOGS}-row-old`)!.querySelector('[data-col="time"]')!.textContent ?? '';
      expect(timeText).toMatch(/[A-Z][a-z]{2}\s+\d/);
      expect(timeText).not.toContain('·');
    } finally {
      nowSpy.mockRestore();
    }
  });

  it('shows telemetry-off empty state with enable command when Cloud Logging API is disabled and confirmed-enabled copy otherwise', async () => {
    testHubClient = withHubOverrides(testHubClient, {
      listLogs: async (agent) => ({
        schema: 'deployments-logs/v1',
        agent,
        filter: 'resource.type="cloud_run_revision"',
        consoleUrl: '',
        entries: [],
        telemetry: {
          state: 'off',
          reason: 'api_disabled',
          api: 'logging.googleapis.com',
          project: 'p',
          enable_command: 'gcloud services enable logging.googleapis.com --project=p',
        },
      }),
    });
    renderAt('/agents/billing_assistant/deployments?deployment=billing_assistant-run&view=logs');
    await waitFor(() => expect(byId(`${LOGS}-telemetry-off`)).toBeTruthy());
    const off = byId(`${LOGS}-telemetry-off`)!;
    expect(off.textContent).toContain(ADK_LOGS_TELEMETRY_OFF_TITLE);
    expect(off.querySelector('code')?.textContent).toBe('gcloud services enable logging.googleapis.com --project=p');

    cleanup();
    testHubClient = withHubOverrides(testHubClient, {
      listLogs: async (agent) => ({
        schema: 'deployments-logs/v1',
        agent,
        filter: 'resource.type="cloud_run_revision"',
        consoleUrl: '',
        entries: [],
        telemetry: {
          state: 'enabled',
          reason: 'none',
          api: 'logging.googleapis.com',
          project: 'p',
        },
      }),
    });
    renderAt('/agents/billing_assistant/deployments?deployment=billing_assistant-run&view=logs');
    await waitFor(() => expect(byId(`${LOGS}-empty`)).toBeTruthy());
    expect(byId(`${LOGS}-empty`)!.textContent).toContain(ADK_LOGS_ENABLED_EMPTY_BODY);
  });
});

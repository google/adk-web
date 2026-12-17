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

// Sessions vs traces (Oct 27 ACLI & ACC sync): sessions are a local-dev tool opened from the Playground header;
// deployed traffic is Operate → Traces, read per environment from telemetry, never from the session store.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ROUTES } from '../../../routes.ts';
import { navModelFor, navItems, type NavContext } from '../../navigation/navModel.ts';
import { moduleForPath } from '../../../platform/navigation/modules.ts';
import { agentEnvironments } from '../../../hub/fixtureEnvironments.ts';
import { TracesView } from '../TracesView.tsx';
import { envTelemetry } from '../tracesModel.ts';
import {
  ADK_NAV_TRACES,
  TRACES_LIST_ADD_BIGQUERY,
} from '../../../copy.ts';

const fleet = vi.hoisted(() => ({ agents: [] as { app: string; deployments: never[]; deployedRevision: string | null }[] }));
vi.mock('../../../platform/fleet/fleetModel.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../platform/fleet/fleetModel.ts')>();
  return { ...real, useFleet: () => ({ agents: fleet.agents, isLoading: false }) };
});

const ctx = (patch: Partial<NavContext>): NavContext => ({
  path: ROUTES.DEV_TOOLS_ADK_PLAYGROUND,
  app: 'billing_assistant',
  localApps: ['billing_assistant'],
  ...patch,
});

const renderTraces = (app = 'billing_assistant') =>
  render(
    <ThemeProvider>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false } } })}>
        <MemoryRouter initialEntries={[`/agents/${app}${ROUTES.DEV_TOOLS_ADK_TRACES}`]}>
          <TracesView />
        </MemoryRouter>
      </QueryClientProvider>
    </ThemeProvider>,
  );

beforeEach(() => {
  fleet.agents = [
    { app: 'billing_assistant', deployments: [], deployedRevision: '3a7c1d5' },
    { app: 'inventory_agent', deployments: [], deployedRevision: '7d1c4f9' },
  ];
});

afterEach(() => cleanup());

describe('Sessions vs traces: navigation', () => {
  it('lists Operate → Traces, never Operate → Sessions', () => {
    const traces = navItems(navModelFor(ctx({}))).map((i) => i.id);
    expect(traces).toContain('traces');
    expect(traces).not.toContain('sessions');
    expect(navItems(navModelFor(ctx({}))).find((i) => i.id === 'traces')?.label).toBe(ADK_NAV_TRACES);
    expect(moduleForPath(ROUTES.DEV_TOOLS_ADK_TRACES)).toBe('traces');
  });
});

describe('Sessions vs traces: telemetry tiers', () => {
  it('reads Cloud Trace in dev, BigQuery with content in staging and prod, and keeps one environment uncaptured', () => {
    const [dev, staging, prod] = agentEnvironments({ app: 'billing_assistant', deployments: [], deployedRevision: null });
    expect(envTelemetry(dev, false, 'billing_assistant')).toMatchObject({ source: 'cloud_trace', contentCaptured: true, bigQueryProvisioned: false });
    expect(envTelemetry(staging, false, 'billing_assistant')).toMatchObject({ source: 'bigquery', contentCaptured: true });
    expect(envTelemetry(prod, false, 'billing_assistant')).toMatchObject({ source: 'bigquery', bigQueryProvisioned: true });
    expect(envTelemetry(dev, true).source).toBe('bigquery');

    const inventoryStaging = agentEnvironments({ app: 'inventory_agent', deployments: [], deployedRevision: null }).find((e) => e.id === 'staging')!;
    expect(envTelemetry(inventoryStaging, false, 'inventory_agent')).toMatchObject({ source: 'cloud_trace', contentCaptured: false });
    // The BigQuery upgrade adds history, not message content.
    expect(envTelemetry(inventoryStaging, true, 'inventory_agent')).toMatchObject({ source: 'bigquery', contentCaptured: false });
  });
});

const openMoreItems = async () => {
  fireEvent.click(document.getElementById('adk-traces-more')!);
  return within(await screen.findByRole('menu')).getAllByRole('menuitem').map((r) => r.textContent ?? '');
};

describe('Operate → Traces view', { timeout: 20_000 }, () => {
  it('opens on prod (BigQuery) and offers BigQuery history in dev from the header More menu', async () => {
    renderTraces();
    expect(screen.getByRole('heading', { name: ADK_NAV_TRACES })).toBeTruthy();
    const prodItems = await openMoreItems();
    expect(prodItems.some((t) => /About/.test(t))).toBe(false);
    expect(prodItems.some((t) => t.includes(TRACES_LIST_ADD_BIGQUERY))).toBe(false);
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });

    fireEvent.click(document.getElementById('adk-traces-env')!);
    fireEvent.click(await screen.findByText('Development'));
    const devItems = await openMoreItems();
    expect(devItems.some((t) => /About/.test(t))).toBe(false);
    fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: new RegExp(TRACES_LIST_ADD_BIGQUERY) }));
    expect((await screen.findByRole('dialog')).textContent).toContain('agents-cli hub add --catalog-project trailhead-sandbox --telemetry-dataset <dataset> <resource>');
    fireEvent.click(document.getElementById('adk-traces-bigquery-dialog-done')!);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const afterItems = await openMoreItems();
    expect(afterItems.some((t) => t.includes(TRACES_LIST_ADD_BIGQUERY))).toBe(false);
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
  });

  it('shows the grant command instead of an empty table for a denied project', () => {
    renderTraces('inventory_agent');
    expect(document.getElementById('adk-traces-denied')?.textContent).toContain('trailhead-ops-prod');
    expect(document.getElementById('adk-traces-table')).toBeNull();
  });
});

describe('Sessions vs traces: no "Local only" gates', () => {
  it('opens a cloud-only agent on its Overview with every page enabled', () => {
    const c = ctx({ app: 'docs_qa_bot', localApps: ['billing_assistant'], agents: [{ app: 'docs_qa_bot', local: false }] });
    expect(navItems(navModelFor(c)).filter((i) => !i.route)).toEqual([]);
    const top = navModelFor({ ...c, path: ROUTES.DEV_TOOLS_ADK_HOME });
    expect(navItems(top).find((i) => i.id === 'agent:docs_qa_bot')?.route).toBe(ROUTES.DEV_TOOLS_ADK_AGENT_OVERVIEW);
  });
});

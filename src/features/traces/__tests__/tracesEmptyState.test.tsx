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

// An agent with no runs yet: a core agent is told how runs get there; an extension's agent is not (its runs come from the
// extension's hook, not from `agents-cli playground` or traffic in dev).
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { clearAgentsListCache, type AgentRow, type TraceListDoc } from '../../../hub/index.ts';
import { createFakeHubClient } from '../../../hub/testing/createFakeHubClient.ts';

import { PlatformQueryProvider, type HubClient } from '../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
vi.mock('../../../platform/fleet/fleetModel.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../platform/fleet/fleetModel.ts')>();
  // The deployed agent's one dev environment, as the fleet lists it.
  const agents = [{ app: 'demo_tools', local: false, deployments: [{ id: 'd1', variant: 'main', project: 'p', region: 'us-central1', target: 'cloud_run', env: 'dev', state: 'ready' }] }];
  return { ...real, useFleet: () => ({ agents: agents as never, isLoading: false }) };
});

const { TracesRoute } = await import('../run/TracesRoute.tsx');

const FLEET = 'trailhead / us-central1-a / acli / team';
const ROWS: AgentRow[] = [
  { agent: 'elia', target: 'substrate', kind: 'actor', fleet: FLEET, where: FLEET, state: 'awake', you_can: ['view', 'chat'], stage: 'Prod', extension: 'substrate', extension_label: 'Substrate' },
  { agent: 'demo_tools', target: 'cloud_run', env: 'dev', where: 'p / us-central1', state: 'serving', you_can: ['view', 'chat'], stage: 'Dev' },
];

afterEach(() => {
  cleanup();
  clearAgentsListCache();
  testHubClient = undefined;
});

const open = (
  app: string,
  traceDoc: Partial<TraceListDoc> = {},
) => {
  clearAgentsListCache();
  testHubClient = createFakeHubClient({
      transport: 'http',
      listAgents: async () => ({ schema: 'agents-list/v1', rows: ROWS, notes: [] }),
      listTraces: async (agent) => ({
        schema: 'trace-list/v1',
        agent,
        source: 'cloud_trace',
        content_captured: false,
        bigquery_provisioned: false,
        traces: [],
        notes: [],
        ...traceDoc,
      }),
    });
  return render(
    <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[`/agents/${app}/traces`]}>
        <TracesRoute />
      </MemoryRouter>
    </PlatformQueryProvider>,
  );
};

describe('the Traces empty state', () => {
  it("says there are no traces yet for an extension's agent, with no command and no traffic in dev", async () => {
    open('elia');
    await waitFor(() => expect(document.getElementById('adk-traces-empty')).toBeTruthy());
    const empty = document.getElementById('adk-traces-empty')!;
    expect(empty.textContent).toContain('No traces yet for elia.');
    expect(empty.textContent).not.toMatch(/serves traffic|agents-cli|playground|in dev/i);
    expect(empty.querySelector('[data-adk-command]')).toBeNull();
  });

  it('keeps the core agent copy', async () => {
    open('demo_tools');
    await waitFor(() => expect(document.getElementById('adk-traces-empty')).toBeTruthy());
    const empty = document.getElementById('adk-traces-empty')!;
    expect(empty.textContent).toContain('Each conversation with the agent records a run of its model calls and tool calls.');
    expect(empty.textContent).toContain('Open Playground');
  });

  it('shows telemetry-off empty state with enable command and hides NO_CONTENT notes when Cloud Trace API is disabled', async () => {
    open('demo_tools', {
      notes: ['Cloud Trace spans do not capture prompt or response text by default.'],
      telemetry: {
        state: 'off',
        reason: 'api_disabled',
        api: 'cloudtrace.googleapis.com',
        project: 'p',
        enable_command: 'gcloud services enable cloudtrace.googleapis.com --project=p',
      },
    });
    await waitFor(() => expect(document.getElementById('adk-traces-telemetry-off')).toBeTruthy());
    const off = document.getElementById('adk-traces-telemetry-off')!;
    expect(off.textContent).toContain('Tracing is turned off');
    expect(off.querySelector('code')?.textContent).toBe('gcloud services enable cloudtrace.googleapis.com --project=p');
    expect(document.getElementById('adk-traces-notes')).toBeNull();
  });

  it('shows telemetry-off empty state with redeploy command when agent telemetry export is disabled', async () => {
    open('demo_tools', {
      telemetry: {
        state: 'off',
        reason: 'agent_telemetry_disabled',
        project: 'p',
        enable_command: 'agents-cli deploy --agent demo_tools --environment dev',
      },
    });
    await waitFor(() => expect(document.getElementById('adk-traces-telemetry-off')).toBeTruthy());
    const off = document.getElementById('adk-traces-telemetry-off')!;
    expect(off.textContent).toContain('Telemetry export is disabled on this deployment.');
    expect(off.querySelector('code')?.textContent).toBe('agents-cli deploy --agent demo_tools --environment dev');
  });

  it('distinguishes confirmed-enabled telemetry with no traffic in the range from unknown telemetry', async () => {
    open('demo_tools', {
      telemetry: { state: 'enabled', reason: 'none', project: 'p' },
    });
    await waitFor(() => expect(document.getElementById('adk-traces-empty')).toBeTruthy());
    const empty = document.getElementById('adk-traces-empty')!;
    expect(empty.textContent).toContain('No traces in this time range');
    expect(empty.textContent).toContain('Telemetry is enabled for this deployment.');
    expect(empty.textContent).toContain('Open Playground');
  });

  it('surfaces waiting BigQuery observability state with copyable CommandRow remediation command', async () => {
    open('demo_tools', {
      observability: {
        state: 'waiting',
        backend: 'bqaa',
        dataset: 'demo_tools_telemetry',
        reason: 'bq_setup_incomplete',
        action_command: 'agents-cli observability enable --provision-only --agent demo_tools --project p --region us-central1',
      },
    });
    await waitFor(() => expect(document.getElementById('adk-traces-observability-status')).toBeTruthy());
    const status = document.getElementById('adk-traces-observability-status')!;
    expect(status.getAttribute('data-state')).toBe('waiting');
    expect(status.textContent).toContain('BigQuery observability waiting');
    expect(status.querySelector('code')?.textContent).toBe(
      'agents-cli observability enable --provision-only --agent demo_tools --project p --region us-central1',
    );
    expect(document.getElementById('adk-traces-observability-command-copy')).toBeTruthy();
  });

  it('surfaces off BigQuery observability state when not enabled', async () => {
    open('demo_tools', {
      observability: {
        state: 'off',
        backend: 'bqaa',
        reason: 'not_enabled',
        action_command: 'agents-cli observability enable --environment dev',
      },
    });
    await waitFor(() => expect(document.getElementById('adk-traces-observability-status')).toBeTruthy());
    const offStatus = document.getElementById('adk-traces-observability-status')!;
    expect(offStatus.getAttribute('data-state')).toBe('off');
    expect(offStatus.textContent).toContain('BigQuery observability off');
    expect(offStatus.querySelector('code')?.textContent).toBe('agents-cli observability enable --environment dev');
    expect(document.getElementById('adk-traces-observability-command-copy')).toBeTruthy();
  });

  it('surfaces on BigQuery observability state on empty lists with and without dataset without duplicating heading', async () => {
    open('demo_tools', {
      source: 'bigquery',
      bigquery_provisioned: true,
      observability: {
        state: 'on',
        backend: 'bqaa',
        dataset: 'demo_tools_telemetry',
        reason: 'active',
      },
    });
    await waitFor(() => expect(document.getElementById('adk-traces-observability-status')).toBeTruthy());
    const withDataset = document.getElementById('adk-traces-observability-status')!;
    expect(withDataset.getAttribute('data-state')).toBe('on');
    expect(withDataset.textContent).toContain('demo_tools_telemetry');

    cleanup();
    open('demo_tools', {
      source: 'bigquery',
      bigquery_provisioned: true,
      observability: {
        state: 'on',
        backend: 'bqaa',
        reason: 'active',
      },
    });
    await waitFor(() => expect(document.getElementById('adk-traces-observability-status')).toBeTruthy());
    const withoutDataset = document.getElementById('adk-traces-observability-status')!;
    expect(withoutDataset.querySelectorAll('p')).toHaveLength(1);
    expect(withoutDataset.textContent).toBe('BigQuery observability on');
  });

  it('renders disabled_history_retained banner above populated traces and hides banner when healthy on', async () => {
    const sampleTrace = {
      id: 'sess-1',
      title: 'Check weather',
      start: new Date().toISOString(),
      duration_ms: 420,
      status: 'ok' as const,
      source: 'deployed' as const,
    };

    open('demo_tools', {
      source: 'bigquery',
      bigquery_provisioned: true,
      traces: [sampleTrace],
      observability: {
        state: 'off',
        backend: 'bqaa',
        dataset: 'demo_tools_telemetry',
        reason: 'disabled_history_retained',
        action_command: 'agents-cli observability enable --environment dev',
      },
    });
    await waitFor(() => expect(document.getElementById('adk-traces-observability-status')).toBeTruthy());
    const retained = document.getElementById('adk-traces-observability-status')!;
    expect(retained.getAttribute('data-state')).toBe('off');
    expect(retained.textContent).toContain('Existing sessions remain readable.');
    expect(document.getElementById('adk-traces-histogram')).toBeTruthy();

    cleanup();
    open('demo_tools', {
      source: 'bigquery',
      bigquery_provisioned: true,
      traces: [sampleTrace],
      observability: {
        state: 'on',
        backend: 'bqaa',
        dataset: 'demo_tools_telemetry',
        reason: 'active',
      },
    });
    await waitFor(() => expect(document.getElementById('adk-traces-histogram')).toBeTruthy());
    expect(document.getElementById('adk-traces-observability-status')).toBeNull();
  });
});

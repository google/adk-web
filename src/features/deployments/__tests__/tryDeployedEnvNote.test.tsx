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

// "Talk to a deployed agent" warns about production traffic only for a row whose stage is Prod (the hub's
// `stage_for_env`); dev, staging and a row with no env get a neutral note.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { QueryClient } from '@tanstack/react-query';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { ADK_TRY_NOTE_TITLE_NO_ENV, ADK_TRY_WARNING_TITLE } from '../../../copy.ts';
import type { AgentRow } from '../../../hub/index.ts';
import { createFakeHubClient } from '../../../hub/testing/index.ts';
import { listDeployments } from '../../../platform/core/hubMappers.ts';
import { PlatformQueryProvider } from '../../../platform/query/index.ts';
import { TryDeployedDialog } from '../TryDeployedDialog.tsx';
import type { Deployment } from '../../../platform/core/adkTypes.ts';

const row = (fields: Pick<AgentRow, 'stage'> & { env?: string; tier?: AgentRow['tier'] }): AgentRow => ({
  agent: 'live_bench_tool',
  target: 'cloud_run',
  where: 'projects/p/locations/us-central1/services/live-bench-tool-cr',
  state: 'serving',
  you_can: ['chat'],
  ...fields,
});

/** The dialog for the one deployment `listDeployments` maps from `r`, as the Deployments page and Playground get it. */
async function renderFor(r: AgentRow, extraProps: Partial<React.ComponentProps<typeof TryDeployedDialog>> = {}) {
  const hub = createFakeHubClient({ listAgents: async () => ({ schema: 'agents-list/v1', rows: [r] }) });
  const res = await listDeployments(hub, 'live_bench_tool');
  const deployments = (res as { deployments: Deployment[] }).deployments;
  expect(deployments).toHaveLength(1);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <PlatformQueryProvider client={hub} queryClient={client}>
      <ThemeProvider>
        <TryDeployedDialog
          open
          onClose={vi.fn()}
          app="live_bench_tool"
          project="workspace-default"
          deployments={deployments}
          onStart={vi.fn()}
          {...extraProps}
        />
      </ThemeProvider>
    </PlatformQueryProvider>,
  );
  await screen.findByRole('dialog');
}

const title = () => document.querySelector('#adk-try-warning')?.textContent ?? '';
const warns = () => !!document.querySelector('#adk-try .text-ui-warning');

describe('Talk to a deployed agent: production warning by stage (#231)', () => {
  afterEach(() => {
    cleanup();
  });

  // `nonprod` warns: the hub's stage_for_env calls it Prod, and so does the Playground.
  it.each(['prod', 'production', 'eu-prod', 'nonprod'])('warns about production traffic for env %s at stage Prod', async (env) => {
    await renderFor(row({ env, stage: 'Prod' }));
    expect(title()).toContain(ADK_TRY_WARNING_TITLE);
    expect(warns()).toBe(true);
  });

  it.each([
    ['dev', 'Dev'],
    ['staging', 'Staging'],
  ] as const)('shows a neutral note naming env %s at stage %s', async (env, stage) => {
    await renderFor(row({ env, stage }));
    expect(title()).toContain(`This is the ${env} environment, not production`);
    expect(title()).not.toContain(ADK_TRY_WARNING_TITLE);
    expect(warns()).toBe(false);
  });

  // An unlisted row has no env; its stage is a placeholder, so even Prod must not warn.
  it.each(['Dev', 'Prod'] as const)('shows the no-env note for a row with no env at stage %s', async (stage) => {
    await renderFor(row({ stage }));
    expect(title()).toContain(ADK_TRY_NOTE_TITLE_NO_ENV);
    expect(warns()).toBe(false);
  });

  it('treats an unset tier (tier: null) as non-prod even when the env name contains prod', async () => {
    await renderFor(row({ env: 'preprod', stage: 'Dev', tier: null }));
    expect(title()).toContain('This is the preprod environment, not production');
    expect(warns()).toBe(false);
  });

  it('uses the selected deployment project for billing copy and hides the deployment select when locked', async () => {
    await renderFor(
      {
        ...row({ env: 'prod', stage: 'Prod' }),
        where: 'projects/billing-prod-proj/locations/us-central1/services/live-bench-tool-prod',
      },
      { lockedDeployment: true },
    );
    expect(document.querySelector('#adk-try-deployment')).toBeNull();
    expect(document.querySelector('#adk-try')?.textContent).toContain('billed to billing-prod-proj');
    expect(document.querySelector('#adk-try')?.textContent).not.toContain('billed to workspace-default');
  });
});

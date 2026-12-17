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

// "Talk to a deployed agent" can open before the deployments query resolves (the Playground header). When
// the list arrives, the dialog picks the first deployment unless the person already chose one.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient } from '@tanstack/react-query';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import type { AgentRow, AgentsList } from '../../../hub/index.ts';
import { createFakeHubClient } from '../../../hub/testing/index.ts';
import { useAppDeployments } from '../../../platform/core/state.ts';
import type { Deployment } from '../../../platform/core/adkTypes.ts';
import { TryDeployedDialog } from '../TryDeployedDialog.tsx';

import { PlatformQueryProvider, type HubClient } from '../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
const row = (env: string): AgentRow => ({
  agent: 'live_bench_tool',
  env,
  stage: 'Dev',
  target: 'cloud_run',
  where: `projects/p/locations/us-central1/services/live-bench-tool-${env}`,
  state: 'serving',
  you_can: ['chat'],
});

const deployment = (id: string, state: Deployment['state'] = 'ready'): Deployment => ({
  id,
  target: 'cloud_run',
  region: 'us-central1',
  project: 'p',
  resourceName: `projects/p/locations/us-central1/services/${id}`,
  displayName: id,
  state,
  labels: { env: 'dev' },
  matchesApp: true,
});

const Harness: React.FC<{ onStart: (d: Deployment, user: string) => void }> = ({ onStart }) => {
  const { mine } = useAppDeployments('live_bench_tool');
  return <TryDeployedDialog open onClose={vi.fn()} app="live_bench_tool" project="p" deployments={mine} onStart={onStart} />;
};

const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
const wrap = (node: React.ReactNode) => (
  <PlatformQueryProvider client={testHubClient} queryClient={client}>
    <ThemeProvider>{node}</ThemeProvider>
  </PlatformQueryProvider>
);

const start = () => document.querySelector<HTMLButtonElement>('#adk-try-start')!;
const submit = () => fireEvent.submit(document.querySelector('#adk-try')!);

describe('Talk to a deployed agent: deployments that load after the dialog opens (#330)', () => {
  afterEach(() => {
    cleanup();
    client.clear();
    testHubClient = undefined;
  });

  it('picks the first deployment once the list arrives and enables Start', async () => {
    let resolve!: (doc: AgentsList) => void;
    const listed = new Promise<AgentsList>((r) => (resolve = r));
    testHubClient = createFakeHubClient({ listAgents: () => listed });
    const onStart = vi.fn();
    render(wrap(<Harness onStart={onStart} />));
    await screen.findByRole('dialog');
    expect(start().disabled).toBe(true);

    resolve({ schema: 'agents-list/v1', rows: [row('dev'), row('staging')] });
    await waitFor(() => expect(start().disabled).toBe(false));
    submit();
    expect(onStart).toHaveBeenCalledTimes(1);
    expect(onStart.mock.calls[0][0].env).toBe('dev');
  });

  it("keeps the person's choice when the list changes", async () => {
    testHubClient = createFakeHubClient({});
    const onStart = vi.fn();
    const props = { open: true, onClose: vi.fn(), app: 'a', project: 'p', onStart };
    const { rerender } = render(wrap(<TryDeployedDialog {...props} deployments={[deployment('one'), deployment('two')]} />));
    await screen.findByRole('dialog');
    fireEvent.click(document.querySelector('#adk-try-deployment')!);
    fireEvent.click(await screen.findByText(/^two:/));

    rerender(wrap(<TryDeployedDialog {...props} deployments={[deployment('zero'), deployment('one'), deployment('two')]} />));
    await waitFor(() => expect(start().disabled).toBe(false));
    submit();
    expect(onStart.mock.calls[0][0].id).toBe('two');
  });

  it('skips a first row in failed state', async () => {
    testHubClient = createFakeHubClient({});
    const onStart = vi.fn();
    const props = { open: true, onClose: vi.fn(), app: 'a', project: 'p', onStart };
    const { rerender } = render(wrap(<TryDeployedDialog {...props} deployments={[]} />));
    await screen.findByRole('dialog');
    rerender(wrap(<TryDeployedDialog {...props} deployments={[deployment('broken', 'failed'), deployment('ok')]} />));
    await waitFor(() => expect(start().disabled).toBe(false));
    submit();
    expect(onStart.mock.calls[0][0].id).toBe('ok');
  });

  it('selects initialId once it appears in the late list', async () => {
    testHubClient = createFakeHubClient({});
    const onStart = vi.fn();
    const props = { open: true, onClose: vi.fn(), app: 'a', project: 'p', initialId: 'two', onStart };
    const { rerender } = render(wrap(<TryDeployedDialog {...props} deployments={[]} />));
    await screen.findByRole('dialog');
    expect(start().disabled).toBe(true);
    rerender(wrap(<TryDeployedDialog {...props} deployments={[deployment('one'), deployment('two')]} />));
    await waitFor(() => expect(start().disabled).toBe(false));
    submit();
    expect(onStart.mock.calls[0][0].id).toBe('two');
  });

  it('falls back to the first usable deployment when the chosen one is failed', async () => {
    testHubClient = createFakeHubClient({});
    const onStart = vi.fn();
    const props = { open: true, onClose: vi.fn(), app: 'a', project: 'p', initialId: 'broken', onStart };
    render(wrap(<TryDeployedDialog {...props} deployments={[deployment('broken', 'failed'), deployment('ok')]} />));
    await screen.findByRole('dialog');
    await waitFor(() => expect(start().disabled).toBe(false));
    submit();
    expect(onStart.mock.calls[0][0].id).toBe('ok');
  });
});

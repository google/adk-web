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

// The deploy dialog: reads deploy defaults, renders honest `agents-cli deploy` flags,
// starts a hub deploy job via `HubClient.startDeploy`, streams SSE output (`streamJobEvents`), supports cancelling
// (`cancelJob`) and hiding while keeping the job running (`AdkDeploymentsView` shows View log and refreshes on settle).
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { useNavigate } from 'react-router-dom';
import type { AgentRow, JobEvent } from '../../../hub/index.ts';
import { createFakeHubClient } from '../../../hub/testing/index.ts';
import { ExtensionHostProvider, createExtensionHost } from '../../../platform/extensions/index.ts';
import type { ExtensionSpec } from '../../../platform/extensions/spec.ts';
import { DeploymentsView } from '../DeploymentsView.tsx';
import { NewDeployDialog } from '../NewDeployDialog.tsx';
import { resetDeployJobsForTests } from '../deployJobStore.ts';
import { renderOperate, resetOperateBackend, withOperateClient, stubOperateBackend } from '../../../platform/shared/__tests__/operateFixture.tsx';
import { resetAccModeForTests } from '../../../platform/shared/mode.ts';
import type { AgentSource } from '../../../platform/core/adkTypes.ts';
import { ACC_DEP_REVISIONS_BACK, ADK_DEPLOY_DIALOG_AGENT_IDENTITY, ADK_DEPLOY_DIALOG_IAP } from '../../../copy.ts';

const DIRTY: AgentSource = { branch: 'main', commit: '3a7c1d5', subject: 'Answer refund questions in one sentence', changed: ['agent.py'] };

const defaults = vi.hoisted(() => ({ source: null as AgentSource | null, manifestRegion: undefined as string | undefined }));

vi.mock('../../../platform/core/hubMappers.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../platform/core/hubMappers.ts')>()),
  getDeployDefaults: async () => ({
    project: 'p',
    region: 'us-central1',
    displayName: 'billing_assistant',
    description: '',
    serviceName: 'billing-assistant',
    source: defaults.source,
    ...(defaults.manifestRegion ? { manifestRegion: defaults.manifestRegion } : {}),
    identity: 'billing-assistant',
    gatewayPolicy: 'trailhead-default',
  }),
}));

function stubDeployDefaults(source: AgentSource | null) {
  defaults.source = source;
}

const renderDialog = (onClose = vi.fn()) =>
  renderOperate(
    '/agents/billing_assistant/deployments?deploy=1',
    <NewDeployDialog open onClose={onClose} app="billing_assistant" project="p" region="us-central1" runtimes={[]} />,
  );

const note = () => document.querySelector('#adk-new-deploy-source-note > span:last-child')?.textContent ?? '';
const warns = () => !!document.querySelector('#adk-new-deploy-source-note .text-ui-warning');
const cliSnippet = () => document.querySelector('#adk-new-deploy-cli pre')?.textContent ?? '';

const SLOW = { timeout: 5000 };

describe('New deploy form, hub job execution, streaming logs and cancellation (#32)', { timeout: 20_000 }, () => {
  afterEach(() => {
    defaults.manifestRegion = undefined;
    cleanup();
    resetDeployJobsForTests();
    resetOperateBackend();
    resetAccModeForTests();
    vi.unstubAllGlobals();
  });

  it('warns that a file on this machine is not committed, then names the commit once Last commit is picked', async () => {
    stubDeployDefaults(DIRTY);
    renderDialog();
    await waitFor(() => expect(note()).toBe('agent.py isn’t committed, so no commit matches this deploy.'), SLOW);
    expect(warns()).toBe(true);
    fireEvent.click(screen.getByRole('combobox', { name: /^Source/ }));
    fireEvent.click(screen.getByText('Last commit: 3a7c1d5'));
    await waitFor(() => expect(note()).toBe('3a7c1d5 on main: Answer refund questions in one sentence'));
    expect(warns()).toBe(false);
  });

  it('names the commit when nothing is uncommitted, and counts files past one', async () => {
    stubDeployDefaults({ ...DIRTY, changed: [] });
    renderDialog();
    await waitFor(() => expect(note()).toBe('3a7c1d5 on main: Answer refund questions in one sentence'), SLOW);
    cleanup();
    stubDeployDefaults({ ...DIRTY, changed: ['agent.py', 'tools.py'] });
    renderDialog();
    await waitFor(() => expect(note()).toBe('2 files aren’t committed, so no commit matches this deploy.'), SLOW);
  });

  it('shows identity and gateway facts, reflects real CLI flags per target, and omits Source without git', async () => {
    stubDeployDefaults(null);
    renderDialog();
    await waitFor(() => expect(document.getElementById('adk-new-deploy-identity')!.textContent).toBe('billing-assistant'), SLOW);
    expect(document.getElementById('adk-new-deploy-gateway')!.textContent).toBe('trailhead-default');
    expect(document.getElementById('adk-new-deploy-source')).toBeNull();
    expect(cliSnippet()).toBe('agents-cli deploy --yes --deployment-target agent_runtime --project p --region us-central1 --environment dev --agent-identity');
    expect(document.querySelector('#adk-new-deploy-cli pre')?.className.split(/\s+/)).toEqual(
      expect.arrayContaining(['overflow-x-hidden', 'whitespace-pre-wrap']),
    );

    fireEvent.click(screen.getByRole('switch', { name: ADK_DEPLOY_DIALOG_AGENT_IDENTITY }));
    expect(cliSnippet()).toContain('--no-agent-identity');

    fireEvent.click(screen.getByRole('combobox', { name: /^Where it runs/ }));
    fireEvent.click(screen.getByText('Cloud Run'));
    await waitFor(() => expect(document.getElementById('adk-new-deploy-service')).toBeTruthy());
    fireEvent.click(screen.getByRole('switch', { name: ADK_DEPLOY_DIALOG_IAP }));
    expect(cliSnippet()).toBe('agents-cli deploy --yes --deployment-target cloud_run --project p --region us-central1 --environment dev --iap');
  });

  it('opens on the agent manifest region, not the connected one (#1216)', async () => {
    defaults.manifestRegion = 'us-east1';
    stubDeployDefaults(null);
    renderDialog();
    await waitFor(() => expect(cliSnippet()).toContain('--region us-east1'), SLOW);
    expect((document.getElementById('adk-new-deploy-region') as HTMLInputElement).value).toBe('us-east1');
  });

  it('takes a typed region into the command and the deploy request, and blocks one the CLI refuses (#1216)', async () => {
    const startDeploy = vi.fn(async () => ({ job_id: 'deploy-billing_assistant-1' }));
    withOperateClient(createFakeHubClient({ startDeploy, async *streamJobEvents(): AsyncIterable<JobEvent> {} }));
    stubDeployDefaults(null);
    renderDialog();
    await waitFor(() => expect(document.getElementById('adk-new-deploy-identity')!.textContent).toBe('billing-assistant'), SLOW);
    const field = document.getElementById('adk-new-deploy-region') as HTMLInputElement;
    fireEvent.change(field, { target: { value: 'me-central2' } });
    expect(cliSnippet()).toContain('--region me-central2');
    fireEvent.change(field, { target: { value: 'us-east' } });
    expect((document.getElementById('adk-new-deploy-start') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(field, { target: { value: 'us-east1' } });
    expect(cliSnippet()).toContain('--region us-east1');
    fireEvent.click(document.getElementById('adk-new-deploy-start')!);
    await waitFor(() => expect(startDeploy).toHaveBeenCalled());
    expect((startDeploy.mock.calls[0] as unknown[])[1]).toMatchObject({ region: 'us-east1' });
  });

  it('trims and lowercases a typed region before the command and the request (#1216)', async () => {
    const startDeploy = vi.fn(async () => ({ job_id: 'deploy-billing_assistant-1' }));
    withOperateClient(createFakeHubClient({ startDeploy, async *streamJobEvents(): AsyncIterable<JobEvent> {} }));
    stubDeployDefaults(null);
    renderDialog();
    await waitFor(() => expect(document.getElementById('adk-new-deploy-identity')!.textContent).toBe('billing-assistant'), SLOW);
    fireEvent.change(document.getElementById('adk-new-deploy-region')!, { target: { value: ' US-East1 ' } });
    expect(cliSnippet()).toContain('--region us-east1');
    fireEvent.click(document.getElementById('adk-new-deploy-start')!);
    await waitFor(() => expect(startDeploy).toHaveBeenCalled());
    expect((startDeploy.mock.calls[0] as unknown[])[1]).toMatchObject({ region: 'us-east1' });
  });

  it('opens on the environment a Deploy to Staging link names and where the agent already runs', async () => {
    stubDeployDefaults(null);
    renderOperate(
      '/agents/billing_assistant/deployments?deploy=1&deployEnv=stg',
      <NewDeployDialog open onClose={vi.fn()} app="billing_assistant" project="p" region="us-central1" runtimes={[]} initialEnv="stg" initialTarget="cloud_run" />,
    );
    await waitFor(() => expect(document.getElementById('adk-new-deploy-identity')!.textContent).toBe('billing-assistant'), SLOW);
    expect(cliSnippet()).toBe('agents-cli deploy --yes --deployment-target cloud_run --project p --region us-central1 --environment staging');
  });

  it('starts a hub deploy job, strips ANSI from streamed output, and completes on job_end', async () => {
    const startDeploy = vi.fn(async () => ({ job_id: 'deploy-billing_assistant-1' }));
    withOperateClient(
      createFakeHubClient({
        startDeploy,
        async *streamJobEvents(): AsyncIterable<JobEvent> {
          yield { offset: 0, type: 'output', text: '\u001b[32mBuilding image...\u001b[0m' };
          yield { offset: 1, type: 'stderr', text: 'Pushing image' };
          yield { offset: 2, type: 'job_end', state: 'succeeded', exit_code: 0 };
        },
      }),
    );
    stubDeployDefaults(DIRTY);
    const onClose = vi.fn();
    renderDialog(onClose);
    await waitFor(() => expect(note()).not.toBe(''), SLOW);

    fireEvent.click(document.getElementById('adk-new-deploy-start')!);

    await waitFor(() => expect(startDeploy).toHaveBeenCalledTimes(1));
    expect(startDeploy).toHaveBeenCalledWith(
      'billing_assistant',
      expect.objectContaining({ target: 'agent_runtime', env: 'dev', project: 'p', region: 'us-central1', agent_identity: true }),
      expect.anything(),
    );
    await waitFor(() => expect(document.getElementById('adk-new-deploy-status')?.textContent).toBe('Deployed'));
    expect(document.getElementById('adk-new-deploy-log')?.textContent).toBe('Building image...\nPushing image');
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.click(document.getElementById('adk-new-deploy-done')!);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('shows deploy/v1 progress, log and result lines, and the step a failed deploy stopped at', async () => {
    const run = async (events: JobEvent[]) => {
      withOperateClient(
        createFakeHubClient({
          startDeploy: vi.fn(async () => ({ job_id: 'deploy-billing_assistant-2' })),
          async *streamJobEvents(): AsyncIterable<JobEvent> {
            yield* events;
          },
        }),
      );
      stubDeployDefaults(null);
      renderDialog();
      await waitFor(() => expect((document.getElementById('adk-new-deploy-start') as HTMLButtonElement | null)?.disabled).toBe(false), SLOW);
      fireEvent.click(document.getElementById('adk-new-deploy-start')!);
      await waitFor(() => expect(document.getElementById('adk-new-deploy-status')?.textContent).not.toBe('Deploying'));
      return document.getElementById('adk-new-deploy-log')?.textContent;
    };
    const ts = '2026-11-20T10:00:00.000Z';
    const progress = { offset: 0, type: 'progress', ts, step: 'deploy', message: 'Deploying billing-assistant to Cloud Run' };
    const gcloud = { offset: 1, type: 'log', ts, level: 'info', source: 'gcloud', message: 'Routing traffic.....done' };

    expect(
      await run([
        progress,
        gcloud,
        { offset: 2, type: 'result', ts, data: { schema: 'deploy/v1', url: 'https://billing-assistant-1.us-central1.run.app' } },
        { offset: 3, type: 'job_end', state: 'succeeded', exit_code: 0 },
      ]),
    ).toBe('Deploying billing-assistant to Cloud Run\nRouting traffic.....done\nDeployed: https://billing-assistant-1.us-central1.run.app');
    cleanup();
    resetDeployJobsForTests();

    expect(
      await run([
        progress,
        { offset: 1, type: 'error', ts, error: { code: 'failed', message: 'Cloud Run deployment failed (exit code 1)', exit_code: 1, step: 'deploy' } },
        { offset: 2, type: 'job_end', state: 'failed', exit_code: 1 },
      ]),
    ).toBe('Deploying billing-assistant to Cloud Run\nFailed at deploy: Cloud Run deployment failed (exit code 1)');
  });

  it('re-attaches to an active job on 409 job_running and supports cancelling via cancelJob', async () => {
    const { HubError } = await import('../../../hub/index.ts');
    let finishStream!: (ev: JobEvent) => void;
    const cancelJob = vi.fn(async (id: string) => {
      finishStream({ offset: 1, type: 'job_end', state: 'cancelled', exit_code: 130 });
      return { job_id: id, state: 'cancelled' as const };
    });
    withOperateClient(
      createFakeHubClient({
        startDeploy: vi.fn(async () => {
          throw new HubError('already running', 409, 'job_running', { job_id: 'deploy-existing-99' });
        }),
        async *streamJobEvents(): AsyncIterable<JobEvent> {
          yield { offset: 0, type: 'output', text: 'Reattached output line' };
          yield await new Promise<JobEvent>((resolve) => {
            finishStream = resolve;
          });
        },
        cancelJob,
      }),
    );

    stubDeployDefaults(null);
    renderDialog();
    await waitFor(() => expect((document.getElementById('adk-new-deploy-start') as HTMLButtonElement | null)?.disabled).toBe(false), SLOW);
    fireEvent.click(document.getElementById('adk-new-deploy-start')!);

    await waitFor(() => expect(document.getElementById('adk-new-deploy-log')?.textContent).toContain('Reattached output line'));
    expect(document.getElementById('adk-new-deploy-status')?.textContent).toBe('Deploying');

    fireEvent.click(document.getElementById('adk-new-deploy-stop')!);
    await waitFor(() => expect(cancelJob).toHaveBeenCalledWith('deploy-existing-99'));
    await waitFor(() => expect(document.getElementById('adk-new-deploy-status')?.textContent).toBe('Deployment canceled'));
  });

  it('settles as interrupted instead of succeeded when the event stream closes without job_end (#2168)', async () => {
    withOperateClient(
      createFakeHubClient({
        startDeploy: vi.fn(async () => ({ job_id: 'deploy-eof-1' })),
        async *streamJobEvents(): AsyncIterable<JobEvent> {
          yield { offset: 0, type: 'output', text: 'Uploading bundle...' };
          // Stream ends cleanly without a job_end frame (e.g. hub restart mid-deploy).
        },
      }),
    );

    stubDeployDefaults(null);
    renderDialog();
    await waitFor(() => expect((document.getElementById('adk-new-deploy-start') as HTMLButtonElement | null)?.disabled).toBe(false), SLOW);
    fireEvent.click(document.getElementById('adk-new-deploy-start')!);

    await waitFor(() => expect(document.getElementById('adk-new-deploy-status')?.dataset.phase).toBe('interrupted'));
    expect(document.getElementById('adk-new-deploy-status')?.textContent).toContain(
      'Deployment interrupted: the stream closed before the deployment finished.',
    );
    expect(document.getElementById('adk-new-deploy-status')?.textContent).not.toBe('Deployed');
    expect(document.getElementById('adk-new-deploy-log')?.textContent).toContain('Uploading bundle...');
  });

  it('closes on 202 onto Overview rollout card, shows View log on landing table, and refreshes deployments when settled', async () => {
    stubOperateBackend();
    let resolveEnd!: (ev: JobEvent) => void;
    const base = createFakeHubClient();
    const listAgents = vi.fn(() => base.listAgents());
    withOperateClient(
      createFakeHubClient({
        listAgents,
        startDeploy: vi.fn(async () => ({ job_id: 'deploy-bg-1' })),
        async *streamJobEvents(): AsyncIterable<JobEvent> {
          yield { offset: 0, type: 'progress', step: 'validate', message: 'Validating configuration' };
          yield { offset: 1, type: 'output', text: 'Step 1/2' };
          yield await new Promise<JobEvent>((resolve) => {
            resolveEnd = resolve;
          });
        },
      }),
    );

    const BackTrigger: React.FC = () => {
      const navigate = useNavigate();
      return (
        <button id="test-back-to-list" type="button" onClick={() => navigate('/agents/billing_assistant/deployments')}>
          {ACC_DEP_REVISIONS_BACK}
        </button>
      );
    };

    renderOperate(
      '/agents/billing_assistant/deployments',
      <>
        <BackTrigger />
        <DeploymentsView />
      </>,
    );
    await waitFor(() => expect(document.getElementById('adk-deployments-new')).toBeTruthy(), SLOW);

    fireEvent.click(document.getElementById('adk-deployments-new')!);
    const nameInput = await waitFor(() => {
      const el = document.getElementById('adk-new-deploy-name') as HTMLInputElement | null;
      expect(el).toBeTruthy();
      return el!;
    }, SLOW);
    fireEvent.change(nameInput, { target: { value: 'billing-assistant-2' } });
    await waitFor(() => expect((document.getElementById('adk-new-deploy-start') as HTMLButtonElement | null)?.disabled).toBe(false), SLOW);
    fireEvent.click(document.getElementById('adk-new-deploy-start')!);

    // Dialog closes immediately on 202 and opens the deployment's Overview rollout card.
    await waitFor(() => expect(document.getElementById('adk-new-deploy')).toBeNull());
    await waitFor(() => expect(document.getElementById('adk-deploy-rollout-status')).toBeTruthy());
    expect(document.getElementById('adk-deploy-rollout-status')?.textContent).toContain('Validating configuration');

    // Back to landing table shows Deploying row + in-progress banner with View log.
    fireEvent.click(document.getElementById('test-back-to-list')!);
    await waitFor(() => expect(document.getElementById('adk-deployments-list-table')).toBeTruthy());
    await waitFor(() => expect(document.getElementById('adk-deployments-view-log')).toBeTruthy());

    // View log navigates back to the Overview rollout card with the live log intact.
    fireEvent.click(document.getElementById('adk-deployments-view-log')!);
    await waitFor(() => expect(document.getElementById('adk-deploy-rollout-log-toggle')).toBeTruthy());
    fireEvent.click(document.getElementById('adk-deploy-rollout-log-toggle')!);
    await waitFor(() => expect(document.getElementById('adk-deploy-rollout-log')?.textContent).toContain('Step 1/2'));

    const callsBeforeEnd = listAgents.mock.calls.length;
    resolveEnd({ offset: 2, type: 'job_end', state: 'succeeded', exit_code: 0 });
    await waitFor(() => expect(document.getElementById('adk-deploy-rollout-status')?.dataset.phase).toBe('succeeded'));
    await waitFor(() => expect(listAgents.mock.calls.length).toBeGreaterThan(callsBeforeEnd));
  });

  it('shows Cloud Run update vs create hint and keeps dialog open on pre-202 start error', async () => {
    const { HubError } = await import('../../../hub/index.ts');
    stubDeployDefaults(null);
    withOperateClient(
      createFakeHubClient({
        startDeploy: vi.fn(async () => {
          throw new HubError('Permission denied on Cloud Run service', 403, 'forbidden');
        }),
      }),
    );

    const existingCloudRun = {
      id: 'ba-run',
      target: 'cloud_run' as const,
      region: 'us-central1',
      project: 'p',
      resourceName: 'projects/p/locations/us-central1/services/billing-assistant',
      labels: { env: 'dev' },
      matchesApp: true,
      env: 'dev',
    };

    const onStarted = vi.fn();
    renderOperate(
      '/agents/billing_assistant/deployments?deploy=1',
      <NewDeployDialog
        open
        onClose={vi.fn()}
        onStarted={onStarted}
        app="billing_assistant"
        project="p"
        region="us-central1"
        runtimes={[]}
        deployments={[existingCloudRun]}
        initialTarget="cloud_run"
      />,
    );

    const serviceInput = (await waitFor(() => {
      const el = document.getElementById('adk-new-deploy-service') as HTMLInputElement | null;
      expect(el).toBeTruthy();
      return el!;
    }, SLOW));
    expect(screen.getByText(/Updates existing Cloud Run service "billing-assistant"/)).toBeTruthy();

    fireEvent.change(serviceInput, { target: { value: 'billing-assistant-v2' } });
    expect(screen.getByText(/Creates a new Cloud Run service named "billing-assistant-v2"/)).toBeTruthy();

    fireEvent.click(document.getElementById('adk-new-deploy-start')!);
    await waitFor(() => expect(document.getElementById('adk-new-deploy-error')?.textContent).toContain('Permission denied'));
    expect(onStarted).not.toHaveBeenCalled();
    expect(document.getElementById('adk-new-deploy')).toBeTruthy();
  });

  it('offers the agent’s own environments and a free-text custom environment option', async () => {
    stubDeployDefaults(null);
    renderOperate(
      '/agents/billing_assistant/deployments?deploy=1',
      <NewDeployDialog
        open
        onClose={vi.fn()}
        app="billing_assistant"
        project="p"
        region="us-central1"
        runtimes={[]}
        environments={['dev', 'qa', 'eu-prod']}
      />,
    );
    await waitFor(() => expect(document.getElementById('adk-new-deploy-env')).toBeTruthy(), SLOW);
    fireEvent.click(screen.getByRole('combobox', { name: /^Environment/ }));
    const options = screen.getAllByRole('option');
    expect(options).toHaveLength(4);
    expect(options[0].textContent).toContain('Development');
    expect(options[1].textContent).toContain('qa');
    expect(options[2].textContent).toContain('eu-prod');
    expect(options[3].textContent).toContain('Custom environment');

    fireEvent.click(screen.getByRole('option', { name: 'Custom environment' }));
    const input = await screen.findByLabelText('Environment name');
    fireEvent.change(input, { target: { value: 'preprod' } });
    expect(cliSnippet()).toContain('--environment preprod');
  });

  it('never defaults to a prod-tier env and deduplicates canonical aliases like prd/prod', async () => {
    stubDeployDefaults(null);
    renderOperate(
      '/agents/billing_assistant/deployments?deploy=1',
      <NewDeployDialog
        open
        onClose={vi.fn()}
        app="billing_assistant"
        project="p"
        region="us-central1"
        runtimes={[]}
        environments={['test', 'qa', 'eu-prod']}
        envTiers={{ test: 'staging', qa: 'staging', 'eu-prod': 'prod' }}
      />,
    );
    await waitFor(() => expect(document.getElementById('adk-new-deploy-env')).toBeTruthy(), SLOW);
    expect(cliSnippet()).toContain('--environment test');

    cleanup();
    renderOperate(
      '/agents/billing_assistant/deployments?deploy=1',
      <NewDeployDialog
        open
        onClose={vi.fn()}
        app="billing_assistant"
        project="p"
        region="us-central1"
        runtimes={[]}
        environments={['live']}
        envTiers={{ live: 'prod' }}
      />,
    );
    await waitFor(() => expect(screen.getByLabelText('Environment name')).toBeTruthy(), SLOW);

    cleanup();
    renderOperate(
      '/agents/billing_assistant/deployments?deploy=1',
      <NewDeployDialog
        open
        onClose={vi.fn()}
        app="billing_assistant"
        project="p"
        region="us-central1"
        runtimes={[]}
        environments={['prd']}
        initialEnv="prod"
      />,
    );
    await waitFor(() => expect(document.getElementById('adk-new-deploy-env')).toBeTruthy(), SLOW);
    fireEvent.click(screen.getByRole('combobox', { name: /^Environment/ }));
    expect(screen.getAllByRole('option')).toHaveLength(2);
  });

  it('derives DeploymentsView dialog options from local manifest environments + tiers, keeping dev for infra cicd', async () => {
    stubDeployDefaults(null);
    const openViewWithRows = async (rows: AgentRow[]) => {
      withOperateClient(createFakeHubClient({ listAgents: async () => ({ schema: 'agents-list/v1', rows }) }));
      renderOperate('/agents/billing_assistant/deployments', <DeploymentsView />);
      await waitFor(() => expect(document.getElementById('adk-deployments-new')).toBeTruthy(), SLOW);
      fireEvent.click(document.getElementById('adk-deployments-new')!);
      await waitFor(() => expect(document.getElementById('adk-new-deploy-env')).toBeTruthy(), SLOW);
      const snippet = cliSnippet();
      fireEvent.click(screen.getByRole('combobox', { name: /^Environment/ }));
      const options = screen.getAllByRole('option').map((o) => o.textContent ?? '');
      cleanup();
      return { snippet, options };
    };

    // infra cicd manifest (`staging`, `prod` only): dev stays available and default.
    const cicd = await openViewWithRows([
      {
        agent: 'billing_assistant',
        target: 'local',
        where: '~/bot',
        state: 'not deployed',
        you_can: ['view', 'deploy'],
        stage: 'Build',
        environments: [
          { name: 'staging', tier: 'staging' },
          { name: 'prod', tier: 'prod' },
        ],
      },
    ]);
    expect(cicd.snippet).toContain('--environment dev');
    expect(cicd.options.map((t) => t.replace(/check$/, ''))).toEqual(['Development', 'Staging', 'Production', 'Custom environment']);

    // Undeployed custom prod-tier manifest (`eu-live` prod, `qa` staging): never defaults to `eu-live`.
    const customProdFirst = await openViewWithRows([
      {
        agent: 'billing_assistant',
        target: 'local',
        where: '~/bot',
        state: 'not deployed',
        you_can: ['view', 'deploy'],
        stage: 'Build',
        environments: [
          { name: 'eu-live', tier: 'prod' },
          { name: 'qa', tier: 'staging' },
        ],
      },
    ]);
    expect(customProdFirst.snippet).toContain('--environment dev');
    expect(customProdFirst.options.map((t) => t.replace(/check$/, ''))).toEqual(['Development', 'eu-live', 'qa', 'Custom environment']);

    // 2-env manifest (`dev`, `prod`): no phantom Staging option.
    const twoEnv = await openViewWithRows([
      {
        agent: 'billing_assistant',
        target: 'local',
        where: '~/bot',
        state: 'not deployed',
        you_can: ['view', 'deploy'],
        stage: 'Build',
        environments: [
          { name: 'dev', tier: 'dev' },
          { name: 'prod', tier: 'prod' },
        ],
      },
    ]);
    expect(twoEnv.snippet).toContain('--environment dev');
    expect(twoEnv.options.map((t) => t.replace(/check$/, ''))).toEqual(['Development', 'Production', 'Custom environment']);

    // Custom dev-tier env (`sandbox` after `qa`): opens on `sandbox` without injecting an implicit `dev`.
    const customDevTier = await openViewWithRows([
      {
        agent: 'billing_assistant',
        target: 'local',
        where: '~/bot',
        state: 'not deployed',
        you_can: ['view', 'deploy'],
        stage: 'Build',
        environments: [
          { name: 'qa', tier: 'staging' },
          { name: 'sandbox', tier: 'dev' },
          { name: 'prod', tier: 'prod' },
        ],
      },
    ]);
    expect(customDevTier.snippet).toContain('--environment sandbox');
    expect(customDevTier.options.map((t) => t.replace(/check$/, ''))).toEqual(['qa', 'sandbox', 'Production', 'Custom environment']);
  });

  it('keeps extension deploy flags copy-only so the main preview matches the job payload (#1983)', async () => {
    const startDeploy = vi.fn(async () => ({ job_id: 'deploy-billing_assistant-ext-1' }));
    withOperateClient(
      createFakeHubClient({
        startDeploy,
        async *streamJobEvents(): AsyncIterable<JobEvent> {
          yield { offset: 0, type: 'job_end', state: 'succeeded', exit_code: 0 };
        },
      }),
    );
    stubDeployDefaults(null);
    const deployGateSpec: ExtensionSpec = {
      id: 'example-gate',
      name: 'example-gate',
      displayName: 'Example Gate',
      version: '1.0.0',
      tier: 'partner',
      manifest: {
        schema: 'agents-cli-extension/v1alpha1',
        name: 'example-gate',
        commands: {
          override: {
            deploy: {
              run: ['uv', 'run', 'example-gate', 'deploy'],
              inputs: {
                attach_gate: { type: 'boolean', title: 'Attach Gate', default: true },
                gate_schedule: { type: 'string', title: 'Gate schedule', default: '0 */6 * * *' },
              },
            },
          },
        },
      },
      packageSource: 'pypi:example-gate',
      description: 'Deploy gate',
      icon: 'extension',
      installed: true,
      enabled: true,
      renderMode: 'a2ui',
      scope: 'project',
      extensionRoot: './extensions/example-gate',
      tabKind: 'bundle',
      readCommands: [],
      writeCommands: [],
      commands: {},
      tabs: [],
      cliCommands: ['agents-cli deploy'],
      overrides: {
        deploy: {
          run: ['uv', 'run', 'example-gate', 'deploy'],
          inputs: {
            attach_gate: { type: 'boolean', title: 'Attach Gate', default: true },
            gate_schedule: { type: 'string', title: 'Gate schedule', default: '0 */6 * * *' },
          },
        },
      },
      installs: [{ name: 'example-gate', source: 'pypi:example-gate', ref: '1.0.0', sha: '0'.repeat(40), scope: 'project', project: 'billing_assistant' }],
      manifestYaml: '',
    };
    const host = createExtensionHost({ initialExtensions: [deployGateSpec] });
    renderOperate(
      '/agents/billing_assistant/deployments?deploy=1',
      <ExtensionHostProvider host={host}>
        <NewDeployDialog open onClose={vi.fn()} app="billing_assistant" project="p" region="us-central1" runtimes={[]} />
      </ExtensionHostProvider>,
    );
    await waitFor(() => expect(document.getElementById('adk-new-deploy-identity')!.textContent).toBe('billing-assistant'), SLOW);

    // Extension panel is copy-only: no interactive form controls, explicit note, guidance flags, and a copyable snippet.
    const extPanel = document.getElementById('adk-deploy-ext');
    expect(extPanel).toBeTruthy();
    expect(within(extPanel!).queryByRole('switch')).toBeNull();
    expect(within(extPanel!).queryByRole('combobox')).toBeNull();
    expect(within(extPanel!).queryByRole('textbox')).toBeNull();
    expect(document.getElementById('adk-deploy-ext-note')?.textContent).toMatch(/Deploy button does not send extension flags/i);
    expect(within(extPanel!).getByText('Attach Gate (--attach-gate)')).toBeTruthy();
    expect(within(extPanel!).getByText('Gate schedule (--gate-schedule)')).toBeTruthy();

    const extSnippet = document.querySelector('#adk-deploy-ext-command pre')?.textContent ?? '';
    expect(extSnippet).toBe('agents-cli deploy --attach-gate --gate-schedule="0 */6 * * *"');
    expect(within(document.getElementById('adk-deploy-ext-command')!).getByRole('button', { name: 'Copy code' })).toBeTruthy();

    // Main command preview matches the exact core command the job runs and excludes extension flags.
    expect(cliSnippet()).toBe(
      'agents-cli deploy --yes --deployment-target agent_runtime --project p --region us-central1 --environment dev --agent-identity',
    );
    expect(cliSnippet()).not.toContain('--attach-gate');
    expect(cliSnippet()).not.toContain('--gate-schedule');

    // Submitting Deploy sends only the core J2 deploy options and never includes extension inputs.
    fireEvent.click(document.getElementById('adk-new-deploy-start')!);
    await waitFor(() => expect(startDeploy).toHaveBeenCalledTimes(1));
    const payload = (startDeploy.mock.calls[0] as unknown[])[1] as Record<string, unknown>;
    expect(payload).toEqual({
      target: 'agent_runtime',
      env: 'dev',
      project: 'p',
      region: 'us-central1',
      agent_identity: true,
    });
    expect(payload).not.toHaveProperty('attach_gate');
    expect(payload).not.toHaveProperty('gate_schedule');
    expect(payload).not.toHaveProperty('extension_inputs');
  });

  it('starts with an empty Display name when existing instances exist, rejects duplicate names (including _ vs -), and locks Display name when updating', async () => {
    stubDeployDefaults(null);
    const existingRuntime = {
      id: 'rt-1',
      target: 'agent_runtime' as const,
      region: 'us-central1',
      project: 'p',
      resourceName: 'projects/123/locations/us-central1/reasoningEngines/456',
      displayName: 'billing-assistant',
      labels: {},
      matchesApp: true,
    };

    renderOperate(
      '/agents/billing_assistant/deployments?deploy=1',
      <NewDeployDialog
        open
        onClose={vi.fn()}
        app="billing_assistant"
        project="p"
        region="us-central1"
        runtimes={[existingRuntime]}
      />,
    );

    const startBtn = (await waitFor(() => {
      const el = document.getElementById('adk-new-deploy-start') as HTMLButtonElement | null;
      expect(el).toBeTruthy();
      return el!;
    }, SLOW));

    const nameInput = document.getElementById('adk-new-deploy-name') as HTMLInputElement;
    // Starts empty when existing runtimes exist -> Deploy disabled until user picks an instance or types a new name.
    await waitFor(() => {
      expect(nameInput.value).toBe('');
      expect(startBtn.disabled).toBe(true);
    }, SLOW);

    // Typing a colliding name (even with underscores vs hyphens) shows inline error and keeps Deploy disabled.
    fireEvent.change(nameInput, { target: { value: 'billing_assistant' } });
    expect(screen.getByText(/already exists in us-central1/i)).toBeTruthy();
    expect(startBtn.disabled).toBe(true);

    // Changing to a unique name clears the error and enables Deploy.
    fireEvent.change(nameInput, { target: { value: 'billing-assistant-2' } });
    expect(screen.queryByText(/already exists in us-central1/i)).toBeNull();
    expect(startBtn.disabled).toBe(false);
    expect(cliSnippet()).not.toContain('--update-only');
    expect(document.getElementById('adk-new-deploy-update-only')).toBeNull();

    // Selecting the existing instance locks Display name, derives --update-only, and keeps Deploy enabled.
    fireEvent.click(screen.getByRole('combobox', { name: /^Instance/ }));
    fireEvent.click(screen.getByRole('option', { name: /billing-assistant/ }));
    expect(nameInput.value).toBe('billing-assistant');
    expect(nameInput.disabled).toBe(true);
    expect(startBtn.disabled).toBe(false);
    expect(cliSnippet()).toContain('--update-only');

    // Switching back to Create a new instance clears Display name, drops --update-only, and disables Deploy until a new name is entered.
    fireEvent.click(screen.getByRole('combobox', { name: /^Instance/ }));
    fireEvent.click(screen.getByRole('option', { name: /Create a new instance/i }));
    expect(nameInput.value).toBe('');
    expect(nameInput.disabled).toBe(false);
    expect(startBtn.disabled).toBe(true);
    expect(cliSnippet()).not.toContain('--update-only');
  });

  it('allows reusing an existing Agent Runtime display name in a different region', async () => {
    stubDeployDefaults(null);
    const existingRuntime = {
      id: 'rt-1',
      target: 'agent_runtime' as const,
      region: 'us-east1',
      project: 'p',
      resourceName: 'projects/123/locations/us-east1/reasoningEngines/456',
      displayName: 'billing-assistant',
      labels: {},
      matchesApp: true,
    };

    renderOperate(
      '/agents/billing_assistant/deployments?deploy=1',
      <NewDeployDialog
        open
        onClose={vi.fn()}
        app="billing_assistant"
        project="p"
        region="us-central1"
        runtimes={[existingRuntime]}
      />,
    );

    const startBtn = (await waitFor(() => {
      const el = document.getElementById('adk-new-deploy-start') as HTMLButtonElement | null;
      expect(el).toBeTruthy();
      return el!;
    }, SLOW));

    const nameInput = document.getElementById('adk-new-deploy-name') as HTMLInputElement;
    fireEvent.change(nameInput, { target: { value: 'billing-assistant' } });
    await waitFor(() => expect(startBtn.disabled).toBe(false), SLOW);
    expect(screen.queryByText(/already exists/i)).toBeNull();
  });

  it('lets Cloud Run deploys pick an Ingress setting and omits --ingress for the default all value', async () => {
    stubDeployDefaults(null);
    const startDeploy = vi.fn(async () => ({ job_id: 'deploy-cr-ingress' }));
    withOperateClient(
      createFakeHubClient({
        startDeploy,
        async *streamJobEvents(): AsyncIterable<JobEvent> {
          yield { offset: 0, type: 'job_end', state: 'succeeded', exit_code: 0 };
        },
      }),
    );

    renderOperate(
      '/agents/billing_assistant/deployments?deploy=1',
      <NewDeployDialog
        open
        onClose={vi.fn()}
        app="billing_assistant"
        project="p"
        region="us-east1"
        runtimes={[]}
        initialTarget="cloud_run"
      />,
    );

    await waitFor(() => expect(document.getElementById('adk-new-deploy-ingress')).toBeTruthy(), SLOW);
    expect(cliSnippet()).not.toContain('--ingress');

    fireEvent.click(screen.getByRole('combobox', { name: /^Ingress/ }));
    fireEvent.click(screen.getByRole('option', { name: 'Internal and Cloud Load Balancing' }));
    expect(cliSnippet()).toContain('--ingress internal-and-cloud-load-balancing');

    fireEvent.click(document.getElementById('adk-new-deploy-start')!);
    await waitFor(() => expect(startDeploy).toHaveBeenCalledTimes(1), SLOW);
    const payload = (startDeploy.mock.calls[0] as unknown[])[1] as Record<string, unknown>;
    expect(payload.ingress).toBe('internal-and-cloud-load-balancing');
  });

  it('keeps Deploy action active when reopened after a settled non-blocking deploy without dismissing the rollout card', async () => {
    stubDeployDefaults(null);
    let seq = 0;
    const startDeploy = vi.fn(async () => ({ job_id: `deploy-repeat-${++seq}` }));
    withOperateClient(
      createFakeHubClient({
        startDeploy,
        async *streamJobEvents(): AsyncIterable<JobEvent> {
          yield { offset: 0, type: 'job_end', state: 'succeeded', exit_code: 0 };
        },
      }),
    );

    const onStarted = vi.fn();
    renderOperate(
      '/agents/billing_assistant/deployments?deploy=1',
      <NewDeployDialog
        open
        onClose={vi.fn()}
        onStarted={onStarted}
        app="billing_assistant"
        project="p"
        region="us-central1"
        runtimes={[]}
        initialTarget="cloud_run"
      />,
    );

    await waitFor(() => expect((document.getElementById('adk-new-deploy-start') as HTMLButtonElement | null)?.disabled).toBe(false), SLOW);
    fireEvent.click(document.getElementById('adk-new-deploy-start')!);
    await waitFor(() => expect(onStarted).toHaveBeenCalledTimes(1), SLOW);

    // Reopen dialog while settled job remains in deployJobStore (not dismissed).
    cleanup();
    renderOperate(
      '/agents/billing_assistant/deployments?deploy=1',
      <NewDeployDialog
        open
        onClose={vi.fn()}
        onStarted={onStarted}
        app="billing_assistant"
        project="p"
        region="us-central1"
        runtimes={[]}
        initialTarget="cloud_run"
      />,
    );
    expect(document.getElementById('adk-new-deploy-done')).toBeNull();
    await waitFor(() => expect((document.getElementById('adk-new-deploy-start') as HTMLButtonElement | null)?.disabled).toBe(false), SLOW);
    fireEvent.click(document.getElementById('adk-new-deploy-start')!);
    await waitFor(() => expect(startDeploy).toHaveBeenCalledTimes(2), SLOW);
  });
});

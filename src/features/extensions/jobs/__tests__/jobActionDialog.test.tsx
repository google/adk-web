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

import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient } from '@tanstack/react-query';
import { PlatformQueryProvider } from '../../../../platform/query/index.ts';
import { createFakeHubClient } from '../../../../hub/testing/createFakeHubClient.ts';
import type { JobEvent } from '../../../../hub/index.ts';
import { JobActionDialog } from '../JobActionDialog.tsx';
import {
  ACC_EXT_JOB_CONTINUE,
  ACC_EXT_JOB_DONE,
  ACC_EXT_JOB_NO_ACTIONS,
  ACC_EXT_JOB_NO_AGENTS_CLI_LEAD,
  ACC_EXT_JOB_START,
} from '../../../../copy.ts';

afterEach(cleanup);

function renderDialog(props: Partial<React.ComponentProps<typeof JobActionDialog>>, notes: string[]) {
  const client = createFakeHubClient({
    listAgentActions: async (agent) => ({
      schema: 'agent-actions/v1',
      agent,
      actions: [],
      notes,
    }),
  });
  return render(
    <PlatformQueryProvider client={client} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <JobActionDialog
        id="test-job-dialog"
        open
        onClose={() => {}}
        extension="agent-channels"
        title={ACC_EXT_JOB_START}
        agents={['billing_assistant']}
        agent="billing_assistant"
        remote={false}
        {...props}
      />
    </PlatformQueryProvider>,
  );
}

describe('JobActionDialog empty fallback notes (#2165)', () => {
  it('renders agent-actions/v1 notes alongside the CLI fallback command when actions is empty', async () => {
    const hint = 'Install agent-channels CLI (`uv tool install agent-channels`) to enable in-UI channel setup.';
    renderDialog({ command: 'agents-cli channels connect billing_assistant' }, [hint, hint, '  ']);

    await waitFor(() => {
      const notesEl = document.getElementById('test-job-dialog-actions-notes');
      expect(notesEl).toBeTruthy();
      expect(notesEl!.querySelectorAll('li')).toHaveLength(1);
      expect(notesEl!.textContent).toContain(hint);
    });
    expect(document.getElementById('test-job-dialog-actions-cli')?.textContent).toContain(
      'agents-cli channels connect billing_assistant',
    );
  });

  it('renders agent-actions/v1 notes when no fallback command is provided, and keeps generic copy when notes is empty', async () => {
    const hint = 'Extension hook unavailable on this host.';
    const { unmount } = renderDialog({ command: undefined }, [hint]);

    await waitFor(() => {
      expect(document.getElementById('test-job-dialog-actions-notes')?.textContent).toContain(hint);
    });
    expect(document.getElementById('test-job-dialog-actions-empty')?.textContent).not.toContain(ACC_EXT_JOB_NO_ACTIONS);
    unmount();

    renderDialog({ command: undefined }, []);
    await waitFor(() => {
      expect(document.getElementById('test-job-dialog-actions-empty')?.textContent).toContain(ACC_EXT_JOB_NO_ACTIONS);
    });
    expect(document.getElementById('test-job-dialog-actions-notes')).toBeNull();
  });
});

describe('JobActionDialog empty agent list (#2445)', () => {
  it('shows the CLI command and a Done button with no agent select when no agent is pickable', () => {
    renderDialog(
      {
        agents: [],
        agent: undefined,
        command: 'agents-cli aqua attach --agent <name>',
      },
      [],
    );

    const cli = document.getElementById('test-job-dialog-no-agents-cli');
    expect(cli).toBeTruthy();
    expect(cli?.textContent).toContain(ACC_EXT_JOB_NO_AGENTS_CLI_LEAD);
    expect(cli?.textContent).toContain('agents-cli aqua attach --agent <name>');
    expect(document.getElementById('test-job-dialog-agent')).toBeNull();
    expect(screen.getByRole('button', { name: ACC_EXT_JOB_DONE })).toBeTruthy();
    expect(screen.queryByRole('button', { name: ACC_EXT_JOB_START })).toBeNull();
  });
});

describe('JobActionDialog choice handoffs and next_step details', () => {
  it('renders a select field for handoff choices, submits the chosen value, and renders next_step details on success', async () => {
    const startActionJob = vi.fn(async (_agent: string, _action: string, body?: { inputs?: Record<string, Record<string, string>> }) => ({
      job_id: body?.inputs ? 'job-2' : 'job-1',
    }));
    const client = createFakeHubClient({
      listAgentActions: async (agent) => ({
        schema: 'agent-actions/v1',
        agent,
        actions: [{ id: 'publish-whatsapp', extension: 'agent-channels', title: 'WhatsApp', result: 'job', destructive: false, params: [] }],
        notes: [],
      }),
      startActionJob,
      streamJobEvents: async function* (id): AsyncIterable<JobEvent> {
        if (id === 'job-1') {
          yield { offset: 0, type: 'plan', phases: ['Connect', 'Deploy', 'Finish'] };
          yield { offset: 1, type: 'step', id: 'auth', title: 'Authorize', phase: 'Connect', state: 'running' };
          yield {
            offset: 2,
            type: 'handoff',
            action: 'whatsapp_select_number',
            title: 'Choose a number',
            message: 'Select a phone number for this agent.',
            guides: [
              {
                title: 'Review number in Meta',
                detail: 'Check the Business Portfolio.',
                url: 'https://developers.facebook.com/apps',
                link_label: 'Open Meta for Developers',
              },
            ],
            fields: [
              {
                name: 'phone_number_id',
                label: 'Phone number',
                choices: [
                  { value: '100', label: '+1 415-555-0199', detail: 'Production' },
                  { value: '200', label: '+1 555-010-2020', detail: 'Sandbox test number' },
                ],
              },
            ],
          };
          yield { offset: 3, type: 'result', ok: false, data: { status: 'needs_action' } };
          yield { offset: 4, type: 'job_end', state: 'failed', exit_code: 10 };
          return;
        }
        yield { offset: 0, type: 'plan', phases: ['Connect', 'Deploy', 'Finish'] };
        yield { offset: 1, type: 'step', id: 'deploy', title: 'Deploy gateway', phase: 'Deploy', state: 'done' };
        yield { offset: 2, type: 'step', id: 'finish', title: 'Verify', phase: 'Finish', state: 'done' };
        yield {
          offset: 3,
          type: 'result',
          ok: true,
          data: {
            status: 'ok',
            next_step: {
              title: 'Finish setup in Meta',
              instruction: 'Send a test message.',
              url: 'https://wa.me/14155550199',
              copy_values: [
                { label: 'Callback URL', value: 'https://gw.a.run.app/webhooks/whatsapp' },
                { label: 'Verify token', value: 'should-not-render', secret: true },
              ],
              warnings: [
                { tone: 'warn', text: 'Add a Privacy policy URL before publishing.' },
              ],
              details: ['1. Publish the Meta app.', '2. Message your agent on WhatsApp.'],
            },
          },
        };
        yield { offset: 4, type: 'job_end', state: 'succeeded', exit_code: 0 };
      },
    });

    render(
      <PlatformQueryProvider client={client} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <JobActionDialog
          id="choice-job"
          open
          onClose={() => {}}
          extension="agent-channels"
          title={ACC_EXT_JOB_START}
          agents={['support']}
          agent="support"
          remote={false}
        />
      </PlatformQueryProvider>,
    );

    const startBtn = await screen.findByRole('button', { name: ACC_EXT_JOB_START });
    await waitFor(() => expect(startBtn).not.toBeDisabled());
    fireEvent.click(startBtn);

    const selectTrigger = await waitFor(() => {
      const el = document.getElementById('choice-job-handoff-phone_number_id');
      expect(el).toBeTruthy();
      return el!;
    });
    expect(document.getElementById('choice-job-progress')?.textContent).toContain('Step 1 of 3: Connect');
    const guides = document.getElementById('choice-job-handoff-guides');
    expect(guides?.textContent).toContain('Review number in Meta');
    expect(guides?.querySelector('a')?.getAttribute('href')).toBe('https://developers.facebook.com/apps');

    const continueBtn = screen.getByRole('button', { name: ACC_EXT_JOB_CONTINUE });
    expect(continueBtn).toBeDisabled();

    fireEvent.click(selectTrigger);
    const option = await screen.findByRole('option', { name: /\+1 415-555-0199/ });
    fireEvent.click(option);

    await waitFor(() => expect(continueBtn).not.toBeDisabled());
    fireEvent.click(continueBtn);

    await waitFor(() => {
      expect(startActionJob).toHaveBeenLastCalledWith(
        'support',
        'publish-whatsapp',
        { inputs: { whatsapp_select_number: { phone_number_id: '100' } } },
        undefined,
        expect.anything(),
      );
      expect(document.getElementById('choice-job-progress')?.textContent).toContain('Step 3 of 3: Finish');
      const copyBlock = document.getElementById('choice-job-next-copy');
      expect(copyBlock?.textContent).toContain('https://gw.a.run.app/webhooks/whatsapp');
      expect(copyBlock?.textContent).not.toContain('should-not-render');
      const details = document.getElementById('choice-job-next-details');
      expect(details?.textContent).toContain('1. Publish the Meta app.');
      expect(details?.textContent).toContain('2. Message your agent on WhatsApp.');
      expect(document.getElementById('choice-job-next-warnings')?.textContent).toContain('Add a Privacy policy URL before publishing.');
    });
  });

  it('uses pickLabel as the option radiogroup accessible name when provided', async () => {
    const client = createFakeHubClient({
      listAgentActions: async (agent) => ({
        schema: 'agent-actions/v1',
        agent,
        actions: [
          {
            extension: 'agent-channels',
            id: 'publish-slack',
            title: 'Slack',
            destructive: false,
            scope: 'agent',
            result: 'job',
            has_params: false,
            params: [],
          },
        ],
        notes: [],
      }),
    });
    render(
      <PlatformQueryProvider client={client} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <JobActionDialog
          id="pick-label-dialog"
          open
          onClose={() => {}}
          extension="agent-channels"
          title={ACC_EXT_JOB_START}
          pickLabel="Platform"
          agents={['billing_assistant']}
          agent="billing_assistant"
          remote={false}
        />
      </PlatformQueryProvider>,
    );

    const radioGroup = await screen.findByRole('radiogroup', { name: 'Platform' });
    expect(radioGroup).toBeTruthy();
  });

  it('renders declarative ExtensionMark assets and symbol:<name> marks on job option cards', async () => {
    const client = createFakeHubClient({
      listAgentActions: async (agent) => ({
        schema: 'agent-actions/v1',
        agent,
        actions: [
          {
            extension: 'tracker-ext',
            id: 'open-jira',
            title: 'Jira',
            destructive: false,
            result: 'job',
            mark: '/brand/extensions/tracker-ext/icons/jira?v=deadbeef&dark=cafebabe',
            params: [],
          },
          {
            extension: 'tracker-ext',
            id: 'open-sym',
            title: 'Issue',
            destructive: false,
            result: 'job',
            mark: 'symbol:bug_report',
            params: [],
          },
        ],
        notes: [],
      }),
    });
    render(
      <PlatformQueryProvider client={client} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <JobActionDialog
          id="declarative-marks-dialog"
          open
          onClose={() => {}}
          extension="tracker-ext"
          title={ACC_EXT_JOB_START}
          pickLabel="Tracker"
          agents={['billing_assistant']}
          agent="billing_assistant"
          remote={false}
        />
      </PlatformQueryProvider>,
    );

    const radioGroup = await screen.findByRole('radiogroup', { name: 'Tracker' });
    const img = radioGroup.querySelector('img[data-extension-mark="jira"]');
    expect(img).toBeTruthy();
    expect(img?.getAttribute('src')).toBe('/brand/extensions/tracker-ext/icons/jira?v=deadbeef');
    const sym = radioGroup.querySelector('[data-extension-mark="bug_report"]');
    expect(sym?.textContent).toBe('bug_report');
  });
});

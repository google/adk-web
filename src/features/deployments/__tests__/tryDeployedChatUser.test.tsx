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

// On the team instance (`host: remote`) the hub refuses any chat user but the session's `chat_user_id`, so
// "Talk to a deployed agent" fixes the user ID field to it; locally the field stays editable.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient } from '@tanstack/react-query';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { fixtureSession, type HubSession } from '../../../hub/index.ts';
import { createFakeHubClient } from '../../../hub/testing/index.ts';
import { ADK_TRY_USER_HELP, ADK_TRY_USER_REMOTE_HELP, ADK_TRY_USER_SIGN_IN_HELP } from '../../../copy.ts';
import { ADK_TRY_DEFAULT_USER, TryDeployedDialog } from '../TryDeployedDialog.tsx';
import type { Deployment } from '../../../platform/core/adkTypes.ts';

import { PlatformQueryProvider, type HubClient } from '../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
const DEPLOYMENT: Deployment = {
  id: 'hr-agent-prod',
  target: 'cloud_run',
  region: 'us-central1',
  project: 'p',
  resourceName: 'projects/p/locations/us-central1/services/hr-agent-prod',
  displayName: 'hr_agent_prod',
  state: 'ready',
  labels: { env: 'prod' },
  matchesApp: true,
};

function renderDialog(session: Partial<HubSession> | 'pending') {
  const getSession = session === 'pending' ? () => new Promise<HubSession>(() => {}) : async () => ({ ...(await fixtureSession()), ...session });
  testHubClient = createFakeHubClient({ getSession });
  const onStart = vi.fn();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <PlatformQueryProvider client={testHubClient} queryClient={client}>
      <ThemeProvider>
        <TryDeployedDialog open onClose={vi.fn()} app="hr_agent" project="p" deployments={[DEPLOYMENT]} onStart={onStart} />
      </ThemeProvider>
    </PlatformQueryProvider>,
  );
  return { onStart };
}

const field = () => document.querySelector<HTMLInputElement>('#adk-try-user')!;
const help = () => document.querySelector('#adk-try-user-help')?.textContent ?? '';
const start = () => document.querySelector<HTMLButtonElement>('#adk-try-start')!;
const submit = () => fireEvent.submit(document.querySelector('#adk-try')!);

describe('Talk to a deployed agent: who the chat runs as (#232)', () => {
  afterEach(() => {
    cleanup();
    testHubClient = undefined;
  });

  it('remote: shows chat_user_id read-only, says chat runs as you, and starts as chat_user_id', async () => {
    const { onStart } = renderDialog({ host: 'remote', chat_user_id: 'u-123' });
    await screen.findByRole('dialog');
    await waitFor(() => expect(field().value).toBe('u-123'));
    expect(field().readOnly).toBe(true);
    expect(help()).toBe(ADK_TRY_USER_REMOTE_HELP);
    fireEvent.change(field(), { target: { value: 'someone-else' } });
    submit();
    expect(onStart).toHaveBeenCalledWith(DEPLOYMENT, 'u-123');
  });

  it('local: the user ID stays editable and starts as what was typed', async () => {
    const { onStart } = renderDialog({ host: 'local', chat_user_id: undefined });
    await screen.findByRole('dialog');
    // Start waits for the session read, so once it is enabled the dialog knows the host.
    await waitFor(() => expect(start().disabled).toBe(false));
    expect(field().value).toBe(ADK_TRY_DEFAULT_USER);
    expect(field().readOnly).toBe(false);
    expect(help()).toBe(ADK_TRY_USER_HELP);
    fireEvent.change(field(), { target: { value: 'tester' } });
    submit();
    expect(onStart).toHaveBeenCalledWith(DEPLOYMENT, 'tester');
  });

  it('remote and not signed in: the field is read-only with a sign-in note and chat cannot start', async () => {
    const { onStart } = renderDialog({ host: 'remote', signed_in: false, chat_user_id: undefined });
    await screen.findByRole('dialog');
    await waitFor(() => expect(help()).toBe(ADK_TRY_USER_SIGN_IN_HELP));
    expect(field().readOnly).toBe(true);
    expect(field().value).toBe('');
    expect(start().disabled).toBe(true);
    submit();
    expect(onStart).not.toHaveBeenCalled();
  });

  it('cannot start until the session is read', async () => {
    const { onStart } = renderDialog('pending');
    await screen.findByRole('dialog');
    expect(start().disabled).toBe(true);
    submit();
    expect(onStart).not.toHaveBeenCalled();
  });
});

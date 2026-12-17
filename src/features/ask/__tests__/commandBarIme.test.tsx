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

// The Ask bar while an input method composes (SDK text family): its Enter confirms the candidate and
// opens nothing, its Escape cancels the composition and neither clears the field nor closes the bar, and its arrows
// stay with the candidate list. The plain keys after it work as before.
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AgentRow } from '../../../hub/index.ts';
import { createFakeHubClient } from '../../../hub/testing/index.ts';
import { PlatformQueryProvider, type HubClient } from '../../../platform/query/index.ts';
import { resetAccModeForTests } from '../../../platform/shared/mode.ts';
import { setAgentsListForTests } from '../../../platform/fleet/useHubAgents.ts';
import { openAccCommandBar } from '../../../platform/ask/askBarStore.ts';
import { press } from '../../../sdk/testing/input.ts';
import { AskHost } from '../AskHost.tsx';
import { clearAskRecents } from '../askHistory.ts';

const run = (step: () => Promise<void>) => act(step);

const row = (agent: string): AgentRow => ({
  agent,
  env: 'dev',
  target: 'cloud_run',
  where: 'p / r',
  state: 'serving',
  you_can: ['view', 'eval', 'deploy', 'chat'],
  stage: 'Dev',
});

const Where: React.FC = () => {
  const l = useLocation();
  return <output data-testid="where">{decodeURIComponent(l.pathname + l.search)}</output>;
};
const where = () => screen.getByTestId('where').textContent ?? '';

let testHubClient: HubClient = createFakeHubClient({ transport: 'http' });

function open() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false, staleTime: Infinity } } });
  setAgentsListForTests({ schema: 'agents-list/v1', rows: ['billing_assistant', 'support_agent'].map(row) }, { client: testHubClient, queryClient: client });
  render(
    <PlatformQueryProvider client={testHubClient} queryClient={client}>
      <MemoryRouter initialEntries={['/fleet']}>
        <Routes>
          <Route path="*" element={null} />
        </Routes>
        <AskHost />
        <Where />
      </MemoryRouter>
    </PlatformQueryProvider>,
  );
  act(() => openAccCommandBar());
  return screen.getByRole('combobox') as HTMLInputElement;
}

function composing(input: HTMLElement, key: string) {
  act(() => {
    input.dispatchEvent(new KeyboardEvent('keydown', { key, isComposing: true, bubbles: true, cancelable: true }));
  });
}

beforeEach(() => {
  clearAskRecents();
  resetAccModeForTests();
  testHubClient = createFakeHubClient({ transport: 'http' });
});

afterEach(() => {
  cleanup();
  resetAccModeForTests();
});

describe('Ask bar under an input method', () => {
  it('opens nothing on the Enter that confirms a composition, then goes on a plain Enter', async () => {
    const input = open();
    fireEvent.change(input, { target: { value: 'failed billing sessions yesterday' } });
    act(() => input.focus());
    composing(input, 'Enter');
    fireEvent.keyDown(input, { key: 'Enter', keyCode: 229 });
    expect(where()).toBe('/fleet');
    expect(screen.getByRole('dialog', { name: 'Go to' })).toBeTruthy();
    await press(document, 'Enter', run);
    expect(where()).toBe('/agents/billing_assistant/traces?ask=outcome:error,time:yesterday');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('keeps the field and the bar on the Escape that cancels a composition, and the highlight on its arrows', async () => {
    const input = open();
    fireEvent.change(input, { target: { value: 'logs' } });
    act(() => input.focus());
    const first = screen.getAllByRole('option')[0];
    composing(input, 'ArrowDown');
    expect(first.getAttribute('aria-selected')).toBe('true');
    composing(input, 'Escape');
    expect(input.value).toBe('logs');
    expect(screen.getByRole('dialog', { name: 'Go to' })).toBeTruthy();
    await press(document, 'Escape', run);
    expect(input.value).toBe('');
  });
});

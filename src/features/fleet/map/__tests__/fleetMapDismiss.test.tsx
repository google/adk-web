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

// The Fleet map's face card is dismissible (WCAG 1.4.13): Escape takes it down, and a pointerover the browser
// sends while the pointer rests (the faced square shrinks under it) does not open it again; a real move does. While it
// shows, the card describes its square.
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { createFakeHubClient } from '../../../../hub/testing/index.ts';
import type { AgentRow } from '../../../../hub/types.ts';
import { resetAccHoverForTests } from '../../../../ui/shared/calm/hover.ts';
import { FleetMap } from '../FleetMap.tsx';

import { PlatformQueryProvider, type HubClient } from '../../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
const ROWS: AgentRow[] = [
  { agent: 'healthy_agent', target: 'cloud_run', env: 'prod', where: 'proj / us-central1', state: 'serving', you_can: ['view'], stage: 'Prod' },
  { agent: 'other_agent', target: 'cloud_run', env: 'prod', where: 'proj / us-central1', state: 'serving', you_can: ['view'], stage: 'Prod' },
];

const draw = async () => {
  const base = createFakeHubClient({ transport: 'http' });
  testHubClient = { ...base, listAgents: async () => ({ schema: 'agents-list/v1', rows: ROWS }) };
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <ThemeProvider>
      <PlatformQueryProvider client={testHubClient} queryClient={qc}>
        <MemoryRouter initialEntries={['/fleet']}>
          <FleetMap evals={{}} />
        </MemoryRouter>
      </PlatformQueryProvider>
    </ThemeProvider>,
  );
  await waitFor(() => expect(document.querySelectorAll('#acc-home-fleet-body [data-agent-id]')).toHaveLength(ROWS.length));
};

afterEach(() => {
  cleanup();
  testHubClient = undefined;
  resetAccHoverForTests();
});

const sqEl = (id: string) => document.querySelector<HTMLButtonElement>(`#acc-home-fleet-body [data-agent-id="${id}"]`)!;
const card = () => document.querySelector<HTMLElement>('[data-fleet-hovercard]');

describe('the Fleet map face card', () => {
  it('describes its square, and Escape dismisses it until the pointer really moves', async () => {
    await draw();
    const mark = sqEl('healthy_agent').querySelector('[data-fleet-mark]')!;
    act(() => {
      fireEvent.pointerOver(mark, { clientX: 40, clientY: 40 });
    });
    expect(card()).not.toBeNull();
    expect(sqEl('healthy_agent').getAttribute('aria-describedby')?.split(' ')).toContain(card()!.id);
    act(() => {
      fireEvent.keyDown(window, { key: 'Escape' });
    });
    expect(card()).toBeNull();
    // The browser's pointerover at the same spot (the square shrank under a resting pointer): stays dismissed.
    act(() => {
      fireEvent.pointerOver(mark, { clientX: 40, clientY: 40 });
    });
    expect(card()).toBeNull();
    // A real move opens it again.
    act(() => {
      fireEvent.pointerMove(mark, { clientX: 44, clientY: 41 });
    });
    expect(card()).not.toBeNull();
  });
});

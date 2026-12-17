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
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { ThemeProvider } from '../../../../../contexts/ThemeContext.tsx';
import { ACC_AGENT_STAT_NONE } from '../../../../../copy.ts';
import { clearAgentsListCache, type AgentRow } from '../../../../../hub/index.ts';
import { createFakeHubClient } from '../../../../../hub/testing/createFakeHubClient.ts';
import { PlatformQueryProvider } from '../../../../../platform/query/index.ts';
import { resetHomeGroupStores } from '../../../../../platform/fleet/homeGroupStores.ts';
import { resetKeyMetricsForTests } from '../../../../../platform/shared/keyMetricsStore.ts';
import { resetAccModeForTests, setAccMode } from '../../../../../platform/shared/mode.ts';
import { TOOLTIP_TEXT_WRAP, TRUNCATED_TEXT_PATTERN } from '../../../../../sdk/patterns/truncated-text/TruncatedText.tsx';
import { hover } from '../../../../../sdk/testing/input.ts';
import { resetHoverQuietForTests } from '../../../../../ui/tooltip/hoverQuiet.ts';
import { coolTooltip } from '../../../../../ui/tooltip/tooltipWarmth.ts';
import { ManagerHomeProvider, useBuildManagerHomeData } from '../../managerHomeContext.tsx';
import { KpisActiveDetail } from '../kpisDetails.tsx';

const LONG_CLOUD_RUN_REV = 'refund-helper-ffgcs-00001-mkj';
const GIT_SHA = 'b9b8bc2485233f32b8148e2916c29120bafa5bfe';

const mkRow = (overrides: Partial<AgentRow>): AgentRow => ({
  agent: 'refund-helper',
  env: 'dev',
  target: 'cloud_run',
  where: 'acme-dev / us-central1',
  project: 'acme-dev',
  state: 'deployed',
  state_kind: 'serving',
  you_can: ['view', 'chat'],
  stage: 'Dev',
  ...overrides,
});

function renderKpisActive(rows: AgentRow[], initialSearch?: string) {
  setAccMode('manager');
  const client = createFakeHubClient({
    listAgents: async () => ({ schema: 'agents-list/v1', rows, notes: [] }),
  });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const Harness: React.FC = () => {
    const data = useBuildManagerHomeData({ openAgent: () => {}, openAgentIn: () => {} });
    return (
      <ManagerHomeProvider value={data}>
        <KpisActiveDetail initialSearch={initialSearch} />
      </ManagerHomeProvider>
    );
  };
  return render(
    <ThemeProvider>
      <PlatformQueryProvider client={client} queryClient={qc}>
        <MemoryRouter>
          <Harness />
        </MemoryRouter>
      </PlatformQueryProvider>
    </ThemeProvider>,
  );
}

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  clearAgentsListCache();
  resetAccModeForTests();
  resetKeyMetricsForTests();
  resetHomeGroupStores();
  resetHoverQuietForTests();
  coolTooltip();
});

afterEach(() => {
  cleanup();
  Reflect.deleteProperty(HTMLElement.prototype, 'scrollWidth');
  Reflect.deleteProperty(HTMLElement.prototype, 'clientWidth');
  resetAccModeForTests();
  resetHomeGroupStores();
});

describe('Manager Active deployments (KpisActiveDetail) revision column (#2273)', () => {
  it('falls back to active_revision when ref is absent, keeps ref when present, prefers higher-tier serving env, and shows dash when neither exists', async () => {
    renderKpisActive([
      mkRow({ agent: 'refund-helper', active_revision: LONG_CLOUD_RUN_REV }),
      mkRow({ agent: 'demo-adk-live', ref: GIT_SHA, active_revision: 'demo-adk-live-00002-xyz' }),
      mkRow({ agent: 'bare-agent' }),
      mkRow({ agent: 'multi-env', env: 'dev', stage: 'Dev', ref: 'dev1111' }),
      mkRow({ agent: 'multi-env', env: 'prod', stage: 'Prod', active_revision: 'multi-prod-00003-abc' }),
    ]);

    await waitFor(() =>
      expect(document.querySelectorAll('#acc-detail-kpis-active-table tbody tr')).toHaveLength(4),
    );

    const revText = (agent: string) =>
      document.querySelector(`#acc-detail-kpis-active-row-${agent} [data-col="revision"]`)?.textContent?.trim();

    expect(revText('refund-helper')).toBe(LONG_CLOUD_RUN_REV);
    expect(revText('demo-adk-live')).toBe(GIT_SHA);
    expect(revText('multi-env')).toBe('multi-prod-00003-abc');
    expect(revText('bare-agent')).toBe(ACC_AGENT_STAT_NONE);
  });

  it('renders long Cloud Run revision names with TruncatedText (focusable=false, no title) and wraps in the kit tooltip when cut', async () => {
    Object.defineProperty(HTMLElement.prototype, 'scrollWidth', { configurable: true, get: () => 280 });
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 120 });

    renderKpisActive([mkRow({ agent: 'refund-helper', active_revision: LONG_CLOUD_RUN_REV })]);

    await waitFor(() =>
      expect(document.getElementById('acc-detail-kpis-active-row-refund-helper')).toBeTruthy(),
    );

    const cell = document.querySelector('#acc-detail-kpis-active-row-refund-helper [data-col="revision"]')!;
    const truncated = cell.querySelector<HTMLElement>(`[data-sdk-pattern="${TRUNCATED_TEXT_PATTERN}"]`);
    expect(truncated).not.toBeNull();
    expect(truncated!.textContent).toBe(LONG_CLOUD_RUN_REV);
    expect(truncated!.hasAttribute('title')).toBe(false);
    expect(truncated!.hasAttribute('tabindex')).toBe(false);

    await hover(truncated!, {}, (step) => act(step));
    const tip = await screen.findByRole('tooltip');
    expect(tip.textContent).toBe(LONG_CLOUD_RUN_REV);
    expect(tip.className.split(/\s+/)).toContain(TOOLTIP_TEXT_WRAP);
  });

  it('matches active_revision in table search', async () => {
    renderKpisActive(
      [
        mkRow({ agent: 'refund-helper', active_revision: LONG_CLOUD_RUN_REV }),
        mkRow({ agent: 'other-agent', active_revision: 'other-svc-00002-zzz' }),
      ],
      'ffgcs-00001-mkj',
    );

    await waitFor(() =>
      expect(document.querySelectorAll('#acc-detail-kpis-active-table tbody tr')).toHaveLength(1),
    );
    expect(document.getElementById('acc-detail-kpis-active-row-refund-helper')).toBeTruthy();
  });
});

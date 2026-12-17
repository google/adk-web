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

// A 2.0 bundle on the run page: the root opens with its AgentTool call linking down, the child links back up, and
// each hop is the `?trajectory=` of the page's URL.
import React from 'react';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigationType } from 'react-router-dom';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { analyze } from '../../atif/analyze.ts';
import bundleText from '../../atif/__tests__/atif2/agent_tool_otel.atif2.json?raw';
import { TraceRunPage } from '../TraceRunPage.tsx';
import type { TraceRunLoader } from '../loadRun.ts';
import { agentUrl } from '../../../../platform/core/__tests__/agentUrl.ts';
import { CrumbBack } from '../../../../ui/shared/testing/crumbBack.tsx';
import { ACC_BREADCRUMB_BACK_ID, useBreadcrumbSubviewOf } from '../../../../ui/shared/tabs/breadcrumbSubview.ts';

vi.setConfig({ testTimeout: 30_000 });
const CHILD = '710bbd53-330b-4f3a-9da3-efe250437907';

const widthDesc = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
beforeAll(() => {
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1440 });
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 900 });
});
afterAll(() => {
  if (widthDesc) Object.defineProperty(HTMLElement.prototype, 'clientWidth', widthDesc);
});
afterEach(cleanup);

const load: TraceRunLoader = async (app, runId, _ingest, _env, _scope, trajectory) => {
  const r = analyze(bundleText, { trajectory });
  if (r.ok === false) throw new Error(r.error);
  return { ref: { app, runId, source: 'fixture' }, model: r.model };
};

const Where: React.FC = () => {
  const sub = useBreadcrumbSubviewOf();
  return (
    <>
      <output data-testid="where" data-nav={useNavigationType()}>{useLocation().search}</output>
      <output data-testid="parents">{sub?.parents?.map((p) => p.label).join('|') ?? ''}</output>
    </>
  );
};

const page = (search: string) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ThemeProvider>
        <MemoryRouter initialEntries={[agentUrl('/traces', search)]}>
          <TraceRunPage app="bot" runId="sess-agent_tool" onBack={() => {}} load={load} />
          <CrumbBack />
          <Where />
        </MemoryRouter>
      </ThemeProvider>
    </QueryClientProvider>,
  );

describe('a bundle on the run page', () => {
  it('opens the child from the parent call', async () => {
    page('?app=bot&trace=sess-agent_tool');
    await screen.findByRole('treegrid', {}, { timeout: 10_000 });
    expect(screen.queryByRole('button', { name: /^Back to/ })).toBeNull();
    fireEvent.click(screen.getAllByRole('row').find((r) => r.getAttribute('data-kind') === 'tool') as HTMLElement);
    fireEvent.click(within(await screen.findByRole('region', { name: 'Step details' })).getByRole('button', { name: "Open researcher's run" }));
    await waitFor(() => expect(screen.getByTestId('where').textContent).toContain(`trajectory=${CHILD}`));
    // The child is a new view: its header takes focus.
    await waitFor(() => expect(document.activeElement?.tagName).toBe('H1'));
  });

  it('a child puts the parent run in the top-bar breadcrumb and links back up via Back', async () => {
    page(`?app=bot&trace=sess-agent_tool&trajectory=${CHILD}`);
    await screen.findByRole('treegrid', {}, { timeout: 10_000 });
    expect(screen.queryByRole('button', { name: "Back to coordinator's run" })).toBeNull();
    expect(screen.getByTestId('parents').textContent).toBeTruthy();
    const back = document.getElementById(ACC_BREADCRUMB_BACK_ID)!;
    expect(back).toBeTruthy();
    fireEvent.click(back);
    await waitFor(() => expect(screen.getByTestId('where').textContent).not.toContain('trajectory='));
    await waitFor(() => expect(document.activeElement?.tagName).toBe('H1'));
    // Going back up swaps the entry; it does not add one.
    expect(screen.getByTestId('where').dataset.nav).toBe('REPLACE');
  });
});

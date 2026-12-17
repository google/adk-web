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

// The archetype lenses on Core's run page (jsdom): the workflow and LlmAgent slots render on their
// agents and on their spans of the hybrid, and nothing of one lens shows on the other's agents.
import React from 'react';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { archetypeById } from '../../../archetypes/registry.ts';
import { TraceRunPage } from '../../../features/traces/run/TraceRunPage.tsx';

vi.setConfig({ testTimeout: 30_000 });

const widthDesc = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 900 });
});
afterAll(() => {
  if (widthDesc) Object.defineProperty(HTMLElement.prototype, 'clientWidth', widthDesc);
});
afterEach(cleanup);

async function openRun(app: string, runId: string) {
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1440 });
  const view = render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ThemeProvider>
        <MemoryRouter initialEntries={[`/agents/${app}/traces?trace=${runId}`]}>
          <TraceRunPage app={app} runId={runId} onBack={() => {}} />
        </MemoryRouter>
      </ThemeProvider>
    </QueryClientProvider>,
  );
  await waitFor(() => expect(view.container.querySelector('[role="treegrid"]')).not.toBeNull());
  return view.container;
}

/** The names of the rows of one kind, in order. */
const names = (root: HTMLElement, kind: string) => [...root.querySelectorAll(`[role="row"][data-kind="${kind}"]`)].map((r) => r.querySelector('[role="gridcell"] span.truncate')?.textContent);
const sections = () => [...document.querySelectorAll('[data-rail-section]')].map((e) => e.getAttribute('data-rail-section'));

const WORKFLOW = ['workflow:node-timings'];
const LLM = ['llm-agent:tool-calls', 'llm-agent:agent-path'];

describe('lane D lenses on the run page', () => {
  it('order_workflow: node rows and the Waterfall; no node timings section, no LlmAgent slots', async () => {
    const root = await openRun('order_workflow', 'workflow_run.atif.json');
    expect(names(root, 'node')).toEqual(['intake_classifier', 'order_lookup', 'fraud_check', 'join_verification', 'refund_policy_critic', 'issue_refund']);
    // Node timings are the tree's job: the overview leaves them out.
    for (const t of WORKFLOW) expect(sections()).not.toContain(t);
    for (const t of LLM) expect(sections()).not.toContain(t);
    expect(screen.getByRole('radio', { name: 'Waterfall' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^(approve|deny)$/i })).toBeNull();
    // The route decision opens with its step.
    fireEvent.click(root.querySelectorAll('[role="row"][data-kind="node"]')[4]);
    await waitFor(() => expect(screen.getByRole('region', { name: 'Step details' })).toBeInTheDocument());
  });

  it('llm_assistant: agent rows, Tool calls and Agent path; no workflow slots', async () => {
    const root = await openRun('llm_assistant', 'llm_run.atif.json');
    expect(names(root, 'agent')).toEqual(['llm_assistant', 'llm_assistant', 'refund_agent']);
    expect(root.querySelector('[data-kind="node"]')).toBeNull();
    for (const t of LLM) expect(sections()).toContain(t);
    for (const t of WORKFLOW) expect(sections()).not.toContain(t);
  });

  it('inventory_agent: one agent, so no Agent path and no agent rows; no workflow slots', async () => {
    const root = await openRun('inventory_agent', 'inventory_run.atif.json');
    expect(root.querySelector('[data-kind="agent"]')).toBeNull();
    expect(sections()).toContain('llm-agent:tool-calls');
    expect(sections()).not.toContain('llm-agent:agent-path');
    for (const t of WORKFLOW) expect(sections()).not.toContain(t);
  });

  it('incident_hybrid: workflow nodes group the run; nested archetype spans draw inside their node when registered', async () => {
    const root = await openRun('incident_hybrid', 'hybrid_run.atif.json');
    expect(names(root, 'node')).toEqual(['check_slo_metrics', 'triage_analyst', 'coding_assistant']);
    if (archetypeById('harness')) {
      const rows = [...root.querySelectorAll('[role="row"]')];
      const harnessNode = rows.findIndex((r) => r.getAttribute('data-kind') === 'node' && r.textContent?.includes('coding_assistant'));
      expect(rows.slice(harnessNode).some((r) => r.getAttribute('data-kind') === 'ep')).toBe(true);
    }
  });
});

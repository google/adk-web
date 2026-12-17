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

// The Graph tab draws the path of the canvas' run: the agents and tools it reached, numbered, the rest quiet;
// a tool node opens that run's arguments and result.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient } from '@tanstack/react-query';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import type { AppInfo } from '../../../../hub/index.ts';
import { createFakeHubClient } from '../../../../hub/testing/index.ts';
import { GraphTab, AgentGraph, type AgentGraphOverlay } from '../GraphTab.tsx';
import { agentNodeId, graphPath } from '../graphModel.ts';
import { BILLING_TRACE } from './graphTraceFixtures.ts';
import {
  ADK_GRAPH_APP_INFO_IAP,
  ADK_GRAPH_APP_INFO_LEGACY_ENGINE,
  ADK_GRAPH_APP_INFO_NON_LLM_ROOT,
  ADK_GRAPH_APP_INFO_NOT_ADK_RUNTIME,
  ADK_GRAPH_APP_INFO_NOT_ADK_SERVER,
  ADK_GRAPH_APP_INFO_INSTANCE_NOT_AUTHORIZED,
  ADK_GRAPH_APP_INFO_NOT_SIGNED_IN,
  ADK_GRAPH_APP_INFO_PARTIAL_WORKFLOW,
  ADK_GRAPH_APP_INFO_PERMISSION_DENIED,
  ADK_GRAPH_APP_INFO_TEAM_CLOUD_RUN,
  ADK_GRAPH_APP_INFO_TREE,
  ADK_GRAPH_APP_INFO_UNAVAILABLE,
  ADK_GRAPH_ARGUMENTS,
  ADK_GRAPH_NOT_CALLED,
  ADK_GRAPH_RESULT,
} from '../../../../copy.ts';

import { HubError, PlatformQueryProvider, type HubClient } from '../../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
const BILLING_APP_INFO: AppInfo = {
  name: 'billing_assistant',
  rootAgentName: 'billing_assistant',
  description: 'Answers billing questions.',
  language: 'python',
  agents: {
    billing_assistant: {
      name: 'billing_assistant',
      description: 'Answers billing questions.',
      instruction: '',
      tools: [
        { functionDeclarations: [{ name: 'lookup_invoice', description: 'Look up one invoice.' }] },
        { functionDeclarations: [{ name: 'list_recent_charges', description: 'List recent charges.' }] },
      ],
      sub_agents: [],
    },
  },
};

const BILLING_PATH = graphPath(BILLING_TRACE, null)!;
const BILLING_OVERLAY: AgentGraphOverlay = {
  path: BILLING_PATH,
  runs: [{ id: 'trace-1', invocationId: BILLING_PATH.invocationId, prompt: 'Show my charges', durationMs: 7701 }],
  activeRunIndex: 0,
  onPickRun: vi.fn(),
  sessionKey: 's1',
  ready: true,
};

const renderTab = (props: Partial<React.ComponentProps<typeof GraphTab>> = {}) =>
  render(
    <ThemeProvider>
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <GraphTab app="billing_assistant" overlay={BILLING_OVERLAY} {...props} />
      </PlatformQueryProvider>
    </ThemeProvider>,
  );

const node = (id: string) => document.getElementById(`adk-graph-node-${id}`);

beforeEach(() => {
  testHubClient = createFakeHubClient({
      getAppInfo: async () => BILLING_APP_INFO,
    });
});
afterEach(() => {
  cleanup();
  testHubClient = undefined;
});

describe('AdkGraphTab', () => {
  it('lights the path of the latest run and quiets what it never reached', async () => {
    renderTab();
    await waitFor(() => expect(node('tool-billing_assistant-list_recent_charges')?.dataset.tone).toBe('path'));
    expect(node('agent-billing_assistant')?.dataset.tone).toBe('path');
    expect(node('tool-billing_assistant-lookup_invoice')?.dataset.tone).toBe('quiet');
    // Step numbers in call order, the call's outcome, and the edge to the called tool in the path's ink.
    expect(node('agent-billing_assistant')?.querySelector('[data-step]')?.textContent).toBe('1');
    expect(node('tool-billing_assistant-list_recent_charges')?.querySelector('[data-step]')?.textContent).toBe('2');
    expect(node('tool-billing_assistant-list_recent_charges')?.getAttribute('aria-label')).toMatch(/Step 2, Succeeded/);
    expect(document.querySelector('[data-edge="tool:billing_assistant/list_recent_charges"]')?.getAttribute('data-on-path')).toBe('true');
    expect(document.querySelector('[data-edge="tool:billing_assistant/lookup_invoice"]')?.getAttribute('data-on-path')).toBeNull();
    expect(document.getElementById('adk-graph-play')).toBeTruthy();
  });

  it('opens a tool’s arguments and result for the run, or says it wasn’t called', async () => {
    renderTab();
    await waitFor(() => expect(node('tool-billing_assistant-list_recent_charges')?.dataset.tone).toBe('path'));
    fireEvent.click(node('tool-billing_assistant-list_recent_charges')!);
    expect(await screen.findByText(ADK_GRAPH_ARGUMENTS)).toBeTruthy();
    expect(screen.getByText(ADK_GRAPH_RESULT)).toBeTruthy();
    expect(document.getElementById('adk-graph-details')?.textContent).toContain('Trailhead Plus membership');

    fireEvent.click(node('tool-billing_assistant-lookup_invoice')!);
    expect(await screen.findByText(ADK_GRAPH_NOT_CALLED)).toBeTruthy();
  });

  it('draws the graph alone, every node plain, where there is no run (Agent details, a new session)', async () => {
    renderTab({ overlay: null, fixedView: true });
    await waitFor(() => expect(node('agent-billing_assistant')).toBeTruthy());
    expect(node('tool-billing_assistant-lookup_invoice')?.dataset.tone).toBe('plain');
    expect(document.getElementById('adk-graph-toolbar')).toBeNull();
  });

  it('stays hidden until the settled stage and the run toolbar are in, then fits once with no tween (review r1)', async () => {
    // A stage with a size (jsdom has no layout) and an overlay that arrives after initial paint.
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(544);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(790);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const view = render(
      <ThemeProvider>
        <PlatformQueryProvider client={testHubClient} queryClient={qc}>
          <GraphTab app="billing_assistant" overlay={null} />
        </PlatformQueryProvider>
      </ThemeProvider>,
    );
    await waitFor(() => expect(node('agent-billing_assistant')).toBeTruthy());
    const wrapper = document.getElementById('adk-graph-graph')!;
    // Graph renders immediately without waiting for trace overlay to arrive
    expect(wrapper.querySelector('[data-shown]')).toBeTruthy();
    expect(document.getElementById('adk-graph-toolbar')).toBeNull();
    view.rerender(
      <ThemeProvider>
        <PlatformQueryProvider client={testHubClient} queryClient={qc}>
          <GraphTab app="billing_assistant" overlay={BILLING_OVERLAY} />
        </PlatformQueryProvider>
      </ThemeProvider>,
    );
    await waitFor(() => expect(document.getElementById('adk-graph-toolbar')).toBeTruthy());
    // Fits follow the stage at once; only the user's zoom glides.
    expect(wrapper.style.transition).toBe('none');
    fireEvent.click(document.getElementById('adk-graph-zoom-in')!);
    expect(wrapper.style.transition).toContain('transform 300ms');
    vi.restoreAllMocks();
  });

  it('renders ADK 2.x Workflow graph with archetype badges and state handoff in details', async () => {
    // Use the default OfflineHubClient (clears beforeEach's BILLING_APP_INFO override) so order_workflow draws its workflow graph.
    testHubClient = undefined;
    renderTab({ app: 'order_workflow', overlay: null, fixedView: true });
    await waitFor(() => expect(node('start-__START__')).toBeTruthy());

    expect(screen.getByText('Start')).toBeTruthy();
    for (const badge of ['FunctionNode', 'JoinNode', 'LlmAgent']) expect(screen.getAllByText(badge).length).toBeGreaterThan(0);
    expect(document.getElementById('adk-graph-source')).toBeNull();

    fireEvent.click(node('agent-intake_classifier')!);
    expect(await screen.findByText('Input state')).toBeTruthy();
    expect(screen.getByText('State delta')).toBeTruthy();
    expect(screen.queryByText('Replay from node')).toBeNull();
  });

  it('labels a tree read from app-info on http (#107)', async () => {
    testHubClient = createFakeHubClient({ transport: 'http', getAppInfo: async () => BILLING_APP_INFO });
    renderTab({ overlay: null, fixedView: true });
    await waitFor(() => expect(node('tool-billing_assistant-lookup_invoice')).toBeTruthy());
    expect(document.getElementById('adk-graph-source')?.textContent).toBe(ADK_GRAPH_APP_INFO_TREE);
    expect(document.getElementById('adk-graph-note')).toBeNull();
  });

  it.each([
    ['a non-LLM root (Python 400)', new HubError('Root agent is not an LlmAgent', 400, 'runtime_error'), ADK_GRAPH_APP_INFO_NON_LLM_ROOT],
    ['Cloud Run behind IAP (501)', new HubError("Cloud Run service 'adk-sonar' has Identity-Aware Proxy (IAP) enabled", 501, 'not_supported'), ADK_GRAPH_APP_INFO_IAP],
    ['legacy :streamQuery engine (501)', new HubError('Legacy :streamQuery Agent Runtime engines support only sessions and /run_sse.', 501, 'not_supported'), ADK_GRAPH_APP_INFO_LEGACY_ENGINE],
    ['not an ADK API server (404)', new HubError('Reasoning Engine Execution failed', 404, 'not_found'), ADK_GRAPH_APP_INFO_NOT_ADK_SERVER],
    ['non-ADK runtime (404)', new HubError('Not an ADK agent', 404, 'not_found'), ADK_GRAPH_APP_INFO_NOT_ADK_RUNTIME],
    ['team instance Cloud Run (501)', new HubError('The team instance cannot chat to Cloud Run agents. Open locally: run acc-team-local', 501, 'not_supported'), ADK_GRAPH_APP_INFO_TEAM_CLOUD_RUN],
    ['team instance Cloud Run refused (403)', new HubError("Cloud Run service 'bot' refused you: ask its owner for roles/run.invoker on it, or open it locally", 403, 'cloud_run_refused'), ADK_GRAPH_APP_INFO_TEAM_CLOUD_RUN],
    ['team instance Cloud Run audience missing (403)', new HubError("Cloud Run service 'bot' does not accept the team sign-in", 403, 'cloud_run_audience_missing'), ADK_GRAPH_APP_INFO_TEAM_CLOUD_RUN],
    ['session expired or not signed in (401)', new HubError('Sign in at /auth/login.', 401, 'not_signed_in'), ADK_GRAPH_APP_INFO_NOT_SIGNED_IN],
    ['the person may not call the agent (403)', new HubError('You need roles/run.invoker (or another role with run.routes.invoke)', 403, 'permission_denied'), ADK_GRAPH_APP_INFO_PERMISSION_DENIED],
    ["the team instance's account lacks the grant (502)", new HubError("The team instance's service account needs roles/run.servicesInvoker on project p.", 502, 'instance_not_authorized'), ADK_GRAPH_APP_INFO_INSTANCE_NOT_AUTHORIZED],
    ['a runtime without the route (501)', new HubError('not supported', 501, 'not_supported'), ADK_GRAPH_APP_INFO_UNAVAILABLE],
  ])('draws the root alone with a note for %s, never a sample graph', async (_label, error, note) => {
    testHubClient = createFakeHubClient({
        transport: 'http',
        getAppInfo: async () => {
          throw error;
        },
      });
    renderTab({ app: 'order_workflow', overlay: null, fixedView: true });
    await waitFor(() => expect(document.getElementById('adk-graph-note')?.textContent).toBe(note));
    expect(node('agent-order_workflow')).toBeTruthy();
    expect(node('start-__START__')).toBeNull();
  });

  it('a 500 error renders a root-only graph with a server-error note (#148)', async () => {
    testHubClient = createFakeHubClient({
        transport: 'http',
        getAppInfo: async () => {
          throw new HubError('internal error', 500, 'command_failed');
        },
      });
    renderTab({ app: 'order_workflow', overlay: null, fixedView: true });
    await waitFor(() => expect(document.getElementById('adk-graph-note')).toBeTruthy());
    expect(node('agent-order_workflow')).toBeTruthy();
    expect(document.getElementById('adk-graph-note')).toBeTruthy();
  });

  it('AgentGraph accepts narrowed overlay and envId, reporting node selection through onSelectNode (#273, #1235)', async () => {
    const onSelectNode = vi.fn();
    const getAppInfo = vi.fn(async () => BILLING_APP_INFO);
    testHubClient = createFakeHubClient({ getAppInfo });
    render(
      <ThemeProvider>
        <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <AgentGraph app="billing_assistant" envId="prod" overlay={BILLING_OVERLAY} onSelectNode={onSelectNode} />
        </PlatformQueryProvider>
      </ThemeProvider>,
    );
    await waitFor(() => expect(node('tool-billing_assistant-list_recent_charges')?.dataset.tone).toBe('path'));
    expect(getAppInfo).toHaveBeenCalledWith({ agent: 'billing_assistant', env: 'prod' }, 'billing_assistant');
    fireEvent.click(node('agent-billing_assistant')!);
    expect(onSelectNode).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'agent:billing_assistant', name: 'billing_assistant' }));
    fireEvent.click(node('agent-billing_assistant')!);
    expect(onSelectNode).toHaveBeenLastCalledWith(null);
  });

  it('draws a highlighted peer-transfer edge when a run transfers directly between sibling sub-agents (Run 3)', async () => {
    const multiAgentInfo: AppInfo = {
      name: 'support_desk',
      rootAgentName: 'support_router',
      description: 'Support desk.',
      language: 'python',
      agents: {
        support_router: {
          name: 'support_router',
          description: 'Router.',
          instruction: '',
          tools: [],
          sub_agents: ['orders_agent', 'billing_agent'],
        },
        orders_agent: { name: 'orders_agent', description: 'Orders.', instruction: '', tools: [], sub_agents: [] },
        billing_agent: { name: 'billing_agent', description: 'Billing.', instruction: '', tools: [], sub_agents: [] },
      },
    };
    testHubClient = createFakeHubClient({ getAppInfo: async () => multiAgentInfo });
    renderTab({
      app: 'support_desk',
      overlay: {
        path: {
          invocationId: 'inv-3',
          steps: [
            { kind: 'agent', nodeId: agentNodeId('orders_agent'), name: 'orders_agent', spanId: 's-1' },
            { kind: 'agent', nodeId: agentNodeId('billing_agent'), name: 'billing_agent', spanId: 's-2' },
          ],
        },
        runs: [{ id: 'inv-3', invocationId: 'inv-3', prompt: 'can you refund bill abc' }],
        activeRunIndex: 0,
        ready: true,
      },
    });
    await waitFor(() => expect(node('agent-billing_agent')?.dataset.tone).toBe('path'));
    expect(node('agent-orders_agent')?.dataset.tone).toBe('path');
    expect(node('agent-support_router')?.dataset.tone).toBe('quiet');
    // Static parent->child edges were not traversed; a dynamic peer-transfer edge connects orders_agent -> billing_agent.
    expect(document.querySelector('[data-edge="agent:orders_agent"]')?.getAttribute('data-on-path')).toBeNull();
    expect(document.querySelector('[data-edge="agent:billing_agent"]')?.getAttribute('data-on-path')).toBeNull();
    expect(document.querySelector('[data-edge="agent:orders_agent->agent:billing_agent"]')?.getAttribute('data-on-path')).toBe('true');
  });

  it('shows loading and never empty or error state while the graph read is pending', () => {
    testHubClient = createFakeHubClient({
        transport: 'http',
        getAppInfo: () => new Promise(() => {}),
      });
    renderTab({ overlay: null });
    expect(document.querySelector('[data-async-surface="adk-graph"][data-async-state="loading"]')).toBeTruthy();
    expect(document.getElementById('adk-graph-loading')).toBeTruthy();
    expect(document.getElementById('adk-graph-empty')).toBeNull();
    expect(document.getElementById('adk-graph-error')).toBeNull();
    expect(document.querySelector('[data-acc-empty]')).toBeNull();
  });

  it('renders dag workflow nodes and conditional edges from agent-graph/v1 without an app-info banner', async () => {
    testHubClient = createFakeHubClient({
      transport: 'http',
      getAgentGraph: async () => ({
        schema_version: 'agent-graph/v1',
        app: 'graph_wf',
        root_name: 'graph_wf',
        framework: 'adk',
        layout: 'dag',
        entry: '__START__',
        nodes: [
          { id: '__START__', kind: 'start' },
          { id: 'classify_input', kind: 'function', description: 'Classify.' },
          { id: 'review_agent', kind: 'agent', model: 'gemini-2.5-flash' },
          { id: 'finalize_output', kind: 'join' },
        ],
        edges: [
          { source: '__START__', target: 'classify_input', kind: 'direct' },
          { source: 'classify_input', target: 'review_agent', kind: 'conditional', label: 'escalate' },
          { source: 'review_agent', target: 'finalize_output', kind: 'direct' },
        ],
        provenance: { source: 'introspection', completeness: 'full' },
      }),
    });
    renderTab({ app: 'graph_wf', overlay: null, fixedView: true });
    await waitFor(() => expect(node('agent-classify_input')).toBeTruthy());
    expect(node('start-__START__')).toBeTruthy();
    expect(node('agent-review_agent')).toBeTruthy();
    expect(node('agent-finalize_output')).toBeTruthy();
    expect(document.querySelector('[data-edge="agent:review_agent"]')).toBeTruthy();
    expect(document.getElementById('adk-graph-note')).toBeNull();
  });

  it('renders partial deployed workflows with both LLM nodes and #adk-graph-note', async () => {
    testHubClient = createFakeHubClient({
      transport: 'http',
      getAgentGraph: async () => ({
        schema_version: 'agent-graph/v1',
        app: 'deployed_wf',
        root_name: 'deployed_wf',
        framework: 'adk',
        layout: 'tree',
        entry: 'deployed_wf',
        nodes: [
          { id: 'deployed_wf', kind: 'workflow-agent' },
          { id: 'review_agent', kind: 'agent', model: 'gemini-2.5-flash' },
        ],
        edges: [{ source: 'deployed_wf', target: 'review_agent', kind: 'hierarchy' }],
        provenance: {
          source: 'runtime_api',
          completeness: 'partial',
          note_cause: 'partial-workflow-tree',
          note: 'Partial.',
        },
      }),
    });
    renderTab({ app: 'deployed_wf', envId: 'prod', overlay: null, fixedView: true });
    await waitFor(() => expect(node('agent-review_agent')).toBeTruthy());
    expect(document.getElementById('adk-graph-note')?.textContent).toBe(ADK_GRAPH_APP_INFO_PARTIAL_WORKFLOW);
  });
});

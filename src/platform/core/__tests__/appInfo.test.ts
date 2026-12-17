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

// The runtime's app-info as the Graph tab's agent tree: Python and Go shapes, Go's workflow root, a cycle, an
// instruction provider, and an agent with no tools.
import { describe, expect, it } from 'vitest';
import { HubError, type AppInfo } from '../../../hub/index.ts';
import { archetypesFor } from '../../../archetypes/registry.ts';
import { graphNoteFromError } from '../runtimeScope.ts';
import { MAX_RETRY_DELAY_MS, retry, retryDelay } from '../state.ts';
import { APP_INFO_NON_LLM_KIND, APP_INFO_UNKNOWN_KIND, APP_INFO_WORKFLOW_KIND, appInfoToGraph, rootOnlyGraph } from '../appInfo.ts';

const tool = (name: string, description?: string) => ({ functionDeclarations: [{ name, ...(description ? { description } : {}) }] });

describe('appInfoToGraph', () => {
  it('maps a Python app (sub_agents) to a tree rooted at rootAgentName, with tools from functionDeclarations', () => {
    const info: AppInfo = {
      name: 'support',
      rootAgentName: 'router',
      description: 'Routes questions.',
      language: 'python',
      agents: {
        billing: { name: 'billing', description: 'Billing questions.', instruction: 'Be exact.', tools: [tool('lookup_invoice', 'Look up one invoice.')], sub_agents: [] },
        router: { name: 'router', description: 'Routes questions.', instruction: 'Route.', tools: [], sub_agents: ['billing'] },
      },
    };

    expect(appInfoToGraph(info)).toEqual({
      name: 'support',
      source: 'app-info',
      root_agent: {
        name: 'router',
        type: 'agent',
        description: 'Routes questions.',
        instruction: 'Route.',
        sub_agents: [
          { name: 'billing', type: 'agent', description: 'Billing questions.', instruction: 'Be exact.', tools: [{ name: 'lookup_invoice', description: 'Look up one invoice.' }] },
        ],
      },
    });
  });

  it('reads Go’s subAgents, and flattens every declaration of a multi-function tool', () => {
    const info: AppInfo = {
      name: 'ops',
      rootAgentName: 'lead',
      language: 'go',
      agents: {
        lead: { name: 'lead', tools: [{ functionDeclarations: [{ name: 'a' }, { name: 'b' }] }], subAgents: ['helper'] },
        helper: { name: 'helper', subAgents: [] },
      },
    };

    const root = appInfoToGraph(info).root_agent;
    expect(root.tools?.map((t) => t.name)).toEqual(['a', 'b']);
    expect(root.sub_agents?.map((a) => a.name)).toEqual(['helper']);
  });

  it('synthesizes a workflow root when Go leaves the root out, hanging the agents no other agent lists off it', () => {
    const info: AppInfo = {
      name: 'pipeline',
      rootAgentName: 'pipeline',
      description: 'A workflow.',
      language: 'go',
      agents: {
        drafter: { name: 'drafter', subAgents: ['critic'] },
        critic: { name: 'critic', subAgents: [] },
        publisher: { name: 'publisher', subAgents: [] },
      },
    };

    const root = appInfoToGraph(info).root_agent;
    expect(root).toMatchObject({ name: 'pipeline', type: APP_INFO_WORKFLOW_KIND, description: 'A workflow.' });
    expect(root.sub_agents?.map((a) => a.name)).toEqual(['drafter', 'publisher']);
    expect(root.sub_agents?.[0].sub_agents?.map((a) => a.name)).toEqual(['critic']);
  });

  it('stops at a cycle and draws a shared child once, skipping names app-info does not list', () => {
    const info: AppInfo = {
      name: 'loop',
      rootAgentName: 'a',
      agents: {
        a: { name: 'a', sub_agents: ['b', 'c', 'missing'] },
        b: { name: 'b', sub_agents: ['a', 'c'] },
        c: { name: 'c', sub_agents: [] },
      },
    };

    const root = appInfoToGraph(info).root_agent;
    expect(root.sub_agents?.map((x) => x.name)).toEqual(['b']);
    expect(root.sub_agents?.[0].sub_agents?.map((x) => x.name)).toEqual(['c']);
  });

  it('keeps an instruction provider’s placeholder and leaves out empty tools, children and descriptions', () => {
    const info: AppInfo = {
      name: 'solo',
      rootAgentName: 'solo',
      agents: { solo: { name: 'solo', description: '', instruction: '<InstructionProvider: build_prompt>', tools: [], sub_agents: [] } },
    };

    expect(appInfoToGraph(info).root_agent).toEqual({ name: 'solo', type: 'agent', instruction: '<InstructionProvider: build_prompt>' });
  });

  it('gives the root its kind from app-info alone: LLM agent, workflow, or a generic non-LLM root', () => {
    const rootModule = (graph: ReturnType<typeof appInfoToGraph>) => archetypesFor('not_a_sample_agent', graph).root.id;
    const llm: AppInfo = { name: 'a', rootAgentName: 'a', agents: { a: { name: 'a', sub_agents: [] } } };
    const workflow: AppInfo = { name: 'w', rootAgentName: 'w', agents: { a: { name: 'a', subAgents: [] } } };

    expect(rootModule(appInfoToGraph(llm))).toBe('llm-agent');
    expect(rootModule(appInfoToGraph(workflow))).toBe('workflow');
    expect(rootModule(rootOnlyGraph('not_a_sample_agent', 'non-llm-root'))).toBe('generic');
  });

  it('draws a root alone with its note: a non-LLM root, or a runtime that does not serve app-info', () => {
    expect(rootOnlyGraph('flow', 'non-llm-root')).toEqual({ name: 'flow', source: 'app-info', note: 'non-llm-root', root_agent: { name: 'flow', type: APP_INFO_NON_LLM_KIND } });
    expect(rootOnlyGraph('flow', 'unavailable').root_agent.type).toBe(APP_INFO_UNKNOWN_KIND);
  });
});

describe('graphNoteFromError and retry policy', () => {
  it('maps only non-LLM root 400 messages to non-llm-root, leaving generic 400 INVALID_ARGUMENT/runtime_error as errors', () => {
    expect(graphNoteFromError(new HubError('Root agent is not an LlmAgent', 400, 'INVALID_ARGUMENT'))).toBe('non-llm-root');
    expect(graphNoteFromError(new HubError('non-LLM root agent', 400, 'runtime_error'))).toBe('non-llm-root');
    expect(graphNoteFromError(new HubError('Invalid app name', 400, 'INVALID_ARGUMENT'))).toBeNull();
    expect(graphNoteFromError(new HubError('GET /app-info returned HTTP 400: Bad query param', 400, 'runtime_error'))).toBeNull();
  });

  it('retries 408, 429, and 5xx once while skipping other 4xx errors and honoring retry_after_ms', () => {
    expect(retry(0, new HubError('quota', 429, 'rate_limited', { retry_after_ms: 5000 }))).toBe(true);
    expect(retry(0, new HubError('timeout', 408, 'timeout'))).toBe(true);
    expect(retry(0, new HubError('upstream', 502, 'command_failed'))).toBe(true);
    expect(retry(1, new HubError('quota', 429, 'rate_limited'))).toBe(false);
    expect(retry(0, new HubError('bad request', 400, 'INVALID_ARGUMENT'))).toBe(false);
    expect(retry(0, new HubError('missing', 404, 'not_found'))).toBe(false);

    expect(retryDelay(0, new HubError('quota', 429, 'rate_limited', { retry_after_ms: 2500 }))).toBe(2500);
    expect(retryDelay(0, new HubError('quota', 429, 'rate_limited', { retry_after_ms: 15_000 }))).toBe(MAX_RETRY_DELAY_MS);
    expect(retryDelay(0, new HubError('server', 500, 'err'))).toBe(1000);
    expect(retryDelay(4, new HubError('server', 500, 'err'))).toBe(MAX_RETRY_DELAY_MS);
  });
});

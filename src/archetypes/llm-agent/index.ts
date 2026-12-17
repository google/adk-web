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

/**
 * The LlmAgent module: model-driven agents, their tools and transfers. It claims nodes
 * whose facts kind is `llm-agent`, and the ADK graph's `agent` nodes the facts don't list (an
 * LlmAgent inside a workflow). Core draws its nodes as agent cards.
 */
import type { ArchetypeModule } from '../contract.ts';
import { ADK_GRAPH_ARCHETYPE_LLMAGENT, LLM_AGENT_ARCHETYPE_LABEL, LLM_AGENT_CATALOG_TITLE } from './copy.ts';
import { llmAgentTraceFixtures } from './fixtures/index.ts';
import { llmAgentLens } from './traces/index.ts';

export const llmAgentArchetype: ArchetypeModule = {
  id: 'llm-agent',
  label: LLM_AGENT_ARCHETYPE_LABEL,
  icon: 'forum',
  catalog: { title: LLM_AGENT_CATALOG_TITLE, version: '1.0.0', sampleApp: 'llm_assistant' },
  claims: (node) => node.kind === 'llm-agent' || node.kind === 'agent',
  build: {
    badge: () => ADK_GRAPH_ARCHETYPE_LLMAGENT,
  },
  operate: { traces: llmAgentLens, traceFixtures: llmAgentTraceFixtures },
};

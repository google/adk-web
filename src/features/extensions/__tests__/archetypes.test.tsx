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
import { cleanup, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { factsFor } from '../../../platform/core/agentFacts.ts';
import { ARCHETYPES, archetypesFor } from '../../../archetypes/registry.ts';
import { PlaygroundPanel } from '../../playground/PlaygroundPanel.tsx';
import { ExtensionHostProvider } from '../../../platform/extensions/index.ts';

function renderWithProviders(ui: React.ReactElement, initialEntry = '/agents/coding_assistant/playground') {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, enabled: false, staleTime: Infinity } },
  });
  return render(
    <QueryClientProvider client={client}>
      <ExtensionHostProvider>
        <MemoryRouter initialEntries={[initialEntry]}>{ui}</MemoryRouter>
      </ExtensionHostProvider>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
});

describe('1P Core Archetype Modules & Per-Agent Facts Registry', () => {
  it('registers core workflow, llm-agent, and generic fallback modules in ARCHETYPES', () => {
    expect(ARCHETYPES.map((m) => m.id)).toEqual(expect.arrayContaining(['workflow', 'llm-agent', 'generic']));
    expect(ARCHETYPES.at(-1)?.id).toBe('generic');
    for (const m of ARCHETYPES) {
      expect(m.catalog?.title).toBeTruthy();
      expect(m.catalog?.version).toBe('1.0.0');
    }
  });

  it('resolves agent facts for core archetypes without leaking extra blocks', () => {
    const llmFacts = factsFor('llm_assistant')!;
    expect(llmFacts.nodes.map((n) => n.kind)).toEqual(['llm-agent']);
    expect(llmFacts.blocks.harness).toBeUndefined();
    expect(llmFacts.files).toEqual(['agents-cli-manifest.yaml', 'channels.yaml']);

    const billingFacts = factsFor('billing_assistant')!;
    expect(billingFacts.nodes.map((n) => n.kind)).toEqual(['llm-agent']);
    expect(billingFacts.blocks.harness).toBeUndefined();
    expect(billingFacts.files).toContain('channels.yaml');

    const orderFacts = factsFor('order_workflow')!;
    expect(orderFacts.nodes[0].kind).toBe('workflow');
    expect(orderFacts.blocks.harness).toBeUndefined();
    expect(orderFacts.files).toEqual(['agents-cli-manifest.yaml']);

    expect(archetypesFor('billing_assistant').root.id).toBe('llm-agent');
    expect(archetypesFor('order_workflow').root.id).toBe('workflow');
    expect(archetypesFor('gear_advisor').root.id).toBe('llm-agent');
  });
});

describe('1P archetypes in the nav and AdkModuleContributions', () => {
  it('renders clean LlmAgent Playground Panel without workspace or capabilities for billing_assistant', () => {
    const { unmount } = renderWithProviders(
      <PlaygroundPanel
        app="billing_assistant"
        onClose={vi.fn()}
        onOpenTab={vi.fn()}
        entries={{}}
        session={null}
        userId="user"
        onUserChange={vi.fn()}
        streaming={false}
        onStreamingChange={vi.fn()}
        state={{}}
        artifacts={[]}
        onOpenArtifact={vi.fn()}
      />,
    );

    expect(document.getElementById('adk-playground-panel-graph')).toBeTruthy();
    expect(document.getElementById('adk-playground-panel-trace')).toBeTruthy();
    expect(document.getElementById('adk-playground-panel-events')).toBeTruthy();

    // Zero workspace/capabilities tabs and zero harness/workflow sections
    expect(document.getElementById('adk-playground-panel-workspace')).toBeNull();
    expect(document.getElementById('adk-playground-panel-capabilities')).toBeNull();
    expect(document.getElementById('adk-playground-panel-harness')).toBeNull();
    expect(document.getElementById('adk-playground-panel-workflow')).toBeNull();

    unmount();
  });
});

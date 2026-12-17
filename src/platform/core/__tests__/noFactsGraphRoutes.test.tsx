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

// The hub's facts route is gone, while agent graphs use the canonical `GET /api/v1/agents/{agent}/graph` route
// (`agent-graph/v1`) instead of calling runtime `/app-info` directly from the UI.
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, renderHook, waitFor } from '@testing-library/react';
import { QueryClient } from '@tanstack/react-query';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { HttpHubClient, type HubClient } from '../../../hub/index.ts';
import { getDeployDefaults } from '../hubMappers.ts';
import { PlatformQueryProvider } from '../../query/index.ts';
import { useAgentFacts } from '../state.ts';
import { GraphTab } from '../../../features/inspector/graph/GraphTab.tsx';

const SRC = path.resolve(__dirname, '../../..');
/** A hub path to an agent's removed facts route, as a request URL or as a template in source. */
const FACTS_URL = /\/agents\/[^/?]+\/facts(\?|$)/;
const FACTS_SOURCE = /\/agents\/\$\{[^}]+\}\/facts\b/;

const sources = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : sources(full);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [full] : [];
  });

const json = (status: number, body: unknown) =>
  Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));

const AGENT_GRAPH = {
  schema_version: 'agent-graph/v1',
  app: 'bot',
  root_name: 'bot',
  layout: 'tree',
  entry: 'bot',
  nodes: [{ id: 'bot', kind: 'agent' }],
  edges: [],
  provenance: { source: 'introspection', completeness: 'full' },
};

function httpHub() {
  const fetchImpl = vi.fn((url: string) => {
    if (url.split('?')[0].endsWith('/agents')) return json(200, { schema: 'agents-list/v1', rows: [] });
    if (url.split('?')[0].endsWith('/agents/bot/graph')) return json(200, AGENT_GRAPH);
    return json(404, { error: { code: 'not_found', message: 'not served here' } });
  });
  const hub: HubClient = new HttpHubClient('/api/v1', fetchImpl as unknown as typeof fetch);
  return { hub, urls: () => fetchImpl.mock.calls.map(([url]) => url) };
}

const makeWrapper = (hub: HubClient) => ({ children }: { children: React.ReactNode }) => (
  <ThemeProvider>
    <PlatformQueryProvider client={hub} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      {children}
    </PlatformQueryProvider>
  </ThemeProvider>
);

afterEach(() => {
  cleanup();
});

describe('the UI reads canonical /agents/{agent}/graph and never requests removed /facts routes', () => {
  it('builds no /facts path in source', () => {
    const hits = sources(SRC).filter((file) => FACTS_SOURCE.test(fs.readFileSync(file, 'utf8')));
    expect(hits.map((file) => path.relative(SRC, file))).toEqual([]);
  });

  it('requests canonical /graph (not /facts or direct /app-info) while drawing the graph, reading facts and loading deploy defaults', async () => {
    const { hub, urls } = httpHub();
    const wrapper = makeWrapper(hub);
    render(<GraphTab app="bot" fixedView />, { wrapper });
    const facts = renderHook(() => useAgentFacts('bot'), { wrapper });
    await getDeployDefaults(hub, 'bot').catch(() => undefined);

    await waitFor(() => expect(document.getElementById('adk-graph-node-agent-bot')).toBeTruthy());
    await waitFor(() => expect(facts.result.current.isSuccess).toBe(true));
    expect(urls()).toContain('/api/v1/agents/bot/graph');
    expect(urls().filter((url) => url.endsWith('/app-info'))).toEqual([]);
    expect(urls().filter((url) => FACTS_URL.test(url))).toEqual([]);
  });
});

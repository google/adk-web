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

// The run page reads each platform slot once per run.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import goldenClaude from '../../traces/atif/__tests__/golden/claude_session.atif.json';
import { analyze } from '../../traces/atif/analyze.ts';
import { TraceRunPage } from '../../traces/run/TraceRunPage.tsx';
import { resolveTraceContributions } from '../../traces/registry.ts';
import type { TraceRunLoader } from '../../traces/run/loadRun.ts';
import { HAS_OPTIONAL_MODULES } from '../../../hub/testing/index.ts';

const runFacts = vi.hoisted(() => vi.fn(async () => []));

vi.mock('../../traces/registry.ts', async (importActual) => {
  const real = await importActual<typeof import('../../traces/registry.ts')>();
  return {
    ...real,
    resolveTraceContributions: (app: string) => {
      const r = real.resolveTraceContributions(app);
      return { ...r, platform: r.platform.map((p) => ({ ...p, runFacts })) };
    },
  };
});

afterEach(cleanup);

describe('platform slot commands on the run page', () => {
  it.skipIf(!HAS_OPTIONAL_MODULES)('calls a platform’s runFacts once for the run', async () => {
    const load: TraceRunLoader = async (app, runId) => {
      const result = analyze(goldenClaude);
      return result.ok ? { ref: { app, runId, source: 'fixture' }, model: result.model } : null;
    };
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={['/agents/llm_assistant/traces?trace=llm_run.atif.json']}>
          <TraceRunPage app="llm_assistant" runId="llm_run.atif.json" onBack={() => {}} load={load} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toBeTruthy());
    await waitFor(() => expect(runFacts).toHaveBeenCalled());
    await act(async () => {
      await new Promise((r) => setTimeout(r, 200));
    });
    // One call per platform contributor the agent resolves, not two.
    expect(runFacts).toHaveBeenCalledTimes(resolveTraceContributions('llm_assistant').platform.length);
  });
});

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

/** Run-level hyperlinks and user labels (#1606): hub bundle parsing, single-run detail, About dialog, and Compare subgrid parity. */
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { EvalRunsView } from '../../runs/EvalRunsView.tsx';
import { decodeEvalRun } from '../../../../platform/evals/evalRunModel.ts';
import { createFakeHubClient } from '../../../../hub/testing/createFakeHubClient.ts';
import type { EvalRunDoc, EvalRunListDoc, HubClient } from '../../../../hub/index.ts';
import { agentUrl } from '../../../../platform/core/__tests__/agentUrl.ts';
import { ACC_TEXT_ACTION } from '../../../../ui/shared/hoverInk.ts';

import { PlatformQueryProvider } from '../../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
vi.mock('../../../../platform/core/runtimeScope.ts', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  listApps: () => Promise.resolve(['hub_agent']),
}));

const makeRun = (id: string, fingerprint: string, labels: Record<string, string>) => ({
  run_id: id,
  kind: 'inference_and_grade',
  state: 'COMPLETED',
  engine: 'agents-cli',
  display_name: `run ${id}`,
  created_at: '2026-11-20T10:00:00Z',
  agent: { name: 'hub_agent', framework: 'google-adk', model: 'gemini-x' },
  dataset: { id: 'basic', name: 'basic' },
  metrics: [{ name: 'reward', producer: 'BENCHMARK_ORACLE', mean: id === 'r1' ? 0.5 : 1.0 }],
  counts: { total: 1, passed: id === 'r1' ? 0 : 1, failed: id === 'r1' ? 1 : 0, errored: 0, infra_excluded: 0 },
  usage: {},
  labels: { fingerprint, ...labels },
});

const makeCase = (id: string, score: number) => ({
  case_id: id,
  sample_index: 0,
  outcome: score ? 'pass' : 'fail',
  status: 'OK',
  trajectory_id: `eval:r:${id}:0`,
  annotations: [{ key: 'metric/reward', producer: 'BENCHMARK_ORACLE', verdict: score ? 'POSITIVE' : 'NEGATIVE', score }],
});

function installHub(runs: ReturnType<typeof makeRun>[]) {
  const listEvalRuns = vi.fn(() =>
    Promise.resolve({ schema: 'eval-runs-list/v1', agent: 'hub_agent', runs, notes: [] } as unknown as EvalRunListDoc),
  );
  const getEvalRun = vi.fn((_agent: string, id: string) =>
    Promise.resolve({
      schema: 'eval-runs-show/v1',
      run: runs.find((r) => r.run_id === id),
      cases: [makeCase('case-1', id === 'r1' ? 0 : 1)],
      notes: [],
    } as unknown as EvalRunDoc),
  );
  testHubClient = createFakeHubClient({ transport: 'http', listEvalRuns, getEvalRun } as Partial<HubClient>);
}

const renderAt = (search: string) =>
  render(
    <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[agentUrl('/eval-runs', search)]}>
        <EvalRunsView />
      </MemoryRouter>
    </PlatformQueryProvider>,
  );

afterEach(() => {
  cleanup();
  testHubClient = undefined;
});

describe('run labels and hyperlinks (#1606)', () => {
  it('parses https links and user labels while filtering reserved keys and unsafe URLs', () => {
    const decoded = decodeEvalRun(
      makeRun('r1', 'fp1', {
        // Reserved system keys must be skipped.
        source: 'harbor',
        source_format: 'legacy_evaluation_result',
        extension: 'harbor',
        baseline: 'true',
        stopped: 'false',
        control: 'false',
        job: 'j1',
        harbor_agent: 'coding-agent',
        skills: 's1',
        mcp_servers: 'm1',
        env: 'FOO',
        // Safe links (both link.* and plain https values; duplicates dedup cleanly).
        'link.pr': 'https://github.com/org/repo/pull/1234',
        pr: 'https://github.com/org/repo/pull/1234',
        'link.ci': 'https://ci.example.com/builds/42',
        dashboard: 'https://dash.example.com/run/1',
        // Unsafe link.* entries must be dropped completely.
        'link.xss': 'javascript:alert(1)',
        'link.data': 'data:text/html,<h1>x</h1>',
        'link.file': 'file:///etc/passwd',
        'link.http': 'http://insecure.example.com/pr/1',
        'link.rel': 'https:/api/v1/agents',
        'link.userinfo': 'https://google.com@evil.example/x',
        // Plain user labels.
        stage: 'nightly',
        owner: 'team-eval',
        // Non-https value on a plain label stays plain text (never an anchor).
        raw_js: 'javascript:alert(2)',
      }),
    )!;

    expect(decoded.links).toEqual([
      { label: 'ci', url: 'https://ci.example.com/builds/42' },
      { label: 'dashboard', url: 'https://dash.example.com/run/1' },
      { label: 'pr', url: 'https://github.com/org/repo/pull/1234' },
    ]);
    expect(decoded.userLabels).toEqual([
      { key: 'owner', value: 'team-eval' },
      { key: 'raw_js', value: 'javascript:alert(2)' },
      { key: 'stage', value: 'nightly' },
    ]);
  });

  it('renders links and user labels in single-run detail with no About action in the header', async () => {
    installHub([
      makeRun('r1', 'fp1', {
        'link.pr': 'https://github.com/org/repo/pull/1606',
        'link.bad': 'javascript:alert(1)',
        owner: 'team-eval',
      }),
    ]);

    renderAt('app=hub_agent&exp=r1&base=r1');
    await waitFor(() => expect(document.getElementById('adk-eval-exp-results-meta')).toBeTruthy());

    const meta = document.getElementById('adk-eval-exp-results-meta')!;
    const link = within(meta).getByRole('link', { name: 'pr' });
    expect(link.getAttribute('href')).toBe('https://github.com/org/repo/pull/1606');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    expect(link.querySelector('[aria-hidden="true"]')?.textContent).toBe('open_in_new');
    for (const cls of ACC_TEXT_ACTION.split(' ')) expect(link.classList.contains(cls)).toBe(true);
    expect(link.classList.contains('max-w-[calc(100%+16px)]')).toBe(true);
    expect(link.classList.contains('max-w-full')).toBe(false);
    fireEvent.mouseEnter(link);
    const tip = await screen.findByRole('tooltip');
    expect(tip.textContent).toBe('https://github.com/org/repo/pull/1606');
    expect(tip.className).toContain('!max-w-[min(480px,calc(100vw-32px))]');
    expect(meta.textContent).toContain('owner: team-eval');
    expect(within(meta).queryByRole('link', { name: 'bad' })).toBeNull();
    expect(document.getElementById('adk-eval-runs-more')).toBeNull();
  });

  it('renders Links and Labels rows in Compare with subgrid row parity across columns', async () => {
    installHub([
      makeRun('r1', 'fp1', {
        'link.pr': 'https://github.com/org/repo/pull/100',
        owner: 'alice',
      }),
      makeRun('r2', 'fp2', {}),
    ]);

    renderAt('app=hub_agent&exp=r1,r2&base=r1');
    await screen.findByRole('heading', { level: 1, name: 'Compare runs' });
    await waitFor(() => expect(document.getElementById('adk-eval-exp-results-A-fact-links')).toBeTruthy());

    // Subgrid row parity: both panes must have the exact same number of row children.
    const panes = [...document.querySelectorAll('[data-acc-col] section')];
    expect(panes).toHaveLength(2);
    expect(panes[0].children.length).toBe(panes[1].children.length);

    const aLinks = document.getElementById('adk-eval-exp-results-A-fact-links')!;
    const bLinks = document.getElementById('adk-eval-exp-results-B-fact-links')!;
    const prLink = within(aLinks).getByRole('link', { name: 'pr' });
    expect(prLink.getAttribute('href')).toBe('https://github.com/org/repo/pull/100');
    expect(prLink.getAttribute('target')).toBe('_blank');
    expect(prLink.getAttribute('rel')).toBe('noopener noreferrer');
    expect(bLinks.textContent).toContain('–');

    const aLabels = document.getElementById('adk-eval-exp-results-A-fact-labels')!;
    const bLabels = document.getElementById('adk-eval-exp-results-B-fact-labels')!;
    expect(aLabels.textContent).toContain('owner: alice');
    expect(bLabels.textContent).toContain('–');
  });
});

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
 * Compare runs: the Summary card (the verdict
 * on the headline against the baseline and every metric as a dumbbell row), then one connected column per run on the
 * wave band, on shared rows, the first run the baseline. A drag, the grip's arrow keys or Swap reorders the comparison.
 */
import React, { useEffect } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { EvalRunsView } from '../../runs/EvalRunsView.tsx';
import { ComparePanes } from '../ExperimentCompare.tsx';
import { fixtureAgentEvals } from '../../../../platform/evals/evalsFixture.ts';
import { decodeEvalRun, groupTrialsByCase, type TrialRecord } from '../../../../platform/evals/evalRunModel.ts';
import { buildModel, defaultBaseline, runName } from '../../../../platform/evals/experimentStats.ts';
import { ACC_GROUP_GAP } from '../../../../ui/shared/calm/statusGroup.ts';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { HAS_OPTIONAL_MODULES } from '../../../../hub/testing/hasOptionalModules.ts';
import { resetAccSpotPending } from '../../../../ui/shared/Spot.tsx';
import { agentUrl } from '../../../../platform/core/__tests__/agentUrl.ts';

vi.mock('../../../../platform/core/runtimeScope.ts', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  listApps: () => Promise.resolve(['reference_harness', 'coding_assistant', 'gear_advisor']),
}));

const seen = { search: '' };
const Probe: React.FC = () => {
  const { search } = useLocation();
  useEffect(() => {
    seen.search = search;
  }, [search]);
  return null;
};
const params = () => new URLSearchParams(seen.search);

const renderAt = (search: string) =>
  render(
    <ThemeProvider>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[agentUrl('/eval-runs', search)]}>
          <EvalRunsView />
          <Probe />
        </MemoryRouter>
      </QueryClientProvider>
    </ThemeProvider>,
  );

const model = buildModel(fixtureAgentEvals('reference_harness', null).runs);
const tb = model.datasets.find((g) => g.dataset === 'terminal-bench-fast60');
const base = (tb ? defaultBaseline(tb.runs) : undefined)!;
const cand = tb?.runs.find((e) => e !== base && e.finished)!;
const byId = (id: string) => document.getElementById(id);
const columns = () => [...document.querySelectorAll<HTMLElement>('[data-acc-col]')].map((c) => c.getAttribute('data-acc-col'));

afterEach(cleanup);

describe('Compare runs (`[compare columns]`)', () => {
  it.skipIf(!HAS_OPTIONAL_MODULES || !tb)('says the verdict on the headline against the baseline, with every metric as a dumbbell row', async () => {
    renderAt(`app=reference_harness&exp=${base.runId},${cand.runId}&base=${base.runId}`);
    await screen.findByRole('heading', { level: 1, name: 'Compare runs' });
    const cmp = model.comparison(base, cand, 'reward');
    const verdict = byId('adk-eval-exp-results-verdict')!.textContent!;
    expect(verdict).toContain('reward');
    expect(verdict).toContain(`${cmp.worse} worse, ${cmp.better} better`);
    expect(verdict).toMatch(/\bB\b/);
    expect(byId('adk-eval-exp-results-sum-crit-reward')?.getAttribute('aria-label')).toContain('A ');
    expect(byId('adk-eval-exp-results-legend')?.textContent).toContain(runName(base));
  });

  it.skipIf(!HAS_OPTIONAL_MODULES || !tb)('lands an eval regression from Needs attention on the Summary card: the spot fill alone (`[attention lands]`)', async () => {
    // Home's item opens `compare=<base>,<run>`; the page turns it into `exp`/`base` and keeps the spot.
    renderAt(`app=reference_harness&compare=${base.runId},${cand.runId}&spot=eval-runs:compare`);
    // The `compare=` link is rewritten before the page draws: in a full parallel run that takes past the 1s default.
    const card = await screen.findByText((_, el) => el?.id === 'adk-eval-exp-results-summary-card', undefined, { timeout: 5000 });
    const spot = document.querySelector('[data-acc-spot~="eval-runs:compare"]')!;
    expect(spot.hasAttribute('data-acc-spot-landed')).toBe(true);
    expect(spot.contains(card)).toBe(true);
    expect(document.querySelector('[data-acc-spot-callout]')).toBeNull();
    await waitFor(() => expect(params().get('spot')).toBeNull());
    expect(params().get('exp')).toBe(`${base.runId},${cand.runId}`);
    resetAccSpotPending();
  });

  it.skipIf(!HAS_OPTIONAL_MODULES || !tb)('draws one connected column per run on shared rows, the baseline first and named so', async () => {
    renderAt(`app=reference_harness&exp=${base.runId},${cand.runId}&base=${base.runId}`);
    await screen.findByRole('heading', { level: 1, name: 'Compare runs' });
    expect(columns()).toEqual([base.runId, cand.runId]);
    const group = byId('adk-eval-exp-results-panes')!;
    expect(group.className.split(/\s+/)).toContain(ACC_GROUP_GAP);
    expect(group.closest('[data-acc-wave-band]')).toBeTruthy();
    const panes = [...document.querySelectorAll('[data-acc-col] section')];
    expect(panes).toHaveLength(2);
    // Every row has a cell in both columns, in the same order.
    expect(panes[0].children.length).toBe(panes[1].children.length);
    expect(byId('adk-eval-exp-results-A-fact-run')?.textContent).toContain(base.runId);
    expect(byId('adk-eval-exp-results-B-fact-run')?.textContent).toContain(cand.runId);
    const heads = document.querySelectorAll('[data-acc-col-head]');
    expect(heads[0].textContent).toContain('Baseline');
    expect(heads[1].textContent).not.toContain('Baseline');
    // The headline's delta chip and noise badge sit in B's column.
    expect(byId(`adk-eval-exp-results-delta-${cand.runId}`)?.closest('[data-acc-col]')?.getAttribute('data-acc-col')).toBe(cand.runId);
    expect(byId(`adk-eval-exp-results-noise-${cand.runId}`)).toBeTruthy();
  });

  it.skipIf(!HAS_OPTIONAL_MODULES || !tb)('makes the run moved first the baseline, from the grip’s keys or Swap', async () => {
    renderAt(`app=reference_harness&exp=${base.runId},${cand.runId}&base=${base.runId}`);
    await screen.findByRole('heading', { level: 1, name: 'Compare runs' });
    fireEvent.keyDown(byId(`adk-eval-exp-results-panes-${cand.runId}-move`)!, { key: 'ArrowLeft' });
    expect(params().get('base')).toBe(cand.runId);
    expect(params().get('exp')).toBe(`${cand.runId},${base.runId}`);
    expect(document.querySelector('[data-acc-columns-live]')?.textContent).toContain('is the baseline now');
    await screen.findAllByText('Baseline');
    expect(columns()).toEqual([cand.runId, base.runId]);
    fireEvent.click(byId('adk-eval-exp-results-swap')!);
    expect(params().get('base')).toBe(base.runId);
    expect(columns()).toEqual([base.runId, cand.runId]);
  });

  it.skipIf(!HAS_OPTIONAL_MODULES || !tb)('glides the runs into each other’s places on Swap, its glyph making a half turn (`[swap glide]`)', async () => {
    const animate = vi.fn(() => ({ onfinish: null, cancel: vi.fn(), playState: 'running', currentTime: 0 }));
    Object.assign(Element.prototype, { animate });
    try {
      renderAt(`app=reference_harness&exp=${base.runId},${cand.runId}&base=${base.runId}`);
      await screen.findByRole('heading', { level: 1, name: 'Compare runs' });
      fireEvent.click(byId('adk-eval-exp-results-swap')!);
      const turn = (animate.mock.calls as unknown as [Keyframe[], KeyframeAnimationOptions][]).find(([, o]) => o.id === 'acc-swap-turn')!;
      expect(turn[0][0].transform).toBe('rotate(0deg)');
      expect(turn[0].at(-1)!.transform).toBe('rotate(180deg)');
      expect(columns()).toEqual([cand.runId, base.runId]);
      // The same runs in a new order: the columns glide, with the card corner all round until they land.
      expect(byId('adk-eval-exp-results-panes')?.hasAttribute('data-acc-gliding')).toBe(true);
    } finally {
      Reflect.deleteProperty(Element.prototype, 'animate');
    }
  });

  it.skipIf(!HAS_OPTIONAL_MODULES || !tb)('draws the headline picker with its metric and caret only, no leading glyph', async () => {
    renderAt(`app=reference_harness&exp=${base.runId},${cand.runId}&base=${base.runId}`);
    await screen.findByRole('heading', { level: 1, name: 'Compare runs' });
    const picker = byId('adk-eval-exp-headline')!;
    const glyphs = [...picker.querySelectorAll('[aria-hidden="true"]')].map((g) => g.textContent);
    expect(glyphs).toEqual(['arrow_drop_down']);
    expect(picker.textContent).toContain('reward');
  });

  it.skipIf(!HAS_OPTIONAL_MODULES || !tb)('opens a case from the baseline’s column, in the order the groups show', async () => {
    renderAt(`app=reference_harness&exp=${base.runId},${cand.runId}&base=${base.runId}`);
    await screen.findByRole('heading', { level: 1, name: 'Compare runs' });
    const first = document.querySelector<HTMLButtonElement>('button[data-compare-case]')!;
    const name = first.getAttribute('data-compare-case')!;
    // B's cell of the same case opens it too.
    expect(byId(`adk-eval-exp-results-row-${name}-B`)).toBeTruthy();
    fireEvent.click(first);
    expect(params().get('case')).toBe(name);
    expect(byId('adk-eval-exp-case')).toBeTruthy();
  });

  it('shows Cost split / trial and Calls / trial rows when compared trials report cache tokens and calls (`#984`)', () => {
    const mkRun = (runId: string, job: string, fp: string, startedAt: string, trials: TrialRecord[]) => {
      const r = decodeEvalRun({
        run_id: runId,
        state: 'COMPLETED',
        engine: 'harbor',
        created_at: startedAt,
        agent: { name: 'coding-agent', harness: 'coding-agent', model: 'gemini-4-hydrogen' },
        dataset: { id: 'ds', name: 'ds' },
        labels: { fingerprint: fp, job },
      })!;
      return { ...r, trials, cases: groupTrialsByCase(trials) };
    };
    const withSplit = buildModel([
      mkRun('r-a', 'run-a', 'fa', '2026-11-20T10:00:00Z', [
        {
          trial: 't-a1',
          case: 'c1',
          dataset: 'ds',
          candidate: { fingerprint: 'fa', harness: 'coding-agent', model: 'gemini-4-hydrogen' },
          rewards: { reward: 1 },
          exception: null,
          excluded: null,
          started_at: '2026-11-20T10:00:00Z',
          cost_usd: 1.135,
          cost_split: { uncached: 0.5, cached: 0.125, output: 0.51 },
          agent_seconds: 12,
          calls: 10,
          tokens: { input: 20_000, cache: 10_000, output: 1_000, reasoning: 400 },
          trajectory_id: 'tr-a1',
        },
      ]),
      mkRun('r-b', 'run-b', 'fb', '2026-11-20T11:00:00Z', [
        {
          trial: 't-b1',
          case: 'c1',
          dataset: 'ds',
          candidate: { fingerprint: 'fb', harness: 'coding-agent', model: 'gemini-4-hydrogen' },
          rewards: { reward: 0 },
          exception: null,
          excluded: null,
          started_at: '2026-11-20T11:00:00Z',
          cost_usd: 0.5,
          cost_split: { uncached: 0.22, cached: 0.055, output: 0.225 },
          agent_seconds: 8,
          calls: 5,
          tokens: { input: 10_000, cache: 5_000, output: 500 },
          trajectory_id: 'tr-b1',
        },
      ]),
    ]);
    const group = withSplit.datasets[0]!;
    render(
      <ThemeProvider>
        <MemoryRouter>
          <ComparePanes
            c={{
              model: withSplit,
              group,
              exps: group.runs,
              headline: 'reward',
              current: null,
              onBase: () => {},
              onAdd: () => {},
              onRemove: () => {},
              onOpenCase: () => {},
            }}
            onReorder={() => {}}
          />
        </MemoryRouter>
      </ThemeProvider>,
    );
    expect(byId('adk-eval-exp-results-A-split')?.textContent).toContain('Uncached input');
    expect(byId('adk-eval-exp-results-A-calls')?.textContent).toContain('5 calls');
    expect(byId('adk-eval-exp-results-B-calls')?.textContent).toContain('10 calls');
  });

  it('uses a two-row column header with single-line TruncatedText, dataset-echo run IDs, and colliding job captions (#2028)', () => {
    const mkRun = (
      runId: string,
      opts: {
        displayName: string;
        datasetName: string;
        job?: string;
        started: string;
        verdict?: 'PASS' | 'FAIL' | 'INCONCLUSIVE';
        incomplete?: boolean;
      },
    ) => {
      const trials: TrialRecord[] = [
        {
          trial: `t-${runId}`,
          case: 'c1',
          dataset: 'home-auto',
          candidate: { fingerprint: `fp-${runId}`, harness: 'adk', model: 'gemini-2.5-flash', name: opts.displayName },
          rewards: { reward: 1 },
          exception: null,
          excluded: null,
          started_at: opts.started,
          trajectory_id: `tr-${runId}`,
        },
      ];
      const r = decodeEvalRun({
        run_id: runId,
        state: 'COMPLETED',
        started_at: opts.started,
        created_at: opts.started,
        finished_at: opts.started,
        display_name: opts.displayName,
        verdict: opts.verdict,
        incomplete: opts.incomplete,
        dataset: { id: 'home-auto', name: opts.datasetName },
        labels: { fingerprint: `fp-${runId}`, ...(opts.job ? { job: opts.job } : {}) },
      })!;
      return { ...r, trials, cases: groupTrialsByCase(trials) };
    };

    // 1. Dataset-echo agents-cli runs: display_name repeats the dataset name across columns.
    const echoModel = buildModel([
      mkRun('run-20261126-125729-5d75', {
        displayName: 'Home Automation Eval',
        datasetName: 'Home Automation Eval',
        started: '2026-11-26T12:57:29Z',
        verdict: 'PASS',
      }),
      mkRun('run-20261126-130512-9a1b', {
        displayName: 'Home Automation Eval',
        datasetName: 'Home Automation Eval',
        started: '2026-11-26T13:05:12Z',
        verdict: 'INCONCLUSIVE',
        incomplete: true,
      }),
    ]);
    const echoGroup = echoModel.datasets[0]!;
    const { unmount } = render(
      <ThemeProvider>
        <MemoryRouter>
          <ComparePanes
            c={{
              model: echoModel,
              group: echoGroup,
              exps: echoGroup.runs,
              headline: 'reward',
              current: null,
              onBase: () => {},
              onAdd: () => {},
              onRemove: () => {},
              onOpenCase: () => {},
            }}
            onReorder={() => {}}
          />
        </MemoryRouter>
      </ThemeProvider>,
    );

    const echoHeads = [...document.querySelectorAll<HTMLElement>('[data-acc-col-head]')];
    expect(echoHeads).toHaveLength(2);
    // Two-row vertical stack: controls row above, full-width title row below.
    for (const head of echoHeads) {
      expect(head.className.split(/\s+/)).toContain('flex-col');
      const controls = head.querySelector('[data-acc-col-head-controls]');
      const titleEl = head.querySelector('h2')!;
      expect(controls).toBeTruthy();
      expect(controls!.contains(titleEl)).toBe(false);
      expect(titleEl.className.split(/\s+/)).not.toContain('break-words');
      const trunc = titleEl.querySelector('[data-sdk-pattern="truncated-text"]');
      expect(trunc).toBeTruthy();
      expect(head.querySelector('[data-acc-col-head-subtitle]')).toBeNull();
    }
    // Dataset-echo runs display their runId directly instead of "Home Automation Eval (run-...)".
    expect(byId('adk-eval-exp-results-pane-run-20261126-130512-9a1b-title')?.textContent).toBe('run-20261126-130512-9a1b');
    expect(byId('adk-eval-exp-results-pane-run-20261126-125729-5d75-title')?.textContent).toBe('run-20261126-125729-5d75');
    unmount();

    // 2. Colliding named/Harbor runs: candidate name on Row 2, colliding job id on a muted caption below.
    const namedModel = buildModel([
      mkRun('harbor-r1', {
        displayName: 'Prompt v2 strict tools',
        datasetName: 'Home Automation Eval',
        job: 'job-20261126-alpha',
        started: '2026-11-26T14:00:00Z',
        verdict: 'PASS',
      }),
      mkRun('harbor-r2', {
        displayName: 'Prompt v2 strict tools',
        datasetName: 'Home Automation Eval',
        job: 'job-20261126-beta',
        started: '2026-11-26T15:00:00Z',
        verdict: 'INCONCLUSIVE',
      }),
    ]);
    const namedGroup = namedModel.datasets[0]!;
    render(
      <ThemeProvider>
        <MemoryRouter>
          <ComparePanes
            c={{
              model: namedModel,
              group: namedGroup,
              exps: namedGroup.runs,
              headline: 'reward',
              current: null,
              onBase: () => {},
              onAdd: () => {},
              onRemove: () => {},
              onOpenCase: () => {},
            }}
            onReorder={() => {}}
          />
        </MemoryRouter>
      </ThemeProvider>,
    );

    expect(byId('adk-eval-exp-results-pane-harbor-r2-title')?.textContent).toBe('Prompt v2 strict tools');
    expect(byId('adk-eval-exp-results-pane-harbor-r2-subtitle')?.textContent).toBe('job-20261126-beta');
    expect(
      byId('adk-eval-exp-results-pane-harbor-r2-subtitle')?.querySelector('[data-sdk-pattern="truncated-text"]'),
    ).toBeTruthy();
    expect(byId('adk-eval-exp-results-pane-harbor-r1-title')?.textContent).toBe('Prompt v2 strict tools');
    expect(byId('adk-eval-exp-results-pane-harbor-r1-subtitle')?.textContent).toBe('job-20261126-alpha');
  });
});

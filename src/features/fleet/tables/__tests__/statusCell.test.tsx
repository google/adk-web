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

// Tests for StatusCell & StatusCard.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import type { AgentRow, EvalRunListDoc, SignalRecord } from '../../../../hub/types.ts';
import { hasMaterialSymbol } from '../../../../styles/materialSymbolsSubset.ts';
import { ROUTES } from '../../../../routes.ts';
import { expectHoverAnatomy } from '../../../../ui/shared/calm/__tests__/hoverAnatomy.ts';
import {
  ACC_EVAL_VERDICT_PASSING,
  ACC_HV2_STATUS_DEPLOY_FAILED,
  ACC_HV2_STATUS_EVAL_FAILING,
  ACC_HV2_STATUS_EVAL_REGRESSED,
  ACC_HV2_STATUS_RECORD_MISSING,
  ACC_HV2_STATUS_UNLISTED,
  REGISTER_BUTTON,
  accUnlistedStatusDetail,
} from '../../../../copy.ts';
import type { FleetEvalFact } from '../../../../platform/fleet/fleetModel.ts';
import { evalFactFromHubList } from '../../../../platform/fleet/useFleetEvals.tsx';
import { agentGroupsOf, groupRowsByAgent, withEvalVerdicts } from '../../../../platform/fleet/allAgentsModel.ts';
import { FactState } from '../../home/detail/homeFactCells.tsx';
import { FleetHoverProvider } from '../FleetHoverCard.tsx';
import { StatusCell } from '../StatusCell.tsx';
import {
  STATUS_KEY,
  STATUS_TONE_INK,
  statusCausesOf,
  statusRankOfSummary,
  statusSummaryOf,
  withStatusWords,
} from '../statusCauses.ts';
import { hubAddPreviewCommandOrNull } from '../../../../platform/fleet/hubAddModel.ts';

const Where: React.FC = () => {
  const l = useLocation();
  return <output data-testid="where">{`${l.pathname}${l.search}`}</output>;
};

/** Any glyph `<Icon>` draws (Material Symbols Rounded). */
const GLYPH = '.ui-symbols, .material-symbols-outlined, .material-symbols-rounded';

const renderCell = (cell: React.ReactElement) =>
  render(
    <ThemeProvider>
      <MemoryRouter initialEntries={['/home']}>
        <FleetHoverProvider>{cell}</FleetHoverProvider>
      </MemoryRouter>
    </ThemeProvider>,
  );

const row = (over: Partial<AgentRow>): AgentRow => ({
  agent: 'alpha',
  target: 'cloud_run',
  where: 'acme / us-central1',
  state: 'serving',
  state_kind: 'serving',
  you_can: ['view'],
  stage: 'Prod',
  ...over,
});

afterEach(() => {
  cleanup();
});

describe('statusCausesOf & StatusCell', () => {
  it('orders error causes before warning causes and uses check_circle on healthy rows', () => {
    const groups = agentGroupsOf(
      groupRowsByAgent([
        row({ agent: 'sick', env: 'dev', state: 'serving', attention: 'Latency spike in dev' }),
        row({ agent: 'sick', env: 'prod', state: 'failed', state_kind: 'failed', attention: 'CrashLoopBackOff in prod' }),
        row({ agent: 'good', env: 'prod', state: 'serving' }),
      ]),
    );
    const sick = groups.find((g) => g.agent === 'sick')!;
    const good = groups.find((g) => g.agent === 'good')!;

    const sickCauses = statusCausesOf(sick);
    expect(sickCauses).toHaveLength(2);
    expect(sickCauses[0].severity).toBe('error');
    expect(sickCauses[0].words).toBe('CrashLoopBackOff in prod');
    expect(sickCauses[1].severity).toBe('warning');
    expect(statusCausesOf(good)).toEqual([]);
  });

  it('draws healthy rows as primary-ink words with no glyph and no hover card', () => {
    const [good] = agentGroupsOf(groupRowsByAgent([row({ agent: 'good', env: 'prod', state: 'serving' })]));
    const { container } = renderCell(<StatusCell group={good} />);

    expect(container.querySelector('[data-health]')?.getAttribute('data-health')).toBe('healthy');
    expect(container.querySelector(GLYPH)).toBeNull();
    const words = container.querySelector<HTMLElement>('[data-health-words]')!;
    expect(words.textContent).toBe('Healthy');
    expect(words.className).toContain('text-ui-on-surface');
    expect(words.className).not.toMatch(/text-ui-(positive|on-surface-variant)/);
    fireEvent.pointerEnter(words);
    expect(document.querySelector('[data-fleet-hovercard]')).toBeNull();
  });

  // The Builder agents table's Status column has no icon: the label and its
  // color show the warning and error states.
  it('says each state in its words, error and warning words in their status ink, with no glyph (`[status words]`)', () => {
    const groups = agentGroupsOf(
      groupRowsByAgent([
        row({ agent: 'deploy', env: 'staging', stage: 'Staging', state: 'failed', state_kind: 'failed', attention: 'Deploy to staging failed' }),
        row({ agent: 'slow', env: 'prod', attention: 'p95 latency 9.8s exceeds the 8.0s SLO' }),
        row({ agent: 'good', env: 'prod', state: 'serving' }),
        row({ agent: 'draft', target: 'agent_runtime', env: undefined, state: 'not deployed', state_kind: 'not-deployed' }),
        row({ agent: 'sick', env: 'dev', state: 'serving', attention: 'Latency spike in dev' }),
        row({ agent: 'sick', env: 'prod', state: 'failed', state_kind: 'failed', attention: 'CrashLoopBackOff in prod' }),
      ]),
    );
    const slowSignals: SignalRecord[] = [
      {
        id: 'lat-slow',
        agent: 'slow',
        env: 'prod',
        category: 'reliability',
        kind: 'cloud-monitoring.alert',
        severity: 'high',
        title: 'p95 latency 9.8s exceeds the 8.0s SLO',
        reason: 'p95 latency 9.8s exceeds the 8.0s SLO',
        evidence: { metric: 'latency_p95' },
        links: { fix_route: '/agents/slow/monitoring' },
        source: 'cloud_monitoring',
        first_seen: '2026-11-24T10:00:00Z',
        last_seen: '2026-11-24T10:00:00Z',
        state: 'open',
        admitted_to_attention: true,
      },
    ];
    const expected: Record<string, { word: string; ink: string; tone: string }> = {
      deploy: { word: 'Deployment failed', ink: 'text-ui-error', tone: 'error' },
      slow: { word: 'High latency', ink: 'text-ui-warning', tone: 'warning' },
      good: { word: 'Healthy', ink: 'text-ui-on-surface', tone: 'healthy' },
      draft: { word: 'Not deployed', ink: 'text-ui-on-surface', tone: 'neutral' },
      sick: { word: 'Deployment failed', ink: 'text-ui-error', tone: 'error' },
    };
    for (const g of groups) {
      const { container, unmount } = renderCell(<StatusCell group={g} signals={g.agent === 'slow' ? slowSignals : undefined} />);
      const want = expected[g.agent]!;
      const cell = container.querySelector<HTMLElement>('[data-health]')!;
      expect(cell.dataset.health, g.agent).toBe(want.tone);
      expect(cell.querySelector(GLYPH), `${g.agent} draws a glyph`).toBeNull();
      const words = cell.querySelector<HTMLElement>('[data-health-words]')!;
      expect(words.textContent).toBe(want.word);
      expect(words.className.split(/\s+/), g.agent).toContain(want.ink);
      expect(words.className).not.toMatch(/text-ui-(positive|on-surface-variant)/);
      // The count of further causes is a figure, not a state: primary ink.
      const more = cell.querySelector<HTMLElement>('[data-health-more]');
      if (g.agent === 'sick') expect(more?.className).toContain('text-ui-on-surface');
      else expect(more).toBeNull();
      unmount();
    }
  });

  it('paints only a problem in status color: healthy and neutral words, and positive marks, take primary ink', () => {
    expect(STATUS_TONE_INK).toEqual({
      error: 'text-ui-error',
      warning: 'text-ui-warning',
      healthy: 'text-ui-on-surface',
      neutral: 'text-ui-on-surface',
    });
    const { container } = render(
      <>
        <FactState word="Passing" tone="positive" />
        <FactState word="Not approved" tone="warning" />
      </>,
    );
    const [passing, warning] = [...container.querySelectorAll('[data-fact-glyph]')].map((g) => g.firstElementChild!);
    expect(passing.textContent).toBe('check_circle');
    expect(passing.className).toContain('text-ui-on-surface');
    expect(passing.className).not.toContain('text-ui-positive');
    expect(warning.className).toContain('text-ui-warning');
  });

  it('opens an interactive StatusCard matching AccHover anatomy, runs Fix, and hands focus back on Escape', async () => {
    const [sick] = agentGroupsOf(
      groupRowsByAgent([
        row({ agent: 'sick', env: 'dev', state: 'serving', attention: 'Waiting for approval: push' }),
        row({ agent: 'sick', env: 'prod', state: 'failed', state_kind: 'failed', attention: 'CrashLoopBackOff in prod' }),
      ]),
    );

    render(
      <ThemeProvider>
        <MemoryRouter initialEntries={['/fleet']}>
          <FleetHoverProvider>
            <Routes>
              <Route path="*" element={<StatusCell group={sick} />} />
            </Routes>
            <Where />
          </FleetHoverProvider>
        </MemoryRouter>
      </ThemeProvider>,
    );

    const trigger = document.querySelector<HTMLButtonElement>('[data-fleet-hover="status-sick"]')!;
    expect(trigger.querySelector('[data-health-more]')?.textContent).toBe('+1');

    fireEvent.pointerEnter(trigger);
    const frame = document.querySelector<HTMLElement>('[data-fleet-hovercard="status-sick"]')!;
    expect(frame.getAttribute('role')).toBe('dialog');
    expectHoverAnatomy(frame.firstElementChild as HTMLElement);
    expect(frame.querySelector('[data-hover-body]')?.querySelector(GLYPH)).toBeNull();
    expect([...frame.querySelectorAll('[data-hover-bullet]')].map((b) => b.textContent)).toEqual([
      'CrashLoopBackOff in prod',
      'Waiting for approval: push',
    ]);

    fireEvent.click(frame.querySelector<HTMLElement>('[data-status-action]')!);
    await waitFor(() => expect(document.querySelector('[data-fleet-hovercard]')).toBeNull());
    expect(screen.getByTestId('where').textContent).toContain(ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS);

    trigger.focus();
    fireEvent.click(trigger, { detail: 0 });
    await waitFor(() => expect(document.activeElement).toBe(document.querySelector('[data-status-action]')));
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    await waitFor(() => expect(document.querySelector('[data-fleet-hovercard]')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  it('invokes explicit onFix callback when supplied', () => {
    const [sick] = agentGroupsOf(
      groupRowsByAgent([row({ agent: 'sick', env: 'prod', state: 'failed', state_kind: 'failed', attention: 'Deploy failed' })]),
    );
    const onFix = vi.fn();
    render(
      <ThemeProvider>
        <MemoryRouter>
          <FleetHoverProvider>
            <StatusCell group={sick} onFix={onFix} />
          </FleetHoverProvider>
        </MemoryRouter>
      </ThemeProvider>,
    );
    fireEvent.pointerEnter(document.querySelector('[data-fleet-hover="status-sick"]')!);
    fireEvent.click(document.querySelector('[data-status-action]')!);
    expect(onFix).toHaveBeenCalledWith(expect.objectContaining({ kind: 'deploy', words: 'Deploy failed' }));
  });

  // "Local only" is not a status: where an agent runs is the
  // Runtime column's; a local agent's status is its health, Healthy unless a cause says otherwise.
  it('never says Local only: a local agent reads Healthy, or Eval failing when its latest eval misses its bar', () => {
    const local = row({ agent: 'local-only', target: 'local', env: undefined, state: 'local', state_kind: 'local', where: '/tmp/local-only' });
    const [healthy] = agentGroupsOf(groupRowsByAgent([local]));
    expect(healthy.status).toBe('healthy');
    const summary = statusSummaryOf(healthy);
    expect(summary).toMatchObject({ severity: 'healthy', word: 'Healthy', causes: [] });

    const [failing] = withEvalVerdicts([healthy], new Set(['local-only']));
    expect(failing.status).toBe('attention');
    const latest = { id: 'r1', name: 'r1', datasetId: 'd', passRate: 0.63, passed: 15, total: 24, at: 1, baselineId: null, delta: null, regressed: 0, improved: 0, revision: '' };
    const failed = statusSummaryOf(failing, { source: 'hub', runs: 1, latest, recent: [] });
    expect(failed).toMatchObject({ severity: 'warning', word: 'Eval failing' });
    expect(failed.causes[0]?.glyph).toBe('fact_check');
    expect(failed.causes.map((c) => c.words)).toEqual(['Latest eval passed 15 of 24 cases']);

    const { container } = render(
      <ThemeProvider>
        <MemoryRouter initialEntries={['/home']}>
          <FleetHoverProvider>
            <StatusCell group={healthy} />
          </FleetHoverProvider>
        </MemoryRouter>
      </ThemeProvider>,
    );
    expect(container.textContent).not.toContain('Local only');
    expect(container.querySelector<HTMLElement>('[data-health-words]')?.textContent).toBe('Healthy');
  });

  it('says each cause in a few words from typed signals and lists the same sentence once', () => {
    const baseSig = {
      severity: 'high' as const,
      first_seen: '2026-11-24T10:00:00Z',
      last_seen: '2026-11-24T10:00:00Z',
      state: 'open' as const,
      admitted_to_attention: true,
    };
    const signalsByAgent: Record<string, SignalRecord[]> = {
      err: [
        {
          ...baseSig,
          id: 'err-1',
          agent: 'err',
          env: 'prod',
          category: 'reliability',
          kind: 'cloud-monitoring.alert',
          title: 'Error rate 7.3% is over the 5% alert',
          reason: 'Error rate 7.3% is over the 5% alert',
          evidence: { metric: 'error_rate' },
          links: { fix_route: '/agents/err/monitoring' },
          source: 'cloud_monitoring',
        },
      ],
      slow: [
        {
          ...baseSig,
          id: 'lat-1',
          agent: 'slow',
          env: 'prod',
          category: 'reliability',
          kind: 'cloud-monitoring.alert',
          title: 'p95 latency 9.8s exceeds the 8.0s SLO',
          reason: 'p95 latency 9.8s exceeds the 8.0s SLO',
          evidence: { metric: 'latency_p95' },
          links: { fix_route: '/agents/slow/monitoring' },
          source: 'cloud_monitoring',
        },
      ],
      regressed: [
        {
          ...baseSig,
          id: 'eval-1',
          agent: 'regressed',
          env: 'staging',
          category: 'quality',
          kind: 'eval.regression',
          title: 'Eval pass rate fell from 92% to 75% after prompt v5',
          reason: 'Eval pass rate fell from 92% to 75% after prompt v5',
          links: { fix_route: '/agents/regressed/eval-runs?compare=r1,r2' },
          source: 'eval',
        },
      ],
    };
    const groups = agentGroupsOf(
      groupRowsByAgent([
        row({ agent: 'err', env: 'prod', attention: 'Error rate 7.3% is over the 5% alert' }),
        row({ agent: 'slow', env: 'prod', attention: 'p95 latency 9.8s exceeds the 8.0s SLO' }),
        row({ agent: 'regressed', env: 'staging', stage: 'Staging', attention: 'Eval pass rate fell from 92% to 75% after prompt v5' }),
        row({ agent: 'deploy', env: 'staging', stage: 'Staging', state: 'failed', state_kind: 'failed', attention: 'Deploy to staging failed' }),
        row({ agent: 'old', env: 'prod', attention: 'older build' }),
        row({ agent: 'wordy', env: 'prod', attention: 'Quota for the Gemini model is close to the project limit in us-central1' }),
      ]),
    );
    const regressedFact: FleetEvalFact = { source: 'hub', runs: 2, latest: { id: 'r2', name: 'r2', datasetId: 'd', passRate: 0.75, passed: 15, total: 20, at: 1, baselineId: 'r1', delta: -17, regressed: 3, improved: 0, revision: '' }, recent: [] };
    const words = Object.fromEntries(
      groups.map((g) => [g.agent, statusSummaryOf(g, g.agent === 'regressed' ? regressedFact : undefined, signalsByAgent[g.agent])]),
    );
    expect(words.err.word).toBe('High error rate');
    expect(words.slow.word).toBe('High latency');
    expect(words.regressed.word).toBe('Eval regressed');
    // The signal and the eval summary say the same thing: one cause, no "+1".
    expect(words.regressed.causes).toHaveLength(1);
    expect(words.regressed.causes[0]).toMatchObject({ kind: 'eval', route: ROUTES.DEV_TOOLS_ADK_EVAL_RUNS });
    expect(words.deploy.word).toBe('Deployment failed');
    expect(words.old.word).toBe('Older build');
    // A long phrase with no detail to cut says Warning, the card's heading (never "Needs attention").
    expect(words.wordy.word).toBe('Warning');
    // The hover card keeps the hub's sentence.
    expect(words.slow.causes[0].words).toBe('p95 latency 9.8s exceeds the 8.0s SLO');
  });

  it('skips legacy extension *.attention signals when row already has approvals_waiting, ignores unadmitted signals, and labels eval.inconclusive honestly', () => {
    const baseSig = {
      severity: 'medium' as const,
      first_seen: '2026-11-24T10:00:00Z',
      last_seen: '2026-11-24T10:00:00Z',
      state: 'open' as const,
      admitted_to_attention: true,
    };
    const [actor] = agentGroupsOf(
      groupRowsByAgent([
        row({
          agent: 'coder',
          target: 'substrate',
          extension: 'substrate',
          approvals_waiting: 3,
          attention: '3 approvals waiting; near budget',
        }),
      ]),
    );
    const actorSummary = statusSummaryOf(actor, undefined, [
      {
        ...baseSig,
        id: 'substrate:legacy-1',
        agent: 'coder',
        category: 'reliability',
        kind: 'substrate.attention',
        title: 'coder needs attention',
        reason: '3 approvals waiting; near budget',
        links: { fix_route: '/agents/coder' },
        source: 'substrate',
      },
      {
        ...baseSig,
        id: 'unadmitted-1',
        agent: 'coder',
        category: 'governance',
        kind: 'model.unapproved',
        title: 'Unapproved model',
        reason: 'Unapproved model',
        links: { fix_route: '/agents/coder' },
        source: 'governance',
        admitted_to_attention: false,
      },
    ]);
    expect(actorSummary.word).toBe('Approval waiting');
    expect(actorSummary.causes).toHaveLength(1);
    expect(actorSummary.causes[0]?.kind).toBe('approval');

    const [inc] = agentGroupsOf(groupRowsByAgent([row({ agent: 'inc-bot', env: 'prod' })]));
    const incSummary = statusSummaryOf(inc, undefined, [
      {
        ...baseSig,
        id: 'lifecycle:inc-bot:eval.inconclusive:r1',
        agent: 'inc-bot',
        category: 'quality',
        kind: 'eval.inconclusive',
        title: 'inc-bot latest eval is inconclusive',
        reason: 'Eval run r1 is inconclusive: 2 judge errors.',
        links: { fix_route: '/agents/inc-bot/eval-runs?run=r1' },
        source: 'eval',
      },
    ]);
    expect(incSummary.word).toBe('Eval run inconclusive');
    expect(incSummary.word).not.toBe('Eval regressed');
  });

  it('draws unlisted rows as neutral-ink Discovered words with a primary-ink +N, no glyph, and an interactive StatusCard with plain-text body and Add agent alone', async () => {
    const [unlisted] = agentGroupsOf(
      groupRowsByAgent([
        row({
          agent: 'faq-responder',
          target: 'cloud_run',
          env: undefined,
          where: 'acme-dev / us-central1',
          url: 'projects/acme-dev/locations/us-central1/services/faq-responder',
          state: 'unlisted',
          state_kind: 'unlisted',
          attention: 'Cloud Run reports not ready',
        }),
      ]),
    );
    const causes = statusCausesOf(unlisted);
    expect(causes).toHaveLength(2);
    expect(causes[0]?.kind).toBe('register');
    expect(causes[1]?.words).toBe('Cloud Run reports not ready');

    const onFix = vi.fn();
    const { container, unmount } = render(
      <ThemeProvider>
        <MemoryRouter initialEntries={['/home']}>
          <FleetHoverProvider>
            <StatusCell group={unlisted} onFix={onFix} />
          </FleetHoverProvider>
        </MemoryRouter>
      </ThemeProvider>,
    );
    const cell = container.querySelector<HTMLElement>('[data-health]')!;
    expect(cell.dataset.health).toBe('neutral');
    expect(cell.querySelector(GLYPH)).toBeNull();
    const words = container.querySelector<HTMLElement>('[data-health-words]')!;
    expect(words.textContent).toBe(ACC_HV2_STATUS_UNLISTED);
    expect(words.className).toContain(STATUS_TONE_INK.neutral);
    expect(words.className).not.toContain('on-surface-variant');
    const more = container.querySelector<HTMLElement>('[data-health-more]')!;
    expect(more.textContent).toBe('+1');
    expect(more.className).toContain('text-ui-on-surface');

    const trigger = document.querySelector<HTMLButtonElement>('[data-fleet-hover="status-faq-responder"]')!;
    fireEvent.pointerEnter(trigger);
    const frame = document.querySelector<HTMLElement>('[data-fleet-hovercard="status-faq-responder"]')!;
    expect(frame.getAttribute('role')).toBe('dialog');
    expectHoverAnatomy(frame.firstElementChild as HTMLElement);
    expect(frame.querySelector('[data-hovercard-title]')?.textContent).toBe(ACC_HV2_STATUS_UNLISTED);
    // The body carries plain text / bullets only, never glyphs.
    expect(frame.querySelector('[data-hover-body]')?.querySelector(GLYPH)).toBeNull();
    expect([...frame.querySelectorAll('[data-hover-bullet]')].map((b) => b.textContent)).toEqual([
      accUnlistedStatusDetail('Cloud Run', 'acme-dev / us-central1'),
      'Cloud Run reports not ready',
    ]);

    // Add agent alone; no Copy CLI command beside it because RegisterAgentDialog holds it.
    expect(frame.querySelector('[data-status-copy]')).toBeNull();
    expect(frame.querySelectorAll('[data-hover-action]')).toHaveLength(1);
    const registerBtn = frame.querySelector<HTMLButtonElement>('[data-status-action]')!;
    expect(registerBtn.textContent).toContain('playlist_add');
    expect(registerBtn.textContent).toContain(REGISTER_BUTTON);
    fireEvent.click(registerBtn);
    expect(onFix).toHaveBeenCalledWith(expect.objectContaining({ kind: 'register', task: REGISTER_BUTTON }));
    unmount();

    // Without onFix, Register agent opens RegisterAgentDialog with the copyable CLI command.
    renderCell(<StatusCell group={unlisted} />);
    fireEvent.pointerEnter(document.querySelector<HTMLButtonElement>('[data-fleet-hover="status-faq-responder"]')!);
    fireEvent.click(document.querySelector<HTMLButtonElement>('[data-status-action]')!);
    await waitFor(() => expect(document.getElementById('acc-fleet-register-dialog')).toBeTruthy());
    expect(document.getElementById('acc-fleet-register-hub-add')?.textContent).toContain(hubAddPreviewCommandOrNull(unlisted.rows[0]!)!);
  });

  it('omits Copy CLI command in StatusCard and hands direct hub add handling (including multi-word https slugs) to RegisterAgentDialog', async () => {
    const [deepResearch, workspaceAgent] = agentGroupsOf(
      groupRowsByAgent([
        row({
          agent: 'Deep Research',
          target: 'other',
          env: undefined,
          where: 'acme-dev / global',
          project: 'acme-dev',
          url: 'projects/acme-dev/locations/global/agents/agentregistry-00000000-0000-0000-5c90-6b8127f3751b',
          state: 'unlisted',
          state_kind: 'unlisted',
        }),
        row({
          agent: 'Workspace Agent',
          target: 'other',
          env: undefined,
          where: 'acme-dev / us-east1',
          project: 'acme-dev',
          url: 'https://workspaceagent.googleapis.com/a2a',
          state: 'unlisted',
          state_kind: 'unlisted',
        }),
      ]),
    );
    render(
      <ThemeProvider>
        <MemoryRouter initialEntries={['/home']}>
          <FleetHoverProvider>
            <StatusCell group={deepResearch} />
            <StatusCell group={workspaceAgent} />
          </FleetHoverProvider>
        </MemoryRouter>
      </ThemeProvider>,
    );

    // Deep Research has an Agent Registry path: StatusCard shows Register agent alone and modal omits hub add.
    fireEvent.pointerEnter(document.querySelector<HTMLButtonElement>('[data-fleet-hover="status-Deep Research"]')!);
    const drFrame = document.querySelector<HTMLElement>('[data-fleet-hovercard="status-Deep Research"]')!;
    expect(drFrame.querySelector('[data-status-copy]')).toBeNull();
    fireEvent.click(drFrame.querySelector<HTMLButtonElement>('[data-status-action]')!);
    await waitFor(() => expect(document.getElementById('acc-fleet-register-dialog')).toBeTruthy());
    expect(document.getElementById('acc-fleet-register-hub-add')).toBeNull();
    fireEvent.click(document.getElementById('acc-fleet-register-done')!);
    await waitFor(() => expect(document.getElementById('acc-fleet-register-dialog')).toBeNull());

    // Workspace Agent has an https URL: StatusCard shows Register agent alone and modal shows the slugified hub add command.
    fireEvent.pointerEnter(document.querySelector<HTMLButtonElement>('[data-fleet-hover="status-Workspace Agent"]')!);
    const waFrame = document.querySelector<HTMLElement>('[data-fleet-hovercard="status-Workspace Agent"]')!;
    expect(waFrame.querySelector('[data-status-copy]')).toBeNull();
    fireEvent.click(waFrame.querySelector<HTMLButtonElement>('[data-status-action]')!);
    await waitFor(() => expect(document.getElementById('acc-fleet-register-dialog')).toBeTruthy());
    expect(document.getElementById('acc-fleet-register-hub-add')?.textContent).toContain(
      'agents-cli hub add https://workspaceagent.googleapis.com/a2a --agent workspace-agent --environment <env> --catalog-project acme-dev',
    );
  });

  it('uses bundled glyphs for every cause kind the hover card lists', () => {
    const groups = agentGroupsOf(
      groupRowsByAgent([
        row({ agent: 'failed', env: 'prod', state: 'failed', state_kind: 'failed' }),
        row({ agent: 'approval', env: 'prod', state: 'serving', approvals_waiting: 1, attention: 'Waiting approval' }),
        row({ agent: 'perm', env: 'prod', state: 'serving', attention: 'Missing role', missing_role_hint: 'roles/viewer' }),
        row({ agent: 'warn', env: 'prod', state: 'serving', attention: 'Latency spike' }),
        row({ agent: 'local-only', target: 'local', env: undefined, state: 'local', state_kind: 'local', where: '/tmp/local-only' }),
        row({ agent: 'eval-only', target: 'agent_runtime', env: undefined, state: 'not deployed', state_kind: 'not-deployed' }),
        row({ agent: 'unlisted-svc', target: 'cloud_run', env: undefined, state: 'unlisted', state_kind: 'unlisted' }),
        row({ agent: 'healthy', env: 'prod', state: 'serving' }),
        row({ agent: 'none-evals', target: 'none', env: 'dev', state: 'Eval results only', state_kind: 'not-deployed', stage: 'Build', has_evals: true, has_traces: false }),
        row({ agent: 'none-traces', target: 'none', env: 'dev', state: 'added by hand', state_kind: 'not-deployed', stage: 'Build', has_evals: false, has_traces: true }),
        row({ agent: 'none-bare', target: 'none', env: 'dev', state: 'added by hand', state_kind: 'not-deployed', stage: 'Build', has_evals: false, has_traces: false }),
      ]),
    );
    const evalRegressed = { passed: 3, total: 4, failed: 1, regressed: 1, at: 1000, runId: 'r2', env: 'prod' };
    const glyphs = new Set<string>();
    for (const g of groups) {
      const summary = statusSummaryOf(g, g.agent === 'healthy' ? { latest: evalRegressed, regressed: 1 } as never : undefined);
      for (const c of summary.causes) glyphs.add(c.glyph);
    }
    for (const g of glyphs) {
      expect(hasMaterialSymbol(g), `unbundled glyph: ${g}`).toBe(true);
    }
  });

  it('keys status on row facts for eval-only, traces-only, eval+traces, and mixed (none + endpoint) agents', () => {
    const noneRow = (agent: string, over: Partial<AgentRow>): AgentRow => ({
      agent,
      env: 'dev',
      target: 'none',
      where: 'acme-dev',
      state: 'Eval results only',
      state_kind: 'not-deployed',
      you_can: ['view'],
      stage: 'Build',
      ...over,
    });
    const passingEval: FleetEvalFact = {
      source: 'hub',
      runs: 12,
      latest: { id: 'r1', name: 'r1', datasetId: 'bench', passRate: 1, passed: 10, total: 10, at: 1000, baselineId: null, delta: null, regressed: 0, improved: 0, revision: '' },
      recent: [],
    };
    const regressedEval: FleetEvalFact = {
      source: 'hub',
      runs: 12,
      latest: { id: 'r2', name: 'r2', datasetId: 'bench', passRate: 0.45, passed: 4, total: 10, at: 1000, baselineId: 'r1', delta: -28, regressed: 2, improved: 0, revision: '' },
      recent: [],
    };

    // Eval-only: Passing (with PASS verdict) / Finished (no verdict) / Regressed / Failing / row state when eval summary is absent; never "Not deployed".
    const [evalOnly] = agentGroupsOf(groupRowsByAgent([noneRow('coder_agent', { has_evals: true, has_traces: false })]));
    expect(statusSummaryOf(evalOnly, passingEval)).toMatchObject({
      severity: 'healthy',
      word: ACC_EVAL_VERDICT_PASSING,
      key: STATUS_KEY.passing,
    });
    const unjudgedEval = evalFactFromHubList({
      schema: 'eval-runs-list/v1',
      agent: 'coder_agent',
      runs: [
        {
          run_id: 'harbor-r1',
          engine: 'harbor',
          state: 'COMPLETED',
          created_at: '2026-11-30T10:00:00Z',
          dataset: { id: 'tb', name: 'tb' },
          metrics: [{ name: 'reward', producer: 'BENCHMARK_ORACLE', threshold: null, mean: 0.56 }],
          counts: { total: 25, passed: 14, failed: 11, errored: 0, infra_excluded: 0 },
        },
      ],
      notes: [],
    } as unknown as EvalRunListDoc);
    expect(statusSummaryOf(evalOnly, unjudgedEval)).toMatchObject({
      severity: 'neutral',
      word: 'Finished',
      key: 'finished',
    });
    expect(statusSummaryOf(evalOnly, regressedEval)).toMatchObject({
      severity: 'warning',
      word: ACC_HV2_STATUS_EVAL_REGRESSED,
      key: STATUS_KEY.evalRegressed,
    });
    const [evalFailing] = withEvalVerdicts([evalOnly], new Set(['coder_agent']));
    expect(statusSummaryOf(evalFailing, passingEval)).toMatchObject({
      severity: 'warning',
      word: ACC_HV2_STATUS_EVAL_FAILING,
      key: STATUS_KEY.evalFailing,
    });
    const noSummary = statusSummaryOf(evalOnly);
    expect(noSummary).toMatchObject({ severity: 'neutral', word: 'Eval results only', key: 'eval-results-only' });
    expect(statusRankOfSummary(noSummary)).toBeGreaterThan(statusRankOfSummary(statusSummaryOf(evalOnly, passingEval)));

    // Traces-only: uses row state text, never "Not deployed".
    const [tracesOnly] = agentGroupsOf(
      groupRowsByAgent([noneRow('trace-bot', { state: 'added by hand', has_evals: false, has_traces: true })]),
    );
    expect(statusSummaryOf(tracesOnly)).toMatchObject({
      severity: 'neutral',
      word: 'Added by hand',
      key: 'added-by-hand',
    });

    // Eval + traces: shows eval verdict once loaded, else row state text.
    const [evalAndTraces] = agentGroupsOf(
      groupRowsByAgent([noneRow('both-bot', { state: 'added by hand', has_evals: true, has_traces: true })]),
    );
    expect(statusSummaryOf(evalAndTraces, passingEval)).toMatchObject({ severity: 'healthy', word: ACC_EVAL_VERDICT_PASSING });
    expect(statusSummaryOf(evalAndTraces)).toMatchObject({ severity: 'neutral', word: 'Added by hand' });

    // Mixed (none row with evals + cloud_run endpoint): deployment state comes from the endpoint row, evals still apply.
    const [mixedHealthy] = agentGroupsOf(
      groupRowsByAgent([
        noneRow('mixed-bot', { env: 'dev', has_evals: true, has_traces: false }),
        row({ agent: 'mixed-bot', env: 'prod', target: 'cloud_run', state: 'serving', stage: 'Prod' }),
      ]),
    );
    expect(statusSummaryOf(mixedHealthy, passingEval)).toMatchObject({ severity: 'healthy', word: 'Healthy' });
    expect(statusSummaryOf(mixedHealthy, regressedEval)).toMatchObject({ severity: 'warning', word: ACC_HV2_STATUS_EVAL_REGRESSED });

    const [mixedFailed] = agentGroupsOf(
      groupRowsByAgent([
        noneRow('mixed-fail', { env: 'dev', has_evals: true }),
        row({ agent: 'mixed-fail', env: 'prod', target: 'cloud_run', state: 'failed', state_kind: 'failed', stage: 'Prod' }),
      ]),
    );
    expect(statusSummaryOf(mixedFailed, passingEval)).toMatchObject({ severity: 'error', word: ACC_HV2_STATUS_DEPLOY_FAILED });

    // A none row never produces a deployment failure cause.
    const [noneFailedState] = agentGroupsOf(groupRowsByAgent([noneRow('weird', { state: 'failed', has_evals: true })]));
    expect(statusCausesOf(noneFailedState)).toEqual([]);
    expect(withStatusWords([evalOnly], { coder_agent: passingEval })[0]).toMatchObject({
      statusWord: ACC_EVAL_VERDICT_PASSING,
      statusKey: STATUS_KEY.passing,
      statusSeverity: 'healthy',
    });
  });

  it('surfaces registered, no record rows as Record missing while preserving attention causes', () => {
    const missingRecordRow = row({
      agent: 'regional-support-cloud',
      env: 'dev',
      state: 'registered, no record',
      state_kind: 'unknown',
      where: 'acme-staging / europe-west1',
      url: 'projects/acme-staging/locations/europe-west1/services/regional-support-cloud',
      you_can: ['view'],
    });
    const regressedEval: FleetEvalFact = {
      source: 'hub',
      runs: 1,
      latest: { id: 'r2', name: 'r2', datasetId: 'bench', passRate: 0.45, passed: 4, total: 10, at: 1000, baselineId: 'r1', delta: -28, regressed: 2, improved: 0, revision: '' },
      recent: [],
    };
    const [group] = agentGroupsOf(groupRowsByAgent([missingRecordRow]));
    const summary = statusSummaryOf(group, regressedEval);
    expect(summary).toMatchObject({
      severity: 'neutral',
      word: ACC_HV2_STATUS_RECORD_MISSING,
      key: STATUS_KEY.recordMissing,
    });
    expect(summary.causes.some((c) => c.key === STATUS_KEY.recordMissing && c.kind === 'register' && c.words.includes('Registered in '))).toBe(true);
    expect(summary.causes.some((c) => c.key === STATUS_KEY.evalRegressed)).toBe(true);

    const cleanMissingRow = row({
      agent: 'claims-triage-routing-agent-v2.1',
      env: undefined,
      target: 'agent_runtime',
      state: 'registered, no record',
      state_kind: 'unknown',
      where: 'acme-staging / us-central1',
      you_can: ['view'],
    });
    const [cleanGroup] = agentGroupsOf(groupRowsByAgent([cleanMissingRow]));
    const cleanSummary = statusSummaryOf(cleanGroup);
    expect(cleanSummary).toMatchObject({
      severity: 'neutral',
      word: ACC_HV2_STATUS_RECORD_MISSING,
      key: STATUS_KEY.recordMissing,
    });
    expect(cleanSummary.causes[0]).toMatchObject({
      kind: 'register',
      task: REGISTER_BUTTON,
      unlistedRow: cleanMissingRow,
    });
  });
});

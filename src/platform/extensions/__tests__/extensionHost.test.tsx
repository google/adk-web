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

import React, { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRequire } from 'node:module';
import { Linter } from 'eslint';
import tsParser from '@typescript-eslint/parser';
import type { AgentActionSpec, AgentRow, EvalRunListDoc } from '../../../hub/index.ts';
import { ROUTES } from '../../../routes.ts';
import { ADK_PAGE_RETRY } from '../../../copy.ts';
import { decodeEvalRun } from '../../evals/evalRunModel.ts';
import { evalVerdictOf } from '../../evals/evalVerdict.ts';
import { teamAgentPrompt } from '../../fleet/identityModel.ts';
import {
  ExtensionSlot,
  cliHintFor,
  evalRunJobId,
  firstExtensionTarget,
  hasCapability,
  hasExtensionTarget,
  isControlEvalRun,
  isGradedEvalRun,
  isLocallyRunnableEvalRun,
  resolveActionPresentation,
  resolveExtensionRoute,
} from '../index.ts';

const require = createRequire(import.meta.url);
const noExtensionNamesRule = require('../../../../eslint-rules/no-extension-names-in-core.cjs');

const SIBLING_TEXT = 'Sibling shell stays alive';
const RECOVERED_TEXT = 'Extension panel recovered';
const LOADING_LABEL = 'Loading extension panel';
const EMPTY_TITLE = 'Nothing here';
const EMPTY_BODY = 'No items reported.';
const EMPTY_ACTION = 'Refresh';
const READY_PREFIX = 'Loaded items:';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('platform/extensions pure selectors', () => {
  it('resolves action presentation from declarative presentation field', () => {
    const dialogAction: Pick<AgentActionSpec, 'presentation'> = {};
    expect(resolveActionPresentation(dialogAction)).toEqual({ kind: 'dialog' });
    expect(resolveActionPresentation({ presentation: { kind: 'dialog' } })).toEqual({ kind: 'dialog' });

    const routeAction: Pick<AgentActionSpec, 'presentation'> = {
      presentation: {
        kind: 'route',
        route: 'new-agent',
        param_map: { template: 'template' },
      },
    };
    expect(resolveActionPresentation(routeAction)).toEqual({
      kind: 'route',
      route: 'new-agent',
      paramMap: { template: 'template' },
    });
    expect(resolveExtensionRoute('new-agent')).toBe(ROUTES.DEV_TOOLS_ADK_NEW_AGENT);
    expect(resolveExtensionRoute('unknown-route')).toBeNull();
  });

  it('reads declarative cli_hints with placeholder interpolation and capabilities', () => {
    const row: Pick<AgentRow, 'capabilities' | 'cli_hints'> = {
      capabilities: ['create_agent', 'fleet_view', 'google_access'],
      cli_hints: {
        connect: 'agents-cli acme open {agent} --acp',
        create_prompt: 'Use acme to create {agent} from {template}.',
      },
    };

    expect(hasCapability(row, 'create_agent')).toBe(true);
    expect(hasCapability(row, 'unknown_cap')).toBe(false);
    expect(hasCapability(null, 'create_agent')).toBe(false);

    expect(cliHintFor(row, 'connect', { agent: 'bot-1' })).toBe('agents-cli acme open bot-1 --acp');
    expect(cliHintFor(row, 'create_prompt', { agent: 'bot-1', template: 'starter' })).toBe(
      'Use acme to create bot-1 from starter.',
    );
    expect(cliHintFor(row, 'missing')).toBeNull();
    expect(cliHintFor(null, 'connect')).toBeNull();
  });

  it('detects non-core extension targets without hardcoding target names', () => {
    expect(hasExtensionTarget(['local', 'cloud_run'])).toBe(false);
    expect(hasExtensionTarget(['local', 'acme'])).toBe(true);
    expect(firstExtensionTarget(['local', 'acme', 'other'])).toBe('acme');
    expect(firstExtensionTarget(['local', 'gke'])).toBeNull();
  });

  it('evaluates declarative eval run selectors with legacy fallbacks', () => {
    expect(isGradedEvalRun({ scoring_mode: 'graded', engine: 'agents-cli' })).toBe(true);
    expect(isGradedEvalRun({ scoring_mode: 'binary', engine: 'acme' })).toBe(false);
    expect(isGradedEvalRun({ engine: 'acme' })).toBe(true);
    expect(isGradedEvalRun({ engine: 'agents-cli' })).toBe(false);

    expect(isLocallyRunnableEvalRun({ runnable_locally: false, engine: 'agents-cli' })).toBe(false);
    expect(isLocallyRunnableEvalRun({ runnable_locally: true, engine: 'acme' })).toBe(true);
    expect(isLocallyRunnableEvalRun({ engine: 'acme' })).toBe(false);
    expect(isLocallyRunnableEvalRun({ engine: 'adk' })).toBe(true);

    expect(isControlEvalRun({ is_control: true })).toBe(true);
    expect(isControlEvalRun({ is_control: false, labels: { control: 'true' } })).toBe(false);
    expect(isControlEvalRun({ labels: { control: 'true' } })).toBe(true);
    expect(isControlEvalRun({ labels: { acme_agent: 'oracle' } })).toBe(true);
    expect(isControlEvalRun({ labels: { acme_agent: 'candidate' } })).toBe(false);

    expect(evalRunJobId({ run_id: 'r1', job_id: 'nightly-42' })).toBe('nightly-42');
    expect(evalRunJobId({ run_id: 'r1', labels: { job: 'weekly-7' } })).toBe('weekly-7');
    expect(
      evalRunJobId({
        run_id: 'acme-sweep-0123456789ab',
        engine: 'acme',
        labels: { fingerprint: '0123456789ab' },
      }),
    ).toBe('sweep');
    expect(evalRunJobId({ run_id: 'acme-sweep-0123456789ab', engine: 'agents-cli' })).toBeNull();
  });
});

describe('synthetic arbitrary extension (acme) end-to-end compatibility', () => {
  it('handles acme rows, actions, CLI hints, and graded eval runs with zero core knowledge', () => {
    const acmeRow: AgentRow = {
      agent: 'acme-fleet',
      kind: 'group',
      target: 'acme',
      extension: 'acme',
      extension_label: 'Acme Cloud',
      where: 'acme-prod/us-central1/acme-fleet',
      fleet: 'acme-prod/us-central1/acme-fleet',
      state: 'ready',
      stage: 'Prod',
      you_can: ['view'],
      capabilities: ['create_agent', 'fleet_view'],
      cli_hints: {
        create_prompt: 'Use the acme-cli skill to create {agent} (template {template}).',
        grant_access: 'agents-cli acme auth grant --agent {agent}',
      },
    };

    expect(hasCapability(acmeRow, 'create_agent')).toBe(true);
    expect(teamAgentPrompt('triage-bot', 'worker', acmeRow)).toBe(
      'Use the acme-cli skill to create triage-bot (template worker).',
    );
    expect(cliHintFor(acmeRow, 'grant_access', { agent: 'triage-bot' })).toBe(
      'agents-cli acme auth grant --agent triage-bot',
    );

    const acmeRun = {
      run_id: 'acme-bench-99',
      state: 'COMPLETED',
      engine: 'acme',
      scoring_mode: 'graded' as const,
      runnable_locally: false,
      job_id: 'bench-99',
      experiment: 'bench-99',
      created_at: '2026-11-22T10:00:00Z',
      finished_at: '2026-11-22T10:15:00Z',
      agent: { name: 'triage-bot', model: 'gemini-2.5-pro' },
      dataset: { id: 'acme-ds', name: 'Acme Bench' },
      metrics: [{ name: 'reward', mean: 0.62 }],
      counts: { total: 40, passed: 0, failed: 0, errored: 0, infra_excluded: 0, scored: 40 },
      usage: {},
      labels: { fingerprint: 'aaaa1111bbbb' },
      eval_verdict: { verdict: 'regressed', baseline_run_id: 'acme-bench-98', dataset_changed: false, all_crashed: false },
    };

    const acmeBaseline = {
      ...acmeRun,
      run_id: 'acme-bench-98',
      job_id: 'bench-98',
      experiment: 'bench-98',
      finished_at: '2026-11-21T10:15:00Z',
      metrics: [{ name: 'reward', mean: 0.85 }],
      labels: { fingerprint: 'cccc2222dddd', baseline: 'true' },
      eval_verdict: { verdict: 'passing', baseline_run_id: null, dataset_changed: false, all_crashed: false },
    };

    const acmeControl = {
      ...acmeRun,
      run_id: 'acme-bench-control',
      is_control: true,
      finished_at: '2026-11-22T11:00:00Z',
      metrics: [{ name: 'reward', mean: 0.0 }],
      eval_verdict: null,
    };

    const decoded = decodeEvalRun(acmeRun)!;
    expect(decoded.jobId).toBe('bench-99');
    expect(decoded.experimentName).toBeNull();
    expect(decoded.batchId).toBe('bench-99');

    const doc = {
      schema: 'eval-runs-list/v1',
      agent: null,
      runs: [acmeControl, acmeRun, acmeBaseline],
      notes: [],
    } as unknown as EvalRunListDoc;
    const verdict = evalVerdictOf(doc);
    expect(verdict?.verdict).toBe('regressed');
    expect(verdict?.latest?.runId).toBe('acme-bench-99');
    expect(verdict?.latest?.isGraded).toBe(true);
  });
});

describe('<ExtensionSlot>', () => {
  it('isolates runtime render errors inside SurfaceErrorBoundary and recovers on Retry', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const onRetry = vi.fn();

    let shouldThrow = true;
    const BoomChild: React.FC = () => {
      if (shouldThrow) throw new Error('acme panel exploded');
      return <p data-testid="recovered">{RECOVERED_TEXT}</p>;
    };

    const Host: React.FC = () => {
      const [, setTick] = useState(0);
      return (
        <div>
          <p data-testid="sibling">{SIBLING_TEXT}</p>
          <ExtensionSlot
            id="acme-slot"
            extension="acme"
            onRetry={() => {
              shouldThrow = false;
              onRetry();
              setTick((n) => n + 1);
            }}
          >
            <BoomChild />
          </ExtensionSlot>
        </div>
      );
    };

    render(<Host />);
    expect(screen.getByTestId('sibling').textContent).toBe(SIBLING_TEXT);
    expect(screen.getByRole('alert').textContent).toContain('acme panel exploded');

    fireEvent.click(screen.getByRole('button', { name: ADK_PAGE_RETRY }));
    expect(onRetry).toHaveBeenCalledOnce();
    expect(screen.getByTestId('recovered').textContent).toBe(RECOVERED_TEXT);
  });

  it('composes AsyncSurface when source is supplied (loading, empty, ready)', () => {
    const { rerender } = render(
      <ExtensionSlot<readonly string[]>
        id="acme-async"
        extension="acme"
        source={{ data: undefined, isPending: true, error: null }}
        loading={{ label: LOADING_LABEL }}
        empty={{
          scene: 'extensions',
          scope: 'page',
          title: EMPTY_TITLE,
          body: EMPTY_BODY,
          action: { label: EMPTY_ACTION, onClick: () => {} },
        }}
      >
        {(items) => <p>{`${READY_PREFIX} ${items.length}`}</p>}
      </ExtensionSlot>,
    );
    expect(document.querySelector('[data-async-state="loading"]')).toBeTruthy();

    rerender(
      <ExtensionSlot<readonly string[]>
        id="acme-async"
        extension="acme"
        source={{ data: ['one', 'two'], isPending: false, error: null }}
        loading={{ label: LOADING_LABEL }}
        empty={{
          scene: 'extensions',
          scope: 'page',
          title: EMPTY_TITLE,
          body: EMPTY_BODY,
          action: { label: EMPTY_ACTION, onClick: () => {} },
        }}
      >
        {(items) => <p data-testid="ready">{`${READY_PREFIX} ${items.length}`}</p>}
      </ExtensionSlot>,
    );
    expect(screen.getByTestId('ready').textContent).toBe(`${READY_PREFIX} 2`);
  });
});

describe('acc/no-extension-names-in-core ESLint rule', () => {
  function lint(code: string) {
    const linter = new Linter({ configType: 'flat' });
    return linter.verify(
      code,
      [
        {
          files: ['**/*.ts', '**/*.tsx'],
          languageOptions: { parser: tsParser },
          plugins: { acc: { rules: { 'no-extension-names-in-core': noExtensionNamesRule } } },
          rules: { 'acc/no-extension-names-in-core': 'error' },
        },
      ],
      'sample.ts',
    );
  }

  it('rejects string literals, template literals, and regexes naming known extensions', () => {
    expect(lint(`const a = row.extension === 'substrate';`)).toHaveLength(1);
    expect(lint(`const b = run.engine === 'harbor';`)).toHaveLength(1);
    expect(lint(`const c = id === 'ax-substrate';`)).toHaveLength(1);
    expect(lint(`const d = id === 'agent-channels';`)).toHaveLength(1);
    expect(lint(`const e = id === 'AQuA';`)).toHaveLength(1);
    expect(lint('const cmd = `agents-cli substrate open ${app}`;')).toHaveLength(1);
    expect(lint('const re = /^harbor-(.+)$/;')).toHaveLength(1);
  });

  it('allows declarative contract fields, synthetic extension ids, and unrelated words', () => {
    expect(lint(`const a = row.capabilities?.includes('create_agent');`)).toHaveLength(0);
    expect(lint(`const b = run.scoring_mode === 'graded';`)).toHaveLength(0);
    expect(lint(`const c = ext === 'acme';`)).toHaveLength(0);
    expect(lint(`const d = 'aquarium';`)).toHaveLength(0);
  });
});

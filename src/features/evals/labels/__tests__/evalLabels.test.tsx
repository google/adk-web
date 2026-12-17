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
 * Human and external trajectory labels on the eval case page:
 * - Renders active human & external labels with provenance, tags, comments, and step/action jump chips.
 * - Shows revision history (`supersedes` / `Superseded`) without altering automated metric scores.
 * - Supports Blind review (`?blind=1`), hiding automated scores and persisting across `J`/`K` case stepping.
 * - Writable local Builder mode appends and revises labels via Hub route 11f; Manager and remote hub modes
 *   show a copyable `agents-cli eval annotate ...` CLI command twin.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { EvalRunsView } from '../../runs/EvalRunsView.tsx';
import { PlatformQueryProvider } from '../../../../platform/query/index.ts';
import { setAccHostOverride } from '../../../../platform/shared/mode.ts';
import type {
  EvalAnnotateDoc,
  EvalLabelInput,
  EvalLabelsListDoc,
  EvalRunListDoc,
  EvalTrajectoryDoc,
  EvalTrajectoryLabel,
  HubClient,
} from '../../../../hub/index.ts';
import { createFakeHubClient } from '../../../../hub/testing/createFakeHubClient.ts';
import { mockViewport, restoreViewport } from '../../../../ui/shared/testing/viewport.ts';
import { agentUrl } from '../../../../platform/core/__tests__/agentUrl.ts';
import type { TrialRecord } from '../../../../platform/evals/evalRunModel.ts';
import type { AtifRaw } from '../../../../platform/traces/atifModel.ts';
import { analyze } from '../../../traces/atif/analyze.ts';
import { ANNOTATE_LABEL_DIALOG_ID } from '../AnnotateLabelDialog.tsx';
import { annotateLabelCliCommand, stepLabelBadges, trialIndexOf } from '../evalLabels.ts';

let testHubClient: HubClient | undefined;
vi.mock('../../../../platform/core/runtimeScope.ts', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  listApps: () => Promise.resolve(['hub_agent']),
}));

const RUN = {
  run_id: 'r1',
  kind: 'inference_and_grade',
  state: 'COMPLETED',
  engine: 'agents-cli',
  display_name: 'candidate r1',
  created_at: '2026-11-30T10:00:00Z',
  source_path: '/artifacts/runs/r1',
  agent: { name: 'hub_agent', framework: 'adk', model: 'gemini-2.5-flash' },
  dataset: { id: 'support', name: 'support' },
  metrics: [{ name: 'tool_trajectory', mean: 0.75 }],
  counts: { total: 2, passed: 1, failed: 1, errored: 0, infra_excluded: 0 },
  usage: {},
  labels: { fingerprint: 'aaa', baseline: 'true' },
};

const CASES = [
  {
    case_id: 'alpha',
    trial_index: 0,
    outcome: 'fail',
    status: 'OK',
    trajectory_id: 'eval:r1:alpha:0',
    duration_seconds: 4,
    annotations: [
      {
        key: 'metric/tool_trajectory',
        producer: 'EVALUATOR_MODEL',
        verdict: 'NEGATIVE',
        score: 0.5,
        threshold: 0.8,
        passed: false,
        comment: 'Judge saw an extra retry.',
      },
    ],
  },
  {
    case_id: 'beta',
    trial_index: 0,
    outcome: 'pass',
    status: 'OK',
    trajectory_id: 'eval:r1:beta:0',
    duration_seconds: 3,
    annotations: [
      {
        key: 'metric/tool_trajectory',
        producer: 'EVALUATOR_MODEL',
        verdict: 'POSITIVE',
        score: 1,
        threshold: 0.8,
        passed: true,
        comment: 'Clean tool usage.',
      },
    ],
  },
];

const ATIF = {
  schema_version: 'ATIF-v1.8',
  session_id: 'eval:r1:alpha:0',
  agent: { name: 'hub_agent', version: '1', model_name: 'gemini-2.5-flash' },
  steps: [
    { step_id: 1, source: 'user', message: 'Check order 42', timestamp: '2026-11-30T10:00:00Z' },
    {
      step_id: 2,
      source: 'agent',
      message: 'Looking up order 42',
      timestamp: '2026-11-30T10:00:02Z',
      tool_calls: [{ tool_call_id: 'call_lookup_1', function_name: 'lookup_order', arguments: { id: '42' } }],
      observation: { results: [{ source_call_id: 'call_lookup_1', content: '{"status":"shipped"}' }] },
    },
    { step_id: 3, source: 'agent', message: 'Order 42 has shipped.', timestamp: '2026-11-30T10:00:04Z' },
  ],
};

const OLD_LABEL: EvalTrajectoryLabel = {
  annotation_id: '01J00000000000000000000001',
  trajectory_id: 'eval:r1:alpha:0',
  key: 'label/review',
  producer: { type: 'HUMAN', identifier: 'user:alice@example.com' },
  verdict: 'NEGATIVE',
  score: 0,
  comment: 'Initial read looked wrong',
  data: { role: 'ANNOTATOR', judge_visible: true },
  references: { run_id: 'r1', case_id: 'alpha' },
  create_time: '2026-11-30T10:05:00Z',
};

const ACTIVE_HUMAN_LABEL: EvalTrajectoryLabel = {
  annotation_id: '01J00000000000000000000002',
  trajectory_id: 'eval:r1:alpha:0',
  step_number: 2,
  action_id: 'call_lookup_1',
  key: 'metric/tool_trajectory',
  producer: { type: 'HUMAN', identifier: 'user:alice@example.com' },
  verdict: 'POSITIVE',
  score: 1,
  comment: 'Retry was benign; tool call succeeded.',
  tags: ['false_negative'],
  data: { role: 'ADJUDICATOR', judge_visible: false },
  references: { run_id: 'r1', case_id: 'alpha', supersedes: OLD_LABEL.annotation_id },
  create_time: '2026-11-30T10:10:00Z',
};

const EXTERNAL_LABEL: EvalTrajectoryLabel = {
  annotation_id: 'ext-analyzer-1',
  trajectory_id: 'eval:r1:alpha:0',
  key: 'aqua/retry_loop',
  producer: { type: 'EXTERNAL', identifier: 'aqua:1.2' },
  verdict: 'INFORMATIONAL',
  comment: 'External analyzer flagged a harmless retry.',
  references: { run_id: 'r1', case_id: 'alpha' },
  create_time: '2026-11-30T10:08:00Z',
};

function makeLabelsDoc(labels: EvalTrajectoryLabel[], notes: string[] = []): EvalLabelsListDoc {
  const superseded = new Set<string>();
  for (const l of labels) {
    if (l.references?.supersedes) superseded.add(l.references.supersedes);
  }
  const labelSources: Record<string, string[]> = {};
  for (const l of labels) {
    if (l.annotation_id === ACTIVE_HUMAN_LABEL.annotation_id) {
      labelSources[l.annotation_id] = [
        'local:artifacts/labels/human/alice@example.com.jsonl',
        'gs://demo-agents-cli/evals/hub_agent/labels/human/alice@example.com.jsonl',
      ];
    } else if (l.producer.type === 'EXTERNAL') {
      labelSources[l.annotation_id] = ['gs://demo-agents-cli/evals/hub_agent/labels/external/aqua.jsonl'];
    } else {
      labelSources[l.annotation_id] = ['local:artifacts/labels/human/alice@example.com.jsonl'];
    }
  }
  return {
    schema: 'eval-labels-list/v1',
    run_id: 'r1',
    labels,
    label_sources: labelSources,
    superseded_ids: [...superseded].sort(),
    total_count: labels.length,
    active_count: labels.filter((l) => !superseded.has(l.annotation_id)).length,
    sources: [...new Set(Object.values(labelSources).flat())].sort(),
    notes,
  };
}

let currentSearch = '';
const Probe: React.FC = () => {
  const { search } = useLocation();
  React.useEffect(() => {
    currentSearch = search;
  });
  return null;
};

function setupHub(initialLabels: EvalTrajectoryLabel[], over: Partial<HubClient> = {}) {
  const store = [...initialLabels];
  let nextSeq = 10;
  const listEvalLabels = vi.fn((_agent: string, _runId: string) => Promise.resolve(makeLabelsDoc(store)));
  const createEvalLabel = vi.fn((_agent: string, runId: string, input: EvalLabelInput): Promise<EvalAnnotateDoc> => {
    nextSeq += 1;
    const next: EvalTrajectoryLabel = {
      annotation_id: `01J000000000000000000000${String(nextSeq).padStart(2, '0')}`,
      trajectory_id: `eval:${runId}:${input.case_id}:${input.trial_index ?? 0}`,
      key: input.key ?? (input.metric ? `metric/${input.metric}` : 'label/review'),
      producer: { type: 'HUMAN', identifier: 'user:bob@example.com' },
      ...(input.verdict ? { verdict: input.verdict } : {}),
      ...(input.score !== undefined ? { score: input.score } : {}),
      ...(input.reason ? { comment: input.reason } : {}),
      ...(input.tags?.length ? { tags: [...input.tags] } : {}),
      ...(input.step_number !== undefined ? { step_number: input.step_number } : {}),
      ...(input.step_number_end !== undefined ? { step_number_end: input.step_number_end } : {}),
      ...(input.action_id ? { action_id: input.action_id } : {}),
      data: {
        role: input.role ?? 'ANNOTATOR',
        judge_visible: !input.blind,
        ...(input.child_trajectory_id ? { child_trajectory_id: input.child_trajectory_id } : {}),
      },
      references: {
        run_id: runId,
        case_id: input.case_id,
        ...(input.supersedes ? { supersedes: input.supersedes } : {}),
      },
      create_time: '2026-11-30T11:00:00Z',
    };
    store.push(next);
    return Promise.resolve({
      schema: 'eval-annotate/v1',
      run_id: runId,
      labels_file: 'artifacts/labels/human/bob@example.com.jsonl',
      label: next,
    });
  });

  testHubClient = createFakeHubClient({
    transport: 'http',
    listEvalRuns: () =>
      Promise.resolve({ schema: 'eval-runs-list/v1', agent: 'hub_agent', runs: [RUN], notes: [] } as unknown as EvalRunListDoc),
    getEvalRun: () =>
      Promise.resolve({ schema: 'eval-runs-show/v1', run: RUN, cases: CASES, notes: [] } as never),
    getEvalTrajectory: (_a, _r, trajectoryId) =>
      Promise.resolve({
        schema: 'eval-trajectory/v1',
        run_id: 'r1',
        trajectory_id: trajectoryId,
        format: 'atif',
        trajectory: ATIF,
        details: {},
        notes: [],
      } as unknown as EvalTrajectoryDoc),
    listEvalLabels,
    canCreateEvalLabel: () => true,
    createEvalLabel,
    ...over,
  } as Partial<HubClient>);
  return { listEvalLabels, createEvalLabel, store };
}

const EXP = 'r1';

function renderCase(search = `app=hub_agent&exp=${EXP}&base=${EXP}&case=alpha`) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <ThemeProvider>
      <PlatformQueryProvider client={testHubClient} queryClient={client}>
        <MemoryRouter initialEntries={['/elsewhere', agentUrl('/eval-runs', search)]} initialIndex={1}>
          <Probe />
          <EvalRunsView />
        </MemoryRouter>
      </PlatformQueryProvider>
    </ThemeProvider>,
  );
}

beforeEach(() => {
  mockViewport(1440);
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1440 });
  setAccHostOverride(null);
  currentSearch = '';
});

afterEach(() => {
  cleanup();
  testHubClient = undefined;
  restoreViewport();
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1024 });
  setAccHostOverride(null);
});

describe('eval trajectory labels on the case page', () => {
  it('renders active human and external labels with origin badges, revision history toggle, and step jump + badge in TrajectoryDetail', async () => {
    const { listEvalLabels } = setupHub([OLD_LABEL, ACTIVE_HUMAN_LABEL, EXTERNAL_LABEL]);
    renderCase();

    const section = await waitFor(() => {
      const el = document.getElementById('adk-eval-exp-case-labels-card');
      expect(el).toBeTruthy();
      return el!;
    });
    expect(screen.getByRole('heading', { name: 'Reviews & annotations' })).toBeTruthy();

    await waitFor(() => {
      expect(within(section).getByText('Retry was benign; tool call succeeded.')).toBeTruthy();
    });
    expect(listEvalLabels).toHaveBeenCalledWith('hub_agent', 'r1', { case: 'alpha', include_superseded: true }, expect.any(AbortSignal));

    // Active labels render reviewer, key, verdict, score, role, blind pill, origin badges, tags, and external badge.
    expect(within(section).getByText('alice@example.com')).toBeTruthy();
    expect(within(section).getByText('metric/tool_trajectory')).toBeTruthy();
    expect(within(section).getByText('Adjudicator')).toBeTruthy();
    expect(within(section).getByText('Blind')).toBeTruthy();
    expect(within(section).getByText('Local + remote')).toBeTruthy();
    expect(within(section).getByText('#false_negative')).toBeTruthy();
    expect(within(section).getByText('aqua:1.2')).toBeTruthy();
    expect(within(section).getByText('External')).toBeTruthy();
    expect(within(section).getByText('Remote')).toBeTruthy();

    // Automated judge criteria stay intact and separate from human labels.
    const criteria = document.getElementById('adk-eval-exp-case-criteria')!;
    expect(criteria.textContent).toContain('0.50');
    expect(criteria.textContent).not.toContain('alice@example.com');
    expect(
      criteria.querySelector(
        'button:not([data-sdk-part="popup-hovercard-trigger"]):not([id^="adk-eval-exp-case-explain-"])',
      ),
    ).toBeNull();

    // Superseded revision is hidden by default and revealed on toggle.
    expect(within(section).queryByText('Initial read looked wrong')).toBeNull();
    fireEvent.click(document.getElementById('adk-eval-exp-case-labels-toggle-history')!);
    expect(within(section).getByText('Initial read looked wrong')).toBeTruthy();
    expect(within(section).getByText('Superseded')).toBeTruthy();

    // Clicking the step/action jump chip opens step 2 in TrajectoryDetail and displays the active step badge.
    const jumpBtn = section.querySelector<HTMLButtonElement>('[data-jump-step="2"]')!;
    expect(jumpBtn.textContent).toContain('Step 2');
    expect(jumpBtn.textContent).toContain('call_lookup_1');
    fireEvent.click(jumpBtn);

    await waitFor(() => {
      expect(new URLSearchParams(currentSearch).get('step')).toBe('2');
      const badges = document.querySelector('[data-trace-badges]');
      expect(badges?.textContent).toContain('alice@example.com: metric/tool_trajectory');
    });

    // Clicking "Add label on this step" in TrajectoryDetail header opens the dialog pre-anchored to step 2.
    const annotateStepBtn = document.getElementById('adk-eval-exp-case-view-detail-annotate-step')!;
    fireEvent.click(annotateStepBtn);
    await screen.findByRole('dialog');
    expect(document.getElementById(`${ANNOTATE_LABEL_DIALOG_ID}-step-value`)?.textContent).toContain('Step 2');
  });

  it('keeps an empty labels section compact without wrapping the notice in a card', async () => {
    setupHub([]);
    renderCase();
    await waitFor(() => expect(document.getElementById('adk-eval-exp-case-labels-empty')).toBeTruthy());
    expect(document.getElementById('adk-eval-exp-case-labels-card')).toBeNull();
  });

  it('appends and revises human labels in local Builder mode without changing automated criteria, and resets state on cancel', async () => {
    const { createEvalLabel } = setupHub([ACTIVE_HUMAN_LABEL]);
    renderCase();

    await waitFor(() => expect(document.getElementById('adk-eval-exp-case-labels-add')).toBeTruthy());

    // Open, type a draft, cancel, and reopen to verify no stale state leaks.
    fireEvent.click(document.getElementById('adk-eval-exp-case-labels-add')!);
    let dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Reason'), { target: { value: 'Temporary draft' } });
    fireEvent.click(document.getElementById(`${ANNOTATE_LABEL_DIALOG_ID}-cancel`)!);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(createEvalLabel).not.toHaveBeenCalled();

    fireEvent.click(document.getElementById('adk-eval-exp-case-labels-add')!);
    dialog = await screen.findByRole('dialog');
    expect((within(dialog).getByLabelText('Reason') as HTMLTextAreaElement).value).toBe('');

    // Submit a new label with multi-line reason (normalized to single line) + tags + score.
    fireEvent.change(within(dialog).getByLabelText('Score (optional)'), { target: { value: '0.9' } });
    fireEvent.change(within(dialog).getByLabelText('Reason'), { target: { value: 'Looks good\nchecked output' } });
    fireEvent.change(within(dialog).getByLabelText('Tags (optional)'), { target: { value: 'verified, clear' } });
    fireEvent.click(document.getElementById(`${ANNOTATE_LABEL_DIALOG_ID}-submit`)!);

    await waitFor(() => expect(createEvalLabel).toHaveBeenCalledTimes(1));
    expect(createEvalLabel).toHaveBeenCalledWith(
      'hub_agent',
      'r1',
      expect.objectContaining({
        case_id: 'alpha',
        trial_index: 0,
        key: 'label/review',
        score: 0.9,
        reason: 'Looks good checked output',
        tags: ['verified', 'clear'],
      }),
    );

    // Automated judge score remains unchanged (0.50).
    expect(document.getElementById('adk-eval-exp-case-criteria')?.textContent).toContain('0.50');

    // Revising an existing active human label sends `supersedes`.
    const reviseBtn = await waitFor(() =>
      document.querySelector<HTMLButtonElement>(`[data-revise-label="${ACTIVE_HUMAN_LABEL.annotation_id}"]`)!,
    );
    fireEvent.click(reviseBtn);
    dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(ACTIVE_HUMAN_LABEL.annotation_id)).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText('Reason'), { target: { value: 'Updated adjudication note' } });
    fireEvent.click(document.getElementById(`${ANNOTATE_LABEL_DIALOG_ID}-submit`)!);

    await waitFor(() => expect(createEvalLabel).toHaveBeenCalledTimes(2));
    expect(createEvalLabel).toHaveBeenLastCalledWith(
      'hub_agent',
      'r1',
      expect.objectContaining({
        case_id: 'alpha',
        metric: 'tool_trajectory',
        supersedes: ACTIVE_HUMAN_LABEL.annotation_id,
        reason: 'Updated adjudication note',
        role: 'ADJUDICATOR',
        blind: true,
      }),
    );
  });

  it('hides automated scores in Blind review, persists across J case stepping, and records blind: true on submit', async () => {
    const { createEvalLabel } = setupHub([]);
    renderCase();

    await waitFor(() => expect(document.getElementById('adk-eval-exp-case-criteria')).toBeTruthy());
    expect(document.getElementById('adk-eval-exp-case-criteria')?.textContent).toContain('0.50');

    // Toggle Blind review on via the page More menu.
    fireEvent.click(document.getElementById('adk-eval-runs-more')!);
    const blindToggle = await waitFor(() => {
      const el = document.getElementById('adk-eval-exp-case-blind-toggle');
      expect(el).toBeTruthy();
      return el!;
    });
    fireEvent.click(blindToggle);
    await waitFor(() => {
      expect(document.getElementById('adk-eval-exp-case-criteria')).toBeNull();
      expect(document.getElementById('adk-eval-exp-case-blind-notice')).toBeTruthy();
      expect(new URLSearchParams(currentSearch).get('blind')).toBe('1');
    });

    // Opening Add label defaults blind review switch on and sends blind: true.
    fireEvent.click(document.getElementById('adk-eval-exp-case-labels-add')!);
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Reason'), { target: { value: 'Blind review judgment' } });
    fireEvent.click(document.getElementById(`${ANNOTATE_LABEL_DIALOG_ID}-submit`)!);
    await waitFor(() => expect(createEvalLabel).toHaveBeenCalledWith('hub_agent', 'r1', expect.objectContaining({ blind: true })));

    // Stepping to the next case with J keeps ?blind=1 active so automated scores stay hidden.
    fireEvent.keyDown(window, { key: 'j' });
    await waitFor(() => {
      const qs = new URLSearchParams(currentSearch);
      expect(qs.get('case')).toBe('beta');
      expect(qs.get('blind')).toBe('1');
      expect(document.getElementById('adk-eval-exp-case-criteria')).toBeNull();
    });

    // Clicking "Show automated scores" reveals Criteria again.
    fireEvent.click(document.getElementById('adk-eval-exp-case-blind-reveal')!);
    await waitFor(() => {
      expect(document.getElementById('adk-eval-exp-case-criteria')).toBeTruthy();
      expect(new URLSearchParams(currentSearch).get('blind')).toBeNull();
    });
  });

  it('shows a copyable agents-cli eval annotate CLI twin in Manager mode and on a remote team hub', async () => {
    const { createEvalLabel } = setupHub([ACTIVE_HUMAN_LABEL]);
    renderCase(`app=hub_agent&exp=${EXP}&base=${EXP}&case=alpha&mode=manager`);

    const cliBtn = await waitFor(() => {
      const el = document.getElementById('adk-eval-exp-case-labels-add');
      expect(el).toBeTruthy();
      return el!;
    });
    expect(cliBtn.textContent).toContain('CLI command');
    fireEvent.click(cliBtn);

    const dialog = await screen.findByRole('dialog');
    expect(document.getElementById(`${ANNOTATE_LABEL_DIALOG_ID}-submit`)).toBeNull();
    expect(document.getElementById(`${ANNOTATE_LABEL_DIALOG_ID}-copy`)).toBeTruthy();
    const initialCmd = document.getElementById(`${ANNOTATE_LABEL_DIALOG_ID}-command`)?.textContent ?? '';
    expect(initialCmd).toContain('agents-cli eval annotate r1 --agent hub_agent --case alpha --trial 0');
    expect(initialCmd).not.toContain('--verdict POSITIVE');
    expect(createEvalLabel).not.toHaveBeenCalled();

    // Entering an invalid score alongside valid fields keeps selected tags/reason in preview and shows an error on Copy.
    fireEvent.change(within(dialog).getByLabelText('Score (optional)'), { target: { value: 'not-a-number' } });
    fireEvent.change(within(dialog).getByLabelText('Tags (optional)'), { target: { value: 'retry_ok' } });
    fireEvent.change(within(dialog).getByLabelText('Reason'), { target: { value: 'Retry looked benign' } });
    const preview = document.getElementById(`${ANNOTATE_LABEL_DIALOG_ID}-command`)?.textContent ?? '';
    expect(preview).toContain('--tag retry_ok');
    expect(preview).toContain("--reason 'Retry looked benign'");
    expect(preview).not.toContain('--verdict POSITIVE');
    fireEvent.click(document.getElementById(`${ANNOTATE_LABEL_DIALOG_ID}-copy`)!);
    expect(document.getElementById(`${ANNOTATE_LABEL_DIALOG_ID}-error`)?.textContent).toContain('Score must be a valid number.');

    // Leading-hyphen tags are filtered from the CLI preview and rejected on Copy.
    fireEvent.change(within(dialog).getByLabelText('Score (optional)'), { target: { value: '' } });
    fireEvent.change(within(dialog).getByLabelText('Tags (optional)'), { target: { value: '-bad, good_tag' } });
    const tagPreview = document.getElementById(`${ANNOTATE_LABEL_DIALOG_ID}-command`)?.textContent ?? '';
    expect(tagPreview).toContain('--tag good_tag');
    expect(tagPreview).not.toContain('--tag -bad');
    fireEvent.click(document.getElementById(`${ANNOTATE_LABEL_DIALOG_ID}-copy`)!);
    expect(document.getElementById(`${ANNOTATE_LABEL_DIALOG_ID}-error`)?.textContent).toContain(
      'Tags can’t start with a hyphen (-)',
    );

    // Remote hub in Builder mode also shows the read-only CLI command twin.
    cleanup();
    setAccHostOverride('remote');
    renderCase(`app=hub_agent&exp=${EXP}&base=${EXP}&case=alpha`);
    const remoteBtn = await waitFor(() => {
      const el = document.getElementById('adk-eval-exp-case-labels-add');
      expect(el).toBeTruthy();
      return el!;
    });
    expect(remoteBtn.textContent).toContain('CLI command');
    fireEvent.click(remoteBtn);
    const remoteDialog = await screen.findByRole('dialog');
    expect(within(remoteDialog).getByText(/Adding labels is read-only here/)).toBeTruthy();
    expect(document.getElementById(`${ANNOTATE_LABEL_DIALOG_ID}-copy`)).toBeTruthy();
  });

  it('bounds stepLabelBadges by rendered steps, preserves sample_index on non-canonical IDs, and includes --trial 0', () => {
    const parsed = analyze(ATIF as unknown as AtifRaw);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const hugeRangeLabel: EvalTrajectoryLabel = {
      ...ACTIVE_HUMAN_LABEL,
      annotation_id: '01J00000000000000000000099',
      step_number: 2,
      step_number_end: 1_000_000_000,
    };
    const badges = stepLabelBadges([hugeRangeLabel], new Set(), parsed.model);
    // Steps 2 (index 1) and 3 (index 2) get the badge without looping 1e9 times.
    expect(Object.keys(badges).map(Number).sort()).toEqual([1, 2]);

    // 0-indexed ATIF steps normalize step_id 0 to 1-based ordinal 1 to match backend/CLI step anchors.
    const zeroBasedAtif = {
      ...ATIF,
      steps: [{ step_id: 0, source: 'user', message: 'Start', timestamp: '2026-11-30T10:00:00Z' }],
    };
    const zeroParsed = analyze(zeroBasedAtif as unknown as AtifRaw);
    expect(zeroParsed.ok).toBe(true);
    if (zeroParsed.ok) {
      const stepOneLabel: EvalTrajectoryLabel = { ...ACTIVE_HUMAN_LABEL, step_number: 1 };
      expect(Object.keys(stepLabelBadges([stepOneLabel], new Set(), zeroParsed.model)).map(Number)).toEqual([0]);
    }

    const nonCanonical = {
      trial: 'harbor:job:case-123',
      case: 'case-123',
      dataset: 'bench',
      candidate: { fingerprint: 'aaa', harness: 'adk', model: 'gemini' },
      rewards: null,
      exception: null,
      excluded: null,
      started_at: '2026-11-30T10:00:00Z',
      trajectory_id: 'harbor:job:case-123',
    } as TrialRecord;
    expect(trialIndexOf(nonCanonical, 1)).toBe(1);
    expect(trialIndexOf({ ...nonCanonical, sample_index: 2 }, 0)).toBe(2);
    expect(trialIndexOf({ ...nonCanonical, trajectory_id: 'eval:r1:case-123:3' }, 0)).toBe(3);

    expect(
      annotateLabelCliCommand({
        agent: 'hub_agent',
        runId: 'r1',
        case_id: 'alpha',
        trial_index: 0,
        verdict: 'NEGATIVE',
      }),
    ).toBe('agents-cli eval annotate r1 --agent hub_agent --case alpha --trial 0 --verdict NEGATIVE');
  });

  it('scopes child_trajectory_id labels out of root step badges, renders non-interactive child anchor, and preserves child_trajectory_id on revise', async () => {
    const childLabel: EvalTrajectoryLabel = {
      ...ACTIVE_HUMAN_LABEL,
      annotation_id: '01J00000000000000000000077',
      step_number: 2,
      action_id: 'call_sub_1',
      comment: 'Sub-agent missed constraint',
      data: { role: 'ANNOTATOR', judge_visible: true, child_trajectory_id: 'sub-traj-1' },
      references: { run_id: 'r1', case_id: 'alpha' },
    };

    const parsed = analyze(ATIF as unknown as AtifRaw);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(stepLabelBadges([childLabel], new Set(), parsed.model)).toEqual({});
      const childOpenModel = {
        ...parsed.model,
        bundle: {
          current: 'sub-traj-1',
          trajectories: [],
          children: new Map(),
          totals: { tokens: 0, cost: 0 },
          parent: { trajectoryId: 'eval:r1:alpha:0', actionId: 'call_lookup_1', agentName: 'hub_agent' },
        },
      };
      expect(Object.keys(stepLabelBadges([childLabel], new Set(), childOpenModel)).map(Number)).toEqual([1]);
    }

    const { createEvalLabel } = setupHub([childLabel]);
    renderCase();

    const section = await waitFor(() => {
      const el = document.getElementById('adk-eval-exp-case-labels-card');
      expect(el).toBeTruthy();
      return el!;
    });
    await waitFor(() => expect(within(section).getByText('Sub-agent missed constraint')).toBeTruthy());

    // Child-trajectory label renders non-interactive child context text and no root jump button.
    const childAnchor = section.querySelector<HTMLElement>('[data-child-trajectory="sub-traj-1"]');
    expect(childAnchor?.tagName).toBe('SPAN');
    expect(childAnchor?.textContent).toContain('Child sub-traj-1');
    expect(childAnchor?.textContent).toContain('Step 2');
    expect(section.querySelector('[data-jump-step]')).toBeNull();

    // Revising the child-trajectory label does not leak root step labels and preserves child_trajectory_id on submit.
    fireEvent.click(document.querySelector<HTMLButtonElement>(`[data-revise-label="${childLabel.annotation_id}"]`)!);
    const dialog = await screen.findByRole('dialog');
    expect(document.getElementById(`${ANNOTATE_LABEL_DIALOG_ID}-step-value`)?.textContent).not.toContain('lookup_order');
    fireEvent.change(within(dialog).getByLabelText('Reason'), { target: { value: 'Confirmed sub-agent issue' } });
    fireEvent.click(document.getElementById(`${ANNOTATE_LABEL_DIALOG_ID}-submit`)!);
    await waitFor(() => expect(createEvalLabel).toHaveBeenCalledTimes(1));
    expect(createEvalLabel).toHaveBeenCalledWith(
      'hub_agent',
      'r1',
      expect.objectContaining({
        supersedes: childLabel.annotation_id,
        child_trajectory_id: 'sub-traj-1',
        reason: 'Confirmed sub-agent issue',
      }),
    );

    // In Manager read-only mode, revising the child-trajectory label preserves --child-trajectory even under validation error.
    cleanup();
    setupHub([childLabel]);
    renderCase(`app=hub_agent&exp=${EXP}&base=${EXP}&case=alpha&mode=manager`);
    const reviseBtn = await waitFor(() => {
      const el = document.querySelector<HTMLButtonElement>(`[data-revise-label="${childLabel.annotation_id}"]`);
      expect(el).toBeTruthy();
      return el!;
    });
    fireEvent.click(reviseBtn);
    const roDialog = await screen.findByRole('dialog');
    fireEvent.change(within(roDialog).getByLabelText('Score (optional)'), { target: { value: 'bad' } });
    expect(document.getElementById(`${ANNOTATE_LABEL_DIALOG_ID}-command`)?.textContent).toContain(
      '--child-trajectory sub-traj-1',
    );

    // Step-less action-anchored label displays its action anchor and keeps the Tool call field visible on revise.
    cleanup();
    const steplessActionLabel: EvalTrajectoryLabel = {
      ...ACTIVE_HUMAN_LABEL,
      annotation_id: '01J00000000000000000000088',
      step_number: undefined,
      action_id: 'call_lookup_1',
      comment: 'Action-only anchor',
      data: { role: 'ANNOTATOR', judge_visible: true },
      references: { run_id: 'r1', case_id: 'alpha' },
    };
    const { createEvalLabel: createStepless } = setupHub([steplessActionLabel]);
    renderCase();
    const steplessSection = await waitFor(() => {
      const el = document.getElementById('adk-eval-exp-case-labels-card');
      expect(el).toBeTruthy();
      return el!;
    });
    await waitFor(() => expect(within(steplessSection).getByText('Action-only anchor')).toBeTruthy());
    expect(steplessSection.querySelector('[data-action-anchor="call_lookup_1"]')?.textContent).toBe('call_lookup_1');
    fireEvent.click(document.querySelector<HTMLButtonElement>(`[data-revise-label="${steplessActionLabel.annotation_id}"]`)!);
    const steplessDialog = await screen.findByRole('dialog');
    expect(document.getElementById(`${ANNOTATE_LABEL_DIALOG_ID}-action-value`)?.textContent).toContain('call_lookup_1');
    fireEvent.change(within(steplessDialog).getByLabelText('Reason'), { target: { value: 'Updated action note' } });
    fireEvent.click(document.getElementById(`${ANNOTATE_LABEL_DIALOG_ID}-submit`)!);
    await waitFor(() => expect(createStepless).toHaveBeenCalledTimes(1));
    expect(createStepless).toHaveBeenCalledWith(
      'hub_agent',
      'r1',
      expect.objectContaining({
        supersedes: steplessActionLabel.annotation_id,
        action_id: 'call_lookup_1',
      }),
    );

    // Trajectory section renders above Reviews & annotations on the case page.
    const trajView = document.getElementById('adk-eval-exp-case-trajectory')!;
    const labelsTitle = document.getElementById('adk-eval-exp-case-labels-title')!;
    expect(trajView.compareDocumentPosition(labelsTitle) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

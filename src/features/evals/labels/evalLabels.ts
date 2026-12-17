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

// Helpers and query hook for reading and appending human and external trajectory labels on eval runs.
import { useQuery } from '@tanstack/react-query';
import {
  hubKeys,
  staleFor,
  type EvalLabelInput,
  type EvalLabelRole,
  type EvalLabelsListDoc,
  type EvalLabelVerdict,
  type EvalTrajectoryLabel,
} from '../../../hub/index.ts';
import { agentId } from '../../../platform/core/runtimeScope.ts';
import { useHubClient } from '../../../platform/query/index.ts';
import type { TrialRecord } from '../../../platform/evals/evalRunModel.ts';
import type { AtifModel } from '../../../platform/traces/atifModel.ts';
import type { Badge } from '../../../platform/traces/contract.ts';
import { fill } from '../../../platform/shared/evalFormat.ts';
import {
  ADK_EXP_LABEL_CLI,
  ADK_EXP_LABELS_ORIGIN_BOTH,
  ADK_EXP_LABELS_ORIGIN_LOCAL,
  ADK_EXP_LABELS_ORIGIN_REMOTE,
  ADK_EXP_LABELS_STEP_ACTION,
  ADK_EXP_LABELS_STEP_RANGE,
  ADK_EXP_LABELS_STEP_SINGLE,
  ADK_EXP_LABELS_VERDICT_INFO,
  ADK_EXP_LABELS_VERDICT_NEGATIVE,
  ADK_EXP_LABELS_VERDICT_NONE,
  ADK_EXP_LABELS_VERDICT_POSITIVE,
  ADK_EXP_LABELS_VERDICT_REVIEW,
} from '../../../copy/eval.ts';

export const evalLabelsKey = (agent: string, runId: string, caseId?: string | null) =>
  hubKeys.evalLabels(agent, runId, caseId);

const EMPTY_LABELS_DOC = (runId: string): EvalLabelsListDoc => ({
  schema: 'eval-labels-list/v1',
  run_id: runId,
  labels: [],
  label_sources: {},
  superseded_ids: [],
  total_count: 0,
  active_count: 0,
  sources: [],
  notes: [],
});

/** Read all active and superseded trajectory labels for one eval run case via Hub route 11f. */
export function useEvalLabels(app: string, runId: string, caseId: string | null, enabled = true) {
  const agent = agentId(app);
  const hub = useHubClient();
  return useQuery<EvalLabelsListDoc>({
    queryKey: evalLabelsKey(agent, runId, caseId),
    queryFn: ({ signal }) => {
      if (!hub.listEvalLabels) return Promise.resolve(EMPTY_LABELS_DOC(runId));
      return hub.listEvalLabels(agent, runId, { ...(caseId ? { case: caseId } : {}), include_superseded: true }, signal);
    },
    enabled: Boolean(enabled && agent && runId && caseId),
    staleTime: staleFor('detail'),
    retry: false,
  });
}

/** 0-based trial index from `sample_index`, a canonical Run Bundle trajectory_id (`eval:<run>:<case>:<idx>`), or fallback. */
export function trialIndexOf(trial: TrialRecord, fallback = 0): number {
  if (typeof trial.sample_index === 'number' && Number.isInteger(trial.sample_index) && trial.sample_index >= 0) {
    return trial.sample_index;
  }
  const canonical = /^eval:.+:(\d+)$/.exec(trial.trajectory_id);
  if (canonical) return Number(canonical[1]);
  return fallback;
}

/** Whether `label` belongs to the given trial in `runId` / `caseId`. */
export function labelMatchesTrial(
  label: EvalTrajectoryLabel,
  runId: string,
  caseId: string,
  trial: TrialRecord,
  trialIndex: number,
): boolean {
  const canonicalId = `eval:${runId}:${caseId}:${trialIndex}`;
  return label.trajectory_id === trial.trajectory_id || label.trajectory_id === canonicalId;
}

export type LabelOrigin = 'local' | 'remote' | 'both' | null;

/** Classify a label's provenance from `label_sources[annotation_id]`. */
export function originOfLabel(sources: readonly string[] | undefined): LabelOrigin {
  if (!sources || sources.length === 0) return null;
  let hasLocal = false;
  let hasRemote = false;
  for (const src of sources) {
    if (src.startsWith('local:')) hasLocal = true;
    else if (src.startsWith('gs://')) hasRemote = true;
  }
  if (hasLocal && hasRemote) return 'both';
  if (hasLocal) return 'local';
  if (hasRemote) return 'remote';
  return null;
}

export function originText(origin: LabelOrigin): string | null {
  if (origin === 'local') return ADK_EXP_LABELS_ORIGIN_LOCAL;
  if (origin === 'remote') return ADK_EXP_LABELS_ORIGIN_REMOTE;
  if (origin === 'both') return ADK_EXP_LABELS_ORIGIN_BOTH;
  return null;
}

/** Strip the `user:` prefix on human producer identifiers for display. */
export function formatProducer(identifier: string): string {
  return identifier.startsWith('user:') ? identifier.slice(5) : identifier;
}

/** Compact prefix of a 26-char ULID for inline display (`supersedes` / revision pills). */
export function shortAnnotationId(id: string): string {
  return id.length > 10 ? id.slice(0, 10) : id;
}

/** Collapse multi-line reason text into the single-line free text accepted by the Hub runner and CLI. */
export function normalizeReason(raw: string): string {
  return raw.replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
}

/** Parse comma-separated tag input into unique non-empty tag strings. */
export function parseTagsInput(raw: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const part of raw.split(',')) {
    const tag = part.trim();
    if (!tag || seen.has(tag)) continue;
    seen.add(tag);
    out.push(tag);
  }
  return out;
}

export const VERDICT_LABEL: Record<EvalLabelVerdict, string> = {
  POSITIVE: ADK_EXP_LABELS_VERDICT_POSITIVE,
  NEGATIVE: ADK_EXP_LABELS_VERDICT_NEGATIVE,
  INFORMATIONAL: ADK_EXP_LABELS_VERDICT_INFO,
  NEEDS_REVIEW: ADK_EXP_LABELS_VERDICT_REVIEW,
};

export function verdictLabelOf(verdict: EvalLabelVerdict | undefined): string {
  return verdict ? VERDICT_LABEL[verdict] : ADK_EXP_LABELS_VERDICT_NONE;
}

export function verdictToneOf(verdict: EvalLabelVerdict | undefined): NonNullable<Badge['tone']> {
  if (verdict === 'POSITIVE') return 'good';
  if (verdict === 'NEGATIVE') return 'bad';
  return 'neutral';
}

/** Human-readable step/action anchor text, or null when the label covers the whole trajectory. */
export function anchorTextOf(label: Pick<EvalTrajectoryLabel, 'step_number' | 'step_number_end' | 'action_id'>): string | null {
  if (typeof label.step_number !== 'number') return label.action_id ?? null;
  const stepPart =
    typeof label.step_number_end === 'number' && label.step_number_end > label.step_number
      ? fill(ADK_EXP_LABELS_STEP_RANGE, { start: String(label.step_number), end: String(label.step_number_end) })
      : fill(ADK_EXP_LABELS_STEP_SINGLE, { step: String(label.step_number) });
  if (label.action_id) {
    return fill(ADK_EXP_LABELS_STEP_ACTION, { step: stepPart, action: label.action_id });
  }
  return stepPart;
}

/** Normalize an ATIF step's `id` to the 1-based ordinal accepted by `eval annotate` and Hub route 11f. */
export function stepOrdinalOf(step: { id: number; i: number }): number {
  return step.id >= 1 ? step.id : step.i + 1;
}

/** Project active step-anchored labels onto 0-based `AtifStep.i` indices for `TrajectoryDetail` badges. */
export function stepLabelBadges(
  labels: readonly EvalTrajectoryLabel[],
  supersededIds: ReadonlySet<string>,
  model: AtifModel | null | undefined,
): Record<number, Badge[]> {
  if (!model || !labels.length) return {};
  const currentChild = model.bundle?.parent ? model.bundle.current : undefined;
  const out: Record<number, Badge[]> = {};
  for (const row of labels) {
    if (supersededIds.has(row.annotation_id) || typeof row.step_number !== 'number') continue;
    if ((row.data?.child_trajectory_id || undefined) !== currentChild) continue;
    const start = row.step_number;
    const end = typeof row.step_number_end === 'number' && row.step_number_end >= start ? row.step_number_end : start;
    const verdictWord = row.verdict ? VERDICT_LABEL[row.verdict] : null;
    const scorePart = typeof row.score === 'number' ? String(row.score) : null;
    const summary = [row.key, verdictWord, scorePart].filter(Boolean).join(', ');
    const badge: Badge = {
      label: `${formatProducer(row.producer.identifier)}: ${summary}`,
      tone: verdictToneOf(row.verdict),
    };
    for (const step of model.steps) {
      const stepNum = stepOrdinalOf(step);
      if (stepNum < start || stepNum > end) continue;
      (out[step.i] ??= []).push(badge);
    }
  }
  return out;
}

const shellArg = (value: string): string =>
  /^[a-zA-Z0-9._/:=-]+$/.test(value) ? value : `'${value.replace(/'/g, `'\\''`)}'`;

export interface AnnotateCliCommandInput extends EvalLabelInput {
  agent?: string;
  runId: string;
}

/** Copyable CLI twin for `AnnotateLabelDialog` in read-only, Manager, or remote hub modes. */
export function annotateLabelCliCommand(input: AnnotateCliCommandInput): string {
  const parts = [ADK_EXP_LABEL_CLI, shellArg(input.runId)];
  if (input.agent) parts.push('--agent', shellArg(input.agent));
  parts.push('--case', shellArg(input.case_id));
  if (input.trial_index !== undefined) parts.push('--trial', String(input.trial_index));
  if (input.metric) parts.push('--metric', shellArg(input.metric));
  else if (input.key && input.key !== 'label/review') parts.push('--key', shellArg(input.key));
  if (input.verdict) parts.push('--verdict', input.verdict);
  if (input.score !== undefined) {
    if (input.score < 0) parts.push(`--score=${input.score}`);
    else parts.push('--score', String(input.score));
  }
  if (input.reason) {
    const clean = normalizeReason(input.reason);
    if (clean) parts.push('--reason', shellArg(clean));
  }
  for (const tag of input.tags ?? []) {
    if (tag.trim()) parts.push('--tag', shellArg(tag.trim()));
  }
  if (input.step_number !== undefined) parts.push('--step', String(input.step_number));
  if (input.step_number_end !== undefined) parts.push('--step-end', String(input.step_number_end));
  if (input.action_id) parts.push('--action', shellArg(input.action_id));
  if (input.child_trajectory_id) parts.push('--child-trajectory', shellArg(input.child_trajectory_id));
  if (input.supersedes) parts.push('--supersedes', shellArg(input.supersedes));
  if (input.reviewer) parts.push('--reviewer', shellArg(input.reviewer));
  if (input.role && input.role !== 'ANNOTATOR') parts.push('--role', input.role as EvalLabelRole);
  if (input.blind) parts.push('--blind');
  if (input.no_publish) parts.push('--no-publish');
  return parts.join(' ');
}

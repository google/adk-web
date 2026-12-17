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

// Append or supersede a human trajectory label via Hub route 11f (`agents-cli eval annotate`).
// Writable local Builder mode posts directly and invalidates the labels query; read-only, Manager, or remote hub
// modes show the live copyable `agents-cli eval annotate` CLI command twin.
import React, { useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../ui/foundation/Button.tsx';
import { Icon } from '../../../styles/Icons.tsx';
import { CODE_FONT_FAMILY } from '../../../ui/code/codeFont.ts';
import { useCommandCopy } from '../../../ui/shared/calm/CommandButton.tsx';
import {
  ADK_ROW_SPAN,
  ADK_TONAL_ON_DIALOG,
  Fact,
  FieldRow,
  FormDialog,
  FormSelectField,
  FormTextField,
  Rows,
  SwitchRow,
  TextArea,
  type FieldOption,
} from '../../../platform/shared/fields.tsx';
import type {
  EvalAnnotateDoc,
  EvalLabelInput,
  EvalLabelRole,
  EvalLabelVerdict,
  EvalTrajectoryLabel,
} from '../../../hub/index.ts';
import { agentId } from '../../../platform/core/runtimeScope.ts';
import { useHubClient } from '../../../platform/query/index.ts';
import { beginLocalWrite, invalidateDomains } from '../../../platform/query/domainInvalidation.ts';
import { useParams } from '../../../platform/core/state.ts';
import { useCapabilities } from '../../../platform/shared/capabilitiesStore.ts';
import { fill } from '../../../platform/shared/evalFormat.ts';
import type { AtifModel, AtifStep } from '../../../platform/traces/atifModel.ts';
import { toast } from '../../../sdk/patterns/toast/toastStore.ts';
import {
  annotateLabelCliCommand,
  normalizeReason,
  parseTagsInput,
  shortAnnotationId,
  stepOrdinalOf,
} from './evalLabels.ts';
import {
  ADK_EXP_LABEL_ANCHOR_ACTION,
  ADK_EXP_LABEL_ANCHOR_ACTION_NONE,
  ADK_EXP_LABEL_ANCHOR_STEP,
  ADK_EXP_LABEL_ANCHOR_STEP_END,
  ADK_EXP_LABEL_ANCHOR_STEP_OPT,
  ADK_EXP_LABEL_ANCHOR_WHOLE,
  ADK_EXP_LABEL_BLIND_SWITCH,
  ADK_EXP_LABEL_DIALOG_LEAD,
  ADK_EXP_LABEL_DIALOG_REVISE_LEAD,
  ADK_EXP_LABEL_DIALOG_REVISE_TITLE,
  ADK_EXP_LABEL_DIALOG_TITLE,
  ADK_EXP_LABEL_ERROR_EMPTY,
  ADK_EXP_LABEL_ERROR_KEY,
  ADK_EXP_LABEL_ERROR_REASON_DASH,
  ADK_EXP_LABEL_ERROR_SCORE,
  ADK_EXP_LABEL_ERROR_STEP_END,
  ADK_EXP_LABEL_ERROR_TAG_DASH,
  ADK_EXP_LABEL_ERROR_TAG_LENGTH,
  ADK_EXP_LABEL_ERROR_TAGS_LIMIT,
  ADK_EXP_LABEL_FAILED,
  ADK_EXP_LABEL_KEY_CUSTOM,
  ADK_EXP_LABEL_KEY_CUSTOM_OPT,
  ADK_EXP_LABEL_KEY_CUSTOM_PLACEHOLDER,
  ADK_EXP_LABEL_KEY_METRIC,
  ADK_EXP_LABEL_KEY_PRESET,
  ADK_EXP_LABEL_KEY_REVIEW,
  ADK_EXP_LABEL_READONLY,
  ADK_EXP_LABEL_REASON,
  ADK_EXP_LABEL_REASON_PLACEHOLDER,
  ADK_EXP_LABEL_REVISED_TOAST,
  ADK_EXP_LABEL_ROLE,
  ADK_EXP_LABEL_SAVED_TOAST,
  ADK_EXP_LABEL_SAVING,
  ADK_EXP_LABEL_SCORE,
  ADK_EXP_LABEL_SCORE_PLACEHOLDER,
  ADK_EXP_LABEL_SUBMIT,
  ADK_EXP_LABEL_SUPERSEDES_FACT,
  ADK_EXP_LABEL_TAGS,
  ADK_EXP_LABEL_TAGS_PLACEHOLDER,
  ADK_EXP_LABEL_TARGET,
  ADK_EXP_LABEL_TARGET_VALUE,
  ADK_EXP_LABEL_VERDICT,
  ADK_EXP_LABELS_ROLE_ADJUDICATOR,
  ADK_EXP_LABELS_ROLE_ANNOTATOR,
  ADK_EXP_LABELS_VERDICT_INFO,
  ADK_EXP_LABELS_VERDICT_NEGATIVE,
  ADK_EXP_LABELS_VERDICT_NONE,
  ADK_EXP_LABELS_VERDICT_POSITIVE,
  ADK_EXP_LABELS_VERDICT_REVIEW,
  ADK_EXP_SAVE_COMMAND,
  ADK_EXP_SAVE_COPIED,
  ADK_EXP_SAVE_COPY,
  BUTTON_CANCEL,
} from '../../../copy.ts';

export const ANNOTATE_LABEL_DIALOG_ID = 'adk-eval-annotate-label';

const KEY_REVIEW = 'label/review';
const KEY_CUSTOM = '__custom__';
const ANCHOR_WHOLE = '__whole__';
const ANCHOR_SAME = '__same__';
const ACTION_NONE = '__none__';
const LABEL_KEY_RE = /^(metric|label|expected)\/[a-zA-Z0-9][a-zA-Z0-9._/-]{0,127}$/;
const MAX_LABEL_TAGS = 50;
const MAX_TAG_LENGTH = 128;
const isValidLabelKey = (value: string): boolean =>
  LABEL_KEY_RE.test(value) && !value.split('/').includes('..');

const VERDICT_OPTIONS: FieldOption[] = [
  { value: '', label: ADK_EXP_LABELS_VERDICT_NONE },
  { value: 'POSITIVE', label: ADK_EXP_LABELS_VERDICT_POSITIVE },
  { value: 'NEGATIVE', label: ADK_EXP_LABELS_VERDICT_NEGATIVE },
  { value: 'INFORMATIONAL', label: ADK_EXP_LABELS_VERDICT_INFO },
  { value: 'NEEDS_REVIEW', label: ADK_EXP_LABELS_VERDICT_REVIEW },
];

const ROLE_OPTIONS: FieldOption[] = [
  { value: 'ANNOTATOR', label: ADK_EXP_LABELS_ROLE_ANNOTATOR },
  { value: 'ADJUDICATOR', label: ADK_EXP_LABELS_ROLE_ADJUDICATOR },
];

function stepSummary(step: AtifStep): string {
  if (step.calls.length > 0) return step.calls.map((c) => c.name).join(', ');
  const firstLine = step.message.trim().split(/\r?\n/, 1)[0] ?? '';
  if (firstLine) return firstLine.length > 48 ? `${firstLine.slice(0, 48)}…` : firstLine;
  return step.kind;
}

function initialKeyState(
  superseding: EvalTrajectoryLabel | null | undefined,
  metrics: readonly string[],
): { preset: string; custom: string } {
  const existing = superseding?.key;
  if (!existing || existing === KEY_REVIEW) return { preset: KEY_REVIEW, custom: '' };
  if (existing.startsWith('metric/')) {
    const metricName = existing.slice('metric/'.length);
    if (metrics.includes(metricName)) return { preset: existing, custom: '' };
  }
  return { preset: KEY_CUSTOM, custom: existing };
}

export interface AnnotateLabelDialogProps {
  app: string;
  runId: string;
  caseId: string;
  trialIndex: number;
  metrics: readonly string[];
  model?: AtifModel | null;
  childTrajectoryId?: string | null;
  initialStep?: number | null;
  initialActionId?: string | null;
  defaultBlind?: boolean;
  superseding?: EvalTrajectoryLabel | null;
  onClose: () => void;
  onSaved?: (doc: EvalAnnotateDoc) => void;
}

export const AnnotateLabelDialog: React.FC<AnnotateLabelDialogProps> = ({
  app,
  runId,
  caseId,
  trialIndex,
  metrics,
  model,
  childTrajectoryId: propChildTrajectoryId,
  initialStep,
  initialActionId,
  defaultBlind = false,
  superseding,
  onClose,
  onSaved,
}) => {
  const client = useQueryClient();
  const { params } = useParams();
  const caps = useCapabilities({ params });
  const agent = agentId(app);
  const hub = useHubClient();
  const transportSupportsWrite =
    typeof hub.createEvalLabel === 'function' && (hub.canCreateEvalLabel ? hub.canCreateEvalLabel(agent) : true);
  const canWrite = caps.canWrite && transportSupportsWrite;

  const initKey = initialKeyState(superseding, metrics);
  const initStepNum = superseding?.step_number ?? initialStep ?? null;
  const initStepEndNum =
    superseding?.step_number_end && initStepNum && superseding.step_number_end > initStepNum
      ? superseding.step_number_end
      : null;
  const initAction = superseding?.action_id ?? initialActionId ?? null;

  const [keyPreset, setKeyPreset] = useState<string>(initKey.preset);
  const [customKey, setCustomKey] = useState<string>(initKey.custom);
  const [verdict, setVerdict] = useState<string>(superseding?.verdict ?? '');
  const [scoreText, setScoreText] = useState<string>(typeof superseding?.score === 'number' ? String(superseding.score) : '');
  const [reason, setReason] = useState<string>(superseding?.comment ?? '');
  const [tagsText, setTagsText] = useState<string>(superseding?.tags?.join(', ') ?? '');
  const [stepPick, setStepPick] = useState<string>(initStepNum !== null ? String(initStepNum) : ANCHOR_WHOLE);
  const [stepEndPick, setStepEndPick] = useState<string>(initStepEndNum !== null ? String(initStepEndNum) : ANCHOR_SAME);
  const [actionPick, setActionPick] = useState<string>(initAction ?? ACTION_NONE);
  const [role, setRole] = useState<EvalLabelRole>(superseding?.data?.role ?? 'ANNOTATOR');
  const [blind, setBlind] = useState<boolean>(
    superseding ? superseding.data?.judge_visible === false : Boolean(defaultBlind),
  );
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const submittingRef = useRef(false);

  const keyOptions = useMemo<FieldOption[]>(() => {
    const opts: FieldOption[] = [{ value: KEY_REVIEW, label: ADK_EXP_LABEL_KEY_REVIEW }];
    for (const metricName of metrics) {
      opts.push({ value: `metric/${metricName}`, label: fill(ADK_EXP_LABEL_KEY_METRIC, { name: metricName }) });
    }
    opts.push({ value: KEY_CUSTOM, label: ADK_EXP_LABEL_KEY_CUSTOM_OPT });
    return opts;
  }, [metrics]);

  const childTrajectoryId = superseding?.data?.child_trajectory_id ?? (propChildTrajectoryId || undefined);
  const anchorModel: AtifModel | null = !childTrajectoryId
    ? (model ?? null)
    : model?.bundle?.current === childTrajectoryId
      ? model
      : null;

  const stepOptions = useMemo<FieldOption[]>(() => {
    const opts: FieldOption[] = [{ value: ANCHOR_WHOLE, label: ADK_EXP_LABEL_ANCHOR_WHOLE }];
    const seen = new Set<number>();
    for (const step of anchorModel?.steps ?? []) {
      const stepNum = stepOrdinalOf(step);
      if (seen.has(stepNum)) continue;
      seen.add(stepNum);
      opts.push({
        value: String(stepNum),
        label: fill(ADK_EXP_LABEL_ANCHOR_STEP_OPT, { step: String(stepNum), label: stepSummary(step) }),
      });
    }
    if (initStepNum !== null && !seen.has(initStepNum)) {
      opts.push({ value: String(initStepNum), label: fill(ADK_EXP_LABEL_ANCHOR_STEP_OPT, { step: String(initStepNum), label: '' }).replace(/:\s*$/, '') });
    }
    return opts;
  }, [anchorModel, initStepNum]);

  const selectedStepNumber = stepPick === ANCHOR_WHOLE ? undefined : Number(stepPick);
  const selectedStep = useMemo(
    () => (selectedStepNumber !== undefined ? anchorModel?.steps.find((s) => stepOrdinalOf(s) === selectedStepNumber) ?? null : null),
    [anchorModel, selectedStepNumber],
  );

  const stepEndOptions = useMemo<FieldOption[]>(() => {
    if (selectedStepNumber === undefined) return [];
    const opts: FieldOption[] = [{ value: ANCHOR_SAME, label: `Step ${selectedStepNumber}` }];
    const seen = new Set<number>([selectedStepNumber]);
    for (const step of anchorModel?.steps ?? []) {
      const stepNum = stepOrdinalOf(step);
      if (stepNum <= selectedStepNumber || seen.has(stepNum)) continue;
      seen.add(stepNum);
      opts.push({
        value: String(stepNum),
        label: fill(ADK_EXP_LABEL_ANCHOR_STEP_OPT, { step: String(stepNum), label: stepSummary(step) }),
      });
    }
    if (initStepEndNum !== null && initStepEndNum > selectedStepNumber && !seen.has(initStepEndNum)) {
      opts.push({ value: String(initStepEndNum), label: `Step ${initStepEndNum}` });
    }
    return opts;
  }, [anchorModel, selectedStepNumber, initStepEndNum]);

  const actionOptions = useMemo<FieldOption[]>(() => {
    if (selectedStepNumber === undefined && actionPick === ACTION_NONE) return [];
    const opts: FieldOption[] = [{ value: ACTION_NONE, label: ADK_EXP_LABEL_ANCHOR_ACTION_NONE }];
    const seen = new Set<string>();
    for (const call of selectedStep?.calls ?? []) {
      if (seen.has(call.id)) continue;
      seen.add(call.id);
      opts.push({ value: call.id, label: `${call.name} (${call.id})` });
    }
    if (actionPick !== ACTION_NONE && !seen.has(actionPick)) {
      opts.push({ value: actionPick, label: actionPick });
    }
    return opts;
  }, [selectedStep, selectedStepNumber, actionPick]);

  const buildPayload = (): { input?: EvalLabelInput; validationError?: string } => {
    let metric: string | undefined;
    let key: string | undefined;
    if (keyPreset === KEY_CUSTOM) {
      const trimmedKey = customKey.trim();
      if (!isValidLabelKey(trimmedKey)) return { validationError: ADK_EXP_LABEL_ERROR_KEY };
      key = trimmedKey;
    } else if (keyPreset.startsWith('metric/')) {
      metric = keyPreset.slice('metric/'.length);
    } else {
      key = keyPreset;
    }

    let parsedScore: number | undefined;
    const trimmedScore = scoreText.trim();
    if (trimmedScore) {
      const num = Number(trimmedScore);
      if (!Number.isFinite(num)) return { validationError: ADK_EXP_LABEL_ERROR_SCORE };
      parsedScore = num;
    }

    const cleanedReason = normalizeReason(reason);
    if (cleanedReason.startsWith('-')) return { validationError: ADK_EXP_LABEL_ERROR_REASON_DASH };

    const chosenVerdict = verdict ? (verdict as EvalLabelVerdict) : undefined;
    const tags = parseTagsInput(tagsText);
    if (tags.length > MAX_LABEL_TAGS) return { validationError: ADK_EXP_LABEL_ERROR_TAGS_LIMIT };
    if (tags.some((t) => t.startsWith('-'))) return { validationError: ADK_EXP_LABEL_ERROR_TAG_DASH };
    if (tags.some((t) => t.length > MAX_TAG_LENGTH)) return { validationError: ADK_EXP_LABEL_ERROR_TAG_LENGTH };
    if (!chosenVerdict && parsedScore === undefined && !cleanedReason && tags.length === 0) {
      return { validationError: ADK_EXP_LABEL_ERROR_EMPTY };
    }

    const stepEndNumber =
      selectedStepNumber !== undefined && stepEndPick !== ANCHOR_SAME ? Number(stepEndPick) : undefined;
    if (selectedStepNumber !== undefined && stepEndNumber !== undefined && stepEndNumber < selectedStepNumber) {
      return { validationError: ADK_EXP_LABEL_ERROR_STEP_END };
    }

    const chosenAction = actionPick !== ACTION_NONE ? actionPick : undefined;

    const input: EvalLabelInput = {
      case_id: caseId,
      trial_index: trialIndex,
      ...(metric ? { metric } : { key }),
      ...(chosenVerdict ? { verdict: chosenVerdict } : {}),
      ...(parsedScore !== undefined ? { score: parsedScore } : {}),
      ...(cleanedReason ? { reason: cleanedReason } : {}),
      ...(tags.length ? { tags } : {}),
      ...(selectedStepNumber !== undefined ? { step_number: selectedStepNumber } : {}),
      ...(stepEndNumber !== undefined ? { step_number_end: stepEndNumber } : {}),
      ...(chosenAction ? { action_id: chosenAction } : {}),
      ...(childTrajectoryId ? { child_trajectory_id: childTrajectoryId } : {}),
      ...(superseding ? { supersedes: superseding.annotation_id } : {}),
      ...(role !== 'ANNOTATOR' ? { role } : {}),
      ...(blind ? { blind: true } : {}),
    };
    return { input };
  };

  const cliCommand = useMemo(() => {
    const built = buildPayload();
    if (built.input) return annotateLabelCliCommand({ agent, runId, ...built.input });
    const stepEndNumber =
      selectedStepNumber !== undefined && stepEndPick !== ANCHOR_SAME ? Number(stepEndPick) : undefined;
    const chosenAction = actionPick !== ACTION_NONE ? actionPick : undefined;
    const tags = parseTagsInput(tagsText)
      .filter((t) => !t.startsWith('-') && t.length <= MAX_TAG_LENGTH)
      .slice(0, MAX_LABEL_TAGS);
    const trimmedScore = scoreText.trim();
    const numericScore = trimmedScore ? Number(trimmedScore) : undefined;
    const validScore = numericScore !== undefined && Number.isFinite(numericScore) ? numericScore : undefined;
    const cleanedReason = normalizeReason(reason);
    const validReason = cleanedReason && !cleanedReason.startsWith('-') ? cleanedReason : undefined;
    const chosenVerdict = verdict ? (verdict as EvalLabelVerdict) : undefined;
    const trimmedCustomKey = customKey.trim();
    const fallbackInput: EvalLabelInput = {
      case_id: caseId,
      trial_index: trialIndex,
      ...(keyPreset.startsWith('metric/')
        ? { metric: keyPreset.slice('metric/'.length) }
        : keyPreset === KEY_CUSTOM && isValidLabelKey(trimmedCustomKey)
          ? { key: trimmedCustomKey }
          : { key: KEY_REVIEW }),
      ...(chosenVerdict ? { verdict: chosenVerdict } : {}),
      ...(validScore !== undefined ? { score: validScore } : {}),
      ...(validReason ? { reason: validReason } : {}),
      ...(tags.length ? { tags } : {}),
      ...(selectedStepNumber !== undefined ? { step_number: selectedStepNumber } : {}),
      ...(stepEndNumber !== undefined && selectedStepNumber !== undefined && stepEndNumber >= selectedStepNumber
        ? { step_number_end: stepEndNumber }
        : {}),
      ...(chosenAction ? { action_id: chosenAction } : {}),
      ...(childTrajectoryId ? { child_trajectory_id: childTrajectoryId } : {}),
      ...(superseding ? { supersedes: superseding.annotation_id } : {}),
      ...(role !== 'ANNOTATOR' ? { role } : {}),
      ...(blind ? { blind: true } : {}),
    };
    return annotateLabelCliCommand({ agent, runId, ...fallbackInput });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- derived directly from form fields below.
  }, [agent, runId, caseId, trialIndex, keyPreset, customKey, verdict, scoreText, reason, tagsText, stepPick, stepEndPick, actionPick, role, blind, superseding, childTrajectoryId]);

  const { copied, copy, live } = useCommandCopy(cliCommand);

  const onCopyCommand = () => {
    const { validationError } = buildPayload();
    if (validationError) {
      setError(validationError);
      return;
    }
    setError(null);
    void copy();
  };

  const onSubmit = async () => {
    if (saving || submittingRef.current) return;
    const { input, validationError } = buildPayload();
    if (validationError || !input) {
      setError(validationError ?? ADK_EXP_LABEL_ERROR_EMPTY);
      return;
    }
    if (!canWrite || !hub.createEvalLabel) return;
    submittingRef.current = true;
    setSaving(true);
    setError(null);
    const localWrite = beginLocalWrite(['evals'], [agent]);
    try {
      const created = await hub.createEvalLabel(agent, runId, input);
      void invalidateDomains(client, hub, ['evals'], { agents: [agent], localWrite, evalScope: 'labels' });
      toast.show(
        fill(superseding ? ADK_EXP_LABEL_REVISED_TOAST : ADK_EXP_LABEL_SAVED_TOAST, {
          target: fill(ADK_EXP_LABEL_TARGET_VALUE, { case: caseId, trial: String(trialIndex) }),
        }),
        { variant: 'inverse' },
      );
      onSaved?.(created);
      onClose();
    } catch (err) {
      setError(fill(ADK_EXP_LABEL_FAILED, { message: err instanceof Error ? err.message : String(err) }));
    } finally {
      localWrite.cancel();
      submittingRef.current = false;
      setSaving(false);
    }
  };

  return (
    <FormDialog
      id={ANNOTATE_LABEL_DIALOG_ID}
      open
      onClose={onClose}
      title={superseding ? ADK_EXP_LABEL_DIALOG_REVISE_TITLE : ADK_EXP_LABEL_DIALOG_TITLE}
      lead={
        superseding
          ? fill(ADK_EXP_LABEL_DIALOG_REVISE_LEAD, { id: shortAnnotationId(superseding.annotation_id) })
          : ADK_EXP_LABEL_DIALOG_LEAD
      }
      width={560}
      onSubmit={canWrite && !saving ? () => void onSubmit() : undefined}
      actions={
        <>
          <Button
            id={`${ANNOTATE_LABEL_DIALOG_ID}-cancel`}
            type="button"
            variant="on-surface"
            size="ui-small"
            disabled={saving}
            onClick={onClose}
          >
            {BUTTON_CANCEL}
          </Button>
          {canWrite ? (
            <Button
              id={`${ANNOTATE_LABEL_DIALOG_ID}-submit`}
              type="submit"
              variant="tonal-kit"
              size="ui-small"
              className={ADK_TONAL_ON_DIALOG}
              disabled={saving}
            >
              {saving ? ADK_EXP_LABEL_SAVING : ADK_EXP_LABEL_SUBMIT}
            </Button>
          ) : (
            <Button
              id={`${ANNOTATE_LABEL_DIALOG_ID}-copy`}
              type="button"
              variant="tonal-kit"
              size="ui-small"
              className={ADK_TONAL_ON_DIALOG}
              icon={<Icon size={16}>{copied ? 'check' : 'content_copy'}</Icon>}
              onClick={onCopyCommand}
            >
              {copied ? ADK_EXP_SAVE_COPIED : ADK_EXP_SAVE_COPY}
            </Button>
          )}
        </>
      }
    >
      <Rows id={`${ANNOTATE_LABEL_DIALOG_ID}-rows`}>
        <Fact id={`${ANNOTATE_LABEL_DIALOG_ID}-target`} label={ADK_EXP_LABEL_TARGET}>
          {fill(ADK_EXP_LABEL_TARGET_VALUE, { case: caseId, trial: String(trialIndex) })}
        </Fact>
        {superseding && (
          <Fact id={`${ANNOTATE_LABEL_DIALOG_ID}-supersedes`} label={ADK_EXP_LABEL_SUPERSEDES_FACT}>
            <span style={{ fontFamily: CODE_FONT_FAMILY }}>{superseding.annotation_id}</span>
          </Fact>
        )}
        <FormSelectField
          id={`${ANNOTATE_LABEL_DIALOG_ID}-key`}
          label={ADK_EXP_LABEL_KEY_PRESET}
          value={keyPreset}
          options={keyOptions}
          onChange={(value) => {
            setKeyPreset(value);
            if (error) setError(null);
          }}
        />
        {keyPreset === KEY_CUSTOM && (
          <FormTextField
            id={`${ANNOTATE_LABEL_DIALOG_ID}-custom-key`}
            label={ADK_EXP_LABEL_KEY_CUSTOM}
            placeholder={ADK_EXP_LABEL_KEY_CUSTOM_PLACEHOLDER}
            value={customKey}
            onChange={(e) => {
              setCustomKey(e.target.value);
              if (error) setError(null);
            }}
          />
        )}
        <FormSelectField
          id={`${ANNOTATE_LABEL_DIALOG_ID}-verdict`}
          label={ADK_EXP_LABEL_VERDICT}
          value={verdict}
          options={VERDICT_OPTIONS}
          onChange={(value) => {
            setVerdict(value);
            if (error) setError(null);
          }}
        />
        <FormTextField
          id={`${ANNOTATE_LABEL_DIALOG_ID}-score`}
          label={ADK_EXP_LABEL_SCORE}
          placeholder={ADK_EXP_LABEL_SCORE_PLACEHOLDER}
          inputMode="decimal"
          value={scoreText}
          onChange={(e) => {
            setScoreText(e.target.value);
            if (error) setError(null);
          }}
        />
        <TextArea
          id={`${ANNOTATE_LABEL_DIALOG_ID}-reason`}
          label={ADK_EXP_LABEL_REASON}
          placeholder={ADK_EXP_LABEL_REASON_PLACEHOLDER}
          value={reason}
          onChange={(e) => {
            setReason(e.target.value);
            if (error) setError(null);
          }}
        />
        <FormTextField
          id={`${ANNOTATE_LABEL_DIALOG_ID}-tags`}
          label={ADK_EXP_LABEL_TAGS}
          placeholder={ADK_EXP_LABEL_TAGS_PLACEHOLDER}
          value={tagsText}
          onChange={(e) => {
            setTagsText(e.target.value);
            if (error) setError(null);
          }}
        />
        <FormSelectField
          id={`${ANNOTATE_LABEL_DIALOG_ID}-step`}
          label={ADK_EXP_LABEL_ANCHOR_STEP}
          value={stepPick}
          options={stepOptions}
          onChange={(value) => {
            setStepPick(value);
            setStepEndPick(ANCHOR_SAME);
            setActionPick(ACTION_NONE);
            if (error) setError(null);
          }}
        />
        {selectedStepNumber !== undefined && stepEndOptions.length > 1 && (
          <FormSelectField
            id={`${ANNOTATE_LABEL_DIALOG_ID}-step-end`}
            label={ADK_EXP_LABEL_ANCHOR_STEP_END}
            value={stepEndPick}
            options={stepEndOptions}
            onChange={(value) => {
              setStepEndPick(value);
              if (error) setError(null);
            }}
          />
        )}
        {actionOptions.length > 1 && (
          <FormSelectField
            id={`${ANNOTATE_LABEL_DIALOG_ID}-action`}
            label={ADK_EXP_LABEL_ANCHOR_ACTION}
            value={actionPick}
            options={actionOptions}
            onChange={(value) => {
              setActionPick(value);
              if (error) setError(null);
            }}
          />
        )}
        <FormSelectField
          id={`${ANNOTATE_LABEL_DIALOG_ID}-role`}
          label={ADK_EXP_LABEL_ROLE}
          value={role}
          options={ROLE_OPTIONS}
          onChange={(value) => setRole(value as EvalLabelRole)}
        />
        <SwitchRow
          id={`${ANNOTATE_LABEL_DIALOG_ID}-blind`}
          label={ADK_EXP_LABEL_BLIND_SWITCH}
          checked={blind}
          onCheckedChange={setBlind}
        />
        {error && (
          <p id={`${ANNOTATE_LABEL_DIALOG_ID}-error`} role="alert" className={`${ADK_ROW_SPAN} body-small text-ui-error`}>
            {error}
          </p>
        )}
        {!canWrite && (
          <>
            <p id={`${ANNOTATE_LABEL_DIALOG_ID}-readonly`} className={`${ADK_ROW_SPAN} body-small text-ui-on-surface-variant`}>
              {ADK_EXP_LABEL_READONLY}
            </p>
            <FieldRow label={ADK_EXP_SAVE_COMMAND}>
              <pre
                id={`${ANNOTATE_LABEL_DIALOG_ID}-command`}
                className="max-h-44 overflow-auto whitespace-pre-wrap rounded-medium bg-ui-surface-dim px-3 py-2 body-small text-ui-on-surface [overflow-wrap:anywhere]"
                style={{ fontFamily: CODE_FONT_FAMILY }}
              >
                {cliCommand}
              </pre>
            </FieldRow>
          </>
        )}
      </Rows>
      {live}
    </FormDialog>
  );
};

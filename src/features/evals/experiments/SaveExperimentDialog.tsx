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

// Save an ad-hoc Compare view as a named experiment (eval-runs spec section 8, `experiments/<id>.json`).
// When the transport supports writes (sample fleet or local hub), Save persists the bookmark and refreshes
// Saved experiments; on read-only or remote hubs it shows the copyable `agents-cli eval experiment save` CLI twin.
import React, { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../ui/foundation/Button.tsx';
import { Icon } from '../../../styles/Icons.tsx';
import { CODE_FONT_FAMILY } from '../../../ui/code/codeFont.ts';
import { useCommandCopy } from '../../../ui/shared/calm/CommandButton.tsx';
import { ADK_ROW_SPAN, ADK_TONAL_ON_DIALOG, Fact, FieldRow, FormDialog, FormTextField, Rows } from '../../../platform/shared/fields.tsx';
import type { EvalExperimentRecord } from '../../../hub/index.ts';
import { agentId } from '../../../platform/core/runtimeScope.ts';
import { useHubClient } from '../../../platform/query/index.ts';
import { useParams } from '../../../platform/core/state.ts';
import { useCapabilities } from '../../../platform/shared/capabilitiesStore.ts';
import { fill } from '../../../platform/shared/evalFormat.ts';
import type { EvalRun } from '../../../platform/evals/evalRunModel.ts';
import { datasetLabelOf, runName } from '../../../platform/evals/experimentStats.ts';
import { toast } from '../../../sdk/patterns/toast/toastStore.ts';
import { DatasetVersionText } from './ExperimentBits.tsx';
import { saveExperimentCliCommand, savedExperimentKey, savedExperimentsKey } from './savedExperiments.ts';
import { beginLocalWrite, invalidateDomains } from '../../../platform/query/domainInvalidation.ts';
import {
  ADK_EXP_SAVE_BASELINE,
  ADK_EXP_SAVE_COMMAND,
  ADK_EXP_SAVE_COPIED,
  ADK_EXP_SAVE_COPY,
  ADK_EXP_SAVE_DATASET,
  ADK_EXP_SAVE_DEFAULT_NAME,
  ADK_EXP_SAVE_FAILED,
  ADK_EXP_SAVE_LEAD,
  ADK_EXP_SAVE_NAME,
  ADK_EXP_SAVE_NAME_PLACEHOLDER,
  ADK_EXP_SAVE_NAME_REQUIRED,
  ADK_EXP_SAVE_NEED_VERSION,
  ADK_EXP_SAVE_READONLY,
  ADK_EXP_SAVE_RUNS,
  ADK_EXP_SAVE_SAVING,
  ADK_EXP_SAVE_SUBMIT,
  ADK_EXP_SAVE_TITLE,
  ADK_EXP_SAVED_TOAST,
  ADK_SAVED_DATASET_VERSION,
  BUTTON_CANCEL,
} from '../../../copy.ts';

const SAVE_EXPERIMENT_DIALOG_ID = 'adk-eval-save-experiment';

/** Shared non-null dataset version across `exps`, or null when any run lacks one or two differ. */
export function sharedDatasetVersion(exps: readonly EvalRun[]): string | null {
  if (!exps.length) return null;
  const first = exps[0].dataset.version ?? null;
  if (!first) return null;
  return exps.every((e) => e.dataset.id === exps[0].dataset.id && e.dataset.version === first) ? first : null;
}

export const SaveExperimentDialog: React.FC<{
  app: string;
  open: boolean;
  exps: readonly EvalRun[];
  onClose: () => void;
  onSaved?: (record: EvalExperimentRecord) => void;
}> = ({ app, open, exps, onClose, onSaved }) => {
  const client = useQueryClient();
  const { params } = useParams();
  const caps = useCapabilities({ params });
  const base = exps[0];
  const defaultName =
    exps.length >= 2
      ? fill(ADK_EXP_SAVE_DEFAULT_NAME, { challenger: runName(exps[1]), base: runName(base) })
      : base
        ? runName(base)
        : '';
  const [name, setName] = useState(defaultName);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const agent = agentId(app);
  const version = useMemo(() => sharedDatasetVersion(exps), [exps]);
  const runIds = useMemo(() => [...new Set(exps.map((e) => e.runId))], [exps]);
  const hub = useHubClient();
  const transportSupportsWrite = typeof hub.saveEvalExperiment === 'function' && (hub.canSaveEvalExperiment ? hub.canSaveEvalExperiment(agent) : true);
  const canWrite = caps.canWrite && transportSupportsWrite;
  const dataset = base?.dataset.id ?? '';
  const datasetLabel = base ? datasetLabelOf(base) : '';
  const trimmed = name.trim();
  const effectiveName = trimmed || defaultName;

  const cliCommand = useMemo(
    () =>
      saveExperimentCliCommand({
        agent,
        name: effectiveName,
        runIds,
        baselineRunId: base?.runId ?? null,
      }),
    [agent, effectiveName, runIds, base],
  );
  const { copied, copy, live } = useCommandCopy(cliCommand);

  const onSave = async () => {
    if (!trimmed) {
      setError(ADK_EXP_SAVE_NAME_REQUIRED);
      return;
    }
    if (!version || !canWrite || !hub.saveEvalExperiment || !base) return;
    setSaving(true);
    setError(null);
    const localWrite = beginLocalWrite(['evals'], [agent]);
    try {
      const created = await hub.saveEvalExperiment(agent, {
        display_name: trimmed,
        dataset_id: dataset,
        dataset_version: version,
        baseline_run_id: base.runId,
        run_ids: runIds,
      });
      client.setQueryData(savedExperimentKey(agent, created.experiment_id), created);
      client.setQueryData<EvalExperimentRecord[]>(savedExperimentsKey(agent), (prev) =>
        prev ? [created, ...prev.filter((e) => e.experiment_id !== created.experiment_id)] : [created],
      );
      void invalidateDomains(client, hub, ['evals'], { agents: [agent], localWrite, evalScope: 'experiments' });
      toast.show(fill(ADK_EXP_SAVED_TOAST, { name: created.display_name || created.experiment_id }), { variant: 'inverse' });
      onSaved?.(created);
      onClose();
    } catch (err) {
      setError(fill(ADK_EXP_SAVE_FAILED, { message: err instanceof Error ? err.message : String(err) }));
    } finally {
      localWrite.cancel();
      setSaving(false);
    }
  };

  const canSubmit = canWrite && Boolean(version) && !saving;
  const canCopy = Boolean(version && effectiveName && runIds.length);

  return (
    <FormDialog
      id={SAVE_EXPERIMENT_DIALOG_ID}
      open={open}
      onClose={onClose}
      title={ADK_EXP_SAVE_TITLE}
      lead={ADK_EXP_SAVE_LEAD}
      width={560}
      onSubmit={canWrite ? () => void onSave() : undefined}
      actions={
        <>
          {/* A text Cancel in ink beside the tonal confirm. */}
          <Button id={`${SAVE_EXPERIMENT_DIALOG_ID}-cancel`} variant="on-surface" size="ui-small" disabled={saving} onClick={onClose}>
            {BUTTON_CANCEL}
          </Button>
          {canWrite ? (
            <Button
              id={`${SAVE_EXPERIMENT_DIALOG_ID}-submit`}
              type="submit"
              variant="tonal-kit"
              size="ui-small"
              className={ADK_TONAL_ON_DIALOG}
              disabled={!canSubmit}
            >
              {saving ? ADK_EXP_SAVE_SAVING : ADK_EXP_SAVE_SUBMIT}
            </Button>
          ) : (
            <Button
              id={`${SAVE_EXPERIMENT_DIALOG_ID}-copy`}
              variant="tonal-kit"
              size="ui-small"
              className={ADK_TONAL_ON_DIALOG}
              disabled={!canCopy}
              icon={<Icon size={16}>{copied ? 'check' : 'content_copy'}</Icon>}
              onClick={() => {
                if (canCopy) copy();
              }}
            >
              {copied ? ADK_EXP_SAVE_COPIED : ADK_EXP_SAVE_COPY}
            </Button>
          )}
        </>
      }
    >
      <Rows id={`${SAVE_EXPERIMENT_DIALOG_ID}-rows`}>
        <FormTextField
          id={`${SAVE_EXPERIMENT_DIALOG_ID}-name`}
          label={ADK_EXP_SAVE_NAME}
          placeholder={ADK_EXP_SAVE_NAME_PLACEHOLDER}
          value={name}
          error={error ?? undefined}
          onChange={(e) => {
            setName(e.target.value);
            if (error) setError(null);
          }}
        />
        <Fact id={`${SAVE_EXPERIMENT_DIALOG_ID}-dataset`} label={ADK_EXP_SAVE_DATASET}>
          {version ? (
            <DatasetVersionText
              version={version}
              format={(v) => fill(ADK_SAVED_DATASET_VERSION, { dataset: datasetLabel, version: v })}
              tipFormat={
                datasetLabel !== dataset
                  ? (v) => fill(ADK_SAVED_DATASET_VERSION, { dataset: `${datasetLabel} (${dataset})`, version: v })
                  : undefined
              }
            />
          ) : (
            datasetLabel
          )}
        </Fact>
        {base && (
          <Fact id={`${SAVE_EXPERIMENT_DIALOG_ID}-baseline`} label={ADK_EXP_SAVE_BASELINE}>
            {runName(base)}
          </Fact>
        )}
        <Fact id={`${SAVE_EXPERIMENT_DIALOG_ID}-runs`} label={ADK_EXP_SAVE_RUNS}>
          {exps.map((e) => runName(e)).join(', ')}
        </Fact>
        {!version && (
          <p id={`${SAVE_EXPERIMENT_DIALOG_ID}-no-version`} className={`${ADK_ROW_SPAN} body-small text-ui-warning`}>
            {ADK_EXP_SAVE_NEED_VERSION}
          </p>
        )}
        {!canWrite && (
          <>
            <p id={`${SAVE_EXPERIMENT_DIALOG_ID}-readonly`} className={`${ADK_ROW_SPAN} body-small text-ui-on-surface-variant`}>
              {ADK_EXP_SAVE_READONLY}
            </p>
            <FieldRow label={ADK_EXP_SAVE_COMMAND}>
              <pre
                id={`${SAVE_EXPERIMENT_DIALOG_ID}-command`}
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

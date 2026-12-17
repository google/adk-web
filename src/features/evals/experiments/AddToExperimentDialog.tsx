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

// Add selected runs from All runs into an existing saved experiment on the same dataset version
// (`PATCH /api/v1/agents/{agent}/evals/experiments/{id}`).
import React, { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../ui/foundation/Button.tsx';
import { ADK_TONAL_ON_DIALOG, Fact, FormDialog, FormSelectField, Rows } from '../../../platform/shared/fields.tsx';
import { agentId } from '../../../platform/core/runtimeScope.ts';
import { useHubClient } from '../../../platform/query/index.ts';
import { beginLocalWrite, invalidateDomains } from '../../../platform/query/domainInvalidation.ts';
import type { EvalExperimentRecord } from '../../../hub/index.ts';
import { fill } from '../../../platform/shared/evalFormat.ts';
import type { EvalRun } from '../../../platform/evals/evalRunModel.ts';
import { runName } from '../../../platform/evals/experimentStats.ts';
import { toast } from '../../../sdk/patterns/toast/toastStore.ts';
import { savedExperimentKey, savedExperimentsKey, type SavedExperiment } from './savedExperiments.ts';
import {
  ADK_EXP_ADD_TO_ALREADY,
  ADK_EXP_ADD_TO_DONE_MANY,
  ADK_EXP_ADD_TO_DONE_ONE,
  ADK_EXP_ADD_TO_LEAD,
  ADK_EXP_ADD_TO_RUNS,
  ADK_EXP_ADD_TO_SAVING,
  ADK_EXP_ADD_TO_SUBMIT,
  ADK_EXP_ADD_TO_TARGET,
  ADK_EXP_ADD_TO_TITLE,
  ADK_EXP_SAVE_DATASET,
  ADK_EXP_UPDATE_FAILED,
  ADK_SAVED_DATASET_VERSION,
  BUTTON_CANCEL,
  adkExpClimbCount,
} from '../../../copy.ts';

const ADD_TO_EXPERIMENT_DIALOG_ID = 'adk-eval-add-to-experiment';

export const AddToExperimentDialog: React.FC<{
  app: string;
  open: boolean;
  runs: readonly EvalRun[];
  targets: readonly SavedExperiment[];
  onClose: () => void;
  onAdded: () => void;
}> = ({ app, open, runs, targets, onClose, onAdded }) => {
  const hub = useHubClient();
  const client = useQueryClient();
  const agent = agentId(app);
  const [pickedId, setPickedId] = useState<string>(() => targets[0]?.id ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const target = useMemo(
    () => targets.find((t) => t.id === pickedId) ?? targets[0] ?? null,
    [targets, pickedId],
  );
  const selectedRunIds = useMemo(() => [...new Set(runs.map((r) => r.runId))], [runs]);
  const dataset = target?.dataset ?? runs[0]?.dataset.id ?? '';
  const version = target?.version ?? runs[0]?.dataset.version ?? null;
  const datasetText = version ? fill(ADK_SAVED_DATASET_VERSION, { dataset, version }) : dataset;

  const onSubmit = async () => {
    if (!target || !hub.updateEvalExperiment || saving) return;
    const existingIds = target.runs.map((r) => r.runId);
    const addedCount = selectedRunIds.filter((id) => !existingIds.includes(id)).length;
    if (addedCount === 0) {
      toast.show(fill(ADK_EXP_ADD_TO_ALREADY, { name: target.name }), { variant: 'inverse' });
      onAdded();
      onClose();
      return;
    }
    setSaving(true);
    setError(null);
    const localWrite = beginLocalWrite(['evals'], [agent]);
    try {
      const mergedRunIds = [...new Set([...existingIds, ...selectedRunIds])];
      const updated = await hub.updateEvalExperiment(agent, target.id, { run_ids: mergedRunIds });
      client.setQueryData(savedExperimentKey(agent, updated.experiment_id), updated);
      client.setQueryData<EvalExperimentRecord[]>(savedExperimentsKey(agent), (prev) =>
        prev ? prev.map((e) => (e.experiment_id === updated.experiment_id ? updated : e)) : [updated],
      );
      void invalidateDomains(client, hub, ['evals'], { agents: [agent], localWrite, evalScope: 'experiments' });
      toast.show(
        addedCount === 1
          ? fill(ADK_EXP_ADD_TO_DONE_ONE, { name: target.name })
          : fill(ADK_EXP_ADD_TO_DONE_MANY, { count: addedCount, name: target.name }),
        { variant: 'inverse' },
      );
      onAdded();
      onClose();
    } catch (err) {
      setError(fill(ADK_EXP_UPDATE_FAILED, { name: target.name, message: err instanceof Error ? err.message : String(err) }));
    } finally {
      localWrite.cancel();
      setSaving(false);
    }
  };

  return (
    <FormDialog
      id={ADD_TO_EXPERIMENT_DIALOG_ID}
      open={open}
      onClose={onClose}
      title={ADK_EXP_ADD_TO_TITLE}
      lead={ADK_EXP_ADD_TO_LEAD}
      onSubmit={() => void onSubmit()}
      actions={
        <>
          <Button id={`${ADD_TO_EXPERIMENT_DIALOG_ID}-cancel`} type="button" variant="on-surface" size="ui-small" disabled={saving} onClick={onClose}>
            {BUTTON_CANCEL}
          </Button>
          <Button
            id={`${ADD_TO_EXPERIMENT_DIALOG_ID}-submit`}
            type="submit"
            variant="tonal-kit"
            size="ui-small"
            className={ADK_TONAL_ON_DIALOG}
            disabled={!target || !selectedRunIds.length || saving}
          >
            {saving ? ADK_EXP_ADD_TO_SAVING : ADK_EXP_ADD_TO_SUBMIT}
          </Button>
        </>
      }
    >
      <Rows id={`${ADD_TO_EXPERIMENT_DIALOG_ID}-rows`}>
        <FormSelectField
          id={`${ADD_TO_EXPERIMENT_DIALOG_ID}-target`}
          label={ADK_EXP_ADD_TO_TARGET}
          value={target?.id ?? null}
          onChange={(v) => {
            setPickedId(v);
            if (error) setError(null);
          }}
          options={targets.map((t) => ({
            value: t.id,
            label: t.name,
            description: adkExpClimbCount(t.runs.length),
          }))}
          error={error ?? undefined}
          autoFocus
        />
        <Fact id={`${ADD_TO_EXPERIMENT_DIALOG_ID}-dataset`} label={ADK_EXP_SAVE_DATASET}>
          {datasetText}
        </Fact>
        <Fact id={`${ADD_TO_EXPERIMENT_DIALOG_ID}-runs`} label={ADK_EXP_ADD_TO_RUNS}>
          {runs.map((e) => runName(e)).join(', ')}
        </Fact>
      </Rows>
    </FormDialog>
  );
};

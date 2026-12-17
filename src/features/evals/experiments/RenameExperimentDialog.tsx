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

// Rename a saved experiment from its details/compare view (`PATCH /api/v1/agents/{agent}/evals/experiments/{id}`).
import React, { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../ui/foundation/Button.tsx';
import { ADK_TONAL_ON_DIALOG, FormDialog, FormTextField } from '../../../platform/shared/fields.tsx';
import { agentId } from '../../../platform/core/runtimeScope.ts';
import { useHubClient } from '../../../platform/query/index.ts';
import { beginLocalWrite, invalidateDomains } from '../../../platform/query/domainInvalidation.ts';
import type { EvalExperimentRecord } from '../../../hub/index.ts';
import { fill } from '../../../platform/shared/evalFormat.ts';
import { toast } from '../../../sdk/patterns/toast/toastStore.ts';
import { savedExperimentKey, savedExperimentsKey, type SavedExperiment } from './savedExperiments.ts';
import {
  ADK_EXP_RENAMED_TOAST,
  ADK_EXP_RENAME_LEAD,
  ADK_EXP_RENAME_SAVING,
  ADK_EXP_RENAME_TITLE,
  ADK_EXP_SAVE_NAME,
  ADK_EXP_SAVE_NAME_PLACEHOLDER,
  ADK_EXP_SAVE_NAME_REQUIRED,
  ADK_EXP_UPDATE_FAILED,
  BUTTON_CANCEL,
  BUTTON_RENAME,
} from '../../../copy.ts';

const RENAME_EXPERIMENT_DIALOG_ID = 'adk-eval-rename-experiment';

export const RenameExperimentDialog: React.FC<{
  app: string;
  open: boolean;
  experiment: SavedExperiment;
  onClose: () => void;
}> = ({ app, open, experiment, onClose }) => {
  const hub = useHubClient();
  const client = useQueryClient();
  const agent = agentId(app);
  const [value, setValue] = useState(experiment.name);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setValue(experiment.name);
      setError(null);
      setSaving(false);
    }
  }

  const trimmed = value.trim();
  const unchanged = trimmed === experiment.name.trim();
  const disabled = saving || !trimmed || unchanged;

  const onSubmit = async () => {
    if (!trimmed) {
      setError(ADK_EXP_SAVE_NAME_REQUIRED);
      return;
    }
    if (disabled || !hub.updateEvalExperiment) return;
    setSaving(true);
    setError(null);
    const localWrite = beginLocalWrite(['evals'], [agent]);
    try {
      const updated = await hub.updateEvalExperiment(agent, experiment.id, { display_name: trimmed });
      client.setQueryData(savedExperimentKey(agent, updated.experiment_id), updated);
      client.setQueryData<EvalExperimentRecord[]>(savedExperimentsKey(agent), (prev) =>
        prev ? prev.map((e) => (e.experiment_id === updated.experiment_id ? updated : e)) : [updated],
      );
      void invalidateDomains(client, hub, ['evals'], { agents: [agent], localWrite, evalScope: 'experiments' });
      toast.show(fill(ADK_EXP_RENAMED_TOAST, { name: updated.display_name || updated.experiment_id }), {
        variant: 'inverse',
      });
      onClose();
    } catch (err) {
      setError(fill(ADK_EXP_UPDATE_FAILED, { name: experiment.name, message: err instanceof Error ? err.message : String(err) }));
    } finally {
      localWrite.cancel();
      setSaving(false);
    }
  };

  return (
    <FormDialog
      id={RENAME_EXPERIMENT_DIALOG_ID}
      open={open}
      onClose={onClose}
      width={420}
      title={ADK_EXP_RENAME_TITLE}
      lead={ADK_EXP_RENAME_LEAD}
      onSubmit={() => void onSubmit()}
      actions={
        <>
          <Button id={`${RENAME_EXPERIMENT_DIALOG_ID}-cancel`} type="button" variant="on-surface" size="ui-small" disabled={saving} onClick={onClose}>
            {BUTTON_CANCEL}
          </Button>
          <Button
            id={`${RENAME_EXPERIMENT_DIALOG_ID}-submit`}
            type="submit"
            variant="tonal-kit"
            size="ui-small"
            className={ADK_TONAL_ON_DIALOG}
            disabled={disabled}
          >
            {saving ? ADK_EXP_RENAME_SAVING : BUTTON_RENAME}
          </Button>
        </>
      }
    >
      <FormTextField
        id={`${RENAME_EXPERIMENT_DIALOG_ID}-name`}
        label={ADK_EXP_SAVE_NAME}
        placeholder={ADK_EXP_SAVE_NAME_PLACEHOLDER}
        value={value}
        error={error ?? undefined}
        onChange={(e) => {
          setValue(e.target.value);
          if (error) setError(null);
        }}
        autoFocus
        onFocus={(e) => e.currentTarget.select()}
      />
    </FormDialog>
  );
};

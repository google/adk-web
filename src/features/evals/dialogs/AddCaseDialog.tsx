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

// Add a manual single-turn eval case directly to an existing local dataset (`POST /api/v1/agents/{agent}/evals/datasets/{id}/cases`).
import React, { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../ui/foundation/Button.tsx';
import {
  ADK_ROW_SPAN,
  ADK_TONAL_ON_DIALOG,
  FormDialog,
  FormTextField,
  RowCard,
  Rows,
  SwitchRow,
  TextArea,
} from '../../../platform/shared/fields.tsx';
import { useHubClient } from '../../../platform/query/index.ts';
import { beginLocalWrite, invalidateDomains } from '../../../platform/query/domainInvalidation.ts';
import { agentId } from '../../../platform/core/runtimeScope.ts';
import { fill } from '../../../platform/shared/evalFormat.ts';
import { toast } from '../../../sdk/patterns/toast/toastStore.ts';
import { BUTTON_CANCEL } from '../../../copy.ts';
import {
  ACC_DATASET_CASE_ID_LABEL,
  ACC_DATASET_OVERWRITE_LABEL,
  ACC_DATASET_SAVE_FAILED,
  ACC_DATASET_SAVED_TOAST,
  ACC_DATASET_SAVING,
  ACC_DS_CASE_ADD_EXPECTED,
  ACC_DS_CASE_ADD_EXPECTED_PLACEHOLDER,
  ACC_DS_CASE_ADD_LEAD,
  ACC_DS_CASE_ADD_PROMPT,
  ACC_DS_CASE_ADD_PROMPT_PLACEHOLDER,
  ACC_DS_CASE_ADD_PROMPT_REQUIRED,
  ACC_DS_CASE_ADD_SUBMIT,
  ACC_DS_CASE_ADD_TITLE,
} from '../../../copy/eval.ts';

const ADD_CASE_DIALOG_ID = 'adk-add-dataset-case';

export const AddCaseDialog: React.FC<{
  app: string;
  datasetId: string;
  datasetName: string;
  open: boolean;
  onClose: () => void;
}> = ({ app, datasetId, datasetName, open, onClose }) => {
  const hub = useHubClient();
  const client = useQueryClient();
  const resolvedApp = typeof app === 'string' ? app : '';
  const resolvedDatasetId = typeof datasetId === 'string' ? datasetId : '';
  const resolvedDatasetName = typeof datasetName === 'string' && datasetName ? datasetName : resolvedDatasetId;
  const agent = resolvedApp ? agentId(resolvedApp) : '';

  const [prompt, setPrompt] = useState('');
  const [expectedResponse, setExpectedResponse] = useState('');
  const [caseId, setCaseId] = useState('');
  const [overwrite, setOverwrite] = useState(false);
  const [promptError, setPromptError] = useState<string | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const handleClose = () => {
    setPrompt('');
    setExpectedResponse('');
    setCaseId('');
    setOverwrite(false);
    setPromptError(undefined);
    setError(null);
    setSaving(false);
    onClose();
  };

  const handleSubmit = async () => {
    const trimmedPrompt = prompt.trim();
    if (!trimmedPrompt) {
      setPromptError(ACC_DS_CASE_ADD_PROMPT_REQUIRED);
      return;
    }
    if (!hub.addEvalDatasetCase || !agent || !resolvedDatasetId) return;
    setSaving(true);
    setPromptError(undefined);
    setError(null);
    const localWrite = beginLocalWrite(['evals'], [agent]);
    try {
      const saved = await hub.addEvalDatasetCase(agent, resolvedDatasetId, {
        prompt: trimmedPrompt,
        ...(expectedResponse.trim() ? { expected_response: expectedResponse.trim() } : {}),
        ...(caseId.trim() ? { case_id: caseId.trim() } : {}),
        ...(overwrite ? { overwrite: true } : {}),
        ...(resolvedApp ? { app_name: resolvedApp } : {}),
      });
      void invalidateDomains(client, hub, ['evals'], {
        agents: [agent],
        localWrite,
        evalScope: 'datasets',
      });
      toast.show(
        fill(ACC_DATASET_SAVED_TOAST, {
          caseId: saved.case.eval_case_id,
          dataset: saved.dataset.name || saved.dataset.id,
        }),
        { variant: 'inverse' },
      );
      handleClose();
    } catch (err) {
      setError(fill(ACC_DATASET_SAVE_FAILED, { message: err instanceof Error ? err.message : String(err) }));
    } finally {
      localWrite.cancel();
      setSaving(false);
    }
  };

  return (
    <FormDialog
      id={ADD_CASE_DIALOG_ID}
      open={open}
      onClose={handleClose}
      title={ACC_DS_CASE_ADD_TITLE}
      lead={<p>{fill(ACC_DS_CASE_ADD_LEAD, { dataset: resolvedDatasetName })}</p>}
      width={560}
      onSubmit={() => void handleSubmit()}
      actions={
        <>
          <Button id={`${ADD_CASE_DIALOG_ID}-cancel`} type="button" variant="on-surface" size="ui-small" onClick={handleClose}>
            {BUTTON_CANCEL}
          </Button>
          <Button
            id={`${ADD_CASE_DIALOG_ID}-submit`}
            type="submit"
            variant="tonal-kit"
            size="ui-small"
            className={ADK_TONAL_ON_DIALOG}
            disabled={saving || !resolvedDatasetId}
          >
            {saving ? ACC_DATASET_SAVING : ACC_DS_CASE_ADD_SUBMIT}
          </Button>
        </>
      }
    >
      <Rows>
        <TextArea
          id={`${ADD_CASE_DIALOG_ID}-prompt`}
          label={ACC_DS_CASE_ADD_PROMPT}
          placeholder={ACC_DS_CASE_ADD_PROMPT_PLACEHOLDER}
          value={prompt}
          error={promptError}
          autoFocus
          onChange={(e) => {
            setPrompt(e.target.value);
            if (promptError) setPromptError(undefined);
          }}
        />
        <TextArea
          id={`${ADD_CASE_DIALOG_ID}-expected`}
          label={ACC_DS_CASE_ADD_EXPECTED}
          placeholder={ACC_DS_CASE_ADD_EXPECTED_PLACEHOLDER}
          value={expectedResponse}
          onChange={(e) => setExpectedResponse(e.target.value)}
        />
        <FormTextField
          id={`${ADD_CASE_DIALOG_ID}-case-id`}
          label={ACC_DATASET_CASE_ID_LABEL}
          value={caseId}
          onChange={(e) => setCaseId(e.target.value)}
        />
        <RowCard>
          <SwitchRow
            id={`${ADD_CASE_DIALOG_ID}-overwrite`}
            label={ACC_DATASET_OVERWRITE_LABEL}
            checked={overwrite}
            onCheckedChange={setOverwrite}
          />
        </RowCard>
        {error && (
          <p id={`${ADD_CASE_DIALOG_ID}-error`} role="alert" className={`${ADK_ROW_SPAN} body-small text-ui-error`}>
            {error}
          </p>
        )}
      </Rows>
    </FormDialog>
  );
};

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

// Confirm removing one eval case from a local dataset (`DELETE /api/v1/agents/{agent}/evals/datasets/{id}/cases/{case_id}`).
import React, { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../ui/foundation/Button.tsx';
import { ADK_ROW_SPAN, FormDialog, Rows } from '../../../platform/shared/fields.tsx';
import { useHubClient } from '../../../platform/query/index.ts';
import { beginLocalWrite, invalidateDomains } from '../../../platform/query/domainInvalidation.ts';
import { agentId } from '../../../platform/core/runtimeScope.ts';
import { fill } from '../../../platform/shared/evalFormat.ts';
import { toast } from '../../../sdk/patterns/toast/toastStore.ts';
import { BUTTON_CANCEL } from '../../../copy.ts';
import {
  ACC_DS_CASE_REMOVE_BODY,
  ACC_DS_CASE_REMOVE_CONFIRM,
  ACC_DS_CASE_REMOVE_FAILED,
  ACC_DS_CASE_REMOVE_REMOVING,
  ACC_DS_CASE_REMOVE_TITLE,
  ACC_DS_CASE_REMOVE_TOAST,
} from '../../../copy/eval.ts';

const REMOVE_CASE_DIALOG_ID = 'adk-remove-dataset-case';

export const RemoveCaseDialog: React.FC<{
  app: string;
  datasetId: string;
  datasetName: string;
  caseId: string;
  open: boolean;
  onClose: () => void;
  onRemoved?: () => void;
}> = ({ app, datasetId, datasetName, caseId, open, onClose, onRemoved }) => {
  const hub = useHubClient();
  const client = useQueryClient();
  const resolvedApp = typeof app === 'string' ? app : '';
  const resolvedDatasetId = typeof datasetId === 'string' ? datasetId : '';
  const resolvedDatasetName = typeof datasetName === 'string' && datasetName ? datasetName : resolvedDatasetId;
  const resolvedCaseId = typeof caseId === 'string' ? caseId : '';
  const agent = resolvedApp ? agentId(resolvedApp) : '';

  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleClose = () => {
    setRemoving(false);
    setError(null);
    onClose();
  };

  const handleConfirm = async () => {
    if (!hub.removeEvalDatasetCase || !agent || !resolvedDatasetId || !resolvedCaseId) return;
    setRemoving(true);
    setError(null);
    const localWrite = beginLocalWrite(['evals'], [agent]);
    try {
      const removed = await hub.removeEvalDatasetCase(agent, resolvedDatasetId, resolvedCaseId);
      void invalidateDomains(client, hub, ['evals'], {
        agents: [agent],
        localWrite,
        evalScope: 'datasets',
      });
      toast.show(
        fill(ACC_DS_CASE_REMOVE_TOAST, {
          caseId: removed.removed_case_id,
          dataset: removed.dataset.name || removed.dataset.id,
        }),
        { variant: 'inverse' },
      );
      handleClose();
      onRemoved?.();
    } catch (err) {
      setError(fill(ACC_DS_CASE_REMOVE_FAILED, { message: err instanceof Error ? err.message : String(err) }));
    } finally {
      localWrite.cancel();
      setRemoving(false);
    }
  };

  return (
    <FormDialog
      id={REMOVE_CASE_DIALOG_ID}
      role="alertdialog"
      open={open}
      onClose={handleClose}
      title={ACC_DS_CASE_REMOVE_TITLE}
      lead={<p>{fill(ACC_DS_CASE_REMOVE_BODY, { caseId: resolvedCaseId, dataset: resolvedDatasetName })}</p>}
      width={420}
      onSubmit={() => void handleConfirm()}
      actions={
        <>
          <Button id={`${REMOVE_CASE_DIALOG_ID}-cancel`} type="button" variant="on-surface" size="ui-small" onClick={handleClose}>
            {BUTTON_CANCEL}
          </Button>
          <Button
            id={`${REMOVE_CASE_DIALOG_ID}-confirm`}
            type="submit"
            variant="destructive"
            size="ui-small"
            disabled={removing || !resolvedCaseId}
          >
            {removing ? ACC_DS_CASE_REMOVE_REMOVING : ACC_DS_CASE_REMOVE_CONFIRM}
          </Button>
        </>
      }
    >
      {error && (
        <Rows>
          <p id={`${REMOVE_CASE_DIALOG_ID}-error`} role="alert" className={`${ADK_ROW_SPAN} body-small text-ui-error`}>
            {error}
          </p>
        </Rows>
      )}
    </FormDialog>
  );
};

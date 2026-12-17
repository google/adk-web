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
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../ui/foundation/Button.tsx';
import { ADK_TONAL_ON_DIALOG, FormDialog, FormSelectField, FormTextField } from '../../../platform/shared/fields.tsx';
import { useHubClient } from '../../../platform/query/index.ts';
import { beginLocalWrite, invalidateDomains } from '../../../platform/query/domainInvalidation.ts';
import { type EvalDatasetWriteFormat } from '../../../hub/index.ts';
import { agentId } from '../../../platform/core/runtimeScope.ts';
import { toast } from '../../../sdk/patterns/toast/toastStore.ts';
import { fill } from '../../../platform/shared/evalFormat.ts';
import {
  ACC_DATASET_CANCEL,
  ACC_DATASET_CREATE_FAILED,
  ACC_DATASET_CREATE_SUBMIT,
  ACC_DATASET_CREATED_TOAST,
  ACC_DATASET_CREATING,
  ACC_DATASET_DESC_LABEL,
  ACC_DATASET_FORMAT_ADK,
  ACC_DATASET_FORMAT_AUTO,
  ACC_DATASET_FORMAT_CLI,
  ACC_DATASET_FORMAT_LABEL,
  ACC_DATASET_ID_LABEL,
  ACC_DATASET_ID_PLACEHOLDER,
  ACC_DATASET_ID_REQUIRED,
  ACC_DATASET_NAME_LABEL,
  ACC_DATASET_NEW_LEAD,
  ACC_DATASET_NEW_TITLE,
} from '../../../copy.ts';

type FormatChoice = 'auto' | EvalDatasetWriteFormat;

const FORMAT_OPTIONS: { value: FormatChoice; label: string }[] = [
  { value: 'auto', label: ACC_DATASET_FORMAT_AUTO },
  { value: 'agents-cli', label: ACC_DATASET_FORMAT_CLI },
  { value: 'adk-evalset', label: ACC_DATASET_FORMAT_ADK },
];

export const CreateDatasetDialog: React.FC<{
  id: string;
  app: string;
  open: boolean;
  onClose: () => void;
  onCreated?: (datasetId: string) => void;
}> = ({ id, app, open, onClose, onCreated }) => {
  const hub = useHubClient();
  const queryClient = useQueryClient();
  const [datasetId, setDatasetId] = useState('');
  const [format, setFormat] = useState<FormatChoice>('auto');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleClose = () => {
    setDatasetId('');
    setFormat('auto');
    setName('');
    setDescription('');
    setError(null);
    setSaving(false);
    onClose();
  };

  const submit = async () => {
    const trimmedId = datasetId.trim();
    if (!trimmedId) {
      setError(ACC_DATASET_ID_REQUIRED);
      return;
    }
    if (!hub.createEvalDataset) {
      setError(fill(ACC_DATASET_CREATE_FAILED, { message: 'Dataset creation is not available on this hub.' }));
      return;
    }
    setSaving(true);
    setError(null);
    const agent = agentId(app);
    const localWrite = beginLocalWrite(['evals'], [agent]);
    try {
      const doc = await hub.createEvalDataset(app, {
        dataset_id: trimmedId,
        ...(format !== 'auto' ? { format } : {}),
        ...(name.trim() ? { name: name.trim() } : {}),
        ...(description.trim() ? { description: description.trim() } : {}),
      });
      await invalidateDomains(queryClient, hub, ['evals'], {
        agents: [agent],
        localWrite,
        evalScope: 'datasets',
      });
      toast.show(fill(ACC_DATASET_CREATED_TOAST, { name: doc.dataset.name || doc.dataset.id }), {
        id: `${id}-created`,
        variant: 'inverse',
      });
      handleClose();
      onCreated?.(doc.dataset.id);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setError(fill(ACC_DATASET_CREATE_FAILED, { message: msg }));
    } finally {
      localWrite.cancel();
      setSaving(false);
    }
  };

  return (
    <FormDialog
      id={id}
      open={open}
      onClose={saving ? () => {} : handleClose}
      title={ACC_DATASET_NEW_TITLE}
      lead={<p>{ACC_DATASET_NEW_LEAD}</p>}
      width={560}
      actions={
        <>
          <Button id={`${id}-cancel`} type="button" variant="on-surface" size="ui-small" disabled={saving} onClick={handleClose}>
            {ACC_DATASET_CANCEL}
          </Button>
          <Button
            id={`${id}-submit`}
            type="button"
            variant="tonal-kit"
            size="ui-small"
            className={ADK_TONAL_ON_DIALOG}
            disabled={saving || !datasetId.trim()}
            onClick={() => void submit()}
          >
            {saving ? ACC_DATASET_CREATING : ACC_DATASET_CREATE_SUBMIT}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <FormTextField
          id={`${id}-id`}
          label={ACC_DATASET_ID_LABEL}
          placeholder={ACC_DATASET_ID_PLACEHOLDER}
          value={datasetId}
          onChange={(e) => {
            setDatasetId(e.target.value);
            if (error) setError(null);
          }}
          error={error ?? undefined}
          autoFocus
        />
        <FormSelectField
          id={`${id}-format`}
          label={ACC_DATASET_FORMAT_LABEL}
          value={format}
          options={FORMAT_OPTIONS}
          onChange={(next) => setFormat(next as FormatChoice)}
        />
        <FormTextField
          id={`${id}-name`}
          label={ACC_DATASET_NAME_LABEL}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <FormTextField
          id={`${id}-description`}
          label={ACC_DATASET_DESC_LABEL}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </div>
    </FormDialog>
  );
};

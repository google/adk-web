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

import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '../../ui/foundation/Button.tsx';
import { Checkbox } from '../../ui/switches-controls/Checkbox.tsx';
import { ADK_TONAL_ON_DIALOG, FormDialog, FormSelectField, FormTextField } from '../shared/fields.tsx';
import { mapEvalDatasets } from '../core/hubMappers.ts';
import { useHubClient } from '../query/index.ts';
import { beginLocalWrite, invalidateDomains } from '../query/domainInvalidation.ts';
import { useAppNavigate } from '../core/state.ts';
import { agentId } from '../core/runtimeScope.ts';
import { evalDatasetsListQuery } from './evalDatasetList.ts';
import { ROUTES } from '../../routes.ts';
import type { EvalDatasetWriteFormat } from '../../hub/index.ts';
import { toast } from '../../sdk/patterns/toast/toastStore.ts';
import { fill } from '../shared/evalFormat.ts';
import {
  ACC_DATASET_CANCEL,
  ACC_DATASET_CASE_ID_LABEL,
  ACC_DATASET_FORMAT_ADK,
  ACC_DATASET_FORMAT_AUTO,
  ACC_DATASET_FORMAT_CLI,
  ACC_DATASET_FORMAT_LABEL,
  ACC_DATASET_ID_LABEL,
  ACC_DATASET_ID_PLACEHOLDER,
  ACC_DATASET_ID_REQUIRED,
  ACC_DATASET_OPEN_ACTION,
  ACC_DATASET_OVERWRITE_LABEL,
  ACC_DATASET_SAVE_FAILED,
  ACC_DATASET_SAVE_LEAD,
  ACC_DATASET_SAVE_SUBMIT,
  ACC_DATASET_SAVE_TITLE,
  ACC_DATASET_SAVED_TOAST,
  ACC_DATASET_SAVING,
  ACC_DATASET_TARGET_LABEL,
  ACC_DATASET_TARGET_NEW,
  ACC_DATASET_TURN_ONE,
  ACC_DATASET_TURNS_ALL,
  ACC_DATASET_TURNS_LABEL,
} from '../../copy.ts';

const NEW_TARGET = '__new__';
const ALL_TURNS = 'all';
type FormatChoice = 'auto' | EvalDatasetWriteFormat;

const FORMAT_OPTIONS: { value: FormatChoice; label: string }[] = [
  { value: 'auto', label: ACC_DATASET_FORMAT_AUTO },
  { value: 'agents-cli', label: ACC_DATASET_FORMAT_CLI },
  { value: 'adk-evalset', label: ACC_DATASET_FORMAT_ADK },
];

export interface SaveToDatasetDialogProps {
  id: string;
  app: string;
  open: boolean;
  onClose: () => void;
  /** Local Playground session ID, if reading from the agent's local session store. */
  sessionId?: string;
  /** Inline ADK Session JSON, ADK Event list, or ATIF trajectory JSON (preferred when already loaded). */
  sessionData?: unknown;
  /** Optional user ID for disambiguating local sessions. */
  userId?: string;
  /** Optional turn count in the source conversation; when > 1, lets the user pick all turns or one turn. */
  turnCount?: number;
  /** Suggested default case ID. */
  defaultCaseId?: string;
  /** Placeholder shown when no explicit case ID is entered (allows server/CLI auto-generation). */
  caseIdPlaceholder?: string;
  /** Optional tags to attach on agents-cli format cases. */
  tags?: string[];
}

/** Suggests a URL-safe readable case ID slug from a prompt or title (truncated cleanly to 48 chars). */
export const suggestCaseIdSlug = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
    .replace(/-+$/g, '');

export const SaveToDatasetDialog: React.FC<SaveToDatasetDialogProps> = ({
  id,
  app,
  open,
  onClose,
  sessionId,
  sessionData,
  userId,
  turnCount,
  defaultCaseId = '',
  caseIdPlaceholder,
  tags,
}) => {
  const hub = useHubClient();
  const queryClient = useQueryClient();
  const navigate = useAppNavigate();
  const resolvedApp = typeof app === 'string' ? app : '';
  const resolvedDefaultCaseId = typeof defaultCaseId === 'string' ? defaultCaseId : '';
  const resolvedTurnCount = typeof turnCount === 'number' && Number.isFinite(turnCount) ? turnCount : 1;

  const datasets = useQuery({
    ...evalDatasetsListQuery(hub, agentId(resolvedApp)),
    select: mapEvalDatasets,
    enabled: open && !!resolvedApp,
  });

  const existing = useMemo(() => datasets.data ?? [], [datasets.data]);
  const [pickedTarget, setPickedTarget] = useState<string | null>(null);
  const [newDatasetId, setNewDatasetId] = useState('');
  const [format, setFormat] = useState<FormatChoice>('auto');
  const [editedCaseId, setEditedCaseId] = useState<string | null>(null);
  const [turnScope, setTurnScope] = useState<string>(ALL_TURNS);
  const [overwrite, setOverwrite] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const target = pickedTarget ?? (existing.length > 0 ? existing[0].id : NEW_TARGET);
  const caseId = editedCaseId ?? resolvedDefaultCaseId;

  const targetOptions = useMemo(
    () => [
      ...existing.map((d) => ({ value: d.id, label: d.name || d.id, supporting: d.path })),
      { value: NEW_TARGET, label: ACC_DATASET_TARGET_NEW },
    ],
    [existing],
  );

  const turnOptions = useMemo(() => {
    const count = Math.max(1, resolvedTurnCount);
    const items = [{ value: ALL_TURNS, label: fill(ACC_DATASET_TURNS_ALL, { count }) }];
    for (let i = 0; i < count; i += 1) {
      items.push({ value: String(i), label: fill(ACC_DATASET_TURN_ONE, { index: i + 1 }) });
    }
    return items;
  }, [resolvedTurnCount]);

  const isNew = target === NEW_TARGET;
  const resolvedDatasetId = isNew ? newDatasetId.trim() : target;

  const handleClose = () => {
    setPickedTarget(null);
    setNewDatasetId('');
    setFormat('auto');
    setEditedCaseId(null);
    setTurnScope(ALL_TURNS);
    setOverwrite(false);
    setError(null);
    setSaving(false);
    onClose();
  };

  const submit = async () => {
    if (!resolvedDatasetId) {
      setError(ACC_DATASET_ID_REQUIRED);
      return;
    }
    if (!hub.addEvalDatasetCase) {
      setError(fill(ACC_DATASET_SAVE_FAILED, { message: 'Saving dataset cases is not available on this hub.' }));
      return;
    }
    setSaving(true);
    setError(null);
    const agent = agentId(resolvedApp);
    const localWrite = beginLocalWrite(['evals'], [agent]);
    try {
      const selectedTurns = turnScope === ALL_TURNS ? undefined : [Number(turnScope)];
      const doc = await hub.addEvalDatasetCase(resolvedApp, resolvedDatasetId, {
        ...(sessionData !== undefined ? { session_data: sessionData } : { session_id: sessionId }),
        ...(userId ? { user_id: userId } : {}),
        ...(caseId.trim() ? { case_id: caseId.trim() } : {}),
        ...(selectedTurns ? { turns: selectedTurns } : {}),
        ...(tags?.length ? { tags } : {}),
        create: isNew,
        ...(isNew && format !== 'auto' ? { format } : {}),
        overwrite,
      });
      await invalidateDomains(queryClient, hub, ['evals'], { agents: [agent], localWrite, evalScope: 'datasets' });
      toast.show(
        fill(ACC_DATASET_SAVED_TOAST, {
          caseId: doc.case.eval_case_id,
          dataset: doc.dataset.name || doc.dataset.id,
        }),
        {
          id: `${id}-saved`,
          variant: 'inverse',
          action: {
            label: ACC_DATASET_OPEN_ACTION,
            onClick: () => navigate(ROUTES.DEV_TOOLS_ADK_DATASETS, { app: resolvedApp, dataset: doc.dataset.id }),
          },
        },
      );
      handleClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setError(fill(ACC_DATASET_SAVE_FAILED, { message: msg }));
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
      title={ACC_DATASET_SAVE_TITLE}
      lead={<p>{ACC_DATASET_SAVE_LEAD}</p>}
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
            disabled={saving || !resolvedDatasetId}
            onClick={() => void submit()}
          >
            {saving ? ACC_DATASET_SAVING : ACC_DATASET_SAVE_SUBMIT}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <FormSelectField
          id={`${id}-target`}
          label={ACC_DATASET_TARGET_LABEL}
          value={target}
          options={targetOptions}
          onChange={(next) => {
            setPickedTarget(next);
            if (error) setError(null);
          }}
        />
        {isNew && (
          <>
            <FormTextField
              id={`${id}-new-id`}
              label={ACC_DATASET_ID_LABEL}
              placeholder={ACC_DATASET_ID_PLACEHOLDER}
              value={newDatasetId}
              onChange={(e) => {
                setNewDatasetId(e.target.value);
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
          </>
        )}
        <FormTextField
          id={`${id}-case-id`}
          label={ACC_DATASET_CASE_ID_LABEL}
          placeholder={caseIdPlaceholder}
          value={caseId}
          onChange={(e) => {
            setEditedCaseId(e.target.value);
            if (error) setError(null);
          }}
          error={!isNew ? (error ?? undefined) : undefined}
        />
        {resolvedTurnCount > 1 && (
          <FormSelectField
            id={`${id}-turns`}
            label={ACC_DATASET_TURNS_LABEL}
            value={turnScope}
            options={turnOptions}
            onChange={setTurnScope}
          />
        )}
        <label className="flex cursor-pointer items-center gap-2 body-small text-ui-on-surface-variant">
          <Checkbox
            id={`${id}-overwrite`}
            checked={overwrite}
            onChange={(checked) => setOverwrite(checked)}
          />
          <span>{ACC_DATASET_OVERWRITE_LABEL}</span>
        </label>
      </div>
    </FormDialog>
  );
};

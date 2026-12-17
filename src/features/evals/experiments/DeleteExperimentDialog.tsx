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

// Delete a saved experiment (`DELETE /api/v1/agents/{agent}/evals/experiments/{id}`). The confirmation says the
// runs stay: delete removes the bookmark only, never a Run Bundle.
import React from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { DeleteConfirmDialog } from '../../../ui/overlays/dialogs/DeleteConfirmDialog.tsx';
import { agentId } from '../../../platform/core/runtimeScope.ts';
import { useHubClient } from '../../../platform/query/index.ts';
import { beginLocalWrite, invalidateDomains } from '../../../platform/query/domainInvalidation.ts';
import type { EvalExperimentRecord } from '../../../hub/index.ts';
import { fill } from '../../../platform/shared/evalFormat.ts';
import { toast } from '../../../sdk/patterns/toast/toastStore.ts';
import { savedExperimentKey, savedExperimentsKey, type SavedExperiment } from './savedExperiments.ts';
import { ADK_EXP_DELETED_TOAST, ADK_EXP_DELETE_BODY, ADK_EXP_DELETE_FAILED, ADK_EXP_DELETE_TITLE } from '../../../copy.ts';

export const DeleteExperimentDialog: React.FC<{
  app: string;
  /** The experiment to delete; null keeps the dialog closed. */
  experiment: SavedExperiment | null;
  onClose: () => void;
  /** Runs after the hub confirms the delete (Compare goes back to All runs). */
  onDeleted?: (experiment: SavedExperiment) => void;
}> = ({ app, experiment, onClose, onDeleted }) => {
  const hub = useHubClient();
  const client = useQueryClient();
  const agent = agentId(app);

  const onConfirm = async () => {
    if (!experiment || !hub.deleteEvalExperiment) return;
    const target = experiment;
    const localWrite = beginLocalWrite(['evals'], [agent]);
    try {
      await hub.deleteEvalExperiment(agent, target.id);
      await client.cancelQueries({ queryKey: savedExperimentKey(agent, target.id), exact: true });
      // Clear `?saved=<id>` via `onDeleted` before pruning list/detail cache so the still-mounted view never
      // falls through to `useSavedExperiment` and refetches a deleted record.
      onDeleted?.(target);
      client.setQueryData<EvalExperimentRecord[]>(savedExperimentsKey(agent), (prev) =>
        prev ? prev.filter((e) => e.experiment_id !== target.id) : prev,
      );
      client.removeQueries({ queryKey: savedExperimentKey(agent, target.id), exact: true, type: 'inactive' });
      // Defer a second sweep past the React commit of `onDeleted` so an observer active during delete is removed
      // once disabled/unmounted without ever triggering a 404 refetch.
      setTimeout(() => {
        client.removeQueries({ queryKey: savedExperimentKey(agent, target.id), exact: true, type: 'inactive' });
      }, 0);
      void invalidateDomains(client, hub, ['evals'], {
        agents: [agent],
        localWrite,
        evalScope: 'experiments',
      });
      toast.show(fill(ADK_EXP_DELETED_TOAST, { name: target.name }), { variant: 'inverse' });
    } catch (err) {
      toast.show(fill(ADK_EXP_DELETE_FAILED, { name: target.name, message: err instanceof Error ? err.message : String(err) }), {
        variant: 'inverse',
      });
    } finally {
      localWrite.cancel();
    }
  };

  return (
    <DeleteConfirmDialog
      open={experiment !== null}
      onClose={onClose}
      onConfirm={() => void onConfirm()}
      title={experiment ? fill(ADK_EXP_DELETE_TITLE, { name: experiment.name }) : undefined}
      body={ADK_EXP_DELETE_BODY}
      animation="fade"
    />
  );
};

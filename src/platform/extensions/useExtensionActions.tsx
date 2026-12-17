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

/**
 * Local-only extension-scoped actions runner (routes 17x and 18x): lists an extension's own actions without an agent
 * row, opens ACC's native `FormDialog` to confirm before execution, runs the action locally, and refreshes extension
 * panels immediately on completion. Remote hubs never expose or run extension-scoped actions.
 */
import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '../../ui/foundation/Button.tsx';
import { hubKeys, staleFor, type AgentActionResult, type AgentActionSpec } from '../../hub/index.ts';
import { useHubClient } from '../query/index.ts';
import { useCapabilities } from '../shared/capabilitiesStore.ts';
import { ADK_TONAL_ON_DIALOG, FormDialog } from '../shared/fields.tsx';
import { fill } from '../shared/evalFormat.ts';
import { ActionParamFields, useActionParams } from '../fleet/ActionParamFields.tsx';
import { actionFailure, dialogParams } from '../fleet/agentActionsModel.ts';
import type { Outcome } from '../fleet/AgentActions.tsx';
import type { PanelBlockActionFor } from './AgentPanelBlocks.tsx';
import {
  ADK_FLEET_ACTION_DONE,
  BUTTON_CANCEL,
  accExtensionActionConfirmDefault,
} from '../../copy.ts';

const ExtensionActionDialog: React.FC<{
  id: string;
  label: string;
  action: AgentActionSpec;
  initialParams?: Record<string, string>;
  busy: boolean;
  onCancel: () => void;
  onRun: (params: Record<string, string>) => void;
}> = ({ id, label, action, initialParams, busy, onCancel, onRun }) => {
  const lockedKeys = new Set(Object.keys(initialParams ?? {}));
  const remainingSpec: AgentActionSpec =
    lockedKeys.size > 0 && action.params
      ? { ...action, params: action.params.filter((p) => !lockedKeys.has(p.name)) }
      : action;
  const params = useActionParams(remainingSpec);
  const question = action.confirm || accExtensionActionConfirmDefault(action.title, label);
  return (
    <FormDialog
      id={id}
      open
      onClose={onCancel}
      width={420}
      title={action.title}
      lead={<p>{question}</p>}
      onSubmit={() => !params.blocked && !busy && onRun({ ...(initialParams ?? {}), ...params.body })}
      actions={
        <>
          <Button id={`${id}-cancel`} type="button" variant="on-surface" size="ui-small" onClick={onCancel}>
            {BUTTON_CANCEL}
          </Button>
          <Button
            id={`${id}-confirm`}
            type="submit"
            variant="tonal-kit"
            size="ui-small"
            className={ADK_TONAL_ON_DIALOG}
            disabled={params.blocked || busy}
          >
            {action.title}
          </Button>
        </>
      }
    >
      {dialogParams(remainingSpec).length > 0 && (
        <div className="flex flex-col gap-3">
          <ActionParamFields id={id} action={remainingSpec} params={params} />
        </div>
      )}
    </FormDialog>
  );
};

export interface ExtensionActionRunner {
  actions: AgentActionSpec[];
  running: string | null;
  outcome: Outcome | null;
  blockAction: PanelBlockActionFor;
  dialog: React.ReactNode;
}

/**
 * Lists and executes local-only extension-scoped actions (`GET/POST /api/v1/extensions/{ext}/actions[/{action}]`).
 * Always prompts with `FormDialog` when an action is destructive, declares `confirm`, or declares parameters.
 */
export function useExtensionActionRunner(
  extension: string,
  label: string,
  id: string,
  { enabled = true, onAfterAction }: { enabled?: boolean; onAfterAction?: () => void } = {},
): ExtensionActionRunner {
  const hub = useHubClient();
  const caps = useCapabilities();
  const queryClient = useQueryClient();
  const localOnly = enabled && Boolean(extension) && !caps.isRemote;

  const list = useQuery({
    queryKey: hubKeys.extensionActions(extension),
    queryFn: ({ signal }) => hub.listExtensionActions(extension, signal),
    staleTime: staleFor('actions'),
    enabled: localOnly,
    refetchOnWindowFocus: false,
    retry: false,
  });

  const [asking, setAsking] = useState<{ action: AgentActionSpec; initialParams?: Record<string, string> } | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [running, setRunning] = useState<string | null>(null);

  const run = useMutation<AgentActionResult, unknown, { action: AgentActionSpec; params: Record<string, string>; confirmed: boolean }>({
    mutationFn: ({ action, params, confirmed }) =>
      hub.runExtensionAction(extension, action.id, params, undefined, { confirmed }),
    onMutate: ({ action }) => {
      setRunning(action.id);
      setOutcome(null);
    },
    onSuccess: (result, { action }) => {
      setOutcome({
        tone: 'ok',
        text: result.message || fill(ADK_FLEET_ACTION_DONE, { action: action.title }),
        ...(result.state ? { state: result.state } : {}),
        ...(result.notice ? { notice: result.notice } : {}),
      });
      void queryClient.invalidateQueries({ queryKey: hubKeys.extensionActions(extension) });
      void queryClient.invalidateQueries({ queryKey: hubKeys.extensionPages(extension), exact: true });
      onAfterAction?.();
    },
    onError: (err, { action }) => {
      const failure = actionFailure(err, action, label);
      setOutcome({ tone: 'error', text: failure.message });
    },
    onSettled: () => setRunning(null),
  });

  const actions = localOnly ? (list.data?.actions ?? []).filter((a) => a.result !== 'job') : [];
  const choose = (action: AgentActionSpec, prefilledParams?: Record<string, string>) => {
    const provided = prefilledParams ?? {};
    const unfilledParams = dialogParams(action).filter((p) => !(p.name in provided));
    const needsConfirm = Boolean(action.destructive || action.confirm || unfilledParams.length > 0);
    if (needsConfirm) {
      setAsking({ action, initialParams: prefilledParams });
    } else {
      run.mutate({ action, params: provided, confirmed: false });
    }
  };

  const blockAction: PanelBlockActionFor = (ref) => {
    const found = actions.find((a) => a.id === ref.id);
    if (!found) return null;
    return {
      label: ref.label || found.title,
      ...(ref.variant ? { variant: ref.variant } : {}),
      run: () => {
        if (running !== null) return;
        choose(found, ref.params);
      },
    };
  };

  const dialog = asking ? (
    <ExtensionActionDialog
      key={`${asking.action.id}-${JSON.stringify(asking.initialParams ?? {})}`}
      id={`${id}-dialog`}
      label={label}
      action={asking.action}
      initialParams={asking.initialParams}
      busy={running !== null}
      onCancel={() => setAsking(null)}
      onRun={(params) => {
        const chosen = asking.action;
        setAsking(null);
        run.mutate({
          action: chosen,
          params,
          confirmed: Boolean(chosen.destructive || chosen.confirm),
        });
      }}
    />
  ) : null;

  return { actions, running, outcome, blockAction, dialog };
}

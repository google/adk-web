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
 * "Make an eval case" on a trace: in local Builder mode with a writable hub, developers can
 * save the trace directly into an existing or new dataset via `agents-cli eval dataset add-case`,
 * or copy/download the JSON as a fallback.
 */
import React, { useMemo, useState } from 'react';
import { Button } from '../../ui/foundation/Button.tsx';
import { GetCodeSnippet } from '../../ui/shared/GetCodeSnippet.tsx';
import { ADK_TONAL_ON_DIALOG, FormDialog } from '../../platform/shared/fields.tsx';
import { useApp, useParams } from '../../platform/core/state.ts';
import { useCapabilities } from '../../platform/shared/capabilitiesStore.ts';
import { useHubClient } from '../../platform/query/index.ts';
import type { AtifModel } from '../../platform/traces/atifModel.ts';
import { EVAL_DATASET_DIR, evalCaseOfTrace, evalDatasetJsonOf, type TraceEvalCase } from './traceEvalCase.ts';
import { SaveToDatasetDialog } from '../../platform/evals/SaveToDatasetDialog.tsx';
import {
  ACC_DATASET_SAVE_ACTION,
  ACC_TRACES_MAKE_EVAL_CLOSE,
  ACC_TRACES_MAKE_EVAL_DOWNLOAD,
  ACC_TRACES_MAKE_EVAL_LEAD,
  ACC_TRACES_MAKE_EVAL_NONE,
  ACC_TRACES_MAKE_EVAL_RUN,
  ACC_TRACES_MAKE_EVAL_SAVE_AS,
  ACC_TRACES_MAKE_EVAL_TITLE,
  accTracesMakeEvalRunCmd,
} from '../../copy.ts';

function sessionDataOfEvalCase(app: string, traceId: string, evalCase: TraceEvalCase): Record<string, unknown> {
  const events: Record<string, unknown>[] = [];
  const pushTurn = (
    userText: string,
    toolCalls: readonly { name: string; args: Record<string, unknown> }[] | undefined,
    responseText: string | undefined,
  ) => {
    events.push({
      author: 'user',
      content: { role: 'user', parts: [{ text: userText }] },
    });
    for (const call of toolCalls ?? []) {
      events.push({
        author: app || 'agent',
        content: { role: 'model', parts: [{ functionCall: { name: call.name, args: call.args } }] },
      });
    }
    if (responseText) {
      events.push({
        author: app || 'agent',
        content: { role: 'model', parts: [{ text: responseText }] },
      });
    }
  };

  if (evalCase.agent_data?.turns?.length) {
    evalCase.agent_data.turns.forEach((turn, i) => {
      const userText = turn.events[0]?.content.parts.map((p) => p.text).join('\n') ?? '';
      const ref = evalCase.reference.turns?.[i];
      const responseText = ref?.response?.parts.map((p) => p.text).join('\n');
      pushTurn(userText, ref?.tool_calls, responseText);
    });
  } else if (evalCase.prompt) {
    const userText = evalCase.prompt.parts.map((p) => p.text).join('\n');
    const responseText = evalCase.reference.response?.parts.map((p) => p.text).join('\n');
    pushTurn(userText, evalCase.reference.tool_calls, responseText);
  }

  return {
    id: traceId,
    appName: app || 'agent',
    userId: 'user',
    state: {},
    events,
  };
}

export const MakeEvalCaseDialog: React.FC<{
  id: string;
  open: boolean;
  onClose: () => void;
  model: AtifModel;
  traceId: string;
  app?: string;
}> = ({ id, open, onClose, model, traceId, app: appProp }) => {
  const routeApp = useApp();
  const app = appProp || routeApp;
  const { params } = useParams();
  const caps = useCapabilities({ params });
  const hub = useHubClient();

  const evalCase = useMemo(() => evalCaseOfTrace(model, traceId), [model, traceId]);
  const json = useMemo(() => (evalCase ? evalDatasetJsonOf(evalCase) : ''), [evalCase]);
  const path = evalCase ? `${EVAL_DATASET_DIR}/${evalCase.eval_case_id}.json` : '';
  const [downloaded, setDownloaded] = useState(false);
  const [saveOpen, setSaveOpen] = useState(false);

  const canSaveDirect = Boolean(evalCase && app && caps.canWrite && !caps.isRemote && hub.addEvalDatasetCase);
  const sessionData = useMemo(
    () => (evalCase ? sessionDataOfEvalCase(app, traceId, evalCase) : undefined),
    [app, traceId, evalCase],
  );

  const download = () => {
    if (!evalCase) return;
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${evalCase.eval_case_id}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setDownloaded(true);
  };

  return (
    <>
      <FormDialog
        id={id}
        open={open && !saveOpen}
        onClose={onClose}
        title={ACC_TRACES_MAKE_EVAL_TITLE}
        lead={<p>{evalCase ? ACC_TRACES_MAKE_EVAL_LEAD : ACC_TRACES_MAKE_EVAL_NONE}</p>}
        width={720}
        actions={
          <>
            <Button id={`${id}-close`} type="button" variant="on-surface" size="ui-small" onClick={onClose}>
              {ACC_TRACES_MAKE_EVAL_CLOSE}
            </Button>
            {evalCase && (
              <Button
                id={`${id}-download`}
                type="button"
                variant={canSaveDirect ? 'on-surface' : 'tonal-kit'}
                size="ui-small"
                className={canSaveDirect ? undefined : ADK_TONAL_ON_DIALOG}
                data-downloaded={downloaded || undefined}
                onClick={download}
              >
                {ACC_TRACES_MAKE_EVAL_DOWNLOAD}
              </Button>
            )}
            {canSaveDirect && (
              <Button
                id={`${id}-save-dataset`}
                type="button"
                variant="tonal-kit"
                size="ui-small"
                className={ADK_TONAL_ON_DIALOG}
                onClick={() => setSaveOpen(true)}
              >
                {ACC_DATASET_SAVE_ACTION}
              </Button>
            )}
          </>
        }
      >
        {evalCase && (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <p className="body-medium text-ui-on-surface">{ACC_TRACES_MAKE_EVAL_SAVE_AS}</p>
              <GetCodeSnippet language="json" label={path} code={json} bounded />
            </div>
            <div className="flex flex-col gap-2">
              <p className="body-medium text-ui-on-surface">{ACC_TRACES_MAKE_EVAL_RUN}</p>
              <GetCodeSnippet language="shell" code={accTracesMakeEvalRunCmd(path)} />
            </div>
          </div>
        )}
      </FormDialog>
      {canSaveDirect && evalCase && (
        <SaveToDatasetDialog
          id={`${id}-save-dialog`}
          app={app}
          open={saveOpen}
          onClose={() => {
            setSaveOpen(false);
            onClose();
          }}
          sessionData={sessionData}
          defaultCaseId={evalCase.eval_case_id}
          tags={['trace']}
        />
      )}
    </>
  );
};

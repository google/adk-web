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
 * "Add BigQuery history ›" on the source line opens this: what BigQuery adds, what it costs, and the
 * one command. It never turns anything on itself; "Mark as provisioned" tells the page the command ran.
 */
import React from 'react';
import { Button } from '../../../ui/foundation/Button.tsx';
import { Icon } from '../../../styles/Icons.tsx';
import { cn } from '../../../lib/utils.ts';
import { ACC_TEXT_ACTION } from '../../../ui/shared/hoverInk.ts';
import { GetCodeSnippet } from '../../../ui/shared/GetCodeSnippet.tsx';
import { ADK_TONAL_ON_DIALOG, FormDialog } from '../../../platform/shared/fields.tsx';
import {
  ADK_TRACES_UPGRADE_BODY,
  ADK_TRACES_UPGRADE_CMD,
  TRACES_LIST_ADD_BIGQUERY,
  TRACES_LIST_BIGQUERY_CLOSE,
  TRACES_LIST_BIGQUERY_DONE,
  TRACES_LIST_BIGQUERY_RUN,
  TRACES_LIST_BIGQUERY_TITLE,
} from '../../../copy.ts';

/** The source line's text action: the label on a 28px pill beside Body S, then a muted chevron. */
export const BigQueryAction: React.FC<{ id: string; onClick: () => void }> = ({ id, onClick }) => (
  <button id={id} type="button" onClick={onClick} className={cn(ACC_TEXT_ACTION, '!h-7 -my-1 body-small')}>
    {TRACES_LIST_ADD_BIGQUERY}
    <Icon size={20} className="shrink-0 text-ui-on-surface-variant" aria-hidden>
      chevron_right
    </Icon>
  </button>
);

export const BigQueryDialog: React.FC<{
  id: string;
  open: boolean;
  env: string;
  project: string;
  onClose: () => void;
  onProvisioned: () => void;
}> = ({ id, open, env, project, onClose, onProvisioned }) => (
  <FormDialog
    id={id}
    open={open}
    onClose={onClose}
    title={TRACES_LIST_BIGQUERY_TITLE.split('{env}').join(env)}
    lead={<p>{ADK_TRACES_UPGRADE_BODY.split('{project}').join(project)}</p>}
    onSubmit={onProvisioned}
    actions={
      <>
        <Button id={`${id}-close`} type="button" variant="on-surface" size="ui-small" onClick={onClose}>
          {TRACES_LIST_BIGQUERY_CLOSE}
        </Button>
        <Button id={`${id}-done`} type="submit" variant="tonal-kit" size="ui-small" className={ADK_TONAL_ON_DIALOG}>
          {TRACES_LIST_BIGQUERY_DONE}
        </Button>
      </>
    }
  >
    <div className="flex flex-col gap-2">
      <p className="body-medium text-ui-on-surface">{TRACES_LIST_BIGQUERY_RUN}</p>
      <GetCodeSnippet language="shell" code={ADK_TRACES_UPGRADE_CMD.split('{project}').join(project)} />
    </div>
  </FormDialog>
);

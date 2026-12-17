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
 * The dialog of an info action (`result: info`, e.g. Connect over ACP): the extension's title, a paragraph, each block as
 * a snippet with Copy (`GetCodeSnippet`, the Get code frame) with its note under it, then the closing notes. It runs
 * nothing: Close is the only way out besides Escape.
 */
import React from 'react';
import { Button } from '../../ui/foundation/Button.tsx';
import type { AgentActionInfo } from '../../hub/index.ts';
import { GetCodeSnippet } from '../../ui/shared/GetCodeSnippet.tsx';
import { ADK_TONAL_ON_DIALOG, FormDialog } from '../shared/fields.tsx';
import { BUTTON_CLOSE } from '../../copy.ts';

/** Settings files are JSON; anything else is a command. */
const languageOf = (text: string): string => (/^\s*[{[]/.test(text) ? 'json' : 'shell');

export const ActionInfoDialog: React.FC<{ id: string; info: AgentActionInfo; onClose: () => void }> = ({ id, info, onClose }) => (
  <FormDialog
    id={id}
    open
    onClose={onClose}
    width={720}
    title={info.title}
    lead={info.body ? <p>{info.body}</p> : undefined}
    onSubmit={onClose}
    actions={
      <Button id={`${id}-close`} type="submit" variant="tonal-kit" size="ui-small" className={ADK_TONAL_ON_DIALOG} autoFocus>
        {BUTTON_CLOSE}
      </Button>
    }
  >
    <div className="flex flex-col gap-4">
      {info.blocks.map((block, i) => (
        <div key={i} className="flex flex-col gap-1">
          <GetCodeSnippet code={block.text} language={languageOf(block.text)} label={block.label} />
          {block.note && <p className="body-medium text-ui-on-surface-variant">{block.note}</p>}
        </div>
      ))}
      {info.notes?.map((note, i) => (
        <p key={i} className="body-medium text-ui-on-surface-variant">
          {note}
        </p>
      ))}
    </div>
  </FormDialog>
);

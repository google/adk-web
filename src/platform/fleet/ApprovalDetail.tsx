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
 * What a waiting tool call would do, from its approval action's `waiting` entry: who started the run and the input the
 * extension shows (one line, at most 2,000 characters), with a line saying Allow approves all of it when the extension
 * cut it. Home's Approve dialog and the row's Approve dialog both show it before an answer.
 */
import React from 'react';
import type { WaitingApproval } from '../../hub/index.ts';
import { CODE_FONT_FAMILY } from '../../ui/code/codeFont.ts';
import { fill } from '../shared/evalFormat.ts';
import { ADK_FLEET_APPROVAL_DETAIL_LABEL, ADK_FLEET_APPROVAL_STARTED_BY, ADK_FLEET_APPROVAL_TRUNCATED } from '../../copy.ts';

export const ApprovalDetail: React.FC<{ id: string; approval: WaitingApproval }> = ({ id, approval }) => (
  <div id={id} className="flex flex-col gap-2">
    {approval.started_by && (
      <p className="body-small text-ui-on-surface-variant">{fill(ADK_FLEET_APPROVAL_STARTED_BY, { person: approval.started_by })}</p>
    )}
    {approval.detail && (
      <div className="flex flex-col gap-1">
        <span className="body-small text-ui-on-surface-variant">{ADK_FLEET_APPROVAL_DETAIL_LABEL}</span>
        <pre
          id={`${id}-input`}
          className="scroll-thin max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-large bg-[var(--sys-color-code-background)] px-4 py-3 text-[13px] leading-5 text-[color:var(--sys-color-code-primary-text)]"
          style={{ fontFamily: CODE_FONT_FAMILY }}
        >
          {approval.detail}
        </pre>
        {approval.truncated && <p className="body-small text-ui-on-surface-variant">{ADK_FLEET_APPROVAL_TRUNCATED}</p>}
      </div>
    )}
  </div>
);

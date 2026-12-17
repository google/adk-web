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
 * The BigQuery telemetry query dialog the Traces page opens from More (the source and its
 * query are page actions, never a toolbar over the conversations table).
 */
import React from 'react';
import { Button } from '../../ui/foundation/Button.tsx';
import { GetCodeSnippet } from '../../ui/shared/GetCodeSnippet.tsx';
import { ADK_TONAL_ON_DIALOG, FormDialog } from '../../platform/shared/fields.tsx';
import { ACC_TRACES_SWIM_SQL_LEAD, ACC_TRACES_SWIM_SQL_TITLE, BUTTON_DONE } from '../../copy.ts';

export const TracesSqlDialog: React.FC<{
  open: boolean;
  onClose: () => void;
  table: string;
  sql: string;
}> = ({ open, onClose, table, sql }) => (
  <FormDialog
    id="adk-traces-sql-dialog"
    open={open}
    onClose={onClose}
    width={720}
    title={ACC_TRACES_SWIM_SQL_TITLE}
    lead={ACC_TRACES_SWIM_SQL_LEAD}
    actions={
      <Button
        id="adk-traces-sql-done"
        variant="tonal-kit"
        size="ui-small"
        className={ADK_TONAL_ON_DIALOG}
        onClick={onClose}
      >
        {BUTTON_DONE}
      </Button>
    }
  >
    <GetCodeSnippet code={sql} language="sql" label={table} />
  </FormDialog>
);

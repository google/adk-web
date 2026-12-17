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
 * The command dialog: a lifecycle step done in a terminal shows its real command here so
 * `?cli=<step>` opens something that performs the step. Closing drops `cli` from the URL.
 */
import React, { useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button } from '../../ui/foundation/Button.tsx';
import { GetCodeSnippet } from '../../ui/shared/GetCodeSnippet.tsx';
import { ADK_TONAL_ON_DIALOG, FormDialog } from '../shared/fields.tsx';
import { ACC_CLI_LEAD, ACC_CLI_SHELL, ACC_O28_NBA_SCAFFOLD, BUTTON_DONE } from '../../copy.ts';

const CLI_STEPS: Record<string, { title: string; command: string }> = {
  scaffold: { title: ACC_O28_NBA_SCAFFOLD, command: 'agents-cli scaffold enhance .' },
};

export const CliStepDialog: React.FC = () => {
  const [params, setParams] = useSearchParams();
  const key = params.get('cli') ?? '';
  const step = CLI_STEPS[key];
  const close = useCallback(() => {
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      next.delete('cli');
      return next;
    });
  }, [setParams]);

  return (
    <FormDialog
      id="acc-cli-step-dialog"
      open={!!step}
      onClose={close}
      title={step?.title ?? ''}
      lead={ACC_CLI_LEAD}
      actions={
        // A lone footer action is the 36px tonal confirm, surface-dim in dark.
        <Button id="acc-cli-step-dialog-done" variant="tonal-kit" size="ui-small" className={ADK_TONAL_ON_DIALOG} onClick={close}>
          {BUTTON_DONE}
        </Button>
      }
    >
      {step && <GetCodeSnippet language="shell" label={ACC_CLI_SHELL} code={step.command} />}
    </FormDialog>
  );
};

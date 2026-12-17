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

// How a finished eval run opens from its toast ("Eval run finished: 11 of 12 cases passed · Open run"). A job can end
// after its page has gone, and the toast shows wherever the person is (the one toast host), so the shell mounts
// `EvalRunOpener` once and it hands this module a way to navigate: `?run=` on the agent's Eval runs page, which the
// page rewrites to the run's results. Replaces the opener half of the old `evalSnackbarStore.ts`; the toast itself is
// the toast pattern's inverse look (`src/sdk/patterns/toast/`).
import React, { useEffect } from 'react';
import { ROUTES } from '../../../routes.ts';
import { useAppNavigate } from '../../../platform/core/state.ts';

type RunOpener = (agent: string, runId: string) => void;
// Every mounted opener, newest last: the newest one opens, and the one under it takes over when it unmounts.
const openers: RunOpener[] = [];

/** Opens an agent's run; false when no opener is mounted. */
export const openEvalRun = (agent: string, runId: string): boolean => {
  const opener = openers.at(-1);
  if (!opener) return false;
  opener(agent, runId);
  return true;
};

/** Mounted once by the shell: lets a finished run open from its toast on any page. Draws nothing. */
export const EvalRunOpener: React.FC = () => {
  const navigate = useAppNavigate();
  useEffect(() => {
    const opener: RunOpener = (agent, runId) =>
      navigate(ROUTES.DEV_TOOLS_ADK_EVAL_RUNS, { app: agent, run: runId, exp: '', experiment: '', experimentDataset: '', task: '', case: '', trial: '', step: '' });
    openers.push(opener);
    return () => {
      const at = openers.lastIndexOf(opener);
      if (at >= 0) openers.splice(at, 1);
    };
  }, [navigate]);
  return null;
};

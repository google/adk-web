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

import type { AgentRow } from '../../hub/index.ts';
import { isExtensionRow } from '../core/extensionRowsModel.ts';
import { hubAgent } from './agentOverviewQueries.ts';

/**
 * Whether `app` is one of the agents the person's list holds, or the URL's `fleet` and `target` name an extension fleet
 * the list holds a row of. A finished run's agent is never listed, but its link names the fleet it ran in: the extension's
 * hook then decides who may read, and says the same for a run that is hidden and one that is missing.
 */
export function agentInList(rows: readonly AgentRow[], app: string, scope?: { fleet: string | null; target: string | null }): boolean {
  const agent = hubAgent(app);
  if (rows.some((r) => r.agent === agent)) return true;
  return !!scope?.fleet && !!scope.target && rows.some((r) => isExtensionRow(r) && r.fleet === scope.fleet && r.target === scope.target);
}

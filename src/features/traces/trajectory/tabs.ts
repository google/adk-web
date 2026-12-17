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

/** The step detail's tabs per row kind, and the rule that the chosen tab stays while the step changes. */
import type { Row } from './model.ts';

export type DetailTab = 'request' | 'response' | 'tool' | 'usage' | 'raw';

/** `merged`: the lens draws a step as one tool row, so it keeps the model's tabs too. */
export function tabsFor(row: Row, merged: boolean): DetailTab[] {
  if (row.kind === 'user') return ['response', 'usage', 'raw'];
  if (row.kind === 'model' || row.kind === 'reply') return ['request', 'response', 'usage', 'raw'];
  return merged ? ['request', 'response', 'tool', 'usage', 'raw'] : ['tool', 'raw'];
}

const defaultTab = (row: Row): DetailTab => (row.kind === 'tool' ? 'tool' : row.kind === 'reply' || row.kind === 'user' ? 'response' : 'request');

/** The person's tab when this row has it, else the row's own first. */
export const effectiveTab = (chosen: DetailTab | null, row: Row, merged: boolean): DetailTab => {
  const tabs = tabsFor(row, merged);
  return chosen && tabs.includes(chosen) ? chosen : defaultTab(row);
};

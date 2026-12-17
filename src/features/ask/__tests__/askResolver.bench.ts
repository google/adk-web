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

import { bench, describe } from 'vitest';
import { createFakeFleetHubClient } from '../../../hub/testing/index.ts';
import { askAgentsFromRows } from '../../../platform/ask/askFilters.ts';
import { resolveAsk, type AskContext } from '../askResolver.ts';

const scenario = createFakeFleetHubClient({ scenario: 'global', now: Date.UTC(2026, 10, 8) });
const rows = (await scenario.listAgents()).rows;
const bigFleet = askAgentsFromRows(rows);
const bigCtx: AskContext = {
  fleet: bigFleet,
  mode: 'builder',
  readOnly: false,
  realAgents: bigFleet.agents.slice(0, 5).map((a) => a.name),
};

resolveAsk('warm up', bigCtx);

describe('resolveAsk (2,400-agent global fleet)', () => {
  bench('agents over $5k on gke', () => {
    resolveAsk('agents over $5k on gke', bigCtx);
  });
});

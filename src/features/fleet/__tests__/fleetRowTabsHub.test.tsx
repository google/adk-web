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

// A row's tabs come from the hub's route 13 (`hub tabs`, the extension's tabs hook) over HTTP, with the row's own
// fleet and target, never from the sample tabs. The fleet row draws no tabs of its own: its pages are panels, tabs of its Fleet page.
import { describe, expect, it } from 'vitest';
import type { AgentTab, AgentTabsDoc } from '../../../hub/index.ts';
import { createFakeHubClient } from '../../../hub/testing/createFakeHubClient.ts';
import { listAgentTabs as readTabs } from '../../../platform/fleet/fleetTabsSource.ts';

const tab = (over: Partial<AgentTab>): AgentTab => ({
  extension: 'substrate',
  scope: 'user',
  id: 'policy',
  title: 'Policy',
  group: 'operate',
  url: 'https://acli-console.example.run.app/#/policy',
  embed: false,
  startable: false,
  ...over,
});

const FLEET = 'acli-dev/us-central1-a/acli-substrate-poc/acli-substrate';

const doc = (agent: string, list: AgentTab[]): AgentTabsDoc => ({ schema: 'agent-tabs/v1', agent, serving: 'substrate', replaced: [], tabs: list, notes: [] });

describe('route 13 entries', () => {
  it("keeps only the tabs of the extension the row came from", async () => {
    const hub = createFakeHubClient({
      transport: 'http',
      listAgentTabs: async (agent: string) => doc(agent, [tab({ id: 'own' }), tab({ id: 'evil', extension: 'aaa' })]),
    });
    const entries = await readTabs(hub, { agent: 'ana', target: 'substrate', fleet: FLEET, extension: 'substrate' });
    expect(entries.map((e) => e.id)).toEqual(['own']);
  });

  it('keeps only https pages, and whether a tab starts a local server', async () => {
    const hub = createFakeHubClient({
      transport: 'http',
      listAgentTabs: async (agent: string) =>
        doc(agent, [
          tab({ id: 'ok' }),
          tab({ id: 'script', url: 'javascript:alert(1)' }),
          tab({ id: 'plain', url: 'http://acli-console.example.run.app/#/policy' }),
          tab({ id: 'broken', url: 'not a url' }),
          tab({ id: 'studio', url: 'https://localhost:8790/', startable: true }),
        ]),
    });
    const entries = await readTabs(hub, { agent: 'acli-substrate', target: 'substrate', fleet: FLEET });
    expect(entries.map((e) => e.id)).toEqual(['ok', 'studio']);
    expect(entries.map((e) => [e.extension, e.startable])).toEqual([
      ['substrate', false],
      ['substrate', true],
    ]);
  });
});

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

// Two local repos of one agent name are two agent groups, each with its repo; one repo (or a deployed row) adds none.
import { describe, expect, it } from 'vitest';
import type { AgentRow } from '../../../hub/index.ts';
import { withPageRepo } from '../../../hub/HttpHubClient.ts';
import { agentGroupsOf, groupKey, groupRowsByAgent } from '../../../platform/fleet/allAgentsModel.ts';

const local = (agent: string, repo: string): AgentRow => ({
  agent,
  target: 'local',
  where: repo,
  repo,
  state: 'not deployed',
  you_can: ['view'],
  stage: 'Build',
});

describe('same-name local repos', () => {
  it('list as two groups, each keyed by its repo', () => {
    const groups = agentGroupsOf(groupRowsByAgent([local('bot', '/code/main'), local('bot', '/code/wt'), local('ivy', '/code/ivy')]));
    expect(groups.map((g) => [g.agent, g.repo])).toEqual([['bot', '/code/main'], ['bot', '/code/wt'], ['ivy', undefined]]);
    expect(new Set(groups.map(groupKey)).size).toBe(3);
    expect(groups[0].rows.map((r) => r.repo)).toEqual(['/code/main']);
  });

  it('add no repo when the name is not ambiguous', () => {
    const [group] = agentGroupsOf(groupRowsByAgent([local('bot', '/code/main')]));
    expect(group.repo).toBeUndefined();
  });
});

describe('withPageRepo', () => {
  const search = '#/agents/bot/playground?repo=%2Fcode%2Fwt';
  it('adds the page repo to the page agent core routes', () => {
    expect(withPageRepo('/agents/bot/tabs', search)).toBe('/agents/bot/tabs?repo=%2Fcode%2Fwt');
    expect(withPageRepo('/agents/bot/traces?limit=5', search)).toBe('/agents/bot/traces?limit=5&repo=%2Fcode%2Fwt');
  });
  it('adds it to the local runtime proxy, only when the page carries a repo', () => {
    expect(withPageRepo('/agents/bot/runtime/list-apps', search)).toBe('/agents/bot/runtime/list-apps?repo=%2Fcode%2Fwt');
    expect(withPageRepo('/agents/bot/runtime/pid?x=1', search)).toBe('/agents/bot/runtime/pid?x=1&repo=%2Fcode%2Fwt');
    expect(withPageRepo('/agents/bot/runtime/list-apps', '#/agents/bot')).toBe('/agents/bot/runtime/list-apps');
  });
  it('leaves other agents, a deployed env runtime and pages without repo alone', () => {
    expect(withPageRepo('/agents/ivy/tabs', search)).toBe('/agents/ivy/tabs');
    expect(withPageRepo('/agents/ivy/runtime/list-apps', search)).toBe('/agents/ivy/runtime/list-apps');
    expect(withPageRepo('/agents/bot/envs/prod/runtime/x', search)).toBe('/agents/bot/envs/prod/runtime/x');
    expect(withPageRepo('/agents/bot/tabs', '#/agents/bot')).toBe('/agents/bot/tabs');
  });
});

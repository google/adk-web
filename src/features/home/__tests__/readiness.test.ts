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

import { describe, expect, it } from 'vitest';
import { FLEET_CLOUD_ONLY, buildFleet, type FleetAgent, type FleetEvalFact } from '../../../platform/fleet/fleetModel.ts';
import { LOCAL_APPS, family, fleetMetrics } from '../../fleet/__tests__/fleetFixture.tsx';
import type { HomeFacts } from '../../../platform/fleet/homeFacts.ts';
import { MATURITY_LEVELS, READINESS_RUNGS, agentMaturity, fleetMaturityPicture, fleetReadiness, fleetReadinessFromHubRows } from '../../../platform/fleet/readiness.ts';
import { groupRowsByAgent } from '../../../platform/fleet/allAgentsModel.ts';
import type { AgentRow } from '../../../hub/types.ts';

const NOW = Date.parse('2026-10-21T08:00:00Z');
const APPS = [...LOCAL_APPS, ...FLEET_CLOUD_ONLY];
const agents = buildFleet(LOCAL_APPS, APPS.flatMap(family), fleetMetrics());

const run = (over: Partial<NonNullable<FleetEvalFact['latest']>> = {}): FleetEvalFact => ({
  source: 'hub',
  runs: 2,
  latest: { id: 'run-x', name: 'Run', datasetId: 'ds', passRate: 0.8, passed: 4, total: 5, at: NOW, baselineId: null, delta: null, regressed: 0, improved: 0, revision: '', ...over },
  recent: [],
});

const factsOf = (list: FleetAgent[], evals: HomeFacts['evals'] = {}): HomeFacts => ({ agents: list, evals, sessions: {}, now: NOW });
const rung = (f: HomeFacts, id: string) => fleetReadiness(f).rungs.find((r) => r.id === id)!;

describe('Fleet readiness', () => {
  it('climbs in lifecycle order: Evaluated, Passing, Deployed, In production', () => {
    expect(fleetReadiness(factsOf(agents)).rungs.map((r) => r.id)).toEqual([...READINESS_RUNGS]);
    expect(READINESS_RUNGS).toEqual(['evaluated', 'passing', 'deployed', 'production']);
  });

  it('counts deployed agents with no eval as a gap, and offers the first eval as the next step (a local agent first)', () => {
    const f = factsOf(agents, Object.fromEntries(APPS.map((app) => [app, { source: 'none', runs: 0, latest: null, recent: [] } as FleetEvalFact])));
    const r = fleetReadiness(f);
    expect(rung(f, 'evaluated').done).toBe(0);
    expect(rung(f, 'deployed').done).toBeGreaterThan(0);
    expect(r.next?.rung).toBe('evaluated');
    expect(agents.find((a) => a.app === r.next?.app)?.local).toBe(true);
    expect(r.next?.target).toEqual({ page: 'eval-runs', app: r.next?.app });
  });

  it('a regressed latest run is evaluated but not passing; the next step returns it to baseline', () => {
    const evals = Object.fromEntries(APPS.map((app) => [app, run()]));
    evals.gear_advisor = run({ delta: -17, regressed: 4, baselineId: 'run-w' });
    const f = factsOf(agents, evals);
    expect(rung(f, 'evaluated').done).toBe(agents.length);
    expect(rung(f, 'passing').done).toBe(agents.length - 1);
    expect(fleetReadiness(f).next).toEqual({ rung: 'passing', app: 'gear_advisor', target: { page: 'eval-runs', app: 'gear_advisor' } });
  });

  it('once every agent is evaluated and passing, the next step is to deploy one that is not', () => {
    const evals = Object.fromEntries(APPS.map((app) => [app, run()]));
    const undeployed = { ...agents[0], deployments: [] };
    const f = factsOf([undeployed, ...agents.slice(1)], evals);
    expect(fleetReadiness(f).next).toEqual({ rung: 'deployed', app: undeployed.app, target: { page: 'deployments', app: undeployed.app } });
  });

  it('scores the mean share across rungs, counts complete rungs, and has no next step when every rung is full', () => {
    const evals = Object.fromEntries(APPS.map((app) => [app, run()]));
    const f = factsOf(agents, evals);
    const r = fleetReadiness(f);
    const expected = Math.round((r.rungs.reduce((s, x) => s + x.done / x.total, 0) / r.rungs.length) * 100);
    expect(r.score).toBe(expected);
    expect(r.complete).toBe(r.rungs.filter((x) => x.done === x.total).length);
    const empty = fleetReadiness(factsOf([]));
    expect(empty).toEqual({ rungs: READINESS_RUNGS.map((id) => ({ id, done: 0, total: 0 })), complete: 0, score: 0, next: null });
  });
});

describe('Maturity over hub rows (H35)', () => {
  const r = (over: Partial<AgentRow> & Pick<AgentRow, 'agent' | 'target'>): AgentRow => ({ where: 'p / r', state: 'deployed', state_kind: 'serving', you_can: ['view'], stage: 'Dev', ...over });

  it('counts the rungs an agent has from its rows and eval fact, in ladder order', () => {
    expect(agentMaturity([r({ agent: 'a', target: 'local', state: 'not deployed', state_kind: 'local', stage: 'Build' })])).toEqual({ level: 0, rungs: [] });
    expect(agentMaturity([r({ agent: 'a', target: 'cloud_run', env: 'dev' })], run())).toEqual({ level: 3, rungs: ['evaluated', 'passing', 'deployed'] });
    expect(agentMaturity([r({ agent: 'a', target: 'cloud_run', env: 'prd', stage: 'Prod' })], run({ delta: -5, regressed: 1 })).rungs).toEqual(['evaluated', 'deployed', 'production']);
    expect(agentMaturity([r({ agent: 'a', target: 'cloud_run', env: 'prod', stage: 'Prod' })], run()).level).toBe(MATURITY_LEVELS);
  });

  it("draws the fleet's maturity picture (agents per level and per rung) from the grouped list, unlisted rows left out", () => {
    const rows = [
      r({ agent: 'a', target: 'local', state: 'not deployed', state_kind: 'local', stage: 'Build' }),
      r({ agent: 'b', target: 'cloud_run', env: 'prd', stage: 'Prod' }),
      r({ agent: 'b', target: 'local', state: 'not deployed', state_kind: 'local' }),
      r({ agent: 'c', target: 'cloud_run', state: 'unlisted', state_kind: 'unlisted' }),
    ];
    const pic = fleetMaturityPicture(groupRowsByAgent(rows), { b: run() });
    expect(pic.total).toBe(2);
    expect(pic.byLevel).toEqual([1, 0, 0, 0, 1]);
    expect(pic.rungs.map((x) => [x.id, x.done])).toEqual([['evaluated', 1], ['passing', 1], ['deployed', 1], ['production', 1]]);
  });

  it('excludes Substrate fleet summary rows from maturity total and hub readiness while keeping extension actor rows', () => {
    const where = 'acme / us-central1-a / acli / team-fleet';
    const rows: AgentRow[] = [
      r({ agent: 'team-fleet', kind: 'group', target: 'substrate', extension: 'substrate', where, fleet: where, state: '2 agents', stage: 'Prod' }),
      r({ agent: 'task-d97', kind: 'actor', target: 'substrate', extension: 'substrate', where, fleet: where, state: 'awake', stage: 'Prod' }),
      r({ agent: 'local_bot', target: 'local', state: 'not deployed', state_kind: 'local', stage: 'Build' }),
    ];
    const byAgent = groupRowsByAgent(rows);
    const pic = fleetMaturityPicture(byAgent, {});
    expect(pic.total).toBe(2);
    const readiness = fleetReadinessFromHubRows(byAgent, {});
    expect(readiness.rungs[0]?.total).toBe(2);
    expect(readiness.next).toEqual({ rung: 'evaluated', app: 'local_bot', target: { page: 'eval-runs', app: 'local_bot' } });
  });

  it('reads maturity rungs directly from row.lifecycle when present', () => {
    const maturity = agentMaturity([
      r({
        agent: 'lc_agent',
        target: 'cloud_run',
        env: 'prod',
        stage: 'Prod',
        lifecycle: {
          stage: 'Operate',
          gates: [
            { stage: 'Evaluate', passed: true },
            { stage: 'Ship', env: 'prod', passed: true },
            { stage: 'Operate', env: 'prod', passed: true },
          ],
          blockers: [],
          next_action: null,
          loop: { closes: { done: true }, lap: 2 },
        },
      }),
    ]);
    expect(maturity).toEqual({ level: MATURITY_LEVELS, rungs: ['evaluated', 'passing', 'deployed', 'production'] });
  });
});

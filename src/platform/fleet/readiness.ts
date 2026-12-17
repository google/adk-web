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
 * Home's Fleet readiness ladder: how many agents have each practice ACC supports, in lifecycle order (Evaluate, then
 * Ship), and the one next step that moves the fleet up. Pure, from the same facts as the rest of Home (`facts.ts`):
 *   1. Evaluated: a finished eval run (the hub's eval runs list, or a cloud agent's CI sample).
 *   2. Passing: the newest run holds its baseline (no pass-rate drop, no case that broke).
 *   3. Deployed: a main deployment serving or updating.
 *   4. In production: a prod-tier environment serving or updating (`agentEnvironments`).
 * The next step is the first rung not every agent has, on its first agent without it (local agents first: they run
 * evals here), with the page that does it.
 */
import type { AgentRow } from '../../hub/types.ts';
import { envTierRoleOf } from '../../lib/environment.ts';
import { isListedAgentRow } from '../core/extensionRowsModel.ts';
import { agentEnvironments } from '../../hub/fixtureEnvironments.ts';
import { isDeployedRow } from './allAgentsModel.ts';
import { rowLifecycleOf } from './agentOverviewModel.ts';
import type { FleetAgent, FleetEvalFact } from './fleetModel.ts';
import { evalOf, type HomeFacts, type HomeWorkTarget } from './homeFacts.ts';

export type ReadinessRungId = 'evaluated' | 'passing' | 'deployed' | 'production';

export const READINESS_RUNGS: readonly ReadinessRungId[] = ['evaluated', 'passing', 'deployed', 'production'];

interface ReadinessRung {
  id: ReadinessRungId;
  done: number;
  total: number;
}

interface ReadinessNext {
  rung: ReadinessRungId;
  app: string;
  target: HomeWorkTarget;
}

export interface FleetReadiness {
  rungs: ReadinessRung[];
  /** Rungs every agent has. */
  complete: number;
  /** Mean share across rungs, 0–100, rounded. */
  score: number;
  /** Null when every rung is complete, or there are no agents. */
  next: ReadinessNext | null;
}

/** The agent's eval facts as Home reads them: the hub list's when probed, else `evalOf`. */
const evalFor = (a: FleetAgent, facts: HomeFacts): FleetEvalFact => facts.evals[a.app] ?? evalOf(a, facts);

const LIVE = new Set(['ready', 'updating']);

const HAS: Record<ReadinessRungId, (a: FleetAgent, facts: HomeFacts) => boolean> = {
  evaluated: (a, facts) => !!evalFor(a, facts).latest,
  passing: (a, facts) => {
    const latest = evalFor(a, facts).latest;
    return !!latest && latest.regressed === 0 && (latest.delta ?? 0) >= 0;
  },
  deployed: (a) => a.deployments.some((d) => d.variant === 'main' && !!d.state && LIVE.has(d.state)),
  production: (a) => agentEnvironments(a).some((e) => e.tier === 'prod' && LIVE.has(e.state)),
};

const TARGET: Record<ReadinessRungId, (app: string) => HomeWorkTarget> = {
  evaluated: (app) => ({ page: 'eval-runs', app }),
  passing: (app) => ({ page: 'eval-runs', app }),
  deployed: (app) => ({ page: 'deployments', app }),
  production: (app) => ({ page: 'deployments', app }),
};

// ── Maturity over hub rows: one owner for the ladder's rungs and the maturity picture ─────────────────────────

/** How many rungs an agent can have: the darkest maturity shade. */
export const MATURITY_LEVELS = READINESS_RUNGS.length;

/**
 * One agent's maturity from its agents-list rows and, when read, its eval fact: the readiness rungs it has, in ladder
 * order. The rows stand in for `FleetAgent` so a fleet of thousands reads it from the grouped list (`groupRowsByAgent`)
 * without the per-agent deployment reads: Deployed is any deployed row, In production a deployed row whose resolved
 * environment tier is `prod` (`envTierRoleOf`). No contract rung.
 */
export function agentMaturity(rows: readonly AgentRow[], ev?: FleetEvalFact): { level: number; rungs: ReadinessRungId[] } {
  const rowLc = rowLifecycleOf(rows);
  const latest = ev?.latest ?? null;
  const deployed = rows.filter(isDeployedRow);
  const inProd = deployed.some((r) => envTierRoleOf(r) === 'prod');
  const has: Record<ReadinessRungId, boolean> = rowLc?.stage
    ? {
        evaluated:
          rowLc.gates.some((g) => g.stage === 'Evaluate' && g.passed) ||
          rowLc.stage !== 'Build' ||
          !!latest,
        passing:
          (rowLc.gates.some((g) => g.stage === 'Evaluate' && g.passed) &&
            !rowLc.blockers.some((b) => b.kind === 'gate_failed')) ||
          (!!latest && latest.regressed === 0 && (latest.delta ?? 0) >= 0),
        deployed:
          rowLc.gates.some((g) => g.stage === 'Ship' && g.passed) ||
          rowLc.stage === 'Ship' ||
          rowLc.stage === 'Operate' ||
          deployed.length > 0,
        production:
          rowLc.gates.some((g) => g.stage === 'Operate' && g.passed) ||
          rowLc.stage === 'Operate' ||
          inProd,
      }
    : {
        evaluated: !!latest,
        passing: !!latest && latest.regressed === 0 && (latest.delta ?? 0) >= 0,
        deployed: deployed.length > 0,
        production: inProd,
      };
  const rungs = READINESS_RUNGS.filter((id) => has[id]);
  return { level: rungs.length, rungs };
}

/** The fleet's maturity picture (the Manager's Fleet health reads it): agents per level and per rung. */
interface FleetMaturityPicture {
  total: number;
  /** Agents at each level, 0 (no rung) to `MATURITY_LEVELS` (every rung). */
  byLevel: number[];
  rungs: ReadinessRung[];
}

export function fleetMaturityPicture(
  byAgent: ReadonlyMap<string, readonly AgentRow[]>,
  evals: Readonly<Record<string, FleetEvalFact | undefined>> = {},
): FleetMaturityPicture {
  const byLevel = Array.from({ length: MATURITY_LEVELS + 1 }, () => 0);
  const done: Record<ReadinessRungId, number> = { evaluated: 0, passing: 0, deployed: 0, production: 0 };
  let total = 0;
  for (const [agent, all] of byAgent) {
    const rows = all.filter(isListedAgentRow);
    if (!rows.length) continue;
    total += 1;
    const m = agentMaturity(rows, evals[agent]);
    byLevel[m.level] += 1;
    for (const id of m.rungs) done[id] += 1;
  }
  return { total, byLevel, rungs: READINESS_RUNGS.map((id) => ({ id, done: done[id], total })) };
}

/**
 * The Fleet readiness ladder over `groupRowsByAgent(hubRows)` and `useAgentEvalFacts`: the same rungs, score and next
 * step as `fleetReadiness(facts)`, without per-agent `useFleet` deployment or metrics reads.
 */
export function fleetReadinessFromHubRows(
  byAgent: ReadonlyMap<string, readonly AgentRow[]>,
  evals: Readonly<Record<string, FleetEvalFact | undefined>> = {},
): FleetReadiness {
  const entries: { app: string; local: boolean; has: Set<ReadinessRungId> }[] = [];
  for (const [app, all] of byAgent) {
    const rows = all.filter(isListedAgentRow);
    if (!rows.length) continue;
    const m = agentMaturity(rows, evals[app]);
    entries.push({ app, local: rows.some((r) => r.target === 'local'), has: new Set(m.rungs) });
  }
  const total = entries.length;
  const rungs = READINESS_RUNGS.map((id) => ({ id, done: entries.filter((e) => e.has.has(id)).length, total }));
  const complete = total ? rungs.filter((r) => r.done === total).length : 0;
  const score = total ? Math.round((rungs.reduce((sum, r) => sum + r.done / total, 0) / rungs.length) * 100) : 0;
  const open = total ? rungs.find((r) => r.done < total) : undefined;
  let next: ReadinessNext | null = null;
  if (open) {
    const missing = entries.filter((e) => !e.has.has(open.id));
    const pick = missing.find((e) => e.local) ?? missing[0];
    if (pick) next = { rung: open.id, app: pick.app, target: TARGET[open.id](pick.app) };
  }
  return { rungs, complete, score, next };
}

export function fleetReadiness(facts: HomeFacts): FleetReadiness {
  const agents = facts.agents;
  const total = agents.length;
  const rungs = READINESS_RUNGS.map((id) => ({ id, done: agents.filter((a) => HAS[id](a, facts)).length, total }));
  const complete = total ? rungs.filter((r) => r.done === total).length : 0;
  const score = total ? Math.round((rungs.reduce((sum, r) => sum + r.done / total, 0) / rungs.length) * 100) : 0;
  const open = total ? rungs.find((r) => r.done < total) : undefined;
  let next: ReadinessNext | null = null;
  if (open) {
    const missing = agents.filter((a) => !HAS[open.id](a, facts));
    const pick = missing.find((a) => a.local) ?? missing[0];
    if (pick) next = { rung: open.id, app: pick.app, target: TARGET[open.id](pick.app) };
  }
  return { rungs, complete, score, next };
}

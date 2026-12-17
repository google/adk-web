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
 * The lifecycle ring's view model: one read of the Overview's own model (`agentOverviewModel.ts`: `overviewStages`,
 * `continuousImprovementActive`, `nextBestAction`, from hub facts) that the ring (`LifecycleRing`) and its stage items
 * (`RingStageBlocks`) draw:
 *
 * - The ring segments are the four flywheel stages (`Build`, `Evaluate`, `Ship`, `Operate`), clockwise from 12 o'clock,
 *   matching the onboarding flywheel and the tables' 16px mini flywheel (`AccLifecycleMini`).
 * - Continuous improvement (`improveActive`) closes the return loop from `Operate` back into `Build`.
 * - Each stage counts as one step: `done` stages are whole (share 1), the rest empty (share 0).
 */
import {
  OVERVIEW_STAGE_ORDER,
  lifecycleLoopOf,
  nbaStageOf,
  nextBestAction,
  overviewStages,
  type NextBestAction,
  type OverviewFacts,
  type OverviewStage,
  type OverviewStageId,
} from '../../../../platform/fleet/agentOverviewModel.ts';
import { stageDetail } from '../AgentLifecycle.tsx';
import {
  ACC_OVERVIEW_STAGE_AHEAD,
  ACC_OVERVIEW_STAGE_CURRENT,
  ACC_OVERVIEW_STAGE_DONE,
  ACC_OVERVIEW_STAGE_NA,
  ACC_OVERVIEW_STAGE_SKIPPED,
  ACC_RING_LEAD_AHEAD,
  ACC_RING_LEAD_DONE,
  ACC_RING_LEAD_SKIPPED,
  accRingLeadHere,
  accRingName,
} from '../../../../copy.ts';

export type RingStageId = OverviewStageId;
/** The four stages in loop order, clockwise from the top of the ring: Operate returns to Build. */
export const RING_STAGE_IDS: readonly RingStageId[] = OVERVIEW_STAGE_ORDER;

/** Each stage's glyph, drawn on the ring segments and stage rows. */
export const RING_STAGE_GLYPH: Readonly<Record<RingStageId, string>> = {
  Build: 'build',
  Evaluate: 'fact_check',
  Ship: 'rocket_launch',
  Operate: 'monitoring',
};

export interface RingStep {
  id: string;
  label: string;
  state: 'done' | 'missing' | 'failing';
}

export interface RingStage {
  id: RingStageId;
  label: string;
  glyph: string;
  /** done: finished; current: the agent is here; open: ahead; skipped: passed without doing it. */
  state: 'done' | 'current' | 'open' | 'skipped';
  /** The current stage's next step fails (its gate failed): the only use of the error role. */
  failing: boolean;
  /** The stage's rows: what the model says about it (`stageDetail`), none once finished. */
  steps: readonly RingStep[];
  /** One step per stage: 1 when finished, else 0, of 1. */
  done: number;
  total: number;
  /** How much of the segment is finished, 0 or 1. */
  share: number;
  /** The status at the end of the item's title line. */
  status: string;
  /** One short sentence that says where the agent is in this stage. */
  lead: string;
  /** The page the stage opens (the model's `route`). */
  route: string;
  /** True when the stage does not apply to this entry (no endpoint row). */
  notApplicable?: boolean;
  /** Plain-language note for a not-applicable stage (rendered without a blocker mark). */
  note?: string;
}

export interface RingView {
  agent: string;
  /** Every flywheel stage (`Build`, `Evaluate`, `Ship`, `Operate`), in `RING_STAGE_IDS` order. */
  stages: readonly RingStage[];
  current: RingStageId;
  /** True when the return loop ("Production feeds evals": `loop.closes.done`) is closed. */
  improveActive?: boolean;
  /** Number of production loop iterations completed (`loop.lap`). */
  lap?: number;
  /** The figure's accessible name: "support_agent's development lifecycle: in the Ship stage, 2 of 4 finished". */
  name: string;
  /** The one next best action (`nextBestAction`). */
  next: NextBestAction;
  /** The stage item that holds it (`nbaStageOf`): the stage it works in when skipped; the current one when absent. */
  nextAt?: RingStageId;
}

const STATUS: Record<OverviewStage['state'], string> = {
  done: ACC_OVERVIEW_STAGE_DONE,
  current: ACC_OVERVIEW_STAGE_CURRENT,
  ahead: ACC_OVERVIEW_STAGE_AHEAD,
  skipped: ACC_OVERVIEW_STAGE_SKIPPED,
};

const LEAD: Record<Exclude<RingStage['state'], 'current'>, string> = {
  done: ACC_RING_LEAD_DONE,
  open: ACC_RING_LEAD_AHEAD,
  skipped: ACC_RING_LEAD_SKIPPED,
};

/**
 * A stage's rows: the model's line for it, failing on the current stage whose gate failed or whose line is an attention
 * reason (an error rate, a latency breach, a regression: never a done check beside it).
 */
function stepsOf(stage: OverviewStage): RingStep[] {
  const detail = stageDetail(stage);
  if (!detail) return [];
  const attention = stage.state === 'current' && !!stage.attention;
  const id = attention ? `${stage.id}-attention` : stage.blocker ? `${stage.id}-${stage.blocker.kind}` : `${stage.id}-serving`;
  const state: RingStep['state'] = attention ? 'failing' : !stage.blocker ? 'done' : 'missing';
  return [{ id, label: detail, state }];
}

/** The ring's view of a stage list and its next best action (`ringViewOf`, for tests and hosts that hold both). */
export function ringViewOf(
  agent: string,
  model: readonly OverviewStage[],
  next: NextBestAction,
  improveActive = false,
  lap = 0,
): RingView {
  const stages = model.map((s): RingStage => {
    const steps = stepsOf(s);
    const state: RingStage['state'] = s.state === 'ahead' ? 'open' : s.state;
    const done = s.state === 'done' ? 1 : 0;
    return {
      id: s.id,
      label: s.id,
      glyph: RING_STAGE_GLYPH[s.id],
      state,
      failing: steps.some((st) => st.state === 'failing'),
      steps,
      done,
      total: 1,
      share: done,
      status: s.notApplicable ? ACC_OVERVIEW_STAGE_NA : STATUS[s.state],
      lead: state === 'current' ? accRingLeadHere(agent) : LEAD[state],
      route: s.route,
      ...(s.notApplicable ? { notApplicable: true } : {}),
      ...(s.notApplicable && s.note ? { note: s.note } : {}),
    };
  });
  const here = stages.find((s) => s.state === 'current') ?? stages[0]!;
  const finished = stages.filter((s) => s.state === 'done').length;
  const skipped = stages.filter((s) => s.state === 'skipped').map((s) => s.label);
  return {
    agent,
    stages,
    current: here.id,
    improveActive,
    lap,
    name: accRingName(agent, here.label, finished, stages.length, skipped),
    next,
    nextAt: nbaStageOf(model, next),
  };
}

/** The ring's view of an agent's hub facts: the Overview's 4 stages, return-loop state, and one next best action. */
export const lifecycleRingViewOf = (facts: OverviewFacts): RingView => {
  const loop = lifecycleLoopOf(facts);
  return ringViewOf(facts.agent, overviewStages(facts), nextBestAction(facts), loop.closed, loop.lap);
};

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
 * The lifecycle mini's model: one mini flywheel segment per
 * stage of the Overview's flywheel (Build, Evaluate, Ship, Operate), in the states the Overview's ring draws them: finished
 * behind the stage the agent is in (Evaluate skipped when it was deployed with no eval run),
 * that stage, the rest ahead. Pure: it takes the lifecycle the host read through the
 * Overview's own model (`useAgentLifecycles`: `overviewStages` over the agent's rows and evals) and never derives a stage
 * of its own, so a table's mini flywheel and the agent's Overview always agree.
 */
import { OVERVIEW_STAGE_ORDER, type AgentLifecycle, type OverviewStageId } from '../../../../platform/fleet/agentOverviewModel.ts';
import {
  ACC_OVERVIEW_STAGE_AHEAD,
  ACC_OVERVIEW_STAGE_CURRENT,
  ACC_OVERVIEW_STAGE_DONE,
  ACC_OVERVIEW_STAGE_NA,
  ACC_OVERVIEW_STAGE_SKIPPED,
  accLifecycleMiniStageName,
} from '../../../../copy.ts';

/** A stage's segment: finished, the stage the agent is in, still ahead, or skipped behind it. */
export type LifecycleTrackState = 'done' | 'current' | 'open' | 'skipped';

export interface LifecycleTrack {
  stage: OverviewStageId;
  /** The stage's name, as the ring and the Overview's stage items name it. */
  label: string;
  state: LifecycleTrackState;
  /** Its status in the hover card, in the Overview's words: "Finished", "Current stage", "Not reached", "Skipped". */
  status: string;
}

const STATUS: Record<LifecycleTrackState, string> = {
  done: ACC_OVERVIEW_STAGE_DONE,
  current: ACC_OVERVIEW_STAGE_CURRENT,
  open: ACC_OVERVIEW_STAGE_AHEAD,
  skipped: ACC_OVERVIEW_STAGE_SKIPPED,
};

/** The four segments of a lifecycle, in the ring's order. */
export function lifecycleTracksOf(lifecycle: AgentLifecycle): LifecycleTrack[] {
  return lifecycle.stages.map((s) => {
    const state: LifecycleTrackState = s.state === 'ahead' ? 'open' : s.state;
    return { stage: s.id, label: s.id, state, status: s.notApplicable ? ACC_OVERVIEW_STAGE_NA : STATUS[state] };
  });
}

/** The four segments while the evals a stage waits on are out: every one on the track, no stage claimed. */
export const LIFECYCLE_TRACKS_PENDING: readonly LifecycleTrack[] = OVERVIEW_STAGE_ORDER.map((id) => ({
  stage: id,
  label: id,
  state: 'open',
  status: STATUS.open,
}));

/**
 * The cell's accessible name, in the ring's words: "Lifecycle: in the Evaluate stage, 1 of 4 finished", plus ", Evaluate
 * skipped" for an agent deployed with no eval run.
 */
export const lifecycleMiniName = (lifecycle: AgentLifecycle): string =>
  accLifecycleMiniStageName(lifecycle.current, lifecycle.finished, lifecycle.stages.length, lifecycle.skipped);

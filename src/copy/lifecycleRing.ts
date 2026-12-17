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
 * The Agent Overview's lifecycle ring: the ring's name and hub, the stage items' words, the gear's Lifecycle rows and
 * the ring tuner. Every export name starts `ACC_RING_` or `accRing`, unique across `src/copy/*.ts`.
 */

/** The figure's accessible name: "support_agent's development lifecycle: in the Ship stage, 2 of 5 finished". */
export const accRingName = (agent: string, stage: string, finished: number, total: number, skipped: readonly string[] = []) =>
  `${agent}'s development lifecycle: in the ${stage} stage, ${finished} of ${total} finished${skipped.length ? `, ${skipped.join(' and ')} skipped` : ''}`;

/** Each stage's lead sentence (the tuner's Lead sentence switch). */
export const accRingLeadHere = (agent: string) => `${agent} is here.`;
export const ACC_RING_LEAD_DONE = 'Finished.';
export const ACC_RING_LEAD_AHEAD = 'Not ready yet.';
export const ACC_RING_LEAD_SKIPPED = 'Skipped.';

/** A stage item's rows and its failing status. */
export const accRingSteps = (stage: string) => `${stage} steps`;
export const ACC_RING_STEP_DONE = 'Done';
export const ACC_RING_STEP_MISSING = 'Not done';
export const ACC_RING_STEP_FAILING = 'Failing';


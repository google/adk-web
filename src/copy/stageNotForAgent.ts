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

// The state a Builder stage page shows when it has nothing for the agent in scope (one rule, `adk/ia/accRowApplies.ts`).
// Re-exported from src/copy.ts.

export const accStageNotForAgentTitle = (stage: string, agent: string, runsOn: string) =>
  runsOn ? `${stage} isn’t available for ${agent} (${runsOn})` : `${stage} isn’t available for ${agent}`;
export const accStageGapNoLocalRepo = (stage: string, agent: string) => `${agent} has no local repo here, so it has no ${stage.toLowerCase()}.`;
export const accStageGapViewOnly = (stage: string, agent: string) => `${agent} can only be viewed here, so it has no ${stage.toLowerCase()}.`;
export const accStageGapExtension = (stage: string, agent: string, extension: string) => `${agent} runs on ${extension}, so it has no ${stage.toLowerCase()} here.`;
export const accStageGapNotOffered = (stage: string, agent: string) => `${agent} has no ${stage.toLowerCase()} here.`;
export const ACC_STAGE_GAP_EXTENSION_FALLBACK = 'another extension';
export const ACC_STAGE_GAP_DEFAULT_BODY = 'Pick another agent or clear the filter to view all agents.';
export const ACC_STAGE_CLEAR_FILTER = 'Clear filter';
export const ACC_STAGE_CHECKING = 'Checking what this agent has';

// Policy with no source for the agent (a hub build reports none yet).
export const ACC_POLICY_NONE_TITLE = 'No policy to show';
export const ACC_POLICY_NONE_BODY = "Nothing reports this agent's limits or rules yet.";

// Monitoring's turns, when the read came back without data.
export const ACC_TURNS_READ_FAILED = "Couldn't read monitoring data";
export const ACC_TURNS_READ_DETAILS = 'Details';

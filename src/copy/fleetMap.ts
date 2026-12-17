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

// The Fleet map on Home's Fleet view: one square per agent, by ADLC lifecycle stage or by deployment target.

export const ADK_FLEET_MAP_TITLE = 'Fleet map';

// Columns: the five ADLC stages (Build, Evaluate, Ship, Operate, Improve) and the deployment targets (`target`).
export const ADK_FLEET_MAP_TARGET_LOCAL = 'Local';
export const ADK_FLEET_MAP_TARGET_OTHER = 'Other';
export const ADK_FLEET_MAP_TARGET_NONE = 'No endpoint';

// A column's one concise label, and its empty body copy.

// Health words and tooltip lines.
export const ADK_FLEET_MAP_UNLISTED_REASON = 'No catalog record';
export const ADK_FLEET_MAP_REASON_ERROR_RATE = 'Error rate {rate}%';
export const ADK_FLEET_MAP_REASON_EVAL_REGRESSED = 'Eval regressed';
export const ADK_FLEET_MAP_REASON_TARGET_STATE = '{target} {state}';

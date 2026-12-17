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

// Copy seam for FleetMap hover card, AllAgentsTable pins/recency, and Attention Defer polish.
// Re-exported from src/copy.ts: import from there like any other string.

export const ACC_STATUS_FIX_DEPLOY = 'Open Deployments';
export const ACC_STATUS_FIX_EVAL = 'Open Evaluations';
export const ACC_STATUS_FIX_MONITOR = 'Open Monitoring';
export const ACC_STATUS_FIX_OVERVIEW = 'Open Overview';

export const ACC_FLEET_MAP_CONTACT_OWNERS = 'Contact owners';
/** The Fleet map card's second action: a Gmail draft to the agent's owners, in a new tab. */
export const ACC_FLEET_MAP_EMAIL_OWNERS = 'Email owners';
export const accFleetMapContactSubject = (agent: string, status: string) => `${agent}: ${status}`;
export const accFleetMapOpensNewTab = (action: string) => `${action} (opens in new tab)`;

export const ACC_ATTENTION_DEFER = 'Defer';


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

// Copy for Manager Home Groups, KPI Edit Scope, Pick Key Metrics and Cmd+K Extensions.
// Re-exported from src/copy.ts: keep all export names unique across copy/*.ts.

// ── KPI Edit Scope ───────────────────────────────────────────────────────────────────
export const ACC_KM_DIALOG_LEAD_PAGE = 'Pick the metrics this page tracks';
export const ACC_KM_DIALOG_LEAD_AGENT = 'Select the metrics you want to see for this agent';

// ── Pick Page Key Metrics ──────────────────────────────────────────────────────────────
export const ACC_W3_KPI_FAILED_DEPLOYS = 'Failed deployments';
export const ACC_W3_KPI_AGENTS_TRACES = 'Agents with traces';
export const ACC_W3_KPI_FAILED_TRACES = 'Failed traces';
export const ACC_W3_KPI_AGENTS_MONITORED = 'Agents monitored';
export const ACC_W3_KPI_AGENTS = 'Agents';
export const ACC_W3_KPI_CHAT_READY = 'Ready to chat';
export const ACC_W3_KPI_LATEST_ACTIVITY = 'Latest activity';
// Inspect counts agents with a local repo (deployed ones too), not Home's Local runtime.
export const ACC_W3_KPI_LOCAL_AGENTS = 'Agents with a local repo';
export const ACC_W3_KPI_EVALUATED_AGENTS = 'Agents with evals';
export const ACC_W3_KPI_AVG_PASS = 'Average pass rate';
export const ACC_W3_KPI_AVG_SCORE = 'Average score';
export const ACC_W3_KPI_DATASETS = 'Datasets';
export const ACC_W3_KPI_NO_DATASET = 'Agents without a dataset';

// ── Cmd+K Extension & Fleet Entry Indexing (`adk/ask/`) ──────────────────────────────────────────────────────────
export const ACC_W3_ASK_DETAIL_EXTENSION = 'Extension';
export const accW3AskDetailEntry = (_mode?: string): string => 'Extension page';

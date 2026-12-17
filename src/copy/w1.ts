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
 * Copy for KPI cards, the lifecycle ring/cards/mini, and the agent overview.
 * Re-exported from `src/copy.ts`. All export names are verified unique across `src/copy.ts` and `src/copy/*.ts`.
 */

// ── KPI Cards & Key metrics ──

export const accSpark = (span: string) => `Trend: ${span}`;
export const ACC_SPARK_7D = 'last 7 days, by day';
export const accSparkPoint = (point: string, value: string) => `${point}: ${value}`;

// ── Lifecycle stage blocks ([lifecycle one card]) ──────────────────────────────────────

// ── Mini track hover card ([mini track ring], [lifecycle sizes]) ──────────────────
export const accMiniTitle = (stage: string) => `In the ${stage} stage`;

// ── Agent Overview: Owner & CLI next best action ([owner section], [next best actions]) ──
export const ACC_O28P_CHAT = 'Chat';
export const ACC_O28P_EMAIL = 'Email';
export const ACC_O28P_CHAT_HINT = 'Open Google Chat and copy their address';
export const ACC_O28P_EMAIL_HINT = 'Open a Gmail draft to them';
export const ACC_O28P_CHAT_COPIED = 'Address copied. Paste it in New chat.';
export const accAgentOwnerRole = (team: string) => `${team} team`;

export const ACC_CLI_LEAD = 'Run this in the agent’s folder.';
export const ACC_CLI_SHELL = 'Shell';
export const ACC_O28_NBA_SCAFFOLD = 'Add Agents CLI to the project';
export const accAgentCopyCommandFor = (label: string) => `Copy command: ${label}`;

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

// Copy strings for sample fleet scenarios.
// Re-exported from src/copy.ts: import it from there like any other string.

// ─── Scenarios: the sample fleet's sizes ────────────────────────────────────────
/**
 * The gear's Data row: the live hub or a sample fleet. Its submenu holds Live hub, then
 * Sample fleet and, while a sample fleet is on, Agents you own, each a nested submenu.
 */
export const ACC_SCALE_DATA_LABEL = 'Data';
export const ACC_SCALE_LIVE_HUB = 'Live hub';
export const ACC_SCALE_SCENARIO_LABEL = 'Sample fleet';
/** Each scenario's name in the gear; the size follows it as the supporting line. */
export const ACC_SCALE_SCENARIO_ONE = 'First agent';
export const ACC_SCALE_SCENARIO_SMALL = 'Small team';
export const ACC_SCALE_SCENARIO_GROWING = 'Growing org';
export const ACC_SCALE_SCENARIO_ENTERPRISE = 'Enterprise pilot';
export const ACC_SCALE_SCENARIO_GLOBAL = 'Global enterprise';
/** "120 agents", "1 agent". */
export const accScaleAgents = (n: number) => `${n.toLocaleString('en-US')} ${n === 1 ? 'agent' : 'agents'}`;
/** The Data submenu's "Agents you own", shown while a sample fleet is on (the hub has no owners). */
export const ACC_SCALE_OWNED_LABEL = 'Agents you own';
export const accScaleOwnedChoice = (n: number) => (n === 0 ? 'None' : accScaleAgents(n));

// ─── Sample fleet notes ─────────────────────────────────────────────────────────
/** The note under a sample agents list (agents-list/v1 `notes`). */
export const accScaleListNote = (scenario: string, agents: number) =>
  `Sample fleet: ${scenario}, ${accScaleAgents(agents)}. Owner, team, description, ADK version, model, spend, and check-in are sample fields the hub doesn’t serve yet.`;
/** A read on a sample agent that has no runtime or hub record behind it. */
export const accScaleNoRuntime = (agent: string) => `${agent} is a sample agent: it has no runtime or deployed resource to read.`;
/** The Graph tab's note on a sample agent (`sample-agent` cause), in place of "Not an ADK runtime". */
export const ACC_SCALE_GRAPH_NO_RUNTIME = 'Sample agent: no runtime, so only the root is shown.';

// ─── Sample row details: one `details` line per field the hub lacks ─────────────
/** `Data: Sample` marks every sample row. Read these labels to find a GAP field on a row; never match the value text. */
export const ACC_SCALE_DETAIL_DATA = 'Data';
export const ACC_SCALE_DETAIL_DATA_SAMPLE = 'Sample';
/** `owner`, `team`, `description` on agents-list rows. */
export const ACC_SCALE_DETAIL_OWNER = 'Owner';
export const ACC_SCALE_DETAIL_TEAM = 'Team';
export const ACC_SCALE_DETAIL_DESCRIPTION = 'Description';
/** `adk_version`, `model`, `last_check_in`. */
export const ACC_SCALE_DETAIL_ADK = 'ADK version';
export const ACC_SCALE_DETAIL_MODEL = 'Model';
export const ACC_SCALE_DETAIL_CHECK_IN = 'Last check-in';
/** Spend per agent. */
export const ACC_SCALE_DETAIL_SPEND = 'Spend this month';
export const ACC_SCALE_DETAIL_INCIDENTS = 'Open security incidents';
/** The account the furthest deployment runs as, as `agents-cli deploy` resolves it (no agents-list field yet). */
export const ACC_SCALE_DETAIL_IDENTITY = 'Identity';
/**
 * The runtime's request p95 over the last 7 days, on a deployed agent whose telemetry has no per-turn latency
 * (BigQuery's `trajectory_summaries`), so the agents table still shows one.
 */
export const ACC_SCALE_DETAIL_P95 = 'p95 latency';
/** The Owner value on an agent the signed-in person owns when the session names no email. */
export const ACC_SCALE_OWNER_YOU = 'You';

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

// User-facing copy for the SDK focus family (`src/sdk/core/focus/`): grid focus, spatial focus and focus recovery,
// and their gallery demo. Re-exported from src/copy.ts at merge: keep all export names unique across copy/*.ts. SDK
// code imports this file directly, never the src/copy.ts barrel.

// ── Grid Focus Demo ────────────────────────────────────────────────────────────────────────────────────────────
export const SDK_DEMO_GRID_TITLE = 'Grid focus, spatial focus and focus recovery';
export const SDK_DEMO_GRID_HEADING = 'Grid';
export const SDK_DEMO_GRID_LABEL = 'Agent squares';
export const SDK_DEMO_GRID_FLEET_KEYS = 'Fleet map keys';
export const sdkDemoGridCell = (index: number, paused: boolean) => (paused ? `Agent ${index}, paused` : `Agent ${index}`);
export const sdkDemoGridActive = (row: number, col: number) => `Active: row ${row}, column ${col}`;
export const SDK_DEMO_GRID_NONE = 'Active: none yet';

// ── Spatial Focus Demo ─────────────────────────────────────────────────────────────────────────────────────────
export const SDK_DEMO_SPATIAL_HEADING = 'Spatial';
export const SDK_DEMO_SPATIAL_LABEL = 'Board of notes';
export const SDK_DEMO_SPATIAL_NOTES = {
  intake: 'Intake',
  triage: 'Triage',
  billing: 'Billing',
  refunds: 'Refunds',
  escalate: 'Escalate',
  archive: 'Archive',
} as const;

// ── Focus Recovery Demo ────────────────────────────────────────────────────────────────────────────────────────
export const SDK_DEMO_RECOVERY_HEADING = 'Recovery';
export const SDK_DEMO_RECOVERY_LABEL = 'Open tasks';
export const SDK_DEMO_RECOVERY_TASKS = {
  review: 'Review the failed run',
  rotate: 'Rotate the API key',
  tune: 'Tune the eval threshold',
  share: 'Share the trace',
} as const;
export const SDK_DEMO_RECOVERY_DONE = 'Done';
export const sdkDemoRecoveryDone = (label: string) => `Done: ${label}`;
export const SDK_DEMO_RECOVERY_RESET = 'Reset tasks';
export const SDK_DEMO_RECOVERY_EMPTY = 'No open tasks.';

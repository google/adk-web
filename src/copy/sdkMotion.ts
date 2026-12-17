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

// User-facing copy for the SDK motion family (`src/sdk/core/motion/`, lane B08): its gallery demo. The motion
// helpers announce nothing. SDK code imports this file directly, never the src/copy.ts barrel.

// ── Disclosure Demo ──────────────────────────────────────────────────────────────────────────────────────
export const SDK_DEMO_DISCLOSURE_TITLE = 'Disclosure, accordion and find in page';
export const SDK_DEMO_DISCLOSURE_TRIGGER = 'Run details';
export const SDK_DEMO_DISCLOSURE_BODY =
  'The last run finished in 42 seconds and used 3 tools. Search the page for "checkpoint" while this is closed: find in page opens it.';
export const SDK_DEMO_DISCLOSURE_SECRET = 'Saved checkpoint: run 18, step 4.';
export const SDK_DEMO_ACCORDION_LABEL = 'Agent settings';
export const SDK_DEMO_ACCORDION_ITEMS = {
  model: { title: 'Model', body: 'Uses the default model for this project. Change it in the agent settings.' },
  tools: { title: 'Tools', body: 'Search, a calculator and the ticket lookup are on. Each call is logged.' },
  memory: { title: 'Memory', body: 'Keeps the last 20 turns. Older turns are summarized before each reply.' },
  billing: { title: 'Billing', body: 'Billing is managed by your organization.' },
} as const;
export const SDK_DEMO_ACCORDION_SINGLE = 'One open at a time';
export const SDK_DEMO_REDUCED_MOTION = 'Reduced motion';
export const SDK_DEMO_FOLD_QUICK = 'Quick fold';
export const SDK_PANEL_PHASES = { open: 'Open', closing: 'Closing', closed: 'Closed' } as const;
export const sdkDemoPanelPhase = (phase: string) => `Panel state: ${phase}`;

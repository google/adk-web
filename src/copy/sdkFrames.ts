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

// User-facing copy for the SDK's page-frame patterns (`src/sdk/patterns/`: section-header, page-header, empty-state,
// panel), their gallery demos, and frame fixes. Re-exported from src/copy.ts: keep all export
// names unique across copy/*.ts. SDK code imports this file directly, never the src/copy.ts barrel.

// ── Product: frame fixes ───────────────────────────────────────────────────────────────────────────────────────────
/** Builder Home's Key metrics with nothing reported: its one call to action opens the Data sources page. */
export const ACC_KM_EMPTY_SET_UP_SOURCES = 'Set up data sources';

/**
 * The fleet card's Agents fold: awake, then with issues (never "need attention"), the
 * same count as its status line and the fleet table's Attention cell.
 */
export const accExtDrawerAgentsIssuesSummary = (awake: number, issues: number, none: string): string => {
  const parts = [awake > 0 ? `${awake} awake` : null, issues > 0 ? `${issues} with issues` : null].filter(Boolean);
  return parts.length > 0 ? parts.join(', ') : none;
};
/** A bound extension card's subtext: its connected agents, then how many have issues (the state replaces no pill). */
export const accExtDrawerBoundIssues = (agents: number, issues: number): string =>
  `${agents === 1 ? '1 connected agent' : `${agents} connected agents`}, ${issues} with issues`;
/** A bound extension card's Agents fold: with issues first, then ready. */
export const accExtDrawerBoundIssuesSummary = (ready: number, issues: number, none: string): string => {
  const parts = [issues > 0 ? `${issues} with issues` : null, ready > 0 ? `${ready} ready` : null].filter(Boolean);
  return parts.length > 0 ? parts.join(', ') : none;
};

// ── Gallery: section header ────────────────────────────────────────────────────────────────────────────────────────
export const SDK_DEMO_SECTION_HEADER_TITLE = 'Section header';
export const SDK_DEMO_SECTION_AGENTS = 'Agents';
export const SDK_DEMO_SECTION_DRAWER = 'Installed';
export const SDK_DEMO_SECTION_ADD = 'Add agent';
export const SDK_DEMO_SECTION_EDIT = 'Edit';
export const SDK_DEMO_SECTION_ADD_SCHEDULE = 'Add schedule';
/** What a screen reader hears for the demo section's total. */
export const sdkDemoSectionCountLabel = (n: number) => (n === 1 ? '1 agent' : `${n} agents`);
export const SDK_DEMO_SECTION_BODY = 'The section body starts one section gap under the title line.';
export const SDK_DEMO_SECTION_NARROW_BODY = 'A narrow column steps the title down one role.';

// ── Gallery: page header ───────────────────────────────────────────────────────────────────────────────────────────
export const SDK_DEMO_PAGE_HEADER_TITLE = 'Page header';
export const SDK_DEMO_PAGE_TITLE = 'Evaluation runs';
export const SDK_DEMO_PAGE_REFRESH = 'Refresh';
export const SDK_DEMO_PAGE_PRIMARY = 'New run';
export const SDK_DEMO_PAGE_ABOUT = 'About';
export const SDK_DEMO_PAGE_SESSION = 'New session';
export const SDK_DEMO_PAGE_COLUMN_TITLE = 'Datasets';
export const SDK_DEMO_PAGE_COLUMN_UNTITLED = 'Sessions';

// ── Gallery: empty state ───────────────────────────────────────────────────────────────────────────────────────────
export const SDK_DEMO_EMPTY_TITLE = 'Empty state';
export const SDK_DEMO_EMPTY_HEADING = 'No evaluation runs yet';
export const SDK_DEMO_EMPTY_BODY = 'Run an evaluation to compare your agent against its cases.';
export const SDK_DEMO_EMPTY_ACTION = 'Run an evaluation';
export const SDK_DEMO_EMPTY_LINE = 'No runs match this filter.';
export const SDK_DEMO_EMPTY_CLEAR = 'Clear the filter';
export const SDK_DEMO_EMPTY_SECTION = 'Section scope';
export const SDK_DEMO_EMPTY_BANNER = 'Banner variant';
export const SDK_DEMO_EMPTY_FILTERED = 'In a card or a filtered table';

// ── Gallery: panel ─────────────────────────────────────────────────────────────────────────────────────────────────
export const SDK_DEMO_PANEL_TITLE = 'Panel';
export const SDK_DEMO_PANEL_VIEWS = 'Panel views';
export const SDK_DEMO_PANEL_DETAILS = 'Details';
export const SDK_DEMO_PANEL_ACTIVITY = 'Activity';
export const SDK_DEMO_PANEL_ROWS = {
  graph: 'Graph',
  trace: 'Trace',
  events: 'Events',
} as const;
export const SDK_DEMO_PANEL_ROW_VALUES = {
  graph: '1 agent, 3 tools',
  trace: '3 runs, last 2.1 s',
  events: '12 events',
} as const;
export const SDK_DEMO_PANEL_ACTIVITY_EMPTY = 'No activity yet.';
export const sdkDemoPanelOpened = (row: string) => `Opened: ${row}`;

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

// User-facing copy for the reorderable connected group patterns (`src/sdk/patterns/metric-grid/` and
// `src/sdk/patterns/connected-cards/`) and their gallery demos. The grip's name, hint, tooltip and the "moved" sentence
// are the kit's (`copy/foundations.ts`), so a Key metrics card and a connected column say the same words. SDK code
// imports this file directly, never the src/copy.ts barrel. Keep every export name unique across copy/*.ts.

// ── metric-grid demo ──────────────────────────────────────────────────────────────────────────────────────────────

export const SDK_DEMO_METRIC_GRID_TITLE = 'Metric grid';
/** Six key metrics of a sample fleet: title, figure and one detail line. */
export const SDK_DEMO_METRIC_GRID_CARDS = [
  { id: 'tokens', title: 'Tokens this month', figure: '13.4B', detail: 'Up 8% on October' },
  { id: 'spend', title: 'Spend this month', figure: '$2.86k', detail: 'Of a $4k budget' },
  { id: 'active', title: 'Active deployments', figure: '4', detail: 'Of 4 cloud agents' },
  { id: 'errors', title: 'Error rate', figure: '0.4%', detail: 'Last 24 hours' },
  { id: 'latency', title: 'Median latency', figure: '1.2s', detail: 'Last 24 hours' },
  { id: 'runs', title: 'Runs today', figure: '1,284', detail: 'Across 12 agents' },
] as const;
export const SDK_DEMO_METRIC_GRID_FEWER = 'Fewer cards';
export const SDK_DEMO_METRIC_GRID_MORE = 'More cards';
export const sdkDemoMetricGridReadout = (order: readonly string[]) => `Order: ${order.join(', ')}`;
export const SDK_DEMO_METRIC_GRID_ADD_CHART = 'Add closing chart';
export const SDK_DEMO_METRIC_GRID_REMOVE_CHART = 'Remove closing chart';
/** The chart that closes the demo's group: it fills the last row and moves like a card. */
export const SDK_DEMO_METRIC_GRID_CHART_TITLE = 'Spend by model';
export const SDK_DEMO_METRIC_GRID_CHART_ROWS = [
  { id: 'large', label: 'Large model', value: '$1.62k', share: 1 },
  { id: 'fast', label: 'Fast model', value: '$0.91k', share: 0.56 },
  { id: 'embed', label: 'Embedding model', value: '$0.33k', share: 0.2 },
] as const;

// ── connected-cards demo ──────────────────────────────────────────────────────────────────────────────────────────

export const SDK_DEMO_CONNECTED_CARDS_TITLE = 'Connected cards';
export const SDK_DEMO_CONNECTED_CARDS_LABEL = 'Runs compared';
/** Three eval runs compared side by side: the column name and two facts. */
export const SDK_DEMO_CONNECTED_CARDS_COLUMNS = [
  { id: 'run-12', label: 'Run 12', score: '0.91', note: 'Baseline' },
  { id: 'run-13', label: 'Run 13', score: '0.94', note: 'New prompt' },
  { id: 'run-14', label: 'Run 14', score: '0.89', note: 'Smaller model' },
] as const;
export const SDK_DEMO_CONNECTED_CARDS_LEAD = 'All runs: 3 compared on 240 cases';
export const sdkDemoConnectedCardsReadout = (order: readonly string[]) => `Order: ${order.join(', ')} (saved for this page)`;
/** Two cards the host frames itself (`frame="host"`): an agent's status beside its links. */
export const SDK_DEMO_CONNECTED_CARDS_HOST_LABEL = 'Agent details';
export const SDK_DEMO_CONNECTED_CARDS_HOST = [
  { id: 'status', label: 'Status', value: 'Running', note: 'Deployed 2 days ago' },
  { id: 'links', label: 'Links', value: '3', note: 'Console, logs and source' },
] as const;

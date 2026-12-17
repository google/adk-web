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

// User-facing copy for the static connected group patterns (`src/sdk/patterns/tile-group/` and
// `src/sdk/patterns/card-stack/`) and their gallery demos. SDK code imports this file directly, never the src/copy.ts
// barrel. Keep every export name unique across copy/*.ts.

// ── tile-group demo ───────────────────────────────────────────────────────────────────────────────────────────────

export const SDK_DEMO_TILE_GROUP_TITLE = 'Tile group';
export const SDK_DEMO_TILE_GROUP_LABEL = 'Run summary';
export const SDK_DEMO_TILE_GROUP_FEWER = 'Fewer tiles';
export const SDK_DEMO_TILE_GROUP_MORE = 'More tiles';
export const SDK_DEMO_TILE_GROUP_WIDTH = 'Group width';

/** The demo's tiles: a name, a figure and one muted line each. */
export const SDK_DEMO_TILE_GROUP_TILES: readonly { id: string; title: string; figure: string; detail: string }[] = [
  { id: 'runs', title: 'Runs', figure: '1,284', detail: '1,190 finished' },
  { id: 'success', title: 'Success rate', figure: '96.2%', detail: 'of finished runs' },
  { id: 'cost', title: 'Median cost', figure: '$0.042', detail: '$53.90 in total' },
  { id: 'duration', title: 'p95 duration', figure: '18.4 s', detail: 'Median 6.1 s' },
  { id: 'tokens', title: 'Tokens', figure: '4.1M', detail: '38% cached' },
  { id: 'errors', title: 'Errors', figure: '12', detail: 'In the last 24 hours' },
];

/** The readout under the demo tiles. */
export const sdkDemoTileGroupReadout = (count: number, columns: number): string =>
  `${count} ${count === 1 ? 'tile' : 'tiles'} on ${columns} ${columns === 1 ? 'column' : 'columns'}`;

// ── card-stack demo ───────────────────────────────────────────────────────────────────────────────────────────────

export const SDK_DEMO_CARD_STACK_TITLE = 'Card stack';
export const SDK_DEMO_CARD_STACK_LABEL = 'Needs attention';
export const SDK_DEMO_CARD_STACK_DONE = 'Mark done';
export const SDK_DEMO_CARD_STACK_DEFER = 'Defer';
export const SDK_DEMO_CARD_STACK_COPY = 'Copy CLI command';
export const SDK_DEMO_CARD_STACK_RESET = 'Bring them back';
export const SDK_DEMO_CARD_STACK_EMPTY = 'Nothing needs attention';
export const SDK_DEMO_CARD_STACK_BODY = 'Show a detail line';

/** Incremental Show more and quiet Show less labels for `CardStack` and progressive lists (never carrying an inline count). */
export const ACC_CARD_STACK_SHOW_MORE = 'Show more';
export const ACC_CARD_STACK_SHOW_LESS = 'Show less';

/** The demo's items: a one-line headline and the page its primary action opens. */
export const SDK_DEMO_CARD_STACK_ITEMS: readonly { id: string; headline: string; cta: string; glyph: string }[] = [
  { id: 'deploy', headline: 'gift_card_agent’s deployment failed', cta: 'Open Deployments', glyph: 'rocket_launch' },
  { id: 'errors', headline: 'checkout_agent’s error rate passed its alert', cta: 'Open Monitoring', glyph: 'monitoring' },
  { id: 'eval', headline: 'refund_agent’s eval pass rate fell 12 points', cta: 'Open Evaluations', glyph: 'checklist' },
  { id: 'cost', headline: 'support_agent’s spend doubled this week', cta: 'Open Monitoring', glyph: 'monitoring' },
  { id: 'latency', headline: 'catalog_search’s p95 latency passed its alert', cta: 'Open Monitoring', glyph: 'monitoring' },
  { id: 'billing', headline: 'billing_agent’s deployment failed', cta: 'Open Deployments', glyph: 'rocket_launch' },
  { id: 'routing', headline: 'case_router’s eval pass rate fell 8 points', cta: 'Open Evaluations', glyph: 'checklist' },
  { id: 'returns', headline: 'returns_agent’s error rate passed its alert', cta: 'Open Monitoring', glyph: 'monitoring' },
  { id: 'order', headline: 'order_status_bot’s deployment failed', cta: 'Open Deployments', glyph: 'rocket_launch' },
  { id: 'triage', headline: 'ticket_triage’s p95 latency passed its alert', cta: 'Open Monitoring', glyph: 'monitoring' },
];

/** The demo's detail line under an item's headline. */
export const SDK_DEMO_CARD_STACK_DETAIL = 'Seen 12 minutes ago in prod';

/** The demo's readout: what the last action did. */
export const sdkDemoCardStackDone = (headline: string): string => `Marked done: ${headline}`;
export const sdkDemoCardStackOpened = (cta: string): string => `Pressed ${cta}`;
export const sdkDemoCardStackMoreAria = (headline: string): string => `More for ${headline}`;
export const sdkDemoCardStackDoneAria = (headline: string): string => `Mark done: ${headline}`;

// ── Product sites drawn through the two patterns (lane F1b) ───────────────────────────────────────────────────────

/** The Traces list's summary tiles, as one group. */
export const ACC_TILES_TRACES_SUMMARY = 'Traces summary';
/** One eval run's scored metric tiles, as one group. */
export const ACC_TILES_EVAL_RUN_SUMMARY = 'Evaluation metrics';
/** A meter as a Key metrics cell's footer rows (the extension agent Overview's Budget, review wave2-cards C-05). */
export const ACC_TILES_METER_USED = 'Used';
export const ACC_TILES_METER_LEFT = 'Left';
/** A harness's Instances page: its scorecards, as one group. */
export const ACC_TILES_INSTANCES_SUMMARY = 'Instances summary';
/** The Fleet group page's summary tiles: the tile group's name. */
export const ACC_TILES_FLEET_SUMMARY = 'Fleet summary';

/** More's trigger when a card has nothing else to offer: it stays in its slot, disabled. */
export const ACC_TILES_MORE_NONE = 'No more actions';

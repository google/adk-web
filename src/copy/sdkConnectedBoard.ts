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


// The connected-cards board demo (`form="board"`, `ghost="card"`): one subject's cards at mixed widths.

export const SDK_DEMO_CONNECTED_BOARD_TITLE = 'Connected cards: board';
export const SDK_DEMO_CONNECTED_BOARD_LABEL = 'Agent health';
/** The board's cards: a full-width chart, three tiles a third wide, and two charts half a row each. */
export const SDK_DEMO_CONNECTED_BOARD_CARDS = [
  { id: 'requests', label: 'Requests', width: 'full', figure: '18,240', detail: 'Last 24 hours' },
  { id: 'errors', label: 'Error rate', width: 'third', figure: '0.4%', detail: 'Under the 1% alert' },
  { id: 'latency', label: 'Latency p95', width: 'third', figure: '820 ms', detail: 'Steady' },
  { id: 'tokens', label: 'Tokens', width: 'third', figure: '2.1M', detail: 'Input and output' },
  { id: 'cpu', label: 'CPU', width: 'half', figure: '38%', detail: 'Peak 61%' },
  { id: 'memory', label: 'Memory', width: 'half', figure: '1.2 GB', detail: 'Peak 1.6 GB' },
] as const;
export const sdkDemoConnectedBoardReadout = (order: readonly string[]) => `Order: ${order.join(', ')} (saved for this page)`;

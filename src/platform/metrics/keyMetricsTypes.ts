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

import type { Status } from '../shared/calm/StatusCard.tsx';

export interface KeyMetricsEntry {
  /** The metric's key in a stored list: the same on every page that shares the list (`tokens`). */
  key: string;
  status: Status;
  /** The page that owns the metric. */
  route?: string;
  /** Optional query-string filter/sort parameters for the landing table on unscoped Home views. */
  query?: Readonly<Record<string, string>>;
  /** Every row behind the figure, for its detail page; the card's footer shows the top three of them. */
  breakdown?: KeyMetricsBreakdown;
}

/**
 * Every row behind a card's figure, from the card's own read and window, largest first: the
 * detail page lists them all, so its rows add up to the figure and the footer's top three are its first rows.
 */
export interface KeyMetricsBreakdown {
  /** One row per model (Tokens by model) or per agent (Spend, Requests, Errors, Latency). */
  by: 'model' | 'agent';
  rows: readonly KeyMetricsBreakdownRow[];
  /** A capped read (the trace series): how many of the serving deployments it reached, and of how many. */
  coverage?: { read: number; of: number };
}

export interface KeyMetricsBreakdownRow {
  /** A model, or an agent's name. */
  label: string;
  /** The figure as the card writes it ("96.1M", "$2,313"), and as a number for sorting. */
  value: string;
  amount: number;
  /** The agent a per-agent row names. */
  agent?: string;
  /** The model the row's agent runs, from its row details. */
  model?: string;
  /** Per-row measurement source when agents in one breakdown use different sources (for example turn vs request latency). */
  source?: string;
  /** A model's row: the serving agents that run it, and how many of them the read reached. */
  agents?: number;
  read?: number;
}

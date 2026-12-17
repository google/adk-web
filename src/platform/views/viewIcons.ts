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

import { hasMaterialSymbol } from '../../styles/materialSymbolsSubset.ts';

export const DEFAULT_VIEW_ICON = 'space_dashboard';

export interface ViewIconOption {
  readonly id: string;
  readonly label: string;
}

/** Curated icons from `MATERIAL_SYMBOLS_SUBSET` for custom and built-in views. */
export const VIEW_ICON_OPTIONS: readonly ViewIconOption[] = [
  { id: 'space_dashboard', label: 'Dashboard' },
  { id: 'dashboard', label: 'Grid dashboard' },
  { id: 'grid_view', label: 'Grid view' },
  { id: 'view_quilt', label: 'Quilt layout' },
  { id: 'analytics', label: 'Analytics' },
  { id: 'monitoring', label: 'Monitoring' },
  { id: 'bar_chart', label: 'Bar chart' },
  { id: 'insights', label: 'Insights' },
  { id: 'timeline', label: 'Timeline' },
  { id: 'table_chart', label: 'Table' },
  { id: 'paid', label: 'Spend' },
  { id: 'savings', label: 'Savings' },
  { id: 'speed', label: 'Speed' },
  { id: 'bolt', label: 'Performance' },
  { id: 'bug_report', label: 'Bugs' },
  { id: 'crisis_alert', label: 'Alerts' },
  { id: 'shield', label: 'Shield' },
  { id: 'security', label: 'Security' },
  { id: 'fact_check', label: 'Evaluations' },
  { id: 'science', label: 'Experiments' },
  { id: 'smart_toy', label: 'Agent' },
  { id: 'robot_2', label: 'Bot' },
  { id: 'hub', label: 'Fleet hub' },
  { id: 'rocket_launch', label: 'Launch' },
  { id: 'widgets', label: 'Widgets' },
  { id: 'layers', label: 'Layers' },
  { id: 'tune', label: 'Controls' },
  { id: 'stars', label: 'Favorites' },
];

/** Returns `icon` if carried by the self-hosted Material Symbols subset, else `DEFAULT_VIEW_ICON`. */
export function resolveViewIcon(icon?: string | null): string {
  const trimmed = typeof icon === 'string' ? icon.trim() : '';
  return trimmed && hasMaterialSymbol(trimmed) ? trimmed : DEFAULT_VIEW_ICON;
}

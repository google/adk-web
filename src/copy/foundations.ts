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

// Copy for the foundations: primitives and gear registry.
// Re-exported from src/copy.ts: import it from there like any other string.

// ─── Primitives: cards, spots, segments, lifecycle, bars ──
/** The command button: its accessible name, and the tooltip after a press copies the command. */
export const ACC_CALM_COPY_COMMAND = 'Copy agents-cli command';
export const ACC_CALM_COPIED = 'Copied';
export const accStatusOpen = (metric: string) => `Open ${metric}`;
/** Reordering Key metrics cards: the grip's tooltip and name, the instructions, and where a card landed. */
export const ACC_STATUS_MOVE_TIP = 'Drag to reorder';
export const accStatusMove = (metric: string) => `Move ${metric}`;
export const ACC_STATUS_MOVE_HINT = 'Drag, or press the arrow keys, to change the order.';
export const accStatusMoved = (metric: string, position: number, total: number) => `${metric} moved to ${position} of ${total}`;
/** A connected group of cards that read as columns: the group's accessible name. */
export const ACC_CONNECTED_COLUMNS_LABEL = 'Cards side by side';
/**
 * The lifecycle mini: the Overview's four stages and their status words come from
 * `copy/agentOverview.ts`. The dashes' accessible name, in the Overview ring's words (`accRingName`): where the agent
 * is and how far it got.
 */
export const accLifecycleMiniStageName = (stage: string, finished: number, total: number, skipped: readonly string[] = []): string =>
  `Lifecycle: in the ${stage} stage, ${finished} of ${total} finished${skipped.length ? `, ${skipped.join(' and ')} skipped` : ''}`;
/** An agent an extension serves: its Overview reads the extension's panels and draws no lifecycle. */
export const ACC_LIFECYCLE_MINI_UNTRACKED = 'No lifecycle: an extension serves this agent';
export const ACC_LIFECYCLE_MINI_LOADING = 'Lifecycle loading';

// ─── Page and tables: AdkPage, search, empty states, tables, restyles ──
// Tables: a column's resize edge.
export const ACC_TABLE_RESIZE_COLUMN = (column: string) => `Resize the ${column} column`;
// The design layer's name for the same string (shared `AccColumnResizeHandle.tsx`).
export const accTableResizeColumn = ACC_TABLE_RESIZE_COLUMN;
/** DataTable's row checkbox. */
export const DATA_TABLE_SELECT_ROW = 'Select row';
/** DataTable's pagination: the page-size menu's label and the two page buttons. */
export const DATA_TABLE_ROWS_PER_PAGE = 'Rows per page:';
export const DATA_TABLE_PREVIOUS_PAGE = 'Previous page';
export const DATA_TABLE_NEXT_PAGE = 'Next page';
// The refresh button's tooltip carries the page's data freshness; no label sits beside it.
export const ADK_PAGE_REFRESH_TIP = 'Refresh (updated {time})';
export const ADK_PAGE_REFRESHING_TIP = 'Refreshing (updated {time})';
/** The same before the first read has landed. */
export const ADK_PAGE_REFRESHING = 'Refreshing';
// Empty-state commands: real agents-cli commands only (cli/src/google/agents/cli/main.py).
export const ADK_DEPLOYMENTS_V2_EMPTY_COMMAND = 'agents-cli deploy';
export const ADK_SESSIONS_V2_EMPTY_TITLE = 'No sessions in this range';
export const ADK_SESSIONS_V2_EMPTY_BODY = 'Sessions show up here once someone talks to this deployment. Try the agent locally first.';
export const ADK_SESSIONS_V2_EMPTY_COMMAND = 'agents-cli ui';
export const ADK_LOGS_V2_EMPTY_TITLE = 'No log entries in this range';
export const ADK_LOGS_V2_EMPTY_BODY = 'Widen the time range, or read the same stream from a terminal.';
export const adkLogsV2EmptyCommand = (agent: string) => `agents-cli deployments logs --agent ${agent}`;
export const ADK_TRACES_LIST_V2_EMPTY_COMMAND = 'agents-cli ui';
// Prototype controls: Save as default action across submenus and tuners.
// Error states: one title on every lockup; the site's message is the body line under it.
export const ACC_ERROR_TITLE = 'Something went wrong';
/** The body line when a surface error boundary catches a render error that carries no message. */
export const ACC_SURFACE_RENDER_ERROR = 'An error stopped this view from loading.';
/** A render error's body line: its own message under the title, else the fallback. */
export const accSurfaceRenderError = (message: string) => message || ACC_SURFACE_RENDER_ERROR;

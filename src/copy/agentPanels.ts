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

/**
 * Panels: an extension's own read pages (a budget, an activity log) that ACC draws natively from the blocks the
 * extension's `hub.<name>.panels` hook sends. `label` is the extension's own name for itself.
 */
export const ACC_PANEL_LOADING = 'Loading the page';
export const ACC_PANEL_NOT_FOUND_TITLE = 'This page isn’t available';
export const accPanelNotFoundBody = (label: string, agent: string) => `The ${label} extension has no such page for ${agent}.`;
export const accPanelLoadFailed = (reason: string) => `Couldn’t read the page: ${reason}`;
export const ACC_PANEL_NOTES = 'Notes';
/** The tag on an extension's entry and agent tab pages, whose title is the extension's name. */
export const ACC_EXTENSION_ENTRY_TAG = 'Extension';
/** The Manager entry's link to the fleet's page, where its agents are listed. */
export const accExtensionEntryAgentsLink = (fleet: string) => `Agents in ${fleet}`;
/** The sub-tab strip of an extension's entry or agent tab. */
export const accExtensionPagesAria = (label: string) => `${label} pages`;
/** The fleet picker of an extension's entry, when the extension runs several fleets. */
export const accExtensionFleetsAria = (label: string) => `${label} fleets`;
/** The column of a table's row action buttons: its header, end-aligned over the buttons. */
export const ACC_PANEL_ROW_ACTIONS_COLUMN = 'Actions';
/** The column of the chevrons on rows that open a page, named for assistive tech only. */
export const ACC_PANEL_ROW_LINK_COLUMN = 'Open';
/** A row's chevron, the link to the page it opens, named for the row. */
export const accPanelRowLinkAria = (row: string) => `Open ${row}`;
/** A table row's action button, named for the row it acts on. */
export const accPanelRowActionAria = (action: string, row: string) => `${action}: ${row}`;
export const ACC_EXTENSION_ENTRY_LOADING = 'Loading the extension’s pages';
export const ACC_EXTENSION_ENTRY_NONE_TITLE = 'Nothing here for you';
/** A member on a Manager entry the extension lists no page for: who sees them, by the extension's label. */
export const accExtensionEntryAdminsOnly = (label: string) => `Only admins see ${label}’s pages here.`;
export const accExtensionEntryNoneBody = (label: string) => `The ${label} extension lists no pages here for you.`;
export const accExtensionEntryPagesFailed = (reason: string) => `Couldn’t read the extension’s pages: ${reason}`;
export const ACC_PANEL_EMPTY = 'Nothing to show yet.';
export const ACC_PANEL_TIMELINE_EMPTY = 'No events yet.';
export const ACC_PANEL_TABLE_EMPTY = 'No rows yet.';
/** An entry page for an agent the extension doesn't serve. */
export const accExtensionNotServedTitle = (label: string, agent: string) => `${label} doesn’t serve ${agent}`;
export const accExtensionNotServedBody = (label: string) => `${label} has no pages for this agent. Clear the filter to see ${label} itself.`;
export const ACC_EXTENSION_NOT_SERVED_CLEAR = 'Clear filter';
/** The entry page's header link to the agent's Overview, which holds its lifecycle actions. */
export const accPanelAgentOverview = (agent: string) => `${agent}: Overview`;
/** The trail's last crumb of an item page whose title and key both read as the panel's own title. */
export const accPanelItemCrumb = (item: string) => `Item ${item}`;
/** An item page whose address names a key no item can have. */
export const accPanelItemKeyInvalid = (item: string) => `“${item}” isn’t a valid item key`;
/** The entry page's header while it shows the agent in scope's pages. */
export const accPanelFilteredTo = (agent: string) => `Filtered to ${agent}`;
export const ACC_PANEL_FILTER_CLEAR = 'Clear';
export const ACC_PANEL_FILTER_CLEAR_ARIA = 'Clear the agent filter';
export const accPanelMeterOf = (max: string) => `of ${max}`;
export const accPanelMeterLabel = (label: string, value: string, max: string) => `${label}: ${value} of ${max}`;
/**
 * A hook that failed or timed out (`unread` in the hub's answer): what it would have sent is unknown, so ACC says it
 * couldn't read the extension, never "none". `labels` are the extensions' display names.
 */
export const accExtensionUnread = (labels: readonly string[]) =>
  `Couldn’t read ${labels.length > 2 ? `${labels.slice(0, -1).join(', ')}, and ${labels[labels.length - 1]}` : labels.length === 2 ? `${labels[0]} and ${labels[1]}` : labels[0] ?? 'an extension'}`;
export const accExtensionUnreadBecause = (labels: readonly string[], reason: string) =>
  reason ? `${accExtensionUnread(labels)}: ${reason}` : accExtensionUnread(labels);
/** A metric whose source failed: in place of the figure, never "–" or 0. */
export const ACC_METRIC_UNREAD = 'Couldn’t read';
/** Labels for connection node states and overflow toggle in a `connections` panel block. */
export const ACC_PANEL_CONNECTION_CONNECTED = 'Connected';
export const ACC_PANEL_CONNECTION_AVAILABLE = 'Available';
export const ACC_PANEL_CONNECTION_WARNING = 'Warning';
export const ACC_PANEL_CONNECTION_ERROR = 'Error';
export const ACC_PANEL_CONNECTIONS_SHOW_MORE = 'Show more';
export const ACC_PANEL_CONNECTIONS_SHOW_LESS = 'Show less';
export const ACC_PANEL_CONNECTIONS_ARIA = 'Connections topology';
/** Concise default section titles for multi-section visual panels. */
export const ACC_PANEL_SECTION_CONNECTIONS = 'Connections';
export const ACC_PANEL_SECTION_KEY_METRICS = 'Key metrics';
export const ACC_PANEL_SECTION_CONFIGURATION = 'Configuration';
export const accExtensionActionConfirmDefault = (action: string, label: string) => `Run ${action} for ${label}?`;
export const accPanelTableExpandRowAria = (name: string, expanded: boolean) =>
  expanded ? `Collapse sub workers for ${name}` : `Expand sub workers for ${name}`;
export const ACC_PANEL_TABLE_VIEWS_ARIA = 'Table time range';
export const accPanelTablePageRange = (start: number, end: number, total: number) => `${start}-${end} of ${total}`;
export const accPanelMeterRemaining = (value: string) => value;
export const ACC_PANEL_CHART_EMPTY = 'No data in this range.';
export const ACC_PANEL_SECTION_CHARTS = 'Trends';
export const ACC_PANEL_CHARTS_RESTORE_TITLE = 'Restore chart';
export const ACC_PANEL_CHARTS_RESTORE_ALL = 'Restore all';
export const accPanelChartsHiddenSubtitle = (count: number) =>
  count === 1 ? '1 hidden chart' : `${count} hidden charts`;
export const accPanelChartsRestoreAria = (section: string) => `Restore hidden charts in ${section}`;

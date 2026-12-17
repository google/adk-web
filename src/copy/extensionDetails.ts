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

// An extension's details page.
// Re-exported from src/copy.ts: import it from there like any other string.

/** The uninstalled page's primary action. */
export const ACC_EXT_ADD = 'Add extension';
/** The installed page's primary action. */
export const ACC_EXT_REMOVE = 'Remove extension';
/** The installed page's Settings button, when the extension has settings. */
export const ACC_EXT_SETTINGS = 'Settings';
export const accExtSettingsTitle = (name: string) => `${name} settings`;

/** The page's sections before install. */
export const ACC_EXT_DETAILS_DEVELOPER = 'Developer';
export const ACC_EXT_DETAILS_CATEGORY = 'Category';
export const ACC_EXT_DETAILS_ADDS = 'What it adds in Agent Command Center';
export const ACC_EXT_DETAILS_CLI = 'CLI & skills';
export const ACC_EXT_DETAILS_INSTALL = 'Install';
export const ACC_EXT_DETAILS_COMMANDS = 'Commands';
export const ACC_EXT_DETAILS_SKILLS = 'Skills';

/** Plain-English descriptions for standard extension hook suffixes shown in About -> Permissions. */
export const ACC_EXT_CAP_BINDINGS = 'Reads which agents this extension is connected to';
export const ACC_EXT_CAP_PANELS = 'Reads extension dashboards and agent status pages';
export const ACC_EXT_CAP_SIGNALS = 'Checks for health warnings and attention items';
export const ACC_EXT_CAP_ACTIONS = 'Runs extension actions when you trigger them';
export const ACC_EXT_CAP_STATUS = 'Reads live extension connection status';
export const ACC_EXT_CAP_SETTINGS = 'Reads and updates extension settings';
export const ACC_EXT_CAP_AGENTS = 'Lists extension-managed agents';
export const ACC_EXT_CAP_TABS = 'Adds live session tabs';
export const ACC_EXT_CAP_TRACES = 'Reads agent traces and trajectories';
export const ACC_EXT_CAP_EVALS = 'Reads evaluation runs and trajectories';
export const ACC_EXT_CAP_METRICS = 'Reads extension usage and cost metrics';

/** The installed page's agents tab. */
export const ACC_EXT_TAB_AGENTS = 'Agents';
export const ACC_EXT_TABS_LABEL = 'Extension pages';
/** The Agents tab's table: which agents it lists. */
export const ACC_EXT_AGENTS_TITLE = 'Agents with this extension';
/** Opens the view that turns the extension on for more agents: the icon-only add at the end of the table's title line. */
export const ACC_EXT_ENABLE_MORE = 'Enable on more agents';
/** The Agents tab while the extension is on no agent yet: the empty state holds the one action. */
export const ACC_EXT_AGENTS_EMPTY_TITLE = 'Not on any agent yet';
export const accExtAgentsEmptyBody = (name: string) => `Enable ${name} on an agent to use it there.`;
export const ACC_EXT_ENABLE_FIRST = 'Enable on an agent';
/** The Agents tab of an extension that makes its own agents (Substrate) while it has none: New agent is the one action. */
export const ACC_EXT_AGENTS_NEW_EMPTY_TITLE = 'No agents yet';
export const accExtAgentsNewEmptyBody = (name: string) => `Create an agent with ${name} and it shows up here.`;
/** That view's title: it says what a row press does. */
export const accExtEnableTitle = (name: string) => `Pick an agent for ${name}`;
export const ACC_EXT_ENABLE_CRUMB = 'Enable on more agents';
export const accExtEnabledToast = (name: string, agent: string) => `${name} is on for ${agent}.`;

/** The CLI modal: a change this hub makes only from a terminal. */
export const accExtAddCliTitle = (name: string) => `Add ${name}`;
export const accExtRemoveCliTitle = (name: string) => `Remove ${name}`;
export const accExtEnableCliTitle = (name: string, agent: string) => `Enable ${name} on ${agent}`;
export const ACC_EXT_CLI_LEAD = 'Run this command in a terminal. Agent Command Center shows the change when you return to this page.';
export const accExtCliLeadInProject = (agent: string) =>
  `Run this command in a terminal, in the project folder of ${agent}. Agent Command Center shows the change when you return to this page.`;
export const ACC_EXT_CLI_COPIED = 'Copied';

/** An unknown extension in the address. */
export const accExtNotFoundTitle = (id: string) => `No extension named ${id}`;
export const ACC_EXT_NOT_FOUND_BODY = 'It is not in the catalog or on this hub.';

/** The landing's words for screen readers, while the highlight shows. */
export const accExtAttentionStrip = (reason: string | null, count: number) =>
  reason ?? `${count} ${count === 1 ? 'thing needs' : 'things need'} your attention`;
/** Polite status after an add or a removal made in the UI. */
export const accExtAddedStatus = (name: string) => `Added ${name}.`;
/** Heading above an installed extension's optional `ui/about.md` markdown section. */
export const ACC_EXT_DETAILS_ABOUT_GUIDE = 'Guide';

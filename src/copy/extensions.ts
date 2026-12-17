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

// Copy for Extensions (the agent view and the `replaces` guard).
// Re-exported from src/copy.ts: import it from there like any other string.

/** Diagnostic notes emitted by the `replaces` guard when an extension tab entry cannot replace a native tab. */
export const ADK_EXT_REPLACES_PROTECTED_NOTE =
  '{extension} requested to replace "{tab}", which is a protected Agent Command Center tab; added "{title}" alongside it instead.';
export const ADK_EXT_REPLACES_NOT_SERVING_NOTE =
  '{extension} requested to replace "{tab}", but {serving} serves this agent; added "{title}" alongside it instead.';
export const ADK_EXT_REPLACES_TIE_NOTE =
  '{first} and {second} both requested to replace "{tab}" at {scope} scope; kept the Agent Command Center tab and added both alongside it.';

/** Section headings and labels for `GET /api/v1/extensions` (`extension-list/v1`). */
export const ADK_EXT_HUB_CONFLICTS_LABEL = 'Command conflicts: {conflicts}';
export const ADK_EXT_HUB_INCOMPATIBLE_LINE =
  '{extension} ({scope}) requires agents-cli {requires} (running {running}).';
export const ADK_EXT_HUB_INCOMPATIBLE_ANY = 'any';

/** Where an extension comes from and what it adds, in words (marketplace cards, an agent's Powered by). */
export const ADK_EXT_SOURCE_BUILT_IN = 'Built in';
export const ADK_EXT_SOURCE_YOU = 'You';
export const accExtSourceRepo = (agents: readonly string[]) =>
  agents.length ? `${agents.join(', ')} repo${agents.length > 1 ? 's' : ''}` : 'An agent repo';

/** The Extensions marketplace (`marketplace.ts`, `AdkExtensionCards.tsx`). */
export const ADK_EXT_MARKET_INSTALLED = 'Installed';
export const ADK_EXT_MARKET_NO_MATCH = 'No extensions match.';
export const ADK_EXT_MARKET_CATEGORY: Record<string, string> = {
  runtimes: 'Runtimes',
  channels: 'Channels',
  quality: 'Quality',
  observability: 'Observability',
  security: 'Security',
  frameworks: 'Frameworks',
  other: 'Other',
};
export const ADK_EXT_MARKET_INSTALL = 'Install';
export const ADK_EXT_MARKET_SLOT_ACTIONS = 'Actions';
export const ADK_EXT_MARKET_SLOT_FLEET = 'Fleet list';
export const ADK_EXT_MARKET_SLOT_TRACES = 'Traces';

export const ADK_EXT_DETAIL_PERMISSIONS = 'Permissions';
export const ADK_EXT_DETAIL_READS = 'Reads';
export const ADK_EXT_DETAIL_RUNS = 'Runs with confirmation';
export const ADK_EXT_DETAIL_NOTHING = 'Nothing declared';
export const accExtDetailVersion = (version: string) => `v${version}`;

/** Stage-sectioned catalog, lockups, details modal, Manager mode, get-started and discovery. */
export const ADK_GROUP_GOVERN = 'Govern';

export const accExtInstallActionLabel = (name: string) => `Install ${name}`;
export const ADK_EXT_MENU_COPY_CLI = 'Copy agents-cli command';
/** `extension remove` takes the project install first, then the user one; `--global` takes only the user one. */
export const accExtRemoveCliCommand = (name: string) => `agents-cli extension remove ${name}`;
export const ADK_EXT_UNDO = 'Undo';

export const ADK_EXT_DIALOG_INFO = 'Information';
export const ADK_EXT_DIALOG_STAGE = 'Lifecycle stage';
export const ADK_EXT_DIALOG_VERSION = 'Version';

export const ADK_EXT_SAMPLE_AGENT_NOTE =
  'Sample agent: extension commands do not run against sample fleet fixtures.';

export const ADK_EXT_CARD_ALL_IN_SENTENCE = 'all agents';
export const accExtByPublisher = (publisher: string) => `By ${publisher}`;
export const ACC_EXT_CARD_SCOPE_TOP_BAR = 'Fleet';
export const ACC_EXT_CARD_SCOPE_ALL_AGENTS = 'On every agent';
export const ACC_EXT_CARD_SCOPE_PER_AGENT = 'Per agent';
export const accExtCardScopeAgent = (agent: string) => `On ${agent}`;
export const accExtCardScopeAgents = (count: number) => `On ${count} agents`;
export const ACC_EXT_DRAWER_INSTALLED = 'Installed';
export const ACC_EXT_DRAWER_CATALOG = 'Others';
export const accExtAgentsCount = (n: number) => `${n} agent${n === 1 ? '' : 's'}`;
export const accExtRemovedFromToast = (name: string, where: string) =>
  where ? `Removed ${name} from ${where}.` : `Removed ${name}.`;

// The Extensions catalog and details in a right-hand UI kit Sheet over a scrim, resizable in width.
export const LUM_SHEET_RESIZE = 'Resize sheet';
export const ACC_EXT_ARIA_RESIZE = 'Resize extensions drawer';

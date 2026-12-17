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

/** User-facing copy for per-agent extension binding summaries and decorated panels. */

export const ACC_EXT_BINDINGS_SECTION_TITLE = 'Extensions on this agent';

export const ACC_EXT_BINDINGS_NO_SUMMARY = 'Connected to this agent';

export const ACC_EXT_BINDINGS_UNREAD_TITLE = 'Some extension details could not be loaded';

export const ACC_EXT_BINDINGS_PANELS_ERROR = 'Extension panels could not be loaded.';

export const ACC_EXT_BINDINGS_RETRY = 'Retry';

export const ACC_EXT_BINDINGS_PANEL_NOT_FOUND_TITLE = 'Panel not available';

export const accExtBindingsPanelNotFoundBody = (agent: string, panelId: string): string =>
  `No extension panel "${panelId}" is available for ${agent}.`;

export const accExtBindingsBackToAgent = (agent: string): string => `${agent} overview`;

export const accExtBindingsPagesAria = (label: string): string => `${label} panels`;

export const accExtBindingsOpenPanel = (panelTitle: string): string => `Open ${panelTitle}`;

export const accNavPanelSourceTooltip = (source: string): string => `Added by ${source}`;

export const accExtOwnerSummary = (state: string, harness?: string): string =>
  harness ? `${state} (${harness})` : state;

/** The status dot's words on an extension's own agent card when no binding names a status. */
export const ACC_EXT_BINDINGS_OWNER_HEALTHY = 'Healthy';

export const ACC_EXT_BINDINGS_OWNER_ATTENTION = 'Needs attention';

/** A binding's hover-card meta line: where it binds (its target, then its fleet). */
export const accExtBindingMeta = (target?: string, fleet?: string): string =>
  [target, fleet].filter((part): part is string => Boolean(part?.trim())).join(', ');

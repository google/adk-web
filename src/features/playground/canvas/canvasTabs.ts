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

// The Playground canvas' tabs: what each is called and its glyph. Core's own tabs are named here; an archetype
// module's tabs (`build.canvasTabs`) carry their own label and glyph (`moduleCanvasTab`).
import { ADK_CANVAS_TAB_EVENT, ADK_CANVAS_TAB_EVENTS, ADK_CANVAS_TAB_GRAPH, ADK_CANVAS_TAB_TRACE } from '../../../copy.ts';
import { ADK_EVENT_GLYPH, ADK_GRAPH_GLYPH, ADK_TRACES_GLYPH } from '../../../platform/core/glyphs.ts';
import { moduleCanvasTab } from '../../../archetypes/registry.ts';

/** Core's canvas tabs. */
export type CoreCanvasTab = 'trace' | 'event' | 'graph' | 'events';
/** A canvas tab: core's own, or a module tab's id. */
export type PlaygroundCanvasTab = CoreCanvasTab | (string & {});

/**
 * Always in the strip, with no ✕: trace, event and graph, three degrees of granularity. In order
 * of granularity, fine to coarse (matching the Session panel's Events, Trace, Graph):
 * Event = what one step said, Trace = how long each step took, Graph = where the turn went (which agents and
 * tools). Events (the session's list) opens from the panel, leads the strip while open, and closes as usual.
 */
export const ADK_PINNED_TABS: readonly PlaygroundCanvasTab[] = ['event', 'trace', 'graph'];
export const isPinnedTab = (tab: PlaygroundCanvasTab) => ADK_PINNED_TABS.includes(tab);

/** The strip, left to right: Events when open, the pinned tabs, then the other tabs in the order they opened. */
export const stripTabs = (opened: readonly PlaygroundCanvasTab[]): PlaygroundCanvasTab[] => [
  ...opened.filter((t) => t === 'events'),
  ...ADK_PINNED_TABS,
  ...opened.filter((t) => t !== 'events'),
];

/** What the Event tab shows of its event: the event itself (its default), or the model request or response behind it. */
export type EventView = 'event' | 'request' | 'response';

export const ADK_CANVAS_ID = 'adk-canvas';
export const tabId = (tab: string) => `${ADK_CANVAS_ID}-tab-${tab}`;
export const ADK_TAB_PANEL_ID = `${ADK_CANVAS_ID}-tabpanel`;

const CORE_TAB_LABEL: Record<CoreCanvasTab, string> = {
  trace: ADK_CANVAS_TAB_TRACE,
  event: ADK_CANVAS_TAB_EVENT,
  graph: ADK_CANVAS_TAB_GRAPH,
  events: ADK_CANVAS_TAB_EVENTS,
};

const CORE_TAB_GLYPH: Record<CoreCanvasTab, string> = {
  trace: ADK_TRACES_GLYPH,
  event: ADK_EVENT_GLYPH,
  graph: ADK_GRAPH_GLYPH,
  events: 'list',
};

const isCoreTab = (tab: PlaygroundCanvasTab): tab is CoreCanvasTab => Object.hasOwn(CORE_TAB_LABEL, tab);

/** Whether this build can draw the tab: core's, or one a registered module contributes. */
export const isKnownTab = (tab: PlaygroundCanvasTab): boolean => isCoreTab(tab) || moduleCanvasTab(tab) !== undefined;

/** The tab's name in the strip: core's, or the module tab's label. */
export const tabLabel = (tab: PlaygroundCanvasTab): string => (isCoreTab(tab) ? CORE_TAB_LABEL[tab] : (moduleCanvasTab(tab)?.label ?? tab));

/** The tab's glyph in the strip. */
export const tabGlyph = (tab: PlaygroundCanvasTab): string => (isCoreTab(tab) ? CORE_TAB_GLYPH[tab] : (moduleCanvasTab(tab)?.icon ?? 'tab'));

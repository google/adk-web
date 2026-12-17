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
 * The ADK's agent glyph, wherever an agent is named: the header picker, the
 * agents panel, Agent details, graph nodes, agent spans in a trace and an
 * agent's replies in Events. One glyph, so an agent never reads as a deploy
 * (UI kit `agent` draws a rocket, beside Deploy's `rocket_launch`).
 */
export const ADK_AGENT_GLYPH = 'robot_2';

/**
 * One event (the Event canvas tab, a reply's Inspect event, the Event tab's empty
 * state). Its own glyph, not `{ }`:
 * `{ }` reads as state, the way `{username}` substitutes state into a prompt.
 */
export const ADK_EVENT_GLYPH = 'bolt';
/** Session state (the panel's State rows, the thread's "Updated state" marker). */
export const ADK_STATE_GLYPH = 'data_object';

/** The ADK mark (rail header, module rail home button, browser SVG favicon). */
export const ADK_LOGO_SRC = 'images/logos/adk.svg';

/** An extension's panel (its own read page) when neither the panel nor its extension names an icon. */
export const ACC_PANEL_GLYPH = 'space_dashboard';
/** Extensions in the left panel footer and command bar (Material Symbols Rounded `widgets`, never puzzle). */
export const ACC_EXTENSIONS_GLYPH = 'widgets';

/**
 * A chat session: the Playground's session picker and its header label. UI kit `chat_bubble`, one conversation;
 * the Playground's nav row draws `forum` and a trace `view_timeline`, so the chat session icon
 * differs from the trace icon.
 */
export const ADK_SESSION_GLYPH = 'chat_bubble';

/**
 * Traces, wherever a glyph stands for a trace or the Traces section: the left panel's Traces row, the Playground
 * panel's Trace entry, the Trace canvas tab and a turn's "View trace" action. Material Symbols Rounded `view_timeline`: a frame
 * of three staggered horizontal bars, the waterfall of spans a trace is, distinct from the
 * dashboard chart. Only the left panel's row is live (its hover story,
 * `iconEffects/stories/view_timeline.ts`); every other place draws it still.
 */
export const ADK_TRACES_GLYPH = 'view_timeline';

/**
 * The agent graph as the Playground shows it: the Graph canvas tab, the panel's Graph entry and a turn's "View graph"
 * action. Material Symbols Rounded `account_tree`. The icons under a reply mirror the canvas strip (Graph | Trace | Event), so
 * each one draws its tab's glyph.
 */
export const ADK_GRAPH_GLYPH = 'account_tree';


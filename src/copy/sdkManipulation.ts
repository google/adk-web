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

// User-facing copy for the SDK direct-manipulation and canvas families (`src/sdk/core/manipulation/`,
// `src/sdk/core/canvas/`): what screen readers hear when something moves, resizes, is drawn on a track, previewed,
// zoomed or connected, and the gallery demos. SDK code imports this file directly, never the src/copy.ts barrel.
// Keep every export name unique across copy/*.ts.

// ── Move ──────────────────────────────────────────────────────────────────────────────────────────────
/** What a move announcement knows: the keys that moved, the first one's name, and where it is now. */
export interface SdkMoveSay {
  keys: readonly string[];
  label: string;
  x: number;
  y: number;
}

/** Default announcements of `createMove`. */
export const SDK_MOVE_MESSAGES = {
  moved: ({ keys, label, x, y }: SdkMoveSay) => `${keys.length > 1 ? `${keys.length} items` : label} moved to ${x}, ${y}.`,
};

// ── Resize ────────────────────────────────────────────────────────────────────────────────────────────
/** What a resize announcement knows. `size` is in the caller's units (pixels, or a share for a split). */
export interface SdkResizeSay {
  label: string;
  size: number;
}

/** Default announcements of `createResize`: a collapse, a restore and a reset. Arrow steps speak through `aria-valuenow`. */
export const SDK_RESIZE_MESSAGES = {
  collapsed: ({ label }: SdkResizeSay) => `${label} collapsed.`,
  expanded: ({ label, size }: SdkResizeSay) => `${label} restored to ${size}.`,
  reset: ({ label, size }: SdkResizeSay) => `${label} reset to ${size}.`,
};

// ── Area ──────────────────────────────────────────────────────────────────────────────────────────────
/** The two axes of `createArea`, when the caller names neither. */
export const SDK_AREA_X = 'Horizontal';
export const SDK_AREA_Y = 'Vertical';
/** The thumb's role description: a slider with two values. */
export const SDK_AREA_ROLE = '2D slider';
/** The thumb's value text: each axis's name and percentage. */
export const sdkAreaValueText = (xLabel: string, x: number, yLabel: string, y: number) => `${xLabel} ${x}%, ${yLabel} ${y}%`;

// ── Spans ─────────────────────────────────────────────────────────────────────────────────────────────
/** What a spans announcement knows. `type` is `cancel` when a drag put the span back. */
export interface SdkSpansSay {
  type: 'draw' | 'move' | 'resize' | 'delete' | 'cancel';
  label: string;
}

/** Default announcements of `createSpans`. */
export const sdkSpansMessage = ({ type, label }: SdkSpansSay) =>
  type === 'draw' ? `Added ${label}.` : type === 'delete' ? `Deleted ${label}.` : type === 'cancel' ? `Put back ${label}.` : `${label}.`;
/** A span's default name: its track and range. */
export const sdkSpanLabel = (track: string, start: number, end: number) => `${track}, ${start} to ${end}`;

// ── Preview ───────────────────────────────────────────────────────────────────────────────────────────
/** What screen readers hear when the keyboard previews an option. */
export const sdkPreviewing = (label: string) => `Previewing ${label}. Press Enter to keep it.`;

// ── Viewport ──────────────────────────────────────────────────────────────────────────────────────────
/** What screen readers hear after a zoom key or a zoom button. */
export const sdkViewportZoom = (percent: number) => `Zoom ${percent}%`;

// ── Connect ───────────────────────────────────────────────────────────────────────────────────────────
/** What a connect announcement knows, by step. */
export type SdkConnectSay =
  | { type: 'start'; from: string }
  | { type: 'target'; from: string; to: string }
  | { type: 'connect'; from: string; to: string }
  | { type: 'cancel'; from: string };

/** Default announcements of `createConnect`; `from` and `to` are the ports' names. */
export const sdkConnectMessage = (say: SdkConnectSay) =>
  say.type === 'start'
    ? `Connecting from ${say.from}. Press the arrow keys to choose a port, Enter to connect, Escape to cancel.`
    : say.type === 'target'
      ? `To ${say.to}.`
      : say.type === 'connect'
        ? `Connected ${say.from} to ${say.to}.`
        : 'Connection canceled.';

// ── Gallery demos ─────────────────────────────────────────────────────────────────────────────────────
export const SDK_DEMO_RESIZE_TITLE = 'Direct manipulation';
export const SDK_DEMO_RESIZE_SPLIT = 'Resize the steps pane';
export const SDK_DEMO_RESIZE_PANEL = 'Resize the side panel';
export const SDK_DEMO_RESIZE_STEPS = 'Steps';
export const SDK_DEMO_RESIZE_DETAILS = 'Details';
export const SDK_DEMO_RESIZE_PANEL_BODY = 'Side panel';
export const SDK_DEMO_RESIZE_CONVERSATION = 'Conversation';
export const SDK_DEMO_AREA_LABEL = 'Focal point';
export const SDK_DEMO_AREA_X = 'Across';
export const SDK_DEMO_AREA_Y = 'Up';
export const SDK_DEMO_HOLD = 'Hold to delete';
export const SDK_DEMO_HOLD_DONE = 'Deleted';
export const SDK_DEMO_REPEAT_LESS = 'Fewer';
export const SDK_DEMO_REPEAT_MORE = 'More';
export const SDK_DEMO_REPEAT_COUNT = 'Replicas';
export const SDK_DEMO_SWIPE_LIST = 'Alerts';
export const SDK_DEMO_SWIPE_ROWS = ['Latency above target', 'Error rate rising', 'Quota at 80%'] as const;
export const SDK_DEMO_SWIPE_ARCHIVE = 'Archive';
export const SDK_DEMO_SWIPE_MUTE = 'Mute';
export const SDK_DEMO_SWIPE_ARCHIVED = 'Archived';
export const SDK_DEMO_SWIPE_MUTED = 'Muted';
export const SDK_DEMO_SWIPE_HINT = 'Swipe a row, or press Left or Right on it, to show its actions.';
export const SDK_DEMO_SAVED_NOTE = 'Sizes are saved in this browser.';

export const SDK_DEMO_CANVAS_TITLE = 'Canvas';
export const SDK_DEMO_CANVAS_SURFACE = 'Agent graph';
export const SDK_DEMO_CANVAS_ZOOM = 'Zoom';
export const SDK_DEMO_CANVAS_ZOOM_IN = 'Zoom in';
export const SDK_DEMO_CANVAS_ZOOM_OUT = 'Zoom out';
export const SDK_DEMO_CANVAS_FIT = 'Fit to screen';
export const SDK_DEMO_CANVAS_NODES = { planner: 'Planner', search: 'Search', writer: 'Writer' } as const;
export const sdkDemoCanvasPort = (node: string, side: 'in' | 'out') => `${node} ${side === 'in' ? 'input' : 'output'}`;
export const sdkDemoCanvasLinks = (count: number) => `${count} ${count === 1 ? 'connection' : 'connections'}`;

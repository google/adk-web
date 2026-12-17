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

// User-facing copy for the SDK popups family (`src/sdk/core/popups/`): the dialog, popover, tooltip and hover card
// gallery demos. The popup behaviors announce nothing themselves. SDK code imports this file directly, never the
// src/copy.ts barrel. Keep every export name unique across copy/*.ts.

// Dialog demo
export const SDK_DEMO_DIALOG_TITLE = 'Dialogs';
export const SDK_DEMO_DIALOG_OPEN = 'Rename agent';
export const SDK_DEMO_DIALOG_HEADING = 'Rename agent';
export const SDK_DEMO_DIALOG_BODY = 'The new name shows in the fleet and in every run from now on.';
export const SDK_DEMO_DIALOG_FIELD = 'Agent name';
export const SDK_DEMO_DIALOG_FIELD_VALUE = 'Invoice triage';
export const SDK_DEMO_DIALOG_CANCEL = 'Cancel';
export const SDK_DEMO_DIALOG_SAVE = 'Save';
export const SDK_DEMO_ALERT_OPEN = 'Delete agent';
export const SDK_DEMO_ALERT_HEADING = 'Delete Invoice triage?';
export const SDK_DEMO_ALERT_BODY = 'Its runs and evaluations go too. You cannot undo this.';
export const SDK_DEMO_ALERT_CONFIRM = 'Delete';

// Popover demo
export const SDK_DEMO_POPOVER_TITLE = 'Popovers, side panels and menubars';
export const SDK_DEMO_POPOVER_OPEN = 'Filters';
export const SDK_DEMO_POPOVER_HEADING = 'Filter runs';
export const SDK_DEMO_POPOVER_FAILED = 'Failed runs only';
export const SDK_DEMO_POPOVER_MINE = 'My agents only';
export const SDK_DEMO_POPOVER_APPLY = 'Apply';
export const SDK_DEMO_PANEL_OPEN = 'Agent details';
export const SDK_DEMO_PANEL_HEADING = 'Agent details';
export const SDK_DEMO_PANEL_BODY = 'The panel stays open while you use the page. Escape closes it when focus is inside.';
export const SDK_DEMO_PANEL_CLOSE = 'Close details';
export const SDK_DEMO_PAGE_ACTION = 'A page action';
export const SDK_DEMO_MENUBAR_LABEL = 'Editor';
/** The menubar's menus and their rows, by id. */
export const SDK_DEMO_MENUBAR_MENUS = {
  file: { label: 'File', rows: ['New agent', 'Duplicate', 'Export'] },
  edit: { label: 'Edit', rows: ['Undo', 'Redo', 'Rename'] },
  view: { label: 'View', rows: ['Compact rows', 'Show archived', 'Zoom in'] },
} as const;

// Tooltip demo
export const SDK_DEMO_TOOLTIP_TITLE = 'Tooltips';
export const SDK_DEMO_TOOLTIP_TRIGGERS = { copy: 'Copy run link', pin: 'Pin agent', share: 'Share' } as const;
export const SDK_DEMO_TOOLTIP_TEXT = { copy: 'Copies a link to this run', pin: 'Keeps this agent at the top of the fleet', share: 'Share with your team' } as const;
export const SDK_DEMO_TOOLTIP_HINT = 'Point at a button: its tooltip shows at once. Move off the button: the tooltip goes in the same frame.';

// Hover card demo
export const SDK_DEMO_HOVERCARD_TITLE = 'Hover cards';
export const SDK_DEMO_HOVERCARD_TRIGGERS = { runs: 'Runs today', pass: 'Pass rate', latency: 'Median latency' } as const;
export const SDK_DEMO_HOVERCARD_FIGURES = { runs: '1,284', pass: '96.2%', latency: '1.8 s' } as const;
export const SDK_DEMO_HOVERCARD_TEXT = {
  runs: 'Runs that started since midnight, across every agent in the fleet.',
  pass: 'Runs that met every check in their evaluation, out of all runs today.',
  latency: 'Half the runs answered faster than this; half took longer.',
} as const;
export const SDK_DEMO_HOVERCARD_ACTION = 'Open runs';
export const SDK_DEMO_HOVERCARD_HINT = 'Sweep across the figures: one card follows the pointer. Tab to a figure, then Tab again to reach its action.';

/** Readouts under the demos. */
export const SDK_POPUP_PHASES = { open: 'Open', closing: 'Closing', closed: 'Closed' } as const;
export const sdkPopupPhase = (name: string, phase: string): string => `${name}: ${phase}`;
export const sdkPopupLastReason = (reason: string): string => `Last change: ${reason}`;

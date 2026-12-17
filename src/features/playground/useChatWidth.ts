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
 * The Playground's chat column beside the canvas: its limits and the width it
 * opens at. The canvas' handle sets it for the visit.
 *
 * The default comes from what each side shows (a canvas
 * too wide squeezes the conversation). The thread reads at 720px
 * plus its 24px insets; the canvas' Event JSON and Trace waterfall read at
 * 640px. When both fit, the column keeps the thread's full measure and the
 * canvas never takes more than half; when they don't, both shrink in that
 * 768:640 proportion down to their minimums.
 */
import { useState } from 'react';
import { ACC_PANEL_AIR, ACC_PANEL_MIN_CONTENT } from '../../ui/shared/panelGeometry.ts';

/** The thread's and the chat box's measure (`AdkThread`, `AdkPlaygroundComposer` `max-w-[720px]`). */
const THREAD_MEASURE = 720;
/** The column that shows the thread at its full measure: 720px plus 24px (spacing xxl) each side. */
export const ADK_CHAT_READ = THREAD_MEASURE + 2 * ACC_PANEL_AIR;
/** The canvas that shows ~80 columns of Event JSON and a readable Trace waterfall. */
export const ADK_CANVAS_READ = 640;
/** The column's minimum: the conversation's floor beside any right-hand surface. */
export const ADK_CHAT_MIN = ACC_PANEL_MIN_CONTENT;
/** The narrowest canvas whose Event toolbar (Previous/Next, "12 of 40", Event/Request/Response) fits (400) on one line. */
export const ADK_CANVAS_MIN = 400;

/**
 * The canvas' default width for `room`, the px the column and the canvas share
 * (the workspace minus the handle and the gutter).
 */
export function canvasDefault(room: number): number {
  const both = ADK_CHAT_READ + ADK_CANVAS_READ;
  const width =
    room < both ? (room * ADK_CANVAS_READ) / both : Math.min(room - ADK_CHAT_READ, Math.max(ADK_CANVAS_READ, room / 2));
  return Math.max(ADK_CANVAS_MIN, Math.min(width, room - ADK_CHAT_MIN));
}

export interface ChatWidth {
  /** The column's width beside the canvas: within its limits and the room the canvas leaves. */
  width: number;
  min: number;
  /** The widest the column can be here: where the canvas would drop under its minimum. */
  max: number;
  /** For this visit. */
  setWidth: (width: number) => void;
}

/**
 * @param rootWidth The workspace's width.
 * @param chrome What else sits between the column and the canvas (the handle and the gutter).
 */
export function useChatWidth(rootWidth: number, chrome: number): ChatWidth {
  const [pref, setPref] = useState<number | null>(null);
  const room = rootWidth - chrome;
  const max = Math.max(ADK_CHAT_MIN, room - ADK_CANVAS_MIN);
  const width = Math.round(Math.min(max, Math.max(ADK_CHAT_MIN, pref ?? room - canvasDefault(room))));
  return { width, min: ADK_CHAT_MIN, max, setWidth: setPref };
}

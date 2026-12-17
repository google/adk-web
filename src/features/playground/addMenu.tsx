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

import React from 'react';
import { MenuItem } from '../../ui/menu/MenuItem.tsx';
import type { AddMenuOverride } from '../../ui/prompt/PromptActions.tsx';
import { ADK_ADD_UPLOAD, ADK_ADD_UPLOAD_DETAIL } from '../../copy.ts';

/**
 * The UI kit menu panel (as the App builder's `+` menu):
 * Menu already draws surface-bright, 8px padding, every float's 12px corners and the level 1
 * glow; this sets its width in place of the Gemini Enterprise shell.
 */
const ACC_MENU_PANEL_CLASS = 'w-[280px] select-none';

/**
 * The chat box's "+": `adk web` takes files as inline data on the message, so upload is the one
 * source. A UI kit menu row: 8px corners, as every float's rows, and an 8px icon gap.
 */
export const ADK_ADD_MENU: AddMenuOverride = {
  className: ACC_MENU_PANEL_CLASS,
  content: ({ upload }) => (
    <MenuItem
      id="adk-add-upload"
      headline={ADK_ADD_UPLOAD}
      supportingText={ADK_ADD_UPLOAD_DETAIL}
      leadingSymbol="upload"
      contentGapClassName="gap-2"
      onClick={upload}
    />
  ),
};

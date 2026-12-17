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
 * A right-hand panel's inset and corners. The Left rail layout, which nested them inside its rounded container, is
 * gone (docs/oct20/redesign.md decision 3), so both are fixed values; the settings panel, the Playground's canvas
 * and the eval case panels read them through these hooks.
 */
import { ACC_PANEL_FLOAT_X } from './panelGeometry.ts';
import { ACC_CARD_RADIUS } from './canvasMotion.ts';

/** A right-hand panel's inset from the page's right and bottom: 12px. Its top is `ACC_PANEL_FLOAT_Y` (16px). */
export const usePanelFloat = () => ACC_PANEL_FLOAT_X;

/** A right-hand panel's corner radius: 24px. */
export const usePanelRadius = () => ACC_CARD_RADIUS;

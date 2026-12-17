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

import { ACC_EASE_GLIDE } from '../../ui/shared/motion.ts';

/**
 * Leaving a view: a page, or the Playground's session for another. The outgoing content fades where it stands, 120ms, no travel; side
 * panels too. Travel is for a surface the user opens or closes, never for a
 * view switch. The incoming view then plays its own
 * entrance.
 *
 * The fade runs on an ease-out (`ACC_EASE_GLIDE`), so the outgoing view is mostly gone within its first frames. UI kit
 * motion names 150ms; this runs faster.
 */
export const ADK_VIEW_EXIT = { opacity: 0, transition: { duration: 0.12, ease: ACC_EASE_GLIDE } };

/**
 * A page on screen: the route switch's target while a page is present. A page mounts at it (no
 * fade-in; its own entrance runs inside), and a page pressed again while it fades out returns to it on the exit's
 * timing.
 */
export const ADK_VIEW_SHOWN = { opacity: 1, transition: ADK_VIEW_EXIT.transition };

/**
 * The route switch's exit, chosen when the page leaves (`AnimatePresence custom`, since a removed child keeps its last
 * props): the 120ms fade, or, while a spatial zoom carries the switch (`shared/spatial/`), gone at once so the incoming
 * page never waits behind it. The zoom's ghost already shows the outgoing view.
 */
export const ADK_VIEW_VARIANTS = {
  exit: (zooming?: boolean) => (zooming ? { opacity: 0, transition: { duration: 0 } } : ADK_VIEW_EXIT),
};

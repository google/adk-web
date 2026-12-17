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

import { useState } from 'react';
import type { PresencePhase } from '../core/kernel/attrs.ts';
import { sdkWarn } from '../core/kernel/dev.ts';
import type { Popup, PopupOptions, PopupPreset, PopupState } from '../core/popups/createPopup.ts';
import { renderPhase } from '../core/popups/popupSlots.ts';
import { definePopup, type PopupPrimitive } from '../core/popups/presets.ts';
import { usePrimitive, type UsePrimitiveResult } from './usePrimitive.ts';

type PopupParts = PopupPrimitive['definition'] extends { parts: (part: never) => infer P } ? P : never;

export interface UsePopupResult extends UsePrimitiveResult<PopupOptions, PopupState, Popup, PopupParts> {
  /** Whether it is open (false as soon as it starts closing). */
  open: boolean;
  phase: PresencePhase;
  /** Whether the content is in the page: open, or closing while its exit plays. */
  mounted: boolean;
}

/**
 * A popup in React from a preset (`popoverPreset`, `dialogPreset`, `alertDialogPreset`, `tooltipPreset`,
 * `hoverCardPreset`, `sidePanelPreset`, or your own). Spread `props('trigger')`, `props('content')` and the other
 * parts on your elements; render the content (and backdrop, viewport) only while `mounted`. Pass a preset defined
 * once at module level: the first one wins for the component's life.
 *
 * ```tsx
 * const tip = usePopup(tooltipPreset);
 * <button {...tip.props('trigger')}>Pin</button>
 * {tip.mounted && createPortal(<div {...tip.props('content')} className={TIP}>Keeps it at the top</div>, document.body)}
 * ```
 */
export function usePopup(preset: PopupPreset, options: PopupOptions = {}, init: { id?: string } = {}): UsePopupResult {
  const [first] = useState(preset);
  if (first !== preset) sdkWarn(`usePopup: the preset changed from "${first.name}" to "${preset.name}"; the first one stays. Define presets once, at module level.`);
  const result = usePrimitive(definePopup(first), options, init);
  // A controlled `open` that turned true: note what has focus now, during the render, before the content mounts and a
  // child's `autoFocus` moves it, so focus goes back there on close (review XG-02).
  const [seenOpen, setSeenOpen] = useState(options.open);
  if (options.open !== seenOpen) {
    setSeenOpen(options.open);
    if (options.open && typeof document !== 'undefined') result.api.parts.noteOpener(document.activeElement);
  }
  // `open` true mounts the content on this render, before the presence phase follows.
  const phase = renderPhase(result.state);
  return { ...result, open: result.state.open, phase, mounted: phase !== 'closed' };
}

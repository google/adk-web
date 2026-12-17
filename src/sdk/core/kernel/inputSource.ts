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

import { now } from './env.ts';

/**
 * How a person caused a change. For analytics, focus choices and feedback (a keyboard reorder plays no drag sound),
 * never to decide which actions exist. `virtual` is a click with no pointer or key behind it (often assistive
 * technology); `agent` is a call from an agent bridge.
 */
export type InputSource = 'mouse' | 'touch' | 'pen' | 'keyboard' | 'virtual' | 'programmatic' | 'agent';

type Modality = 'mouse' | 'touch' | 'pen' | 'keyboard';

interface Tracker {
  installed: boolean;
  last: Modality | null;
  at: number;
  restoreDepth: number;
}

// One tracker per page, shared by every copy of this module (Vite HMR can load two).
const tracker = ((globalThis as Record<symbol, unknown>)[Symbol.for('acc.sdk.input@1')] ??= {
  installed: false,
  last: null,
  at: 0,
  restoreDepth: 0,
}) as Tracker;

const RECENT_MS = 1000;

const pointerModality = (type: unknown): Modality | null =>
  type === 'mouse' || type === 'touch' || type === 'pen' ? type : null;

/**
 * Starts tracking the last keyboard or pointer input on this page. Idempotent and lazy: nothing listens at import
 * time. `createChange` and `isFocusFromKeyboard` call it, so a behavior rarely needs to.
 */
export function trackInput(): void {
  if (tracker.installed || typeof window === 'undefined') return;
  tracker.installed = true;
  const mark = (modality: Modality) => {
    tracker.last = modality;
    tracker.at = now();
  };
  window.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Meta' || event.key === 'Control' || event.key === 'Alt' || event.key === 'Shift') return;
      mark('keyboard');
    },
    true,
  );
  window.addEventListener('pointerdown', (event) => mark(pointerModality(event.pointerType) ?? 'mouse'), true);
}

type EventLike = Event | { nativeEvent: Event };

/**
 * Tells how an event was caused. Without an event (or for an event that names no device) it reports the input of the
 * last second, or `programmatic` when there was none. A click with `detail` 0 right after a key press is the keyboard's; with no key press it is `virtual`.
 */
export function sourceOf(input?: EventLike): InputSource {
  trackInput();
  if (!input) return recentInput() ?? 'programmatic';
  const event = ('nativeEvent' in input ? input.nativeEvent : input) as Event & {
    pointerType?: string;
    key?: string;
    detail?: number;
  };
  if (typeof event.pointerType === 'string' && event.type !== 'click') {
    return pointerModality(event.pointerType) ?? 'virtual';
  }
  if (typeof event.key === 'string') return 'keyboard';
  if (event.type === 'click' || event.type === 'auxclick') {
    const recent = tracker.last !== null && now() - tracker.at < RECENT_MS;
    if (event.detail === 0) return recent && tracker.last === 'keyboard' ? 'keyboard' : 'virtual';
    if (typeof event.pointerType === 'string' && pointerModality(event.pointerType)) {
      return pointerModality(event.pointerType) as Modality;
    }
    return recent && tracker.last !== 'keyboard' ? (tracker.last as Modality) : 'mouse';
  }
  return recentInput() ?? 'programmatic';
}

/**
 * The last tracked input when it happened within `RECENT_MS`, else null. A key pressed minutes ago did not cause a
 * change that happens now (a hover menu closing on mouseleave), so it no longer counts (review XF-08).
 */
function recentInput(): Modality | null {
  return tracker.last !== null && now() - tracker.at < RECENT_MS ? tracker.last : null;
}

/** Whether focus that just arrived came from the keyboard (Tab, an arrow key, in the last second), so a focus ring or hint may show. */
export function isFocusFromKeyboard(): boolean {
  trackInput();
  // Only a key pressed within the last second: a programmatic focus minutes after typing is not keyboard focus
  // (review wave2-xfamily XF-08: a tooltip opened on a late `.focus()`).
  return recentInput() === 'keyboard';
}

/**
 * Runs `fn` while marking any focus it causes as a programmatic restore (closing a dialog or menu, opening a detail
 * panel, moving focus after a removal), so hover-or-focus tooltips on the landing control do not pop unexpectedly.
 */
export function withFocusRestore<T>(fn: () => T): T {
  tracker.restoreDepth = (tracker.restoreDepth ?? 0) + 1;
  try {
    return fn();
  } finally {
    tracker.restoreDepth = Math.max(0, (tracker.restoreDepth ?? 0) - 1);
  }
}

/** Whether focus is currently being placed by a programmatic restore (`withFocusRestore`). */
export function isFocusRestoring(): boolean {
  return (tracker.restoreDepth ?? 0) > 0;
}

/** Test seam: forgets the last input. */
export function resetInputTracking(): void {
  tracker.last = null;
  tracker.at = 0;
  tracker.restoreDepth = 0;
}

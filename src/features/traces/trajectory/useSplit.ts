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
 * The split view's resizable divider: the steps card's share of the width (0.3 to 0.7), kept in this browser
 * (`adk.tracesDetailSplit`). Drag it, use the arrow keys on it, Home or End, or double-click or Enter to reset. The gesture, the keys and the separator's role come from the SDK's `useResize`; the share and
 * its saving stay here. Spread the handle on the divider after its own attributes.
 */
import { useRef, useState } from 'react';
import { TRAJ_SPLITTER_ARIA } from '../../../copy.ts';
import { isRTL } from '../../../sdk/core/kernel/env.ts';
import { useResize } from '../../../sdk/react/useResize.ts';
import { readPref, writePref } from '../../../ui/shared/prefStorage.ts';

export const SPLIT_KEY = 'adk.tracesDetailSplit';
export const SPLIT_DEFAULT = 1.35 / 2.35;
const MIN = 0.3;
const MAX = 0.7;
const KEY_STEP = 0.02;
/** The divider's 4px seam and its 4px reach on each side: the pointer moves the share across the rest. */
const SEAM = 12;
const clamp = (v: number) => Math.max(MIN, Math.min(MAX, v));

const stored = (): number => {
  const v = Number(readPref(SPLIT_KEY));
  return Number.isFinite(v) && v > 0 ? clamp(v) : SPLIT_DEFAULT;
};

export function useSplit(persist: boolean) {
  const grid = useRef<HTMLDivElement>(null);
  // The share, read once from storage, as before the move.
  const [frac, setFrac] = useState(() => (persist ? stored() : SPLIT_DEFAULT));
  // The share the last change asked for, for the commit of a drag (it lands before the page renders it).
  const live = useRef(frac);
  // The pointer sets the share where it is over the cards, as before the move (a press off the seam's center moves
  // the seam under the pointer on the first move).
  const under = (event: Event | undefined): number | undefined => {
    const box = grid.current?.getBoundingClientRect();
    if (!(event instanceof MouseEvent) || !box || box.width <= SEAM) return undefined;
    // The steps card leads the row: from the left edge, or from the right one in right-to-left text.
    const along = isRTL(grid.current) ? box.right - event.clientX : event.clientX - box.left;
    return clamp((along - SEAM / 2) / (box.width - SEAM));
  };
  const edge = useResize({
    label: TRAJ_SPLITTER_ARIA,
    value: frac,
    min: MIN,
    max: MAX,
    step: KEY_STEP,
    largeStep: KEY_STEP,
    // The share keeps every digit, as before; the saved text keeps three.
    precision: 0,
    scale: () => Math.max(1, (grid.current?.getBoundingClientRect().width ?? 0) - SEAM),
    defaultSize: SPLIT_DEFAULT,
    // Enter goes to the default every time, never back.
    enterRestores: false,
    onValueChange: (next, details) => {
      // A drag in progress follows the pointer; a drag put back (Escape) and every key take the size given.
      const to = details.reason === 'drag' && edge.resize.isDragging() ? (under(details.event) ?? next) : next;
      live.current = to;
      setFrac(to);
    },
    // `useResize` reads its options on each use, so this hears the latest `persist`.
    onValueCommit: (next, details) => {
      const to = details.reason === 'drag' ? live.current : next;
      if (persist) writePref(SPLIT_KEY, to === SPLIT_DEFAULT ? null : String(Math.round(to * 1000) / 1000));
    },
  });
  // The divider names its values in percent, as before the move.
  const handle = edge.separatorProps({
    'aria-valuenow': Math.round(frac * 100),
    'aria-valuemin': 30,
    'aria-valuemax': 70,
  });
  return [frac, grid, handle] as const;
}

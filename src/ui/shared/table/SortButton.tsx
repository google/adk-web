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
 * A sortable column's header, every table's one way to sort: a press on the column header sorts,
 * and a hover shows the current sorting status. The fleet tables' treatment, shared: no state
 * layer, the label and its arrow are the cue, as Material's data table draws a sortable header. Every label is on-surface,
 * sorted or not; the sorted column's arrow is full ink, another column's 16px slot is empty, unless an applied filter in
 * its cell pins the cell's icons: then the arrow a press applies rests there in muted ink (`accHeadIcons.ts`). Hover anywhere on the header
 * cell (`group/th`) and keyboard focus inside it show the arrow a press applies (the column's natural order), in the
 * label's full ink too, alongside the column's filter funnel and resize grip. A press on the sorted
 * column reverses it, and its arrow turns. The slot is always there, so nothing moves, and a figure's header ends where
 * its numbers end (they keep the same slot for their trend arrow). The header cell names the order in `aria-sort`.
 * `data-acc-head` lets the column measure read the header's own width.
 *
 * The label is Emphasized Body S and its box is its line, with no padding, so the space to the container's top edge
 * matches the space to its side edge: on the header row's top line, in a section card, the box and the text sit 24px from the card's
 * top and start alike. The target, and the focus ring with its 8px corners, reach 8px past the label's ends and 4px above
 * and below it (25px tall).
 */
import React from 'react';
import { cn } from '../../../lib/utils.ts';
import { Icon } from '../../../styles/Icons.tsx';
import { ACC_HEAD_ICON_INK, ACC_HEAD_ICON_REVEAL, headPin } from './headIcons.ts';

/** Press handler for a grid `columnheader` cell: sorts when pressing the cell outside its nested controls. */
export const headerCellSortClick = (onSort?: () => void): React.MouseEventHandler<HTMLElement> | undefined =>
  onSort
    ? (e) => {
        if (!(e.target instanceof Element) || !e.currentTarget.contains(e.target)) return;
        if (e.target !== e.currentTarget && e.target.closest('button, [role="separator"], [role="menu"], a, input')) return;
        onSort();
      }
    : undefined;

/**
 * `arrowFirst`: the arrow's slot leads the label, for a right-aligned header over figures that end on the cell's edge, so
 * the label ends where the figures end (Material's data table puts a numeric header's sort icon before its label). The
 * fleet tables' figures keep a trend slot after the number, so their headers keep the arrow after the label.
 */
export const SortButton: React.FC<{ id: string; label: React.ReactNode; active: boolean; descending: boolean; onSort: () => void; arrowFirst?: boolean }> = ({
  id,
  label,
  active,
  descending,
  onSort,
  arrowFirst,
}) => (
  <button
    id={id}
    type="button"
    onClick={onSort}
    data-acc-head=""
    data-sorted={active ? (descending ? 'descending' : 'ascending') : undefined}
    className={cn(
      'group relative inline-flex items-center gap-1 whitespace-nowrap max-sm:-my-0.5 max-sm:min-h-6 body-small-emphasized text-ui-on-surface',
      // The target: 8px past the label at each end, 4px above and below it. A funnel after the label paints over its end.
      "before:absolute before:-inset-x-2 before:-inset-y-1 before:rounded-small before:content-['']",
      // Keyboard focus rings the target, so the ring keeps its room around the label.
      'focus:outline-none focus-visible:before:outline focus-visible:before:outline-2 focus-visible:before:outline-ui-on-surface',
    )}
  >
    {!arrowFirst && label}
    <span aria-hidden className="flex size-4 items-center justify-center">
      <Icon
        size={16}
        data-sort-arrow={active ? 'sorted' : 'preview'}
        {...headPin(active)}
        className={cn(
          'transition-[color,opacity,transform] duration-short3 ease-standard motion-reduce:transition-none',
          descending && 'rotate-180',
          // The sorted arrow pins its cell's icons (`accHeadIcons.ts`). The preview shows with hover or keyboard focus
          // anywhere in the header cell in the label's full ink, and rests shown in muted
          // ink while another icon in the cell pins (an applied filter).
          active ? 'opacity-100' : cn(ACC_HEAD_ICON_REVEAL, ACC_HEAD_ICON_INK, 'group-hover:opacity-100 group-focus-visible:opacity-100'),
        )}
      >
        arrow_upward
      </Icon>
    </span>
    {arrowFirst && label}
  </button>
);

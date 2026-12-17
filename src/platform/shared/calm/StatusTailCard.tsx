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
 * The card that closes a Key metrics cluster, in the Key metrics card's format. It sits in the grid's last row
 * beside the cards, or on a row of its own, so it reads as one more card of the group:
 *
 * - The section card frame (`SectionCard`): the in-page card colors, its text 24px from the edges, the corners the
 *   cluster gives it by its place, and the slot's full width and the row's height.
 * - The cards' title line: the title in Body S muted (`ACC_STATUS_TITLE`), on the cards' first line, with an optional
 *   legend or quiet control at its end, then the grip the grid hands it (`StatusTailGripContext`): it moves with the
 *   cards, so its grip sits where theirs do, in the room the line keeps at rest, shown on hover or focus.
 * - The body (a chart, bar rows) and an optional caption under it (Body S muted, a chart's readout), at the card's foot
 *   where a card's footer sits: in a row of taller cards the space opens under the title, as it does on theirs.
 *
 * The body follows the card's width (a chart's `useVizWidth`, `ManagerBars`' stacked rows), since the slot it fills runs
 * from a third of the section to all of it.
 */
import React, { useContext } from 'react';
import { cn } from '../../../lib/utils.ts';
import { SectionCard } from '../../../ui/shared/calm/SectionCard.tsx';
import { StatusTailGripContext } from '../../../ui/shared/calm/StatusCluster.tsx';
import { ACC_CARD_DIVIDER_ABOVE } from '../../../ui/shared/card.ts';
import {
  ACC_CARD_RESIZING,
  ACC_STATUS_CORNER,
  ACC_STATUS_CORNER_INLINE,
  ACC_STATUS_HANDLE,
  ACC_STATUS_HANDLE_EDITING,
  ACC_STATUS_TITLE,
} from './StatusCard.tsx';

export const StatusTailCard: React.FC<
  {
    id: string;
    title: string;
    titleId?: string;
    /** A legend or quiet control at the end of the title's line. */
    end?: React.ReactNode;
    /** One Body S line under the body (a chart's readout), in the place of a card's footer caption. */
    caption?: React.ReactNode;
    /** Inline edit mode: marks `data-card-editing`, keeps header controls visible, and suppresses body interactions. */
    editing?: boolean;
    /** Inline header action controls rendered before the grip in the top-right title corner when `editing` is true. */
    editActions?: React.ReactNode;
    /** Resize overlay rendered inside the card root (`relative`) so edge/corner resize handles align to the card frame. */
    resizeOverlay?: React.ReactNode;
    /** True while this card is actively being resized: draws an accent-fixed outline above neighbors. */
    resizing?: boolean;
    /** Vertical placement of the body inside the card: `bottom` anchors charts to the foot (default); `top` keeps bar/list rows directly under the title and pins any `caption` at the foot. */
    align?: 'bottom' | 'top';
    children: React.ReactNode;
  } & Record<`data-${string}`, string | undefined>
> = ({ id, title, titleId, end, caption, align = 'bottom', editing = false, editActions, resizeOverlay, resizing = false, children, ...data }) => {
  const grip = useContext(StatusTailGripContext);
  const topAligned = align === 'top';
  return (
    // `group/acc-kpi` scopes the grip's reveal to the card, as on the cards (`ACC_STATUS_CELL`).
    <SectionCard
      id={id}
      className={cn('group/acc-kpi relative', resizing && ACC_CARD_RESIZING)}
      innerClassName="flex min-w-0 flex-1 flex-col gap-2"
      data-acc-status-tail-card=""
      data-card-editing={editing ? '' : undefined}
      {...data}
    >
      <div className="flex min-w-0 items-start gap-x-2" data-acc-status-tail-head="">
        <div className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h3 id={titleId} className={cn(ACC_STATUS_TITLE, editing && 'min-w-0 truncate')}>
            {title}
          </h3>
          {end}
        </div>
        {editing && editActions ? (
          <span className="ms-auto flex shrink-0 items-center gap-0.5" data-acc-status-actions="">
            <span className="inline-flex h-[1lh] shrink-0 items-center gap-0.5 body-small" data-acc-status-edit-actions="">
              {editActions}
            </span>
            {grip && (
              <span className={cn(ACC_STATUS_CORNER_INLINE, 'body-small')} data-acc-status-corner="">
                <span className={ACC_STATUS_HANDLE_EDITING} data-acc-status-handle="">
                  {grip}
                </span>
              </span>
            )}
          </span>
        ) : (
          grip && (
            <span className={cn(ACC_STATUS_CORNER, 'body-small')} data-acc-status-corner="">
              <span className={editing ? ACC_STATUS_HANDLE_EDITING : ACC_STATUS_HANDLE} data-acc-status-handle="">
                {grip}
              </span>
            </span>
          )
        )}
      </div>
      <div
        className={cn(
          topAligned ? 'mt-2 flex min-w-0 flex-col gap-2' : 'mt-auto flex min-w-0 flex-col gap-2',
          editing && 'pointer-events-none',
        )}
        data-acc-status-tail-body=""
      >
        {children}
        {!topAligned && caption}
      </div>
      {topAligned && caption && (
        <div className={cn('mt-auto pt-3', editing && 'pointer-events-none')} data-acc-status-tail-caption="">
          <div className={cn(ACC_CARD_DIVIDER_ABOVE, 'pt-3')}>{caption}</div>
        </div>
      )}
      {resizeOverlay}
    </SectionCard>
  );
};

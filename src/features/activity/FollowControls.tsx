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

// The follow controls in the agent breadcrumb: the pin, switch flash, "Back to X" and held switches.
import React, { useEffect, useRef } from 'react';
import { cn } from '../../lib/utils.ts';
import {
  ACTIVITY_FOLLOW_AGAIN,
  ACTIVITY_GO_TO,
  activityBackTo,
  activityElsewhere,
  activityGoToAria,
  activityPinTo,
  activityPinned,
  activitySwitched,
} from '../../copy.ts';
import { Tooltip } from '../../ui/tooltip/Tooltip.tsx';
import { ACC_ACTION_INK } from '../../ui/shared/HeaderIconButton.tsx';
import { ACC_HOVER_LAYER, ACC_ROW_FOCUS, ACC_TEXT_ACTION_SMALL } from '../../ui/shared/hoverInk.ts';
import { PinGlyph } from '../../platform/navigation/RowPin.tsx';
import { useFollowState } from './FollowProvider.tsx';
import type { Follow } from './useFollow.ts';

/** A control that is about to disappear hands keyboard focus to the agent crumb, which stays. */
const focusCrumb = () =>
  (document.getElementById('acc-crumb-agent') ?? document.getElementById('acc-breadcrumb'))?.focus({ preventScroll: true });

const FollowPin: React.FC<{ follow: Follow }> = ({ follow }) => {
  const toggled = useRef(false);
  const button = useRef<HTMLButtonElement>(null);
  // Pin and Follow again swap places: the focus follows the swap.
  useEffect(() => {
    if (!toggled.current) return;
    toggled.current = false;
    button.current?.focus({ preventScroll: true });
  }, [follow.pinned]);
  if (!follow.app) return null;
  return follow.pinned ? (
    <div className="flex items-center gap-2">
      <span aria-hidden className="inline-flex size-7 items-center justify-center text-ui-on-surface">
        <PinGlyph pinned />
      </span>
      <span className="max-w-[220px] truncate body-small text-ui-on-surface max-sm:hidden">{activityPinned(follow.app)}</span>
      <button
        ref={button}
        type="button"
        className={`${ACC_TEXT_ACTION_SMALL} mx-0`}
        onClick={() => {
          toggled.current = true;
          follow.followAgain();
        }}
      >
        {ACTIVITY_FOLLOW_AGAIN}
      </button>
    </div>
  ) : (
    <Tooltip content={activityPinTo(follow.app)} placement="bottom">
      <button
        ref={button}
        type="button"
        aria-label={activityPinTo(follow.app)}
        className={cn(
          'inline-flex size-7 shrink-0 items-center justify-center rounded-full select-none',
          ACC_ACTION_INK,
          ACC_HOVER_LAYER,
          ACC_ROW_FOCUS,
        )}
        onClick={() => {
          toggled.current = true;
          follow.pin();
        }}
      >
        <PinGlyph pinned={false} />
      </button>
    </Tooltip>
  );
};

const FollowStatus: React.FC<{ follow: Follow }> = ({ follow }) => {
  const { flash, back, held } = follow;
  const latest = held[held.length - 1];
  return (
    <span className="flex shrink-0 items-center gap-2 max-sm:hidden">
      {/* One region that stays mounted, so a screen reader announces what appears in it. */}
      <span role="status" className="flex shrink-0 items-center gap-2">
        {flash && (
          <span
            data-follow-flash=""
            className="rounded-full bg-ui-surface-dim px-2 py-0.5 body-small-emphasized text-ui-on-surface motion-safe:transition-colors"
          >
            {activitySwitched(flash.from, flash.to)}
          </span>
        )}
        {latest && (
          <span data-follow-held="" className="body-small text-ui-on-surface-variant">
            {activityElsewhere(new Set(held.map((t) => t.repo)).size)}
          </span>
        )}
      </span>
      {back && (
        <button
          type="button"
          className={`${ACC_TEXT_ACTION_SMALL} mx-0`}
          onClick={() => {
            focusCrumb();
            follow.goBack();
          }}
        >
          {activityBackTo(back.label)}
        </button>
      )}
      {latest && (
        <button
          type="button"
          aria-label={activityGoToAria(latest.label)}
          className={`${ACC_TEXT_ACTION_SMALL} mx-0`}
          onClick={() => {
            focusCrumb();
            follow.goToHeld();
          }}
        >
          {ACTIVITY_GO_TO}
        </button>
      )}
    </span>
  );
};

export const FollowControls: React.FC = () => {
  const follow = useFollowState();
  if (!follow?.active) return null;
  if (!follow.app && !follow.back && follow.held.length === 0 && !follow.flash) return null;
  return (
    <div data-acc-follow-controls="" className="ml-1 flex shrink-0 items-center gap-1.5">
      <FollowPin follow={follow} />
      <FollowStatus follow={follow} />
    </div>
  );
};

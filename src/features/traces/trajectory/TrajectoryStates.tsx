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
 * The view's states beside the loaded one: a skeleton of the real layout while it loads, a failure with Retry, and an
 * expired or unknown trace with a text action back to the list (navigation is not the accent pill).
 */
import React, { useRef } from 'react';
import { Icon } from '../../../styles/Icons.tsx';
import { Button } from '../../../ui/foundation/Button.tsx';
import { AsyncSurface, type AsyncView } from '../../../platform/asyncState/index.ts';
import { ACC_CARD_SURFACE } from '../../../ui/shared/card.ts';
import { SkeletonBone, SkeletonLine } from '../../../ui/feedback/Skeleton.tsx';
import { useLayout } from './useTrajectory.ts';
import { TRAJ_BACK_TO_TRACES, TRAJ_EMPTY, TRAJ_EMPTY_BODY, TRAJ_ERROR_BODY, TRAJ_ERROR_TITLE, TRAJ_EXPIRED_BODY, TRAJ_EXPIRED_TITLE, TRAJ_LOADING, TRAJ_RETRY } from '../../../copy.ts';

/** The in-page card frame's surface and corner (`ACC_CARD_SURFACE`, `rounded-card`); the states lay out their own insides. */
const CARD = `${ACC_CARD_SURFACE} flex min-h-[430px] flex-1 flex-col overflow-hidden rounded-card`;
const WIDTHS = [92, 78, 84, 70, 88, 66, 80, 74, 90, 72, 82, 68];

/**
 * Shapes of the real layout: the facts line, the band when the run has one, the steps card and the
 * detail card, their frames and lines as they will be. Each step is a 40px row with its words as one bone; every bone
 * glints on its own, a beat after the row above, never across a card.
 */
export const TrajectorySkeleton: React.FC<{ id: string; band?: boolean; label?: string }> = ({ id, band, label = TRAJ_LOADING }) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const split = useLayout(rootRef) === 'split';
  const rows = WIDTHS.map((w, i) => (
    <div key={i} className="mx-4 flex h-10 items-center body-medium">
      <SkeletonBone width={`${w}%`} delay={i * 40} />
    </div>
  ));
  return (
    <div id={id} ref={rootRef} role="status" aria-busy="true" aria-label={label} className="flex flex-1 flex-col">
      <span className="sr-only">{label}</span>
      <SkeletonLine className="mb-3.5 mt-1 body-small" width="min(520px, 90%)" />
      {band && <SkeletonBone shape="box" width={null} height={132} className="mb-3 block w-full rounded-large" />}
      <div className="flex min-h-[430px] flex-1 gap-3">
        <div className={`${CARD} ${split ? 'flex-[1.35]' : ''}`}>
          <div className="flex items-center gap-2 border-b border-ui-on-surface-low p-3">
            <SkeletonBone width={200} height={32} className="rounded-large" />
            <SkeletonBone width={null} height={32} className="flex-1 rounded-large" />
          </div>
          <div className="pt-1">{rows}</div>
        </div>
        {split && (
          <div className={CARD}>
            <div className="border-b border-ui-on-surface-low p-4">
              <SkeletonLine className="body-large" width={160} />
            </div>
            <div className="py-3">{rows.slice(0, 6)}</div>
          </div>
        )}
      </div>
    </div>
  );
};

export const TrajectoryState: React.FC<{
  id: string;
  kind: 'loading' | 'error' | 'expired' | 'empty';
  onRetry?: () => void;
  onBack?: () => void;
  message?: string;
  band?: boolean;
}> = ({ id, kind, onRetry, onBack, message, band }) => {
  const view: AsyncView<never, string | undefined> =
    kind === 'loading'
      ? { kind: 'loading' }
      : kind === 'error'
        ? { kind: 'error', error: message, retry: onRetry }
        : { kind: 'empty', reason: 'no-data' };

  return (
    <AsyncSurface
      id={id}
      view={view}
      nested
      loading={{
        id,
        label: TRAJ_LOADING,
        wrap: () => <TrajectorySkeleton id={id} band={band} />,
      }}
      error={(msg, retry) => (
        <div id={id} className={`traj-state ${CARD}`}>
          <div role="alert" className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
            <Icon size={24} aria-hidden className="text-ui-error">error</Icon>
            <div className="body-medium-emphasized">{TRAJ_ERROR_TITLE}</div>
            <p className="body-medium m-0 max-w-[420px] text-ui-on-surface-variant">{msg ?? TRAJ_ERROR_BODY}</p>
            {retry && <Button id={`${id}-retry`} variant="tonal-kit" size="ui-small" onClick={retry}>{TRAJ_RETRY}</Button>}
          </div>
        </div>
      )}
      empty={{
        id,
        scene: kind === 'empty' ? 'traces' : 'search',
        scope: kind === 'empty' ? 'section' : 'page',
        title: kind === 'empty' ? TRAJ_EMPTY : TRAJ_EXPIRED_TITLE,
        body: message ?? (kind === 'empty' ? TRAJ_EMPTY_BODY : TRAJ_EXPIRED_BODY),
        action: {
          label: TRAJ_BACK_TO_TRACES,
          onClick: onBack ?? (() => window.history.back()),
        },
      }}
    >
      {() => null}
    </AsyncSurface>
  );
};

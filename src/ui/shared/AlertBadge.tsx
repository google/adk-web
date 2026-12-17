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
 * The one alert badge (a consistent badge with a
 * notification count): a count pill on the top-end corner of the icon it belongs to. The top bar's Extensions button
 * and pinned extension icons, and the drawer's extension cards, draw it; nothing else draws a count badge.
 *
 * Its paint is the error role for every level (the red error
 * color), with the label an error fill takes: surface-bright, white in light and #1f1f1f in dark, as on the
 * error-filled confirm. A 2px ring in the surface behind it cuts it out of the icon ("an extra outer border"); a host on
 * another surface sets `--acc-badge-ring`, and one with a hover state layer sets `--acc-badge-ring-layer` to it while
 * hovered, so the ring keeps matching. On a 36px icon button its ringed box sits flush in the button's top-end corner,
 * where the system's badge anchor puts the dot at 36px.
 *
 * Place it inside the icon's `relative` box. It takes no pointer and is hidden from assistive technology: the control
 * it sits on says the count in its accessible name.
 */
import React from 'react';

export interface AlertBadgeProps {
  count: number;
  /** What the count is about (`error`: something is down); one paint for both. */
  level?: 'warn' | 'error';
  /** `bar`: on a 36px icon button. `tile`: on an extension's 40px tile, or larger. */
  on?: 'bar' | 'tile';
  id?: string;
}

/** The pill's place: its 2px ring flush in a 36px button's top-end corner; on a tile, centered near its corner. */
const PLACE: Record<NonNullable<AlertBadgeProps['on']>, string> = {
  bar: 'right-0.5 top-0.5',
  tile: '-right-1.5 -top-1.5',
};

/**
 * The cut-out ring: `ring-0 ring-offset-2` paints two 2px bands in one place, the surface below (`ring-*` color) and
 * the host's hover layer over it (`ring-offset-*` color, transparent at rest), so a hovered card's ring matches it.
 */
const RING =
  'ring-0 ring-offset-2 ring-[color:var(--acc-badge-ring,var(--sys-color-surface))] ring-offset-[color:var(--acc-badge-ring-layer,transparent)]';

/** The number the badge shows: 99 at most, then `99+`. */
const alertBadgeText = (count: number): string => (count > 99 ? '99+' : String(count));

export const AlertBadge: React.FC<AlertBadgeProps> = ({ count, level = 'warn', on = 'bar', id }) =>
  count > 0 ? (
    <span
      id={id}
      aria-hidden="true"
      data-acc-alert-badge={level}
      className={`pointer-events-none absolute ${PLACE[on]} inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-ui-error px-1 body-xsmall-emphasized !text-ui-surface-bright ${RING}`}
    >
      {alertBadgeText(count)}
    </span>
  ) : null;

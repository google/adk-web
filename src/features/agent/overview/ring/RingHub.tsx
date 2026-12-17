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
 * The lifecycle ring's hub: the stage's name, stepping down the type ramp
 * until it fits inside the band.
 *
 * The hub link makes it clear which stage the middle text belongs to, with a subtle, simple dashed line and no
 * subtext: the stage hub is the stage's name alone, its status
 * left to the stage item, and at the full size a hub that names a stage draws a dashed spoke from the label to that
 * stage's segment (`hubLinkOf`, `RING_HUB_LINK`).
 */
import React from 'react';
import type { RingStage, RingView } from './lifecycleRingView.ts';
import { hubLinkOf, hubRadius, type RingGeom } from './ringGeometry.ts';
import { RING_HUB_LINK } from './ringPaint.ts';

/** The type roles a hub line takes (`index.css`): size and line height for the fit rule. */
const ROLE = {
  'display-small': { size: 32, line: 38 },
  'headline-large': { size: 28, line: 36 },
  'headline-medium': { size: 24, line: 28 },
  'headline-small': { size: 20, line: 24 },
  'body-small': { size: 13, line: 17 },
} as const;
type Role = keyof typeof ROLE;
/** The main line's ramp, largest first; the full size starts at Headline M. */
const RAMP: readonly Role[] = ['display-small', 'headline-large', 'headline-medium', 'headline-small', 'body-small'];
const MAIN_ROLE: Role = 'headline-medium';
/** The space between the two lines, px. */
const LINE_GAP = 4;

/** The optical nudge per main role, px: a lockup moves up so its ink box sits on the hub's centre. */
const INK_NUDGE: Record<Role, number> = { 'display-small': -3, 'headline-large': -2.5, 'headline-medium': -2, 'headline-small': -1, 'body-small': -0.5 };

/** Google Sans Flex's mean advance at the hub's widths, in em: a little over the real ~0.52, so an estimate never overflows. */
const ADVANCE = 0.56;

interface Lockup {
  main: string;
  sub?: string;
  /** Probe hooks on the main line. */
  hook?: Record<string, string | number>;
}

/** The lockup's box at a main role, px. */
function lockupBox(l: Lockup, role: Role) {
  const r = ROLE[role];
  const mainWidth = l.main.length * r.size * ADVANCE;
  const subWidth = l.sub ? l.sub.length * ROLE['body-small'].size * ADVANCE : 0;
  return { width: Math.max(mainWidth, subWidth), height: r.line + (l.sub ? LINE_GAP + ROLE['body-small'].line : 0) };
}

/** Whether a lockup fits a circle of `radius` centred on it: its half diagonal at most the radius. */
const fits = (l: Lockup, role: Role, radius: number) => {
  const b = lockupBox(l, role);
  return radius > 0 && Math.hypot(b.width / 2, b.height / 2) <= radius;
};

/** The largest fit: the main line down the ramp from `start`, then Body S without its sub line; null when nothing fits. */
function fitLockup(l: Lockup, start: Role, radius: number): { lockup: Lockup; role: Role } | null {
  for (const role of RAMP.slice(RAMP.indexOf(start))) if (fits(l, role, radius)) return { lockup: l, role };
  const bare = { ...l, sub: undefined };
  return l.sub && fits(bare, 'body-small', radius) ? { lockup: bare, role: 'body-small' } : null;
}

/** The stage's name alone at every size. */
const lockupOf = (stage: RingStage | null): Lockup | null => (stage ? { main: stage.label, hook: { 'data-hub-stage': stage.id } } : null);

export const RingHub: React.FC<{
  g: RingGeom;
  view: RingView;
  /** The stage the hub names. */
  stage: RingStage | null;
}> = ({ g, view, stage }) => {
  const full = g.size === 'full';
  // 8px to spare at the full size; the same share of the box at the medium size (8 × 112 / 320).
  const spare = full ? 8 : (8 * g.box) / 320;
  const start = full ? MAIN_ROLE : 'body-small';
  const asked = lockupOf(stage);
  const fit = asked ? fitLockup(asked, start, hubRadius(g) - spare) : null;
  const role = fit?.role;
  const l = fit?.lockup;
  const named = stage;
  const at = named ? view.stages.findIndex((s) => s.id === named.id) : -1;
  const box = l && role ? lockupBox(l, role) : null;
  const link = full && box && role && at >= 0 ? hubLinkOf(g, at, { w: box.width, h: box.height, dy: INK_NUDGE[role] }, RING_HUB_LINK.gap) : null;
  const pt = (p: readonly [number, number]) => `${p[0].toFixed(2)} ${p[1].toFixed(2)}`;
  return (
    <>
      {link && named && (
        <svg
          aria-hidden
          width={g.box}
          height={g.box}
          viewBox={`0 0 ${g.box} ${g.box}`}
          className="pointer-events-none absolute inset-0 overflow-visible"
        >
          {/* Drawn from the segment in, so a dash always starts on the band's edge. */}
          <path
            data-ring-hub-link={named.id}
            d={`M${pt(link.to)}L${pt(link.from)}`}
            fill="none"
            stroke={RING_HUB_LINK.ink}
            strokeWidth={RING_HUB_LINK.width}
            strokeDasharray={RING_HUB_LINK.dash}
          />
        </svg>
      )}
      <div
        data-ring-hub-body="stage"
        data-hub-fit={!fit ? 'none' : role === start && l?.sub === asked?.sub ? 'fit' : 'small'}
        data-hub-size={role ?? 'none'}
        aria-hidden
        className="pointer-events-none absolute inset-0 flex items-center justify-center"
      >
        {l && role && (
          <div data-hub-lockup="" className="flex flex-col items-center" style={{ transform: `translateY(${INK_NUDGE[role]}px)` }}>
            <span className={`flex items-center whitespace-nowrap text-ui-on-surface ${role}`} data-hub-main="">
              <span {...l.hook}>{l.main}</span>
            </span>
            {l.sub && (
              <span className="body-small whitespace-nowrap text-ui-on-surface-variant" style={{ marginTop: LINE_GAP }} data-hub-sub="">
                {l.sub}
              </span>
            )}
          </div>
        )}
      </div>
    </>
  );
};

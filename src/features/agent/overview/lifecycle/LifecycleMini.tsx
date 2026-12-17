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
 * The lifecycle mini: the agents tables' Stage cell, a mini
 * flywheel and the stage's name. The flywheel is the Overview ring at 16px: one segment per stage (Build, Evaluate,
 * Ship, Operate) clockwise from 12 o'clock, in the ring's paints (`RING_PAINT`: the stage the agent is in lit, finished
 * stages soft, the rest and a skipped Evaluate on the track). The name is in ink beside it, as the Status cell draws its
 * glyph and words. The stages are the Overview's own (`useAgentLifecycles`), never a second reading of the rows, so the
 * cell says what the agent's Overview says. What to do next is the card's: Needs attention lists the fixes.
 *
 * A rest on the cell, or keyboard focus on its row, opens a 320px `AccHoverFloat` (`ACC_HOVER_CARD` +
 * `AccHoverHeader/Body/Foot/Action`): where the agent is ("In the Evaluate stage"), the Overview's ring at its medium
 * size beside each stage's line in the Overview's words, then the Overview's next best action, read through the
 * Overview's own hook while the card is open, so its words and its page are the Overview's too. An agent an extension
 * serves has no lifecycle on its Overview, so its cell is a dash.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence } from 'framer-motion';
import { cn } from '../../../../lib/utils.ts';
import { ROUTES } from '../../../../routes.ts';
import { useAppNavigate } from '../../../../platform/core/state.ts';
import type { AgentLifecycle } from '../../../../platform/fleet/agentOverviewModel.ts';
import { nbaSpotOf, nbaWords } from '../AgentLifecycle.tsx';
import { LifecycleRing } from '../ring/LifecycleRing.tsx';
import { lifecycleRingViewOf, ringViewOf } from '../ring/lifecycleRingView.ts';
import { RING_PAINT } from '../ring/ringPaint.ts';
import { useAgentOverview } from '../useAgentOverview.ts';
import { spotQuery } from '../../../../ui/shared/spot.ts';
import { ACC_FOCUS_RING } from '../../../../ui/shared/hoverInk.ts';
import {
  ACC_HOVER_CARD,
  ACC_HOVER_MUTED,
  HoverAction,
  HoverBody,
  HoverFloat,
  HoverFoot,
  HoverHeader,
  hoverUnder,
  focusVisible,
  useHoverCard,
} from '../../../../ui/shared/calm/hoverCard.tsx';
import {
  LIFECYCLE_TRACKS_PENDING,
  lifecycleMiniName,
  lifecycleTracksOf,
  type LifecycleTrack,
  type LifecycleTrackState,
} from './lifecycleMini.ts';
import { ACC_LIFECYCLE_MINI_LOADING, ACC_LIFECYCLE_MINI_UNTRACKED, ADK_DATA_UNMEASURED, accMiniTitle } from '../../../../copy.ts';

/**
 * Each segment's paint, the Overview ring's Spotlight (`ringPaint.ts`): the stage the agent is in lit, finished stages
 * soft, stages not reached on the track. A skipped stage is on the track too, so the skip reads
 * as a gap between filled segments, and the card and the accessible name say "Skipped". At 16px the ring's hollow outline
 * would blur, so the track is a fill.
 */
export const LIFECYCLE_TRACK_PAINT: Record<LifecycleTrackState, string> = {
  done: RING_PAINT.soft,
  current: RING_PAINT.lit,
  open: RING_PAINT.hollow,
  skipped: RING_PAINT.hollow,
};

/**
 * The mini flywheel's geometry, px, in the Status glyph's 16px box: 13.5px across (`check_circle`'s disc is 13.3px), a
 * 3.5px band, and a 10° cut between segments (1.2px at the rim): enough that two finished stages still count as two, thin
 * enough that the ring reads as the flywheel and not a spinner.
 */
export const MINI_RING = { box: 16, outer: 6.75, band: 3.5, cut: 10 } as const;

/** One segment: the arc at the band's middle radius from `a0` to `a1`, degrees clockwise from 12 o'clock. */
function miniArc(a0: number, a1: number): string {
  const c = MINI_RING.box / 2;
  const r = MINI_RING.outer - MINI_RING.band / 2;
  const at = (a: number) => `${(c + r * Math.sin((a * Math.PI) / 180)).toFixed(3)} ${(c - r * Math.cos((a * Math.PI) / 180)).toFixed(3)}`;
  return `M${at(a0)}A${r} ${r} 0 0 1 ${at(a1)}`;
}

/** The cell's mark: the Overview ring at 16px, in the Status glyph's 16 x 20 box. */
const MiniRing: React.FC<{ tracks: readonly LifecycleTrack[] }> = ({ tracks }) => {
  const step = 360 / tracks.length;
  return (
    <span aria-hidden data-lifecycle-mini-track="" className="flex h-5 w-4 shrink-0 items-center justify-center">
      <svg width={MINI_RING.box} height={MINI_RING.box} viewBox={`0 0 ${MINI_RING.box} ${MINI_RING.box}`}>
        {tracks.map((t, i) => (
          <path
            key={t.stage}
            data-stage={t.stage}
            data-stage-state={t.state}
            d={miniArc(i * step + MINI_RING.cut / 2, (i + 1) * step - MINI_RING.cut / 2)}
            fill="none"
            stroke={LIFECYCLE_TRACK_PAINT[t.state]}
            strokeWidth={MINI_RING.band}
          />
        ))}
      </svg>
    </span>
  );
};

export interface LifecycleMiniProps {
  /** The agent, whose Overview the card reads its next best action from. */
  app: string;
  /** Where the agent is (`useAgentLifecycles`): null when its Overview draws no lifecycle, undefined while it loads. */
  lifecycle: AgentLifecycle | null | undefined;
  className?: string;
}

const MINI_CARD_WIDTH: React.CSSProperties = { width: 320 };
/** The hover target: the row's height, 8px past the mark and the name, which sit 6px apart as in the Status cell. */
const CELL = '-mx-2 -my-2 inline-flex h-9 max-w-full items-center gap-1.5 whitespace-nowrap rounded-small px-2 align-top';

/**
 * The card's ring and next best action from the agent's Overview facts (`useAgentOverview`, the page's own reads), so the
 * action reads and lands as the Overview's button does; until they answer, the ring is the cell's lifecycle and the
 * action waits rather than guess.
 */
const MiniCardBody: React.FC<{ app: string; lifecycle: AgentLifecycle; tracks: readonly LifecycleTrack[]; name: string; onGo: () => void }> = ({
  app,
  lifecycle,
  tracks,
  name,
  onGo,
}) => {
  const navigate = useAppNavigate();
  const { facts } = useAgentOverview(app);
  const ring = useMemo(() => (facts ? lifecycleRingViewOf(facts) : null), [facts]);
  const fallback = useMemo(
    () => ({ ...ringViewOf(app, lifecycle.stages, { kind: 'view', route: ROUTES.DEV_TOOLS_ADK_AGENT_OVERVIEW }, lifecycle.improve), name }),
    [app, lifecycle, name],
  );
  const next = ring?.next;
  return (
    <>
      <HoverBody blocks>
        <div className="flex items-center gap-6 py-2" style={{ paddingBlock: 8, gap: 24 }}>
          <div className="shrink-0" data-mini-card-ring="">
            <LifecycleRing view={ring ?? fallback} size="medium" />
          </div>
          <div className="flex min-w-0 flex-1 flex-col" style={{ gap: 4 }} data-mini-card-stages="">
            {tracks.map((t) => {
              const now = t.state === 'current';
              return (
                <div key={t.stage} className="flex items-baseline justify-between gap-2" data-mini-card-stage={t.stage} data-stage-state={t.state}>
                  <span className={cn('min-w-0', t.state === 'open' || t.state === 'skipped' ? ACC_HOVER_MUTED : undefined)}>{t.label}</span>
                  <span data-mini-card-stage-status={t.stage} className={cn('shrink-0 whitespace-nowrap', now ? undefined : ACC_HOVER_MUTED)}>
                    {t.status}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </HoverBody>
      {next && (
        <HoverFoot>
          <HoverAction
            primary
            icon="arrow_forward"
            tabIndex={-1}
            data-mini-card-next={next.kind}
            onClick={() => {
              onGo();
              navigate(next.route, { app, ...spotQuery(nbaSpotOf(next), next.params ?? {}) });
            }}
          >
            {nbaWords(next).title}
          </HoverAction>
        </HoverFoot>
      )}
    </>
  );
};

export const LifecycleMini: React.FC<LifecycleMiniProps> = ({ app, lifecycle, className }) => {
  const tracks = useMemo(() => (lifecycle ? lifecycleTracksOf(lifecycle) : LIFECYCLE_TRACKS_PENDING), [lifecycle]);
  const name = lifecycle ? lifecycleMiniName(lifecycle) : ACC_LIFECYCLE_MINI_LOADING;
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const hover = useHoverCard();
  // A tap opens the card; a mouse click falls through to the row.
  const touched = useRef(false);
  const live = !!lifecycle;

  useEffect(() => {
    const row = live ? anchor?.closest<HTMLElement>('[data-acc-table-row]') : null;
    if (!row) return undefined;
    const onFocusIn = (e: FocusEvent) => {
      if (e.target instanceof Element && focusVisible(e.target)) hover.show();
    };
    const onFocusOut = (e: FocusEvent) => {
      const next = e.relatedTarget as Node | null;
      if (next && row.contains(next)) return;
      hover.leave();
    };
    row.addEventListener('focusin', onFocusIn);
    row.addEventListener('focusout', onFocusOut);
    return () => {
      row.removeEventListener('focusin', onFocusIn);
      row.removeEventListener('focusout', onFocusOut);
    };
  }, [anchor, hover, live]);

  // Touch has no hover: a tap opens the card and a tap anywhere else closes it.
  useEffect(() => {
    if (!hover.open) return undefined;
    const onDown = (e: PointerEvent) => {
      if (e.target instanceof Element && (anchor?.contains(e.target) || e.target.closest('[data-lifecycle-mini-card]'))) return;
      hover.close();
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, [anchor, hover]);

  if (lifecycle === null) {
    return (
      <span role="img" aria-label={ACC_LIFECYCLE_MINI_UNTRACKED} data-lifecycle-mini="untracked" className={cn(CELL, className)}>
        <span aria-hidden>{ADK_DATA_UNMEASURED}</span>
      </span>
    );
  }
  if (!lifecycle) {
    return (
      <span role="img" aria-label={name} aria-busy data-lifecycle-mini="pending" className={cn(CELL, className)}>
        <MiniRing tracks={tracks} />
      </span>
    );
  }

  return (
    <>
      <span
        ref={setAnchor}
        role="img"
        tabIndex={0}
        aria-label={name}
        data-lifecycle-mini="row"
        data-lifecycle-current={lifecycle.current}
        className={cn(CELL, ACC_FOCUS_RING, className)}
        onPointerEnter={(e) => {
          if (e.pointerType !== 'touch') hover.enter(e.currentTarget);
        }}
        onPointerLeave={hover.leave}
        onPointerDown={(e) => {
          touched.current = e.pointerType === 'touch';
        }}
        onClick={(e) => {
          if (!touched.current) return;
          e.stopPropagation();
          if (hover.open) hover.close();
          else hover.show();
        }}
        onFocus={(e) => {
          if (focusVisible(e.currentTarget)) hover.show();
        }}
        onBlur={hover.leave}
      >
        <MiniRing tracks={tracks} />
        <span data-lifecycle-mini-stage="" className="min-w-0 truncate text-ui-on-surface">
          {lifecycle.current}
        </span>
      </span>
      <AnimatePresence>
        {hover.open && anchor && (
          <HoverFloat
            anchor={anchor}
            place={(own, a) => hoverUnder(own, a, a.left + 320 <= window.innerWidth - 8 ? 'start' : 'end', 0)}
            interactive
            onPointerEnter={hover.hold}
            onPointerLeave={hover.leave}
          >
            {/* A press stays in the card: React carries events through the portal to the table row, which opens the agent. */}
            <div data-lifecycle-mini-card="" className={ACC_HOVER_CARD} style={MINI_CARD_WIDTH} onClick={(e) => e.stopPropagation()}>
              <HoverHeader title={accMiniTitle(lifecycle.current)} />
              <MiniCardBody app={app} lifecycle={lifecycle} tracks={tracks} name={name} onGo={hover.close} />
            </div>
          </HoverFloat>
        )}
      </AnimatePresence>
    </>
  );
};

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
 * The Overview's lifecycle section body:
 * the Spotlight ring and stage items in one `AccSectionCard` (`#agent-life-cycle-card`) with a 1px vertical hairline
 * (`ACC_CARD_DIVIDER_START`) between the two equal columns (`grid-cols-2`), stacking to one column (`grid-cols-1`,
 * `ACC_CARD_DIVIDER_ABOVE`) when narrower than `2 * minCol`. The stage items come first in DOM order, the ring on their right.
 */
import React, { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { cn } from '../../../../lib/utils.ts';
import { ACC_CARD_DIVIDER_ABOVE, ACC_CARD_DIVIDER_START } from '../../../../ui/shared/card.ts';
import type { OverviewFacts } from '../../../../platform/fleet/agentOverviewModel.ts';
import { LifecycleRing, lifecycleRingBox } from './LifecycleRing.tsx';
import { lifecycleRingViewOf, type RingStageId } from './lifecycleRingView.ts';
import { RING_TUNE_DEFAULTS } from '../../../../platform/shared/ringTune.ts';
import { RingStageBlocks } from './RingStageBlocks.tsx';

/** The stage items column's least content width, px. */
const BLOCKS_MIN_PX = 320;
/** The room between each section's content and the divider between them, px (matches the section card's 24px room). */
const DIVIDER_ROOM_PX = 24;

const matchesHover = (el: Element): boolean => {
  try {
    return el.matches(':hover');
  } catch {
    return false;
  }
};

const stageFromTarget = (target: EventTarget | null): { stage: RingStageId; from: 'ring' | 'item' } | null => {
  if (!(target instanceof Element)) return null;
  const seg = target.closest('[data-ring-segment]');
  if (seg) {
    const id = seg.getAttribute('data-ring-segment') as RingStageId | null;
    if (id) return { stage: id, from: 'ring' };
  }
  const item = target.closest('[data-ring-item]');
  if (item) {
    const id = item.getAttribute('data-ring-item') as RingStageId | null;
    if (id) return { stage: id, from: 'item' };
  }
  if (target.closest('[data-ring-improve-loop]')) return { stage: 'Operate', from: 'item' };
  return null;
};

export const LifecycleRingBody: React.FC<{
  facts: OverviewFacts;
  id?: string;
}> = ({ facts, id = 'agent-life-cycle-body' }) => {
  const view = useMemo(() => lifecycleRingViewOf(facts), [facts]);
  const tune = RING_TUNE_DEFAULTS;
  const { pad } = tune;
  const gridEl = useRef<HTMLDivElement | null>(null);
  const [columns, setColumns] = useState<1 | 2>(2);
  // A phone's card is narrower than the 320px ring: shrink the figure to the room instead of clipping it.
  const [fit, setFit] = useState(1);
  const ringPx = lifecycleRingBox('full', tune) + 2 * pad;
  const minCol = Math.max(lifecycleRingBox('full', tune) + 2 * pad, BLOCKS_MIN_PX) + DIVIDER_ROOM_PX;
  // Ignore synthetic pointerenter events when the card mounts directly beneath a stationary cursor (e.g. clicking an agent row on Home).
  const awaitingMove = useRef(false);
  const initialPointer = useRef<{ x: number; y: number } | null>(null);

  useLayoutEffect(() => {
    const el = gridEl.current;
    if (!el) return undefined;
    if (matchesHover(el)) {
      awaitingMove.current = true;
      initialPointer.current = null;
    }
    const measure = () => {
      const w = el.getBoundingClientRect().width;
      if (w <= 0) return;
      setColumns(w >= 2 * minCol ? 2 : 1);
      setFit(w < ringPx ? w / ringPx : 1);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [minCol, ringPx]);

  const [hover, setHover] = useState<{ stage: RingStageId; from: 'ring' | 'item' } | null>(null);
  const hovered = hover?.stage ?? null;
  const onRingHover = useCallback((stage: RingStageId | null) => {
    if (stage !== null && awaitingMove.current) return;
    setHover(stage ? { stage, from: 'ring' } : null);
  }, []);
  const onItemHover = useCallback((stage: RingStageId | null) => {
    if (stage !== null && awaitingMove.current) return;
    setHover(stage ? { stage, from: 'item' } : null);
  }, []);
  const onGridPointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (!awaitingMove.current) return;
    const prev = initialPointer.current;
    if (!prev) {
      initialPointer.current = { x: e.clientX, y: e.clientY };
      return;
    }
    if (Math.abs(e.clientX - prev.x) < 1 && Math.abs(e.clientY - prev.y) < 1) return;
    awaitingMove.current = false;
    initialPointer.current = null;
    setHover(stageFromTarget(e.target));
  }, []);
  const onGridPointerLeave = useCallback(() => {
    awaitingMove.current = false;
    initialPointer.current = null;
    setHover(null);
  }, []);

  const seamOf = (first: boolean) =>
    columns === 2 ? (first ? 'pe-6' : cn(ACC_CARD_DIVIDER_START, 'ps-6')) : first ? 'pb-6' : cn(ACC_CARD_DIVIDER_ABOVE, 'pt-6');

  const progress = (first: boolean) => (
    <div
      key="progress"
      data-ring-section="progress"
      className={cn('flex min-w-0 items-center justify-center', seamOf(first))}
    >
      <div data-ring-figure="" className="box-content shrink-0" style={{ padding: pad, zoom: fit < 1 ? fit : undefined }}>
        <LifecycleRing view={view} tune={tune} size="full" selected={hovered} hovered={hovered} onHover={onRingHover} />
      </div>
    </div>
  );

  const stages = (first: boolean) => (
    <div key="stages" data-ring-section="stages" className={cn('flex min-w-0 flex-col', seamOf(first))}>
      <RingStageBlocks view={view} lit={hover?.from === 'ring' ? hover.stage : null} onHover={onItemHover} />
    </div>
  );

  return (
    <div
      ref={gridEl}
      id={id}
      data-ring-align="center"
      data-ring-side="right"
      data-ring-columns={columns}
      onPointerMove={onGridPointerMove}
      onPointerLeave={onGridPointerLeave}
      className={cn('grid min-w-0', columns === 2 ? 'grid-cols-2' : 'grid-cols-1')}
    >
      {/* The stage items first, the ring on their right: DOM order is the order seen, so tab order follows it and, when
          stacked in one column, the items sit on top. */}
      {stages(true)}
      {progress(false)}
    </div>
  );
};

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
 * The lifecycle ring:
 * Spotlight in colour, one design with no option branches. One segment per ADLC stage clockwise from 12 o'clock, stage
 * glyphs at full size when they fit, and the hub (`RingHub`: the stage's name).
 */
import React, { useCallback, useId, useMemo } from 'react';
import type { RingStageId, RingView } from './lifecycleRingView.ts';
import { glyphAngle, polar, ringGeomOf } from './ringGeometry.ts';
import { RingHub } from './RingHub.tsx';
import { ringStagePaint, type RingPaintOf } from './ringPaint.ts';
import { RING_TUNE_DEFAULTS, RING_TUNE_SPECS, type RingTune } from '../../../../platform/shared/ringTune.ts';
import { RingGlyph, RingSegment } from './RingParts.tsx';

/**
 * The ring's box at the code's defaults, px: square (`full` follows `tune.size`: `lifecycleRingBox`).
 */
export const LIFECYCLE_RING_SIZE = { full: 320, medium: 112 } as const;
export type LifecycleRingSize = keyof typeof LIFECYCLE_RING_SIZE;

/** The ring's box in px: the tune's size at the full size (clamped to its range), 112 at the medium size. */
export const lifecycleRingBox = (size: LifecycleRingSize, tune: RingTune = RING_TUNE_DEFAULTS): number => {
  if (size === 'medium') return LIFECYCLE_RING_SIZE.medium;
  const spec = RING_TUNE_SPECS.size;
  const [min, max] = spec.kind === 'range' ? [spec.min, spec.max] : [LIFECYCLE_RING_SIZE.full, LIFECYCLE_RING_SIZE.full];
  return Number.isFinite(tune.size) ? Math.max(min, Math.min(max, tune.size)) : LIFECYCLE_RING_SIZE.full;
};

export interface LifecycleRingProps {
  view: RingView;
  size: LifecycleRingSize;
  /** The stage in focus (full size): pointed at on its item or its segment. */
  selected?: RingStageId | null;
  /** The stage under the pointer, on the ring or on its item (full size). */
  hovered?: RingStageId | null;
  /** The pointer entered a segment (its id) or left the ring (`null`). Without it the ring takes no pointer. */
  onHover?: (id: RingStageId | null) => void;
  /** A segment was pressed. Without it the ring takes no press. */
  onSelect?: (id: RingStageId) => void;
  /** The tunable parameters (`ringTune.ts`); the code's defaults when absent. */
  tune?: RingTune;
  /** Each stage's own paint, for a ring outside the Agent Overview (the onboarding's primary colors); else Spotlight. */
  paintOf?: RingPaintOf;
}

export const LifecycleRing: React.FC<LifecycleRingProps> = ({
  view,
  size,
  selected,
  hovered,
  onHover,
  onSelect,
  tune = RING_TUNE_DEFAULTS,
  paintOf,
}) => {
  const stages = view.stages;
  const g = useMemo(() => ringGeomOf(size, tune, stages.length), [size, tune, stages.length]);
  const full = size === 'full';
  const uid = `lr${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const interactive = full && !!(onHover || onSelect);
  const pressable = interactive && !!onSelect;
  const sel = interactive ? (selected ?? null) : null;
  const hov = interactive ? (hovered ?? null) : null;
  const paints = useMemo(() => stages.map((s) => ringStagePaint(s, view.current)), [stages, view.current]);
  const inks = useMemo(() => (paintOf ? paints.map((sp, i) => paintOf(i, sp)) : null), [paintOf, paints]);
  // The stage in focus is outlined at the full size; the hub follows the stage under the pointer.
  const focusMode = full ? 'highlight' : 'none';
  const highlightOf = (id: RingStageId) => full && sel === id;
  const followed = hov ?? sel;
  const hubStage = stages.find((s) => s.id === (followed ?? view.current)) ?? null;

  const glyphs = useMemo(() => {
    if (!full || g.glyph <= 0) return [];
    return stages.map((s, i) => ({ s, i, at: polar(g, g.rm, glyphAngle(g, i)) }));
  }, [full, g, stages]);

  const onMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (hov === null) return;
      const target = e.target as Element;
      if (target.closest('[data-ring-segment]')) return;
      const box = e.currentTarget.getBoundingClientRect();
      const d = Math.hypot(e.clientX - box.left - g.cx, e.clientY - box.top - g.cy);
      if (d < g.r || d > g.R) onHover?.(null);
    },
    [hov, g, onHover],
  );

  const px = g.box;

  return (
    <div
      role="img"
      aria-label={view.name}
      data-lifecycle-ring=""
      data-ring-size={size}
      data-ring-hub="stage"
      data-ring-focus={focusMode}
      style={{ position: 'relative', width: px, height: px, flex: 'none' }}
      onPointerMove={interactive ? onMove : undefined}
      onPointerLeave={interactive ? () => onHover?.(null) : undefined}
    >
      <svg aria-hidden width={px} height={px} viewBox={`0 0 ${px} ${px}`} style={{ position: 'absolute', inset: 0, overflow: 'visible' }}>
        <g data-ring-band="">
          {stages.map((s, i) => (
            <RingSegment
              key={s.id}
              g={g}
              i={i}
              stage={s}
              sp={paints[i]!}
              ink={inks?.[i]}
              uid={uid}
              selected={sel === s.id}
              highlighted={highlightOf(s.id)}
              hovered={hov === s.id}
              interactive={interactive}
              pressable={pressable}
              onEnter={() => onHover?.(s.id)}
              onPress={() => onSelect?.(s.id)}
            />
          ))}
        </g>
      </svg>
      {glyphs.length > 0 && (
        <div aria-hidden style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
          {glyphs.map(({ s, i, at }) => (
            <RingGlyph
              key={s.id}
              g={g}
              stage={s}
              at={at}
              color={inks?.[i]?.ink}
            />
          ))}
        </div>
      )}
      <RingHub g={g} view={view} stage={hubStage} />
    </div>
  );
};

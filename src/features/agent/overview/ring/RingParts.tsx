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
 * The lifecycle ring's parts: one
 * segment (its Spotlight paint, the highlight's outline, the hover layer and the pointer target) and a stage glyph.
 * Nothing turns.
 */
import React, { useMemo } from 'react';
import { Icon } from '../../../../styles/Icons.tsx';
import type { RingStage } from './lifecycleRingView.ts';
import { segmentPath, type RingGeom } from './ringGeometry.ts';
import { RING_HIGHLIGHT_INK, RING_HOVER_LAYER, RING_PAINT, type RingStageInk, type RingStagePaint } from './ringPaint.ts';

/** The UI kit standard curve: the highlight and the hover layer. */
const RING_STANDARD_CSS = 'cubic-bezier(0.4, 0, 0.2, 1)';
/** `focus: 'highlight'`: the outline's width inside the segment's edge, px (the UI kit focus ring's 2px). */
const RING_HIGHLIGHT_STROKE = 2;
/** The hover layer's fade, ms: the UI kit state layer's 150ms. */
const HOVER_MS = 150;

export const RingSegment: React.FC<{
  g: RingGeom;
  i: number;
  stage: RingStage;
  sp: RingStagePaint;
  /** The stage's own paint (`LifecycleRing`'s `paintOf`), instead of the Spotlight tiers. */
  ink?: RingStageInk;
  /** A unique prefix for this ring's clip ids. */
  uid: string;
  /** The stage in focus: pointed at (`data-seg-selected`). */
  selected: boolean;
  /** `focus: 'highlight'` and in focus: the on-surface outline inside its edge (`data-seg-highlighted`). */
  highlighted?: boolean;
  hovered: boolean;
  /** Takes the pointer (hover). */
  interactive: boolean;
  /** Can be pressed (`onSelect`): the pointer cursor and the press; else the default cursor. */
  pressable?: boolean;
  onEnter?: () => void;
  onPress?: () => void;
}> = ({ g, i, stage, sp, ink, uid, selected, highlighted = false, hovered, interactive, pressable = false, onEnter, onPress }) => {
  const seg = useMemo(() => segmentPath(g, i), [g, i]);
  return (
    <g
      data-ring-segment={stage.id}
      data-seg-state={stage.state}
      data-seg-selected={selected ? 'true' : 'false'}
      data-seg-highlighted={highlighted ? 'true' : 'false'}
      data-seg-hovered={hovered ? 'true' : 'false'}
      style={{
        cursor: pressable ? 'pointer' : undefined,
        pointerEvents: interactive ? 'auto' : 'none',
      }}
      onPointerEnter={interactive ? onEnter : undefined}
      onClick={pressable ? onPress : undefined}
    >
      {sp === 'hollow' ? (
        <>
          <clipPath id={`${uid}-h${i}`}>
            <path d={seg} />
          </clipPath>
          {ink && <path d={seg} fill={ink.fill} />}
          {/* The outline inside the shape: a stroke twice as wide, clipped to it, so its outer edge is the segment's. */}
          <path
            data-ring-hollow=""
            d={seg}
            fill="none"
            stroke={ink?.edge ?? RING_PAINT.hollow}
            strokeWidth={2 * g.hollowStroke}
            clipPath={`url(#${uid}-h${i})`}
          />
        </>
      ) : (
        <path d={seg} fill={ink?.fill ?? RING_PAINT[sp]} />
      )}
      {interactive && (
        // The highlight (`focus: 'highlight'`): a stroke twice the outline's width, clipped to the shape, so the outline
        // lies inside the segment's edge, over the paint and under the hover layer, fading as the layer does. Only a ring
        // that takes the pointer draws it.
        <>
          <clipPath id={`${uid}-o${i}`}>
            <path d={seg} />
          </clipPath>
          <path
            data-ring-outline=""
            d={seg}
            fill="none"
            stroke={RING_HIGHLIGHT_INK}
            strokeWidth={2 * RING_HIGHLIGHT_STROKE}
            clipPath={`url(#${uid}-o${i})`}
            style={{ opacity: highlighted ? 1 : 0, transition: `opacity ${HOVER_MS}ms ${RING_STANDARD_CSS}`, pointerEvents: 'none' }}
          />
        </>
      )}
      {/* The hover layer over the paint; it is also the whole segment's pointer target (opacity keeps it hit-testable). */}
      <path
        data-ring-hover=""
        d={seg}
        fill={RING_HOVER_LAYER}
        style={{ opacity: hovered ? 1 : 0, transition: `opacity ${HOVER_MS}ms ${RING_STANDARD_CSS}` }}
      />
    </g>
  );
};

/**
 * A stage glyph: the `<Icon>` at the geometry's glyph size (16, 20 or 24: `ringGlyphOf`), upright, centred on its place
 * on the mid radius, in on-surface (`RING_PAINT.glyph`) on any ground. Filled = finished: a finished
 * stage draws the glyph's filled form (`<Icon filled>`), any other its outline.
 */
export const RingGlyph: React.FC<{
  g: RingGeom;
  stage: RingStage;
  at: readonly [number, number];
  /** The glyph's ink on its stage's own paint (`RingStageInk.ink`); on-surface when absent. */
  color?: string;
}> = ({ g, stage, at, color }) => {
  const finished = stageFinished(stage);
  return (
    <span
      data-ring-glyph={stage.id}
      data-glyph-filled={finished ? 'true' : 'false'}
      style={{
        position: 'absolute',
        left: at[0] - g.glyph / 2,
        top: at[1] - g.glyph / 2,
        width: g.glyph,
        height: g.glyph,
      }}
    >
      <span className="flex h-full w-full items-center justify-center" style={{ color: color ?? RING_PAINT.glyph }}>
        <Icon size={g.glyph} filled={finished} aria-hidden>
          {stage.glyph}
        </Icon>
      </span>
    </span>
  );
};

/** A stage whose counted steps are all done: its glyph draws filled. */
const stageFinished = (stage: RingStage) => stage.total > 0 && stage.done === stage.total;

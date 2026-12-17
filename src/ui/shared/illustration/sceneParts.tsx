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
 * The parts every picture is drawn from (the house grammar): the agent face, kit shapes as
 * props and grounds, and 1.5px ink lines on small props. Flat and geometric: no outline on a fill, no gradient, no shadow,
 * no texture. Every fill is a UI kit role through its CSS variable, so one drawing serves both themes.
 *
 * The face is the brand face (`agent-identity/DESIGN.md`, `adk/brand/avatar/AgentAvatar.tsx`): the ADK stadium, 28 by 17
 * on the 48 grid, one solid ink, two dot eyes 10.4 apart and 2.3 across in radius. Eyes only: no mouth, brows or other
 * feature. The eyes are cut out of the head, so whatever is behind the face shows through them, on any ground, in either
 * theme. Expressions are the guide's: dots (calm), smile (good standing only), error (`> <`, the unreachable scene only).
 * It is drawn from those proportions at every size, so the picture's face and the product's face are one character.
 */
import React, { createContext, useContext, useId } from 'react';
import { motion } from 'framer-motion';
import { shapePath, type ShapeName } from '../shape/shapeKit.ts';

/**
 * The roles a picture may paint with (the contract's grammar). No categorical hue; status only as `error`, once. Ground,
 * prop and mark go through the scene's own variables (`accScene.css`), which name UI kit roles per theme: in dark the
 * accent fill (#1F3B9B) sits too close to the accent container (#192967) to tell a prop from its ground, so props take
 * accent-fixed there.
 */
export const SCENE_INK = {
  /** The face and the 1.5px lines on small props. */
  ink: 'var(--sys-color-on-surface)',
  /** Grounds: the large soft shape behind a scene (accent-container). */
  ground: 'var(--acc-scene-ground, var(--sys-color-accent-container))',
  /** Props (accent; accent-fixed in dark). */
  prop: 'var(--acc-scene-prop, var(--sys-color-accent))',
  /** Accent ink, sparingly: one small mark at most per scene. */
  mark: 'var(--acc-scene-mark, var(--sys-color-accent-fixed))',
  /** Neutral fills: tracks and the like. Translucent ink, so it reads on paper and on a card. */
  low: 'var(--sys-color-on-surface-low)',
  /** The unreachable scene's one error mark. */
  error: 'var(--sys-color-error)',
} as const;

/** The 1.5px line, the same on screen at both scene sizes (`vector-effect: non-scaling-stroke`). */
const SCENE_LINE = 1.5;

export type FaceEyes = 'dots' | 'smile' | 'error';

/**
 * What a face reads from its scene: when it blinks (seconds from mount; never again), whether the pointer is on the
 * scene, and whether motion is off.
 */
export interface SceneMotion {
  blinkAt: number;
  hover: boolean;
  still: boolean;
}
export const SceneMotionContext = createContext<SceneMotion>({ blinkAt: 0, hover: false, still: true });

/** The head's proportions on the 48 grid. */
const HEAD_H = 17 / 28;
const EYE_DX = 5.2 / 28;
const EYE_R = 2.3 / 28;
const EYE_STROKE = 2.3 / 28;

/**
 * The agent face, centred on (`x`, `y`), `w` wide. `gaze` turns the eyes, in eye radii ([1, 0] looks right). On hover
 * the face answers once: a calm face looks at you (its gaze returns to the middle and lifts a little); a smiling face
 * (good news) rises a step, the guide's greeting without the orbit. Reduced motion: no answer.
 */
export const SceneFace: React.FC<{ x: number; y: number; w: number; eyes?: FaceEyes; gaze?: readonly [number, number]; fill?: string }> = ({
  x,
  y,
  w,
  eyes = 'dots',
  gaze = [0, 0],
  fill = SCENE_INK.ink,
}) => {
  const { blinkAt, hover, still } = useContext(SceneMotionContext);
  const mask = `acc-face-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const h = w * HEAD_H;
  const er = w * EYE_R;
  const dx = w * EYE_DX;
  const sw = w * EYE_STROKE;
  const s = w / 28;
  const look = hover && !still ? (eyes === 'dots' ? [0, -0.5] : gaze) : gaze;
  const lift = hover && !still && eyes === 'smile' ? -h * 0.14 : 0;
  const eyeShapes =
    eyes === 'dots' ? (
      <>
        <circle cx={x - dx} cy={y} r={er} />
        <circle cx={x + dx} cy={y} r={er} />
      </>
    ) : eyes === 'smile' ? (
      <path
        d={`M${x - 7.5 * s} ${y + 1.3 * s}Q${x - 5.2 * s} ${y - 1.8 * s} ${x - 2.9 * s} ${y + 1.3 * s}M${x + 2.9 * s} ${y + 1.3 * s}Q${x + 5.2 * s} ${y - 1.8 * s} ${x + 7.5 * s} ${y + 1.3 * s}`}
        style={{ fill: 'none', stroke: 'black', strokeWidth: sw, strokeLinecap: 'round' }}
      />
    ) : (
      <path
        d={`M${x - 6.6 * s} ${y - 2.1 * s}L${x - 3.6 * s} ${y}L${x - 6.6 * s} ${y + 2.1 * s}M${x + 6.6 * s} ${y - 2.1 * s}L${x + 3.6 * s} ${y}L${x + 6.6 * s} ${y + 2.1 * s}`}
        style={{ fill: 'none', stroke: 'black', strokeWidth: sw, strokeLinecap: 'round', strokeLinejoin: 'round' }}
      />
    );
  return (
    <motion.g data-scene-face={eyes} initial={false} animate={{ y: lift }} transition={{ type: 'spring', stiffness: 380, damping: 31 }}>
      <defs>
        <mask id={mask} maskUnits="userSpaceOnUse" x={x - w} y={y - w} width={w * 2} height={w * 2}>
          <rect x={x - w} y={y - w} width={w * 2} height={w * 2} fill="white" />
          <motion.g
            fill="black"
            initial={false}
            animate={{ x: look[0] * er * 0.9, y: look[1] * er * 0.9 }}
            transition={{ type: 'spring', stiffness: 380, damping: 31 }}
          >
            {/* One blink as the scene settles, then still. Only dot eyes blink; a smile or `> <` stays as drawn. */}
            <motion.g
              data-scene-blink=""
              style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
              initial={{ scaleY: 1 }}
              animate={eyes === 'dots' && !still ? { scaleY: [1, 1, 0.1, 1] } : { scaleY: 1 }}
              transition={eyes === 'dots' && !still ? { duration: 0.22, times: [0, 0.01, 0.45, 1], delay: blinkAt, ease: 'easeInOut' } : { duration: 0 }}
            >
              {eyeShapes}
            </motion.g>
          </motion.g>
        </mask>
      </defs>
      <rect x={x - w / 2} y={y - h / 2} width={w} height={h} rx={h / 2} style={{ fill }} mask={`url(#${mask})`} />
    </motion.g>
  );
};

/** A kit shape in the square box of side `size` centred on (`x`, `y`), turned `rot` degrees. */
export const SceneShape: React.FC<{ name: ShapeName; x: number; y: number; size: number; fill: string; rot?: number; h?: number }> = ({
  name,
  x,
  y,
  size,
  fill,
  rot,
  h = size,
}) => (
  <path
    data-scene-shape={name}
    d={shapePath(name, { x: x - size / 2, y: y - h / 2, width: size, height: h })}
    style={{ fill }}
    transform={rot ? `rotate(${rot} ${x} ${y})` : undefined}
  />
);

/** A 1.5px ink line (or `stroke` role), round caps, the same width on screen at both sizes. */
export const SceneLine: React.FC<{ d: string; stroke?: string; dash?: string }> = ({ d, stroke = SCENE_INK.ink, dash }) => (
  <path
    d={d}
    vectorEffect="non-scaling-stroke"
    style={{ fill: 'none', stroke, strokeWidth: SCENE_LINE, strokeLinecap: 'round', strokeLinejoin: 'round', strokeDasharray: dash }}
  />
);

/** A rounded rectangle fill (the stadium of a ghost head, a bar, a panel). */
export const SceneRect: React.FC<{ x: number; y: number; w: number; h: number; r?: number; fill: string }> = ({ x, y, w, h, r = 0, fill }) => (
  <rect x={x} y={y} width={w} height={h} rx={r} style={{ fill }} />
);

/** A rounded rectangle as a path, for holes and holed grounds. */
export const rrect = (x: number, y: number, w: number, h: number, r: number) =>
  `M${x + r} ${y}H${x + w - r}A${r} ${r} 0 0 1 ${x + w} ${y + r}V${y + h - r}A${r} ${r} 0 0 1 ${x + w - r} ${y + h}H${x + r}A${r} ${r} 0 0 1 ${x} ${y + h - r}V${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}Z`;

/** A kit shape's path in the square box of side `size` centred on (`x`, `y`), for holes. */
export const shapeAt = (name: ShapeName, x: number, y: number, size: number) => shapePath(name, { x: x - size / 2, y: y - size / 2, width: size, height: size });

/**
 * An empty place: a dashed 1.5px ink outline of any path (a socket, a span not yet run). The one way a scene says
 * "nothing here yet", so it reads on paper and on a card in both themes. A hole cut through a pale ground
 * vanished on a tonal ground in light, so empty places are outlines, never holes.
 */
export const SceneEmpty: React.FC<{ d: string; rot?: readonly [number, number, number] }> = ({ d, rot }) => (
  <path
    data-scene-empty=""
    d={d}
    transform={rot ? `rotate(${rot[0]} ${rot[1]} ${rot[2]})` : undefined}
    vectorEffect="non-scaling-stroke"
    style={{ fill: 'none', stroke: SCENE_INK.ink, strokeWidth: SCENE_LINE, strokeDasharray: '3 4', strokeLinecap: 'round', strokeLinejoin: 'round' }}
  />
);

/** An empty agent place: the empty outline in the head's stadium (an agent that is not there yet). */
export const SceneSlot: React.FC<{ x: number; y: number; w: number }> = ({ x, y, w }) => {
  const h = w * HEAD_H;
  return (
    <rect
      data-scene-slot=""
      data-scene-empty=""
      x={x - w / 2}
      y={y - h / 2}
      width={w}
      height={h}
      rx={h / 2}
      vectorEffect="non-scaling-stroke"
      style={{ fill: 'none', stroke: SCENE_INK.ink, strokeWidth: SCENE_LINE, strokeDasharray: '3 4', strokeLinecap: 'round' }}
    />
  );
};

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
 * One picture from the scene registry (`accScenes.tsx`): `<AccScene name size />`.
 *
 * Decorative: `aria-hidden`, never focusable, no pointer cursor, no state layer; the facts and actions around it stay live
 * text. Motion: as the scene mounts its parts settle once in draw order, 40ms apart, from 96% scale and transparent on the
 * expressive spatial spring (damping ratio 0.8, so no visible wobble; opacity eases and never overshoots); the face
 * blinks once as the last part lands; then everything is still. No loop at rest. The pointer on the scene gets one small
 * answer from the face (it looks at you, or a good-news face rises a step). Reduced motion: no movement at all, the
 * finished scene in place.
 */
import React, { useMemo, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { ACC_SCENE_BOX, ACC_SCENE_GRID, ACC_SCENES, type SceneName, type SceneSize } from './scenes.tsx';
import { SceneMotionContext } from './sceneParts.tsx';
import './scene.css';

/** Seconds between two parts' entrances, and the face's blink after the last part starts. */
export const ACC_SCENE_STEP = 0.04;
const BLINK_AFTER = 0.34;
/**
 * The expressive spatial spring at damping ratio 0.8: stiffness 320 with mass 1 gives a natural frequency of about 17.9
 * rad/s, damping 2 × 0.8 × √320 ≈ 28.6. It settles inside 2% in about 280ms and overshoots 1.5% of its 4% travel.
 */
const ACC_SCENE_SPRING = { type: 'spring', stiffness: 320, damping: 28.6, mass: 1 } as const;

export const Scene: React.FC<{
  name: SceneName;
  size: SceneSize;
  className?: string;
  /** Holds the scene still (the review page pins some; reduced motion always does). */
  still?: boolean;
}> = ({ name, size, className, still: stillProp = false }) => {
  const reduce = useReducedMotion();
  const still = stillProp || !!reduce;
  const [hover, setHover] = useState(false);
  const entry = ACC_SCENES[name];
  const parts = useMemo(() => (size === 'page' ? entry.page() : entry.section()), [entry, size]);
  const box = ACC_SCENE_BOX[size];
  const motionCtx = useMemo(() => ({ blinkAt: parts.length * ACC_SCENE_STEP + BLINK_AFTER, hover, still }), [parts.length, hover, still]);
  return (
    <svg
      width={box.width}
      height={box.height}
      viewBox={`0 0 ${ACC_SCENE_GRID.width} ${ACC_SCENE_GRID.height}`}
      aria-hidden
      focusable="false"
      data-acc-scene={name}
      data-acc-scene-size={size}
      className={['acc-scene', className].filter(Boolean).join(' ')}
      style={{ display: 'block', flex: 'none', overflow: 'visible' }}
      onPointerEnter={() => setHover(true)}
      onPointerLeave={() => setHover(false)}
    >
      <SceneMotionContext.Provider value={motionCtx}>
        {parts.map((part, i) => (
          <motion.g
            key={i}
            data-scene-part={i}
            style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
            initial={still ? false : { opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={
              still
                ? { duration: 0 }
                : { scale: { ...ACC_SCENE_SPRING, delay: i * ACC_SCENE_STEP }, opacity: { duration: 0.2, ease: [0.2, 0, 0, 1], delay: i * ACC_SCENE_STEP } }
            }
          >
            {part}
          </motion.g>
        ))}
      </SceneMotionContext.Provider>
    </svg>
  );
};

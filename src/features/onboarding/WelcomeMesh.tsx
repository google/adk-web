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
 * The welcome modal's backdrop: four
 * still UI kit glow-blue corner fields falling to plain surface around the panel; root `index.css` holds the fields'
 * stops for both renderers.
 *
 * With WebGL (`renderer === 'shader'`), `AccWelcomeShader` draws the veil, fields, pointer pool and sparks, and on mode
 * selection or Skip sweeps upward together with its sibling `.acc-load-reveal` (`z-index: 29985`, directly in the root
 * stacking context so `mix-blend-mode: screen / multiply` tints the emerging page's ink) as one continuous glow-blue
 * gradient wipe. Without WebGL or under reduced motion, the CSS fields render in place and fade out cleanly.
 */
import React, { useRef } from 'react';
import { motion } from 'framer-motion';
import { ONB_CLOCK, ONB_GLIDE } from './onboardMotion.ts';
import type { MeshRenderer } from './mesh/meshGl.ts';
import { MESH_FIELDS } from './mesh/meshPalette.ts';
import { WelcomeShader, type MeshLandingCue } from './mesh/WelcomeShader.tsx';
import './welcomeMesh.css';

const MESH_CLASS = 'acc-welcome-mesh pointer-events-none fixed inset-0 z-[29990] overflow-hidden';

export const WelcomeMesh: React.FC<{
  reduce: boolean;
  /** When the CSS fields start their fade, in seconds from the modal's mount. */
  delay: number;
  renderer?: MeshRenderer;
  /** The shader's clock: `performance.now()` at the modal's mount, and the prelude in seconds. */
  startedAt?: number;
  prelude?: number;
  landing?: React.RefObject<MeshLandingCue | null>;
  panel?: React.RefObject<HTMLElement | null>;
  onFail?: () => void;
}> = ({ reduce, delay, renderer = 'css', startedAt = 0, prelude = 0, landing, panel, onFail = () => {} }) => {
  const wipeRef = useRef<HTMLDivElement>(null);
  return renderer === 'shader' && landing && panel ? (
    <>
      <div ref={wipeRef} aria-hidden data-acc-welcome-wipe="" className="acc-load-reveal" />
      <div
        aria-hidden
        data-acc-welcome-mesh=""
        data-acc-welcome-renderer="shader"
        className={MESH_CLASS}
      >
        <WelcomeShader startedAt={startedAt} prelude={prelude} landing={landing} panel={panel} wipe={wipeRef} onFail={onFail} />
      </div>
    </>
  ) : (
    <motion.div
      aria-hidden
      data-acc-welcome-mesh=""
      data-acc-welcome-renderer="css"
      className={MESH_CLASS}
      initial={reduce ? false : { opacity: 0 }}
      animate={reduce ? undefined : { opacity: 1, transition: { duration: ONB_CLOCK.backdrop.dur, ease: ONB_GLIDE, delay } }}
      exit={{
        opacity: 0,
        transition: {
          duration: reduce ? 0 : ONB_CLOCK.exit.mesh,
          delay: reduce ? 0 : ONB_CLOCK.exit.wipeDelay,
          ease: ONB_GLIDE,
        },
      }}
    >
      {MESH_FIELDS.map((id) => (
        <span key={id} data-acc-welcome-field={id} className={`acc-welcome-field acc-welcome-field--${id}`} />
      ))}
    </motion.div>
  );
};

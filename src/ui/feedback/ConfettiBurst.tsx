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

import React from 'react';

// ─── ConfettiBurst ───────────────────────────────────────────────────────────
// A one-shot celebratory confetti burst, portaled and pinned to the bottom-center
// of the viewport so it frames the app snackbar/toast (see SnackbarContext's
// `celebrate` option). Purely decorative: pointer-events-none, auto-cleans after
// the animation, and never blocks interaction. Festive palette derived from V2
// accent, semantic status, and categorical tones.
//
// Sits just below the reserved overlay band and at the snackbar's own
// z-index (40000) so it renders in the same plane as the toast it celebrates.

const CONFETTI_COLORS = [
  'var(--sys-color-accent-fixed)', // sapphire
  'var(--sys-color-positive)', // emerald
  'var(--sys-color-warning)', // amber
  'var(--sys-color-error)', // coral red
  '#7C6BF0', // iris violet
  '#19B5CC', // sea cyan
  '#E05A9F', // rose pink
];

const PARTICLE_COUNT = 28;
// Matches the CSS animation duration below; the burst unmounts itself after this.
const BURST_DURATION_MS = 1700;

interface Particle {
  id: number;
  color: string;
  size: number;
  startX: number; // px offset from center at emit
  tx: number; // px horizontal travel
  ty: number; // px vertical travel (negative = up)
  rotate: number; // deg
  delay: number; // s
}

const makeParticles = (): Particle[] =>
  Array.from({ length: PARTICLE_COUNT }, (_, id) => {
    // Bias the spray upward-and-outward so it arcs around the toast.
    const angle = (-Math.PI / 2) + (Math.random() - 0.5) * Math.PI * 1.15;
    const distance = 90 + Math.random() * 130;
    return {
      id,
      color: CONFETTI_COLORS[id % CONFETTI_COLORS.length],
      size: 6 + Math.random() * 6,
      startX: (Math.random() - 0.5) * 220,
      tx: Math.cos(angle) * distance,
      ty: Math.sin(angle) * distance,
      rotate: (Math.random() - 0.5) * 720,
      delay: Math.random() * 0.12,
    };
  });

interface ConfettiBurstProps {
  /** Called once the burst has finished so the host can unmount it. */
  onDone?: () => void;
}

/**
 * Fire-and-forget confetti burst. Mount it (keyed, so each celebration is a
 * fresh instance) and it plays once, then calls `onDone`.
 */
export const ConfettiBurst: React.FC<ConfettiBurstProps> = ({ onDone }) => {
  const particles = React.useMemo(() => makeParticles(), []);

  React.useEffect(() => {
    const t = setTimeout(() => onDone?.(), BURST_DURATION_MS);
    return () => clearTimeout(t);
  }, [onDone]);

  return (
    <div
      aria-hidden="true"
      className="fixed bottom-10 left-1/2 -translate-x-1/2 pointer-events-none"
      style={{ zIndex: 40000 }}
    >
      <style>{`
        @keyframes ui-confetti-burst {
          0%   { transform: translate(var(--cx), 0) rotate(0deg) scale(0.6); opacity: 0; }
          12%  { opacity: 1; }
          100% { transform: translate(calc(var(--cx) + var(--tx)), var(--ty)) rotate(var(--tr)) scale(1); opacity: 0; }
        }
      `}</style>
      {particles.map((p) => (
        <span
          key={p.id}
          className="absolute rounded-none"
          style={{
            width: `${p.size}px`,
            height: `${p.size * 0.6}px`,
            backgroundColor: p.color,
            animation: `ui-confetti-burst ${BURST_DURATION_MS}ms cubic-bezier(0.12, 0.72, 0.3, 1) ${p.delay}s forwards`,
            ['--cx' as string]: `${p.startX}px`,
            ['--tx' as string]: `${p.tx}px`,
            ['--ty' as string]: `${p.ty}px`,
            ['--tr' as string]: `${p.rotate}deg`,
          }}
        />
      ))}
    </div>
  );
};

ConfettiBurst.displayName = 'ConfettiBurst';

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
 * The agent avatar: the brand guide's SVG as a React component,
 * styled by `agentAvatar.css`. One skeleton per avatar stays mounted across live state changes so CSS animates cleanly.
 */
import React, { useEffect, useId, useState } from 'react';
import { ACC_O24_AVATAR_MOVING, ACC_O24_AVATAR_STAGE, ACC_O24_AVATAR_STATE, accO24AvatarLabel } from '../../../copy.ts';
import { type AgentAvatarStage, type AgentAvatarState } from '../../../platform/fleet/agentAvatarModel.ts';
import { ORBIT_DOTS, faceGreets } from '../../../platform/fleet/agentFaceStatus.ts';
import './agentAvatar.css';

interface AgentAvatarProps {
  /** The agent's name: the avatar's label. */
  name: string;
  /** The head's color. Without it the head paints the host's ink (`currentColor`). */
  hue?: string;
  state?: AgentAvatarState;
  stage?: AgentAvatarStage;
  /** The square box in px (the head is 28/48 of it wide). Eyes draw from 18px. */
  size?: number;
  /** Hands and the question card (off in small marks and the Fleet map). */
  hands?: boolean;
  /** One-time moment, refused unless `faceGreets(state, moving)`. */
  moment?: 'levelup' | 'improve' | null;
  momentKey?: number;
  /** Moving to the next lifecycle stage (`s-moving`); replaces `state`. */
  moving?: boolean;
  /** Face greets on hover/focus when in good standing (`g-greet`). */
  greeting?: boolean;
  /** Surface under the avatar for orbit dots' stroke (default surface-bright). */
  ring?: string;
  className?: string;
  decorative?: boolean;
  errorInk?: string;
  stoppedInk?: string;
  eyeInk?: string;
  /** Stadium halo behind head (2 units larger on each side) for grown map faces. */
  halo?: string;
  /** Custom status word for aria-label (e.g. "Building", "Not deployed"). */
  statusLabel?: string;
}

const T = 2.8;
const ORBIT = [0, 1, 2, 3];
const MOMENT_MS = { levelup: 1400, improve: 1100 } as const;

const OrbitDot: React.FC<{ k: number }> = ({ k }) => {
  const ph = ((k + 0.5) / ORBIT.length) * T;
  const dx = `${(-ph).toFixed(3)}s`;
  const dy = `${(-(0.75 * T + ph)).toFixed(3)}s`;
  return (
    <g className={`acc-av-o${k}`}>
      <g className="acc-av-ox" style={{ animationDelay: dx }}>
        <g className="acc-av-oy" style={{ animationDelay: dy }}>
          <g className="acc-av-os" style={{ animationDelay: dy }}>
            <circle cx="24" cy="24" r="2.1" />
          </g>
        </g>
      </g>
    </g>
  );
};

const Orbit: React.FC<{ clip: string; dots: number }> = ({ clip, dots }) => (
  <g className="acc-av-fx-burst">
    <g className="acc-av-fx-orbit" transform="rotate(-12 24 24)">
      <g clipPath={`url(#${clip})`}>
        {ORBIT.slice(0, dots).map((k) => (
          <OrbitDot key={k} k={k} />
        ))}
      </g>
    </g>
  </g>
);

function useMoment(moment: AgentAvatarProps['moment'], key: number | undefined): string | null {
  const [active, setActive] = useState<string | null>(null);
  useEffect(() => {
    if (!moment) return;
    let second = 0;
    const first = requestAnimationFrame(() => {
      setActive(null);
      second = requestAnimationFrame(() => setActive(moment));
    });
    const end = setTimeout(() => setActive(null), MOMENT_MS[moment] + 32);
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
      clearTimeout(end);
    };
  }, [moment, key]);
  return active;
}

export const AgentAvatar: React.FC<AgentAvatarProps> = ({
  name,
  hue,
  state = 'ready',
  stage = 'evaluated',
  size = 48,
  hands = true,
  moment,
  momentKey,
  moving,
  greeting,
  ring,
  className,
  decorative,
  errorInk,
  stoppedInk,
  eyeInk,
  halo,
  statusLabel,
}) => {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const good = faceGreets(state, !!moving);
  const active = useMoment(good ? moment : null, momentKey);
  const greet = good && !!greeting;
  const fill = hue ?? 'currentColor';
  const s = moving ? 'moving' : state;
  const pulse = !hands && s === 'needs';
  const dots = ORBIT_DOTS[stage] ?? ORBIT.length;
  const cls = ['acc-av', `s-${s}`, `st-${stage}`, hands ? '' : 'face-only', active ? `m-${active}` : '', greet ? 'g-greet' : '', className ?? '']
    .filter(Boolean)
    .join(' ');
  const style = {
    '--h': fill,
    '--T': `${T}s`,
    ...(ring ? { '--acc-av-card': ring } : {}),
    ...(errorInk ? { '--acc-av-err': errorInk } : {}),
    ...(stoppedInk ? { '--acc-av-off-fill': stoppedInk } : {}),
    ...(eyeInk ? { '--acc-av-eye': eyeInk, '--acc-av-off': eyeInk } : {}),
    ...(halo ? { '--acc-av-halo': halo } : {}),
  } as React.CSSProperties;
  return (
    <svg
      viewBox="0 0 48 48"
      width={size}
      height={size}
      className={cls}
      style={style}
      data-agent-avatar={s}
      data-stage={stage}
      data-orbit-dots={dots}
      data-greeting={greet || undefined}
      role={decorative ? undefined : 'img'}
      aria-hidden={decorative || undefined}
      aria-label={
        decorative
          ? undefined
          : accO24AvatarLabel(name, statusLabel ?? (moving ? ACC_O24_AVATAR_MOVING : ACC_O24_AVATAR_STATE[state]), ACC_O24_AVATAR_STAGE[stage])
      }
    >
      <defs>
        <clipPath id={`acc-av-hc${uid}`}>
          <rect x="10" y="15.5" width="28" height="17" rx="8.5" />
        </clipPath>
        <clipPath id={`acc-av-ob${uid}`}>
          <rect x="-24" y="-24" width="96" height="48" />
        </clipPath>
        <clipPath id={`acc-av-of${uid}`}>
          <rect x="-24" y="24" width="96" height="48" />
        </clipPath>
        <linearGradient id={`acc-av-sg${uid}`} x1="0" y1="0" x2="1" y2="0">
          <stop className="acc-av-shim-stop" offset="0" stopOpacity="0" />
          <stop className="acc-av-shim-stop" offset=".5" stopOpacity=".7" />
          <stop className="acc-av-shim-stop" offset="1" stopOpacity="0" />
        </linearGradient>
        {size >= 18 && (
          <clipPath id={`acc-av-lc${uid}`}>
            <rect className="acc-av-lid-edge" x="-24" y="23.4" width="96" height="48" />
          </clipPath>
        )}
      </defs>
      <Orbit clip={`acc-av-ob${uid}`} dots={dots} />
      {hands && (
        <>
          <g className="acc-av-hand-in acc-av-hl-in">
            <g className="acc-av-hl-pose">
              <g className="acc-av-hl-loop">
                <path className="acc-av-hand" d="M17 31L12.5 35L17 39" />
              </g>
            </g>
          </g>
          <g className="acc-av-hand-in acc-av-hr-in">
            <g className="acc-av-hr-pose">
              <g className="acc-av-hr-loop">
                <path className="acc-av-hand" d="M31 31L35.5 35L31 39" />
              </g>
            </g>
          </g>
          <g className="acc-av-card-in">
            <g className="acc-av-card-loop">
              <rect className="acc-av-card" x="16" y="29" width="16" height="14" rx="4.5" />
              <path className="acc-av-q-mark" pathLength={1} d="M21.6 34A2.4 2.4 0 1 1 25.1 36.1Q24 36.7 24 38" />
              <circle className="acc-av-q-dot" cx="24" cy="40.2" r="1.2" />
            </g>
          </g>
        </>
      )}
      <g className="acc-av-hd-move">
        <g className="acc-av-hd-shape">
          <g className="acc-av-hd-loop">
            {halo && <rect className="acc-av-halo" x="8" y="13.5" width="32" height="21" rx="10.5" />}
            {pulse && <rect className="acc-av-pl" data-agent-avatar-pulse="" x="10" y="15.5" width="28" height="17" rx="8.5" />}
            <rect className="acc-av-head" x="10" y="15.5" width="28" height="17" rx="8.5" />
            <g clipPath={`url(#acc-av-hc${uid})`}>
              <g className="acc-av-shim">
                <rect x="-20" y="0" width="14" height="48" fill={`url(#acc-av-sg${uid})`} transform="skewX(-18)" />
              </g>
            </g>
            {size >= 18 && (
              <>
                <g className="acc-av-e-lid" clipPath={`url(#acc-av-lc${uid})`}>
                  <g className="acc-av-e-look">
                    <g className="acc-av-e acc-av-e-dots">
                      <circle className="acc-av-el" cx="18.8" cy="24" r="2.3" />
                      <circle className="acc-av-er" cx="29.2" cy="24" r="2.3" />
                    </g>
                  </g>
                </g>
                <g className="acc-av-e acc-av-e-happy">
                  <path d="M16.5 25.3Q18.8 22.2 21.1 25.3M26.9 25.3Q29.2 22.2 31.5 25.3" />
                </g>
                <g className="acc-av-e acc-av-e-chev">
                  <path d="M17.4 21.9L20.4 24L17.4 26.1M30.6 21.9L27.6 24L30.6 26.1" />
                </g>
                <g className="acc-av-e acc-av-e-shut">
                  <path d="M16 25H21.6M26.4 25H32" />
                </g>
              </>
            )}
          </g>
        </g>
      </g>
      <Orbit clip={`acc-av-of${uid}`} dots={dots} />
    </svg>
  );
};

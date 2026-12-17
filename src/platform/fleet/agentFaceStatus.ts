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
 * The agent status system: each condition on an agent wears one expression
 * (`AgentAvatarState`), ordered most urgent first in `AGENT_FACE_STATUS_ORDER`.
 */
import { ACC_FACE_STATUS } from '../../copy.ts';

export type AgentAvatarState = 'ready' | 'thinking' | 'tool' | 'needs' | 'warning' | 'done' | 'error' | 'stopped';
export type AgentAvatarStage = 'prototype' | 'evaluated' | 'production' | 'flywheel';
type FaceReadinessStage = 'build' | 'evaluate' | 'ship' | 'operate';

export type AgentFaceStatus = 'error' | 'needs' | 'warning' | 'updating' | 'stopped' | 'undeployed' | 'building' | 'done' | 'ready';

/** The ladder, most urgent first: the first status whose facts hold wins. */
export const AGENT_FACE_STATUS_ORDER: readonly AgentFaceStatus[] = [
  'error',
  'needs',
  'warning',
  'updating',
  'stopped',
  'undeployed',
  'building',
  'done',
  'ready',
];

interface AgentFaceStatusSpec {
  /** The status word ("Needs you"). */
  label: string;
  /** The expression: the avatar state the face wears. */
  face: AgentAvatarState;
  /** Updating wears the avatar's `moving` (eyes that follow the orbit) over `face`. */
  moving: boolean;
  /** The lifecycle stages an agent can stand in while it has this status. */
  stages: readonly FaceReadinessStage[];
  /** Good standing: the face may greet (smile and orbit) and play a level-up moment. */
  greets: boolean;
}

export const AGENT_FACE_STATUS: Record<AgentFaceStatus, AgentFaceStatusSpec> = {
  error: { label: ACC_FACE_STATUS.error, face: 'error', moving: false, stages: ['evaluate', 'ship', 'operate'], greets: false },
  needs: { label: ACC_FACE_STATUS.needs, face: 'needs', moving: false, stages: ['evaluate', 'ship'], greets: false },
  warning: { label: ACC_FACE_STATUS.warning, face: 'warning', moving: false, stages: ['evaluate', 'ship', 'operate'], greets: false },
  updating: { label: ACC_FACE_STATUS.updating, face: 'ready', moving: true, stages: ['ship', 'operate'], greets: false },
  stopped: { label: ACC_FACE_STATUS.stopped, face: 'stopped', moving: false, stages: ['operate'], greets: false },
  undeployed: { label: ACC_FACE_STATUS.undeployed, face: 'stopped', moving: false, stages: ['build', 'evaluate', 'ship'], greets: false },
  building: { label: ACC_FACE_STATUS.building, face: 'thinking', moving: false, stages: ['build', 'evaluate', 'ship'], greets: true },
  done: { label: ACC_FACE_STATUS.done, face: 'done', moving: false, stages: ['operate'], greets: true },
  ready: { label: ACC_FACE_STATUS.ready, face: 'ready', moving: false, stages: ['evaluate', 'ship', 'operate'], greets: true },
};

/** Only calm faces without an issue, sleep, or rollout in flight may greet or play a level-up moment. */
export const faceGreets = (state: AgentAvatarState, moving = false): boolean =>
  !moving && state !== 'error' && state !== 'needs' && state !== 'warning' && state !== 'stopped';

/** Orbit dot count per lifecycle level earned. */
export const ORBIT_DOTS: Record<AgentAvatarStage, number> = { prototype: 1, evaluated: 2, production: 3, flywheel: 4 };

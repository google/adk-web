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
 * Single UI reader of hub-owned `agents-list/v1` `state_kind`.
 *
 * The hub owns row-state classification (`cli/src/google/agents/cli/hub/row_state.py`) and stamps a closed
 * `state_kind` on every row. Every UI surface reads `rowState.ts` instead of matching raw `row.state` strings.
 */
import { AGENT_ROW_STATE_KINDS, type AgentRow, type AgentRowStateKind } from '../../hub/types.ts';
import type { Deployment } from '../core/adkTypes.ts';
import {
  ACC_AGENT_DEPLOY_STOPPED,
  ACC_HV2_STATUS_UNLISTED,
  ADK_DEPLOY_STATE_FAILED,
  ADK_DEPLOY_STATE_LIVE,
  ADK_DEPLOY_STATE_MISSING,
  ADK_DEPLOY_STATE_UNKNOWN,
  ADK_DEPLOY_STATE_UPDATING,
  ADK_HOME_LOCAL,
  ADK_HOME_NOT_DEPLOYED,
} from '../../copy.ts';

export type RowStateKind = AgentRowStateKind;

export type RowStateTone = 'positive' | 'error' | 'warning' | 'busy' | 'neutral';

export interface RowStateMeta {
  readonly tone: RowStateTone;
  readonly label: string;
  readonly countsAsDeployed: boolean;
  readonly countsAsActive: boolean;
  readonly countsAsServing: boolean;
  readonly failing: boolean;
}

const VALID_STATE_KINDS: ReadonlySet<string> = new Set(AGENT_ROW_STATE_KINDS);

const ROW_STATE_META: Record<RowStateKind, RowStateMeta> = {
  serving: {
    tone: 'positive',
    label: ADK_DEPLOY_STATE_LIVE,
    countsAsDeployed: true,
    countsAsActive: true,
    countsAsServing: true,
    failing: false,
  },
  updating: {
    tone: 'busy',
    label: ADK_DEPLOY_STATE_UPDATING,
    countsAsDeployed: true,
    countsAsActive: true,
    countsAsServing: true,
    failing: false,
  },
  failed: {
    tone: 'error',
    label: ADK_DEPLOY_STATE_FAILED,
    countsAsDeployed: true,
    countsAsActive: false,
    countsAsServing: false,
    failing: true,
  },
  missing: {
    tone: 'error',
    label: ADK_DEPLOY_STATE_MISSING,
    countsAsDeployed: false,
    countsAsActive: false,
    countsAsServing: false,
    failing: true,
  },
  inactive: {
    tone: 'neutral',
    label: ACC_AGENT_DEPLOY_STOPPED,
    countsAsDeployed: true,
    countsAsActive: false,
    countsAsServing: false,
    failing: false,
  },
  'not-deployed': {
    tone: 'neutral',
    label: ADK_HOME_NOT_DEPLOYED,
    countsAsDeployed: false,
    countsAsActive: false,
    countsAsServing: false,
    failing: false,
  },
  local: {
    tone: 'neutral',
    label: ADK_HOME_LOCAL,
    countsAsDeployed: false,
    countsAsActive: false,
    countsAsServing: false,
    failing: false,
  },
  unlisted: {
    tone: 'neutral',
    label: ACC_HV2_STATUS_UNLISTED,
    countsAsDeployed: false,
    countsAsActive: false,
    countsAsServing: false,
    failing: false,
  },
  unknown: {
    tone: 'neutral',
    label: ADK_DEPLOY_STATE_UNKNOWN,
    countsAsDeployed: false,
    countsAsActive: false,
    countsAsServing: false,
    failing: false,
  },
};

/** Read the hub-owned closed `state_kind` on an `agents-list/v1` row; absent or invalid values resolve to `'unknown'`. */
export function classifyRowState(row: Pick<AgentRow, 'state_kind'>): RowStateKind {
  return row.state_kind && VALID_STATE_KINDS.has(row.state_kind) ? row.state_kind : 'unknown';
}

/** Display and counting metadata for a canonical row state. */
export const rowStateMeta = (kind: RowStateKind): RowStateMeta => ROW_STATE_META[kind];

/** True when a row's hub `state_kind` is failing (`'failed'` or `'missing'`). */
export function isFailingRowState(row: Pick<AgentRow, 'state_kind'>): boolean {
  return rowStateMeta(classifyRowState(row)).failing;
}

/** Map an `agents-list/v1` row's `state_kind` to `Deployment['state']` (`ready` | `updating` | `failed` | `stopped` | `unknown`). */
export function deploymentStateOf(row: Pick<AgentRow, 'state_kind'>): Deployment['state'] {
  const kind = classifyRowState(row);
  if (rowStateMeta(kind).failing) return 'failed';
  if (kind === 'updating') return 'updating';
  if (kind === 'serving') return 'ready';
  if (kind === 'inactive') return 'stopped';
  return 'unknown';
}

/** Classify a `Deployment` summary (`stateKind` when present, else coarse `state`) into its canonical row state. */
export function classifyDeploymentState(input: {
  state?: Deployment['state'];
  stateKind?: RowStateKind;
}): RowStateKind {
  if (input.stateKind && VALID_STATE_KINDS.has(input.stateKind)) return input.stateKind;
  if (input.state === 'failed') return 'failed';
  if (input.state === 'updating') return 'updating';
  if (input.state === 'ready') return 'serving';
  if (input.state === 'stopped') return 'inactive';
  return 'unknown';
}

/** Revision state for Fleet "Live in" pills, derived strictly from hub `state_kind`. */
export function catalogRevisionStateOf(
  row: Pick<AgentRow, 'state_kind'>,
): 'live' | 'updating' | 'failed' | 'stopped' | 'unknown' {
  const kind = classifyRowState(row);
  if (rowStateMeta(kind).failing) return 'failed';
  if (kind === 'updating') return 'updating';
  if (kind === 'serving') return 'live';
  if (kind === 'inactive') return 'stopped';
  return 'unknown';
}

/** True when a row's hub `state_kind` indicates an active rollout for avatar activity. */
export const isAvatarUpdatingState = (row: Pick<AgentRow, 'state_kind'>): boolean =>
  classifyRowState(row) === 'updating';

/** True when a row's hub `state_kind` indicates an inactive/stopped deployment for avatar stage/activity. */
export const isAvatarStoppedState = (row: Pick<AgentRow, 'state_kind'>): boolean =>
  classifyRowState(row) === 'inactive';

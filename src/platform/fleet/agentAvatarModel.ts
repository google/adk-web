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
 * The agent avatar's model: computes an agent's identity hue,
 * avatar stage, and deterministic face expression/status from real Hub `AgentRow[]` + optional `FleetEvalFact`
 * and production metrics. Zero prototype fixtures.
 */
import type { AgentRow, AgentStage } from '../../hub/types.ts';
import {
  ACC_ACT_ALL_DONE,
  ACC_ACT_PROD_NO_EVALS,
  ACC_ACT_SERVING,
  ACC_O24_ACT_ALERT,
  ACC_O24_ACT_CANARY_APPROVAL,
  ACC_O24_ACT_DEPLOY_FAILED,
  ACC_O24_ACT_LOCAL,
  ACC_O24_ACT_NO_IDENTITY,
  ACC_O28_STATUS_NONE,
  ACC_O24_ACT_PROD_STOPPED,
  ACC_OVERVIEW_ENV_PROD,
  accActLastRun,
  accActRollingOut,
  accActStoppedIn,
  accO24ActErrorRate,
  accO24ActEvalsBelow,
  accO24ActIdle,
  accO24ActTesting,
  accO24Span,
} from '../../copy.ts';
import type { FleetEvalFact } from './fleetModel.ts';
import { fleetEvalRegressed } from './fleetModel.ts';
import { isFailingRow } from './agentOverviewModel.ts';
import { classifyRowState, isAvatarStoppedState, isAvatarUpdatingState, rowStateMeta } from './rowState.ts';
import { envTierProgressRank } from '../../lib/environment.ts';
import { compareEnvServing, envLabelOf, envTierRoleOf } from '../../ui/shared/environment.ts';
import { isEndpointRow, rowAttention } from '../core/extensionRowsModel.ts';
import { isDeployedRow } from './allAgentsModel.ts';
import {
  AGENT_FACE_STATUS,
  faceGreets,
  type AgentAvatarStage,
  type AgentAvatarState,
  type AgentFaceStatus,
} from './agentFaceStatus.ts';

export type { AgentAvatarStage, AgentAvatarState };

export const AGENT_AVATAR_STATES: readonly AgentAvatarState[] = ['ready', 'thinking', 'tool', 'needs', 'warning', 'done', 'error', 'stopped'];
export const AGENT_AVATAR_STAGES: readonly AgentAvatarStage[] = ['prototype', 'evaluated', 'production', 'flywheel'];

/** The head's proportions, from the brand guide (`rect x=10 y=15.5 width=28 height=17 rx=8.5`). */
export const AGENT_HEAD = { width: 28, height: 17, ratio: 28 / 17 } as const;

/** Identity hues: content, like a monogram, never chrome or status (allowlisted in `colorTokens.test.ts`). */
const AGENT_AVATAR_HUES: readonly string[] = ['#1B89E4', '#26B074', '#E8A317', '#1EA8BD', '#8B6CE8', '#DF4F8B'];

function hash(s: string): number {
  let h = 2166136261;
  for (const ch of s) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Stable identity hue per agent name. */
export const agentHueOf = (name: string): string => AGENT_AVATAR_HUES[hash(name) % AGENT_AVATAR_HUES.length];

interface AgentActivity {
  state: AgentAvatarState;
  stage: AgentAvatarStage;
  activity: string;
  status: AgentFaceStatus;
  moving: boolean;
  greets: boolean;
}

interface HubAgentAvatarInput {
  agent: string;
  rows: readonly AgentRow[];
  evals?: FleetEvalFact;
  /** Latest measured server error rate in production (0..1), if available. */
  errorRate?: number | null;
  /** Latest measured p95 latency in ms, if available. */
  p95Ms?: number | null;
  /** Explicit alert condition or breach, if available. */
  alertFiring?: boolean;
  /** Explicit approval waiting (e.g. canary approval), if available. */
  needsApproval?: boolean;
  /** Explicit missing serving identity check, if available. */
  missingIdentity?: boolean;
  /** Latest activity timestamp in ms, if available. */
  recentAt?: number;
}

const LOCAL_WIP_MS = 6 * 60 * 60 * 1000;
const HEALTH_ERROR_RATE_ERROR = 0.05;
const HEALTH_ERROR_RATE_WARNING = 0.015;
const HEALTH_P95_WARNING_MS = 8_000;

const STAGE_ORDER: readonly AgentStage[] = ['Build', 'Dev', 'Staging', 'Prod'];

function span(ms: number): string {
  const min = Math.max(1, Math.round(ms / 60_000));
  if (min < 60) return accO24Span(min, 'minute');
  const h = Math.round(min / 60);
  return h < 24 ? accO24Span(h, 'hour') : accO24Span(Math.floor(min / 1440), 'day');
}

const percent = (share: number): string => `${(share * 100).toFixed(share < 0.1 ? 1 : 0)}%`;

function envDisplayOf(env: string | undefined): string {
  return env?.trim() ? envLabelOf(env) : ACC_OVERVIEW_ENV_PROD;
}

function rowTimestampMs(r: AgentRow): number {
  const ext = r as AgentRow & { updated_at?: unknown; deployed_at?: unknown; update_time?: unknown };
  const raw = ext.updated_at ?? ext.deployed_at ?? ext.update_time;
  const ms = typeof raw === 'number' ? raw : typeof raw === 'string' ? Date.parse(raw) : 0;
  return Number.isFinite(ms) ? ms : 0;
}

/** Derives the 4-level avatar stage from Hub rows and eval facts. */
export function agentStageFromHub(rows: readonly AgentRow[], evals?: FleetEvalFact): AgentAvatarStage {
  const rank = rows.reduce((best, r) => Math.max(best, isEndpointRow(r) ? envTierProgressRank(r) : STAGE_ORDER.indexOf(r.stage)), 0);
  const furthest: AgentStage = STAGE_ORDER[Math.min(rank, STAGE_ORDER.length - 1)] ?? 'Build';
  const deployed = rows.some((r) => isDeployedRow(r) && !isAvatarStoppedState(r));
  if (furthest === 'Prod' && deployed) {
    return evals?.latest && evals.latest.passRate >= 0.85 && !fleetEvalRegressed(evals) ? 'flywheel' : 'production';
  }
  if (furthest === 'Staging' && deployed) return 'production';
  if (furthest === 'Dev' || (evals && evals.runs > 0)) return 'evaluated';
  return 'prototype';
}

/** Deterministic avatar activity, status, expression, and greeting permission from real Hub state. */
export function agentActivityOf(input: HubAgentAvatarInput, now = Date.now()): AgentActivity {
  const { rows, evals, errorRate, p95Ms, alertFiring, needsApproval, missingIdentity, recentAt = 0 } = input;
  const stage = agentStageFromHub(rows, evals);
  const deployRows = rows.filter(isDeployedRow);
  const liveRows = deployRows.filter((r) => rowStateMeta(classifyRowState(r)).countsAsServing);
  const failingRows = rows.filter(isFailingRow);
  const updatingRow = rows.find(isAvatarUpdatingState);
  const attentionText = rows.map(rowAttention).find((a): a is string => typeof a === 'string' && a.length > 0);
  const servesProd = liveRows.some((r) => envTierRoleOf(r) === 'prod');
  const servesAny = liveRows.length > 0;
  const hasEvalFailure = !!evals && fleetEvalRegressed(evals);

  let status: AgentFaceStatus;
  let activity: string;
  let greets = false;

  // 1. Error: failed deployment, firing alert, or high serving error rate.
  if (failingRows.length > 0) {
    status = 'error';
    activity = ACC_O24_ACT_DEPLOY_FAILED;
  } else if (alertFiring) {
    status = 'error';
    activity = ACC_O24_ACT_ALERT;
  } else if (servesAny && typeof errorRate === 'number' && errorRate >= HEALTH_ERROR_RATE_ERROR) {
    status = 'error';
    activity = accO24ActErrorRate(percent(errorRate));
  } else if (hasEvalFailure) {
    // 2. Needs you: blocking eval failure, missing serving identity, or pending approval.
    status = 'needs';
    const pct = `${Math.round(evals!.latest!.passRate * 100)}%`;
    activity = accO24ActEvalsBelow(pct);
  } else if (needsApproval) {
    status = 'needs';
    activity = ACC_O24_ACT_CANARY_APPROVAL;
  } else if (servesProd && missingIdentity) {
    status = 'needs';
    activity = ACC_O24_ACT_NO_IDENTITY;
  } else if (servesAny && typeof errorRate === 'number' && errorRate >= HEALTH_ERROR_RATE_WARNING) {
    // 3. Warning: elevated error rate, high latency, or row attention warning.
    status = 'warning';
    activity = accO24ActErrorRate(percent(errorRate));
  } else if (attentionText) {
    status = 'warning';
    activity = attentionText;
  } else if (servesAny && typeof p95Ms === 'number' && p95Ms > HEALTH_P95_WARNING_MS) {
    status = 'warning';
    activity = accO24ActErrorRate(percent(errorRate ?? 0));
  } else if (updatingRow) {
    // 4. Updating: rollout in progress.
    status = 'updating';
    activity = accActRollingOut(envDisplayOf(updatingRow.env));
  } else if (deployRows.length > 0 && liveRows.length === 0) {
    // 5. Stopped: deployed environments exist, none serving.
    const sorted = [...deployRows].sort(compareEnvServing);
    status = 'stopped';
    activity = sorted[0] && envTierRoleOf(sorted[0]) === 'prod' ? ACC_O24_ACT_PROD_STOPPED : accActStoppedIn(envDisplayOf(sorted[0]?.env));
  } else if (deployRows.length === 0) {
    // 6 & 7. Local/undeployed: never deployed.
    const rowAt = Math.max(recentAt, ...rows.map(rowTimestampMs));
    const hasLocal = rows.some((r) => r.target === 'local');
    if (hasLocal && rowAt > 0 && now - rowAt < LOCAL_WIP_MS) {
      status = 'building';
      activity = ACC_O24_ACT_LOCAL;
      greets = true;
    } else {
      status = 'undeployed';
      activity =
        rowAt > 0
          ? hasLocal
            ? accActLastRun(span(now - rowAt))
            : accO24ActIdle(span(now - rowAt))
          : ACC_O28_STATUS_NONE;
    }
  } else if (servesProd && !evals?.latest) {
    // 9a. Ready without eval coverage in prod: stays calm without greeting so missing evals stay visible.
    status = 'ready';
    activity = ACC_ACT_PROD_NO_EVALS;
    greets = false;
  } else if (servesProd && evals?.latest && evals.latest.passRate === 1 && !fleetEvalRegressed(evals) && stage === 'flywheel') {
    // 8. Done: serving production with 100% eval pass rate and no warnings.
    status = 'done';
    activity = ACC_ACT_ALL_DONE;
    greets = true;
  } else if (servesProd) {
    // 9b. Ready in production.
    status = 'ready';
    activity = ACC_ACT_SERVING;
    greets = true;
  } else {
    // 9c. Ready in non-prod environment.
    const sorted = [...liveRows].sort(compareEnvServing);
    status = 'ready';
    activity = accO24ActTesting(envDisplayOf(sorted[0]?.env));
    greets = true;
  }

  const spec = AGENT_FACE_STATUS[status];
  return {
    state: spec.face,
    moving: spec.moving,
    stage,
    activity,
    status,
    greets: greets && spec.greets && faceGreets(spec.face, spec.moving),
  };
}

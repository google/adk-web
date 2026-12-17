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
 * The Fleet map's rules: pure functions over agents-list/v1 rows (`HubClient.listAgents()`), with optional fleet
 * eval/metrics enrichment when mounted inside `AdkFleetMatrix`.
 *
 *   - Two groupings of the same rows (`FleetMapBy`, `?map=deployment`): By lifecycle puts one square per agent in the
 *     card of its ADLC stage (`Build`, `Evaluate`, `Ship`, `Operate`, `Improve`), and By deployment puts one square per
 *     agent and `target` in that target's card (`local`, `Agent Runtime`, `Cloud Run`, `GKE`, each extension's target
 *     under the label the hub gives it, `other`).
 *   - A square's health comes from its rows' `state` and `attention` (plus fleet alerting/eval regression when fleet
 *     context is provided): a failure state is an error, a row that reports attention is a warning, anything else is
 *     healthy. A square with several rows takes the worst. Unlisted rows (`extensionRowsModel.ts`) have no
 *     health: their square is a ghost, kept apart from a listed agent of the same name, placed in `Ship` under By
 *     lifecycle, and never counts as attention.
 *   - Each card orders errors, then warnings, then healthy, then unlisted, by name inside each.
 */
import {
  ADK_FLEET_MAP_REASON_ERROR_RATE,
  ADK_FLEET_MAP_REASON_EVAL_REGRESSED,
  ADK_FLEET_MAP_REASON_TARGET_STATE,
  ADK_FLEET_MAP_TARGET_LOCAL,
  ADK_FLEET_MAP_TARGET_NONE,
  ADK_FLEET_MAP_TARGET_OTHER,
  ADK_FLEET_MAP_UNLISTED_REASON,
  ADK_TARGET_AGENT_RUNTIME,
  ADK_TARGET_CLOUD_RUN,
  ADK_TARGET_GKE,
} from '../../copy.ts';
import {
  ACC_MAP_TONE_CRITICAL,
  ACC_MAP_TONE_WARNING,
  ACC_MAP_FACE_STATUS,
  ACC_MAP_ENTER_AGENT,
  ACC_MAP_ENTER_ERROR,
  ACC_MAP_JOIN,
  ACC_O28S_KEY,
  ACC_O28S_UNREGISTERED,
  ACC_SCALE_DETAIL_OWNER,
  ADK_NAV_DEPLOYMENTS,
  ADK_NAV_EVAL_RUNS,
  ADK_NAV_MONITORING,
  accMapIssue,
  accMapLifecycle,
  accMapLoop,
  accMapAlso,
} from '../../copy.ts';
import { accBmFleetMapLoopLabel } from '../../copy/builderMetrics.ts';
import { ROUTES } from '../../routes.ts';
import type { AgentRow, AgentTarget, SignalRecord } from '../../hub/types.ts';
import {
  agentLifecycleOf,
  overviewFactsOf,
  rowLifecycleOf,
  type AgentLifecycle,
} from './agentOverviewModel.ts';
import { fill } from '../shared/evalFormat.ts';
import { extensionLabelOf } from '../core/extensionRowsModel.ts';
import { isAgentRow, isListedAgentRow, isUnlisted, isUnlistedAgentRow, rowAttention } from './fleetFacts.ts';
import { attentionText, fleetEvalRegressed, remoteEvalFact, type FleetAgent, type FleetEvalFact, type FleetPage } from './fleetModel.ts';
import { agentMaturity } from './readiness.ts';
import { agentStageFromHub, type AgentAvatarStage, type AgentAvatarState } from './agentAvatarModel.ts';
import { detailOf, groupRowsByAgent, isDeployedRow } from './allAgentsModel.ts';
import { classifyRowState, isFailingRowState } from './rowState.ts';

import { deployableTargets } from '../../hub/index.ts';
import { ADLC_STAGE_ORDER, type AdlcStage } from './adlcStage.ts';
export { ADLC_STAGE_ORDER, type AdlcStage } from './adlcStage.ts';

type FleetMapBy = 'lifecycle' | 'deployment';

export const fleetMapByOf = (value: string | null): FleetMapBy => (value === 'deployment' ? 'deployment' : 'lifecycle');

/** What a square shows: the worst health of its rows, or `unlisted` for a row with no catalog record. */
type MapHealth = 'error' | 'warning' | 'healthy' | 'unlisted';

const MAP_HEALTH_ORDER: readonly MapHealth[] = ['error', 'warning', 'healthy', 'unlisted'];

/** Core deployment targets always shown in By deployment; extension and `other` columns join when active or populated. */
export function coreDeploymentTargets(): AgentTarget[] {
  return ['local', ...deployableTargets()];
}

const TARGET_LABEL: Readonly<Record<string, string>> = {
  local: ADK_FLEET_MAP_TARGET_LOCAL,
  agent_runtime: ADK_TARGET_AGENT_RUNTIME,
  cloud_run: ADK_TARGET_CLOUD_RUN,
  gke: ADK_TARGET_GKE,
  other: ADK_FLEET_MAP_TARGET_OTHER,
  none: ADK_FLEET_MAP_TARGET_NONE,
};

/** A row's target as the map words it: core's own name, else the label of the extension the row came from. */
export const targetLabelOf = (row: AgentRow) => TARGET_LABEL[row.target] ?? extensionLabelOf(row);

export function rowHealth(row: AgentRow): MapHealth {
  const kind = classifyRowState(row);
  if (kind === 'unlisted') return 'unlisted';
  if (kind === 'failed' || kind === 'missing') return 'error';
  return rowAttention(row) !== null ? 'warning' : 'healthy';
}

const worst = (a: MapHealth, b: MapHealth) => (MAP_HEALTH_ORDER.indexOf(a) <= MAP_HEALTH_ORDER.indexOf(b) ? a : b);

export interface FleetMapContext {
  agents?: readonly FleetAgent[];
  evals?: Readonly<Record<string, FleetEvalFact | undefined>>;
  /** The targets of the extensions enabled at the Fleet level, with their labels: their columns show even when empty. */
  extensionTargets?: readonly { target: string; label: string }[];
  /** `agents` by name, built once per map (`fleetMapColumns` fills it): never a per-square `find` over the fleet. */
  agentByName?: ReadonlyMap<string, FleetAgent>;
  /**
   * Each agent's lifecycle from the Overview's own model (`useAgentLifecycles`): a square's
   * stage and its hover line read it, so the map says what the agent's Overview says.
   */
  lifecycles?: ReadonlyMap<string, AgentLifecycle | null>;
  /**
   * Each agent's firing Cloud Monitoring alert (`firingAlertsByAgent`): its square is an issue (hover
   * names the alert, a press goes to Fix) and keeps its stage blue.
   */
  alerts?: ReadonlyMap<string, SignalRecord>;
}

/** A firing alert in the map's words: `Error rate 12.0%` when it measures the error rate, else its own title. */
function alertReason(alert: SignalRecord): string {
  const { metric, value } = alert.evidence ?? {};
  if (typeof value === 'number' && /error/i.test(metric ?? '')) {
    return fill(ADK_FLEET_MAP_REASON_ERROR_RATE, { rate: (value * 100).toFixed(1) });
  }
  return alert.title;
}

/** The context's agent for a name: the prebuilt map, else a scan (a caller outside `fleetMapColumns`). */
const agentIn = (context: FleetMapContext | undefined, name: string): FleetAgent | undefined =>
  context?.agentByName ? context.agentByName.get(name) : context?.agents?.find((a) => a.app === name);

/** One square: an agent (By lifecycle) or an agent on one target (By deployment), with the rows it stands for. */
export interface MapSquare {
  /** Stable across reloads and unique in the map: the DOM id. */
  key: string;
  agent: string;
  health: MapHealth;
  stage: AdlcStage;
  /** Concise reason shown after the health word in the square's hover tooltip (`Warning · <reason>`). */
  reason: string | null;
  /** The readiness rungs its agent has, 0 to 4 (`agentMaturity`): the Maturity shading's step. */
  maturity: number;
  rows: AgentRow[];
}

interface MapColumn {
  key: AdlcStage | AgentTarget;
  /** An extension target's column: the extension's label (from the hub's rows or its manifest). */
  label?: string;
  squares: MapSquare[];
  counts: Record<MapHealth, number>;
}

const isFailedDeploy = (row: AgentRow) => row.target !== 'local' && isFailingRowState(row);

const hasEvalAttention = (rows: readonly AgentRow[]) =>
  rows.some((r) => {
    const attn = rowAttention(r);
    return typeof attn === 'string' && /\beval\b/i.test(attn);
  });

/**
 * Resolves a square's ADLC stage (`Build`, `Evaluate`, `Ship`, `Operate`) directly from `row.lifecycle`
 * (`agents-list/v1`) or `context.lifecycles`; never guesses Operate/Ship/Evaluate when lifecycle is missing.
 */
function resolveSquareStage(rows: readonly AgentRow[], health: MapHealth, context?: FleetMapContext): AdlcStage {
  if (health === 'unlisted') return 'Ship';
  const rowLc = rowLifecycleOf(rows);
  if (rowLc?.stage) return rowLc.stage;
  const agentName = rows[0]?.agent ?? '';
  const lifecycle = context?.lifecycles?.get(agentName);
  if (lifecycle?.current) return lifecycle.current;
  return 'Build';
}

/** Concise health reason for a square's hover tooltip (`Warning · Error rate 1.7%`, `Error · Cloud Run not ready`). */
export function squareReason(rows: readonly AgentRow[], health: MapHealth, context?: FleetMapContext): string | null {
  if (health === 'unlisted') return ADK_FLEET_MAP_UNLISTED_REASON;
  if (health === 'healthy') return null;

  const agentName = rows[0]?.agent ?? '';
  const agent = agentIn(context, agentName);
  const ev = context?.evals?.[agentName];

  if (health === 'error') {
    const failed = rows.find((r) => rowHealth(r) === 'error');
    if (failed) {
      const attn = rowAttention(failed);
      if (typeof attn === 'string') return attn;
      return fill(ADK_FLEET_MAP_REASON_TARGET_STATE, { target: targetLabelOf(failed), state: failed.state });
    }
  }

  const alert = context?.alerts?.get(agentName);
  if (alert) return alertReason(alert);
  const textAttn = rows.map(rowAttention).find((a): a is string => typeof a === 'string');
  if (textAttn) return textAttn;
  if (ev && fleetEvalRegressed(ev)) return ADK_FLEET_MAP_REASON_EVAL_REGRESSED;
  if (agent && agent.production.measured && agent.production.errorRate > 0) {
    return fill(ADK_FLEET_MAP_REASON_ERROR_RATE, { rate: (agent.production.errorRate * 100).toFixed(1) });
  }
  const flagged = rows.find((r) => rowAttention(r) !== null);
  if (flagged) {
    return fill(ADK_FLEET_MAP_REASON_TARGET_STATE, { target: targetLabelOf(flagged), state: flagged.state });
  }
  return null;
}

const bySquare = (a: MapSquare, b: MapSquare) =>
  MAP_HEALTH_ORDER.indexOf(a.health) - MAP_HEALTH_ORDER.indexOf(b.health) || a.agent.localeCompare(b.agent) || a.key.localeCompare(b.key);

/** Deployment columns, left to right: core's targets, then each extension's (enabled first, then as the rows name them), then `other`. */
function deploymentColumns(rows: readonly AgentRow[], context?: FleetMapContext): { key: AgentTarget; label?: string }[] {
  const coreTargets = coreDeploymentTargets();
  const visibleRows = rows.filter((r) => !r.other_service);
  const labels = new Map<string, string>();
  for (const { target, label } of context?.extensionTargets ?? []) if (!labels.has(target)) labels.set(target, label);
  for (const r of visibleRows) {
    if (coreTargets.includes(r.target) || r.target === 'other' || r.target === 'none') continue;
    // The hub's label for the extension wins over the manifest's, and over a row that has none.
    if (!labels.has(r.target) || r.extension_label) labels.set(r.target, extensionLabelOf(r));
  }
  const hasOther = visibleRows.some((r) => r.target === 'other');
  const hasNone = visibleRows.some((r) => r.target === 'none');
  return [
    ...coreTargets.map((key) => ({ key })),
    ...[...labels].map(([key, label]) => ({ key, label })),
    ...(hasOther ? [{ key: 'other' as const }] : []),
    ...(hasNone ? [{ key: 'none' as const, label: ADK_FLEET_MAP_TARGET_NONE }] : []),
  ];
}

/** The map's columns for a grouping, every column present (an empty one keeps its place). */
export function fleetMapColumns(rows: readonly AgentRow[], by: FleetMapBy, given?: FleetMapContext): MapColumn[] {
  const context: FleetMapContext | undefined = given?.agents && !given.agentByName ? { ...given, agentByName: new Map(given.agents.map((a) => [a.app, a])) } : given;
  const squares = new Map<string, MapSquare>();
  for (const row of rows) {
    // Services that don't look like agents (`?all=1`) and fleet summary rows never belong as agent squares.
    if (!isAgentRow(row)) continue;
    const unlisted = isUnlisted(row);
    const place = by === 'deployment' ? row.target : '';
    const key = [by === 'deployment' ? place : 'agent', unlisted ? 'unlisted' : 'listed', row.agent].join(':');
    const health = rowHealth(row);
    const sq = squares.get(key);
    if (sq) {
      sq.rows.push(row);
      sq.health = worst(sq.health, health);
    } else {
      squares.set(key, { key, agent: row.agent, health, stage: 'Build', reason: null, maturity: 0, rows: [row] });
    }
  }

  for (const sq of squares.values()) {
    if (sq.health !== 'unlisted') {
      if (context?.alerts?.has(sq.agent)) sq.health = worst(sq.health, 'error');
      const ev = context?.evals?.[sq.agent];
      if (ev && fleetEvalRegressed(ev)) sq.health = worst(sq.health, 'warning');
    }
    sq.stage = resolveSquareStage(sq.rows, sq.health, context);
    sq.reason = squareReason(sq.rows, sq.health, context);
    sq.maturity = sq.health === 'unlisted' ? 0 : agentMaturity(sq.rows, context?.evals?.[sq.agent]).level;
  }

  const order: { key: AdlcStage | AgentTarget; label?: string }[] =
    by === 'deployment' ? deploymentColumns(rows, context) : ADLC_STAGE_ORDER.map((key) => ({ key }));
  const columns = new Map(order.map(({ key }) => [key, [] as MapSquare[]]));
  for (const sq of squares.values()) {
    const col = by === 'deployment' ? sq.rows[0].target : sq.stage;
    columns.get(col)?.push(sq);
  }
  return order.map(({ key, label }) => {
    const list = (columns.get(key) ?? []).sort(bySquare);
    const counts: Record<MapHealth, number> = { error: 0, warning: 0, healthy: 0, unlisted: 0 };
    for (const sq of list) counts[sq.health] += 1;
    return { key, squares: list, counts, ...(label !== undefined ? { label } : {}) };
  });
}

/** One square size for the whole map: its side, the gap to the next, and its corner, px (`fitMapSquares` picks it). */
export interface SquareSize {
  size: number;
  gap: number;
  radius: number;
}

export function squareSizeFor(count: number): SquareSize {
  if (count <= 60) return { size: 16, gap: 4, radius: 3 };
  if (count <= 200) return { size: 14, gap: 4, radius: 2 };
  return { size: 12, gap: 3, radius: 2 };
}

/** Listed squares open the Agent Overview page; unlisted squares have no catalog record to open. */
export function mapLinkPage(sq: MapSquare): FleetPage | null {
  return sq.health === 'unlisted' ? null : 'overview';
}

// ── Ungrouped Lightest-to-Darkest Map Model ─────────────

type StageTone = 'build' | 'evaluate' | 'ship' | 'operate';
/** A square's fill: its lifecycle stage's blue, or the track for an unlisted service (no catalog record, no stage). */
export type MapTone = StageTone | 'unlisted';

/**
 * Reading order, lightest shade to darkest: the four blue stage tones in lifecycle order, then unlisted services. Colour
 * is the lifecycle only: an issue shows in the hover card, the face and Needs
 * attention, never as a red square.
 */
export const MAP_TONES: readonly MapTone[] = ['build', 'evaluate', 'ship', 'operate', 'unlisted'];

/** One blue per lifecycle stage. */
export const STAGE_TONE: Record<AdlcStage, StageTone> = {
  Build: 'build',
  Evaluate: 'evaluate',
  Ship: 'ship',
  Operate: 'operate',
};

/** CSS variable fill per tone (`ui/index.css`). */
export const MAP_TONE_VAR: Record<MapTone, string> = {
  build: 'var(--acc-map-stage-1)',
  evaluate: 'var(--acc-map-stage-2)',
  ship: 'var(--acc-map-stage-3)',
  operate: 'var(--acc-map-stage-4)',
  unlisted: 'var(--acc-map-unlisted)',
};

/** How many squares fit on one row of content `inner` px wide. */
export const squaresPerRow = (inner: number, s: Pick<SquareSize, 'size' | 'gap'>): number =>
  Math.max(1, Math.floor((inner + s.gap) / (s.size + s.gap)));

// ── The fit (the map looks right at three to six rows, a small fleet and
// thousands of agents must look as good, and only the square's size may change. No squares may hang on a last row;
// the map reaches the full width of the
// content first, and the square's size, never a shorter row, is what keeps squares from hanging) ─────────────────────

/** The smallest square (thousands of agents, still a square a person can read and pick) and the largest (a handful), px. */
export const MAP_SQUARE_MIN = 8;
export const MAP_SQUARE_MAX = 20;
/** The base square, px: the frame's height is stated for it, and a picked face holds from it up. */
export const MAP_SQUARE_BASE = 12;
/** The frame's height for the base square, px: six rows of 12px squares. */
export const MAP_FRAME_HEIGHT = 96;
/**
 * How the frame trades height for square size: its height goes with the base over the side, to this power. A larger
 * square gets a lower frame and a smaller one a taller frame, so a growing fleet gains rows and loses square size
 * together: two rows of 20px squares, three of 17px, four of 15px, six of 12px, nine of 10px, sixteen of 8px.
 */
const MAP_FRAME_TAPER = 1.25;
/** The least a last row holds, as a share of a full row: under it its squares read as left hanging, and the map takes a smaller square. */
export const MAP_LAST_ROW = 3 / 4;
const MAP_CORNER_PX = 2;

/** A square's gap, px: a quarter of its side, 2px at least (16 / 4, 14 / 4 and 12 / 3, as the ladder had them). */
export const squareGapOf = (size: number): number => Math.max(2, Math.round(size / 4));

/** A square's corner, px: 2, and never more than a sixth of the side (to the half px), so an 8px square stays a square. */
export const squareRadiusOf = (size: number): number => Math.min(MAP_CORNER_PX, Math.floor(size / 3) / 2);

const squareOf = (size: number): SquareSize => ({ size, gap: squareGapOf(size), radius: squareRadiusOf(size) });

/** The frame's height for a square, px: 96 at 12px, lower for a larger square (51 at 20px), taller for a smaller (159 at 8px). */
export const mapFrameOf = (size: number): number => MAP_FRAME_HEIGHT * (MAP_SQUARE_BASE / size) ** MAP_FRAME_TAPER;

/** The most rows a whole-px square stacks inside its frame: 2 from 18px up, 3 at 16 and 17px, 4 at 14 and 15px, 5 at 13px, 6 at 12px, 7 at 11px, 9 at 10px, 12 at 9px, 16 at 8px. */
export const mapRowsIn = (size: number): number => {
  const gap = squareGapOf(size);
  return Math.max(1, Math.floor((mapFrameOf(size) + gap) / (size + gap)));
};

/**
 * A head that stands `past` px beyond a square on each side. Over a square of a fraction of a px the sum can land a hair
 * under (floats), and the lens would round a half device pixel down where a whole square rounds it up: the head takes
 * the next float up until half its width over the square's is `past` at least.
 */
const headPast = (size: number, past: number): number => {
  let head = size + 2 * past;
  while ((head - size) / 2 < past) head += head * Number.EPSILON;
  return head;
};

/**
 * The Auto face's head width over a square, px: 20 over squares under 14px and 24 up to 16px, as before; past that the
 * square plus a gap (a quarter of its side) on either side, so the face reaches its neighbours' resting edges. The head
 * stands a whole number of px past the square on each side (20px over 12px squares, 21px over 13px, 21.46px over
 * 9.46px), so the squares beside it give way by whole pixels.
 */
export const mapFaceHeadOf = (size: number): number =>
  headPast(size, Math.max(Math.ceil(((size < 14 ? 20 : 24) - size) / 2), squareGapOf(size)));

/**
 * The map's face: a 48px head over squares of 12px and up (baked when the gear's Fleet
 * map face option retired).
 */
export const MAP_FACE_HEAD_PX = 48;

/**
 * The face's head width over a square, px, for a head (`MAP_FACE_HEAD_PX` on the map; `null`: Auto). The pick is the face over squares of the
 * 12px base and up. Over a smaller square the face scales with the square, so it keeps the proportion it has at 12px
 * and a dense map parts no wider than a sparse one (the shipped 48px face: 43px over 11px squares, 40 over 10px, 35 over
 * 9px, 32 over 8px, four squares wide each time). A face never draws smaller than Auto, since it has to outgrow its
 * square. Rounded down to a whole number of px past the square on each side, as Auto is.
 */
export function mapFaceHeadFor(size: number, pick: number | null): number {
  const auto = mapFaceHeadOf(size);
  if (pick === null) return auto;
  const head = Math.round(pick * Math.min(1, size / MAP_SQUARE_BASE));
  return Math.max(auto, headPast(size, Math.floor((head - size) / 2)));
}

/** The map's fit: the square, and the grid it draws. */
export interface MapFit extends SquareSize {
  /** Squares in a row: the grid lays `cols` columns, one pitch each. */
  cols: number;
  rows: number;
}

/**
 * The square that makes a row of `cols` span `width`: the largest whole-px square that holds them in the row, grown by
 * the fraction of a px (under 1px) that ends the row on the content's edge. It keeps that square's gap (60 squares
 * across 1144px are 15.13px, 4px apart). Where the next whole px takes a wider gap (10, 14 and 18px) and the square
 * would grow past it, it takes the wider gap and stays under it (50 squares: 17.98px, 5px apart, never 18.96px on 4).
 * Its corner follows its own side.
 */
function squareAcross(cols: number, width: number): SquareSize {
  let whole = MAP_SQUARE_MIN;
  for (let s = MAP_SQUARE_MAX; s > MAP_SQUARE_MIN; s--) {
    if (squaresPerRow(width, squareOf(s)) >= cols) {
      whole = s;
      break;
    }
  }
  const grown = (gap: number) => (width + gap) / cols - gap;
  const gap = grown(squareGapOf(whole)) < whole + 1 ? squareGapOf(whole) : squareGapOf(whole + 1);
  const size = grown(gap);
  return size >= MAP_SQUARE_MIN ? { size, gap, radius: squareRadiusOf(size) } : squareOf(MAP_SQUARE_MIN);
}

/**
 * One square size for the whole map, from the fleet's count and the content width:
 *
 *   1. One row of 20px squares while the fleet is too small to span the width at that size (45 agents at 1144px).
 *   2. From there on every row but the last spans the full width, whatever the count: the square takes the fraction of
 *      a px that ends the row on the content's edge (`squareAcross`). The size is the one thing that gives.
 *   3. The square is the largest whose rows stay inside its frame (`mapRowsIn`, at its whole-px size) and whose last row
 *      is at least three quarters full (`MAP_LAST_ROW`). So a fleet stays in one row while a second row would hang (80
 *      agents at 1144px: one row of 11.3px squares; 81: 46 and 35 at 20px), 120 agents are two rows of 60 at 15.1px
 *      (never 54, 54 and 12 at 17px), and 360 are five rows of 72 at 12.9px.
 *   4. Past the smallest square's frame (about 1,800 agents at 1144px) the map grows downward, on the square with the
 *      smallest gap (8 to under 10px) that leaves the fullest last row: 2,400 agents are 24 rows of 100 at 9.5px, never
 *      21 rows of 114 and 6.
 */
export function fitMapSquares(count: number, width: number): MapFit {
  const n = Math.max(0, Math.floor(count));
  const w = Number.isFinite(width) ? Math.max(0, width) : 0;
  const largest = squareOf(MAP_SQUARE_MAX);
  const smallest = squareOf(MAP_SQUARE_MIN);
  if (n === 0) return { ...largest, cols: 1, rows: 0 };
  // The fewest squares a row takes to span the width. Under that: one row of the largest squares.
  const fewest = Math.max(1, Math.ceil((w + largest.gap) / (largest.size + largest.gap)));
  if (n < fewest) return { ...largest, cols: n, rows: 1 };
  const most = Math.max(fewest, squaresPerRow(w, smallest));
  // From the largest square down: the first whose rows fit its frame and whose last row is three quarters full.
  for (let cols = fewest; cols <= Math.min(n, most); cols++) {
    const sq = squareAcross(cols, w);
    const rows = Math.ceil(n / cols);
    if (rows > mapRowsIn(Math.floor(sq.size))) continue;
    if (n - (rows - 1) * cols >= MAP_LAST_ROW * cols) return { ...sq, cols, rows };
  }
  // Past the frame the map grows downward: from the smallest square up, while the gap is the smallest, the square that
  // leaves the fullest last row.
  let cols = most;
  let empty = Infinity;
  for (let c = most; c >= fewest; c--) {
    if (c < most && squareAcross(c, w).gap > smallest.gap) break;
    const share = (Math.ceil(n / c) * c - n) / c;
    if (share < empty) {
      empty = share;
      cols = c;
    }
  }
  return { ...squareAcross(cols, w), cols, rows: Math.ceil(n / cols) };
}

interface MapProgress {
  stage: AdlcStage;
  stageIndex: number;
  done: number;
  total: number;
  deployed: boolean;
  evaluated: boolean;
  /** The agent's lifecycle as its Overview's ring draws it; absent while it loads, or for a caller that read none. */
  lifecycle?: AgentLifecycle;
}

export type FleetMapEntry =
  | {
      kind: 'agent';
      id: string;
      agent: string;
      rows: readonly AgentRow[];
      tone: MapTone;
      health: MapHealth;
      reason: string | null;
      reasons: string[];
      progress: MapProgress;
      fleetAgent?: FleetAgent;
      evals?: FleetEvalFact;
    }
  | {
      kind: 'unlisted';
      id: string;
      agent: string;
      rows: readonly AgentRow[];
      tone: MapTone;
    };

const MAP_PROGRESS_TOTAL = 4;

/** An agent square with an error or a warning: its hover card names the issue and a press goes straight to Fix. */
const hasIssue = (e: FleetMapEntry): boolean => e.kind === 'agent' && (e.health === 'error' || e.health === 'warning');

function evalFactForAgent(agent: string, context?: FleetMapContext): FleetEvalFact | undefined {
  const direct = context?.evals?.[agent];
  if (direct) return direct;
  const fa = agentIn(context, agent);
  return fa ? remoteEvalFact(fa) : undefined;
}

function combinedHealthOf(agent: string, rows: readonly AgentRow[], context?: FleetMapContext): MapHealth {
  let health = rows.reduce<MapHealth>((acc, r) => worst(acc, rowHealth(r)), 'healthy');
  const fa = agentIn(context, agent);
  if (fa?.status === 'failing' || fa?.attention.some((a) => a.level === 'error') || context?.alerts?.has(agent)) {
    health = worst(health, 'error');
  } else if (fa?.attention.length) {
    health = worst(health, 'warning');
  }
  const ev = evalFactForAgent(agent, context);
  if (ev && fleetEvalRegressed(ev)) health = worst(health, 'warning');
  return health;
}

function reasonsOf(agent: string, rows: readonly AgentRow[], health: MapHealth, context?: FleetMapContext): string[] {
  const list: string[] = [];
  const push = (s: string | null | undefined) => {
    const trimmed = s?.trim();
    if (trimmed && !list.includes(trimmed)) list.push(trimmed);
  };
  push(squareReason(rows, health, context));
  const fa = agentIn(context, agent);
  if (fa) {
    for (const item of fa.attention) push(attentionText(item));
  }
  const ev = evalFactForAgent(agent, context);
  if (ev && fleetEvalRegressed(ev) && ev.latest) {
    push(`Eval ${Math.round(ev.latest.passRate * 100)}%`);
  }
  return list;
}

/**
 * A square's progress: its stage and finished stages from the agent's lifecycle when the map read it (the Overview's own
 * model), else the rows' best guess, which orders squares but never names a stage; its `stage` picks its blue tone
 */
export function mapProgressOf(
  agent: string,
  rows: readonly AgentRow[],
  health: MapHealth,
  context?: FleetMapContext,
): MapProgress {
  const rowLc = rowLifecycleOf(rows);
  const lifecycle =
    context?.lifecycles?.get(agent) ??
    (rowLc?.stage ? (agentLifecycleOf(overviewFactsOf(agent, rows, null)) ?? undefined) : undefined);
  const stage: AdlcStage = lifecycle?.current ?? resolveSquareStage(rows, health, context);
  const stageIndex = Math.max(0, ADLC_STAGE_ORDER.indexOf(stage));
  const deployed = rows.some((r) => isDeployedRow(r) && !isFailingRowState(r));
  const ev = evalFactForAgent(agent, context);
  const evaluated = Boolean(ev?.latest && !fleetEvalRegressed(ev));
  const done = lifecycle ? lifecycle.finished : 0;
  return { stage, stageIndex, done, total: MAP_PROGRESS_TOTAL, deployed, evaluated, ...(lifecycle ? { lifecycle } : {}) };
}

/** An agent's tone: the blue of its lifecycle stage, or neutral track while lifecycle is absent. */
export function mapToneOf(agent: string, rows: readonly AgentRow[], context?: FleetMapContext): MapTone {
  const health = combinedHealthOf(agent, rows, context);
  const progress = mapProgressOf(agent, rows, health, context);
  return progress.lifecycle ? STAGE_TONE[progress.stage] : 'unlisted';
}

const toneRank = (t: MapTone): number => MAP_TONES.indexOf(t);

/**
 * All Fleet map entries ordered lightest-to-darkest (`build -> evaluate -> ship -> operate`), least progressed first within
 * each tone, then name A-Z, with unlisted/shadow agents last.
 */
export function fleetMapOrder(rows: readonly AgentRow[], given?: FleetMapContext): FleetMapEntry[] {
  const context: FleetMapContext | undefined =
    given?.agents && !given.agentByName ? { ...given, agentByName: new Map(given.agents.map((a) => [a.app, a])) } : given;

  const listedByAgent = groupRowsByAgent(rows.filter(isListedAgentRow));
  const entries: (FleetMapEntry & { kind: 'agent' })[] = [];

  for (const [agent, agentRows] of listedByAgent) {
    const health = combinedHealthOf(agent, agentRows, context);
    if (health === 'unlisted') continue;
    const fleetAgent = agentIn(context, agent);
    const ev = evalFactForAgent(agent, context);
    const progress = mapProgressOf(agent, agentRows, health, context);
    const tone: MapTone = progress.lifecycle ? STAGE_TONE[progress.stage] : 'unlisted';
    const reasons = health === 'error' || health === 'warning' ? reasonsOf(agent, agentRows, health, context) : [];
    entries.push({
      kind: 'agent',
      id: agent,
      agent,
      rows: agentRows,
      tone,
      health,
      reason: reasons[0] ?? null,
      reasons,
      progress,
      fleetAgent,
      evals: ev,
    });
  }

  entries.sort(
    (a, b) =>
      toneRank(a.tone) - toneRank(b.tone) ||
      a.progress.stageIndex - b.progress.stageIndex ||
      a.progress.done - b.progress.done ||
      a.agent.localeCompare(b.agent),
  );

  const unlistedMap = new Map<string, AgentRow[]>();
  for (const r of rows) {
    if (!isUnlistedAgentRow(r) || listedByAgent.has(r.agent)) continue;
    const bucket = unlistedMap.get(r.agent);
    if (bucket) bucket.push(r);
    else unlistedMap.set(r.agent, [r]);
  }
  const unlisted: FleetMapEntry[] = [...unlistedMap.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([agent, uRows]) => ({ kind: 'unlisted', id: agent, agent, rows: uRows, tone: 'unlisted' }));

  return [...entries, ...unlisted];
}

const mapIssueLabel = (health: MapHealth): string | undefined =>
  health === 'error' ? ACC_MAP_TONE_CRITICAL : health === 'warning' ? ACC_MAP_TONE_WARNING : undefined;

/**
 * Concise hover-card status line: an issue ("Warning · ...", "Critical · ...", "Shadow agent · ..."), else where the agent
 * is in the Overview ring's words ("Evaluate · 1 of 4 finished", "Operate · 2 of 4 finished · Evaluate skipped",
 * "Operate · Continuous improvement"). With no lifecycle read yet it names no stage.
 */
export function mapStateWords(e: FleetMapEntry): string {
  if (e.kind === 'unlisted') return accMapIssue(ACC_O28S_KEY, ACC_O28S_UNREGISTERED);
  const issue = mapIssueLabel(e.health);
  if (issue) return accMapIssue(issue, e.reason ?? undefined);
  const lifecycle = e.progress.lifecycle;
  if (!lifecycle) return '';
  return lifecycle.improve
    ? accMapLoop(lifecycle.current, accBmFleetMapLoopLabel(true, lifecycle.lap ?? 0))
    : accMapLifecycle(lifecycle.current, lifecycle.finished, lifecycle.stages.length, lifecycle.skipped);
}

// ── The face's five statuses ───────────────────────────────────────────────────────────

/**
 * What a square's face says, in this order: going okay but needs evals, going well, warning, critical,
 * and a shadow agent. With no reds on the map, the face carries the status; the stage keeps the colour.
 */
export type MapFaceStatus = 'needs-eval' | 'going-well' | 'warning' | 'critical' | 'shadow';
export const MAP_FACE_STATUSES: readonly MapFaceStatus[] = ['needs-eval', 'going-well', 'warning', 'critical', 'shadow'];

/** Each status's expression: the avatar state, and whether the face greets (happy eyes and the orbiting dots). */
export const MAP_FACE: Record<MapFaceStatus, { state: AgentAvatarState; greeting: boolean }> = {
  'needs-eval': { state: 'ready', greeting: false },
  'going-well': { state: 'ready', greeting: true },
  warning: { state: 'warning', greeting: false },
  critical: { state: 'error', greeting: false },
  shadow: { state: 'stopped', greeting: false },
};

/**
 * Whether a passing eval backs the agent: its lifecycle's Evaluate stage is finished (the Overview ring's own read), else,
 * before that read, a newest run that did not regress.
 */
const evalBacked = (e: FleetMapEntry & { kind: 'agent' }): boolean => {
  const lifecycle = e.progress.lifecycle;
  if (lifecycle) return lifecycle.stages.some((s) => s.id === 'Evaluate' && s.state === 'done');
  return !!e.evals?.latest && !fleetEvalRegressed(e.evals);
};

/** A square's face status: its issue (the health the hover card names), else whether a passing eval backs it. */
export function mapFaceStatusOf(e: FleetMapEntry): MapFaceStatus {
  if (e.kind === 'unlisted') return 'shadow';
  if (e.health === 'error') return 'critical';
  if (e.health === 'warning') return 'warning';
  return evalBacked(e) ? 'going-well' : 'needs-eval';
}

export interface MapAvatarSpec {
  status: MapFaceStatus;
  state: AgentAvatarState;
  /** The agent's level: how many dots orbit a face that greets. */
  stage?: AgentAvatarStage;
  greeting: boolean;
  statusLabel: string;
}

/** The face a square morphs into: one of the five statuses (`mapFaceStatusOf`). */
export function mapAvatarOf(e: FleetMapEntry): MapAvatarSpec {
  const status = mapFaceStatusOf(e);
  const { state, greeting } = MAP_FACE[status];
  return {
    status,
    state,
    greeting,
    statusLabel: ACC_MAP_FACE_STATUS[status],
    ...(e.kind === 'agent' ? { stage: agentStageFromHub(e.rows, e.evals) } : {}),
  };
}

export interface MapIssueTarget {
  page: FleetPage;
  pageLabel: string;
  route: string;
  query: Record<string, string>;
  glyph: string;
}

const PAGE_TARGET: Record<'deployments' | 'eval-runs' | 'monitoring', { route: string; label: string; glyph: string }> = {
  deployments: { route: ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS, label: ADK_NAV_DEPLOYMENTS, glyph: 'rocket_launch' },
  'eval-runs': { route: ROUTES.DEV_TOOLS_ADK_EVAL_RUNS, label: ADK_NAV_EVAL_RUNS, glyph: 'fact_check' },
  monitoring: { route: ROUTES.DEV_TOOLS_ADK_MONITORING, label: ADK_NAV_MONITORING, glyph: 'monitoring' },
};

/** Fix landing target for an error/warning square; returns `undefined` when healthy, unlisted, or Overview-only. */
export function mapIssueOf(e: FleetMapEntry): MapIssueTarget | undefined {
  if (e.kind !== 'agent' || !hasIssue(e)) return undefined;
  let targetKey: 'deployments' | 'eval-runs' | 'monitoring' | null = null;
  if (
    e.rows.some(isFailedDeploy) ||
    e.fleetAgent?.status === 'failing' ||
    e.fleetAgent?.attention.some((a) => a.fix === 'deployments')
  ) {
    targetKey = 'deployments';
  } else if (
    (e.evals && fleetEvalRegressed(e.evals)) ||
    hasEvalAttention(e.rows) ||
    e.fleetAgent?.attention.some((a) => a.fix === 'eval-runs')
  ) {
    targetKey = 'eval-runs';
  } else if (
    e.fleetAgent?.attention.some((a) => a.fix === 'monitoring') ||
    e.rows.some((r) => isDeployedRow(r) && rowAttention(r) !== null)
  ) {
    targetKey = 'monitoring';
  } else {
    const page = mapLinkPage({
      key: e.id,
      agent: e.agent,
      rows: [...e.rows],
      health: e.health,
      stage: e.progress.stage,
      reason: e.reason,
      maturity: agentMaturity(e.rows, e.evals).level,
    });
    if (page === 'deployments' || page === 'eval-runs' || page === 'monitoring') targetKey = page;
  }
  if (!targetKey) return undefined;
  const spec = PAGE_TARGET[targetKey];
  return {
    page: targetKey,
    pageLabel: spec.label,
    route: spec.route,
    query: { app: e.agent },
    glyph: spec.glyph,
  };
}

/**
 * Hover card strings in header + body order: the name alone in the header (no owner and runtime
 * line), the state words and any other reasons in the body. `owner` feeds only the
 * card's Email owners draft.
 */
export interface MapCardModel {
  name: string;
  status: string;
  also?: string;
  owner: string | null;
}

/** Hover card strings in header + body order. */
export function mapCardOf(e: FleetMapEntry): MapCardModel {
  if (e.kind === 'unlisted') {
    return {
      name: e.agent,
      status: accMapIssue(ACC_O28S_KEY, ADK_FLEET_MAP_UNLISTED_REASON),
      owner: null,
    };
  }
  const owner = detailOf(e.rows, ACC_SCALE_DETAIL_OWNER);
  const others = hasIssue(e) ? e.reasons.slice(1) : [];
  return {
    name: e.agent,
    status: mapStateWords(e),
    ...(others.length ? { also: accMapAlso(others) } : {}),
    owner,
  };
}

export const mapEntryName = (e: FleetMapEntry): string => e.agent;

/** Single-line accessible label for a square + screen-reader announcement on keyboard focus. */
export function squareLabel(e: FleetMapEntry): string {
  const c = mapCardOf(e);
  const hint = e.kind === 'unlisted' ? undefined : mapIssueOf(e) ? ACC_MAP_ENTER_ERROR : ACC_MAP_ENTER_AGENT;
  return [c.name, c.status, c.also, hint].filter(Boolean).join(ACC_MAP_JOIN);
}

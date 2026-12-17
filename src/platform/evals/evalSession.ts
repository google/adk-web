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
 * An eval trial's session, shown read only in the Playground (`?session=eval~<run id>:<trajectory id>`).
 *
 * `agents-cli eval run` runs each case on a temporary server whose sessions end with it, but the run bundle keeps the
 * trial's ADK events (`raw_path`). Route 11c with `events=1` returns them (`adk_events`), and this file turns them
 * into an `AdkSession` the Playground draws like any other. Nothing is sent to the agent's runtime: the session
 * exists only in the page, so it can't be continued, renamed or deleted.
 */
import type { AdkEvent, AdkSession } from '../core/adkTypes.ts';
import type { EvalTrajectoryDoc } from '../../hub/index.ts';
import type { HubClient } from '../query/index.ts';
import { parseTrajectoryParam } from './evalsSource.ts';

export const EVAL_SESSION_PREFIX = 'eval~';

/** The Playground session id for one trial of a run. */
export const evalSessionId = (runId: string, trajectoryId: string): string => `${EVAL_SESSION_PREFIX}${runId}:${trajectoryId}`;

/** The run and trajectory an eval session id names; null for any other session id. */
export function parseEvalSessionId(id: string | null | undefined): { runId: string; trajectoryId: string } | null {
  return id?.startsWith(EVAL_SESSION_PREFIX) ? parseTrajectoryParam(id.slice(EVAL_SESSION_PREFIX.length)) : null;
}

export const isEvalSessionId = (id: string | null | undefined): boolean => parseEvalSessionId(id) !== null;

/** Event ids of the eval sessions loaded so far: the runtime has no trace for them, so the Event tab asks no one. */
const evalEventIds = new Set<string>();

export const isEvalEventId = (eventId: string): boolean => evalEventIds.has(eventId);

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Locate `eval.final_state` on an ATIF 1.x (`extra.eval`) or ATIF 2.0 (`extensions[...]`) trajectory object. */
function finalStateFrom(container: Record<string, unknown>): Record<string, unknown> | undefined {
  const evalBlocks: unknown[] = [];
  if (isRecord(container.extra)) evalBlocks.push(container.extra.eval);
  const exts = container.extensions;
  if (isRecord(exts)) {
    for (const ns of ['com.google.agent-eval', 'com.google.adk']) {
      const ext = exts[ns];
      if (isRecord(ext)) evalBlocks.push(ext.eval);
    }
    const v1 = exts['com.harborframework.v1'];
    if (isRecord(v1) && isRecord(v1.extra)) evalBlocks.push(v1.extra.eval);
  }
  for (const block of evalBlocks) {
    if (isRecord(block) && isRecord(block.final_state)) return block.final_state;
  }
  return undefined;
}

/** The state the trial ended with (`eval.final_state` in ATIF 1.x or 2.0), so module panels read it as a live session's. */
function finalStateOf(doc: EvalTrajectoryDoc): Record<string, unknown> {
  const traj = doc.trajectory;
  if (!isRecord(traj)) return {};
  const topState = finalStateFrom(traj);
  if (topState) return topState;
  if (Array.isArray(traj.trajectories)) {
    const children = traj.trajectories.filter(isRecord);
    // Pass 1: exact `trajectory_id` match; Pass 2: `session_id` fallback (in RFC 0004 bundles every child shares `session_id`).
    const matching =
      children.find((child) => child.trajectory_id === doc.trajectory_id) ??
      children.find((child) => child.session_id === doc.trajectory_id);
    if (matching) return finalStateFrom(matching) ?? {};
    // No explicit id match: check only the root trajectory (never leak a subagent child's state).
    const root = children.find((child) => !child.parent_trajectory_id) ?? children[0];
    if (root) return finalStateFrom(root) ?? {};
  }
  return {};
}

/**
 * The trial's events as a session's. The eval runner records the user messages it sent without an id, so each gets
 * one from its place in the session; the timestamp orders nothing here, the events are already in order.
 */
export function evalSessionOf(doc: EvalTrajectoryDoc, sessionId: string, app: string, userId: string): AdkSession {
  const raw = doc.adk_events ?? [];
  const events: AdkEvent[] = raw.filter(isRecord).map((e, i) => {
    const event = e as unknown as AdkEvent;
    return typeof event.id === 'string' && event.id ? event : { ...event, id: `${sessionId}#${i}` };
  });
  const last = events.length ? events[events.length - 1].timestamp : undefined;
  return { id: sessionId, appName: app, userId, state: finalStateOf(doc), events, lastUpdateTime: last ?? 0 };
}

/** Reads the trial's events through the hub (route 11c, `events=1`); throws when the run bundle kept none. */
export async function loadEvalSession(client: HubClient, app: string, userId: string, sessionId: string): Promise<AdkSession> {
  const ids = parseEvalSessionId(sessionId);
  if (!ids) throw new Error(`Not an eval session: ${sessionId}`);
  const doc = await client.getEvalTrajectory(app, ids.runId, ids.trajectoryId, { events: true });
  if (!doc.adk_events) throw new Error(doc.notes[0] ?? 'This eval trial kept no session events.');
  const session = evalSessionOf(doc, sessionId, app, userId);
  for (const e of session.events) evalEventIds.add(e.id);
  return session;
}

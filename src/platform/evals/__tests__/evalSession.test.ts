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

/** An eval trial's session id, and the read-only session the Playground draws from its run bundle's ADK events. */
import { describe, expect, it, vi } from 'vitest';
import type { EvalTrajectoryDoc, HubClient } from '../../../hub/index.ts';
import { evalSessionId, evalSessionOf, isEvalEventId, isEvalSessionId, loadEvalSession, parseEvalSessionId } from '../evalSession.ts';

const RUN = 'run-20261208-220725-ace1';
const TRAJECTORY = 'eval:run-20261208-220725-ace1:case-1:0';

const doc = (over: Partial<EvalTrajectoryDoc> = {}): EvalTrajectoryDoc => ({
  schema: 'eval-trajectory/v1',
  run_id: RUN,
  trajectory_id: TRAJECTORY,
  format: 'atif',
  trajectory: { schema_version: 'ATIF-v1.8', steps: [], extra: { eval: { final_state: { 'harness.status': 'paused' } } } },
  notes: [],
  ...over,
});

describe('eval session ids', () => {
  it('name the run and the trajectory, whose own colons stay in the trajectory', () => {
    const id = evalSessionId(RUN, TRAJECTORY);
    expect(id).toBe(`eval~${RUN}:${TRAJECTORY}`);
    expect(parseEvalSessionId(id)).toEqual({ runId: RUN, trajectoryId: TRAJECTORY });
    expect(isEvalSessionId(id)).toBe(true);
  });

  it('are not any other session id', () => {
    expect(isEvalSessionId('24905bd5-c5c6-485f-897d-e39e18bba6ab')).toBe(false);
    expect(isEvalSessionId('eval~nocolon')).toBe(false);
    expect(isEvalSessionId('eval~../x:y')).toBe(false);
    expect(isEvalSessionId(undefined)).toBe(false);
  });
});

describe('evalSessionOf', () => {
  it('keeps the events in order, gives the user messages the runner left without an id one, and takes the final state', () => {
    const events = [
      { author: 'user', invocationId: 'e-1', content: { role: 'user', parts: [{ text: 'hi' }] } },
      { id: 'a-1', author: 'bot', invocationId: 'e-1', timestamp: 12, content: { role: 'model', parts: [{ text: 'hello' }] } },
    ];
    const id = evalSessionId(RUN, TRAJECTORY);
    const session = evalSessionOf(doc({ adk_events: events }), id, 'bot', 'user');
    expect(session.id).toBe(id);
    expect(session.events.map((e) => e.id)).toEqual([`${id}#0`, 'a-1']);
    expect(session.events.map((e) => e.author)).toEqual(['user', 'bot']);
    expect(session.state).toEqual({ 'harness.status': 'paused' });
    expect(session.lastUpdateTime).toBe(12);
  });

  it('reads final_state from native ATIF 2.0 extensions (`com.google.agent-eval`, `com.google.adk`, `com.harborframework.v1`, and bundles)', () => {
    const id = evalSessionId(RUN, TRAJECTORY);

    const nativeV2 = evalSessionOf(
      doc({
        trajectory: {
          schema_version: 'ATIF-v2.0',
          schema_kind: 'trajectory',
          steps: [],
          extensions: { 'com.google.agent-eval': { eval: { final_state: { last_city: 'Paris' } } } },
        },
      }),
      id,
      'bot',
      'user',
    );
    expect(nativeV2.state).toEqual({ last_city: 'Paris' });

    const migratedBundleV2 = evalSessionOf(
      doc({
        trajectory: {
          schema_version: 'ATIF-v2.0',
          schema_kind: 'bundle',
          trajectories: [
            {
              schema_version: 'ATIF-v2.0',
              schema_kind: 'trajectory',
              trajectory_id: 'other-subagent',
              steps: [],
              extensions: {
                'com.google.agent-eval': { eval: { final_state: { units: 'imperial' } } },
              },
            },
            {
              schema_version: 'ATIF-v2.0',
              schema_kind: 'trajectory',
              trajectory_id: TRAJECTORY,
              steps: [],
              extensions: {
                'com.google.agent-eval': { eval: { turn_timing: [] } },
                'com.harborframework.v1': { extra: { eval: { final_state: { units: 'metric' } } } },
              },
            },
          ],
        },
      }),
      id,
      'bot',
      'user',
    );
    expect(migratedBundleV2.state).toEqual({ units: 'metric' });

    const adkExtV2 = evalSessionOf(
      doc({
        trajectory: {
          schema_version: 'ATIF-v2.0',
          schema_kind: 'trajectory',
          steps: [],
          extensions: { 'com.google.adk': { eval: { final_state: { mode: 'strict' } } } },
        },
      }),
      id,
      'bot',
      'user',
    );
    expect(adkExtV2.state).toEqual({ mode: 'strict' });

    // In RFC 0004 bundles every child shares `session_id`: exact `trajectory_id` beats shared `session_id`,
    // and when the matched root has no `final_state`, subagent state never leaks into it.
    const exactBeatsSharedSession = evalSessionOf(
      doc({
        trajectory: {
          schema_version: 'ATIF-v2.0',
          schema_kind: 'bundle',
          session_id: TRAJECTORY,
          trajectories: [
            {
              schema_version: 'ATIF-v2.0',
              schema_kind: 'trajectory',
              session_id: TRAJECTORY,
              trajectory_id: 'subagent-child',
              parent_trajectory_id: TRAJECTORY,
              steps: [],
              extensions: { 'com.google.agent-eval': { eval: { final_state: { owner: 'subagent' } } } },
            },
            {
              schema_version: 'ATIF-v2.0',
              schema_kind: 'trajectory',
              session_id: TRAJECTORY,
              trajectory_id: TRAJECTORY,
              steps: [],
              extensions: { 'com.google.agent-eval': { eval: { final_state: { owner: 'root' } } } },
            },
          ],
        },
      }),
      id,
      'bot',
      'user',
    );
    expect(exactBeatsSharedSession.state).toEqual({ owner: 'root' });

    const noSubagentLeak = evalSessionOf(
      doc({
        trajectory: {
          schema_version: 'ATIF-v2.0',
          schema_kind: 'bundle',
          session_id: 'shared-sess',
          trajectories: [
            {
              schema_version: 'ATIF-v2.0',
              schema_kind: 'trajectory',
              session_id: 'shared-sess',
              trajectory_id: TRAJECTORY,
              steps: [],
            },
            {
              schema_version: 'ATIF-v2.0',
              schema_kind: 'trajectory',
              session_id: 'shared-sess',
              trajectory_id: 'subagent-child',
              parent_trajectory_id: TRAJECTORY,
              steps: [],
              extensions: { 'com.google.agent-eval': { eval: { final_state: { secret: 'child' } } } },
            },
          ],
        },
      }),
      id,
      'bot',
      'user',
    );
    expect(noSubagentLeak.state).toEqual({});
  });
});

describe('loadEvalSession', () => {
  it('reads the trial with its ADK events and remembers its event ids', async () => {
    const getEvalTrajectory = vi.fn(() => Promise.resolve(doc({ adk_events: [{ id: 'ev-9', author: 'bot' }] })));
    const client = { getEvalTrajectory } as unknown as HubClient;
    const session = await loadEvalSession(client, 'bot', 'user', evalSessionId(RUN, TRAJECTORY));
    expect(getEvalTrajectory).toHaveBeenCalledWith('bot', RUN, TRAJECTORY, { events: true });
    expect(session.events.map((e) => e.id)).toEqual(['ev-9']);
    expect(isEvalEventId('ev-9')).toBe(true);
  });

  it("says why when the run bundle kept no events", async () => {
    const client = { getEvalTrajectory: () => Promise.resolve(doc({ adk_events: null, notes: [`${RUN}: this trial kept no ADK events.`] })) } as unknown as HubClient;
    await expect(loadEvalSession(client, 'bot', 'user', evalSessionId(RUN, TRAJECTORY))).rejects.toThrow('kept no ADK events');
  });
});

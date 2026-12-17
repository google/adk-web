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

// "Replay from here": a new chat that starts from the turns before a step and sends the step's prompt. The fork
// seeds a session with those turns (`planReplay`); when the server refuses or ignores them (400, 422, no events kept), it
// re-sends the earlier user messages one run at a time instead. Any other failure is shown, not worked around. The queue
// belongs to its session: Stop (which names the prompts left), a failed send, an approval, another session or agent, a manual send, a reset and an
// unmount all end it, and a fallback that stops with prompts left says which.
import { useCallback, useEffect, useRef, useState } from 'react';
import { ADK_REPLAY_APPROVAL_ANSWER, ADK_REPLAY_FAILED, ADK_REPLAY_UNSENT } from '../../copy.ts';
import { HubError, useHubClient } from '../../platform/query/index.ts';
import { createSession, deleteSession } from '../traces/adkSessions.ts';
import type { AdkEvent, AdkPart } from '../../platform/core/adkTypes.ts';
import type { Conversation } from './useConversation.ts';
import { hasPendingTool, planReplay } from './replayPlan.ts';

export interface ReplayRequest {
  /** The session's events, to copy what came before the step's run. */
  events: AdkEvent[];
  /** The session's state now (what a fork keeps beyond its copied events). */
  state: Record<string, unknown>;
  /** The run the step belongs to; everything before it is history. */
  invocationId: string | null;
  prompt: string;
  /** Skip the seeded create and re-send the earlier prompts (an agent that keeps its own sessions, once confirmed). */
  rerun?: boolean;
}

interface Queue {
  /** The session the queue sends into: known at once for a fork, once the first send creates it for a re-run. */
  target: string | null;
  prompts: AdkPart[][];
  sent: number;
}

/** Replay is for a local chat that is idle: not a deployed chat (Try it), a cloud-only agent, a Live agent or a running turn. */
export const replayOffered = (o: { local: boolean; cloudOnly: boolean; live: boolean; running: boolean }): boolean => o.local && !o.cloudOnly && !o.live && !o.running;

const label = (parts: AdkPart[]) => parts.flatMap((p) => (p.text ? [p.text] : [])).join(' ') || ADK_REPLAY_APPROVAL_ANSWER;
/** The server turned the events down (a version that validates them, or one that predates them): a re-run can still work. */
const refused = (e: unknown) => e instanceof HubError && (e.status === 400 || e.status === 422);

export function useReplayFork(app: string, userId: string, conversation: Conversation, repo?: string | null) {
  const hub = useHubClient();
  const queue = useRef<Queue | null>(null);
  const token = useRef(0);
  const [tick, setTick] = useState(0);
  /** What the chat should say about the replay: why it did not start, or which prompts it did not send. */
  const [notice, setNotice] = useState<{ error: string } | { unsent: string[] } | null>(null);
  const { running, error, sendFailed, session, events, respond, adopt } = conversation;
  const sessionId = session?.id ?? null;

  /** Ends the replay: the queue, and a session still being created for it. `tell`: Stop, which names the prompts left. */
  const cancel = useCallback((tell = false) => {
    token.current += 1;
    const left = tell ? (queue.current?.prompts.map(label) ?? []) : [];
    queue.current = null;
    setNotice(left.length ? { unsent: left } : null);
  }, []);
  useEffect(() => () => cancel(), [app, userId, repo, cancel]);

  /** Drops the queue; prompts left over are told to the person, from outside the effect that found out. */
  const stop = (q: Queue, say: boolean) => {
    queue.current = null;
    if (say && q.prompts.length) {
      const unsent = q.prompts.map(label);
      queueMicrotask(() => setNotice({ unsent }));
    }
  };

  /** Claims the replay at the click, so a send or a switch before it starts cancels it (`cancel` moves the ticket on). */
  const reserve = useCallback(() => {
    cancel();
    return token.current;
  }, [cancel]);

  const start = useCallback(
    async ({ events: all, state, invocationId, prompt, rerun }: ReplayRequest, mine: number) => {
      if (mine !== token.current) return;
      const plan = planReplay(all, invocationId, state);
      let target: string | null = null;
      let prompts: AdkPart[][] = [...plan.history, [{ text: prompt }]];
      if (plan.seed && !rerun) {
        try {
          const created = await (repo
            ? createSession(hub, app, userId, undefined, plan.seed, repo)
            : createSession(hub, app, userId, undefined, plan.seed));
          const clean = (created.events?.length ?? 0) >= plan.seed.events.length;
          // Another send or a switch took over while it was being created: the fork is no one's.
          if (mine !== token.current || !clean) {
            void (repo
              ? deleteSession(hub, app, userId, created.id, undefined, repo)
              : deleteSession(hub, app, userId, created.id)
            ).catch(() => {});
          }
          if (mine !== token.current) return;
          if (clean) {
            adopt(created);
            target = created.id;
            prompts = [[{ text: prompt }]];
          }
        } catch (e) {
          if (mine !== token.current) return;
          if (!refused(e)) {
            setNotice({ error: ADK_REPLAY_FAILED.replace('{message}', (e as Error).message) });
            return;
          }
        }
      }
      queue.current = { target, prompts, sent: 0 };
      setTick((n) => n + 1);
    },
    [hub, app, userId, repo, adopt],
  );

  useEffect(() => {
    const q = queue.current;
    if (!q) return;
    if (error || sendFailed) return stop(q, true);
    if (q.target === null && sessionId) q.target = sessionId;
    // Another session or agent is on screen: the queue is not for it.
    if (q.target && sessionId !== q.target) return stop(q, false);
    if (running) return;
    // A run that ended on an approval waits for the person, not for the next prompt.
    if (q.sent > 0 && hasPendingTool(events)) return stop(q, true);
    if (!q.prompts.length) return stop(q, false);
    q.sent += 1;
    void respond(q.prompts.shift()!);
  }, [tick, running, error, sendFailed, sessionId, events, respond]);

  const unsent = notice && 'unsent' in notice ? ADK_REPLAY_UNSENT.replace('{prompts}', notice.unsent.map((p) => `“${p}”`).join(', ')) : null;
  return { reserve, start, cancel, error: notice && 'error' in notice ? notice.error : null, unsent };
}

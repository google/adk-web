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

// "Replay from here": the new chat's starting point. ADK's `POST .../sessions` takes earlier `events` and a
// `state` (the field predates 2.7.1, which began rejecting events that claim to be ADK's own), so a replay copies the
// turns before the step instead of re-running them. What the server would refuse is stripped or, when it cannot be, the
// replay falls back to re-sending the earlier user messages one run at a time.
import type { SessionSeed } from '../../platform/core/runtimeScope.ts';
import type { AdkEvent, AdkPart } from '../../platform/core/adkTypes.ts';

/** `google.adk.utils._function_call_names.CLIENT_FUNCTION_CALL_NAMES`: the calls ADK makes itself for human-in-the-loop flows. */
const RESERVED_FUNCTION_NAMES = new Set(['adk_request_credential', 'adk_request_confirmation', 'adk_request_input']);

const reserved = (e: AdkEvent) =>
  (e.content?.parts ?? []).some((p) => RESERVED_FUNCTION_NAMES.has(p.functionCall?.name ?? '') || RESERVED_FUNCTION_NAMES.has(p.functionResponse?.name ?? ''));

/** State that lives beyond one session (`app:`, `user:`) or one invocation (`temp:`): a seed must not write it. */
const SESSION_STATE_ONLY = (key: string) => !/^(app|user|temp):/.test(key);

/** Where a seeded session keeps the state it was seeded with: on its first copied event (ADK keeps `custom_metadata`), so replaying the fork starts from it. */
const SEED_STATE_KEY = 'acc.seedState';

const seedStateOf = (events: AdkEvent[]): Record<string, unknown> => {
  const kept = events.find((e) => !e.partial)?.customMetadata?.[SEED_STATE_KEY];
  return kept && typeof kept === 'object' && !Array.isArray(kept) ? (kept as Record<string, unknown>) : {};
};

export interface ReplayPlan {
  /** The events before the step's run and the state they left; null when there are none, or the server would refuse them. */
  seed: SessionSeed | null;
  /** The earlier runs' user messages (text and approval answers), oldest first: what a fallback re-sends. */
  history: AdkPart[][];
}

/** The part of the session before the run `invocationId`: its events (partial chunks left out), in order. */
export const eventsBefore = (events: AdkEvent[], invocationId: string | null): AdkEvent[] => {
  const at = invocationId ? events.findIndex((e) => e.invocationId === invocationId) : -1;
  return (at < 0 ? [] : events.slice(0, at)).filter((e) => !e.partial);
};

/** The keys an event at or after the run `invocationId` changed: the seed must not carry what the run itself set. */
const changedFrom = (events: AdkEvent[], invocationId: string | null): Set<string> => {
  const at = invocationId ? events.findIndex((e) => e.invocationId === invocationId) : -1;
  return new Set((at < 0 ? [] : events.slice(at)).flatMap((e) => Object.keys(e.actions?.stateDelta ?? {})));
};

/**
 * The state starts from the session's state now for keys no event from the step on changed, then the state an earlier
 * seed left (`SEED_STATE_KEY` on the first event: a replayed fork's copied events carry no deltas, and a key a later run
 * changed would otherwise be lost), then the fold of the earlier events over both.
 */
export function planReplay(events: AdkEvent[], invocationId: string | null, sessionState: Record<string, unknown> = {}): ReplayPlan {
  const before = eventsBefore(events, invocationId);
  const byRun = new Map<string, AdkPart[]>();
  for (const e of before) {
    if (e.author === 'user' && e.content?.parts?.length) byRun.set(e.invocationId ?? e.id, [...(byRun.get(e.invocationId ?? e.id) ?? []), ...e.content.parts]);
  }
  const history = [...byRun.values()];
  if (before.length === 0 || before.some((e) => e.longRunningToolIds?.length || reserved(e))) return { seed: null, history };
  // ADK compares `actions` with a default instance: state moves into `state`, every other action is dropped.
  const later = changedFrom(events, invocationId);
  const state: Record<string, unknown> = Object.fromEntries(Object.entries(sessionState).filter(([k]) => SESSION_STATE_ONLY(k) && !later.has(k)));
  for (const [k, v] of Object.entries(seedStateOf(before))) if (SESSION_STATE_ONLY(k)) state[k] = v;
  const seeded = before.map(({ actions, turnKey: _turnKey, ...event }) => {
    for (const [k, v] of Object.entries(actions?.stateDelta ?? {})) if (SESSION_STATE_ONLY(k)) state[k] = v;
    return event;
  });
  seeded[0] = { ...seeded[0], customMetadata: { ...seeded[0].customMetadata, [SEED_STATE_KEY]: state } };
  return { seed: { events: seeded, state }, history };
}

/** A tool call with no answer yet: a run that ended on an approval, which a replay must not talk over. */
export function hasPendingTool(events: AdkEvent[]): boolean {
  const parts = events.flatMap((e) => e.content?.parts ?? []);
  const answered = new Set(parts.flatMap((p) => (p.functionResponse?.id ? [p.functionResponse.id] : [])));
  return parts.some((p) => p.functionCall?.id && !answered.has(p.functionCall.id));
}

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

// The activity feed's store. One L2 connection per browser, not per tab (a browser allows about six HTTP/1.1
// connections per origin): the tab holding a Web Lock reads the stream and relays each message over a BroadcastChannel;
// the others listen. When the leader's tab closes the lock passes to a waiting tab, which resumes from the last id.
import { useEffect, useSyncExternalStore } from 'react';
import { DEFAULT_HUB_BASE_URL } from './HttpHubClient.ts';
import {
  ALL_ACTIVITY_AFFECTS,
  applyFeedEvent,
  mergeRows,
  parseFeedEvent,
  type ActivityAffect,
  type ActivityRow,
  type FeedFocus,
  type FeedInvalidation,
  type SseMessage,
} from './activityFeed.ts';
import { startActivityStream, type ActivityStreamOptions, type StreamState } from './activityStream.ts';
import { HUB_HOST_META_NAME, HUB_META_NAME } from './config.ts';

export interface FeedSnapshot {
  /**
   * `connecting` until the stream first opens. `unsupported`: a local hub older than the feed. `none`: no feed at all
   * (fixtures, or a hub that refused the request).
   */
  state: 'connecting' | StreamState;
  /** Newest first. */
  rows: readonly ActivityRow[];
  /** The latest `focus` event, the baseline (`current`) included. Null until one arrives. */
  focus: FeedFocus | null;
  /**
   * Running rows whose clock stopped (id to the time it stopped): the stream dropped, or the hub's offsets restarted,
   * so the row may have ended unseen. A row runs again when the stream is back, or, after a restart, when its start is resent.
   */
  frozen: ReadonlyMap<string, number>;
  /** Latest live `invalidated` event sent by the hub after clearing cached scopes. */
  invalidated?: FeedInvalidation | null;
}

type Relay =
  | { t: 'hello' }
  | { t: 'message'; message: SseMessage }
  | { t: 'state'; state: FeedSnapshot['state'] }
  | { t: 'snapshot'; state: FeedSnapshot['state']; rows: readonly ActivityRow[]; focus: FeedFocus | null; lastId?: string };

interface ChannelLike {
  postMessage(message: Relay): void;
  onmessage: ((event: { data: Relay }) => void) | null;
  close(): void;
}
interface LocksLike {
  request(name: string, options: { signal: AbortSignal }, callback: () => Promise<void>): Promise<unknown>;
}

interface ActivityFeedDeps extends Partial<Pick<ActivityStreamOptions, 'fetchImpl' | 'delay'>> {
  url?: string;
  /** Opens the relay channel each time the feed starts; absent or `null`: no sharing, this tab reads the stream itself. */
  channel?: () => ChannelLike | null;
  locks?: LocksLike | null;
}

export interface ActivityFeed {
  subscribe(listener: () => void): () => void;
  getSnapshot(): FeedSnapshot;
  /** Starts reading (or listening); returns the stop function. */
  start(): () => void;
}

const ACTIVITY_LOCK = 'agents-cli-activity-stream';
const ACTIVITY_CHANNEL = 'agents-cli-activity';

export function createActivityFeed(deps: ActivityFeedDeps = {}): ActivityFeed {
  let snapshot: FeedSnapshot = { state: 'connecting', rows: [], focus: null, frozen: new Map(), invalidated: null };
  let active: (() => void) | null = null;
  let lastId: string | undefined;
  let invalidationSeq = 0;
  let catchUpOnBaseline = false;
  const listeners = new Set<() => void>();
  const set = (next: Partial<FeedSnapshot>): void => {
    snapshot = { ...snapshot, ...next };
    listeners.forEach((l) => l());
  };
  const nextInvalidation = (
    affects: readonly ActivityAffect[],
    agents?: readonly string[],
    catchUp?: true,
  ): FeedInvalidation => {
    invalidationSeq += 1;
    return { seq: invalidationSeq, affects, ...(agents ? { agents } : {}), ...(catchUp ? { catchUp } : {}) };
  };
  const freezeRunning = (): void => {
    const at = Date.now();
    const frozen = new Map(snapshot.frozen);
    for (const r of snapshot.rows) if (r.status === 'running' && !frozen.has(r.id)) frozen.set(r.id, at);
    set({ frozen });
  };
  const ingest = (message: SseMessage): void => {
    if (message.id !== undefined) {
      // Ids only grow, so a lower one means the hub's offsets restarted and it is resending its buffer.
      if (lastId !== undefined && Number(message.id) < Number(lastId)) {
        freezeRunning();
        catchUpOnBaseline = true;
      }
      lastId = message.id;
    }
    const event = parseFeedEvent(message);
    if (!event) return;
    if (event.kind === 'focus') {
      const catchUp = event.current && catchUpOnBaseline;
      if (catchUp) catchUpOnBaseline = false;
      set({
        focus: { repo: event.repo, agent: event.agent, commandPath: event.commandPath, current: event.current },
        ...(catchUp ? { invalidated: nextInvalidation(ALL_ACTIVITY_AFFECTS, undefined, true) } : {}),
      });
      return;
    }
    if (event.kind === 'invalidated') {
      set({ invalidated: nextInvalidation(event.affects, event.agents) });
      return;
    }
    const rows = applyFeedEvent(snapshot.rows, event);
    const id = event.kind === 'start' ? event.row.id : event.id;
    const frozen = snapshot.frozen.has(id) ? new Map([...snapshot.frozen].filter(([k]) => k !== id)) : snapshot.frozen;
    if (rows !== snapshot.rows || frozen !== snapshot.frozen) set({ rows, frozen });
  };
  const setState = (state: FeedSnapshot['state']): void => {
    if (state === snapshot.state) return;
    if (state === 'reconnecting') freezeRunning();
    // After a reconnect the hub does not replay live-only `invalidated` events: catch up every affected key.
    if (state === 'live' && snapshot.state === 'reconnecting') {
      catchUpOnBaseline = false;
      set({ state, frozen: new Map(), invalidated: nextInvalidation(ALL_ACTIVITY_AFFECTS, undefined, true) });
      return;
    }
    set({ state });
  };

  const open = (): (() => void) => {
    const channel = deps.channel?.() ?? null;
    let closed = false;
    let leader = false;
    let stopStream: (() => void) | undefined;
    let release: (() => void) | undefined;
    const lockAbort = new AbortController();
    const post = (relay: Relay): void => {
      if (closed || !channel) return;
      channel.postMessage(relay);
    };
    if (channel)
      channel.onmessage = ({ data }) => {
        if (data.t === 'hello') {
          if (leader) post({ t: 'snapshot', state: snapshot.state, rows: snapshot.rows, focus: snapshot.focus, lastId });
        } else if (leader) return;
        else if (data.t === 'message') ingest(data.message);
        else if (data.t === 'state') setState(data.state);
        else if (data.t === 'snapshot') {
          lastId = data.lastId ?? lastId;
          // A late tab starts from the relayed focus (marked current), so only later events move it.
          const focus = snapshot.focus ?? (data.focus ? { ...data.focus, current: true } : null);
          set({ state: data.state, rows: mergeRows(snapshot.rows, data.rows), focus });
        }
      };
    const lead = (): void => {
      // Taking over from a prior leader may have missed live-only `invalidated` events during handoff.
      if (snapshot.state === 'live' || snapshot.state === 'reconnecting') catchUpOnBaseline = true;
      leader = true;
      stopStream = startActivityStream({
        url: deps.url ?? `${DEFAULT_HUB_BASE_URL}/stream?offset=0`,
        lastId: () => lastId,
        fetchImpl: deps.fetchImpl,
        delay: deps.delay,
        onMessage: (message) => {
          if (closed) return;
          ingest(message);
          post({ t: 'message', message });
        },
        onState: (state) => {
          if (closed) return;
          setState(state);
          post({ t: 'state', state });
        },
      });
    };
    post({ t: 'hello' });
    if (deps.locks) {
      deps.locks
        .request(ACTIVITY_LOCK, { signal: lockAbort.signal }, () => {
          if (closed) return Promise.resolve();
          lead();
          return new Promise<void>((resolve) => {
            release = resolve;
          });
        })
        .catch(() => undefined);
    } else lead();
    return () => {
      closed = true;
      lockAbort.abort();
      release?.();
      stopStream?.();
      if (channel) {
        channel.onmessage = null;
        channel.close();
      }
    };
  };

  return {
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => snapshot,
    // A second start (a remounted host) shares the open one.
    start: () => {
      if (!active) {
        const close = open();
        active = () => {
          active = null;
          close();
        };
      }
      return active;
    },
  };
}

const NO_FEED: FeedSnapshot = { state: 'none', rows: [], focus: null, frozen: new Map() };
const noFeed: ActivityFeed = { subscribe: () => () => undefined, getSnapshot: () => NO_FEED, start: () => () => undefined };

let shared: ActivityFeed | undefined;
let users = 0;
let stop: (() => void) | undefined;

/** Tests swap the feed here; `undefined` goes back to the browser's. */
export function setActivityFeed(feed: ActivityFeed | undefined): void {
  shared = feed;
}

const browserFeed = (): ActivityFeed => {
  // Only a local hub's page streams: the team instance marks its page remote, and fixtures have no hub.
  if (typeof document === 'undefined' || !document.querySelector(`meta[name="${HUB_META_NAME}"]`)) return noFeed;
  if (document.querySelector(`meta[name="${HUB_HOST_META_NAME}"][content="remote"]`)) return noFeed;
  return createActivityFeed({
    channel: () => (typeof BroadcastChannel === 'undefined' ? null : (new BroadcastChannel(ACTIVITY_CHANNEL) as unknown as ChannelLike)),
    locks: typeof navigator !== 'undefined' && 'locks' in navigator ? (navigator.locks as unknown as LocksLike) : null,
  });
};

/** The live feed, shared by every component in this tab; the first one in opens the stream, the last one out closes it. */
export function useActivityFeed(): FeedSnapshot {
  shared ??= browserFeed();
  const feed = shared;
  useEffect(() => {
    if (users++ === 0) stop = feed.start();
    return () => {
      if (--users === 0) {
        stop?.();
        stop = undefined;
      }
    };
  }, [feed]);
  return useSyncExternalStore(feed.subscribe, feed.getSnapshot);
}

/** Passively subscribes to the current activity stream state without starting or stopping the connection. */
export function useActivityFeedState(): FeedSnapshot['state'] {
  shared ??= browserFeed();
  const feed = shared;
  return useSyncExternalStore(feed.subscribe, () => feed.getSnapshot().state);
}

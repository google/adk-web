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

import { describe, expect, it, vi } from 'vitest';
import { createActivityFeed, type ActivityFeed } from '../activityStore.ts';

type Handler = ((e: { data: any }) => void) | null;
// A BroadcastChannel stand-in: every channel of one bus hears the others, not itself.
const bus = () => {
  const chans: Array<{ onmessage: Handler }> = [];
  return () => {
    const me: any = {
      onmessage: null as Handler,
      postMessage: (data: unknown) => chans.filter((c) => c !== me).forEach((c) => c.onmessage?.({ data: structuredClone(data) })),
      close: () => chans.splice(chans.indexOf(me), 1),
    };
    chans.push(me);
    return me;
  };
};
// navigator.locks stand-in: one holder at a time, the next waiter takes over on release.
const lockManager = () => {
  const queue: Array<() => void> = [];
  let held = false;
  const next = () => {
    held = false;
    queue.shift()?.();
  };
  return {
    request: (_n: string, { signal }: { signal: AbortSignal }, cb: () => Promise<void>) =>
      new Promise<void>((resolve) => {
        const go = () => {
          if (signal.aborted) return next();
          held = true;
          void cb().then(() => {
            resolve();
            next();
          });
        };
        signal.addEventListener('abort', () => {
          const i = queue.indexOf(go);
          if (i >= 0) queue.splice(i, 1);
          resolve();
        });
        if (held) queue.push(go);
        else go();
      }),
  };
};

const rec = (id: string, ts: string) =>
  `id: ${ts.length}${id}\nevent: activity\ndata: ${JSON.stringify({ type: 'start', invocation_id: id, ts, command: 'deploy', command_path: 'deploy', repo: '/r', cwd: '.', agent: 'a', extension: null, caller: 'person', pid: 1, agents_cli_version: '2' })}\n\n`;

const enc = new TextEncoder();
function hubFetch(frames: string[]) {
  return vi.fn(async () => {
    let controller!: ReadableStreamDefaultController<Uint8Array>;
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        controller = c;
        frames.forEach((f) => c.enqueue(enc.encode(f)));
      },
    });
    void controller;
    return new Response(stream, { status: 200 });
  }) as unknown as typeof fetch;
}
const tick = () => new Promise((r) => setTimeout(r, 20));

describe('activity feed across tabs', () => {
  it('opens one connection for two tabs and shows the rows in both', async () => {
    const channel = bus();
    const locks = lockManager();
    const fetchImpl = hubFetch([rec('a', '2026-11-17T10:00:00Z')]);
    const mk = (): ActivityFeed => createActivityFeed({ channel, locks, fetchImpl, delay: async () => {} });
    const one = mk();
    const two = mk();
    const stopOne = one.start();
    const stopTwo = two.start();
    await tick();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(one.getSnapshot().rows.map((r) => r.id)).toEqual(['a']);
    expect(two.getSnapshot().rows.map((r) => r.id)).toEqual(['a']);
    expect(two.getSnapshot().state).toBe('live');
    stopOne();
    stopTwo();
  });

  it('a tab that opens later gets the rows from the leader, and takes over when the leader closes', async () => {
    const channel = bus();
    const locks = lockManager();
    const fetchImpl = hubFetch([rec('a', '2026-11-17T10:00:00Z')]);
    const mk = (): ActivityFeed => createActivityFeed({ channel, locks, fetchImpl, delay: async () => {} });
    const leader = mk();
    const stopLeader = leader.start();
    await tick();
    const late = mk();
    const stopLate = late.start();
    await tick();
    expect(late.getSnapshot().rows.map((r) => r.id)).toEqual(['a']);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    stopLeader();
    await tick();
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    const headers = (fetchImpl as any).mock.calls[1][1].headers;
    expect(headers['Last-Event-ID']).toBe(`${'2026-11-17T10:00:00Z'.length}a`);
    stopLate();
  });

  it('reads the stream itself with no locks', async () => {
    const fetchImpl = hubFetch([rec('a', '2026-11-17T10:00:00Z')]);
    const feed = createActivityFeed({ fetchImpl });
    const stop = feed.start();
    await tick();
    expect(feed.getSnapshot().rows).toHaveLength(1);
    stop();
  });

  it('settles on unsupported when the hub has no stream', async () => {
    const fetchImpl = vi.fn(async () => new Response('{}', { status: 404 })) as unknown as typeof fetch;
    const feed = createActivityFeed({ fetchImpl });
    const stop = feed.start();
    await tick();
    expect(feed.getSnapshot()).toMatchObject({ state: 'unsupported', rows: [] });
    stop();
  });
});

const focusFrame = (current: boolean, agent = 'a') =>
  `event: focus\ndata: ${JSON.stringify({ repo: '/r', agent, command_path: 'eval.run', ...(current ? { current: true } : {}) })}\n\n`;

// A stream the test feeds and closes by hand.
function liveFetch() {
  const encoder = new TextEncoder();
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  let calls = 0;
  const fetchImpl = vi.fn(async () => {
    calls++;
    return new Response(new ReadableStream<Uint8Array>({ start: (c) => void (controller = c) }), { status: 200 });
  }) as unknown as typeof fetch;
  return { fetchImpl, push: (t: string) => controller.enqueue(encoder.encode(t)), drop: () => controller.close(), calls: () => calls };
}

describe('activity feed state', () => {
  it('shares a second start() instead of opening another stream', async () => {
    const fetchImpl = hubFetch([]);
    const feed = createActivityFeed({ fetchImpl });
    const stopA = feed.start();
    const stopB = feed.start();
    await tick();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(stopA).toBe(stopB);
    stopA();
    const stopC = feed.start();
    await tick();
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    stopC();
  });

  it('keeps the latest focus, baseline included, and hands it to a late tab', async () => {
    const channel = bus();
    const locks = lockManager();
    const fetchImpl = hubFetch([rec('a', '2026-11-17T10:00:00Z'), focusFrame(true)]);
    const mk = (): ActivityFeed => createActivityFeed({ channel, locks, fetchImpl, delay: async () => {} });
    const leader = mk();
    const stopLeader = leader.start();
    await tick();
    expect(leader.getSnapshot().focus).toEqual({ repo: '/r', agent: 'a', commandPath: 'eval.run', current: true });
    const late = mk();
    const stopLate = late.start();
    await tick();
    expect(late.getSnapshot().focus).toEqual(leader.getSnapshot().focus);
    stopLeader();
    stopLate();
  });

  it('hands a late tab the live focus as its baseline, so only later events move it', async () => {
    const channel = bus();
    const locks = lockManager();
    const fetchImpl = hubFetch([rec('a', '2026-11-17T10:00:00Z'), focusFrame(false, 'b')]);
    const mk = (): ActivityFeed => createActivityFeed({ channel, locks, fetchImpl, delay: async () => {} });
    const leader = mk();
    const stopLeader = leader.start();
    await tick();
    expect(leader.getSnapshot().focus?.current).toBe(false);
    const late = mk();
    const stopLate = late.start();
    await tick();
    expect(late.getSnapshot().focus).toEqual({ repo: '/r', agent: 'b', commandPath: 'eval.run', current: true });
    stopLeader();
    stopLate();
  });

  it('a follower sees live messages and state changes the leader relays', async () => {
    const channel = bus();
    const locks = lockManager();
    const hub = liveFetch();
    const mk = (): ActivityFeed => createActivityFeed({ channel, locks, fetchImpl: hub.fetchImpl, delay: () => new Promise(() => {}) });
    const leader = mk();
    const follower = mk();
    const stopLeader = leader.start();
    const stopFollower = follower.start();
    await tick();
    hub.push(': keepalive\n\n'); // `live` waits for the first chunk
    await tick();
    expect(follower.getSnapshot().state).toBe('live');
    hub.push(rec('a', '2026-11-17T10:00:00Z'));
    hub.push(focusFrame(false, 'b'));
    await tick();
    expect(follower.getSnapshot().rows.map((r) => r.id)).toEqual(['a']);
    expect(follower.getSnapshot().focus).toMatchObject({ agent: 'b', current: false });
    hub.drop();
    await tick();
    expect(leader.getSnapshot().state).toBe('reconnecting');
    expect(follower.getSnapshot().state).toBe('reconnecting');
    stopLeader();
    stopFollower();
  });

  it('stops the clock of running rows while reconnecting, and restarts it when the stream is back', async () => {
    const hub = liveFetch();
    let release!: () => void;
    const feed = createActivityFeed({
      fetchImpl: hub.fetchImpl,
      delay: () => new Promise<void>((r) => void (release = r)),
    });
    const stop = feed.start();
    await tick();
    hub.push(rec('a', '2026-11-17T10:00:00Z'));
    await tick();
    expect(feed.getSnapshot().frozen.size).toBe(0);
    hub.drop();
    await tick();
    expect(feed.getSnapshot().state).toBe('reconnecting');
    expect([...feed.getSnapshot().frozen.keys()]).toEqual(['a']);
    release();
    await tick();
    hub.push(': keepalive\n\n');
    await tick();
    expect(feed.getSnapshot().state).toBe('live');
    expect(feed.getSnapshot().frozen.size).toBe(0);
    stop();
  });

  it('freezes running rows when the hub restarts its offsets, until each start is resent', async () => {
    const hub = liveFetch();
    const feed = createActivityFeed({ fetchImpl: hub.fetchImpl });
    const stop = feed.start();
    await tick();
    hub.push('id: 500\n' + rec('a', '2026-11-17T10:00:00Z').split('\n').slice(1).join('\n'));
    hub.push('id: 600\n' + rec('b', '2026-11-17T10:01:00Z').split('\n').slice(1).join('\n'));
    await tick();
    expect(feed.getSnapshot().frozen.size).toBe(0);
    // Offsets restarted: the buffer comes again from a lower id, and only `b` is in it.
    hub.push('id: 100\n' + rec('b', '2026-11-17T10:01:00Z').split('\n').slice(1).join('\n'));
    await tick();
    expect([...feed.getSnapshot().frozen.keys()]).toEqual(['a']);
    stop();
  });

  it('does not post to a closed BroadcastChannel or open a stream after stop during async lock acquisition', async () => {
    let channelClosed = false;
    let grantLock!: () => void;
    const postMessage = vi.fn(() => {
      if (channelClosed) throw new DOMException('Channel is closed', 'InvalidStateError');
    });
    const fetchImpl = vi.fn(async () => new Response('', { status: 200 })) as unknown as typeof fetch;
    const feed = createActivityFeed({
      channel: () => ({
        onmessage: null,
        postMessage,
        close: () => {
          channelClosed = true;
        },
      }),
      locks: {
        request: (_n, _opts, cb) =>
          new Promise<void>((resolve) => {
            grantLock = () => void cb().then(resolve);
          }),
      },
      fetchImpl,
    });

    const stop = feed.start();
    expect(postMessage).toHaveBeenCalledTimes(1);
    stop();
    expect(channelClosed).toBe(true);
    // StrictMode unmount/remount can resolve a queued lock callback after close().
    grantLock();
    await tick();
    expect(postMessage).toHaveBeenCalledTimes(1);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('ignores stream callbacks and does not post after stop closes the channel', async () => {
    let channelClosed = false;
    let resolveFetch!: (res: Response) => void;
    const postMessage = vi.fn(() => {
      if (channelClosed) throw new DOMException('Channel is closed', 'InvalidStateError');
    });
    const fetchImpl = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        }),
    ) as unknown as typeof fetch;
    const feed = createActivityFeed({
      channel: () => ({
        onmessage: null,
        postMessage,
        close: () => {
          channelClosed = true;
        },
      }),
      fetchImpl,
    });

    const stop = feed.start();
    const stateBeforeStop = feed.getSnapshot().state;
    const postsBeforeStop = postMessage.mock.calls.length;
    stop();
    expect(channelClosed).toBe(true);

    // A stream response arriving right as teardown aborts must neither post nor mutate state.
    const lateFetch = hubFetch([rec('late', '2026-11-17T10:02:00Z')]);
    resolveFetch(await lateFetch(''));
    await tick();
    expect(postMessage).toHaveBeenCalledTimes(postsBeforeStop);
    expect(feed.getSnapshot().state).toBe(stateBeforeStop);
    expect(feed.getSnapshot().rows).toEqual([]);
  });
});

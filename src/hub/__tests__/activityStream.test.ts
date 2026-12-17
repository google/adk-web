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
import { LIVE_GRACE_MS, startActivityStream, type StreamState } from '../activityStream.ts';
import type { SseMessage } from '../activityFeed.ts';

const enc = new TextEncoder();
const body = (...chunks: string[]) =>
  new ReadableStream<Uint8Array>({
    start(c) {
      chunks.forEach((x) => c.enqueue(enc.encode(x)));
      c.close();
    },
  });
const ok = (...chunks: string[]) => new Response(body(...chunks), { status: 200, headers: { 'Content-Type': 'text/event-stream' } });

function run(
  responses: Array<Response | Error>,
  opts: { lastId?: () => string | undefined; now?: () => number; silenceMs?: number; stableMs?: number } = {},
) {
  const delays: number[] = [];
  const seen: SseMessage[] = [];
  const states: StreamState[] = [];
  const calls: Array<{ url: string; headers: Record<string, string> }> = [];
  let stop = () => {};
  const fetchImpl = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(url), headers: init?.headers as Record<string, string> });
    const next = responses.shift();
    if (!next) {
      stop();
      return new Response(null, { status: 503 });
    }
    if (next instanceof Error) throw next;
    return next;
  }) as unknown as typeof fetch;
  const done = new Promise<void>((resolve) => {
    stop = startActivityStream({
      url: '/api/v1/stream?offset=0',
      lastId: opts.lastId,
      now: opts.now,
      silenceMs: opts.silenceMs,
      stableMs: opts.stableMs,
      fetchImpl,
      delay: async (ms) => {
        delays.push(ms);
      },
      onMessage: (m) => seen.push(m),
      onState: (s) => {
        states.push(s);
        if (s === 'none') resolve();
      },
    });
    setTimeout(resolve, 50);
  });
  return { seen, states, calls, delays, done, stop: () => stop() };
}

describe('startActivityStream', () => {
  it('sends no token and reads messages', async () => {
    const r = run([ok('id: 5\nevent: activity\ndata: {}\n\n')]);
    await r.done;
    r.stop();
    expect(r.calls[0]!.headers).not.toHaveProperty('X-ACC-Token');
    expect(r.seen).toEqual([{ id: '5', event: 'activity', data: '{}' }]);
    expect(r.states[0]).toBe('live');
  });
  it('is not live until the first chunk lands', async () => {
    let push!: (t: string) => void;
    const held = new Response(new ReadableStream<Uint8Array>({ start: (c) => void (push = (t) => c.enqueue(enc.encode(t))) }), { status: 200 });
    const states: StreamState[] = [];
    const stop = startActivityStream({
      url: '/s',
      fetchImpl: (async () => held) as unknown as typeof fetch,
      onMessage: () => {},
      onState: (s) => states.push(s),
    });
    await new Promise((r) => setTimeout(r, 50));
    expect(states).toEqual([]);
    push(': keepalive\n\n');
    await new Promise((r) => setTimeout(r, 50));
    expect(states).toEqual(['live']);
    stop();
  });
  it('goes live after the grace when a hub sends nothing after its headers, and never before the headers', async () => {
    let answer!: (r: Response) => void;
    const states: StreamState[] = [];
    const stop = startActivityStream({
      url: '/s',
      fetchImpl: (() => new Promise<Response>((r) => (answer = r))) as unknown as typeof fetch,
      onMessage: () => {},
      onState: (s) => states.push(s),
    });
    await new Promise((r) => setTimeout(r, LIVE_GRACE_MS + 100));
    expect(states).toEqual([]);
    answer(new Response(new ReadableStream<Uint8Array>({ start: () => {} }), { status: 200 }));
    await new Promise((r) => setTimeout(r, LIVE_GRACE_MS + 100));
    expect(states).toEqual(['live']);
    stop();
  });
  it('reconnects with the last id it saw', async () => {
    const r = run([ok('id: 5\nevent: activity\ndata: {}\n\n'), ok('id: 9\nevent: activity\ndata: {}\n\n'), new Error('down')]);
    await r.done;
    r.stop();
    expect(r.calls[0]!.headers['Last-Event-ID']).toBeUndefined();
    expect(r.calls[1]!.headers['Last-Event-ID']).toBe('5');
    expect(r.calls[2]!.headers['Last-Event-ID']).toBe('9');
    expect(r.states).toContain('reconnecting');
  });
  it('resumes from an id another tab saw', async () => {
    const r = run([new Error('x')], { lastId: () => '77' });
    await r.done;
    r.stop();
    expect(r.calls[0]!.headers['Last-Event-ID']).toBe('77');
  });
  it('reports unsupported on 404 and does not retry', async () => {
    const r = run([new Response('{}', { status: 404 })]);
    await r.done;
    expect(r.states).toEqual(['unsupported']);
    expect(r.calls).toHaveLength(1);
  });
  it.each([401, 403])('reports a refused request on %i and does not retry', async (status) => {
    const r = run([new Response('{}', { status }), ok('data: {}\n\n')]);
    await r.done;
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(r.states).toEqual(['none']);
    expect(r.calls).toHaveLength(1);
  });
  it('doubles the wait between failed attempts up to the cap', async () => {
    const r = run(Array.from({ length: 7 }, () => new Error('down')));
    await new Promise((resolve) => setTimeout(resolve, 30));
    r.stop();
    expect(r.delays.slice(0, 6)).toEqual([1000, 2000, 4000, 8000, 15000, 15000]);
  });
  it('keeps growing the wait when streams open and drop at once', async () => {
    const r = run([ok('data: {}\n\n'), ok('data: {}\n\n'), ok('data: {}\n\n'), new Error('x')]);
    await new Promise((resolve) => setTimeout(resolve, 30));
    r.stop();
    expect(r.delays.slice(0, 4)).toEqual([1000, 2000, 4000, 8000]);
  });
  it('starts the wait over after a stream that stayed open long enough', async () => {
    const r = run([ok('data: {}\n\n'), ok('data: {}\n\n'), ok('data: {}\n\n'), new Error('x')], { stableMs: 0 });
    await new Promise((resolve) => setTimeout(resolve, 30));
    r.stop();
    expect(r.delays.slice(0, 3)).toEqual([1000, 1000, 1000]);
  });
  it('reconnects when nothing arrives for the silence window', async () => {
    const silent = new Response(new ReadableStream<Uint8Array>({ start() {} }), { status: 200 });
    const r = run([silent, ok('id: 1\ndata: {}\n\n')], { silenceMs: 30 });
    await new Promise((resolve) => setTimeout(resolve, 150));
    r.stop();
    expect(r.calls.length).toBeGreaterThanOrEqual(2);
    expect(r.states).toContain('reconnecting');
  });
});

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

import { describe, expect, it } from 'vitest';
import {
  applyFeedEvent,
  createSseParser,
  mergeRows,
  parseFeedEvent,
  type ActivityRow,
  type FeedEvent,
  type SseMessage,
} from '../activityFeed.ts';

const collect = (...chunks: string[]): SseMessage[] => {
  const out: SseMessage[] = [];
  const parse = createSseParser((m) => out.push(m));
  chunks.forEach(parse);
  return out;
};

const start = (id: string, ts = '2026-11-17T10:00:00Z', extra: Record<string, unknown> = {}): SseMessage => ({
  event: 'activity',
  data: JSON.stringify({ type: 'start', invocation_id: id, ts, command: 'eval run', command_path: 'eval.run', repo: '/r/a', cwd: '.', agent: 'a', extension: null, caller: 'claude-code', pid: 1, agents_cli_version: '2', ...extra }),
});
const end = (id: string, exit_code = 0, error_class: string | null = null): SseMessage => ({
  event: 'activity',
  data: JSON.stringify({ type: 'end', invocation_id: id, ts: '2026-11-17T10:00:05Z', exit_code, error_class, duration_ms: 5000 }),
});
const apply = (events: SseMessage[]) =>
  events.reduce<readonly ActivityRow[]>((rows, m) => applyFeedEvent(rows, parseFeedEvent(m) as FeedEvent), []);

describe('createSseParser', () => {
  it('reads id, event and data, across chunk boundaries and line endings', () => {
    expect(collect('id: 12\nevent: activity\nda', 'ta: {"a":1}\n', '\n')).toEqual([{ id: '12', event: 'activity', data: '{"a":1}' }]);
    expect(collect('event: ended\r\ndata: x\r\n\r\n')).toEqual([{ event: 'ended', data: 'x' }]);
    expect(collect('data: x\r', '\n\r', '\n')).toEqual([{ event: 'message', data: 'x' }]);
  });
  it('skips comments, keeps multi-line data, and does not carry an id to the next event', () => {
    expect(collect(': keepalive\n\nid: 1\ndata: a\ndata: b\n\nevent: focus\ndata: c\n\n')).toEqual([
      { id: '1', event: 'message', data: 'a\nb' },
      { event: 'focus', data: 'c' },
    ]);
  });
});

describe('parseFeedEvent', () => {
  it('reads start, end, ended and focus', () => {
    expect(parseFeedEvent(start('i1'))).toMatchObject({ kind: 'start', row: { id: 'i1', command: 'eval run', agent: 'a', caller: 'claude-code', status: 'running' } });
    expect(parseFeedEvent(end('i1', 1, 'X/Y'))).toEqual({ kind: 'end', id: 'i1', exitCode: 1, errorClass: 'X/Y', durationMs: 5000 });
    expect(parseFeedEvent({ event: 'ended', data: '{"invocation_id":"i1"}' })).toEqual({ kind: 'ended', id: 'i1' });
    expect(parseFeedEvent({ event: 'focus', data: '{"repo":null,"agent":null,"command_path":null,"current":true}' })).toMatchObject({ kind: 'focus', current: true });
  });
  it('drops malformed records instead of throwing', () => {
    for (const data of ['nope', '[]', '{}', '{"type":"start","invocation_id":"i"}', '{"type":"end","invocation_id":"i","exit_code":"0"}'])
      expect(parseFeedEvent({ event: 'activity', data })).toBeNull();
    expect(parseFeedEvent({ event: 'other', data: '{}' })).toBeNull();
  });
  it('treats non-string fields as absent', () => {
    expect(parseFeedEvent(start('i', undefined, { agent: 5, extension: {}, caller: 7 }))).toMatchObject({ row: { agent: null, extension: null, caller: 'unknown-agent' } });
  });
});

describe('applyFeedEvent', () => {
  it('updates a row in place on its end and orders newest first', () => {
    const rows = apply([start('a', '2026-11-17T10:00:00Z'), start('b', '2026-11-17T10:01:00Z'), end('a', 130)]);
    expect(rows.map((r) => [r.id, r.status])).toEqual([['b', 'running'], ['a', 'cancelled']]);
    expect(rows[1]).toMatchObject({ exitCode: 130, durationMs: 5000 });
  });
  it('dedupes a resent replay by invocation_id', () => {
    const once = [start('a'), end('a', 0)];
    expect(apply([...once, ...once])).toEqual(apply(once));
    expect(apply([start('a'), end('a', 2), start('a')])[0]!.status).toBe('failed');
  });
  it('shows ended without a result, and a real end still wins', () => {
    const ended: SseMessage = { event: 'ended', data: '{"invocation_id":"a"}' };
    expect(apply([start('a'), ended])[0]!.status).toBe('ended');
    expect(apply([start('a'), end('a', 0), ended])[0]!.status).toBe('passed');
    expect(apply([start('a'), ended, end('a', 0)])[0]!.status).toBe('passed');
  });
  it('ignores an end whose start fell out of the buffer', () => {
    expect(apply([end('gone')])).toEqual([]);
  });
});

describe('row cap', () => {
  it('keeps the newest 500 rows', () => {
    const rows = apply(Array.from({ length: 520 }, (_, i) => start(`r${i}`, new Date(Date.UTC(2026, 10, 17, 10, 0, i)).toISOString())));
    expect(rows).toHaveLength(500);
    expect(rows[0]!.id).toBe('r519');
    expect(rows.at(-1)!.id).toBe('r20');
  });
});

describe('mergeRows', () => {
  it('replaces a row that ended without a result by its result row', () => {
    const ended = apply([start('a'), { event: 'ended', data: '{"invocation_id":"a"}' }]);
    const result = apply([start('a'), end('a', 2)]);
    expect(mergeRows(ended, result)[0]!.status).toBe('failed');
    expect(mergeRows(result, ended)[0]!.status).toBe('failed');
  });
  it('adds unknown rows and prefers a row with a result', () => {
    const mine = apply([start('a')]);
    const theirs = apply([start('a'), end('a', 0), start('b', '2026-11-17T11:00:00Z')]);
    expect(mergeRows(mine, theirs).map((r) => [r.id, r.status])).toEqual([['b', 'running'], ['a', 'passed']]);
  });
});

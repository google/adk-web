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
import type { ActivityRow } from '../../../hub/activityFeed.ts';
import { callerName, formatDuration, inScope, rowDurationMs, rowLink, rowResult } from '../activityFormat.ts';

export const row = (over: Partial<ActivityRow> = {}): ActivityRow => ({
  id: 'i', command: 'eval run', commandPath: 'eval.run', repo: '/r/a', agent: 'a', extension: null, caller: 'claude-code',
  startedAt: 1_000_000, status: 'running', exitCode: null, errorClass: null, durationMs: null, ...over,
});

describe('rowResult', () => {
  it('reads exit 0 as passed, 130 as Cancelled, the rest as failed with the class or the code', () => {
    expect(rowResult(row({ status: 'passed', exitCode: 0 }))).toEqual({ label: 'Passed', detail: null });
    expect(rowResult(row({ status: 'cancelled', exitCode: 130 }))).toEqual({ label: 'Canceled', detail: null });
    expect(rowResult(row({ status: 'failed', exitCode: 2, errorClass: 'ClickException/CalledProcessError' }))).toEqual({ label: 'Failed', detail: 'ClickException/CalledProcessError' });
    expect(rowResult(row({ status: 'failed', exitCode: 2 }))).toEqual({ label: 'Failed', detail: 'exit 2' });
    expect(rowResult(row({ status: 'ended' }))).toEqual({ label: 'Ended, no result', detail: null });
  });
});

describe('durations', () => {
  it('runs live while running and is fixed after', () => {
    expect(rowDurationMs(row(), 1_065_000)).toBe(65_000);
    expect(rowDurationMs(row({ status: 'passed', durationMs: 4000 }), 9_999_999)).toBe(4000);
    expect(rowDurationMs(row({ status: 'ended' }), 9_999_999)).toBeNull();
  });
  it('formats', () => {
    expect([5_000, 65_000, 3_725_000, null].map(formatDuration)).toEqual(['5s', '1m 05s', '1h 02m', '-']);
  });
});

describe('callers', () => {
  it('names a person, ACC and an agent', () => {
    expect(['person', 'acc', 'claude-code'].map(callerName)).toEqual(['You', 'Agent Command Center', 'claude-code']);
  });
});

describe('scope and links', () => {
  it('matches by agent and repo', () => {
    expect(inScope(row(), { app: 'a', repo: '/r/a' })).toBe(true);
    expect(inScope(row(), { app: 'a', repo: '/other/a' })).toBe(false);
    expect(inScope(row({ agent: null }), { app: 'a', repo: null })).toBe(false);
    expect(inScope(row(), { app: 'a', repo: null })).toBe(true);
  });
  it('links eval and deploy rows for an agent, and nothing for other commands or agentless rows', () => {
    expect(rowLink(row())?.target).toBe('eval');
    expect(rowLink(row({ commandPath: 'deploy' }))?.target).toBe('deploy');
    expect(rowLink(row({ commandPath: 'eval.harbor.run' }))?.target).toBe('eval');
    expect(rowLink(row({ commandPath: 'run' }))).toBeNull();
    expect(rowLink(row({ commandPath: null }))).toBeNull();
    expect(rowLink(row({ agent: null }))).toBeNull();
  });
});

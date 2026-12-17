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

// The Deployments page's Logs tab, pure: the deep link, a run's window, the filters, and the Cloud Logging URL.
import { describe, expect, it } from 'vitest';
import type { LogEntry } from '../../../platform/core/adkTypes.ts';
import {
  NO_LOGS_FILTER,
  cloudLoggingUrlOf,
  deploymentLogsLinkOf,
  filterLogEntries,
  readDeploymentLink,
  revisionsOf,
  runLogsWindowOf,
} from '../logs/deploymentLogsModel.ts';

const entry = (id: string, over: Partial<LogEntry> = {}): LogEntry => ({ id, timestamp: '2026-11-11T10:00:00.000Z', severity: 'INFO', message: `message ${id}`, log: 'stdout', ...over });

describe('the deep link', () => {
  it('round-trips deployment, Logs, trace, revision and window through `view`, not `tab`', () => {
    const link = deploymentLogsLinkOf({ deployment: 'd1', trace: 's-42', revision: 'rev-2', from: 1000.4, to: 5000 });
    expect(link).toEqual({ deployment: 'd1', view: 'logs', trace: 's-42', revision: 'rev-2', from: '1000', to: '5000' });
    expect(link).not.toHaveProperty('tab');
    expect(readDeploymentLink(new URLSearchParams(link))).toEqual({
      deployment: 'd1',
      tab: 'logs',
      trace: 's-42',
      revision: 'rev-2',
      from: 1000,
      to: 5000,
    });
  });

  it('reads Overview by default, maps legacy view=revisions to Overview, and ignores a bad epoch', () => {
    expect(readDeploymentLink(new URLSearchParams('deployment=d1&from=soon'))).toEqual({
      deployment: 'd1',
      tab: 'overview',
      trace: null,
      revision: null,
      from: null,
      to: null,
    });
    expect(readDeploymentLink(new URLSearchParams(''))).toMatchObject({ deployment: null, tab: 'overview' });
    expect(readDeploymentLink(new URLSearchParams('deployment=d1&view=revisions')).tab).toBe('overview');
    expect(readDeploymentLink(new URLSearchParams('deployment=d1&view=bogus')).tab).toBe('overview');
  });

  it('gives a run 30 seconds either side', () => {
    expect(runLogsWindowOf(100, 2500)).toEqual({ from: 70_000, to: 132_500 });
  });
});

describe('the filters', () => {
  const entries = [
    entry('a', { severity: 'DEBUG', revision: 'r2' }),
    entry('b', { severity: 'WARNING', revision: 'r2', labels: { 'adk.session_id': 'sess-9' } }),
    entry('c', { severity: 'ERROR', revision: 'r1', timestamp: '2026-11-11T10:05:00.000Z', payload: { stack_trace: 'Timeout in lookup_invoice' } }),
    entry('d', { severity: 'INFO', revision: 'r1', httpRequest: { method: 'POST', path: '/run_sse', status: 200 } }),
  ];
  const ids = (f: Partial<typeof NO_LOGS_FILTER>) => filterLogEntries(entries, { ...NO_LOGS_FILTER, ...f }).map((e) => e.id);

  it('keeps everything with no filter', () => expect(ids({})).toEqual(['a', 'b', 'c', 'd']));
  it('keeps a severity and worse', () => {
    expect(ids({ severity: 'WARNING' })).toEqual(['b', 'c']);
    expect(ids({ severity: 'INFO' })).toEqual(['b', 'c', 'd']);
  });
  it('keeps one revision', () => expect(ids({ revision: 'r1' })).toEqual(['c', 'd']));
  it('finds words in the payload and request method, path, and status, any case', () => {
    expect(ids({ text: 'LOOKUP_invoice' })).toEqual(['c']);
    expect(ids({ text: '/run_sse' })).toEqual(['d']);
    expect(ids({ text: 'post' })).toEqual(['d']);
    expect(ids({ text: '200' })).toEqual(['d']);
  });
  it('keeps entries that mention a trace or session id, labels included', () => expect(ids({ trace: 'sess-9' })).toEqual(['b']));
  it('ends at a linked window’s upper end', () => expect(ids({ to: Date.parse('2026-11-11T10:01:00.000Z') })).toEqual(['a', 'b', 'd']));
  it('lists the revisions the entries name, first seen first', () => expect(revisionsOf(entries)).toEqual(['r2', 'r1']));
});

describe('the Cloud Logging link', () => {
  it('uses the server’s link, else builds one from its filter', () => {
    expect(cloudLoggingUrlOf({ consoleUrl: 'https://x', filter: 'f' })).toBe('https://x');
    expect(cloudLoggingUrlOf({ consoleUrl: '', filter: 'severity>=ERROR' }, 'p1')).toBe('https://console.cloud.google.com/logs/query;query=severity%3E%3DERROR?project=p1');
    expect(cloudLoggingUrlOf({ consoleUrl: '', filter: '' })).toBeNull();
    expect(cloudLoggingUrlOf(undefined)).toBeNull();
  });
});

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
import type { JobEvent } from '../../../../hub/index.ts';
import { IDLE_JOB, reduceJobEvent, stagesOf, type JobView } from '../actionJob.ts';

const ev = (type: string, fields: Record<string, unknown> = {}, offset = 0): JobEvent => ({ offset, type, ...fields });
const fold = (events: JobEvent[]): JobView => events.reduce(reduceJobEvent, { ...IDLE_JOB, status: 'running' });

describe('reduceJobEvent ([extension job dialog])', () => {
  it('folds steps by stage and keeps the human lines', () => {
    const view = fold([
      ev('step', { id: 'target', title: 'Find the agent', phase: 'Check', state: 'running' }),
      ev('progress', { message: 'Agent: https://a.run.app' }),
      ev('step', { id: 'target', title: 'Find the agent', phase: 'Check', state: 'done' }),
      ev('step', { id: 'slack_auth', title: 'Authorize', phase: 'Connect', state: 'running' }),
    ]);
    expect(stagesOf(view.steps)).toEqual([
      { phase: 'Check', state: 'done' },
      { phase: 'Connect', state: 'running' },
    ]);
    expect(view.progress).toEqual(['Agent: https://a.run.app']);
  });

  it('seeds planned stages from plan events and preserves step order', () => {
    const view = fold([
      ev('plan', { phases: ['Connect', 'Deploy', 'Finish', 'Connect'] }),
      ev('step', { id: 'creds', title: 'Connect Slack', phase: 'Connect', state: 'done' }),
      ev('step', { id: 'deploy', title: 'Deploy gateway', phase: 'Deploy', state: 'running' }),
    ]);
    expect(view.phases).toEqual(['Connect', 'Deploy', 'Finish']);
    expect(stagesOf(view.steps, view.phases)).toEqual([
      { phase: 'Connect', state: 'done' },
      { phase: 'Deploy', state: 'running' },
      { phase: 'Finish', state: 'pending' },
    ]);
  });

  it('waits on a handoff with its fields and safe https guides', () => {
    const view = fold([
      ev('handoff', {
        action: 'slack_config_tokens',
        title: 'Connect Slack',
        message: 'Paste both tokens.',
        url: 'http://127.0.0.1:5000/x',
        guides: [
          {
            title: 'Open App Configuration Tokens',
            detail: 'Scroll to Your App Configuration Tokens.',
            url: 'https://api.slack.com/apps',
            link_label: 'Open api.slack.com/apps',
          },
          {
            title: 'Unsafe link step',
            url: 'javascript:alert(1)',
            link_label: 'Ignored',
          },
          { detail: 'Missing title ignored' },
        ],
        fields: [
          { name: 'access', label: 'Access token', secret: true },
          {
            name: 'phone_number_id',
            label: 'Phone number',
            choices: [
              { value: '100', label: '+1 415-555-0199', detail: 'Production' },
              { value: '', label: 'Skip' },
            ],
          },
          { name: 'bad' },
        ],
      }),
      ev('result', { ok: false, data: { status: 'needs_action' } }),
      ev('job_end', { state: 'failed', exit_code: 10 }),
    ]);
    expect(view.status).toBe('waiting');
    expect(view.handoff?.url).toBeUndefined();
    expect(view.handoff?.guides).toEqual([
      {
        title: 'Open App Configuration Tokens',
        detail: 'Scroll to Your App Configuration Tokens.',
        url: 'https://api.slack.com/apps',
        linkLabel: 'Open api.slack.com/apps',
      },
      { title: 'Unsafe link step' },
    ]);
    expect(view.handoff?.fields).toEqual([
      { name: 'access', label: 'Access token', secret: true },
      {
        name: 'phone_number_id',
        label: 'Phone number',
        secret: false,
        choices: [{ value: '100', label: '+1 415-555-0199', detail: 'Production' }],
      },
    ]);
  });

  it('finishes on an ok result and fails with the error a result names', () => {
    expect(fold([ev('result', { ok: true, data: { status: 'ok' } }), ev('job_end', { state: 'succeeded' })]).status).toBe('succeeded');
    const failed = fold([ev('result', { ok: false, data: { status: 'failed', error: { message: 'Deploy the agent first.' } } })]);
    expect(failed).toMatchObject({ status: 'failed', error: 'Deploy the agent first.' });
  });

  it('ignores lines it does not know, such as stderr text', () => {
    const before = fold([]);
    expect(reduceJobEvent(before, ev('stderr', { text: 'warning' }))).toBe(before);
  });

  it('says a cancelled run stopped', () => {
    expect(fold([ev('job_end', { state: 'cancelled' })]).status).toBe('cancelled');
  });
});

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

import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ADK_DEPLOY_DIALOG_RECORD_MISSING } from '../../../copy.ts';
import type { HubClient, JobEvent } from '../../../hub/index.ts';
import { resetDeployJobsForTests, startDeployJob, useDeployJob } from '../deployJobStore.ts';

function fakeClient(events: Omit<JobEvent, 'offset'>[]): HubClient {
  return {
    startDeploy: vi.fn(async () => ({ job_id: 'deploy-test-1' })),
    streamJobEvents: async function* () {
      for (let i = 0; i < events.length; i += 1) yield { offset: i, ...events[i] } as JobEvent;
    },
  } as unknown as HubClient;
}

describe('deployJobStore write_record warning surfacing (#2544)', () => {
  afterEach(() => {
    resetDeployJobsForTests();
  });

  it('captures a write_record warning when deploy succeeds without writing the catalog record', async () => {
    const warnMsg = 'Deployed, but did not write the catalog record to project p: Cloud Resource Manager API is disabled.';
    await startDeployJob({
      client: fakeClient([
        { type: 'progress', step: 'deploy', message: 'Deploying' },
        { type: 'progress', step: 'write_record', message: 'Writing the catalog record' },
        { type: 'log', level: 'warning', message: warnMsg },
        { type: 'result', data: { status: 'deployed', record: null, console_url: 'https://console.cloud.google.com/x' } },
        { type: 'job_end', state: 'succeeded', exit_code: 0 },
      ]),
      app: 'my_simple_agent',
      target: 'agent_runtime',
      options: { project: 'p', region: 'us-east1' },
    });

    const { result } = renderHook(() => useDeployJob('my_simple_agent'));
    expect(result.current?.phase).toBe('succeeded');
    expect(result.current?.warning).toBe(warnMsg);
  });

  it('falls back to ADK_DEPLOY_DIALOG_RECORD_MISSING when record is null without a warning log', async () => {
    await startDeployJob({
      client: fakeClient([
        { type: 'result', data: { status: 'deployed', record: null } },
        { type: 'job_end', state: 'succeeded', exit_code: 0 },
      ]),
      app: 'my_simple_agent',
      target: 'agent_runtime',
      options: { project: 'p', region: 'us-east1' },
    });

    const { result } = renderHook(() => useDeployJob('my_simple_agent'));
    expect(result.current?.phase).toBe('succeeded');
    expect(result.current?.warning).toBe(ADK_DEPLOY_DIALOG_RECORD_MISSING);
  });

  it('leaves warning null on a normal deploy with a catalog record', async () => {
    await startDeployJob({
      client: fakeClient([
        { type: 'progress', step: 'deploy', message: 'Deploying' },
        { type: 'log', level: 'warning', message: 'Could not read pyproject.toml' },
        { type: 'result', data: { status: 'deployed', record: 'gs://p-agents-cli/registry/my_simple_agent~dev.json' } },
        { type: 'job_end', state: 'succeeded', exit_code: 0 },
      ]),
      app: 'my_simple_agent',
      target: 'agent_runtime',
      options: { project: 'p', region: 'us-east1' },
    });

    const { result } = renderHook(() => useDeployJob('my_simple_agent'));
    expect(result.current?.phase).toBe('succeeded');
    expect(result.current?.warning).toBeNull();
  });
});

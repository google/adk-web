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
import { getCloudStatus, selectProjects } from '../../cloud/cloudStatus.ts';
import { createFakeHubClient } from '../../../hub/testing/index.ts';
import { createFixtureHubClient } from '../../../hub/fixtureSeed.ts';
import type { HubSession } from '../../../hub/index.ts';

describe('getCloudStatus', () => {
  it('shares one session read between concurrent calls and reads again once it settles', async () => {
    const session = await createFixtureHubClient().getSession();
    const getSession = vi.fn(async (): Promise<HubSession> => session);
    const client = createFakeHubClient({ getSession });

    await Promise.all([getCloudStatus(client), getCloudStatus(client), getCloudStatus(client)]);
    expect(getSession).toHaveBeenCalledTimes(1);

    await getCloudStatus(client);
    expect(getSession).toHaveBeenCalledTimes(2);
  });

  it('isolates cloud selection per HubClient instance with no shared module global', async () => {
    const base = await createFixtureHubClient().getSession();
    const session: HubSession = { ...base, signed_in: true, catalog_projects: ['default-proj'] };
    const clientA = createFakeHubClient({ getSession: async () => session });
    const clientB = createFakeHubClient({ getSession: async () => session });

    await selectProjects(clientA, ['proj-a'], { region: 'europe-west1' });
    const statusA = await getCloudStatus(clientA);
    expect(statusA.project).toBe('proj-a');
    expect(statusA.projects).toEqual(['proj-a']);
    expect(statusA.region).toBe('europe-west1');
    expect(statusA.recentProjects).toEqual(['default-proj']);
    expect((await getCloudStatus(clientB)).project).toBe('default-proj');

    await selectProjects(clientA, []);
    expect((await getCloudStatus(clientA)).connected).toBe(false);
    expect((await getCloudStatus(clientB)).connected).toBe(true);
  });
});

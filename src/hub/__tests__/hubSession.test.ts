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

import { QueryClient } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearHubSessionCache, fixtureSession, hubSessionQuery, readHubSession, setHubQueryClient } from '../index.ts';
import { createFakeHubClient } from '../testing/index.ts';
import { currentHubSession } from '../../platform/cloud/cloudStatus.ts';
import { refreshAccModeSession, resetAccModeForTests } from '../../platform/shared/mode.ts';

afterEach(() => {
  resetAccModeForTests();
  clearHubSessionCache();
  setHubQueryClient(null);
});

describe('readHubSession deduplication', () => {
  it('shares one GET /api/v1/session fetch across concurrent and sequential readers in the registered QueryClient until invalidated', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    setHubQueryClient(qc);
    const base = await fixtureSession();
    const getSession = vi.fn(async () => ({ ...base, email: 'builder@example.com' }));
    const client = createFakeHubClient({ getSession });

    const [a, b, c] = await Promise.all([
      readHubSession(client),
      currentHubSession(client),
      refreshAccModeSession(client),
    ]);
    expect(a.email).toBe('builder@example.com');
    expect(b.email).toBe('builder@example.com');
    expect(c?.email).toBe('builder@example.com');
    expect(getSession).toHaveBeenCalledTimes(1);

    // A later read within staleTime reuses the same cached entry.
    const d = await readHubSession(client);
    expect(d.email).toBe('builder@example.com');
    expect(hubSessionQuery(client).queryKey[0]).toBe('hub');
    expect(hubSessionQuery(client).queryKey[1]).toBe('session');
    expect(getSession).toHaveBeenCalledTimes(1);

    // Clearing the cache forces a fresh fetch on the next read.
    clearHubSessionCache();
    await readHubSession(client);
    expect(getSession).toHaveBeenCalledTimes(2);
  });
});

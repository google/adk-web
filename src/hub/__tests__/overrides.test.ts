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
import { createFixtureHubClient, withHubOverrides } from '../index.ts';

describe('withHubOverrides', () => {
  it('answers overridden methods and delegates every other one, bound to the base client', async () => {
    const base = createFixtureHubClient();
    const listApps = vi.fn(async () => ['other']);
    const client = withHubOverrides(base, { listApps });

    expect(await client.listApps('a')).toEqual(['other']);
    expect(listApps).toHaveBeenCalledWith('a');
    expect((await client.getInfo()).schema).toBe('hub-info/v1');
    expect((await client.getSession()).schema).toBe('hub-session/v1');
    expect(client.transport).toBe('fixture');
  });

  it("routes a base method's calls on `this` through the overrides", async () => {
    const request = vi.fn(async () => ['from-override']);
    const base = createFixtureHubClient();
    const client = withHubOverrides(base, {
      runtime: (target) => ({ ...base.runtime(target), request }) as ReturnType<typeof base.runtime>,
    });

    expect(await client.listApps('a')).toEqual(['from-override']);
    expect(request).toHaveBeenCalledWith('/list-apps', expect.anything());
  });
});

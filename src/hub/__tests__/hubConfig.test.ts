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

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHubClient } from '../config.ts';
import { createFixtureHubClient } from '../fixtureSeed.ts';
import { HttpHubClient } from '../HttpHubClient.ts';
import { lazyHubClient } from '../lazyHubClient.ts';
import { withHubOverrides } from '../overrides.ts';
import type { LiveSocket } from '../types.ts';

describe('createHubClient and the __ACC_DEMO__ build flag', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('answers from the fixtures, loaded on first call, in a demo build', async () => {
    const hub = createHubClient({ transport: 'fixture', baseUrl: '/api/v1' });
    expect(hub.transport).toBe('fixture');
    expect(hub).not.toBeInstanceOf(HttpHubClient);
    const fixtures = createFixtureHubClient();
    expect(await hub.listAgents()).toEqual(await fixtures.listAgents());
    expect(await hub.runtime('support_agent').request('/list-apps')).toEqual(
      await fixtures.runtime('support_agent').request('/list-apps'),
    );
    const events = [];
    for await (const event of hub.runSse('support_agent', 'support_agent', { userId: 'u', sessionId: 's', newMessage: { role: 'user', parts: [{ text: 'hi' }] } })) {
      events.push(event);
    }
    expect(events.length).toBeGreaterThan(0);
  });

  it('lets a withHubOverrides wrapper override what fixture methods call, as an OfflineHubClient does', async () => {
    const hub = createHubClient({ transport: 'fixture', baseUrl: '/api/v1' });
    // A spy on a real runtime's `request`: a plain mock cannot have its generic type.
    const runtime = hub.runtime('support_agent');
    const request = vi.spyOn(runtime, 'request').mockResolvedValue(['from_override']);
    const wrapped = withHubOverrides(hub, { runtime: () => runtime });
    expect(await wrapped.listApps('support_agent')).toEqual(['from_override']);
    expect(request).toHaveBeenCalled();
  });

  it('always uses HTTP in a hub build, whatever the config asks for', () => {
    vi.stubGlobal('__ACC_DEMO__', false);
    expect(createHubClient({ transport: 'fixture', baseUrl: '/api/v1' })).toBeInstanceOf(HttpHubClient);
  });

  it('keeps synchronous methods synchronous before the lazy offline client finishes loading', () => {
    const hub = createHubClient({ transport: 'fixture', baseUrl: '/api/v1' });
    expect(hub.openLive).toBeUndefined();
    expect(hub.canSaveEvalExperiment?.('support_agent')).toBe(false);
  });

  it('in hybrid scenario mode, forwards openLive and canSaveEvalExperiment synchronously to base before load and preserves overrides', async () => {
    const fakeSocket = { close: vi.fn(), send: vi.fn() } as unknown as LiveSocket;
    const openLive = vi.fn(() => fakeSocket);
    const canSaveEvalExperiment = vi.fn((agent: string) => agent === 'real_agent');
    const base = withHubOverrides(createFixtureHubClient(), {
      transport: 'http',
      openLive,
      canSaveEvalExperiment,
    });
    let resolveLoad!: (client: ReturnType<typeof createFixtureHubClient>) => void;
    const lazy = lazyHubClient({
      transport: base.transport,
      base,
      load: () => new Promise((resolve) => (resolveLoad = resolve)),
    });

    // Before dynamic import settles: synchronous methods stay synchronous and delegate to base.
    expect(lazy.transport).toBe('http');
    expect(lazy.openLive?.('real_agent', { app_name: 'real_agent', user_id: 'u', session_id: 's', modalities: ['AUDIO'] })).toBe(fakeSocket);
    expect(openLive).toHaveBeenCalledOnce();
    expect(lazy.canSaveEvalExperiment?.('real_agent')).toBe(true);
    expect(lazy.canSaveEvalExperiment?.('other_agent')).toBe(false);

    // Overrides via withHubOverrides apply across lazy load.
    const runtime = base.runtime('support_agent');
    const request = vi.spyOn(runtime, 'request').mockResolvedValue(['from_hybrid_override']);
    const wrapped = withHubOverrides(lazy, { runtime: () => runtime });
    const pendingApps = wrapped.listApps('support_agent');
    resolveLoad(createFixtureHubClient());
    expect(await pendingApps).toEqual(['from_hybrid_override']);
    expect(request).toHaveBeenCalled();
  });
});

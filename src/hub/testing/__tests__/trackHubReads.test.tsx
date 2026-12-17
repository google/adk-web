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

// `trackHubReads`: a test waits for the hub to have nothing left to answer, then asserts once.
import React, { useEffect, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider, useQueries } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { HubClient } from '../../HubClient.ts';
import { createFakeHubClient } from '../createFakeHubClient.ts';
import { trackHubReads } from '../trackHubReads.ts';

/** Reads the session, and only once it has rendered that, the agents list: two reads, the second asked by a render. */
const Chain: React.FC<{ hub: HubClient }> = ({ hub }) => {
  const [email, setEmail] = useState<string | null>(null);
  const [count, setCount] = useState<number | null>(null);
  useEffect(() => {
    void hub.getSession().then(
      (s) => setEmail(s.email ?? ''),
      () => setEmail('unread'),
    );
  }, [hub]);
  useEffect(() => {
    if (email === null) return;
    void hub.listAgents().then((list) => setCount(list.rows.length));
  }, [hub, email]);
  return <output data-testid="out">{`${email ?? '...'} ${count ?? '...'}`}</output>;
};

afterEach(cleanup);

describe('trackHubReads', () => {
  it('settles after a read that a render asked for, so one assertion follows with no polling', async () => {
    const listAgents = vi.fn(async () => {
      // An answer that takes a turn of the event loop, as a real read does.
      await new Promise((resolve) => setTimeout(resolve, 5));
      return { schema: 'agents-list/v1' as const, rows: [] };
    });
    const hub = trackHubReads(createFakeHubClient({ getSession: async () => ({ ...(await createFakeHubClient().getSession()), email: 'a@example.com' }), listAgents }));
    render(<Chain hub={hub.client} />);
    expect(screen.getByTestId('out').textContent).toBe('... ...');

    await hub.settled();
    expect(screen.getByTestId('out').textContent).toBe('a@example.com 0');
    expect(listAgents).toHaveBeenCalledTimes(1);
  });

  it('settles when a read fails', async () => {
    const hub = trackHubReads(createFakeHubClient({ getSession: async () => Promise.reject(new Error('down')) }));
    render(<Chain hub={hub.client} />);

    await hub.settled();
    expect(screen.getByTestId('out').textContent).toMatch(/^unread \d+$/);
  });

  it('hands every call to the wrapped client and returns what it returns', async () => {
    const base = createFakeHubClient({ transport: 'http' });
    const hub = trackHubReads(base);
    expect(hub.client.transport).toBe('http');
    await expect(hub.client.getSession()).resolves.toEqual(await base.getSession());
    await hub.settled();
  });

  it('waits for React Query notifyManager timers after async wrappers around the client', async () => {
    const fallback = createFakeHubClient();
    const base = createFakeHubClient({
      listAgentPanels: vi.fn(async (agent: string) => {
        await new Promise((resolve) => setTimeout(resolve, 2));
        return {
          ...(await fallback.listAgentPanels(agent)),
          panels: [{ extension: 'ext', id: 'usage', title: 'usage', placement: { mode: 'builder' as const } }],
        };
      }),
    });
    const hub = trackHubReads(base);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    const WrappedQuery: React.FC = () => {
      const [ns, setNs] = useState('initial');
      const targets = ns === 'initial' ? [] : [ns];
      const results = useQueries({
        queries: targets.map((target) => ({
          queryKey: ['panels', target],
          queryFn: async () => {
            const firstHop = await hub.client.listAgentPanels(target);
            return await Promise.resolve(firstHop.panels.length);
          },
        })),
      });
      const pending = results.some((r) => r.isPending);
      const count = results[0]?.data ?? 0;
      return (
        <div>
          <button type="button" data-testid="go" onClick={() => setNs('fleet-ns')} />
          <output data-testid="state">{ns === 'initial' ? 'idle' : pending ? 'pending' : `ready:${count}`}</output>
        </div>
      );
    };

    render(
      <QueryClientProvider client={qc}>
        <WrappedQuery />
      </QueryClientProvider>,
    );
    await hub.settled();
    expect(screen.getByTestId('state').textContent).toBe('idle');

    fireEvent.click(screen.getByTestId('go'));
    await hub.settled();
    expect(screen.getByTestId('state').textContent).toBe('ready:1');
  });
});

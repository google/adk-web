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

// URL map edge cases: the Extensions deep link keeps its drawer (an extension's own link is its details page), a row link to a retired page lands where that page went,
// Cmd+K links are encoded once, and leaving an agent on an extension's hook page opens the extension's entry.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, renderHook, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('../../../features/extensions/ExtensionsDrawer.tsx', () => ({ ExtensionsDrawer: () => null }));
vi.mock('../../../features/home/HomeView.tsx', () => ({ HomeView: () => <div data-testid="home" /> }));
vi.mock('../../../features/extensions/ExtensionsHubView.tsx', () => ({ ExtensionsPage: () => <div data-testid="hub" /> }));

const { AppRoutes } = await import('../../../app/Routes.tsx');
const { ExtensionsHost } = await import('../../../features/extensions/ExtensionsHost.tsx');
const { getAccExtensionsDrawerState, resetAccExtensionsDrawerStore } = await import('../../extensions/drawerStore.ts');
const { useAskHref } = await import('../../../features/ask/useAskGo.ts');
const { deployTargetOf, useAppNavigate } = await import('../state.ts');
const { usePanelRowLinkOpener } = await import('../../extensions/agentPanelsSource.ts');
const { useScopePick } = await import('../../navigation/scope.ts');

const Where: React.FC = () => {
  const l = useLocation();
  return <output data-testid="where">{l.pathname + l.search}</output>;
};
const wrapper =
  (entry: string): React.FC<{ children: React.ReactNode }> =>
  ({ children }) => (
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[entry]}>
        {children}
        <Where />
      </MemoryRouter>
    </QueryClientProvider>
  );

afterEach(() => {
  cleanup();
  resetAccExtensionsDrawerStore();
});

describe('/extensions deep links', () => {
  it('/extensions opens the drawer and keeps it open at the landing', async () => {
    const Wrap = wrapper('/extensions');
    render(
      <Wrap>
        <ExtensionsHost />
        <Routes>
          <Route path="/*" element={<AppRoutes />} />
        </Routes>
      </Wrap>,
    );
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/'));
    await act(async () => {});
    expect(getAccExtensionsDrawerState().open).toBe(true);
  });

  it('/extensions/<id> is that extension\'s details page, with the drawer closed (`[extension details]`)', async () => {
    const Wrap = wrapper('/extensions/example-ext');
    render(
      <Wrap>
        <ExtensionsHost />
        <Routes>
          <Route path="/*" element={<AppRoutes />} />
        </Routes>
      </Wrap>,
    );
    await act(async () => {});
    expect(screen.getByTestId('where').textContent).toBe('/extensions/example-ext');
    expect(getAccExtensionsDrawerState().open).toBe(false);
  });

  it('/extensions?ext=<id> redirects to /extensions/<id> without opening the drawer', async () => {
    const Wrap = wrapper('/extensions?ext=example-ext&tab=agents');
    render(
      <Wrap>
        <ExtensionsHost />
        <Routes>
          <Route path="/*" element={<AppRoutes />} />
        </Routes>
      </Wrap>,
    );
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/extensions/example-ext'));
    await act(async () => {});
    expect(getAccExtensionsDrawerState().open).toBe(false);
  });

  it('navigating from /extensions/<id> to /extensions opens the drawer and keeps it open after landing redirect', async () => {
    const GoExtensions: React.FC = () => {
      const navigate = useAppNavigate();
      return <button onClick={() => navigate('/extensions')}>go-extensions</button>;
    };
    const Wrap = wrapper('/extensions/example-ext');
    render(
      <Wrap>
        <ExtensionsHost />
        <GoExtensions />
        <Routes>
          <Route path="/*" element={<AppRoutes />} />
        </Routes>
      </Wrap>,
    );
    await act(async () => {});
    expect(screen.getByTestId('where').textContent).toBe('/extensions/example-ext');
    expect(getAccExtensionsDrawerState().open).toBe(false);

    act(() => {
      screen.getByRole('button', { name: 'go-extensions' }).click();
    });
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/'));
    await act(async () => {});
    expect(getAccExtensionsDrawerState().open).toBe(true);
  });
});

describe('a table row link to a retired page', () => {
  const open = (page: 'sessions' | 'logs' | 'traces') => {
    const { result } = renderHook(() => usePanelRowLinkOpener({ fleet: 'f', target: 't' }), { wrapper: wrapper('/') });
    act(() => result.current!({ agent: 'ivy', page }, 'fleetx'));
    return screen.getByTestId('where').textContent;
  };
  it('sends sessions to Traces and logs to the deployments logs view', () => {
    expect(open('sessions')).toBe('/agents/ivy/traces?fleet=f&target=t');
    cleanup();
    expect(open('logs')).toBe('/agents/ivy/deployments?fleet=f&target=t&view=logs');
  });
});

describe('a table row link to a panel of the same extension', () => {
  const open = (link: { agent: string; panel: string; item?: string }, extension = 'fleetx') => {
    const { result } = renderHook(() => usePanelRowLinkOpener({ fleet: 'f', target: 't' }), { wrapper: wrapper('/') });
    act(() => result.current!(link, extension));
    return screen.getByTestId('where').textContent;
  };
  it("opens the panel on the row's own fleet, with the item when the link names one, and falls back to Overview when extension is empty", () => {
    expect(open({ agent: 'ivy', panel: 'insights', item: 'ins-1' })).toBe('/agents/ivy/ext/fleetx/insights?fleet=f&target=t&item=ins-1');
    cleanup();
    expect(open({ agent: 'ivy', panel: 'insights' })).toBe('/agents/ivy/ext/fleetx/insights?fleet=f&target=t');
    cleanup();
    expect(open({ agent: 'ivy', panel: 'insights', item: 'ins-1' }, '')).toBe('/agents/ivy?fleet=f&target=t');
  });
});

describe('Cmd+K links', () => {
  it('are encoded once, a value with a colon and a space included', () => {
    const path = deployTargetOf('/traces', new URLSearchParams(), { app: 'ivy', ask: 'outcome:failed time:24h' });
    const { result } = renderHook(() => useAskHref());
    expect(path).toBe('/agents/ivy/traces?ask=outcome%3Afailed+time%3A24h');
    expect(result.current(path)).toBe(`${window.location.origin}${window.location.pathname}#${path}`);
  });
});

describe('leaving an agent on an extension page', () => {
  const Pick: React.FC = () => {
    const { pickAgent } = useScopePick();
    const navigate = useAppNavigate();
    void navigate;
    return <button onClick={() => pickAgent('')}>clear</button>;
  };
  it('opens the extension entry when the page is a hook panel, not a manifest tab', () => {
    const Wrap = wrapper('/agents/ivy/ext/substrate/budget');
    render(
      <Wrap>
        <Pick />
      </Wrap>,
    );
    act(() => screen.getByRole('button', { name: 'clear' }).click());
    expect(screen.getByTestId('where').textContent).toBe('/entry/substrate/builder');
  });
});

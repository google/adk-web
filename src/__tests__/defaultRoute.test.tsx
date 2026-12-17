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

// The app's top routes: `/open` is a whole page with no shell, `/tune/*` mounts its pages in dev only, and every other URL,
// an unknown one or an old `#/ge-web/dev-tools/adk/home` included, opens Home.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const page = (name: string) => () => <div data-testid="page">{name}</div>;
vi.mock('../app/Shell.tsx', () => ({ Shell: ({ children }: { children: React.ReactNode }) => <div data-testid="shell">{children}</div> }));
vi.mock('../features/action-tab/ActionTabPage.tsx', () => ({ ActionTabPage: page('open') }));
vi.mock('../features/home/HomeView.tsx', () => ({ HomeView: page('home') }));
vi.mock('../platform/optionalModules.ts', () => ({
  OPTIONAL_ARCHETYPES: [],
  OPTIONAL_INTERNAL_GEAR: [],
  OPTIONAL_TUNE_PAGES: {
    iconEffects: page('tune-icon-effects'),
    iconSelected: page('tune-icon-selected'),
    scenes: page('tune-scenes'),
  },
}));

const { App } = await import('../App.tsx');

const Where: React.FC = () => <output data-testid="where">{useLocation().pathname}</output>;

const landAt = (entry: string, AppComponent: typeof App = App) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[entry]}>
        <AppComponent />
        <Where />
      </MemoryRouter>
    </QueryClientProvider>,
  );

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});

describe('App routes', () => {
  it('opens the action tab with no shell', async () => {
    landAt('/open?key=k');
    expect((await screen.findByTestId('page')).textContent).toBe('open');
    expect(screen.queryByTestId('shell')).toBeNull();
  });

  it('mounts a tune page with no shell', async () => {
    landAt('/tune/scenes');
    expect((await screen.findByTestId('page')).textContent).toBe('tune-scenes');
    expect(screen.queryByTestId('shell')).toBeNull();
  });

  it('omits tune routes outside dev mode', async () => {
    vi.resetModules();
    vi.stubEnv('DEV', false);
    const { App: ProdApp } = await import('../App.tsx');
    for (const entry of ['/tune/icon-effects', '/tune/icon-selected', '/tune/scenes']) {
      landAt(entry, ProdApp);
      expect((await screen.findByTestId('page')).textContent).toBe('home');
      expect(screen.getByTestId('shell')).toBeTruthy();
      expect(screen.getByTestId('where').textContent).toBe('/');
      cleanup();
    }
  });

  it('opens Home in the shell for the bare page, an unknown URL and an old prefixed one', async () => {
    for (const entry of ['/', '/inbox', '/ge-web/dev-tools/adk/home']) {
      landAt(entry);
      expect((await screen.findByTestId('page')).textContent).toBe('home');
      expect(screen.getByTestId('shell')).toBeTruthy();
      expect(screen.getByTestId('where').textContent).toBe('/');
      cleanup();
    }
  });
});

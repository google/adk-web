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

// A deployed-only agent has no local repo: Local is omitted from the inline switcher and archetype probes stay quiet.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { PlaygroundComposer } from '../PlaygroundComposer.tsx';
import { isCloudOnlyApp } from '../PlaygroundView.tsx';
import { createFakeHubClient } from '../../../hub/testing/index.ts';
import { registerArchetype, resetArchetypeProbes, resolvePlaygroundBackend, setAppHasLocalRepo } from '../../../archetypes/registry.ts';
import type { Deployment } from '../../../platform/core/adkTypes.ts';

afterEach(() => {
  cleanup();
  resetArchetypeProbes();
});

const DEV_DEPLOYMENT: Deployment = {
  id: 'd1',
  target: 'cloud_run',
  region: 'us-central1',
  project: 'p',
  resourceName: 'demo-langgraph',
  displayName: 'dev',
  state: 'ready',
  labels: { env: 'dev' },
  matchesApp: true,
};

const composer = (onLeaveTry?: () => void) =>
  render(
    <MemoryRouter>
      <PlaygroundComposer
        app="demo-langgraph"
        source={{ kind: 'try', deploymentId: 'd1', deploymentName: 'dev', userId: 'u' }}
        deployments={[DEV_DEPLOYMENT]}
        draft=""
        onDraftChange={vi.fn()}
        onSend={vi.fn()}
        running={false}
        onStop={vi.fn()}
        starters={[]}
        showStarters={false}
        composerRef={{ current: null }}
        onLeaveTry={onLeaveTry}
      />
    </MemoryRouter>,
  );

describe('composer without a local repo', () => {
  it('offers Local in the inline switcher only when it can leave', async () => {
    composer(vi.fn());
    fireEvent.click(document.getElementById('adk-try-switcher')!);
    await waitFor(() => expect(document.querySelector('[data-env-option="local"]')).toBeTruthy());
    cleanup();

    composer(undefined);
    fireEvent.click(document.getElementById('adk-try-switcher')!);
    await waitFor(() => expect(document.getElementById('adk-try-switcher-menu')).toBeTruthy());
    expect(document.querySelector('[data-env-option="local"]')).toBeNull();
  });
});

describe('isCloudOnlyApp', () => {
  const base = { appsLoading: false, app: 'demo-langgraph', apps: ['acc79-demo'] };
  it('is true for a fleet agent the local server does not serve, so local is unavailable', () => {
    expect(isCloudOnlyApp(base)).toBe(true);
    expect(isCloudOnlyApp({ ...base, apps: ['demo-langgraph'] })).toBe(false);
    expect(isCloudOnlyApp({ ...base, appsLoading: true })).toBe(false);
    expect(isCloudOnlyApp({ ...base, app: '' })).toBe(false);
  });
});

describe('archetype probe without a local repo', () => {
  it('notifies registered probes via setAppHasLocalRepo so a deployed-only agent skips local runtime calls', async () => {
    const noLocal = new Set<string>();
    const runtimeProbe = vi.fn();
    const unregister = registerArchetype({
      id: 'local-avail-probe',
      label: 'Local Avail Probe',
      claims: () => false,
      probe: {
        detect: async (_client, app) => {
          if (noLocal.has(app)) return;
          runtimeProbe(app);
        },
        subscribe: () => () => {},
        getRevision: () => 0,
        isAnswered: (app) => noLocal.has(app),
        setLocalAvailable: (app, available) => {
          if (available) noLocal.delete(app);
          else noLocal.add(app);
        },
      },
    });
    try {
      setAppHasLocalRepo('demo-langgraph', false);
      await resolvePlaygroundBackend(createFakeHubClient(), 'demo-langgraph');
      expect(runtimeProbe).not.toHaveBeenCalled();
    } finally {
      unregister();
    }
  });
});

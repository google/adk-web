// @vitest-environment jsdom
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

import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { createFakeHubClient } from '../../../hub/testing/createFakeHubClient.ts';
import { createTestQueryWrapper } from '../../query/index.ts';
import {
  createOnboardingSession,
  useOnboardingSession,
  type OnboardingStorage,
} from '../onboardingSession.ts';

function createMemoryAdapter(init?: {
  prefs?: Record<string, string>;
  session?: Record<string, string>;
  canPersist?: boolean;
  hubSkip?: boolean;
}) {
  const prefs = new Map<string, string>(Object.entries(init?.prefs ?? {}));
  const session = new Map<string, string>(Object.entries(init?.session ?? {}));
  let hubSkip = init?.hubSkip ?? false;
  const persistHubOnboarding = vi.fn();
  const clearHubOnboarding = vi.fn();
  const dispatchOnboarded = vi.fn();

  const adapter: OnboardingStorage = {
    readPref: (k) => prefs.get(k) ?? null,
    writePref: (k, v) => {
      if (v === null) prefs.delete(k);
      else prefs.set(k, v);
    },
    canPersist: () => init?.canPersist ?? true,
    readSession: (k) => session.get(k) ?? null,
    writeSession: (k, v) => {
      if (v === null) session.delete(k);
      else session.set(k, v);
    },
    readHubSkip: () => hubSkip,
    clearHubMeta: () => {
      hubSkip = false;
    },
    persistHubOnboarding,
    clearHubOnboarding,
    dispatchOnboarded,
  };

  return {
    adapter,
    prefs,
    session,
    persistHubOnboarding,
    clearHubOnboarding,
    dispatchOnboarded,
  };
}

describe('onboardingSession (injected storage)', () => {
  it('shows initial onboarding only on plain Home, defers on deep links and ?cmd= per tab, and reopens on reset', () => {
    const env = createMemoryAdapter();
    const session = createOnboardingSession(env.adapter);

    expect(session.getTarget({ pathname: '/' })).toEqual({ kind: 'initial' });
    expect(session.getTarget({ pathname: '/agents/pirate/eval-runs' })).toBeNull();
    expect(session.getTarget({ pathname: '/', search: '?cmd=scaffold.create' })).toBeNull();
    expect(session.getTarget({ pathname: '/welcome' })).toBeNull();

    // Suppressing for CLI intent defers initial onboarding even after ?cmd= is stripped from the URL.
    session.suppressForCliIntent();
    expect(session.getTarget({ pathname: '/' })).toBeNull();
    expect(session.getRawTarget()).toEqual({ kind: 'initial' });

    // Settings "Show onboarding again" clears CLI deferral and increments resetCount.
    const beforeReset = session.getResetCount();
    session.reset();
    expect(session.getResetCount()).toBe(beforeReset + 1);
    expect(session.getTarget({ pathname: '/' })).toEqual({ kind: 'initial' });
  });

  it('completes once and stays quiet across all routes until reset', () => {
    const env = createMemoryAdapter();
    const session = createOnboardingSession(env.adapter);
    const hub = createFakeHubClient();

    const { result, rerender } = renderHook(
      ({ loc }: { loc: { pathname: string; search?: string } }) => useOnboardingSession(loc, session),
      { initialProps: { loc: { pathname: '/' } }, wrapper: createTestQueryWrapper(hub) },
    );

    expect(result.current.target).toEqual({ kind: 'initial' });
    act(() => result.current.complete());
    expect(result.current.target).toBeNull();
    expect(session.isOnboarded()).toBe(true);
    expect(env.persistHubOnboarding).toHaveBeenCalledWith(hub);
    expect(env.dispatchOnboarded).toHaveBeenCalledTimes(1);

    rerender({ loc: { pathname: '/fleet' } });
    expect(result.current.target).toBeNull();

    rerender({ loc: { pathname: '/' } });
    expect(result.current.target).toBeNull();
  });

  it('honors localhost disk-marker skip and reopens on reset', () => {
    const env = createMemoryAdapter({ hubSkip: true });
    const session = createOnboardingSession(env.adapter);

    expect(session.getTarget({ pathname: '/' })).toBeNull();

    session.reset();
    expect(env.clearHubOnboarding).toHaveBeenCalledTimes(1);
    expect(session.getTarget({ pathname: '/' })).toEqual({ kind: 'initial' });
  });

  it('stays quiet when storage persistence is unavailable', () => {
    const env = createMemoryAdapter({ canPersist: false });
    const session = createOnboardingSession(env.adapter);
    expect(session.getTarget({ pathname: '/' })).toBeNull();
  });
});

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
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeHubClient } from '../../../hub/testing/createFakeHubClient.ts';

const addMeta = (name: string, content: string): HTMLMetaElement => {
  const meta = document.createElement('meta');
  meta.name = name;
  meta.content = content;
  document.head.appendChild(meta);
  return meta;
};

const clearHubMetas = () => {
  document.head
    .querySelectorAll(
      'meta[name="agents-cli-hub"], meta[name="agents-cli-hub-host"], meta[name="agents-cli-hub-onboarding"], meta[name="agents-cli-hub-onboarding-mode"]',
    )
    .forEach((el) => el.remove());
};

const original = Object.getOwnPropertyDescriptor(window, 'localStorage');
const blockLocalStorage = () =>
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    get() {
      throw new Error('blocked');
    },
  });

const HOME = { pathname: '/' };

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.history.replaceState(null, '', '/');
  clearHubMetas();
  vi.resetModules();
});
afterEach(() => {
  if (original) Object.defineProperty(window, 'localStorage', original);
  clearHubMetas();
  vi.restoreAllMocks();
});

describe('onboarding persistence', () => {
  it('shows the onboarding while storage works and nothing is completed', async () => {
    const { useOnboardingSession } = await import('../../../platform/onboarding/onboardingSession.ts');
    expect(renderHook(() => useOnboardingSession(HOME)).result.current.target).toEqual({ kind: 'initial' });
  });

  it('skips the onboarding when localStorage is blocked', async () => {
    blockLocalStorage();
    const { useOnboardingSession } = await import('../../../platform/onboarding/onboardingSession.ts');
    expect(renderHook(() => useOnboardingSession(HOME)).result.current.target).toBeNull();
  });

  it('skips the onboarding when the hub says so (ACC_SKIP_ONBOARDING)', async () => {
    const meta = addMeta('agents-cli-hub-onboarding', 'skip');
    try {
      const { useOnboardingSession } = await import('../../../platform/onboarding/onboardingSession.ts');
      expect(renderHook(() => useOnboardingSession(HOME)).result.current.target).toBeNull();
    } finally {
      meta.remove();
    }
  });

  it('skips the onboarding when localStorage rejects writes', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('denied');
    });
    const { useOnboardingSession } = await import('../../../platform/onboarding/onboardingSession.ts');
    expect(renderHook(() => useOnboardingSession(HOME)).result.current.target).toBeNull();
  });

  it('treats legacy builder, manager, and done markers as completed across reloads', async () => {
    for (const stored of ['builder', 'manager', 'done']) {
      window.localStorage.setItem('acc.onboard.mode', stored);
      vi.resetModules();
      const state = await import('../../../platform/onboarding/onboardingSession.ts');
      expect(state.isOnboarded()).toBe(true);
      expect(renderHook(() => state.useOnboardingSession(HOME)).result.current.target).toBeNull();
    }
  });

  it('keeps completion in localStorage across a reload', async () => {
    const first = await import('../../../platform/onboarding/onboardingSession.ts');
    first.completeOnboarding({ client: createFakeHubClient() });
    expect(window.localStorage.getItem('acc.onboard.mode')).toBe('done');
    vi.resetModules();
    const state = await import('../../../platform/onboarding/onboardingSession.ts');
    expect(state.isOnboarded()).toBe(true);
    expect(renderHook(() => state.useOnboardingSession(HOME)).result.current.target).toBeNull();
  });

  it('writes no cookie for any choice', async () => {
    const pins = await import('../../../platform/navigation/pins.ts');
    const groups = await import('../../../platform/navigation/scopeGroups.ts');
    const { persistedChoice } = await import('../../../ui/shared/persistedChoice.ts');
    const state = await import('../../../platform/onboarding/onboardingSession.ts');
    pins.toggleAccPin('agent-a');
    groups.saveAccTeam('team', ['p1']);
    persistedChoice('acc.other', 'a', ['a', 'b']).set('b');
    state.completeOnboarding({ client: createFakeHubClient() });
    expect(document.cookie).toBe('');
  });

  it('persists onboarding completion and reset to the local hub and reopens the wizard in-page', async () => {
    addMeta('agents-cli-hub', '/api/v1');
    addMeta('agents-cli-hub-onboarding', 'skip');
    addMeta('agents-cli-hub-onboarding-mode', 'manager');
    const setOnboarding = vi.fn().mockResolvedValue(undefined);
    const clearOnboarding = vi.fn().mockResolvedValue(undefined);
    const { createTestQueryWrapper } = await import('../../../platform/query/index.ts');
    const hub = createFakeHubClient({ setOnboarding, clearOnboarding });

    const state = await import('../../../platform/onboarding/onboardingSession.ts');
    const { result } = renderHook(() => state.useOnboardingSession(HOME), {
      wrapper: createTestQueryWrapper(hub),
    });
    expect(result.current.target).toBeNull();

    act(() => result.current.reset());
    expect(clearOnboarding).toHaveBeenCalledTimes(1);
    expect(document.querySelector('meta[name="agents-cli-hub-onboarding"]')).toBeNull();
    expect(document.querySelector('meta[name="agents-cli-hub-onboarding-mode"]')).toBeNull();
    expect(result.current.target).toEqual({ kind: 'initial' });

    act(() => result.current.complete());
    expect(setOnboarding).toHaveBeenCalledWith();
    expect(setOnboarding).toHaveBeenCalledTimes(1);
  });

  it('does not call the hub onboarding routes on a remote host', async () => {
    addMeta('agents-cli-hub', '/api/v1');
    addMeta('agents-cli-hub-host', 'remote');
    const setOnboarding = vi.fn().mockResolvedValue(undefined);
    const clearOnboarding = vi.fn().mockResolvedValue(undefined);
    const hub = createFakeHubClient({ setOnboarding, clearOnboarding });

    const state = await import('../../../platform/onboarding/onboardingSession.ts');
    state.completeOnboarding({ client: hub });
    state.resetOnboarding(hub);

    expect(setOnboarding).not.toHaveBeenCalled();
    expect(clearOnboarding).not.toHaveBeenCalled();
  });

  it('ignores hub errors from fire-and-forget onboarding sync calls', async () => {
    addMeta('agents-cli-hub', '/api/v1');
    const setOnboarding = vi.fn().mockRejectedValue(new Error('offline'));
    const clearOnboarding = vi.fn().mockRejectedValue(new Error('offline'));
    const hub = createFakeHubClient({ setOnboarding, clearOnboarding });

    const state = await import('../../../platform/onboarding/onboardingSession.ts');
    expect(() => state.completeOnboarding({ client: hub })).not.toThrow();
    expect(() => state.resetOnboarding(hub)).not.toThrow();
    await Promise.resolve();
    expect(setOnboarding).toHaveBeenCalledTimes(1);
    expect(clearOnboarding).toHaveBeenCalledTimes(1);
  });
});

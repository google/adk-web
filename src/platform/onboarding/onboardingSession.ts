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

/**
 * Single owner of onboarding session state: completion marker (`acc.onboard.mode`),
 * per-tab CLI intent deferral (`acc.onboard.cliDeferred`), hub disk-marker skip metas,
 * and reset triggers.
 *
 * Behavior:
 * - Initial onboarding opens only on plain Home (`/`), never over deep links or CLI `?cmd=` tabs.
 * - Reset ("Show onboarding again" in Settings) clears completion, CLI deferral, and hub disk marker.
 */
import { useMemo, useSyncExternalStore } from 'react';
import { HUB_HOST_META_NAME, HUB_META_NAME, type HubClient } from '../../hub/index.ts';
import { ROUTES } from '../../routes.ts';
import { useHubClient } from '../query/index.ts';
import { readStored, writeStored } from '../storage/index.ts';
import { prefsPersist, readPref, writePref } from '../../ui/shared/prefStorage.ts';

const ACC_ONBOARD_KEY = 'acc.onboard.mode';
const ACC_ONBOARD_SEEN_KEY = 'acc.onboard.seen';
export const CLI_ONBOARD_DEFER_KEY = 'acc.onboard.cliDeferred';

/** `ACC_SKIP_ONBOARDING=1` or a local disk marker adds `<meta name="agents-cli-hub-onboarding" content="skip">`. */
const HUB_ONBOARDING_META_NAME = 'agents-cli-hub-onboarding';
/** Legacy local disk marker meta cleared on reset. */
const HUB_ONBOARDING_MODE_META_NAME = 'agents-cli-hub-onboarding-mode';

const INITIAL_TARGET: OnboardTarget = { kind: 'initial' };

type OnboardValue = '' | 'done' | 'builder' | 'manager';

type OnboardTarget = { kind: 'initial' };

export interface OnboardingLocation {
  pathname: string;
  search?: string;
}

export interface OnboardingStorage {
  readPref(key: string): string | null;
  writePref(key: string, value: string | null): void;
  canPersist(): boolean;
  readSession(key: string): string | null;
  writeSession(key: string, value: string | null): void;
  readHubSkip(): boolean;
  clearHubMeta(): void;
  persistHubOnboarding(client?: HubClient): void;
  clearHubOnboarding(client?: HubClient): void;
  dispatchOnboarded(): void;
}

interface OnboardingSnapshot {
  readonly rawTarget: OnboardTarget | null;
  readonly cliDeferred: boolean;
  readonly resetCount: number;
}

export interface CompleteOnboardingOptions {
  allModes?: boolean;
  client?: HubClient;
}

export interface OnboardingSession {
  getSnapshot(): OnboardingSnapshot;
  getRawTarget(): OnboardTarget | null;
  getTarget(location: OnboardingLocation): OnboardTarget | null;
  getOnboardMode(): OnboardValue;
  isOnboarded(): boolean;
  getResetCount(): number;
  suppressForCliIntent(): void;
  complete(modeOrOptions?: string | CompleteOnboardingOptions, options?: CompleteOnboardingOptions): void;
  reset(client?: HubClient): void;
  subscribe(listener: () => void): () => void;
}

export interface OnboardingSessionHandle {
  readonly target: OnboardTarget | null;
  readonly rawTarget: OnboardTarget | null;
  readonly resetCount: number;
  readonly hasCliIntent: boolean;
  readonly suppressForCliIntent: () => void;
  readonly complete: (modeOrOptions?: string | CompleteOnboardingOptions, options?: CompleteOnboardingOptions) => void;
  readonly reset: (client?: HubClient) => void;
}

/** True when a URL carries a CLI intent query param (`?cmd=...`). */
function hasCliIntentQuery(search: string): boolean {
  const cmd = new URLSearchParams(search).get('cmd');
  return Boolean(cmd && cmd.trim());
}

const normalizeOnboardPath = (pathname: string): string =>
  pathname.replace(/(.)\/$/, '$1') || ROUTES.DEV_TOOLS_ADK_HOME;

/**
 * Resolves whether `target` should present on `pathname` (with optional `search` and per-tab `cliDeferred`):
 * - `/welcome` mounts `ModeOnboarding` directly as a route, so the host stays quiet there.
 * - Initial onboarding (`kind === 'initial'`) opens only on a plain Home (`/`) visit, never over a deep link
 *   or a tab opened by a CLI `?cmd=` intent.
 */
export function activeOnboardTargetForPath(
  target: OnboardTarget | null,
  pathname: string,
  search = '',
  cliDeferred = false,
): OnboardTarget | null {
  if (!target) return null;
  const path = normalizeOnboardPath(pathname);
  if (path === ROUTES.DEV_TOOLS_ADK_WELCOME) return null;
  if (path !== ROUTES.DEV_TOOLS_ADK_HOME || cliDeferred || hasCliIntentQuery(search)) {
    return null;
  }
  return target;
}

const parseOnboardValue = (raw: string | null): OnboardValue =>
  raw === 'builder' || raw === 'manager' || raw === 'done' ? raw : '';

const sameTarget = (a: OnboardTarget | null, b: OnboardTarget | null): boolean =>
  a === b || (a !== null && b !== null && a.kind === b.kind);

function createBrowserAdapter(): OnboardingStorage {
  let persists: boolean | null = null;
  const isLocalHubPage = (): boolean =>
    typeof document !== 'undefined' &&
    document.querySelector(`meta[name="${HUB_META_NAME}"]`) !== null &&
    document.querySelector(`meta[name="${HUB_HOST_META_NAME}"][content="remote"]`) === null;

  return {
    readPref,
    writePref,
    canPersist: () => (persists ??= prefsPersist()),
    readSession: (key) => readStored(key, 'session'),
    writeSession: (key, value) => {
      writeStored(key, value, 'session');
    },
    readHubSkip: () =>
      typeof document !== 'undefined' &&
      document.querySelector(`meta[name="${HUB_ONBOARDING_META_NAME}"][content="skip"]`) !== null,
    clearHubMeta: () => {
      if (typeof document === 'undefined') return;
      document
        .querySelectorAll(`meta[name="${HUB_ONBOARDING_META_NAME}"], meta[name="${HUB_ONBOARDING_MODE_META_NAME}"]`)
        .forEach((el) => el.remove());
    },
    persistHubOnboarding: (client) => {
      if (!isLocalHubPage() || !client) return;
      void client.setOnboarding().catch(() => undefined);
    },
    clearHubOnboarding: (client) => {
      if (!isLocalHubPage() || !client) return;
      void client.clearOnboarding().catch(() => undefined);
    },
    dispatchOnboarded: () => {
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('acc-onboarded', { detail: { done: true } }));
      }
    },
  };
}

/** Create an onboarding session over an injected storage adapter (browser default when omitted). */
export function createOnboardingSession(overrides?: Partial<OnboardingStorage>): OnboardingSession {
  const adapter: OnboardingStorage = overrides ? { ...createBrowserAdapter(), ...overrides } : createBrowserAdapter();

  let resetCount = 0;
  const listeners = new Set<() => void>();

  const computeRawTarget = (): OnboardTarget | null => {
    if (!adapter.canPersist() || adapter.readHubSkip()) return null;
    return parseOnboardValue(adapter.readPref(ACC_ONBOARD_KEY)) === '' ? INITIAL_TARGET : null;
  };

  const readCliDeferred = (): boolean => adapter.readSession(CLI_ONBOARD_DEFER_KEY) === '1';

  let cachedSnapshot: OnboardingSnapshot = {
    rawTarget: computeRawTarget(),
    cliDeferred: readCliDeferred(),
    resetCount,
  };

  const getSnapshot = (): OnboardingSnapshot => {
    const rawTarget = computeRawTarget();
    const cliDeferred = readCliDeferred();
    if (
      sameTarget(cachedSnapshot.rawTarget, rawTarget) &&
      cachedSnapshot.cliDeferred === cliDeferred &&
      cachedSnapshot.resetCount === resetCount
    ) {
      return cachedSnapshot;
    }
    cachedSnapshot = { rawTarget, cliDeferred, resetCount };
    return cachedSnapshot;
  };

  const notify = (): void => {
    getSnapshot();
    listeners.forEach((l) => l());
  };

  const suppressForCliIntent = (): void => {
    adapter.writeSession(CLI_ONBOARD_DEFER_KEY, '1');
    notify();
  };

  const complete = (modeOrOptions?: string | CompleteOnboardingOptions, options?: CompleteOnboardingOptions): void => {
    const resolvedClient = typeof modeOrOptions === 'string' ? options?.client : modeOrOptions?.client;
    adapter.writePref(ACC_ONBOARD_KEY, 'done');
    adapter.writePref(ACC_ONBOARD_SEEN_KEY, null);
    adapter.writeSession(CLI_ONBOARD_DEFER_KEY, null);
    adapter.persistHubOnboarding(resolvedClient);
    adapter.dispatchOnboarded();
    notify();
  };

  const reset = (client?: HubClient): void => {
    adapter.writePref(ACC_ONBOARD_KEY, null);
    adapter.writePref(ACC_ONBOARD_SEEN_KEY, null);
    adapter.writeSession(CLI_ONBOARD_DEFER_KEY, null);
    adapter.clearHubMeta();
    adapter.clearHubOnboarding(client);
    resetCount += 1;
    notify();
  };

  const subscribe = (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };

  return {
    getSnapshot,
    getRawTarget: () => getSnapshot().rawTarget,
    getTarget: (location) => {
      const snap = getSnapshot();
      return activeOnboardTargetForPath(snap.rawTarget, location.pathname, location.search ?? '', snap.cliDeferred);
    },
    getOnboardMode: () => parseOnboardValue(adapter.readPref(ACC_ONBOARD_KEY)),
    isOnboarded: () => parseOnboardValue(adapter.readPref(ACC_ONBOARD_KEY)) !== '',
    getResetCount: () => resetCount,
    suppressForCliIntent,
    complete,
    reset,
    subscribe,
  };
}

/** Default app-wide onboarding session backed by browser storage and hub meta tags. */
export const onboardingSession = createOnboardingSession();

const SERVER_SNAPSHOT: OnboardingSnapshot = { rawTarget: null, cliDeferred: false, resetCount: 0 };

/** React hook into the onboarding session for the current route location. */
export function useOnboardingSession(
  location: OnboardingLocation,
  session: OnboardingSession = onboardingSession,
): OnboardingSessionHandle {
  const hub = useHubClient();
  const snap = useSyncExternalStore(session.subscribe, session.getSnapshot, () => SERVER_SNAPSHOT);
  const search = location.search ?? '';
  const target = useMemo(
    () => activeOnboardTargetForPath(snap.rawTarget, location.pathname, search, snap.cliDeferred),
    [snap.rawTarget, location.pathname, search, snap.cliDeferred],
  );
  const hasCliIntent = useMemo(() => hasCliIntentQuery(search), [search]);
  return useMemo(
    () => ({
      target,
      rawTarget: snap.rawTarget,
      resetCount: snap.resetCount,
      hasCliIntent,
      suppressForCliIntent: session.suppressForCliIntent,
      complete: (modeOrOptions, options) => {
        if (typeof modeOrOptions === 'string') {
          session.complete(modeOrOptions, { client: hub, ...options });
        } else {
          session.complete({ client: hub, ...modeOrOptions });
        }
      },
      reset: (client) => session.reset(client ?? hub),
    }),
    [target, snap.rawTarget, snap.resetCount, hasCliIntent, session, hub],
  );
}

/** Convenience wrappers on the default session for non-React callers. */
export const suppressOnboardingForCliIntent = (): void => onboardingSession.suppressForCliIntent();
export const completeOnboarding = (
  modeOrOptions?: string | CompleteOnboardingOptions,
  options?: CompleteOnboardingOptions,
): void => onboardingSession.complete(modeOrOptions, options);
export const resetOnboarding = (client: HubClient): void => onboardingSession.reset(client);
export const getOnboardMode = (): OnboardValue => onboardingSession.getOnboardMode();
export const isOnboarded = (): boolean => onboardingSession.isOnboarded();

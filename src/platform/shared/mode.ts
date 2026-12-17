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
 * Legacy Builder / Manager mode state compatibility layer.
 *
 * Hub host, session read-only locks, and capability derivation now live in `./capabilitiesStore.ts`.
 * This module retains mode preference (`acc.mode`), visit state, and helper re-exports for remaining
 * legacy callers until they migrate.
 */
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { readPref, writePref } from '../../ui/shared/prefStorage.ts';
import { ROUTES } from '../../routes.ts';
import { type HubHost } from '../../hub/index.ts';
import {
  deriveCapabilities,
  parseAccMode,
  readOnlyParam,
  type Capabilities,
  type CapabilitiesInput,
  type CapabilitiesOptions,
  type Mode,
} from './capabilities.ts';
import {
  getCapabilities,
  getHubHost,
  refreshCapabilitiesSession,
  resetCapabilitiesForTests,
  setAccHostOverride,
  setPageReadOnly,
  subscribeCapabilities,
  useCapabilities,
  useHubHost,
} from './capabilitiesStore.ts';

export {
  deriveCapabilities,
  getCapabilities,
  parseAccMode,
  readOnlyParam,
  refreshCapabilitiesSession as refreshAccModeSession,
  setAccHostOverride,
  useCapabilities,
  type Capabilities,
  type CapabilitiesInput,
  type CapabilitiesOptions,
  type Mode,
};

export const ACC_MODE_STORAGE_KEY = 'acc.mode';

export interface ModeSnapshot {
  /** The mode on screen: the visit's when a deep link opened another mode's page, else the stored one. */
  mode: Mode;
  /** The person's own pick (`acc.mode`). */
  storedMode: Mode;
  host: HubHost;
}

/** Where each mode lands (M4): Builder on Home, Manager on Fleet. No per-mode resume. */
export const modeLanding = (mode: Mode): string => (mode === 'manager' ? ROUTES.DEV_TOOLS_ADK_FLEET : ROUTES.DEV_TOOLS_ADK_HOME);

/** The Manager's own pages (`manager/pages.ts` routes them). */
export const ACC_MANAGER_PATHS: readonly string[] = [
  ROUTES.DEV_TOOLS_ADK_FLEET,
];

/**
 * The Builder's stage pages with no agent: its pick and All agents views. Under `/agents/<app>` the same stages are that
 * agent's pages, which both modes open (`accModeOfPath`): the agent panel lists them in either mode.
 */
export const ACC_BUILDER_PATHS: readonly string[] = [
  ROUTES.DEV_TOOLS_ADK_INSPECTOR,
  ROUTES.DEV_TOOLS_ADK_PLAYGROUND,
  ROUTES.DEV_TOOLS_ADK_EVAL_RUNS,
  ROUTES.DEV_TOOLS_ADK_DATASETS,
  ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS,
  ROUTES.DEV_TOOLS_ADK_TRACES,
  ROUTES.DEV_TOOLS_ADK_MONITORING,
];

/**
 * The mode a product-mode-stripped path (and its query) belongs to, or null for a page both modes open. An agent's own
 * pages are shared: opening a stage from the agent panel keeps the mode on screen.
 */
export const modeOfPath = (path: string): Mode | null => {
  const under = (route: string) => path === route || path.startsWith(`${route}/`);
  if (ACC_MANAGER_PATHS.some(under)) return 'manager';
  if (ACC_BUILDER_PATHS.some(under)) return 'builder';
  // An extension's entry belongs to the mode its URL names: `/entry/<extension>/<mode>`.
  const entry = new RegExp(`^${ROUTES.DEV_TOOLS_ADK_ENTRY}/[^/]+/(builder|manager)(/|$)`).exec(path);
  return entry ? (entry[1] as Mode) : null;
};

function readStoredMode(): Mode {
  try {
    if (typeof window !== 'undefined' && window.location?.search) {
      const q = parseAccMode(new URLSearchParams(window.location.search).get('mode'));
      if (q) return q;
    }
    return parseAccMode(readPref(ACC_MODE_STORAGE_KEY)) ?? 'builder';
  } catch {
    return 'builder';
  }
}

function writeStoredMode(mode: Mode): void {
  writePref(ACC_MODE_STORAGE_KEY, mode === 'builder' ? null : mode); // no storage: kept for the visit
}

let localChoice: Mode = typeof window === 'undefined' ? 'builder' : readStoredMode();
let visitMode: Mode | null = null;

function computeSnapshot(): ModeSnapshot {
  return {
    mode: visitMode ?? localChoice,
    storedMode: localChoice,
    host: getHubHost(),
  };
}

let snapshot: ModeSnapshot = computeSnapshot();
const listeners = new Set<() => void>();

function syncSnapshot(): void {
  const next = computeSnapshot();
  if (
    next.mode === snapshot.mode &&
    next.storedMode === snapshot.storedMode &&
    next.host === snapshot.host
  ) {
    return;
  }
  snapshot = next;
  listeners.forEach((l) => l());
}

subscribeCapabilities(syncSnapshot);

export const subscribeAccMode = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const getAccModeSnapshot = (): ModeSnapshot => snapshot;

export const getAccMode = (): Mode => snapshot.mode;

/** Sets the person's mode (any hub) and ends a visit to the other mode. */
export function setAccMode(next: Mode): void {
  localChoice = next === 'manager' ? 'manager' : 'builder';
  visitMode = null;
  writeStoredMode(localChoice);
  syncSnapshot();
}

/** Opens another mode for this visit (`null` ends it). Not stored. */
export function setAccModeVisit(mode: Mode | null): void {
  visitMode = mode === localChoice ? null : mode;
  syncSnapshot();
}

/** A page's `?mode=manager|admin` keeps that page read-only (`useModeVisit` sets it per page). */
export function setAccModePageReadOnly(on: boolean): void {
  setPageReadOnly(on);
}

/**
 * Follows the page. A page of the other mode starts a visit in that mode; a page of the stored mode ends it; a page
 * both modes open keeps the visit as it is. A page asking for read-only (`?mode=manager|admin`) stays read-only and
 * starts no Builder visit. `AdkRoutes` calls it with the product-mode-stripped path and the query.
 */
export function useModeVisit(path: string, search = ''): void {
  const askedReadOnly = readOnlyParam(new URLSearchParams(search));
  const page = modeOfPath(path);
  useEffect(() => {
    setPageReadOnly(askedReadOnly);
    if (page && !(askedReadOnly && page === 'builder')) setAccModeVisit(page);
  }, [path, page, askedReadOnly]);
}

export function resetAccModeForTests(): void {
  localChoice = 'builder';
  visitMode = null;
  writeStoredMode('builder');
  resetCapabilitiesForTests();
  syncSnapshot();
}

export function useMode(): ModeSnapshot {
  const host = useHubHost();
  const current = useSyncExternalStore(subscribeAccMode, getAccModeSnapshot, getAccModeSnapshot);
  return useMemo(() => {
    if (host === current.host) return current;
    return { ...current, host };
  }, [host, current]);
}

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
 * A view's environment, picked in the overflow menu within each tab and applying to every tab. Every view (Builder, Manager, a custom view, a
 * pinned extension's tab) keeps its own: `all`, or one canonical environment key (`envKeyOf`: `prod`, `staging`, ...).
 *
 * - Stored per view in `acc.views.env.v1` (one JSON record, view id to key), so a pick survives a reload. A view with no
 *   entry reads its spec's `scope.env` (a custom view made with an environment), else `all`. A pick equal to that
 *   default drops the entry. Deleting a view (`deleteCustomView`, through `onViewDeleted`) and unpinning a pinned
 *   extension's tab from any path (the extension layout's change, `subscribeExtensionLayout`) forget its entry, so a
 *   view that comes back starts at its default.
 * - The open view's environment is also the address's `?env=` (`features/home/UnifiedHome.tsx` keeps the two in step:
 *   a link with `?env=` sets the open view's, and a tab change writes the next view's own).
 * - Every section of the view reads it through its scope (`ViewScope.env`, `ViewSectionScopes`).
 * - Inside a view the address's `?env=` is the view's alone (`ViewEnvParamOwner`): a table's own filter never reads,
 *   counts or clears it.
 */
import { createContext, useContext, useMemo, useSyncExternalStore } from 'react';
import type { AgentRow } from '../../hub/types.ts';
import { readPref, writePref } from '../../ui/shared/prefStorage.ts';
import { compareEnvServing, envKeyOf } from '../../ui/shared/environment.ts';
import { isEndpointRow, isListedAgentRow } from '../fleet/fleetFacts.ts';
import { useHubAgents } from '../fleet/useHubAgents.ts';
import type { ViewSpec } from './viewTypes.ts';
import { getExtensionLayout, subscribeExtensionLayout } from '../extensions/extensionLayout.ts';
import { pinnedViewId } from './builtinViews.ts';
import { getViewSections, onViewDeleted } from './viewStore.ts';

export const VIEW_ENV_STORAGE_KEY = 'acc.views.env.v1';
/** Every environment: the view is not filtered. */
export const VIEW_ENV_ALL = 'all';

type EnvRecord = Readonly<Record<string, string>>;
const EMPTY: EnvRecord = Object.freeze({});

/** The canonical value of a pick: `all`, or the environment's key. */
export const viewEnvKeyOf = (env: string | null | undefined): string => {
  const raw = env?.trim();
  return !raw || raw === VIEW_ENV_ALL ? VIEW_ENV_ALL : envKeyOf(raw);
};

let cache: EnvRecord | null = null;
const listeners = new Set<() => void>();

function read(): EnvRecord {
  if (cache) return cache;
  let out: Record<string, string> = {};
  try {
    const raw = readPref(VIEW_ENV_STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      for (const [id, env] of Object.entries(parsed as Record<string, unknown>)) {
        if (typeof env === 'string' && env.trim()) out[id] = viewEnvKeyOf(env);
      }
    }
  } catch {
    out = {};
  }
  cache = Object.keys(out).length > 0 ? Object.freeze(out) : EMPTY;
  return cache;
}

function write(next: EnvRecord): void {
  cache = Object.keys(next).length > 0 ? Object.freeze({ ...next }) : EMPTY;
  writePref(VIEW_ENV_STORAGE_KEY, cache === EMPTY ? null : JSON.stringify(cache));
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** The environment a view starts from: its spec's `scope.env` (a custom view's), else all. */
const defaultEnvOf = (view: Pick<ViewSpec, 'scope'>): string => viewEnvKeyOf(view.scope?.env);

const envIn = (record: EnvRecord, view: Pick<ViewSpec, 'id' | 'scope'>): string => record[view.id] ?? defaultEnvOf(view);

/** A view's environment now: `all` or an environment key. */
export const getViewEnv = (view: Pick<ViewSpec, 'id' | 'scope'>): string => envIn(read(), view);

/** Sets a view's environment (`all` clears the filter). Equal to the view's default, the entry is dropped. */
export function setViewEnv(view: Pick<ViewSpec, 'id' | 'scope'>, env: string): void {
  const key = viewEnvKeyOf(env);
  const now = read();
  const next: Record<string, string> = { ...now };
  if (key === defaultEnvOf(view)) delete next[view.id];
  else next[view.id] = key;
  if (next[view.id] === now[view.id]) return;
  write(next);
}

/** Forgets a view's environment (the view was deleted, or a pinned extension's tab was unpinned). */
export function clearViewEnv(viewId: string): void {
  const now = read();
  if (now[viewId] === undefined) return;
  const next: Record<string, string> = { ...now };
  delete next[viewId];
  write(next);
}

// A deleted view's environment goes with it, whichever path deleted it.
onViewDeleted(clearViewEnv);

// So does an unpinned extension's tab, whichever path unpinned it: the tab's menu, the Extensions drawer or page.
let pinnedBefore = new Set(getExtensionLayout().pinned);
let unpinnedBefore = new Set(getExtensionLayout().unpinned);
subscribeExtensionLayout(() => {
  const layout = getExtensionLayout();
  const pinned = new Set(layout.pinned);
  const unpinned = new Set(layout.unpinned);
  for (const id of pinnedBefore) if (!pinned.has(id)) clearViewEnv(pinnedViewId(id));
  for (const id of unpinned) if (!unpinnedBefore.has(id)) clearViewEnv(pinnedViewId(id));
  pinnedBefore = pinned;
  unpinnedBefore = unpinned;
});

/** A view's environment, live: `all` or an environment key. */
export function useViewEnv(view: Pick<ViewSpec, 'id' | 'scope'>): string {
  const record = useSyncExternalStore(subscribe, read, read);
  return envIn(record, view);
}

/** Every view's environment, live, for a host that shows several (the tab strip): read one with `viewEnvIn`. */
export const useViewEnvRecord = (): EnvRecord => useSyncExternalStore(subscribe, read, read);

/** A view's environment in a record from `useViewEnvRecord`. */
export const viewEnvIn = (record: EnvRecord, view: Pick<ViewSpec, 'id' | 'scope'>): string => envIn(record, view);

/** Forgets the cached record, so the next read starts from storage (tests that clear localStorage). */
export function resetViewEnvForTests(): void {
  cache = null;
}

/**
 * The environments the fleet reports, once each by key, Production first: the environments of its listed endpoint
 * rows (the old Env picker's list, `managerEnvsOf`).
 */
export function viewEnvironmentsOf(rows: readonly AgentRow[]): string[] {
  const seen = new Map<string, AgentRow>();
  for (const row of rows) {
    if (!row.env || !isEndpointRow(row) || !isListedAgentRow(row)) continue;
    const key = envKeyOf(row.env);
    if (key && !seen.has(key)) seen.set(key, row);
  }
  return [...seen.entries()].sort(([, a], [, b]) => compareEnvServing(a, b)).map(([key]) => key);
}

/** The fleet's environments, live (`viewEnvironmentsOf` over the shared agents read). */
export function useViewEnvironments(): readonly string[] {
  const rows = useHubAgents().data?.rows;
  return useMemo(() => (rows ? viewEnvironmentsOf(rows) : []), [rows]);
}

/**
 * Whether a view's sections can narrow to an environment: every operational/board section reads the view's scope,
 * while an extension view (`category === 'extension'`) or `extension_module` alone does not.
 */
export const viewReadsEnv = (sections: readonly Pick<ViewSpec['sections'][number], 'type'>[]): boolean =>
  sections.some((s) => s.type !== 'extension_module');

/** Whether a view, with the sections a person added to it, can narrow to an environment (`viewReadsEnv`). */
export const viewTakesEnv = (view: Pick<ViewSpec, 'id' | 'category' | 'sections'>): boolean =>
  view.category !== 'extension' && viewReadsEnv(getViewSections(view.id));

const ViewOwnsEnvParam = createContext(false);
/**
 * Marks a subtree whose address `?env=` belongs to the open view (Home's canvas, `UnifiedHome`): a control in it that
 * also reads `?env=` (the agents table's filters) leaves it to the view (`useViewOwnsEnvParam`).
 */
export const ViewEnvParamOwner = ViewOwnsEnvParam.Provider;
/** Whether the open view owns the address's `?env=` here (`ViewEnvParamOwner`); false outside a view. */
export const useViewOwnsEnvParam = (): boolean => useContext(ViewOwnsEnvParam);

/** A view's scope with its environment: the scope every section of the view reads. */
export function scopeWithEnv<S extends { readonly env: string }>(scope: S, env: string | undefined): S {
  if (env === undefined) return scope;
  const key = viewEnvKeyOf(env);
  return key === scope.env ? scope : { ...scope, env: key };
}

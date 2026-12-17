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
 * Per-tree extension host context and isolated store factory (`ExtensionHostProvider`),
 * replacing the legacy module-level singleton store.
 *
 * Inside `<ExtensionHostProvider>`, state reads and mutations are isolated to that tree's
 * `ExtensionHost` instance. Outside any provider (e.g., pure utilities or read-only subtree
 * tests), hooks fall back to a frozen baseline snapshot whose mutators throw cleanly so no
 * shared module state can leak between trees or tests.
 */
import React, { createContext, useContext, useState, useSyncExternalStore } from 'react';
import { extensionSpecs, loadExtensionSources } from './loader.ts';
import { inEffectFor, type ExtensionInstall, type ExtensionSpec, type ExtHostMode } from './spec.ts';

export const ACC_EXTENSIONS_STATE_KEY = 'acc.extensions.overrides.v1';

export type InstallScope = 'all' | readonly string[];

interface PersistedExtensionOverride {
  installed: boolean;
  enabled: boolean;
  installs: readonly ExtensionInstall[];
  disabledProjects?: readonly string[];
}

export interface ExtensionsState {
  extensions: ExtensionSpec[];
  /** Whether ACC runs on the developer's machine (`local`) or on a shared remote hub (`remote`). */
  hostMode: ExtHostMode;
  /** Session-allowed write commands (`<extId>:<command>`). */
  sessionAllowedWrites: string[];
  /** Project-scoped extensions awaiting workspace trust confirmation. */
  untrustedExtIds: string[];
}

export interface RemovedExtensionSnapshot {
  id: string;
  name: string;
  installs: readonly ExtensionInstall[];
  enabled: boolean;
  scope: ExtensionSpec['scope'];
  disabledProjects?: readonly string[];
}

export interface ExtensionHostOptions {
  /** Override initial extensions list (defaults to bundled manifest and install specs). */
  initialExtensions?: readonly ExtensionSpec[];
  /** Initial host mode (`'local'` by default). */
  hostMode?: ExtHostMode;
  /**
   * Optional `localStorage` key for persisted overrides (e.g. `ACC_EXTENSIONS_STATE_KEY` in `App.tsx`).
   * Defaults to `null` (purely in-memory) so tests and concurrent provider trees never share storage.
   */
  storageKey?: string | null;
  /** Optional host-mode change listener (used by `App.tsx` to sync `setAccHostOverride`). */
  onHostModeChange?: (hostMode: ExtHostMode) => void;
}

export interface ExtensionHostActions {
  setHostMode: (hostMode: ExtHostMode) => void;
  toggleExtension: (id: string, nextEnabled?: boolean, project?: string) => void;
  installExtension: (id: string, project?: string) => void;
  setExtensionAgents: (id: string, scope: InstallScope) => void;
  removeExtension: (id: string, project?: string) => RemovedExtensionSnapshot | null;
  restoreExtension: (snapshot: RemovedExtensionSnapshot) => void;
  addExtension: (spec: ExtensionSpec) => void;
}

export interface ExtensionHost extends ExtensionHostActions {
  getState: () => ExtensionsState;
  subscribe: (listener: () => void) => () => void;
}

function readPersistedOverrides(storageKey: string): Record<string, PersistedExtensionOverride> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, PersistedExtensionOverride>) : {};
  } catch {
    return {};
  }
}

function writePersistedOverrides(storageKey: string, extensions: readonly ExtensionSpec[]): void {
  if (typeof window === 'undefined') return;
  try {
    const map: Record<string, PersistedExtensionOverride> = {};
    for (const ext of extensions) {
      map[ext.id] = {
        installed: ext.installed,
        enabled: ext.enabled,
        installs: ext.installs,
        ...(ext.disabledProjects?.length ? { disabledProjects: ext.disabledProjects } : {}),
      };
    }
    window.localStorage.setItem(storageKey, JSON.stringify(map));
  } catch {
    // Ignore storage quota or SSR errors.
  }
}

let cachedDefaultSpecs: readonly ExtensionSpec[] | null = null;
let cachedBaselineHost: ExtensionHost | null = null;

/** Immutable bundled extension specs for non-React selectors and read-only baselines. */
export function defaultExtensionSpecs(): readonly ExtensionSpec[] {
  if (!cachedDefaultSpecs) {
    cachedDefaultSpecs = Object.freeze(extensionSpecs(loadExtensionSources()));
  }
  return cachedDefaultSpecs;
}

function buildInitialState(options?: Pick<ExtensionHostOptions, 'initialExtensions' | 'hostMode' | 'storageKey'>): ExtensionsState {
  const base = options?.initialExtensions ? [...options.initialExtensions] : [...defaultExtensionSpecs()];
  const overrides = options?.storageKey ? readPersistedOverrides(options.storageKey) : {};
  const extensions =
    Object.keys(overrides).length === 0
      ? base
      : base.map((ext) => {
          const over = overrides[ext.id];
          if (!over) return ext;
          return {
            ...ext,
            installed: over.installed,
            enabled: over.enabled,
            installs: over.installs,
            disabledProjects: over.disabledProjects,
          };
        });
  return {
    extensions,
    hostMode: options?.hostMode ?? 'local',
    sessionAllowedWrites: [],
    untrustedExtIds: [],
  };
}

function toggleExtensionForAgent(
  extensions: readonly ExtensionSpec[],
  id: string,
  project: string,
  nextEnabled?: boolean,
): ExtensionSpec[] {
  return extensions.map((ext) => {
    if (ext.id !== id) return ext;
    const currentlyActive = inEffectFor(ext, project);
    const wantEnabled = nextEnabled !== undefined ? nextEnabled : !currentlyActive;
    const prevDisabled = ext.disabledProjects ?? [];
    if (wantEnabled) {
      const disabledProjects = prevDisabled.filter((p) => p !== project);
      const hasInstall = ext.installs.some(
        (i) => i.scope === 'user' || (i.scope === 'project' && i.project === project),
      );
      const installs: readonly ExtensionInstall[] = hasInstall
        ? ext.installs
        : [
            ...ext.installs,
            {
              name: ext.name,
              source: ext.packageSource,
              ref: ext.installs[0]?.ref ?? ext.version,
              sha: ext.installs[0]?.sha ?? '',
              scope: 'project',
              project,
            },
          ];
      return {
        ...ext,
        installs,
        installed: true,
        enabled: true,
        disabledProjects: disabledProjects.length > 0 ? disabledProjects : undefined,
      };
    }
    const disabledProjects = prevDisabled.includes(project) ? prevDisabled : [...prevDisabled, project];
    return { ...ext, disabledProjects };
  });
}

/** Creates an isolated `ExtensionHost` instance suitable for mounting in `<ExtensionHostProvider>` or unit tests. */
export function createExtensionHost(options: ExtensionHostOptions = {}): ExtensionHost {
  const storageKey = options.storageKey ?? null;
  let state: ExtensionsState = buildInitialState(options);
  const listeners = new Set<() => void>();

  const update = (next: ExtensionsState, persist = true) => {
    state = next;
    if (persist && storageKey) writePersistedOverrides(storageKey, next.extensions);
    listeners.forEach((l) => l());
  };

  const mapExtension = (id: string, change: (ext: ExtensionSpec) => ExtensionSpec) =>
    state.extensions.map((ext) => (ext.id === id ? change(ext) : ext));

  const removeExtension = (id: string, project?: string): RemovedExtensionSnapshot | null => {
    const prev = state.extensions.find((e) => e.id === id);
    if (!prev || !prev.installed) return null;
    const nextInstalls = project ? prev.installs.filter((i) => !(i.scope === 'project' && i.project === project)) : [];
    if (nextInstalls.length === prev.installs.length) return null;
    const snapshot: RemovedExtensionSnapshot = {
      id: prev.id,
      name: prev.displayName,
      installs: prev.installs,
      enabled: prev.enabled,
      scope: prev.scope,
      disabledProjects: prev.disabledProjects,
    };
    update({
      ...state,
      extensions: mapExtension(id, (ext) => {
        const disabledProjects = project ? ext.disabledProjects?.filter((p) => p !== project) : undefined;
        return {
          ...ext,
          installs: nextInstalls,
          installed: nextInstalls.length > 0,
          enabled: nextInstalls.length > 0 && ext.enabled,
          disabledProjects: disabledProjects?.length ? disabledProjects : undefined,
        };
      }),
    });
    return snapshot;
  };

  return {
    getState: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setHostMode: (hostMode) => {
      options.onHostModeChange?.(hostMode);
      update({ ...state, hostMode });
    },
    toggleExtension: (id, nextEnabled, project) => {
      if (project) {
        update({
          ...state,
          extensions: toggleExtensionForAgent(state.extensions, id, project, nextEnabled),
        });
        return;
      }
      update({
        ...state,
        extensions: mapExtension(id, (ext) =>
          ext.installed ? { ...ext, enabled: nextEnabled !== undefined ? nextEnabled : !ext.enabled } : ext,
        ),
      });
    },
    installExtension: (id, project) => {
      update({
        ...state,
        extensions: mapExtension(id, (ext) => {
          const install: ExtensionInstall = {
            name: ext.name,
            source: ext.packageSource,
            ref: ext.installs[0]?.ref ?? ext.version,
            sha: ext.installs[0]?.sha ?? '',
            scope: project ? 'project' : 'user',
            ...(project ? { project } : {}),
          };
          const already = ext.installs.some((i) => i.scope === install.scope && i.project === install.project);
          const installs = already ? ext.installs : [...ext.installs, install];
          const disabledProjects = project ? ext.disabledProjects?.filter((p) => p !== project) : ext.disabledProjects;
          return {
            ...ext,
            installs,
            installed: true,
            enabled: true,
            scope: ext.installed ? ext.scope : install.scope,
            disabledProjects: disabledProjects?.length ? disabledProjects : undefined,
          };
        }),
      });
    },
    setExtensionAgents: (id, scope) => {
      if (scope !== 'all' && scope.length === 0) {
        removeExtension(id);
        return;
      }
      update({
        ...state,
        extensions: mapExtension(id, (ext) => {
          const ref = ext.installs[0]?.ref ?? ext.version;
          const sha = ext.installs[0]?.sha ?? '';
          const installs: readonly ExtensionInstall[] =
            scope === 'all'
              ? [
                  {
                    name: ext.name,
                    source: ext.packageSource,
                    ref,
                    sha,
                    scope: 'user',
                  },
                ]
              : scope.map((project) => ({
                  name: ext.name,
                  source: ext.packageSource,
                  ref,
                  sha,
                  scope: 'project',
                  project,
                }));
          return {
            ...ext,
            installs,
            installed: true,
            enabled: true,
            scope: scope === 'all' ? 'user' : 'project',
            disabledProjects: undefined,
          };
        }),
      });
    },
    removeExtension,
    restoreExtension: (snapshot) => {
      update({
        ...state,
        extensions: mapExtension(snapshot.id, (ext) => ({
          ...ext,
          installs: snapshot.installs,
          installed: snapshot.installs.length > 0,
          enabled: snapshot.enabled,
          scope: snapshot.scope,
          disabledProjects: snapshot.disabledProjects,
        })),
      });
    },
    addExtension: (spec) => {
      update({
        ...state,
        extensions: [...state.extensions.filter((e) => e.id !== spec.id), spec],
      });
    },
  };
}

const READ_ONLY_MUTATION_ERROR =
  'ExtensionHost mutations require an enclosing <ExtensionHostProvider>. Use createExtensionHost() with <ExtensionHostProvider host={host}> in tests.';

const rejectBaselineMutation = (): never => {
  throw new Error(READ_ONLY_MUTATION_ERROR);
};

const noopUnsubscribe = () => () => {};

function getReadOnlyBaselineHost(): ExtensionHost {
  if (!cachedBaselineHost) {
    const extensions = [...defaultExtensionSpecs()];
    const frozenState: ExtensionsState = Object.freeze({
      extensions: Object.freeze(extensions) as unknown as ExtensionSpec[],
      hostMode: 'local',
      sessionAllowedWrites: Object.freeze([]) as unknown as string[],
      untrustedExtIds: Object.freeze([]) as unknown as string[],
    });
    cachedBaselineHost = Object.freeze({
      getState: () => frozenState,
      subscribe: noopUnsubscribe,
      setHostMode: rejectBaselineMutation,
      toggleExtension: rejectBaselineMutation,
      installExtension: rejectBaselineMutation,
      setExtensionAgents: rejectBaselineMutation,
      removeExtension: rejectBaselineMutation,
      restoreExtension: rejectBaselineMutation,
      addExtension: rejectBaselineMutation,
    });
  }
  return cachedBaselineHost;
}

/** Summary line from an extension's manifest description (its first tab's description, else its package description). */
export function policySummaryFor(
  extensionId: string,
  specsOrState: ExtensionsState | readonly ExtensionSpec[] = defaultExtensionSpecs(),
): string {
  const extensions = 'extensions' in specsOrState ? specsOrState.extensions : specsOrState;
  const ext = extensions.find((e) => e.id === extensionId);
  return ext?.tabs[0]?.description ?? ext?.description ?? '';
}

const ExtensionHostContext = createContext<ExtensionHost | null>(null);

export interface ExtensionHostProviderProps extends ExtensionHostOptions {
  /** Optional pre-created host instance so tests can inspect or drive mutations around a tree. */
  host?: ExtensionHost;
  children: React.ReactNode;
}

/**
 * Provides isolated per-tree extension state and actions. Mount inside `PlatformQueryProvider`
 * in `App.tsx`, and mount per-test instances in tests that mutate or customize extension state.
 */
export const ExtensionHostProvider: React.FC<ExtensionHostProviderProps> = ({
  host: providedHost,
  initialExtensions,
  hostMode,
  storageKey = null,
  onHostModeChange,
  children,
}) => {
  const [ownHost] = useState(() =>
    providedHost
      ? providedHost
      : createExtensionHost({
          initialExtensions,
          hostMode,
          storageKey,
          onHostModeChange,
        }),
  );
  const activeHost = providedHost ?? ownHost;
  return <ExtensionHostContext.Provider value={activeHost}>{children}</ExtensionHostContext.Provider>;
};

/** Returns the nearest `<ExtensionHostProvider>`'s host, or the frozen read-only baseline host outside a provider. */
export function useExtensionHost(): ExtensionHost {
  return useContext(ExtensionHostContext) ?? getReadOnlyBaselineHost();
}

/** Subscribes to the nearest `<ExtensionHostProvider>` state (falling back to the immutable baseline snapshot). */
export function useExtensionHostState(): ExtensionsState {
  const host = useExtensionHost();
  return useSyncExternalStore(host.subscribe, host.getState, host.getState);
}

/** Convenience hook returning the active extension specs from the nearest `<ExtensionHostProvider>`. */
export function useExtensions(): readonly ExtensionSpec[] {
  return useExtensionHostState().extensions;
}

/** Returns bound extension host mutation actions from the nearest `<ExtensionHostProvider>`. */
export function useExtensionActions(): ExtensionHostActions {
  return useExtensionHost();
}

/** Test helper returning a wrapper component that mounts children in an isolated `<ExtensionHostProvider>`. */
export function createTestExtensionHostWrapper(
  hostOrOptions?: ExtensionHost | ExtensionHostOptions,
): React.FC<{ children: React.ReactNode }> {
  const host =
    hostOrOptions && 'getState' in hostOrOptions
      ? hostOrOptions
      : createExtensionHost(hostOrOptions);
  const TestExtensionHostWrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => (
    <ExtensionHostProvider host={host}>{children}</ExtensionHostProvider>
  );
  return TestExtensionHostWrapper;
}

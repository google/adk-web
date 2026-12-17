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
 * Each extension's Builder and Manager entries for the mode nav (`extensionEntries.ts`), from the session's
 * `extension_entries` (the manifests' `acc.entries`): one small read the hub answers with no hook, so the nav draws them
 * on first paint instead of after the agents list and each fleet's pages list. It shares the in-flight session read with
 * the cloud status. Opening an entry reads its pages.
 */
import { useCallback, useMemo } from 'react';
import { useQueries, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import type { AgentPanelEntry, AgentRow, ExtensionBindingsDoc, HubUnread } from '../../hub/index.ts';
import { useAgentPanels, type PanelsRow } from './agentPanelsSource.ts';
import { extensionBindingsQuery } from './extensionColumns.ts';
import { currentHubSession } from '../cloud/cloudStatus.ts';
import { useHubClient, type HubClient } from '../query/index.ts';
import { readStored, writeStored } from '../storage/webStorage.ts';
import {
  agentBindingsFromDocs,
  bindingExtensionsFromHooks,
  entriesFromSession,
  entryPages,
  unreadFromBindingDocs,
  type AgentExtensionBinding,
  type TopEntry,
} from './extensionEntries.ts';
import { hubKeys, staleFor } from '../../hub/index.ts';

const NONE: TopEntry[] = [];
const NONE_STRINGS: string[] = [];
const NONE_PANELS: AgentPanelEntry[] = [];
const EMPTY_STATIC_PANELS: Record<string, AgentPanelEntry[]> = {};

const KEPT_KEY = 'acc.nav.extensionEntries';
const KEPT_PANELS_KEY = 'acc.nav.extensionPanels';

function keptStaticPanels(): Record<string, AgentPanelEntry[]> | undefined {
  try {
    const raw = JSON.parse(readStored(KEPT_PANELS_KEY) ?? 'null');
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      return raw as Record<string, AgentPanelEntry[]>;
    }
    return undefined;
  } catch {
    return undefined;
  }
}

/** The last session's raw entries (parsed again on read), so a returning visit draws the row on first paint. */
function keptEntries(): TopEntry[] | undefined {
  try {
    const kept = entriesFromSession(JSON.parse(readStored(KEPT_KEY) ?? 'null'));
    return kept.length ? kept : undefined;
  } catch {
    return undefined;
  }
}

const extensionEntriesQuery = (hub: HubClient) =>
  ({
    queryKey: ['adk', 'nav', 'extension-entries'],
    queryFn: async () => {
      const raw = (await currentHubSession(hub)).extension_entries;
      writeStored(KEPT_KEY, JSON.stringify(raw ?? null));
      return entriesFromSession(raw);
    },
    staleTime: staleFor('catalog'),
    retry: false,
  }) as const;

/** Starts the read at app boot, so the nav (or the phone sheet) finds the entries cached on its first paint. */
export function prefetchExtensionEntries(client: QueryClient, hub: HubClient): void {
  void client.prefetchQuery(extensionEntriesQuery(hub));
}

export function useExtensionEntries(): TopEntry[] {
  const hub = useHubClient();
  return useQuery({ ...extensionEntriesQuery(hub), placeholderData: keptEntries }).data ?? NONE;
}

/** Raw `extension_hooks` map from the active hub session. Shares the memoized session request. */
export function useExtensionHooks(enabled = true): Record<string, string[]> | null | undefined {
  const hub = useHubClient();
  return useQuery({
    queryKey: ['adk', 'extensions', 'binding-hooks', 'raw'],
    queryFn: async () => (await currentHubSession(hub)).extension_hooks ?? null,
    staleTime: staleFor('catalog'),
    retry: false,
    enabled,
  }).data;
}

/** Static `extension_panels` map from the active hub session (`acc.panels`). Shares the memoized session request. */
export function useExtensionStaticPanels(enabled = true): Record<string, AgentPanelEntry[]> {
  const hub = useHubClient();
  return (
    useQuery({
      queryKey: ['adk', 'nav', 'extension-panels'],
      queryFn: async () => {
        const raw = (await currentHubSession(hub)).extension_panels ?? EMPTY_STATIC_PANELS;
        writeStored(KEPT_PANELS_KEY, JSON.stringify(raw));
        return raw;
      },
      placeholderData: keptStaticPanels,
      staleTime: staleFor('catalog'),
      retry: false,
      enabled,
    }).data ?? EMPTY_STATIC_PANELS
  );
}

/** Extension IDs whose session hooks declare `'bindings'`. Shares the memoized session request with no local cache. */
export function useBindingHookExtensions(enabled = true): string[] {
  const hooks = useExtensionHooks(enabled);
  return useMemo(() => (hooks ? bindingExtensionsFromHooks(hooks) : NONE_STRINGS), [hooks]);
}

/**
 * Unfiltered bindings check for `agent`, sharing the exact `extensionBindingsQuery(ext, hub)` cache
 * warmed by Home, Extension Details, and the hub RouteWarmer. Avoids firing a per-agent `?agent=`
 * hook just to know whether an extension binds `agent` (e.g. for the left nav).
 */
export function useAgentBoundExtensions(
  agent: string,
  rows: readonly AgentRow[] = [],
  enabled = true,
): { readonly boundExts: string[]; readonly bindings: AgentExtensionBinding[]; readonly isLoading: boolean } {
  const hub = useHubClient();
  const bindingExts = useBindingHookExtensions(enabled && Boolean(agent));
  const activeExts = enabled && agent ? bindingExts : NONE_STRINGS;
  const queries = useQueries({
    queries: activeExts.map((ext) => extensionBindingsQuery(ext, hub)),
  });
  const docs = queries.map((q) => q.data);
  const docsKey = JSON.stringify(docs);
  const bindings = useMemo(
    () => agentBindingsFromDocs(agent, docs, rows),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- docsKey stands for useQueries data.
    [agent, rows, docsKey],
  );
  const boundExts = useMemo(
    () => [...new Set(bindings.map((b) => b.extension))],
    [bindings],
  );
  const isLoading = queries.some((q) => q.isLoading);
  return { boundExts, bindings, isLoading };
}

export interface AgentExtensionBindingsState {
  readonly bindingExts: string[];
  readonly bindings: AgentExtensionBinding[];
  readonly unread: HubUnread[];
  readonly isLoading: boolean;
  readonly isError: boolean;
  readonly refetch: () => void;
}

/** Reads `listExtensionBindings(ext, { agent })` only for extensions declaring the `'bindings'` hook. */
export function useAgentExtensionBindings(
  agent: string,
  rows: readonly AgentRow[] = [],
  enabled = true,
): AgentExtensionBindingsState {
  const hub = useHubClient();
  const queryClient = useQueryClient();
  const bindingExts = useBindingHookExtensions(enabled && Boolean(agent));
  const activeExts = enabled && agent ? bindingExts : NONE_STRINGS;
  const queries = useQueries({
    queries: activeExts.map((ext) => ({
      queryKey: hubKeys.extensionBindings(ext, agent),
      queryFn: ({ signal }: { signal?: AbortSignal }) =>
        hub.listExtensionBindings(ext, { agent }, signal),
      // Seed immediately from cached unfiltered extension bindings so Overview renders on frame 1
      // with zero pop-in, then refines in place with the per-agent 1 h summary.
      placeholderData: () => {
        const cached = queryClient.getQueryData<ExtensionBindingsDoc>(hubKeys.extensionBindings(ext));
        if (!cached) return undefined;
        return {
          ...cached,
          bindings: cached.bindings.filter((b) => b.agent === agent),
        };
      },
      staleTime: staleFor('detail'),
      retry: false,
    })),
  });

  const docs = queries.map((q) => q.data);
  const docsKey = JSON.stringify(docs);

  const bindings = useMemo(
    () => agentBindingsFromDocs(agent, docs, rows),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- docsKey stands for useQueries data (new array each render).
    [agent, rows, docsKey],
  );
  const unread = useMemo(
    () => unreadFromBindingDocs(docs),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- docsKey stands for useQueries data (new array each render).
    [docsKey],
  );
  const isLoading = queries.some((q) => q.isLoading);
  const isError = queries.some((q) => q.isError);
  const refetch = useCallback(() => {
    for (const q of queries) void q.refetch();
  }, [queries]);

  return { bindingExts, bindings, unread, isLoading, isError, refetch };
}

/** Reads `listAgentPanels` when `enabled` and filters to `agent`-mode panels contributed by binding extensions. */
export function useDecoratedAgentPanels(row: PanelsRow | null, enabled: boolean) {
  const query = useAgentPanels(enabled ? row : null);
  const panels = useMemo(
    () => (query.data ? entryPages(query.data, 'agent') : NONE_PANELS),
    [query.data],
  );
  return {
    panels,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    isError: query.isError,
    error: query.error,
    refetch: query.refetch,
  };
}

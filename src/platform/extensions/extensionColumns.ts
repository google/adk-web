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
 * Optional columns extensions contribute to ACC's agent tables (`extension-bindings/v1` `column`): one per installed
 * extension whose bindings hook names a column and binds at least one listed agent. Hidden by default on core agents
 * tables and exposed in the Configure Columns dialog. A bound agent's cell draws
 * the binding's brand marks, then its label; an unbound agent's cell is empty. The reads are each extension's whole
 * bindings list (no agent), started after the table's own rows, so a slow hook never holds the table back.
 */
import { useMemo } from 'react';
import { useQueries } from '@tanstack/react-query';
import { hubKeys, staleFor, type ExtensionBinding, type ExtensionBindingsDoc } from '../../hub/index.ts';
import { useHubClient, type HubClient } from '../query/index.ts';
import { useBindingHookExtensions } from './useExtensionEntries.ts';

export interface ExtensionColumn {
  extension: string;
  title: string;
  /** Each bound agent's binding, by agent name. */
  cells: ReadonlyMap<string, ExtensionBinding>;
}

const NO_COLUMNS: ExtensionColumn[] = [];

/** The columns `docs` ask for: a column title and at least one binding. */
export function extensionColumnsOf(docs: readonly (ExtensionBindingsDoc | undefined)[]): ExtensionColumn[] {
  return docs.flatMap((doc) => {
    const title = doc?.column?.title?.trim();
    if (!doc || !title || doc.bindings.length === 0) return [];
    return [{ extension: doc.extension, title, cells: new Map(doc.bindings.map((b) => [b.agent, b])) }];
  });
}

/** An extension's whole bindings list (every agent it binds), shared by every table that shows its column. */
export const extensionBindingsQuery = (extension: string, client: HubClient) => ({
  queryKey: hubKeys.extensionBindings(extension),
  queryFn: ({ signal }: { signal?: AbortSignal }) => client.listExtensionBindings(extension, {}, signal),
  staleTime: staleFor('catalog'),
  refetchOnWindowFocus: false,
  retry: false,
});

/** The extension columns for an agents table; none until the bindings come back. */
export function useExtensionColumns(enabled = true): ExtensionColumn[] {
  const hub = useHubClient();
  const extensions = useBindingHookExtensions(enabled);
  const reads = useQueries({ queries: extensions.map((ext) => ({ ...extensionBindingsQuery(ext, hub), enabled })) });
  const key = reads.map((r) => r.dataUpdatedAt).join(',');
  return useMemo(
    () => {
      const columns = extensionColumnsOf(reads.map((r) => r.data));
      return columns.length ? columns : NO_COLUMNS;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` stands for the reads' data (a new array each render).
    [key],
  );
}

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
 * The hooks each extension declares in its manifest (`agents.list`, `traces`, `evals`, ...), from the session's
 * `extension_hooks`: a small read the hub answers with no hook, shared with the cloud status and the entries. What an
 * extension agent has in the nav follows them (`nativeAgentTabs`): Traces needs `traces`, Eval runs `evals`. Never a name
 * of an extension here: an agent row's `extension` picks its entry.
 */
import { useQuery, type QueryClient } from '@tanstack/react-query';
import { currentHubSession } from '../cloud/cloudStatus.ts';
import { useHubClient, type HubClient } from '../query/index.ts';
import { staleFor } from '../../hub/index.ts';

/** Hook suffixes by extension name. */
export type DeclaredHooks = Readonly<Record<string, readonly string[]>>;

const KEPT_KEY = 'acc.nav.extensionHooks';

/** The hooks the session lists, or null from a hub that sends none (it predates the field): nothing then follows them. */
function hooksFromSession(raw: unknown): DeclaredHooks | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const out: Record<string, string[]> = {};
  for (const [extension, list] of Object.entries(raw)) {
    if (extension && Array.isArray(list)) out[extension] = list.filter((h): h is string => typeof h === 'string' && h.length > 0);
  }
  return out;
}

/** The last session's raw hooks (parsed again on read), so a returning visit knows an extension agent's stages on first paint. */
function keptHooks(): DeclaredHooks | undefined {
  try {
    return hooksFromSession(JSON.parse(window.localStorage.getItem(KEPT_KEY) ?? 'null')) ?? undefined;
  } catch {
    return undefined;
  }
}

const declaredHooksQuery = (hub: HubClient) =>
  ({
    queryKey: ['adk', 'nav', 'extension-hooks'],
    queryFn: async () => {
      const raw = (await currentHubSession(hub)).extension_hooks;
      try {
        window.localStorage.setItem(KEPT_KEY, JSON.stringify(raw ?? null));
      } catch {
        // Storage full or off: the stages just follow the read.
      }
      return hooksFromSession(raw);
    },
    staleTime: staleFor('catalog'),
    retry: false,
  }) as const;

/** Starts the read at app boot, next to the entries', so the nav finds it cached on its first paint. */
export function prefetchDeclaredHooks(client: QueryClient, hub: HubClient): void {
  void client.prefetchQuery(declaredHooksQuery(hub));
}

/**
 * `hooks`: what the session lists, null when the hub sends none or the read failed. `settled`: the read has answered
 * (or failed, or this browser kept the last answer), so a stage that follows the hooks can be decided.
 */
export function useDeclaredHooks(): { hooks: DeclaredHooks | null; settled: boolean } {
  const hub = useHubClient();
  const query = useQuery({ ...declaredHooksQuery(hub), placeholderData: keptHooks });
  return { hooks: query.data ?? null, settled: !query.isPending };
}

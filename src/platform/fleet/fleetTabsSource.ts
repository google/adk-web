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
 * A row's extension tabs: route 13, `GET /api/v1/agents/{agent}/tabs` (`HubClient.listAgentTabs`, `agent-tabs/v1`), which
 * runs the extensions' tabs hooks (schemas/tabs-hook.schema.json). The row's `target` and `fleet` go
 * along, so the hook reads that fleet and no other.
 *
 * A fleet row has none (its pages are panels); an agent's is its live session. `OfflineHubClient` returns no
 * extension tabs by default, so demo builds show none without checking transport.
 *
 * Only https pages are kept, as for an action's link (`isHttpsUrl`), and the Playground tab that names an action
 * instead of a page. A tab that starts a local server first
 * (`startable`) is never a link: ACC has no start control yet, so it says how to start it (`tabStartNote`).
 */
import type { AgentRow, HubClient, HubHost } from '../../hub/index.ts';
import { fill } from '../shared/evalFormat.ts';
import { isHttpsUrl } from './agentActionsModel.ts';
import { ADK_EXT_TAB_START_LOCAL, ADK_EXT_TAB_START_REMOTE } from '../../copy.ts';

/** One tab as the views show it: the fields of a `hub <ext> tabs --json` entry they read. */
export interface TabsHookEntry {
  /** The extension that serves the tab (route 13 only). */
  extension?: string;
  id: string;
  title: string;
  group: 'build' | 'evaluate' | 'ship' | 'operate';
  /** Unset on the Playground tab that names `action` instead. */
  url?: string;
  /** The extension action whose result link the Playground opens (#448). */
  action?: string;
  start?: string;
  replaces?: 'playground';
  embed?: boolean;
  icon?: string;
  /** Its server runs only once `agents-cli hub tabs start` starts it, on the person's machine. */
  startable?: boolean;
}

/** What route 13 needs to know about the row; `extension` keeps only that extension's tabs. */
export type TabsRow = Pick<AgentRow, 'agent' | 'target' | 'fleet' | 'extension'>;

/** `GET /api/v1/agents/{agent}/tabs`: the row's extension tabs. */
export async function listAgentTabs(client: HubClient, row: TabsRow, signal?: AbortSignal): Promise<TabsHookEntry[]> {
  signal?.throwIfAborted();
  const doc = await client.listAgentTabs(row.agent, { target: row.target, ...(row.fleet ? { fleet: row.fleet } : {}) }, signal);
  return (Array.isArray(doc.tabs) ? doc.tabs : [])
    .filter((t) => (typeof t.url === 'string' && isHttpsUrl(t.url)) || (typeof t.action === 'string' && t.replaces === 'playground'))
    // A row an extension returned shows that extension's pages only.
    .filter((t) => !row.extension || t.extension === row.extension)
    .map((t) => ({
      extension: t.extension,
      id: t.id,
      title: t.title,
      group: t.group,
      ...(t.url !== undefined ? { url: t.url } : {}),
      ...(t.action !== undefined ? { action: t.action } : {}),
      embed: t.embed,
      startable: t.startable === true,
      ...(t.icon ? { icon: t.icon } : {}),
      ...(t.replaces ? { replaces: t.replaces } : {}),
    }));
}

/** Why a tab can't open as a link here (it starts a local server first), or null when it can. */
export function tabStartNote(entry: TabsHookEntry, agent: string, host: HubHost): string | null {
  if (!entry.startable) return null;
  // The team instance refuses `hub tabs start` (`403 writes_refused`), and the server would run on its host anyway.
  if (host === 'remote') return fill(ADK_EXT_TAB_START_REMOTE, { title: entry.title });
  return fill(ADK_EXT_TAB_START_LOCAL, { title: entry.title, extension: entry.extension ?? '', tab: entry.id, agent });
}

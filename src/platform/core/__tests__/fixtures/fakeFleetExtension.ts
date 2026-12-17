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
 * Test only: what the hub serves for an extension that runs a fleet of agents, through the same routes and hooks
 * Substrate uses (route 1's rows, route 13's tabs, routes 17 and 18's actions, route 7's traces, routes 19 and 20's
 * panels, route 21's metrics). `FAKE_FLEET` is a
 * second extension core has never heard of; `SUBSTRATE_AS_SERVED` is Substrate as the hub stamps it today, with the
 * old `fleet` and `actor` kinds. Tests render core with each and expect the same screens but for the names.
 * Mirrors cli/tests/fixtures/fake_fleet_extension.
 */
import type { AgentActionsDoc, AgentPanelsDoc, AgentRow, AgentTabsDoc, HubExtensionEntry, HubSession, MetricsDoc, TraceListDoc } from '../../../../hub/index.ts';

export interface ServedExtension {
  /** The extension's name (`extension` on its rows). */
  name: string;
  /** Its manifest's `acc.display_name` (`extension_label` on its rows). */
  label: string;
  target: string;
  kinds: { group: NonNullable<AgentRow['kind']>; agent: NonNullable<AgentRow['kind']> };
  console: string;
}

export const FAKE_FLEET: ServedExtension = {
  name: 'fakefleet',
  label: 'Fake Fleet',
  target: 'fake-fleet',
  kinds: { group: 'group', agent: 'agent' },
  console: 'https://fleet-console.example.com',
};

export const SUBSTRATE_AS_SERVED: ServedExtension = {
  name: 'substrate',
  label: 'Substrate',
  target: 'substrate',
  kinds: { group: 'fleet', agent: 'actor' },
  console: 'https://acli-console.example.run.app',
};

export const FLEET_WHERE = 'acme-prod/us-central1-a/fleet-cluster/fleet-ns';

/** Route 1's rows for the extension: its fleet and two agents, stamped by the hub. */
export function servedRows(ext: ServedExtension): AgentRow[] {
  const cliHints = (name?: string): Readonly<Record<string, string>> => {
    const target = name || '{agent}';
    return {
      connect: `agents-cli ${ext.name} open ${target} --acp`,
      grant_access: `agents-cli ${ext.name} google-access grant --agent ${target}`,
      access_status: `agents-cli ${ext.name} google-access status --agent ${target}`,
      revoke_access: `agents-cli ${ext.name} google-access revoke --agent ${target}`,
      create_prompt: `Use the agents-cli-${ext.name} skill to create a team agent named {agent} (template {template}).`,
    };
  };
  const base = {
    target: ext.target,
    extension: ext.name,
    extension_label: ext.label,
    where: FLEET_WHERE,
    fleet: FLEET_WHERE,
    env: 'prod',
    stage: 'Prod' as const,
    capabilities: ['create_agent', 'fleet_view', 'google_access', 'acp_open'] as const,
  };
  return [
    { ...base, agent: 'fleet-ns', kind: ext.kinds.group, state: '2 agents (1 awake)', state_kind: 'serving', you_can: ['view'], cli_hints: cliHints() },
    {
      ...base,
      agent: 'ivy',
      kind: ext.kinds.agent,
      state: 'awake',
      state_kind: 'serving',
      you_can: ['view', 'chat'],
      harness: 'claude-code',
      attention: '1 approval waiting',
      cli_hints: cliHints('ivy'),
      details: [
        { label: 'Estimated spend', value: '$4.20 of $5', tone: 'warning' },
        { label: 'Last active', value: '2 min ago' },
        { label: 'Owner', value: 'ivy@example.com' },
      ],
    },
    { ...base, agent: 'oak', kind: ext.kinds.agent, state: 'asleep', state_kind: 'inactive', you_can: ['view'], harness: 'adk', cli_hints: cliHints('oak') },
  ];
}

/** Route 1's row for an agent the whole fleet shares (`kind: "team"`), as cli/tests/fixtures/fake_fleet_extension sends it. */
export function servedTeamRow(ext: ServedExtension): AgentRow {
  return {
    target: ext.target,
    extension: ext.name,
    extension_label: ext.label,
    where: FLEET_WHERE,
    fleet: FLEET_WHERE,
    env: 'prod',
    stage: 'Prod',
    agent: 'nightly',
    kind: 'team',
    state: 'ready',
    state_kind: 'serving',
    you_can: ['view'],
    details: [{ label: 'Schedule', value: '0 9 * * 1-5 (UTC)' }],
  };
}

/** Route 13: the agent's session page; the fleet has none (its pages are panels). */
export const servedTabs = (ext: ServedExtension, agent: string): AgentTabsDoc => ({
  schema: 'agent-tabs/v1',
  agent,
  serving: ext.name,
  replaced: [],
  tabs: [
    // The fleet's pages are panels; an agent has its session page (boxes style).
    ...(agent === 'fleet-ns'
      ? []
      : [{ extension: ext.name, scope: 'user' as const, id: 'session', title: 'Session', group: 'operate' as const, url: `${ext.console}/s/${agent}/`, embed: false, startable: false }]),
  ],
  notes: [],
});

/** Route 13 when the extension marks an agent's session `replaces: playground`, as Substrate's hook does. */
export const servedTabsReplacingPlayground = (ext: ServedExtension, agent: string): AgentTabsDoc => {
  const doc = servedTabs(ext, agent);
  if (agent === 'fleet-ns') return doc;
  return { ...doc, replaced: ['playground'], tabs: doc.tabs.map((t) => (t.id === 'session' ? { ...t, replaces: 'playground' as const } : t)) };
};

/**
 * Route 13 when the extension's Playground names its Open action instead of a page, as Substrate's hook does
 * for an agent on an https console: ACC runs Open as the person and opens the link it returns.
 */
export const servedTabsWithPlaygroundAction = (ext: ServedExtension, agent: string): AgentTabsDoc => {
  const doc = servedTabs(ext, agent);
  if (agent === 'fleet-ns') return doc;
  const session = { extension: ext.name, scope: 'user' as const, id: 'session', title: 'Session', group: 'operate' as const, embed: false, startable: false };
  return { ...doc, replaced: ['playground'], tabs: doc.tabs.map((t) => (t.id === 'session' ? { ...session, replaces: 'playground' as const, action: 'open' } : t)) };
};

/** Route 18's answer to Open: a one-time link to the agent's live UI on the extension's origin. */
export const servedOpenLink = (ext: ServedExtension, agent: string) => `${ext.console}/u/${agent}/?link=once`;

/** The templates Add an agent takes, as the fleet's Templates page lists them, and what the dialog calls them. */
export const SERVED_TEMPLATES = ['basic', 'research'];
export const SERVED_TEMPLATE_LABELS: Record<string, string> = { basic: 'Basic', research: 'Research' };

/**
 * Route 17: the fleet row's own actions. Adding an agent named in free text is for everyone, marked primary,
 * and for the Builder entry, as Substrate marks New agent; pausing the fleet is for its admins, for the Manager
 * entry, as Substrate's Pause fleet.
 */
const groupActions = (ext: ServedExtension, agent: string, admin: boolean): AgentActionsDoc => ({
  schema: 'agent-actions/v1',
  agent,
  notes: [],
  actions: [
    {
      extension: ext.name,
      id: 'add-agent',
      title: 'Add an agent',
      destructive: false,
      result: 'url',
      primary: true,
      entry: 'builder',
      params: [
        { name: 'name', required: true, text: true, max_length: 31, pattern: '[a-z0-9][a-z0-9-]{0,30}', placeholder: 'agent-name', label: 'Agent name' },
        { name: 'template', required: false, choices: SERVED_TEMPLATES, label: 'Template', labels: SERVED_TEMPLATE_LABELS },
      ],
    },
    ...(admin
      ? [{ extension: ext.name, id: 'pause-fleet', title: 'Pause fleet', destructive: true, confirm: 'Pause every agent?', result: 'state' as const, entry: 'manager' as const, params: [] }]
      : []),
  ],
});

/** Route 17: what the person may do to the agent. */
const agentActions = (ext: ServedExtension, agent: string): AgentActionsDoc => ({
  schema: 'agent-actions/v1',
  agent,
  notes: [],
  actions: [
    { extension: ext.name, id: 'open', title: 'Open', destructive: false, result: 'url', params: [] },
    { extension: ext.name, id: 'suspend', title: 'Suspend', destructive: false, result: 'state', params: [] },
    // A free-text param, as a pause reason or a task instruction would be.
    {
      extension: ext.name,
      id: 'note',
      title: 'Leave a note',
      destructive: false,
      result: 'state',
      params: [{ name: 'note', required: true, text: true, max_length: 200, placeholder: 'What the next person should know' }],
    },
  ],
});

/** Route 17: an agent's actions, or the fleet row's own (an admin's with Pause fleet). */
export const servedActions = (ext: ServedExtension, agent: string, { admin = false } = {}): AgentActionsDoc =>
  agent === 'fleet-ns' ? groupActions(ext, agent, admin) : agentActions(ext, agent);

/** Route 7: the agent's stored trajectories; `source` is the extension's name, as the hub sets it. */
export const servedTraces = (ext: ServedExtension, agent: string, start: string): TraceListDoc => ({
  schema: 'trace-list/v1',
  agent,
  source: ext.name,
  content_captured: true,
  bigquery_provisioned: false,
  traces: [{ id: `${agent}-run-1`, start, status: 'unknown', source: 'deployed', steps: 3 }],
  notes: [],
});

/** Where each page shows (`placement`), as cli/tests/fixtures/fake_fleet_extension places them. */
export const BUILDER_PLACEMENT = { mode: 'builder' } as const;
export const MANAGER_PLACEMENT = { mode: 'manager' } as const;
export const AGENT_PLACEMENT = { mode: 'agent', group: 'operate' } as const;

/**
 * Route 3's `extension_entries` for the extension, as its manifest declares them (`acc.entries`): a Builder entry after
 * Search and a Manager entry after Fleet health and Fleet.
 */
export const servedEntries = (ext: ServedExtension): HubExtensionEntry[] => [
  { extension: ext.name, label: ext.label, mode: 'builder', placement: { group: 'home', after: 'home' } },
  { extension: ext.name, label: ext.label, mode: 'manager', placement: { group: 'home' } },
];

/** Route 3 as a signed-in local hub sends it, with the extension's entries (a literal: the fixture client's own session reads its whole agents list). */
export const servedSession = (ext: ServedExtension, entries: HubExtensionEntry[] = servedEntries(ext)): HubSession => ({
  schema: 'hub-session/v1',
  host: 'local',
  signed_in: true,
  credential_source: 'adc_user',
  email: 'you@example.com',
  catalog_projects: ['acme-prod'],
  capabilities: { cloud_writes: true },
  extension_entries: entries,
  notes: [],
});

/**
 * Route 19: the row's panels (its own read pages). The fleet row's My usage and Templates for everyone (its Builder
 * entry), plus Audit and Tasks and approvals for one of its admins (its Manager entry), as Substrate lists its
 * admin-only pages; an agent's Budget and Activity (its agent tab).
 */
export const servedPanels = (ext: ServedExtension, agent: string, { admin = false } = {}): AgentPanelsDoc => ({
  schema: 'agent-panels/v1',
  agent,
  extension: ext.name,
  panels:
    agent === 'fleet-ns'
      ? [
          // My usage first, as Substrate lists it: the entry opens on the first page.
          { extension: ext.name, id: 'usage', title: 'My usage', placement: BUILDER_PLACEMENT, overview: true as const },
          { extension: ext.name, id: 'templates', title: 'Templates', placement: BUILDER_PLACEMENT },
          ...(admin
            ? [
                { extension: ext.name, id: 'audit', title: 'Audit', placement: MANAGER_PLACEMENT, overview: true as const },
                { extension: ext.name, id: 'tasks', title: 'Tasks and approvals', placement: MANAGER_PLACEMENT },
              ]
            : []),
        ]
      : [
          // Both marked for the Overview, as Substrate and cli/tests/fixtures/fake_fleet_extension mark them.
          { extension: ext.name, id: 'budget', title: 'Budget', placement: AGENT_PLACEMENT, overview: true as const },
          { extension: ext.name, id: 'activity', title: 'Activity', placement: AGENT_PLACEMENT, overview: true as const },
        ],
  panel: null,
  notes: [],
});

/**
 * Route 20: one panel's body, as blocks core checked. Audit and Tasks and approvals are for the fleet's admins: for
 * anyone else the hook refuses them, and the hub sends no body with the hook's sentence as a note.
 */
export const servedPanel = (ext: ServedExtension, agent: string, id: string, { admin = false } = {}): AgentPanelsDoc =>
  (id === 'tasks' || id === 'audit') && !admin ? refusedPanel(ext, agent, id) : panelBody(ext, agent, id);

const refusedPanel = (ext: ServedExtension, agent: string, id: string): AgentPanelsDoc => ({
  schema: 'agent-panels/v1',
  agent,
  extension: ext.name,
  panels: [],
  panel: null,
  notes: [`Skipped panel ${id} of extension ${ext.name}: ${id === 'tasks' ? 'Tasks and approvals' : 'Audit'} is for the fleet's admins; ask an admin of fleet ${agent}`],
});

const panelBody = (ext: ServedExtension, agent: string, id: string): AgentPanelsDoc => ({
  schema: 'agent-panels/v1',
  agent,
  extension: ext.name,
  panels: [],
  panel:
    id === 'budget'
      ? {
          extension: ext.name,
          id: 'budget',
          title: 'Budget',
          updated: '2026-11-05T10:00:00Z',
          blocks: [
            { type: 'meter', title: 'Agent budget', label: 'Model spend', value: 4.2, max: 5, unit: 'USD', tone: 'warning', detail: '$4.20 of $5.00 (84%).' },
            { type: 'notice', tone: 'warning', text: 'Past the soft alert.' },
            { type: 'kv', title: 'Usage', items: [{ label: 'Tokens', value: '4,200 (3,000 in, 1,200 out)' }, { label: 'Model', value: 'gemini-2.5-pro' }] },
          ],
        }
      : id === 'activity'
        ? {
            extension: ext.name,
            id: 'activity',
            title: 'Activity',
            blocks: [{ type: 'timeline', items: [{ time: '2026-11-05T09:00:00Z', title: 'Woke', detail: `${agent} woke`, tone: 'neutral' }] }],
          }
        : id === 'templates'
          ? {
              extension: ext.name,
              id: 'templates',
              title: 'Templates',
              blocks: [
                {
                  type: 'table',
                  columns: ['Template', 'What it is'],
                  rows: [
                    ['Basic', 'A plain agent'],
                    ['Research', 'An agent that searches'],
                    ['Retired', 'No longer offered'],
                  ],
                  // Add an agent takes the template's id, which the table doesn't show; retired is not one of its choices, so that row has no button.
                  row_keys: ['basic', 'research', 'retired'],
                  action: { id: 'add-agent', param: 'template' },
                },
              ],
            }
          : id === 'usage'
          ? {
              extension: ext.name,
              id: 'usage',
              title: 'My usage',
              blocks: [
                { type: 'meter', title: 'Awake now', label: 'Agents awake', value: 1, max: 2, tone: 'positive' },
                { type: 'table', title: 'By person', columns: ['Person', 'Last 30 days'], rows: [['ivy@example.com', '$1.25']] },
                {
                  type: 'table',
                  title: 'By agent',
                  columns: ['Agent', 'Today'],
                  rows: [['ivy', '$0.50'], ['oak', '$0.25'], ['ivy', '$0.10'], ['Everyone else', '$0.05']],
                  row_links: [{ agent: 'ivy' }, { agent: 'oak' }, { agent: 'ivy', page: 'traces' }, null],
                },
                {
                  type: 'table',
                  title: 'By harness',
                  columns: ['Harness', 'Today'],
                  rows: [['adk', '$0.60']],
                  row_links: [null],
                },
              ],
            }
          : id === 'audit'
            ? {
                extension: ext.name,
                id: 'audit',
                title: 'Audit',
                blocks: [{ type: 'timeline', items: [{ time: '2026-11-05T09:30:00Z', title: 'Task started', detail: 'ivy: started by ivy@example.com' }] }],
              }
            : id === 'tasks'
              ? {
                  extension: ext.name,
                  id: 'tasks',
                  title: 'Tasks and approvals',
                  blocks: [
                    {
                      type: 'table',
                      title: 'Waiting',
                      columns: ['Asks', 'Agent'],
                      rows: [['push to main', 'ivy']],
                      // A row opens the agent's trace that waits, in ACC.
                      row_links: [{ agent: 'ivy', page: 'traces', trace: 'ivy-run-1' }],
                    },
                  ],
                }
              : null,
  notes: [],
});

/**
 * Route 21: the extension's metrics for the week as the hub merges them, read as a member (their own agent ivy and the
 * team agent nightly), or as an admin (oak too), as cli/tests/fixtures/fake_fleet_extension sends them.
 */
export function servedMetrics(ext: ServedExtension, { admin = false } = {}): MetricsDoc {
  const row = (agent: string, values: Record<string, number>) => ({ agent, env: null, extension: ext.name, fleet: FLEET_WHERE, values });
  const rows = [
    row('ivy', { spend: 1.25, tokens: 4200, wakes: 3 }),
    row('nightly', { spend: 0.4, tokens: 900, runs: 5 }),
    ...(admin ? [row('oak', { spend: 2, tokens: 6000, wakes: 1 })] : []),
  ];
  const total = (id: string) => rows.reduce((sum, r) => sum + (r.values[id as keyof typeof r.values] ?? 0), 0);
  const metric = (id: string, label: string, unit: 'usd' | 'tokens' | 'count', aggregate: 'sum' | 'latest') => ({
    id,
    label,
    unit,
    aggregate,
    total: total(id),
    sources: [{ extension: ext.name, label: ext.label, fleet: FLEET_WHERE, total: total(id) }],
  });
  return {
    schema: 'metrics/v1',
    window: '7d',
    metrics: [metric('spend', 'Spend', 'usd', 'sum'), metric('tokens', 'Tokens', 'tokens', 'sum'), metric('runs', 'Runs', 'count', 'sum'), metric('wakes', 'Wakes to date', 'count', 'latest')],
    rows,
    notes: [],
  };
}

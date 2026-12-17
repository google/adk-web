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
 * The ask layer's one resolver (Oct 22, problem 7; docs/oct22/requirements.md R8; research/oct22/ask-without-chatbot.md
 * §3). Language in, places out: `resolveAsk("billing sessions today")` returns destinations, each a route, a query
 * (`app`, and the filter as `ask` chips), what was understood ("Read as") and the real `agents-cli` command that reads
 * or acts on the same thing. Deterministic parse over ACC's routes, HubClient agents, and mode/read-only state.
 */
import { ROUTES } from '../../routes.ts';
import { ACC_EXTENSIONS_GLYPH, ADK_TRACES_GLYPH } from '../../platform/core/glyphs.ts';
import {
  ACC_ASK_ACTION_ADD_AGENT,
  ACC_ASK_DETAIL_COPIES,
  ACC_ASK_DETAIL_OPENS_DATASETS,
  ACC_ASK_DETAIL_OPENS_DEPLOY,
  ACC_ASK_DETAIL_OPENS_RUN,
  ACC_ASK_DETAIL_READ_ONLY,
  ACC_ASK_DETAIL_SAMPLE_AGENT,
  ACC_ASK_PROD_SCOPE,
  ACC_ASK_READ_ADD_AGENT,
  ACC_ASK_READ_DEPLOY,
  ACC_ASK_READ_EVAL_SET,
  ACC_ASK_READ_NEW_SESSION,
  ACC_ASK_READ_RUN_EVALS,
  ACC_NAV_ALERTS,
  ACC_NAV_COST,
  ACC_NAV_EVAL_COVERAGE,
  ACC_NAV_EVAL_TRENDS,
  ACC_NAV_EXTENSIONS_FOOT,
  ACC_NAV_PRODUCTION_HEALTH,
  ACC_OVERVIEW_NAV,
  ACC_TOP_NAV_FLEET_OVERVIEW,
  ACC_TOP_NAV_NEW_VIEW,
  ACC_W3_ASK_DETAIL_EXTENSION,
  ADK_NAV_DATASETS,
  ADK_NAV_DEPLOYMENTS,
  ADK_NAV_EVAL_RUNS,
  ADK_NAV_HOME,
  ADK_NAV_LOGS,
  ADK_NAV_MONITORING,
  ADK_NAV_PLAYGROUND,
  ADK_NAV_TRACES,
  accAskActionDeploy,
  accAskActionEvalSet,
  accAskActionNewSession,
  accAskActionRunEvals,
  accAskActionRunEvalsMany,
  accAskCountAgents,
  accAskSearchFleet,
  accW3AskDetailEntry,
} from '../../copy.ts';
import { ADK_NAV_INSPECTOR } from '../../copy/inspector.ts';
import { modeOfPath, type Mode } from '../../platform/shared/mode.ts';
import { MARKETPLACE_CATALOG } from '../../platform/extensions/marketplace.ts';
import { extensionEntryRoute, type TopEntry } from '../../platform/extensions/extensionEntries.ts';
import { deployTargetOf } from '../../platform/core/state.ts';
import { askAgentPredicate, type AskAgent, type AskFleet } from '../../platform/ask/askFilters.ts';
import { ACC_ASK_PARAM,
  askChip,
  askChipLabel,
  askChipsFor,
  askChipText,
  askNormalizeChips,
  encodeAskChips,
  type AskChip,
  type AskSurface,
} from '../../platform/ask/askChips.ts';
import { getAllViews, resolveViewIcon } from '../../platform/views/index.ts';
import { ACC_SOURCES_PAGE_TITLE } from '../../copy.ts';

// Destinations (aligned to T's ROUTES, ADK_NAV_MODULES, and ADK_MANAGER_MODULES; excludes retired /sessions, /logs, /gates, Manager Govern)

type AskPageId =
  | 'home'
  | 'overview'
  | 'inspector'
  | 'playground'
  | 'eval-runs'
  | 'datasets'
  | 'deployments'
  | 'traces'
  | 'monitoring'
  | 'settings'
  | 'sources'
  | 'new-view'
  | 'fleet'
  | 'alerts'
  | 'production-health'
  | 'cost'
  | 'eval-trends'
  | 'eval-coverage';

interface AskPage {
  id: AskPageId;
  route: string;
  /** Focus group id for Manager Home `/fleet?focus=<id>` targets. */
  focus?: string;
  label: string;
  /** Spoken and typed names, longest first when matched. */
  words: string[];
  /** Agent pages sit under `/agents/<app>`. */
  agent: boolean;
  /** Lists that read `ask` chips. */
  surface?: AskSurface;
  icon: string;
  /** Real `agents-cli` command for this destination; `{a}` is replaced with the agent name. */
  cli: string;
}

const ASK_PAGES: readonly AskPage[] = [
  {
    id: 'fleet',
    route: ROUTES.DEV_TOOLS_ADK_FLEET,
    label: ACC_TOP_NAV_FLEET_OVERVIEW,
    words: ['fleet overview', 'fleet', 'organization', 'org', 'all agents', 'every agent', 'enterprise'],
    agent: false,
    surface: 'fleet',
    icon: 'hub',
    cli: 'agents-cli deployments list',
  },
  {
    id: 'home',
    route: ROUTES.DEV_TOOLS_ADK_HOME,
    label: ADK_NAV_HOME,
    words: ['my agents', 'home'],
    agent: false,
    surface: 'agents',
    icon: 'home',
    cli: 'agents-cli hub serve',
  },
  {
    id: 'settings',
    route: ROUTES.DEV_TOOLS_ADK_EXTENSIONS,
    label: ACC_NAV_EXTENSIONS_FOOT,
    words: ['extensions', 'extension', 'marketplace', 'integrations', 'settings'],
    agent: false,
    icon: ACC_EXTENSIONS_GLYPH,
    cli: 'agents-cli extension list',
  },
  {
    id: 'sources',
    route: ROUTES.DEV_TOOLS_ADK_SOURCES,
    label: ACC_SOURCES_PAGE_TITLE,
    words: ['data sources', 'sources', 'google cloud', 'gcp', 'cloud project', 'apis', 'services', 'connect cloud'],
    agent: false,
    icon: 'database',
    cli: 'agents-cli sources status',
  },
  {
    id: 'new-view',
    route: ROUTES.DEV_TOOLS_ADK_NEW_VIEW,
    label: ACC_TOP_NAV_NEW_VIEW,
    words: ['new view', 'create view', 'custom view'],
    agent: false,
    icon: 'add_2',
    cli: '',
  },
  {
    id: 'overview',
    route: ROUTES.DEV_TOOLS_ADK_AGENT_OVERVIEW,
    label: ACC_OVERVIEW_NAV,
    words: ['overview', 'agent card', 'summary', 'status'],
    agent: true,
    icon: 'dashboard',
    cli: 'agents-cli deployments list',
  },
  {
    id: 'inspector',
    route: ROUTES.DEV_TOOLS_ADK_INSPECTOR,
    label: ADK_NAV_INSPECTOR,
    words: ['inspector', 'inspect', 'capabilities', 'graph', 'tools'],
    agent: true,
    icon: 'account_tree',
    cli: 'agents-cli info',
  },
  {
    id: 'playground',
    route: ROUTES.DEV_TOOLS_ADK_PLAYGROUND,
    label: ADK_NAV_PLAYGROUND,
    words: ['playground', 'chat with', 'talk to', 'chat'],
    agent: true,
    icon: 'forum',
    cli: 'agents-cli ui',
  },
  {
    id: 'traces',
    route: ROUTES.DEV_TOOLS_ADK_TRACES,
    label: ADK_NAV_TRACES,
    // Retired Sessions words land on Traces Threads.
    words: ['conversations', 'conversation', 'sessions', 'session', 'threads', 'thread', 'traces', 'trace', 'chats'],
    agent: true,
    surface: 'sessions',
    icon: ADK_TRACES_GLYPH,
    cli: 'agents-cli ui',
  },
  {
    id: 'eval-runs',
    route: ROUTES.DEV_TOOLS_ADK_EVAL_RUNS,
    label: ADK_NAV_EVAL_RUNS,
    words: ['eval runs', 'eval run', 'eval results', 'evaluations', 'evals', 'eval', 'pass rate', 'scores'],
    agent: true,
    icon: 'fact_check',
    cli: 'agents-cli eval runs list --agent {a}',
  },
  {
    id: 'datasets',
    route: ROUTES.DEV_TOOLS_ADK_DATASETS,
    label: ADK_NAV_DATASETS,
    words: ['datasets', 'dataset', 'eval sets', 'eval set', 'test cases'],
    agent: true,
    icon: 'dataset',
    cli: 'agents-cli eval dataset list',
  },
  {
    id: 'deployments',
    route: ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS,
    label: ADK_NAV_DEPLOYMENTS,
    // Retired Logs words land on Deployments Logs.
    words: ['deployments', 'deployment', 'deploys', 'releases', 'revisions', 'versions', 'logs', 'log'],
    agent: true,
    icon: 'rocket_launch',
    cli: 'agents-cli deployments list',
  },
  {
    id: 'monitoring',
    route: ROUTES.DEV_TOOLS_ADK_MONITORING,
    label: ADK_NAV_MONITORING,
    words: ['monitoring', 'metrics', 'latency', 'traffic', 'charts'],
    agent: true,
    icon: 'monitoring',
    cli: 'agents-cli deployments list',
  },
  {
    id: 'alerts',
    route: ROUTES.DEV_TOOLS_ADK_FLEET,
    focus: 'alerts',
    label: ACC_NAV_ALERTS,
    words: ['alerts', 'alert', 'incidents'],
    agent: false,
    icon: 'notifications',
    cli: 'agents-cli deployments list',
  },
  {
    id: 'production-health',
    route: ROUTES.DEV_TOOLS_ADK_FLEET,
    focus: 'production-health',
    label: ACC_NAV_PRODUCTION_HEALTH,
    words: ['production health', 'prod health', 'slo'],
    agent: false,
    icon: 'monitoring',
    cli: 'agents-cli deployments list',
  },
  {
    id: 'cost',
    route: ROUTES.DEV_TOOLS_ADK_FLEET,
    focus: 'cost',
    label: ACC_NAV_COST,
    words: ['cost and budgets', 'cost', 'budgets', 'budget'],
    agent: false,
    icon: 'attach_money',
    cli: 'agents-cli deployments list',
  },
  {
    id: 'eval-trends',
    route: ROUTES.DEV_TOOLS_ADK_FLEET,
    focus: 'eval-trends',
    label: ACC_NAV_EVAL_TRENDS,
    words: ['eval trends', 'trends', 'regressions'],
    agent: false,
    icon: 'trending_up',
    cli: 'agents-cli eval runs summary',
  },
  {
    id: 'eval-coverage',
    route: ROUTES.DEV_TOOLS_ADK_FLEET,
    focus: 'eval-coverage',
    label: ACC_NAV_EVAL_COVERAGE,
    words: ['eval coverage', 'coverage'],
    agent: false,
    icon: 'fact_check',
    cli: 'agents-cli eval dataset list',
  },
];

const askPage = (id: AskPageId) => ASK_PAGES.find((p) => p.id === id)!;

// Results

type AskTokenRole = 'page' | 'agent' | 'scope' | 'time' | 'filter' | 'action' | 'text' | 'ignored' | 'unparsed';

/** One piece of "Read as": what a run of words was understood as. */
export interface AskToken {
  role: AskTokenRole;
  label: string;
  guessed?: boolean;
}

type AskResultKind = 'go' | 'action' | 'agent' | 'page';
type AskAction = 'run-evals' | 'deploy' | 'eval-set' | 'new-session' | 'add-agent';

export interface AskResult {
  id: string;
  kind: AskResultKind;
  /** "billing_assistant · Traces · Today". */
  title: string;
  /** A muted fact at the row's end: a count, what an action opens. */
  detail?: string;
  icon: string;
  route: string;
  /** The query the destination gets (`app`, `ask`); an empty value drops a parameter. */
  query: Record<string, string>;
  chips: AskChip[];
  /** The same read as a real `agents-cli` command (a coding agent's twin of the click). */
  cli: string;
  /** Route and query, decoded, for display and copy. */
  path: string;
  /** The agent it lands on, when it lands on one. */
  agent?: string;
  /** Switches to `agent` on the current tab (or Overview when not on a detailed tab) rather than an explicit page. */
  agentSwitch?: boolean;
  /** Changes an agent: never runs silently from the bar; respects `readOnly`. */
  mutates?: boolean;
  action?: AskAction;
  /** Copies the command instead of navigating (multi-agent actions, or read-only Manager/remote locks). */
  copyOnly?: boolean;
  /** Matching agents on a fleet surface. */
  count?: number;
}

export interface AskResolution {
  text: string;
  /** "Read as", in the order the words came. */
  read: AskToken[];
  results: AskResult[];
  confident: boolean;
  unparsed: string[];
}

export interface AskContext {
  fleet: AskFleet;
  mode: Mode;
  readOnly: boolean;
  /** The agent in scope (the path's agent, the command bar's scope chip). */
  scope?: string;
  /** The agent currently open in the URL (`/agents/<app>/...`), if any. */
  currentAgent?: string;
  /**
   * The current detailed tab path under `/agents/<app>` (such as `/playground`, `/deployments`, `/ext/...`),
   * or undefined on Home, Fleet, or an agent's Overview. Switching agents without naming a page keeps this tab.
   */
  currentAgentPath?: string;
  /** Real HubClient agents (non-sample); others in the fleet are samples. */
  realAgents: readonly string[];
  /** Agents opened lately, newest first: the default when a page needs one and none is named. */
  recentAgents?: readonly string[];
  /** Fleet-level `acc.entries` declared by installed extensions for Builder/Manager modes. */
  extensionEntries?: readonly TopEntry[];
}

/** Whether navigating to `path` stays inside `mode` without switching between Builder and Manager views. */
export function isAskPathAllowedInMode(path: string, mode: Mode): boolean {
  const pathname = path.split('?')[0] || '/';
  // Unified Home links directly to Fleet overview (/fleet) and its detail tables (/fleet-detail/*).
  if (
    mode === 'builder' &&
    (pathname === ROUTES.DEV_TOOLS_ADK_FLEET ||
      pathname.startsWith(`${ROUTES.DEV_TOOLS_ADK_FLEET}/`) ||
      pathname === ROUTES.DEV_TOOLS_ADK_FLEET_DETAIL ||
      pathname.startsWith(`${ROUTES.DEV_TOOLS_ADK_FLEET_DETAIL}/`))
  ) {
    return true;
  }
  const owner = modeOfPath(pathname);
  if (owner && owner !== mode) return false;
  if (mode === 'manager' && pathname === ROUTES.DEV_TOOLS_ADK_HOME) {
    const view = new URL(path, 'http://x').searchParams.get('view');
    if (view === 'agents' || view === 'builder') return false;
  }
  return true;
}

const listPageForMode = (mode: Mode): AskPage => askPage(mode === 'manager' ? 'fleet' : 'home');

function pagesForMode(mode: Mode): readonly AskPage[] {
  return ASK_PAGES.flatMap((p) => {
    if (p.agent) return [p];
    if (mode === 'builder') {
      if (p.id === 'home') return [{ ...p, words: [...p.words, 'all agents', 'every agent'] }];
      if (p.id === 'fleet') {
        return [{ ...p, words: p.words.filter((w) => w !== 'all agents' && w !== 'every agent') }];
      }
      return isAskPathAllowedInMode(p.route, 'builder') ? [p] : [];
    }
    if (p.id === 'fleet') return [{ ...p, words: [...p.words, 'home'] }];
    return isAskPathAllowedInMode(p.route, 'manager') ? [p] : [];
  });
}

// Parsing

interface Parse {
  agents: string[];
  fleetAgent?: AskAgent;
  page?: AskPage;
  action?: AskAction;
  askedLogs?: boolean;
  chips: AskChip[];
  /** Production named on a page that already reads production. */
  prodScope?: boolean;
  tokens: { at: number; token: AskToken }[];
  rest: string[];
}

const STOP = new Set(
  'show me take go to the a an of for with in on at and or all please open find list get view see pull up bring display agents agent that which who are is was were have has had from what whats where there their our any some now just only can you i want need let lets s about page tab screen jump navigate check look give everything things ones them those these this it do does whose running run'.split(
    ' ',
  ),
);

const normalize = (text: string) =>
  ` ${text
    .toLowerCase()
    .replace(/[’']s\b/g, '')
    .replace(/[’']/g, '')
    .replace(/&/g, ' and ')
    .replace(/_/g, ' ')
    .replace(/[^a-z0-9$.%<>@\- ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()} `;

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const money = (n: string, unit?: string) => {
  const v = Number(n);
  const u = (unit ?? '').trim();
  return Math.round(u === 'k' || u === 'thousand' ? v * 1000 : u === 'm' || u === 'million' ? v * 1_000_000 : v);
};

interface FleetIndex {
  agentsRef: readonly AskAgent[];
  /** Sample agents by their name's first word, for whole-name matches in a phrase. */
  byFirst: Map<string, AskAgent[]>;
  /** Owners, lowercased name → name. */
  people: Map<string, string>;
  /** Longest first, so "Accounts Payable" wins over a shorter team inside it. */
  teams: string[];
}
let cachedIndex: FleetIndex | null = null;
function indexOf(fleet: AskFleet): FleetIndex {
  if (cachedIndex?.agentsRef === fleet.agents) return cachedIndex;
  const byFirst = new Map<string, AskAgent[]>();
  const people = new Map<string, string>();
  for (const a of fleet.agents) {
    const first = a.name.split(/[_\-]/)[0];
    const list = byFirst.get(first);
    if (list) list.push(a);
    else byFirst.set(first, [a]);
    if (a.owner) people.set(a.owner.toLowerCase(), a.owner);
  }
  cachedIndex = {
    agentsRef: fleet.agents,
    byFirst,
    people,
    teams: [...fleet.teams].sort((a, b) => b.length - a.length),
  };
  return cachedIndex;
}

function parseAsk(text: string, ctx: AskContext): Parse {
  let s = normalize(text);
  const tokens: Parse['tokens'] = [];
  const placed: { at: number; chip: AskChip }[] = [];
  const out: Parse = { agents: [], chips: [], tokens, rest: [] };

  /** Finds a pattern, blanks its words (so nothing reads them twice) and returns the match. */
  const take = (re: RegExp): RegExpExecArray | null => {
    const m = new RegExp(re.source, re.flags.replace('g', '')).exec(s);
    if (!m) return null;
    s = s.slice(0, m.index) + ' '.repeat(m[0].length) + s.slice(m.index + m[0].length);
    return m;
  };
  const w = (alts: string) => new RegExp(`(?<= )(?:${alts})(?= )`);
  const note = (m: RegExpExecArray, token: AskToken) => tokens.push({ at: m.index, token });
  const addChip = (m: RegExpExecArray, field: string, op: Parameters<typeof askChip>[1], value: string, guessed?: boolean) => {
    const c = askChip(field, op, value, guessed);
    placed.push({ at: m.index, chip: c });
    note(m, {
      role: field === 'time' ? 'time' : 'filter',
      label: c.label,
      guessed,
    });
  };

  // Actions first: "run evals" must not read as the Eval runs page, "eval set from" not as Datasets.
  let m: RegExpExecArray | null;
  if ((m = take(w('(?:make|create|build|turn(?: these)?(?: into)?)(?: an?)? eval sets?(?: from| out of| of)?|eval sets? from'))))
    ((out.action = 'eval-set'), note(m, { role: 'action', label: ACC_ASK_READ_EVAL_SET }));
  else if ((m = take(w('(?:run|start|kick off|rerun|re-run)(?: the| an?)? evals?(?: runs?)?(?: on| for)?'))))
    ((out.action = 'run-evals'), note(m, { role: 'action', label: ACC_ASK_READ_RUN_EVALS }));
  else if ((m = take(/^ (?:deploy|ship|release|promote)(?: to (?:production|prod))? /)))
    ((out.action = 'deploy'), note(m, { role: 'action', label: ACC_ASK_READ_DEPLOY }));
  else if ((m = take(w('(?:new|start an?|open an?) (?:session|chat|conversation)(?: with)?'))))
    ((out.action = 'new-session'), note(m, { role: 'action', label: ACC_ASK_READ_NEW_SESSION }));
  else if ((m = take(w('(?:add|register)(?: an?)? agent(?: to (?:the )?hub)?|hub add'))))
    ((out.action = 'add-agent'), note(m, { role: 'action', label: ACC_ASK_READ_ADD_AGENT }));

  // The viewer's own agents.
  if ((m = take(w('owned by me|that i own|i own|my own agents|my agents|mine|my')))) addChip(m, 'owner', 'is', 'me');

  // Team before agent, so "billing team" reads as a team if present in fleet.
  const { teams, byFirst, people } = indexOf(ctx.fleet);
  for (const team of teams) {
    const t = esc(normalize(team).trim());
    const multi = t.includes(' ');
    const re = multi ? w(`(?:the )?${t}(?: team)?|team ${t}`) : w(`(?:the )?${t} (?:team|agents)|team ${t}`);
    if ((m = take(re))) addChip(m, 'team', 'is', team);
  }

  // Real HubClient agents: full names first (longest first so `billing_assistant_v2` beats `billing_assistant`),
  // then non-stop first-word shortcuts so an agent like `agent_assist_copilot` never steals `_agent` from `order_edit_agent`.
  const sortedReal = [...ctx.realAgents].sort((a, b) => b.length - a.length);
  for (const name of sortedReal) {
    const words = name.split(/[_\-]+/).map((p) => p.toLowerCase());
    if ((m = take(w(esc(words.join(' ')))))) {
      out.agents.push(name);
      note(m, { role: 'agent', label: name });
    }
  }
  for (const name of sortedReal) {
    if (out.agents.includes(name)) continue;
    const words = name.split(/[_\-]+/).map((p) => p.toLowerCase());
    if (!words[0] || STOP.has(words[0])) continue;
    const alts = [`${esc(words[0])} (?:agent|bot|assistant)`, esc(words[0])];
    if ((m = take(w(alts.join('|'))))) {
      out.agents.push(name);
      note(m, { role: 'agent', label: name });
    }
  }
  // A sample agent named in full ("catalog enrichment swarm").
  for (const word of new Set(s.trim().split(' '))) {
    const found = (byFirst.get(word) ?? [])
      .filter((a) => !ctx.realAgents.includes(a.name) && /[_\-]/.test(a.name))
      .sort((a, b) => b.name.length - a.name.length)
      .find((a) => s.includes(` ${a.name.replace(/[_\-]+/g, ' ')} `));
    if (found && (m = take(w(esc(found.name.replace(/[_\-]+/g, ' ')))))) {
      out.fleetAgent = found;
      note(m, { role: 'agent', label: found.name });
      break;
    }
  }

  // Session & eval filters.
  if ((m = take(w('(?:eval )?pass rate (?:below|under|less than) (\\d+)%?|evals? (?:below|under) (\\d+)%?'))))
    addChip(m, 'pass', '<', String(Number(m[1] ?? m[2]) / 100));
  else if ((m = take(w('(?:failing|failed|low|poor|bad) (?:evals?|eval runs?|pass rates?)|evals? (?:failing|failed)'))))
    addChip(m, 'pass', '<', '0.8', true);
  if ((m = take(w('(?:with )?(?:no|without|missing|zero|lacking)(?: any)? evals?(?: sets?)?|never (?:been )?evaluated|not evaluated|unevaluated|untested'))))
    addChip(m, 'evals', 'is', 'none');
  else if ((m = take(w('(?:with|has|have|that have) evals?|evaluated')))) addChip(m, 'evals', 'is', 'some');

  // Money.
  const spendWords = '(?:(?:spend|spending|spent|cost|costs|costing|that cost) )?';
  const perMonth = '(?: (?:a|per|this) month| monthly)?';
  if (
    (m = take(
      w(
        `${spendWords}(?:over|above|more than|greater than|exceeding|at least|>) ?\\$? ?(\\d+(?:\\.\\d+)?) ?(k|thousand|m|million)?(?: dollars| usd)?${perMonth}`,
      ),
    ))
  )
    addChip(m, 'spend', '>', String(money(m[1], m[2])));
  if ((m = take(w(`${spendWords}(?:under|below|less than|<) ?\\$? ?(\\d+(?:\\.\\d+)?) ?(k|thousand|m|million)?(?: dollars| usd)?${perMonth}`))))
    addChip(m, 'spend', '<', String(money(m[1], m[2])));
  if ((m = take(w('over (?:their |the |our )?budget|blowing (?:up )?(?:our |the )?budget|breaking (?:the )?budget'))))
    addChip(m, 'spend', '>', '10000');
  else if ((m = take(w('most expensive|top spenders|big spenders|expensive|costly|costs the most')))) addChip(m, 'spend', '>', '5000', true);

  // Policy / ADK facts.
  if (
    (m = take(
      w(
        '(?:(?:old|older|outdated|out of date|out-of-date|stale|legacy) adk(?: versions?)?)|adk (?:versions? )?(?:below|under|older than|before|<) ?(\\d+\\.\\d+(?:\\.\\d+)?)',
      ),
    ))
  )
    addChip(m, 'adk', '<', m[1] ?? '2.12.0');
  if ((m = take(w('(?:no|without|missing|lacking)(?: an?)?(?: agent)? identit(?:y|ies)')))) addChip(m, 'identity', 'is', 'none');
  if ((m = take(w('(?:no|without|missing)(?: any)? guardrails|guardrails (?:off|disabled)')))) addChip(m, 'guardrails', 'is', 'off');
  if ((m = take(w('(?:open |critical |high )?cves?|vulnerab[a-z]*|security (?:issues|incidents|holes)|insecure')))) addChip(m, 'cves', '>', '0');
  if ((m = take(w('(?:not|havent|hasnt|have not|has not) checked in|no check ?ins?|not reporting|gone quiet|silent|offline|stale'))))
    addChip(m, 'checkin', '>', '7');
  if (
    (m = take(
      w(
        'out of policy|breaking (?:a |any )?polic(?:y|ies)|policy (?:violations?|breaches?)|violating(?: policy)?|violations?|non ?-?compliant|in violation|(?:are |in |turned )?red',
      ),
    ))
  )
    addChip(m, 'policy', 'is not', 'ok');
  else if ((m = take(w('in policy|compliant|healthy|(?:are |in )?green')))) addChip(m, 'policy', 'is', 'ok');

  // Where they run.
  if ((m = take(w('(?:on |in )?cloud run')))) addChip(m, 'runtime', 'is', 'cloud-run');
  else if ((m = take(w('(?:on |in )?(?:gke|kubernetes|k8s)')))) addChip(m, 'runtime', 'is', 'gke');
  else if ((m = take(w('(?:on |in )?(?:agent runtime|agent engine|vertex)')))) addChip(m, 'runtime', 'is', 'agent-runtime');
  else if ((m = take(w('(?:running )?locally|local only|local|on my (?:machine|laptop)')))) addChip(m, 'runtime', 'is', 'local');
  if ((m = take(w('never deployed|not deployed|undeployed')))) addChip(m, 'env', 'is', 'none');
  else if ((m = take(w('(?:in )?staging')))) addChip(m, 'env', 'is', 'staging');
  else if ((m = take(w('(?:in |on )?(?:production|prod)|serving|live')))) {
    out.prodScope = true;
    tokens.push({
      at: m.index,
      token: { role: 'scope', label: ACC_ASK_PROD_SCOPE },
    });
  }

  // Owners by name.
  if ((m = take(/(?<= )(?:from|by|for) user ([a-z0-9@.\-]+)(?= )|(?<= )user ([a-z0-9@.\-]+)(?= )/))) addChip(m, 'user', 'is', m[1] ?? m[2]);
  for (const [lower, name] of people) {
    if ((m = take(w(`(?:owned by )?${esc(lower)}s?(?: agents)?`)))) {
      addChip(m, 'owner', 'is', name);
      break;
    }
  }
  if ((m = take(/(?<= )(?:owned by|owner|by) ([a-z]+)(?= )/))) {
    const first = m[1];
    const hits = [...people.values()].filter((n) => n.toLowerCase().split(' ')[0] === first);
    if (hits.length) addChip(m, 'owner', 'is', hits[0], hits.length > 1);
    else tokens.push({ at: m.index, token: { role: 'unparsed', label: first } });
  }

  // Pages allowed in this mode, longest name first ("eval runs" before "evals").
  const pageWords = pagesForMode(ctx.mode)
    .flatMap((p) => p.words.map((word) => ({ p, word })))
    .sort((a, b) => b.word.length - a.word.length);
  for (const { p, word } of pageWords) {
    if ((m = take(w(esc(word))))) {
      if (word === 'logs' || word === 'log') out.askedLogs = true;
      if (!out.page) {
        out.page = p;
        note(m, { role: 'page', label: word === 'logs' || word === 'log' ? ADK_NAV_LOGS : p.label });
      }
    }
  }

  // Time.
  const TIMES: [string, string][] = [
    ['1h', 'last hour|past hour|this hour|last 60 minutes'],
    ['24h', 'last 24 hours|past 24 hours|past day|last day|24h'],
    ['7d', 'this week|last week|past week|last 7 days|past 7 days|7 days|7d'],
    ['30d', 'this month|last month|past month|last 30 days|past 30 days|30 days|30d'],
    ['yesterday', 'yesterday|yesterdays'],
    ['today', 'today|todays|this morning|so far today|tonight'],
  ];
  for (const [value, alts] of TIMES) {
    if (!(m = take(w(alts)))) continue;
    addChip(m, 'time', 'is', value);
    while (take(w(alts)));
  }

  // Session outcomes.
  if ((m = take(w('no reply|no replies|unanswered|no response|without a reply|dropped')))) addChip(m, 'outcome', 'is', 'no-reply');
  else if ((m = take(w('failed|failing|failures?|errors?|errored|erroring|broken|crashed|went wrong|didnt go well|did not go well|went badly|bad'))))
    addChip(m, 'outcome', 'is', 'error');
  else if ((m = take(w('replied|successful|succeeded|answered|went well|good')))) addChip(m, 'outcome', 'is', 'replied');

  out.chips = askNormalizeChips(placed.sort((a, b) => a.at - b.at).map((p) => p.chip));
  out.rest = s
    .trim()
    .split(' ')
    .filter((x) => x && !STOP.has(x) && !/^[$.%<>@-]+$/.test(x));
  return out;
}

// Resolving

const SESSION_FIELDS = new Set(['outcome', 'time', 'user']);

/** The router path of a result: the agent in `query.app` goes into the path, every other key is encoded into the query. */
const pathOf = (route: string, query: Record<string, string>) => deployTargetOf(route, new URLSearchParams(), query);

function cliOf(page: AskPage, agent: string | undefined, opts?: { logs?: boolean }): string {
  if (page.id === 'deployments' && opts?.logs) return agent ? `agents-cli deployments logs --agent ${agent}` : 'agents-cli deployments logs';
  if (page.id === 'eval-runs' && !agent) return 'agents-cli eval runs summary';
  return agent ? page.cli.replace('{a}', agent) : page.cli.replace(' --agent {a}', '');
}

const titleOf = (parts: (string | undefined)[]) => parts.filter(Boolean).join(', ');

function countOf(ctx: AskContext, chips: readonly AskChip[]) {
  const pred = askAgentPredicate(chips);
  return ctx.fleet.agents.filter(pred).length;
}

/** A destination: a page, maybe an agent, and the chips that page reads. */
function destination(
  ctx: AskContext,
  page: AskPage,
  agent: string | undefined,
  chips: readonly AskChip[],
  kind: AskResultKind = 'go',
  opts?: { logs?: boolean },
): AskResult {
  const isLogs = page.id === 'deployments' && Boolean(opts?.logs);
  const kept = page.surface ? askNormalizeChips(askChipsFor(page.surface, chips)) : [];
  const query: Record<string, string> = {};
  // All agents lives on `?view=agents` (`AllAgentsTable` reads `?ask=` there); Fleet overview is bare `/`.
  if (page.id === 'home') query.view = 'agents';
  if (page.focus) query.focus = page.focus;
  if (isLogs) query.view = 'logs';
  if (page.agent) query.app = agent ?? '';
  else query.app = '';
  const ask = encodeAskChips(kept);
  if (ask) query[ACC_ASK_PARAM] = ask;
  const count = page.surface === 'fleet' || page.surface === 'agents' ? countOf(ctx, kept) : undefined;
  return {
    id: `${kind}:${pathOf(page.route, query)}`,
    kind,
    title: titleOf([page.agent ? agent : undefined, page.label, ...(isLogs ? [ADK_NAV_LOGS] : []), ...kept.map(askChipText)]),
    detail: count !== undefined ? accAskCountAgents(count) : undefined,
    icon: isLogs ? 'description' : page.icon,
    route: page.route,
    query,
    chips: kept,
    cli: cliOf(page, page.agent ? agent : undefined, opts),
    path: pathOf(page.route, query),
    agent: page.agent ? agent : undefined,
    count,
  };
}

/**
 * Destination for switching to `agent` without an explicit page request: keeps `ctx.currentAgentPath`
 * when currently on a detailed agent tab, and lands on Overview only outside detailed tabs.
 */
export function askAgentSwitchResult(ctx: AskContext, agent: string, kind: 'go' | 'agent' = 'agent'): AskResult {
  const currentPath = ctx.currentAgentPath;
  if (currentPath && currentPath !== ROUTES.DEV_TOOLS_ADK_HOME && currentPath !== ROUTES.DEV_TOOLS_ADK_AGENT_OVERVIEW) {
    const currentPage = ASK_PAGES.find((p) => p.agent && p.id !== 'overview' && p.route === currentPath);
    if (currentPage) {
      const dest = destination(ctx, currentPage, agent, [], kind);
      return {
        ...dest,
        title: kind === 'agent' ? agent : dest.title,
        icon: kind === 'agent' ? 'robot_2' : currentPage.icon,
        agentSwitch: true,
      };
    }
    const query = { app: agent };
    const path = pathOf(currentPath, query);
    return {
      id: `${kind}:${path}`,
      kind,
      title: agent,
      icon: 'robot_2',
      route: currentPath,
      query,
      chips: [],
      cli: 'agents-cli deployments list',
      path,
      agent,
      agentSwitch: true,
    };
  }
  const dest = destination(ctx, askPage('overview'), agent, [], kind);
  return {
    ...dest,
    title: kind === 'agent' ? agent : dest.title,
    icon: kind === 'agent' ? 'robot_2' : dest.icon,
    agentSwitch: true,
  };
}

const ASK_AGENT_STAGE_PAGES: readonly AskPageId[] = [
  'playground',
  'traces',
  'eval-runs',
  'deployments',
  'monitoring',
];

/** Ordered stage destinations inside a scoped agent (`In <agent>`), excluding the current stage tab. */
export function askAgentStageResults(ctx: AskContext, agent: string, excludeRoute?: string): AskResult[] {
  return ASK_AGENT_STAGE_PAGES.flatMap((id) => {
    const page = askPage(id);
    if (excludeRoute && page.route === excludeRoute) return [];
    const dest = destination(ctx, page, agent, [], 'go');
    return [{ ...dest, title: page.label }];
  });
}

const words = (s: string) => normalize(s).trim().split(' ').filter(Boolean);
/** Every query word starts a word of the label. */
const prefixMatch = (query: string[], label: string) => {
  const target = words(label);
  return query.length > 0 && query.every((q) => target.some((t) => t.startsWith(q)));
};

function actionResult(ctx: AskContext, action: AskAction, agents: string[]): AskResult[] {
  if (action === 'add-agent') {
    const cli = 'agents-cli hub add';
    const base = destination(ctx, askPage('home'), undefined, []);
    return [
      {
        ...base,
        id: 'action:add-agent',
        kind: 'action',
        title: ACC_ASK_ACTION_ADD_AGENT,
        detail: ctx.readOnly ? ACC_ASK_DETAIL_READ_ONLY : ACC_ASK_DETAIL_COPIES,
        icon: 'add_2',
        cli,
        mutates: true,
        action,
        copyOnly: true,
      },
    ];
  }
  const real = agents.filter((a) => ctx.realAgents.includes(a));
  if (action === 'run-evals' && real.length > 1) {
    return [
      {
        id: `action:run-evals:${real.join(',')}`,
        kind: 'action',
        title: accAskActionRunEvalsMany(real.length),
        detail: ctx.readOnly ? ACC_ASK_DETAIL_READ_ONLY : ACC_ASK_DETAIL_COPIES,
        icon: 'play_arrow',
        route: '',
        query: {},
        chips: [],
        cli: '',
        path: '',
        mutates: true,
        action,
        copyOnly: true,
      },
    ];
  }
  return real.slice(0, 3).map((agent): AskResult => {
    switch (action) {
      case 'run-evals': {
        const page = askPage('eval-runs');
        return {
          ...destination(ctx, page, agent, []),
          id: `action:run-evals:${agent}`,
          kind: 'action',
          title: accAskActionRunEvals(agent),
          detail: ctx.readOnly ? ACC_ASK_DETAIL_READ_ONLY : ACC_ASK_DETAIL_OPENS_RUN,
          icon: 'play_arrow',
          // `agents-cli eval run` runs in an agent repo and takes no `--agent` flag.
          cli: '',
          mutates: true,
          copyOnly: ctx.readOnly,
          action,
        };
      }
      case 'deploy': {
        const page = askPage('deployments');
        return {
          ...destination(ctx, page, agent, []),
          id: `action:deploy:${agent}`,
          kind: 'action',
          title: accAskActionDeploy(agent),
          detail: ctx.readOnly ? ACC_ASK_DETAIL_READ_ONLY : ACC_ASK_DETAIL_OPENS_DEPLOY,
          icon: 'bolt',
          cli: 'agents-cli deploy',
          mutates: true,
          copyOnly: ctx.readOnly,
          action,
        };
      }
      case 'eval-set': {
        const dest = destination(ctx, askPage('datasets'), agent, []);
        return {
          ...dest,
          id: `action:eval-set:${agent}`,
          kind: 'action',
          title: accAskActionEvalSet(agent),
          detail: ACC_ASK_DETAIL_OPENS_DATASETS,
          icon: 'dataset',
          // No non-deprecated CLI command builds a dataset from failed sessions yet.
          cli: '',
          action,
        };
      }
      case 'new-session':
      default: {
        const dest = destination(ctx, askPage('playground'), agent, []);
        return {
          ...dest,
          id: `action:new-session:${agent}`,
          kind: 'action',
          title: accAskActionNewSession(agent),
          icon: 'forum',
          cli: 'agents-cli ui',
          action,
        };
      }
    }
  });
}

/** Resolves a phrase to places (and actions that open places). Results are ordered best first. */
export function resolveAsk(text: string, ctx: AskContext): AskResolution {
  const query = text.trim();
  const parse = parseAsk(query, ctx);
  const read = parse.tokens.sort((a, b) => a.at - b.at).map((t) => t.token);
  const results: AskResult[] = [];
  let confident = false;
  const defaultAgent = () => (ctx.scope && ctx.realAgents.includes(ctx.scope) ? ctx.scope : undefined);
  const sessionChips = parse.chips.filter((c) => c.kind === 'field' && SESSION_FIELDS.has(c.field));
  const fleetChips = parse.chips.filter((c) => c.kind === 'field' && !SESSION_FIELDS.has(c.field));
  const textChip: AskChip[] = parse.rest.length ? [{ kind: 'text', value: parse.rest.join(' ') }] : [];

  const mine = ctx.fleet.agents.filter((a) => a.ownedByMe && ctx.realAgents.includes(a.name)).map((a) => a.name);
  let agents = parse.agents;
  const ownerMe = fleetChips.some((c) => c.kind === 'field' && c.field === 'owner' && c.value === 'me');
  if (parse.action && !agents.length && ownerMe) agents = mine;

  const listPage = listPageForMode(ctx.mode);
  let page = parse.page;
  const implicitAgentSwitch =
    !page && !parse.action && !sessionChips.length && !fleetChips.length && agents.length > 0;
  if (!page && !parse.action && !implicitAgentSwitch) {
    if (parse.prodScope && !agents.length && !fleetChips.length && !sessionChips.length) {
      page = ctx.mode === 'manager' ? askPage('production-health') : askPage('home');
    } else if (sessionChips.length && (agents.length || defaultAgent() || !fleetChips.some((c) => !(c.kind === 'field' && c.field === 'env' && c.value === 'prod')))) {
      page = askPage('traces');
    } else if (fleetChips.length) {
      page = listPage;
    } else if (parse.fleetAgent) {
      page = listPage;
    }
  }

  if (parse.action) {
    const targets = agents.length ? agents : defaultAgent() ? [defaultAgent()!] : [];
    results.push(...actionResult(ctx, parse.action, targets));
    confident = results.length === 1;
    if (!targets.length && parse.action !== 'add-agent') {
      results.push(
        ...actionResult(
          ctx,
          parse.action,
          [...(ctx.recentAgents ?? []), ...ctx.realAgents].filter((a, i, all) => all.indexOf(a) === i),
        ),
      );
    }
  } else if (implicitAgentSwitch) {
    for (const a of agents) results.push(askAgentSwitchResult(ctx, a, 'go'));
    confident = agents.length === 1 && !parse.rest.length;
  } else if (page) {
    const reads = page.surface
      ? askChipsFor(page.surface, [
          ...parse.chips,
          ...(parse.prodScope ? [askChip('env', 'is', 'prod')] : []),
          ...((page.surface === 'fleet' || page.surface === 'agents') && parse.fleetAgent
            ? [askChip('agent', 'is', parse.fleetAgent.name)]
            : []),
        ])
      : [];
    const chips = page.surface ? [...reads, ...textChip] : [];
    for (const t of read) {
      if ((t.role === 'filter' || t.role === 'time') && !chips.some((c) => c.kind === 'field' && c.label === t.label)) t.role = 'ignored';
      if (t.role === 'ignored' && parse.prodScope && t.label === askChipLabel('env', 'is', 'prod'))
        Object.assign(t, { role: 'scope', label: ACC_ASK_PROD_SCOPE });
    }
    if (textChip.length && page.surface) read.push({ role: 'text', label: askChipText(textChip[0]) });
    if (page.agent) {
      const named = agents.length ? agents : defaultAgent() ? [defaultAgent()!] : [];
      if (parse.fleetAgent && !named.length) {
        const r = destination(ctx, listPage, undefined, [askChip('agent', 'is', parse.fleetAgent.name)]);
        results.push({ ...r, detail: ACC_ASK_DETAIL_SAMPLE_AGENT });
        confident = true;
      } else if (named.length) {
        for (const a of named) results.push(destination(ctx, page, a, chips, 'go', { logs: parse.askedLogs }));
        confident = named.length === 1;
      } else {
        if (parse.askedLogs && page.id === 'deployments') {
          results.push(destination(ctx, page, undefined, chips, 'go', { logs: true }));
        }
        const order = [...(ctx.recentAgents ?? []), ...ctx.realAgents].filter((a, i, all) => all.indexOf(a) === i && ctx.realAgents.includes(a));
        for (const a of order) results.push(destination(ctx, page, a, chips, 'go', { logs: parse.askedLogs }));
      }
    } else {
      results.push(destination(ctx, page, undefined, chips, 'go', { logs: parse.askedLogs }));
      confident = true;
    }
    if (!page.surface && parse.rest.length) confident = false;
  }
  for (const word of page?.surface ? [] : parse.rest) read.push({ role: 'unparsed', label: word });

  // Agents by name, real ones first.
  const q = words(query);
  const bare = q.filter((x) => !STOP.has(x));
  if (bare.length && bare.length <= 3) {
    const needle = bare.join('_');
    const named = new Set(results.map((r) => r.agent).filter(Boolean));
    for (const name of ctx.realAgents.filter((n) => n.includes(needle) || prefixMatch(bare, n.replace(/[_\-]+/g, ' '))).slice(0, 3)) {
      if (named.has(name)) continue;
      results.push(askAgentSwitchResult(ctx, name, 'agent'));
    }
    if (needle.length >= 3 && results.length < 8) {
      const samples = ctx.fleet.agents
        .filter((a) => !ctx.realAgents.includes(a.name) && a.name.includes(needle))
        .sort((a, b) => a.name.indexOf(needle) - b.name.indexOf(needle) || a.name.length - b.name.length);
      for (const a of samples.slice(0, 3)) {
        const r = destination(ctx, listPage, undefined, [askChip('agent', 'is', a.name)], 'agent');
        results.push({
          ...r,
          title: a.name,
          detail: [a.owner, a.team].filter(Boolean).join(', ') || ACC_ASK_DETAIL_SAMPLE_AGENT,
          icon: 'robot_2',
        });
      }
    }
  }

  // Pages and mode-scoped extension entries by name.
  if (q.length) {
    for (const v of getAllViews()) {
      // Only a person's custom views are Home tabs to open here; Fleet overview and All agents are default tabs,
      // and an analytical built-in is a `/views/new` starter, never a tab, so `/?view=<it>` would land on Fleet overview.
      if (v.category !== 'custom') continue;
      if (![v.name, v.description, v.id].some((label) => prefixMatch(bare.length ? bare : q, label))) {
        continue;
      }
      const queryObj = { app: '', view: v.id };
      const path = pathOf(ROUTES.DEV_TOOLS_ADK_HOME, queryObj);
      results.push({
        id: `view:${v.id}`,
        kind: 'page',
        title: v.name,
        detail: v.description || undefined,
        icon: resolveViewIcon(v.icon),
        route: ROUTES.DEV_TOOLS_ADK_HOME,
        query: queryObj,
        chips: [],
        cli: '',
        path,
      });
    }
    if (bare.length <= 2 && !parse.page) {
      for (const p of pagesForMode(ctx.mode)) {
        if (![p.label, ...p.words].some((label) => prefixMatch(bare, label))) continue;
        const logsPrefix = p.id === 'deployments' && (prefixMatch(bare, 'logs') || prefixMatch(bare, 'log'));
        const agent = p.agent
          ? (defaultAgent() ?? (logsPrefix && ctx.mode !== 'manager' ? undefined : (ctx.recentAgents?.[0] ?? ctx.realAgents[0])))
          : undefined;
        if (p.agent && !agent && ctx.mode === 'manager') continue;
        results.push(destination(ctx, p, agent, [], 'page', { logs: logsPrefix }));
      }
    }
    if (bare.length <= 3 && !parse.page) {
      const modeEntries = (ctx.extensionEntries ?? []).filter((e) => e.mode === ctx.mode);
      for (const entry of modeEntries) {
        if (![entry.label, entry.extension].some((label) => prefixMatch(bare, label))) continue;
        const route = extensionEntryRoute(entry.extension, entry.mode);
        results.push({
          id: `entry:${entry.extension}:${entry.mode}`,
          kind: 'page',
          title: entry.label,
          detail: accW3AskDetailEntry(entry.mode),
          icon: ACC_EXTENSIONS_GLYPH,
          route,
          query: { app: '' },
          chips: [],
          cli: 'agents-cli extension list',
          path: route,
        });
      }
      for (const ext of MARKETPLACE_CATALOG) {
        if (ext.builtin) continue;
        if (![ext.displayName, ...ext.names].some((label) => prefixMatch(bare, label))) continue;
        const extId = ext.names[0]!;
        const route = `${ROUTES.DEV_TOOLS_ADK_EXTENSIONS}/${encodeURIComponent(extId)}`;
        results.push({
          id: `ext:${extId}`,
          kind: 'page',
          title: ext.displayName,
          detail: ACC_W3_ASK_DETAIL_EXTENSION,
          icon: ext.icon,
          route,
          query: {},
          chips: [],
          cli: ext.command ?? 'agents-cli extension list',
          path: route,
        });
      }
    }
  }

  // One row per place, strictly within the current mode.
  const seen = new Set<string>();
  const unique = results.filter((r) => {
    if (!r.copyOnly && r.path && !isAskPathAllowedInMode(r.path, ctx.mode)) return false;
    const key = r.path || r.id;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  if (!unique.length && parse.rest.length) unique.push(askFleetSearch(parse.rest.join(' '), ctx));
  return {
    text: query,
    read,
    results: unique.slice(0, 10),
    confident: confident && unique.length > 0,
    unparsed: parse.rest,
  };
}

/**
 * The fleet search for free text: the mode's agents list (`listPageForMode`) filtered by the text (`?ask=`), titled
 * "Search the fleet for …", its detail the count of agents the filter leaves. The command bar offers it when nothing
 * else matches; Home's search puts it in its dropdown's footer for any query.
 */
export function askFleetSearch(text: string, ctx: AskContext): AskResult {
  const r = destination(ctx, listPageForMode(ctx.mode), undefined, [{ kind: 'text', value: text }], 'page');
  return { ...r, id: `search:${r.path}`, title: accAskSearchFleet(text), icon: 'search' };
}

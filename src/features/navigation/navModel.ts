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
 * The left nav: one information architecture in two levels. A pure description that the sidebar (`navigation-rail/AdkNavContent.tsx`) draws, so which rows exist,
 * which one is current and which level shows have one owner.
 *
 *   - Top level, on Home: Home, then every agent under an "Agents" label (the local adk web's
 *     agents, then the cloud-only ones). Selecting an agent opens its Overview.
 *   - Each extension's Builder and Manager entries (`extensions/entries/`) sit in the mode nav's groups its placement
 *     names (`accModeNavFor`); an entry whose group the mode doesn't have goes under Extensions. An entry opens its page
 *     (`AdkExtensionEntryPage`).
 *   - Agent level, on every other page (the agent is in the path): a header with Back (to Home) and the agent's
 *     name, then Overview on its own (it summarizes every stage), then Build (Playground, Contract), Evaluate
 *     (Eval runs, Datasets), Ship (Deployments) and Operate (Sessions, Logs, Monitoring). A cloud-only agent's Playground, Eval runs and Datasets draw off
 *     with "Local only". An extension agent's panels join the group each names, and a group with no page is left out.
 */
import { ROUTES, stripAgent } from '../../routes.ts';
import { ACC_EXTENSIONS_GLYPH, ADK_AGENT_GLYPH } from '../../platform/core/glyphs.ts';
import {
  ADK_MODULE_GROUPS,
  moduleForPath,
  ADK_NAV_MODULES,
  type Module,
  type ModuleGroup,
  type ModuleId,
} from '../../platform/navigation/modules.ts';
import { stageGapSentence, stageVerdict, type StageFacts } from '../../platform/navigation/rowApplies.ts';
import { levelFor, type Level } from './level.ts';
import { modeLanding, type Mode } from '../../platform/shared/mode.ts';
import { archetypeById, archetypesFor, modulePages, RETIRED_MODULE_PAGE_PATHS } from '../../archetypes/registry.ts';
import { withInspector } from '../../platform/navigation/inspectorModule.ts';
import { type TopEntry } from '../../platform/extensions/extensionEntries.ts';
import { orderExtensions } from '../../platform/extensions/extensionLayout.ts';
import { canonicalExtensionId, MARKETPLACE_CATALOG } from '../../platform/extensions/marketplace.ts';
import {
  ACC_NAV_AGENTS_GROUP,
  ACC_NAV_BACK_HOME,
  ACC_NAV_EXTENSIONS_FOOT,
  ACC_OVERVIEW_NAV,
  ADK_FLEET_LOCAL_REPO,
  ADK_RAIL_DESC_OVERVIEW,
  accNavAgentRowTooltip,
} from '../../copy.ts';

/** An agent the top level lists. */
interface NavAgent {
  app: string;
  /** Served by the local adk web; a cloud-only agent opens on Deployments. */
  local: boolean;
  /** Every main deployment failed, so the agent is down: the one state the nav marks. */
  failing?: boolean;
  /** A deployed record with a local repo: shows the "Local repo" badge in the nav. */
  localRepo?: boolean;
  /** An agent only an extension serves: the extension's label, shown as the row's tag. */
  extension?: string;
}

export interface NavContext {
  /** The product-mode-stripped pathname. */
  path: string;
  /** The current agent (from the path, else the first one `adk web` lists; empty while loading). */
  app: string;
  /** The agents the local adk web serves (empty while loading). */
  localApps?: readonly string[];
  /** The top level's agents, in order (`useFleet`). Unset: the local agents. */
  agents?: readonly NavAgent[];
  /** The agent's archetype modules' pages (`accModulePagesFor`): after core's pages in their group, before extensions'. */
  modulePages?: readonly Module[];
  /**
   * The serving extension's panels for the agent (`panelNavModules`, route 19): each a page in the group it names, after
   * core's and the archetype modules' pages there.
   */
  panelModules?: readonly Module[];
  /** Optional modules contributed by installed extensions. */
  extensionModules?: readonly Module[];
  /** The current agent's own pages (`adkAgentModulesFor`). Unset: every core page, as for an ADK agent. */
  agentModules?: readonly Module[];
}

export interface NavItem {
  /** A module id, or `agent:<app>` for an agent row. */
  id: string;
  label: string;
  /** A Material Symbols Rounded ligature. */
  icon: string;
  /** The collapsed row's tooltip. */
  description: string;
  /** Unset: the page is off and draws disabled. */
  route?: string;
  /** Why a disabled stage row has nothing for the agent in scope; the row names it under the pointer. */
  disabledReason?: string;
  /** Extra query to navigate with (an agent row sets `app`). */
  query?: Record<string, string>;
  selected: boolean;
  /** The row's trailing label. */
  badge?: string;
  /** Link tab (`link:` in `agents-cli-extension.yaml`): shows a muted trailing external-link glyph. */
  externalLink?: boolean;
  /** The row opens the extension's Playground in a new browser tab instead of routing (`AdkModule.opensOutside`). */
  opensOutside?: boolean;
  /** The extension that added this row (`AdkModule.source`): the nav marks it and names it in a tooltip. */
  source?: string;
  /** Set on an agent row: the sidebar draws the agent's monogram and, when failing, its error mark. */
  agent?: NavAgent;
  /** Set on an extension's Builder or Manager entry. */
  entry?: TopEntry;
  /** The row does something in place instead of routing: `search` opens the top bar's scope picker (NN4). */
  action?: 'search';
}

type NavBlock =
  /** The agent level's header: Back (to Home) and the agent's name, the level's title. */
  | { kind: 'header'; title: string; back: { label: string; route: string } }
  /** Rows under an optional Body S label row. */
  | { kind: 'group'; id: string; label: string | null; items: NavItem[] };

type NavLevel = 'top' | 'agent';

export interface Nav {
  level: NavLevel;
  /** Where the logo and Back go. */
  landing: string;
  blocks: NavBlock[];
}

/** The top level's pages; every other page belongs to the agent in the path. */
const TOP_LEVEL: readonly ModuleId[] = ['home', 'settings'];

/** The level a page draws: Home is the top level, every other page the agent level. */
/**
 * An archetype module's own page under the ADK (`operate.pages`, by its path: Policy), or a module's id as a page (it
 * redirects to the Playground): agent-level pages core doesn't list. Undefined for any other path.
 */
function modulePageAt(path: string): ModuleId | undefined {
  if (!path.startsWith(`${ROUTES.DEV_TOOLS_ADK}/`)) return undefined;
  const page = path.slice(ROUTES.DEV_TOOLS_ADK.length + 1).split('/')[0];
  return modulePages().find((p) => p.path === page)?.id ?? archetypeById(page)?.id;
}

/** The page a path shows: a module's own page, else core's (`adkModuleForPath`). */
const pageForPath = (path: string): ModuleId | null => modulePageAt(stripAgent(path)) ?? moduleForPath(path);

export const navLevelFor = (path: string): NavLevel => {
  const page = pageForPath(path) ?? 'home';
  return TOP_LEVEL.includes(page) ? 'top' : 'agent';
};

/**
 * Where selecting an agent goes: its Overview, for local and cloud-only agents alike.
 */
export const navAgentRoute = (_agent?: Pick<NavAgent, 'local'>): string =>
  ROUTES.DEV_TOOLS_ADK_AGENT_OVERVIEW;

/**
 * The pages `app`'s archetype modules add to its nav (`build.pages` and `operate.pages` of the modules its nodes
 * resolve to, from the registry). Each is routed under the ADK's base path (`AdkRoutes`).
 */
export function modulePagesFor(app: string): Module[] {
  if (!app) return [];
  return archetypesFor(app)
    .modules.flatMap((m) => [...(m.build?.pages ?? []), ...(m.operate?.pages ?? [])])
    .filter((p) => !RETIRED_MODULE_PAGE_PATHS.has(p.path) && (!p.matches || p.matches(app)))
    .map((p) => ({
      id: p.id,
      group: p.group,
      label: p.label,
      description: p.description,
      icon: p.icon,
      route: `${ROUTES.DEV_TOOLS_ADK}/${p.path}`,
      ...(p.localOnly ? { localOnly: true } : {}),
    }));
}

export function navModelFor(ctx: NavContext): Nav {
  const extModules = ctx.extensionModules ?? [];
  const modules = [
    ...(ctx.agentModules ?? ADK_NAV_MODULES),
    ...(ctx.modulePages ?? []),
    ...(ctx.panelModules ?? []),
    ...extModules,
  ];
  // An extension tab's entry is current on its route (`extensionModulesFor`), a panel's on its page.
  const under = (route: string) => ctx.path === route || ctx.path.startsWith(`${route}/`);
  const extCurrent = [...(ctx.panelModules ?? []), ...extModules].find(
    (m) => m.route && under(m.route),
  )?.id;
  const current = extCurrent ?? pageForPath(ctx.path) ?? 'home';
  const level = navLevelFor(ctx.path);
  const landing = ROUTES.DEV_TOOLS_ADK_HOME;
  const local = ctx.localApps ?? [];
  // Same feature set everywhere: a cloud-only agent's pages read its deployment, never a "Local only" gate.

  const item = (m: Module): NavItem => ({
    id: m.id,
    label: m.label,
    icon: m.icon,
    description: m.description,
    route: m.route,
    ...(m.externalLink ? { externalLink: true } : {}),
    ...(m.opensOutside ? { opensOutside: true } : {}),
    ...(m.source ? { source: m.source } : {}),
    selected: m.id === current,
  });
  const byId = (id: ModuleId) => item(modules.find((m) => m.id === id)!);

  if (level === 'top') {
    const agents = ctx.agents ?? local.map((app): NavAgent => ({ app, local: true }));
    const agentRows = agents.map(
      (a): NavItem => ({
        id: `agent:${a.app}`,
        label: a.app,
        icon: ADK_AGENT_GLYPH,
        description: accNavAgentRowTooltip(a.app, !!a.failing),
        route: navAgentRoute(a),
        // A fresh agent: its scope starts over too (an empty value drops the parameter).
        query: { app: a.app },
        selected: false,
        badge: a.localRepo ? ADK_FLEET_LOCAL_REPO : a.extension,
        agent: a,
      }),
    );
    const home = byId('home');
    return {
      level,
      landing,
      blocks: [
        {
          kind: 'group',
          id: 'home',
          label: null,
          items: [home],
        },
        { kind: 'group', id: 'agents', label: ACC_NAV_AGENTS_GROUP, items: agentRows },
      ],
    };
  }

  return {
    level,
    landing,
    blocks: [
      { kind: 'header', title: ctx.app, back: { label: ACC_NAV_BACK_HOME, route: landing } },
      { kind: 'group', id: 'overview', label: null, items: modules.filter((m) => m.group === 'overview').map(item) },
      // A group with no page for this agent (an extension agent's Build or Ship) draws no label either.
      ...ADK_MODULE_GROUPS.map(
        (g): NavBlock => ({ kind: 'group', id: g.id, label: g.label, items: modules.filter((m) => m.group === g.id).map(item) }),
      ).filter((b) => b.kind === 'group' && b.items.length > 0),
    ],
  };
}

/** Every row the nav draws, in order (tests). */
export const navItems = (nav: Nav): NavItem[] => nav.blocks.flatMap((b) => (b.kind === 'group' ? b.items : []));

// ── The mode nav: agent-first navigation, panel only inside one agent ───────────────────────────────────

export interface ModeNavContext {
  /** The mode the nav draws (`accModeOfPath(path) ?? snapshot.mode`, so a deep link draws its own mode at once). */
  mode: Mode;
  /** The pathname, `/agents/<app>/...` at the agent level. */
  path: string;
  /** The agent in scope (`/agents/<app>`), or empty when at top level. */
  app: string;
  /** Optional raw query string so top-only checks (`?fleet=...`) resolve accurately. */
  search?: string;
  /**
   * What the stage rule reads for the agent in scope (`useAccStageFacts`), for the core stages, in either mode: the nav
   * draws a stage that doesn't apply off, with its reason. Unset (no agent, not loaded yet): every stage is on.
   */
  facts?: StageFacts;
  /** The same for Eval runs alone, which can wait on the eval read; unset: Eval runs shows. */
  evalFacts?: StageFacts;
  /** Kept for optional caller compatibility; unset: every stage shows. */
  archetypeFacts?: StageFacts;
  /** Substrate / extension dynamic agent panels (`useAgentPanelModules`, `agent-panels/v1`). */
  panelModules?: readonly Module[];
  /** Kept for optional caller compatibility; fleet-level entries (`acc.entries`) surface via ⌘K and Extensions (B1). */
  entries?: readonly TopEntry[];
  /**
   * The installed extensions' canonical ids in the drawer's order (`useExtensionCatalog().installedIds`, which reads
   * `useExtensionLayout`): the Extensions group's order, and whether the Insights provider is installed. Unset: the
   * extensions A to Z, and Insights first.
   */
  extensionOrder?: readonly string[];
}

/** Top bar Extensions destination (`B5`: available in both Builder and Manager modes). */
interface BarDestination {
  id: string;
  label: string;
  icon: string;
  route: string;
  query: Record<string, string>;
}

interface ModeNavGroup {
  id: string;
  /** A Body S label row over the items; null for the first group (the agent's Overview). */
  label: string | null;
  items: NavItem[];
}

export interface ModeNav {
  mode: Mode;
  /** Page level (`'top' | 'agent'`); left panel renders only at `'agent'`. */
  level: Level;
  /** The mode's Home (`accModeLanding`): where the top-bar lockup goes. */
  landing: string;
  /** Empty at `'top'`; agent lifecycle groups + dynamic agent panels at `'agent'`. */
  groups: ModeNavGroup[];
  /** Global top-bar Extensions destination (`widgets`, visible in both Builder and Manager per Decision B5). */
  extensions: BarDestination;
}

/** The extension a panel row belongs to, by its canonical id (the drawer's key). */
const extensionOf = (m: Module): string => m.extension ?? canonicalExtensionId(m.source ?? m.id);

/** What the drawer calls an extension: its catalog name, else the row's source label, else its id. */
const extensionName = (id: string, rows: readonly Module[]): string =>
  MARKETPLACE_CATALOG.find((c) => c.names.includes(id))?.displayName ?? rows[0]?.source ?? id;

/**
 * The agent panel's Extensions group (`extension-experience.md` rule 9): only agent panels registered by installed
 * extensions appear here, grouped extension by extension in the drawer's order (`extensionOrder`; extensions it does
 * not name follow A to Z), with each extension's rows in their own order. Never synthesizes a placeholder Insights
 * row; `modeNavFor` omits empty groups when `panels` is empty.
 */
export function extensionRows(panels: readonly Module[], extensionOrder?: readonly string[]): Module[] {
  const blocks = new Map<string, Module[]>();
  for (const m of panels) {
    const id = extensionOf(m);
    blocks.set(id, [...(blocks.get(id) ?? []), { ...m, group: 'extensions' as ModuleGroup }]);
  }
  return orderExtensions(
    [...blocks.entries()].map(([id, rows]) => ({ id, rows })),
    { order: extensionOrder ?? [] },
    (b) => b.id,
    (b) => extensionName(b.id, b.rows),
  ).flatMap((b) => b.rows);
}

/**
 * The left panel and top-bar Extensions destination:
 * - At `level === 'top'` (Homes, Picks, Extensions, Fleet entries): no left-panel groups; Search, Extensions, Mode,
 *   Settings and Account live in the top bar.
 * - At `level === 'agent'` (under `/agents/<app>`), the same rows in Builder and Manager: Overview (`home`), Build (`Inspect`, `Playground`), Evaluate
 *   (`Evaluations`, `Datasets`), Ship (`Deployments`), Operate (`Traces`, `Monitoring`), then any active
 *   agent panels (`panelModules`), drawing stages the agent cannot use off with their reason (`accStageVerdict`;
 *   never hidden), without `navBadges` or puzzle badges. No fleet-level row (they redirected to `/fleet?focus=`).
 */
export function modeNavFor(ctx: ModeNavContext): ModeNav {
  const level = levelFor({ path: ctx.path, search: ctx.search ?? '', mode: ctx.mode });
  const extensions: BarDestination = {
    id: 'extensions',
    label: ACC_NAV_EXTENSIONS_FOOT,
    icon: ACC_EXTENSIONS_GLYPH,
    route: ROUTES.DEV_TOOLS_ADK_EXTENSIONS,
    query: { app: '', tab: '' },
  };
  if (level === 'top') {
    return {
      mode: ctx.mode,
      level,
      landing: modeLanding(ctx.mode),
      groups: [],
      extensions,
    };
  }

  // The page under `/agents/<app>`: the routes below are the stage's own.
  const path = stripAgent(ctx.path);
  const under = (route: string) => path === route || path.startsWith(`${route}/`);
  const routed = (m: Module) => !!m.route && under(m.route);
  const panels = ctx.panelModules ?? [];
  const panelHere = panels.find(routed)?.id;

  // One agent panel in both modes, whatever page led here (an agent opened from Manager's Fleet map
  // too): Overview, then every lifecycle stage. The mode changes the Homes, never an agent's rows.
  const core = withInspector(ADK_NAV_MODULES);
  // The rows that name a stage (not Overview): the only ones the agent can draw off.
  const coreRows = new Set(core.filter((m) => m.id !== 'home'));
  const stage = (g: ModuleGroup) => core.filter((m) => m.group === g);
  let groups: { id: string; label: string | null; modules: Module[] }[] = [
    // Inside an agent, Home's row is the agent's Overview: same route, the agent's own name for it.
    {
      id: 'home',
      label: null,
      modules: core.filter((m) => m.id === 'home').map((m) => ({ ...m, label: ACC_OVERVIEW_NAV, description: ADK_RAIL_DESC_OVERVIEW })),
    },
    ...ADK_MODULE_GROUPS.map((g) => ({ id: g.id, label: g.label, modules: stage(g.id) })),
  ];
  groups.push({ id: 'extensions', label: ACC_NAV_EXTENSIONS_FOOT, modules: extensionRows(panels, ctx.extensionOrder) });

  // A stage the agent in scope can't use stays listed, drawn off with its reason (the panel shows every
  // tab). Overview is never off; no agent or no facts yet leaves everything on.
  const reasons = new Map<Module, string>();
  const offReason = (m: Module): string | undefined => {
    if (!ctx.app || m.id === 'home' || !coreRows.has(m) || !m.route) return undefined;
    const facts = m.id === 'eval-runs' ? ctx.evalFacts : ctx.facts;
    const verdict = stageVerdict(m.id, facts);
    return 'reason' in verdict ? stageGapSentence(verdict.reason, m.label, ctx.app, facts) : undefined;
  };
  groups = groups.map((g) => ({
    ...g,
    modules: g.modules.map((m) => {
      const reason = offReason(m);
      if (reason === undefined) return m;
      const off: Module = { ...m, route: undefined };
      reasons.set(off, reason);
      return off;
    }),
  }));

  const rows = groups.flatMap((g) => g.modules);
  const homeHere =
    !panelHere &&
    (path === ROUTES.DEV_TOOLS_ADK_HOME ||
      under(ROUTES.DEV_TOOLS_ADK_AGENT_OVERVIEW) ||
      under(ROUTES.DEV_TOOLS_ADK_EXT));
  const current = panelHere ?? (homeHere ? 'home' : rows.find((m) => m.id !== 'home' && routed(m))?.id);

  const item = (m: Module): NavItem => ({
    id: m.id,
    label: m.label,
    icon: m.icon,
    description: m.description,
    route: m.route,
    ...(m.query ? { query: m.query } : {}),
    ...(reasons.has(m) ? { disabledReason: reasons.get(m) } : {}),
    ...(m.externalLink ? { externalLink: true } : {}),
    selected: m.id === current,
  });

  return {
    mode: ctx.mode,
    level,
    landing: modeLanding(ctx.mode),
    groups: groups.filter((g) => g.modules.length > 0).map((g) => ({ id: g.id, label: g.label, items: g.modules.map(item) })),
    extensions,
  };
}

/** Every row the mode nav draws, in order (tests). */
export const modeNavItems = (nav: ModeNav): NavItem[] => nav.groups.flatMap((g) => g.items);

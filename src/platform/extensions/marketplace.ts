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
 * The Extensions marketplace's model: one entry per extension ACC knows about, from three sources merged by name.
 *
 * 1. Per-extension curated catalogs (`catalog/<id>/catalog.yaml` in `platform/extensions/catalog/` and
 *    `_internal/extensions/catalog/`, read into `MARKETPLACE_CATALOG`): the short-term listing with the facts a
 *    manifest doesn't carry: publisher, category, lifecycle stage, brand glyph and color, preview, install command,
 *    and which agents it fits. ADK, built in, is its first entry.
 * 2. The store's specs (`ExtensionSpec`): manifests plus install records. In the demo build they cover sample
 *    extensions when optional internal fixtures are present.
 * 3. The hub's `extension-list/v1` rows: what agents-cli reports installed, in the hub build.
 *
 * Built-in ADK leads. Nothing here renders; `marketEntries` and `stageOf` are pure, so the page and its tests read the
 * same list.
 */
import type { ExtensionSummary } from '../../hub/index.ts';
import { HERO_FILES, LOGO_FILES } from './extensionAssets.ts';
import { OPTIONAL_CATALOG_FILES } from '../optionalAssets.ts';
import { extensionSourceLabel } from './describe.ts';
import { parseYaml, type YamlValue } from './yaml.ts';
import { inEffectFor, installFor, type ExtensionSpec, type ExtensionTier } from './spec.ts';
import { tierForSource, type TrustRule } from './trust.ts';
import {
  ADK_EXT_CARD_ALL_IN_SENTENCE,
  ADK_EXT_MARKET_SLOT_ACTIONS,
  ADK_EXT_MARKET_SLOT_FLEET,
  ADK_EXT_MARKET_SLOT_TRACES,
  ADK_EXT_SOURCE_BUILT_IN,
  ADK_EXT_SOURCE_YOU,
  ADK_EXT_TIER_1P,
  ADK_EXT_TIER_ENTERPRISE,
  ADK_EXT_TIER_PARTNER,
  ADK_EXT_TIER_UNVERIFIED,
  ADK_GROUP_BUILD,
  ADK_GROUP_EVALUATE,
  ADK_GROUP_GOVERN,
  ADK_GROUP_OPERATE,
  ADK_GROUP_SHIP,
  accExtAgentsCount,
  accExtSourceRepo,
} from '../../copy.ts';

export type MarketCategory = 'runtimes' | 'channels' | 'quality' | 'observability' | 'security' | 'frameworks' | 'other';
const MARKET_CATEGORIES: readonly MarketCategory[] = ['runtimes', 'channels', 'quality', 'observability', 'security', 'frameworks'];

export type MarketStage = 'build' | 'evaluate' | 'ship' | 'operate' | 'govern';
const MARKET_STAGES: readonly MarketStage[] = ['build', 'evaluate', 'ship', 'operate', 'govern'];

export const STAGE_LABEL: Record<MarketStage, string> = {
  build: ADK_GROUP_BUILD,
  evaluate: ADK_GROUP_EVALUATE,
  ship: ADK_GROUP_SHIP,
  operate: ADK_GROUP_OPERATE,
  govern: ADK_GROUP_GOVERN,
};

/** The small picture a featured card draws of what the extension does. */
type MarketPreview = 'chat' | 'actors' | 'insights' | 'experiments';

/** Which of the user's agents an extension that isn't installed would serve. */
type MarketFit = 'all' | 'local' | 'none';

/** One place an extension shows up: a lifecycle group of the agent nav, the fleet list, Traces, or actions. */
interface MarketSlot {
  where: string;
  label: string;
}

/** A curated catalog entry: what ACC knows about an extension before (and beyond) its manifest. */
export interface MarketCatalogEntry {
  /** The extension's name in the store, then the other names agents-cli may report it under. */
  names: readonly string[];
  displayName: string;
  publisher: string;
  tier: ExtensionTier;
  category: MarketCategory;
  stage?: MarketStage;
  /** A Google Symbols ligature, drawn in `color`: the extension's brand mark. */
  icon: string;
  color: string;
  description: string;
  featured?: boolean;
  builtin?: boolean;
  preview?: MarketPreview;
  command?: string;
  fits: MarketFit;
  /** What it adds, for when there's no manifest to read (the hub build, or not installed yet). */
  slots: readonly MarketSlot[];
}

const SLOT_WHERE: Record<string, string> = {
  build: ADK_GROUP_BUILD,
  evaluate: ADK_GROUP_EVALUATE,
  ship: ADK_GROUP_SHIP,
  operate: ADK_GROUP_OPERATE,
  govern: ADK_GROUP_GOVERN,
  fleet: ADK_EXT_MARKET_SLOT_FLEET,
  traces: ADK_EXT_MARKET_SLOT_TRACES,
  actions: ADK_EXT_MARKET_SLOT_ACTIONS,
};

const str = (v: YamlValue | undefined): string => (typeof v === 'string' ? v : v == null ? '' : String(v));
const rec = (v: YamlValue | undefined): Record<string, YamlValue> => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const list = (v: YamlValue | undefined): YamlValue[] => (Array.isArray(v) ? v : []);
const oneOf = <T extends string>(v: string, allowed: readonly T[], fallback: T): T => ((allowed as readonly string[]).includes(v) ? (v as T) : fallback);

const PUBLIC_CATALOG_FILES = import.meta.glob<string>('./catalog/*/catalog.yaml', {
  query: '?raw',
  import: 'default',
  eager: true,
});

function catalogEntryFromMapping(
  e: Record<string, YamlValue>,
): MarketCatalogEntry | null {
  const names = list(e.names).map(str).filter(Boolean);
  if (!names.length) return null;
  const preview = str(e.preview);
  const stageRaw = str(e.stage);
  return {
    names,
    displayName: str(e.display_name) || names[0],
    publisher: str(e.publisher),
    tier: oneOf<ExtensionTier>(str(e.tier), ['1p', 'partner', 'enterprise', 'unverified'], 'unverified'),
    category: oneOf<MarketCategory>(str(e.category), [...MARKET_CATEGORIES, 'other'], 'other'),
    stage: (MARKET_STAGES as readonly string[]).includes(stageRaw) ? (stageRaw as MarketStage) : undefined,
    icon: str(e.icon) || 'extension',
    color: str(e.color),
    description: str(e.description),
    featured: e.featured === true,
    builtin: e.builtin === true,
    preview: preview ? oneOf<MarketPreview>(preview, ['chat', 'actors', 'insights', 'experiments'], 'chat') : undefined,
    command: str(e.command) || undefined,
    fits: oneOf<MarketFit>(str(e.fits), ['all', 'local', 'none'], 'none'),
    slots: list(e.slots).map((sl) => ({ where: SLOT_WHERE[str(rec(sl).where)] ?? str(rec(sl).where), label: str(rec(sl).label) })),
  };
}

/** Reads `marketplace.yaml` into catalog entries, skipping any without a name. */
export function parseMarketplace(src: string): MarketCatalogEntry[] {
  return list(rec(parseYaml(src)).extensions).flatMap((raw) => {
    const entry = catalogEntryFromMapping(rec(raw));
    return entry ? [entry] : [];
  });
}

const resolveAssetUrl = (files: Readonly<Record<string, string>>, assetPath: string): string | undefined => {
  if (!assetPath) return undefined;
  const suffix = `/${assetPath.replace(/^\.\//, '')}`;
  return Object.entries(files).find(([file]) => file.replace(/^\.\//, '/').endsWith(suffix))?.[1];
};

/** Parses one per-extension `catalog.yaml` file into catalog entry, tagline map, and optional listing. */
export function parseCatalogFile(
  src: string,
  heroes: Readonly<Record<string, string>> = HERO_FILES,
  logos: Readonly<Record<string, string>> = LOGO_FILES,
): {
  entry: MarketCatalogEntry | null;
  taglines: Record<string, string>;
  listing?: [string, ExtensionListing];
} {
  const e = rec(parseYaml(src));
  const entry = catalogEntryFromMapping(e);
  if (!entry) return { entry: null, taglines: {} };
  const tagline = str(e.tagline);
  const taglines = tagline ? Object.fromEntries(entry.names.map((name) => [name, tagline])) : {};
  const listingRaw = rec(e.listing);
  if (!Object.keys(listingRaw).length) return { entry, taglines };
  const hero = resolveAssetUrl(heroes, str(listingRaw.hero));
  const logo = resolveAssetUrl(logos, str(listingRaw.logo));
  const overview = list(listingRaw.overview).map(str).filter(Boolean);
  return {
    entry,
    taglines,
    listing: [entry.names[0], { ...(hero ? { hero } : {}), ...(logo ? { logo } : {}), overview }],
  };
}

const PARSED_CATALOG_FILES = Object.values({
  ...PUBLIC_CATALOG_FILES,
  ...(__ACC_OPTIONAL_MODULES__ ? OPTIONAL_CATALOG_FILES : {}),
})
  .map((src) => parseCatalogFile(src, HERO_FILES, LOGO_FILES))
  .sort((a, b) => {
    const ab = a.entry?.builtin ? 0 : 1;
    const bb = b.entry?.builtin ? 0 : 1;
    if (ab !== bb) return ab - bb;
    return (a.entry?.names[0] ?? '').localeCompare(b.entry?.names[0] ?? '');
  });

/** The curated catalog; public hub builds include only public catalog entries. */
export const MARKETPLACE_CATALOG: readonly MarketCatalogEntry[] = PARSED_CATALOG_FILES.flatMap((parsed) =>
  parsed.entry ? [parsed.entry] : [],
);

/** Each extension's card subtext, by any name it goes by. */
export const EXT_TAGLINES: Readonly<Record<string, string>> = Object.assign(
  {},
  ...PARSED_CATALOG_FILES.map((parsed) => parsed.taglines),
);

/**
 * An extension's listing page as its developer writes it (`catalog.yaml`): the hero image's URL, its own brand logo's
 * URL when it has one, and the overview.
 */
interface ExtensionListing {
  hero?: string;
  /** The extension's own brand logo (`<folder>/ui/logo.svg` or `.png`), drawn on a white tile; unset, the tile is the glyph. */
  logo?: string;
  overview: readonly string[];
}

/**
 * Reads `listing.yaml`; a hero or logo path that names no file is dropped, so no page or tile draws a broken image
 * (a tile without a logo draws the glyph).
 */
export function parseListing(
  src: string,
  heroes: Readonly<Record<string, string>> = HERO_FILES,
  logos: Readonly<Record<string, string>> = LOGO_FILES,
): Readonly<Record<string, ExtensionListing>> {
  return Object.fromEntries(
    Object.entries(rec(rec(parseYaml(src)).listing)).flatMap(([name, v]) => {
      const item = rec(v);
      const hero = resolveAssetUrl(heroes, str(item.hero));
      const logo = resolveAssetUrl(logos, str(item.logo));
      const overview = list(item.overview).map(str).filter(Boolean);
      return [[name, { ...(hero ? { hero } : {}), ...(logo ? { logo } : {}), overview }]];
    }),
  );
}

/** Each extension's listing, by any name it goes by. */
export const EXT_LISTING: Readonly<Record<string, ExtensionListing>> = Object.fromEntries(
  PARSED_CATALOG_FILES.flatMap((parsed) => (parsed.listing ? [parsed.listing] : [])),
);

export const TIER_LABEL: Record<ExtensionTier, string> = {
  '1p': ADK_EXT_TIER_1P,
  partner: ADK_EXT_TIER_PARTNER,
  enterprise: ADK_EXT_TIER_ENTERPRISE,
  unverified: ADK_EXT_TIER_UNVERIFIED,
};

const GROUP_LABEL: Record<string, string> = {
  build: ADK_GROUP_BUILD,
  evaluate: ADK_GROUP_EVALUATE,
  ship: ADK_GROUP_SHIP,
  operate: ADK_GROUP_OPERATE,
  govern: ADK_GROUP_GOVERN,
};

/** Infers a category from manifest signals when no curated catalog entry names the extension. */
function inferSpecCategory(spec: ExtensionSpec): MarketCategory {
  const hay = `${spec.displayName} ${spec.description} ${spec.tabs.map((t) => `${t.title} ${t.description ?? ''}`).join(' ')}`;
  if (/dlp|soc2|guardrail|red-?team|owasp|jailbreak|prompt-injection|secops/i.test(hay)) return 'security';
  if (/otel|opentelemetry|drift|incident|on-call|telemetry/i.test(hay)) return 'observability';
  if (/eval|quality|benchmark/i.test(hay)) return 'quality';
  if (/slack|chat|teams|channel/i.test(hay)) return 'channels';
  return 'other';
}

/** One extension on the marketplace page, whatever it was read from. */
export interface MarketEntry {
  id: string;
  aliases?: readonly string[];
  name: string;
  publisher: string;
  tier: ExtensionTier;
  category: MarketCategory;
  stage?: MarketStage;
  icon: string;
  /** The extension's own brand logo (`listing.logo`): every tile draws it on white in place of `icon`; unset, the glyph. */
  logo?: string;
  /** Optional About markdown loaded by the hub from an installed extension's `ui/about.md`. */
  about?: string;
  /** The brand color; unset draws the glyph in muted ink. */
  color?: string;
  description: string;
  /** One short phrase for the card's subtext, from `EXT_TAGLINES`; unset, the card falls back to the description. */
  tagline?: string;
  /** The developer's listing (`EXT_LISTING`): the details page's hero and overview. */
  listing?: ExtensionListing;
  featured: boolean;
  fleet?: boolean;
  /** True when the extension declares a `bindings` hook (applies selectively to bound agents, not every agent). */
  binds?: boolean;
  preview?: MarketPreview;
  /** The terminal command that installs it; unset for ADK and for an extension with no known source. */
  command?: string;
  builtin: boolean;
  fits?: MarketFit;
  installed: boolean;
  /** On in ACC (the store's switch); hub-only and built-in entries are always on. */
  enabled: boolean;
  /** Whether ACC can switch it on or off (it has a store spec). */
  switchable: boolean;
  /** Built in, You, or the repos that list it; null while not installed. */
  from: string | null;
  version?: string;
  slots: MarketSlot[];
  /** Agents it is on for now (installed), or would serve (not installed). */
  agents: string[];
  reads: string[];
  runs: string[];
  /** CLI commands added by the extension (formatted as `agents-cli ...`). */
  cliCommands?: readonly string[];
  /** Coding-agent skills bundled by the extension. */
  skills?: readonly string[];
  spec?: ExtensionSpec;
  hub?: ExtensionSummary & { agent?: string };
}

const KNOWN_HOOK_SUFFIXES = new Set([
  'actions',
  'bindings',
  'evals',
  'list',
  'metrics',
  'panels',
  'settings',
  'signals',
  'status',
  'tabs',
  'traces',
]);

/**
 * Splits `extension-list/v1` commands into ACC read hooks, confirmation-gated action hooks,
 * and terminal CLI commands (`agents-cli ...`). Drops bare `hub` / `hub.<ext>` router commands.
 */
function classifyHubCommands(commands: readonly { name: string }[]): {
  reads: string[];
  runs: string[];
  cliCommands: string[];
} {
  const reads: string[] = [];
  const runs: string[] = [];
  const cliCommands: string[] = [];
  for (const cmd of commands) {
    const name = cmd.name.trim();
    if (!name) continue;
    if (name === 'hub' || name.startsWith('hub.')) {
      const parts = name.split('.');
      const suffix = parts[parts.length - 1]?.toLowerCase() ?? '';
      // Skip bare `hub` and 2-segment router entries like `hub.<ext>` unless the 2nd segment is itself a hook suffix.
      if (parts.length < 2 || (parts.length === 2 && !KNOWN_HOOK_SUFFIXES.has(suffix))) continue;
      if (suffix === 'actions') runs.push(name);
      else reads.push(name);
    } else {
      cliCommands.push(`agents-cli ${name.replace(/\./g, ' ')}`);
    }
  }
  return { reads, runs, cliCommands };
}

const WHERE_TO_STAGE: Readonly<Record<string, MarketStage>> = {
  [ADK_GROUP_BUILD.toLowerCase()]: 'build',
  [ADK_GROUP_EVALUATE.toLowerCase()]: 'evaluate',
  [ADK_GROUP_SHIP.toLowerCase()]: 'ship',
  [ADK_GROUP_OPERATE.toLowerCase()]: 'operate',
  [ADK_GROUP_GOVERN.toLowerCase()]: 'govern',
};

/**
 * Places a catalog entry into one of the five ADLC stage sections (`Build`, `Evaluate`, `Ship`, `Operate`, `Govern`),
 * derived from optional `stage` metadata in `marketplace.yaml`, `security` governance category, or `slots[].where`.
 */
export function stageOf(entry: Pick<MarketEntry, 'stage' | 'category' | 'slots'>): MarketStage {
  if (entry.stage) return entry.stage;
  if (entry.category === 'security') return 'govern';
  for (const slot of entry.slots) {
    const matched = WHERE_TO_STAGE[slot.where.trim().toLowerCase()];
    if (matched) return matched;
  }
  switch (entry.category) {
    case 'frameworks':
      return 'build';
    case 'quality':
      return 'evaluate';
    case 'channels':
      return 'ship';
    default:
      return 'operate';
  }
}

const catalogFor = (name: string) => MARKETPLACE_CATALOG.find((c) => c.names.includes(name));

/**
 * The one key an extension goes by in ACC's own state (its order and pins, `extensionLayout.ts`): the catalog's first
 * name for any name agents-cli or the hub reports, else the name itself. The same id as `MarketEntry.id`.
 */
export const canonicalExtensionId = (name: string): string => catalogFor(name)?.names[0] ?? name;

const specSlots = (spec: ExtensionSpec): MarketSlot[] =>
  spec.tabs.map((t) => ({ where: GROUP_LABEL[t.group] ?? t.group, label: t.title }));

const fitAgents = (fit: MarketFit, apps: readonly string[]): string[] => (fit === 'none' ? [] : [...apps]);

export interface MarketInputs {
  specs: readonly ExtensionSpec[];
  /** The hub's rows: user scope, then each repo's project-scope ones with the agent whose repo lists it. */
  hub: readonly (ExtensionSummary & { agent?: string })[];
  /** The fleet's agents, for "on for N agents" and "works with N of your agents". */
  apps: readonly string[];
  /** The agents ADK serves. */
  adkAgents: readonly string[];
  /** Optional Builder agent scope (`/agents/<agent>`, E8): scopes installed/enabled state to that agent. */
  scopedAgent?: string;
  /** Manifest display names resolved from live session entries and fleet rows (`extension_label`). */
  labels?: Readonly<Record<string, string>>;
  /** Extension ids known from live session/fleet state to contribute fleet scope. */
  fleetExtensions?: ReadonlySet<string>;
  /** Extension ids declaring a `bindings` hook (bind selectively to specific agents rather than every agent). */
  boundExtensions?: ReadonlySet<string>;
  /**
   * The hub's list came from a running hub (`useHubExtensionRows().authoritative`): it alone says what is installed, at
   * which scope and for which agents. The store's specs still give each extension's manifest (its pages, commands and
   * version), but their install records decide only on the fixture hub, where the store applies a change itself; on a
   * running hub they are the bundled demo records, which would put an extension on agents the hub never lists.
   */
  hubAuthoritative?: boolean;
  /** Served trust policy allowlist from `GET /api/v1/info`; re-evaluates spec tiers reactively once loaded. */
  trustAllowlist?: readonly TrustRule[];
}

type HubRow = MarketInputs['hub'][number];

/**
 * Where the hub's rows for one extension put it: a user-scope row puts it on every agent (and leads), else it is on
 * every agent whose repo lists it (an extension three repos list is on those three agents, not on the first).
 */
function hubReach(rows: readonly HubRow[], apps: readonly string[], scopedAgent?: string): { lead: HubRow; from: string; agents: string[] } {
  const lead = rows.find((r) => r.scope === 'user') ?? rows[0];
  const repoAgents = [...new Set(rows.flatMap((r) => (r.scope !== 'user' && r.agent ? [r.agent] : [])))];
  return {
    lead,
    from: lead.scope === 'user' ? ADK_EXT_SOURCE_YOU : accExtSourceRepo(repoAgents),
    agents: scopedAgent ? [scopedAgent] : lead.scope === 'user' ? [...apps] : repoAgents,
  };
}

/** Every extension the page lists: ADK, then installed ones, then the rest of the catalog, each once. */
export function marketEntries({
  specs,
  hub,
  apps,
  adkAgents,
  scopedAgent,
  labels,
  fleetExtensions,
  boundExtensions,
  hubAuthoritative = false,
  trustAllowlist,
}: MarketInputs): MarketEntry[] {
  const manifestLabel = (names: readonly string[]): string | undefined =>
    names.map((n) => labels?.[n]).find((v) => typeof v === 'string' && v.trim().length > 0);
  const fleetFlag = (names: readonly string[], slots: readonly MarketSlot[], cat?: MarketCatalogEntry): boolean =>
    fleetExtensions
      ? names.some((n) => fleetExtensions.has(n))
      : slots.some((s) => s.where === ADK_EXT_MARKET_SLOT_FLEET) ||
        Boolean(cat?.slots.some((s) => s.where === ADK_EXT_MARKET_SLOT_FLEET));
  const bindsFlag = (names: readonly string[], row?: ExtensionSummary): boolean =>
    Boolean(boundExtensions && names.some((n) => boundExtensions.has(n))) ||
    Boolean(row?.commands.some((c) => c.name === 'hub.bindings' || names.some((n) => c.name === `hub.${n}.bindings`)));
  const fromCatalog = (cat: MarketCatalogEntry): Omit<MarketEntry, 'installed' | 'enabled' | 'switchable' | 'from' | 'agents'> => ({
    id: cat.names[0],
    name: cat.displayName,
    publisher: cat.publisher,
    tier: cat.tier,
    category: cat.category,
    stage: cat.stage,
    icon: cat.icon,
    color: cat.color || undefined,
    description: cat.description,
    featured: !!cat.featured,
    preview: cat.preview,
    command: cat.command,
    builtin: !!cat.builtin,
    fits: cat.fits,
    slots: [...cat.slots],
    reads: [],
    runs: [],
  });
  // Built-in entries (ADK) lead: always installed and on, for the agents ADK serves.
  const out: MarketEntry[] = MARKETPLACE_CATALOG.filter((c) => c.builtin).map((cat) => {
    const served = scopedAgent ? (adkAgents.length === 0 || adkAgents.includes(scopedAgent) ? [scopedAgent] : []) : [...adkAgents];
    return {
      ...fromCatalog(cat),
      installed: scopedAgent ? adkAgents.length === 0 || adkAgents.includes(scopedAgent) : true,
      enabled: true,
      switchable: false,
      from: ADK_EXT_SOURCE_BUILT_IN,
      agents: served,
    };
  });
  const seen = new Set<string>(MARKETPLACE_CATALOG.filter((c) => c.builtin).flatMap((c) => c.names));
  const claim = (names: readonly string[]) => names.forEach((n) => seen.add(n));

  const scopedHub = scopedAgent ? hub.filter((r) => r.scope === 'user' || r.agent === scopedAgent) : hub;

  for (const spec of specs) {
    const cat = catalogFor(spec.id) ?? catalogFor(spec.name);
    claim([spec.id, spec.name, ...(cat?.names ?? [])]);
    const slots = specSlots(spec);
    // On a running hub the store's install records are demo data: only the hub's rows install anything.
    const recorded = spec.installed && !hubAuthoritative;
    const activeAgents = recorded
      ? [...new Set([...apps, ...spec.installs.flatMap((i) => (i.project ? [i.project] : []))])].filter((a) => inEffectFor(spec, a))
      : fitAgents(cat?.fits ?? 'none', apps);
    const scopedInstall = scopedAgent && !hubAuthoritative ? installFor(spec, scopedAgent) : undefined;
    const specInstalled = scopedAgent ? Boolean(scopedInstall) : recorded;
    const hubMatches = specInstalled
      ? []
      : scopedHub.filter((r) => r.name === spec.id || r.name === spec.name || Boolean(cat?.names.includes(r.name)));
    const reach = hubMatches.length ? hubReach(hubMatches, apps, scopedAgent) : null;
    const hubMatch = reach?.lead;
    const installed = specInstalled || Boolean(hubMatch);
    const enabled = specInstalled ? (scopedAgent ? inEffectFor(spec, scopedAgent) : spec.installed && spec.enabled) : Boolean(hubMatch);
    const from = !installed
      ? null
      : reach
        ? reach.from
        : scopedAgent && scopedInstall
          ? scopedInstall.scope === 'user'
            ? ADK_EXT_SOURCE_YOU
            : accExtSourceRepo([scopedAgent])
          : extensionSourceLabel(spec);
    const uniqueNames = [...new Set([spec.id, spec.name, ...(cat?.names ?? [])])];
    const resolvedSlots = slots.length ? slots : [...(cat?.slots ?? [])];
    const liveLabel = manifestLabel(uniqueNames);
    const explicitSpecLabel = spec.displayName !== spec.name ? spec.displayName : undefined;
    const specTier = hubMatch
      ? (hubMatch.tier ?? 'unverified')
      : trustAllowlist && spec.packageSource
        ? tierForSource(spec.packageSource, trustAllowlist)
        : spec.tier;
    const trustMatchesCatalog = !hubMatch
      ? true
      : Boolean(cat && hubMatch.scope === 'user' && specTier === cat.tier);
    const hubClassified = hubMatch ? classifyHubCommands(hubMatch.commands) : null;
    const specSkills = Object.keys(spec.manifest.skills ?? {});
    const specCliCommands = spec.cliCommands.map((c) => c.replace(/\./g, ' '));
    out.push({
      id: spec.id,
      aliases: uniqueNames,
      name: liveLabel ?? (hubMatch ? explicitSpecLabel : undefined) ?? (trustMatchesCatalog ? cat?.displayName : undefined) ?? spec.displayName,
      publisher: (trustMatchesCatalog ? cat?.publisher : undefined) ?? TIER_LABEL[specTier],
      tier: specTier,
      category: cat?.category ?? inferSpecCategory(spec),
      stage: cat?.stage,
      icon: cat?.icon ?? spec.icon,
      color: cat?.color || undefined,
      description: (trustMatchesCatalog ? cat?.description : undefined) ?? (hubMatch?.description || spec.description),
      featured: trustMatchesCatalog ? !!cat?.featured : false,
      fleet: fleetFlag(uniqueNames, resolvedSlots, cat),
      binds: bindsFlag(uniqueNames, hubMatch),
      preview: trustMatchesCatalog ? cat?.preview : undefined,
      command: trustMatchesCatalog
        ? (cat?.command ?? (spec.packageSource ? `agents-cli extension add ${spec.packageSource}` : undefined))
        : undefined,
      builtin: false,
      fits: cat?.fits,
      installed,
      enabled,
      switchable: specInstalled,
      from,
      version: hubMatch ? (hubMatch.version ?? (hubAuthoritative ? undefined : spec.version)) : spec.version,
      slots: resolvedSlots,
      agents: reach ? reach.agents : scopedAgent ? (enabled ? [scopedAgent] : []) : activeAgents,
      reads: hubClassified ? hubClassified.reads : spec.readCommands,
      runs: hubClassified ? hubClassified.runs : spec.writeCommands,
      cliCommands: hubClassified ? hubClassified.cliCommands : specCliCommands,
      skills: hubMatch ? hubMatch.skills : specSkills.length ? specSkills : undefined,
      spec,
      hub: hubMatch,
    });
  }

  for (const first of scopedHub) {
    if (seen.has(first.name)) continue;
    const cat = catalogFor(first.name);
    const uniqueNames = [...new Set([first.name, ...(cat?.names ?? [])])];
    claim(uniqueNames);
    // Every row the hub lists it in (the user's and each repo's), led by the user's.
    const reach = hubReach(
      scopedHub.filter((r) => uniqueNames.includes(r.name)),
      apps,
      scopedAgent,
    );
    const row = reach.lead;
    const classified = classifyHubCommands(row.commands);
    const rowSlots = [...(cat?.slots ?? [])];
    const resolvedTier = row.tier ?? 'unverified';
    const trustMatchesCatalog = Boolean(cat && row.scope === 'user' && resolvedTier === cat.tier);
    out.push({
      id: row.name,
      aliases: uniqueNames,
      name: manifestLabel(uniqueNames) ?? (trustMatchesCatalog ? cat?.displayName : undefined) ?? row.name,
      publisher: (trustMatchesCatalog ? cat?.publisher : undefined) ?? TIER_LABEL[resolvedTier],
      tier: resolvedTier,
      category: cat?.category ?? 'other',
      stage: cat?.stage,
      icon: cat?.icon ?? 'extension',
      color: cat?.color || undefined,
      description: (trustMatchesCatalog ? cat?.description : undefined) ?? row.description,
      featured: trustMatchesCatalog ? !!cat?.featured : false,
      fleet: fleetFlag(uniqueNames, rowSlots, cat),
      binds: bindsFlag(uniqueNames, row),
      preview: trustMatchesCatalog ? cat?.preview : undefined,
      command: trustMatchesCatalog ? cat?.command : undefined,
      builtin: false,
      fits: cat?.fits,
      installed: true,
      enabled: true,
      switchable: false,
      from: reach.from,
      version: row.version,
      slots: rowSlots,
      agents: reach.agents,
      reads: classified.reads,
      runs: classified.runs,
      cliCommands: classified.cliCommands,
      skills: row.skills,
      hub: row,
    });
  }

  for (const cat of MARKETPLACE_CATALOG) {
    if (cat.names.some((n) => seen.has(n))) continue;
    out.push({ ...fromCatalog(cat), installed: false, enabled: false, switchable: false, from: null, agents: fitAgents(cat.fits, apps) });
  }
  // The card's subtext, the details page's listing and the tile's logo: found by the entry's id or any name the catalog
  // knows it by. A validated hub-served `ui/logo.svg` takes precedence when the installed extension provides one.
  return out.map((e) => {
    const names = [e.id, ...(catalogFor(e.id)?.names ?? [])];
    const tagline = names.map((n) => EXT_TAGLINES[n]).find(Boolean);
    const listing = names.map((n) => EXT_LISTING[n]).find(Boolean);
    const logo = resolveEntryLogo(e.hub?.logo, listing?.logo);
    const about = typeof e.hub?.about === 'string' && e.hub.about.trim() ? e.hub.about.trim() : undefined;
    return {
      ...e,
      ...(tagline ? { tagline } : {}),
      ...(listing ? { listing } : {}),
      ...(logo ? { logo } : {}),
      ...(about ? { about } : {}),
    };
  });
}

const HUB_EXTENSION_LOGO_RE = /^\/brand\/extensions\/[a-z0-9][a-z0-9._-]{0,63}\/logo(?:\?v=[a-f0-9]+)?$/i;

const safeHubExtensionLogo = (value: string | undefined): string | undefined =>
  value && HUB_EXTENSION_LOGO_RE.test(value) ? value : undefined;

/** Prefers a validated same-origin hub extension logo over the static catalog listing logo. */
export function resolveEntryLogo(hubLogo: string | undefined, listingLogo: string | undefined): string | undefined {
  return safeHubExtensionLogo(hubLogo) ?? listingLogo;
}

/** All known alias names for `entry` (`id`, `aliases`, `hub.name`, `spec.name`). */
export function entryAliasesOf(entry: Pick<MarketEntry, 'id' | 'aliases' | 'hub' | 'spec'>): string[] {
  return [
    ...new Set([
      entry.id,
      ...(entry.aliases ?? []),
      ...(entry.hub ? [entry.hub.name] : []),
      ...(entry.spec ? [entry.spec.id, entry.spec.name] : []),
    ]),
  ];
}

/** Finds an entry by its canonical `id`, wire `hub.name`, `spec.name`, or catalog alias. */
export function findMarketEntry(entries: readonly MarketEntry[], id: string | null | undefined): MarketEntry | null {
  if (!id) return null;
  const direct = entries.find((e) => e.id === id);
  if (direct) return direct;
  const catNames = catalogFor(id)?.names ?? [id];
  return (
    entries.find((e) => entryAliasesOf(e).some((alias) => alias === id || catNames.includes(alias))) ?? null
  );
}

/** Whether an entry matches the search and the picked category. */
export function marketMatches(e: MarketEntry, query: string, category: MarketCategory | 'all'): boolean {
  if (category !== 'all' && e.category !== category) return false;
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [e.name, e.description, e.publisher, ...e.slots.map((s) => s.label)].some((t) => t.toLowerCase().includes(q));
}

/**
 * Resolves the active install scope of `entry` (`'all'`, a list of agent ids, or `null` when uninstalled / off),
 * for the card subtext and `AdkExtensionDialog`'s `AccMultiSelectField`.
 */
export function installScopeOfEntry(entry: MarketEntry): 'all' | string[] | null {
  if (!entry.installed || !entry.enabled) return null;
  if (entry.builtin) return 'all';
  if (entry.hub) {
    if (entry.hub.scope === 'user') return 'all';
    // Every agent whose repo lists it (`hubReach`), not only the repo the hub listed first.
    if (entry.agents.length > 0) return [...entry.agents];
    return entry.hub.agent ? [entry.hub.agent] : 'all';
  }
  if (entry.spec) {
    const hasUser = entry.spec.installs.some((i) => i.scope === 'user');
    if (hasUser && !(entry.spec.disabledProjects?.length)) return 'all';
    return [...entry.agents];
  }
  return entry.agents.length > 0 ? [...entry.agents] : 'all';
}

/** Human-readable destination phrase for an install scope ("all agents", "3 agents", or the single agent's name). */
export function installWhereOfScope(scope: 'all' | readonly string[]): string {
  if (scope === 'all') return ADK_EXT_CARD_ALL_IN_SENTENCE;
  if (scope.length === 1) return scope[0];
  return accExtAgentsCount(scope.length);
}

/** Formats raw manifest/hub command identifiers into plain-word phrases. */
export function plainCommandList(items: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of items) {
    const clean = raw
      .replace(/^hub\.?/, '')
      .replace(/[._-]+/g, ' ')
      .trim();
    if (!clean) continue;
    const sentence = clean.charAt(0).toUpperCase() + clean.slice(1);
    if (!seen.has(sentence.toLowerCase())) {
      seen.add(sentence.toLowerCase());
      out.push(sentence);
    }
  }
  return out;
}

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
 * Pure environment key, tier-role, and ranking owner (zero UI, copy, or hub dependencies so every layer
 * including `src/hub/` and `src/ui/` shares the exact same rules).
 */
export type DeploymentEnvKey = 'local' | 'dev' | 'staging' | 'prod' | (string & {});

export type EnvTierRole = 'dev' | 'staging' | 'prod';

export interface EnvRankInput {
  env?: string | null;
  tier?: EnvTierRole | null;
  stage?: string | null;
  order?: number | null;
}

export interface HubEnvironmentTiersConfig {
  tiers: readonly string[];
  promotion_order: readonly string[];
  serving_order: readonly string[];
  aliases: Readonly<Record<string, string>>;
}

/** Bootstrap default environment tier config matching `cli/src/google/agents/cli/_environments.py`. */
export const DEFAULT_HUB_ENVIRONMENTS: HubEnvironmentTiersConfig = {
  tiers: ['dev', 'staging', 'prod'],
  promotion_order: ['dev', 'staging', 'prod'],
  serving_order: ['prod', 'staging', 'dev'],
  aliases: {
    development: 'dev',
    stg: 'staging',
    stage: 'staging',
    prd: 'prod',
    production: 'prod',
  },
};

const RESERVED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function cleanStringList(values: unknown): string[] {
  if (!Array.isArray(values)) return [];
  const out: string[] = [];
  for (const v of values) {
    if (typeof v !== 'string') continue;
    const trimmed = v.trim();
    if (trimmed && !RESERVED_KEYS.has(trimmed) && !out.includes(trimmed)) out.push(trimmed);
  }
  return out;
}

function buildEnvKeyMap(
  tiers: readonly string[],
  aliases: Readonly<Record<string, string>>,
): Map<string, DeploymentEnvKey> {
  const map = new Map<string, DeploymentEnvKey>([['local', 'local']]);
  for (const tier of tiers) map.set(tier.toLowerCase(), tier);
  for (const [alias, canonical] of Object.entries(aliases)) {
    if (typeof canonical !== 'string') continue;
    const key = alias.trim().toLowerCase();
    const target = canonical.trim();
    if (!key || !target || RESERVED_KEYS.has(key) || RESERVED_KEYS.has(target)) continue;
    map.set(key, target);
  }
  return map;
}

function buildRankMap(order: readonly string[], localRank?: number): Map<string, number> {
  const map = new Map<string, number>();
  order.forEach((tier, index) => {
    map.set(tier, index);
  });
  if (localRank !== undefined) map.set('local', localRank);
  return map;
}

let activeTiers: ReadonlySet<string> = new Set(DEFAULT_HUB_ENVIRONMENTS.tiers);
let activePromotionOrder: readonly DeploymentEnvKey[] = [...DEFAULT_HUB_ENVIRONMENTS.promotion_order];
let activeEnvKey: Map<string, DeploymentEnvKey> = buildEnvKeyMap(
  DEFAULT_HUB_ENVIRONMENTS.tiers,
  DEFAULT_HUB_ENVIRONMENTS.aliases,
);
let activeServingRank: Map<string, number> = buildRankMap(
  DEFAULT_HUB_ENVIRONMENTS.serving_order,
  DEFAULT_HUB_ENVIRONMENTS.serving_order.length + 1,
);
let activePromotionRank: Map<string, number> = buildRankMap(DEFAULT_HUB_ENVIRONMENTS.promotion_order);

let envVersion = 0;
const envListeners = new Set<() => void>();

function notifyEnvListeners(): void {
  envVersion += 1;
  for (const listener of envListeners) listener();
}

/** Subscribes to updates from `applyHubEnvironments` / `resetHubEnvironments`. */
export function subscribeHubEnvironments(listener: () => void): () => void {
  envListeners.add(listener);
  return () => {
    envListeners.delete(listener);
  };
}

/** Monotonic version incremented whenever environment tier tables change. */
export function getHubEnvironmentsVersion(): number {
  return envVersion;
}

/** Applies environment tier ordering and aliases served by `GET /api/v1/info` (`hub-info/v1`). */
export function applyHubEnvironments(config: HubEnvironmentTiersConfig | undefined): void {
  if (!config || typeof config !== 'object') {
    resetHubEnvironments();
    return;
  }
  const tiers = cleanStringList(config.tiers);
  const effectiveTiers = tiers.length > 0 ? tiers : [...DEFAULT_HUB_ENVIRONMENTS.tiers];
  const promo = cleanStringList(config.promotion_order);
  const effectivePromo = promo.length > 0 ? promo : [...effectiveTiers];
  const serving = cleanStringList(config.serving_order);
  const effectiveServing = serving.length > 0 ? serving : [...effectivePromo].reverse();
  const aliases =
    config.aliases && typeof config.aliases === 'object' && !Array.isArray(config.aliases)
      ? config.aliases
      : DEFAULT_HUB_ENVIRONMENTS.aliases;

  activeTiers = new Set(effectiveTiers);
  activePromotionOrder = effectivePromo;
  activeEnvKey = buildEnvKeyMap(effectiveTiers, aliases);
  activeServingRank = buildRankMap(effectiveServing, effectiveServing.length + 1);
  activePromotionRank = buildRankMap(effectivePromo);
  notifyEnvListeners();
}

/** Resets environment tier rules to bootstrap defaults (for test isolation and hubs omitting `environments`). */
export function resetHubEnvironments(): void {
  activeTiers = new Set(DEFAULT_HUB_ENVIRONMENTS.tiers);
  activePromotionOrder = [...DEFAULT_HUB_ENVIRONMENTS.promotion_order];
  activeEnvKey = buildEnvKeyMap(DEFAULT_HUB_ENVIRONMENTS.tiers, DEFAULT_HUB_ENVIRONMENTS.aliases);
  activeServingRank = buildRankMap(
    DEFAULT_HUB_ENVIRONMENTS.serving_order,
    DEFAULT_HUB_ENVIRONMENTS.serving_order.length + 1,
  );
  activePromotionRank = buildRankMap(DEFAULT_HUB_ENVIRONMENTS.promotion_order);
  notifyEnvListeners();
}

/** Active canonical environment tiers in promotion order (`dev`, `staging`, `prod` by default). */
export function deploymentEnvs(): readonly DeploymentEnvKey[] {
  return activePromotionOrder;
}

/** Whether `value` is one of the hub's active canonical tiers. */
export function isCanonicalTier(value: string): boolean {
  return activeTiers.has(value);
}

const isTierRole = (value: string): value is EnvTierRole => activeTiers.has(value);

/** Normalizes any wire/CLI environment spelling (`prd`, `stg`, `dev`, `production`, ...) to a canonical key. */
export function envKeyOf(env: string): DeploymentEnvKey {
  const lowered = env.trim().toLowerCase();
  return activeEnvKey.get(lowered) ?? lowered;
}

/**
 * Resolves an environment's tier role (`'prod' | 'staging' | 'dev'`) or `null` when unset.
 * Honors explicit `tier` (validating against active tiers like CLI `row_tier`, including `null` for unset),
 * falling back to canonical `env` key and deprecated `stage`.
 */
export function envTierRoleOf(input: EnvRankInput): EnvTierRole | null {
  if (input.tier !== undefined) {
    return typeof input.tier === 'string' && isTierRole(input.tier) ? input.tier : null;
  }
  if (input.env) {
    const key = envKeyOf(input.env);
    if (isTierRole(key)) return key;
  }
  if (input.stage && input.stage !== 'Build') {
    const key = envKeyOf(input.stage);
    if (isTierRole(key)) return key;
  }
  return null;
}

/** Progress rank for furthest-tier rollups (`Build`/unset = 0, `dev` = 1, `staging` = 2, `prod` = 3). */
export function envTierProgressRank(input: EnvRankInput): number {
  const tier = envTierRoleOf(input);
  if (tier) {
    const rank = activePromotionRank.get(tier);
    if (rank !== undefined) return rank + 1;
  }
  return input.env?.trim() ? 1 : 0;
}

/** Rank for displaying serving environments Production-first (`Production` -> `Staging` -> `Development`, then unset/custom, `Local`, none). */
export function envServingRankOf(env: string | EnvRankInput): number {
  const unsetRank = activeTiers.size;
  const localRank = activeServingRank.get('local') ?? unsetRank + 1;
  const emptyRank = localRank + 1;
  if (typeof env === 'string') {
    const key = envKeyOf(env);
    const rank = activeServingRank.get(key);
    if (rank !== undefined) return rank;
    return env.trim() ? unsetRank : emptyRank;
  }
  const tier = envTierRoleOf(env);
  if (tier) {
    const rank = activeServingRank.get(tier);
    if (rank !== undefined) return rank;
  }
  const raw = env.env?.trim() ?? '';
  if (!raw) return emptyRank;
  if (envKeyOf(raw) === 'local') return localRank;
  return unsetRank;
}

/** Rank for displaying environments in promotion order (`dev` -> `staging` -> `prod` -> unset), matching `_environments.py`. */
export function envPromotionRankOf(env: string | EnvRankInput): number {
  const tier = typeof env === 'string' ? envTierRoleOf({ env }) : envTierRoleOf(env);
  if (tier) {
    const rank = activePromotionRank.get(tier);
    if (rank !== undefined) return rank;
  }
  return activeTiers.size;
}

function envOrderValueOf(input: EnvRankInput): number {
  return typeof input.order === 'number' && Number.isFinite(input.order) && input.order >= 0
    ? input.order
    : Number.MAX_SAFE_INTEGER;
}

/** Canonical Production-first comparator: tier (`prod` -> `staging` -> `dev` -> unset -> `local` -> none), then manifest `order`, then `env` name. */
export function compareEnvServing(a: EnvRankInput, b: EnvRankInput): number {
  const rankDiff = envServingRankOf(a) - envServingRankOf(b);
  if (rankDiff !== 0) return rankDiff;
  const orderDiff = envOrderValueOf(a) - envOrderValueOf(b);
  if (orderDiff !== 0) return orderDiff;
  return (a.env ?? '').localeCompare(b.env ?? '');
}

/** Canonical promotion-order comparator: tier (`dev` -> `staging` -> `prod` -> unset), then manifest `order`, then `env` name. */
export function compareEnvPromotion(a: EnvRankInput, b: EnvRankInput): number {
  const rankDiff = envPromotionRankOf(a) - envPromotionRankOf(b);
  if (rankDiff !== 0) return rankDiff;
  const orderDiff = envOrderValueOf(a) - envOrderValueOf(b);
  if (orderDiff !== 0) return orderDiff;
  return (a.env ?? '').localeCompare(b.env ?? '');
}

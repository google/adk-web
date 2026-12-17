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
 * Single deep module owning one agent's environment topology (`AgentRow[]` in, ordered plan out):
 *   - Declared manifest environments (`localRow.environments: [{ name, tier }]`, in manifest order)
 *   - Deployed rows, primary production env, furthest serving env
 *   - Next promotion target (`nextTargetEnv`)
 *   - Deploy dialog options (`deployDialogOptions`: keeps implicit `dev` for `infra cicd` manifests, carries tiers)
 *
 * Shared by `DeploymentsView` and `agentOverviewModel` so the Deploy dialog and Overview never disagree.
 */
import type { AgentRow } from '../../hub/types.ts';
import {
  compareEnvPromotion,
  compareEnvServing,
  deploymentEnvs,
  envKeyOf,
  envPromotionRankOf,
  envTierRoleOf,
  type EnvTierRole,
} from '../../lib/environment.ts';
import { isDeployedRow } from '../core/extensionRowsModel.ts';

const sameEnv = (a: string | undefined, b: string): boolean => !!a && envKeyOf(a) === envKeyOf(b);

interface DeclaredEnvEntry {
  name: string;
  tier: EnvTierRole | null;
  order: number;
}

interface AgentDeployDialogOptions {
  /** Environments in manifest/promotion order, deduplicated by canonical key. */
  environments: string[];
  /** Non-prod default environment when no explicit `initialEnv` is passed, or `null` when every preset is prod-tier. */
  defaultEnv: string | null;
  /** Known tier per environment name (from manifest and deployed rows). */
  envTiers: Record<string, EnvTierRole | null>;
}

export interface AgentEnvironmentPlan {
  /** Manifest-declared environments in manifest order (`[]` when none declared). */
  readonly declared: readonly DeclaredEnvEntry[];
  /** Deployed rows for this agent. */
  readonly deployed: readonly AgentRow[];
  /** True when any deployed row serves in a prod-tier environment. */
  readonly hasProdDeployed: boolean;
  /** Primary serving prod-tier environment name (Production-first, manifest-order tie-break), or `null`. */
  readonly prodEnv: string | null;
  /** First prod-tier environment declared in the manifest, or `null`. */
  readonly declaredProdEnv: string | null;
  /** Highest-tier deployed environment name (never picking an unset-tier env ahead of a tiered one), or `null`. */
  readonly furthestEnv: string | null;
  /** Tier and manifest order for one environment name from manifest or deployed rows. */
  metaOf(env: string): { env: string; tier: EnvTierRole | null; order?: number };
  /** Next deployment environment in promotion order, or `null` once serving in a prod-tier environment. */
  nextTargetEnv(): string | null;
  /** Options and tier map for `NewDeployDialog`. */
  deployDialogOptions(): AgentDeployDialogOptions;
}

function readDeclared(rows: readonly AgentRow[]): DeclaredEnvEntry[] {
  const local = rows.find((r) => r.target === 'local' && Array.isArray(r.environments) && r.environments.length > 0);
  if (!local?.environments) return [];
  const out: DeclaredEnvEntry[] = [];
  for (let i = 0; i < local.environments.length; i++) {
    const entry = local.environments[i];
    const name = entry?.name?.trim();
    if (!name) continue;
    const tier = entry.tier !== undefined ? entry.tier : envTierRoleOf({ env: name });
    out.push({ name, tier, order: i });
  }
  return out;
}

/** Builds the canonical environment plan for one agent from its `agents-list/v1` rows. */
export function agentEnvironmentPlanOf(rows: readonly AgentRow[]): AgentEnvironmentPlan {
  const declared = readDeclared(rows);
  const deployed = rows.filter(isDeployedRow);
  const prodRows = deployed.filter((r) => envTierRoleOf(r) === 'prod' && !!r.env);
  const hasProdDeployed = deployed.some((r) => envTierRoleOf(r) === 'prod');
  const prodEnv = prodRows.length ? ([...prodRows].sort(compareEnvServing)[0].env ?? null) : null;
  const declaredProdEnv = declared.find((e) => e.tier === 'prod')?.name ?? null;
  const deployedWithEnv = deployed.filter((r) => !!r.env);
  const furthestEnv = deployedWithEnv.length ? ([...deployedWithEnv].sort(compareEnvServing)[0].env ?? null) : null;

  const metaOf = (env: string): { env: string; tier: EnvTierRole | null; order?: number } => {
    const decl = declared.find((e) => sameEnv(e.name, env));
    const matched = rows.find((r) => r.env && sameEnv(r.env, env));
    const tier = decl ? decl.tier : matched ? envTierRoleOf(matched) : envTierRoleOf({ env });
    const order = decl ? decl.order : matched?.order;
    return { env, tier, ...(typeof order === 'number' ? { order } : {}) };
  };

  const nextTargetEnv = (): string | null => {
    if (hasProdDeployed) return null;
    if (declared.length > 0) {
      const ordered = declared
        .map((e) => ({ env: e.name, tier: e.tier, order: e.order }))
        .sort(compareEnvPromotion);

      if (deployed.length === 0) {
        // Never start on staging or prod: pick the first dev-tier declared env, else implicit `dev`.
        return ordered.find((e) => e.tier === 'dev' || envKeyOf(e.env) === 'dev')?.env ?? 'dev';
      }

      const tieredDeployed = deployed.filter((r) => envTierRoleOf(r) !== null);
      const highestDeployedRank = tieredDeployed.reduce((best, r) => Math.max(best, envPromotionRankOf(r)), -1);
      let lastDeployedIdx = -1;
      for (let i = 0; i < ordered.length; i++) {
        if (ordered[i].tier !== null && deployed.some((r) => sameEnv(r.env, ordered[i].env))) lastDeployedIdx = i;
      }
      if (lastDeployedIdx >= 0) {
        const next = ordered
          .slice(lastDeployedIdx + 1)
          .find((e) => e.tier !== null && envPromotionRankOf(e) >= highestDeployedRank);
        if (next) return next.env;
        // Every declared environment at or above the deployed tier is deployed, yet none is prod-tier: fall through.
      } else {
        // Only undeclared env(s) deployed (e.g. implicit `dev`, `uat`, or unset-tier): advance to the first tiered
        // declared env strictly above the deployed tier (for unset-tier alone, advance to declared prod).
        const nextAbove =
          highestDeployedRank < 0
            ? ordered.find((e) => e.tier === 'prod')
            : ordered.find((e) => e.tier !== null && envPromotionRankOf(e) > highestDeployedRank);
        if (nextAbove) return nextAbove.env;
      }
    }
    if (deployed.length === 0) return 'dev';
    const tiers = new Set(deployed.map((r) => envTierRoleOf(r)).filter((t): t is EnvTierRole => t !== null));
    if (tiers.has('prod')) return null;
    if (tiers.has('staging')) return declaredProdEnv ?? 'prod';
    if (tiers.has('dev')) return 'staging';
    // Only unset-tier custom environment(s) deployed: next milestone is production, never a phantom staging slot.
    return declaredProdEnv ?? 'prod';
  };

  const deployDialogOptions = (): AgentDeployDialogOptions => {
    const deployedInPromo = [...deployedWithEnv].sort(compareEnvPromotion);
    const envTiers: Record<string, EnvTierRole | null> = {};
    for (const d of declared) envTiers[d.name] = d.tier;
    const deployedNames: string[] = [];
    for (const r of deployedInPromo) {
      const name = r.env!;
      deployedNames.push(name);
      envTiers[name] = envTierRoleOf(r);
    }
    // `infra cicd` writes only `staging` and `prod` while `dev` stays implicit as the CLI default; keep `dev`
    // available whenever no dev-tier environment is declared.
    const base =
      declared.length > 0
        ? [
            ...(declared.some((e) => envKeyOf(e.name) === 'dev' || e.tier === 'dev') ? [] : ['dev']),
            ...declared.map((e) => e.name),
            ...deployedNames,
          ]
        : [...deploymentEnvs(), ...deployedNames];
    const seen = new Set<string>();
    const environments: string[] = [];
    for (const raw of base) {
      const key = envKeyOf(raw);
      if (raw && !seen.has(key)) {
        seen.add(key);
        environments.push(raw);
      }
    }
    const tierOf = (e: string): EnvTierRole | null => (e in envTiers ? (envTiers[e] ?? null) : envTierRoleOf({ env: e }));
    const defaultEnv =
      environments.find((e) => envKeyOf(e) === 'dev') ??
      environments.find((e) => tierOf(e) === 'dev') ??
      environments.find((e) => tierOf(e) !== 'prod') ??
      null;
    return { environments, defaultEnv, envTiers };
  };

  return {
    declared,
    deployed,
    hasProdDeployed,
    prodEnv,
    declaredProdEnv,
    furthestEnv,
    metaOf,
    nextTargetEnv,
    deployDialogOptions,
  };
}

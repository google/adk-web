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
 * Canonical environment key and UI label owner.
 *
 * Wire rows, URL parameters, and CLI flags keep their canonical identifiers (`dev`, `stg`, `staging`, `prd`, `prod`),
 * while canonical environment labels render through `envLabelOf`:
 *   - `'prod'` / `'prd'` / `'production'` -> `'Production'`
 *   - `'staging'` / `'stg'` / `'stage'`   -> `'Staging'`
 *   - `'dev'` / `'development'`           -> `'Development'`
 *   - `'local'`                           -> `'Local'`
 *   - Custom non-canonical environment names (`'prod-eu'`, `'canary-us'`, `'sandbox'`) render verbatim as defined.
 */
import {
  ACC_OVERVIEW_ENV_DEV,
  ACC_OVERVIEW_ENV_LOCAL,
  ACC_OVERVIEW_ENV_PROD,
  ACC_OVERVIEW_ENV_STAGING,
} from '../../copy.ts';
import {
  compareEnvPromotion,
  compareEnvServing,
  deploymentEnvs,
  envKeyOf,
  envPromotionRankOf,
  envServingRankOf,
  envTierRoleOf,
  isCanonicalTier,
  type DeploymentEnvKey,
  type EnvRankInput,
  type EnvTierRole,
} from '../../lib/environment.ts';

export {
  compareEnvPromotion,
  compareEnvServing,
  deploymentEnvs,
  envKeyOf,
  envPromotionRankOf,
  envServingRankOf,
  envTierRoleOf,
  isCanonicalTier,
  type DeploymentEnvKey,
  type EnvRankInput,
  type EnvTierRole,
};

const ENV_LABEL: Readonly<Record<string, string>> = {
  local: ACC_OVERVIEW_ENV_LOCAL,
  dev: ACC_OVERVIEW_ENV_DEV,
  staging: ACC_OVERVIEW_ENV_STAGING,
  prod: ACC_OVERVIEW_ENV_PROD,
};

/**
 * Formats canonical wire/CLI environment strings into their capitalized human labels
 * (`Production`, `Staging`, `Development`, `Local`) while keeping custom environment IDs verbatim.
 */
export function envLabelOf(env: DeploymentEnvKey): string {
  const trimmed = env.trim();
  if (!trimmed) return '';
  const mapped = ENV_LABEL[envKeyOf(trimmed)];
  if (mapped) return mapped;
  return trimmed;
}

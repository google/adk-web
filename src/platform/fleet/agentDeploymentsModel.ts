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
 * The Overview's Deployments table model (over `HubClient`): one row
 * per environment in promotion order, Local first when the agent has a repo here. Dev, Staging and Production always
 * have a row: an environment the agent isn't deployed to keeps its row and says Not deployed. The hub can't list an
 * environment that is declared but has no deployment yet, so the three are fixed and any other environment a
 * row names follows them. Pure: the agent's `agents-list/v1` rows in, rows out.
 */
import type { AgentRow } from '../../hub/index.ts';
import {
  compareEnvPromotion,
  compareEnvServing,
  deploymentEnvs,
  envKeyOf,
  envLabelOf,
  envServingRankOf,
  envTierRoleOf,
  isCanonicalTier,
  type DeploymentEnvKey,
  type EnvRankInput,
  type EnvTierRole,
} from '../../ui/shared/environment.ts';
import { isEndpointRow } from '../core/extensionRowsModel.ts';
import { classifyRowState, rowStateMeta } from './rowState.ts';

export {
  compareEnvPromotion,
  compareEnvServing,
  deploymentEnvs,
  envKeyOf,
  envLabelOf,
  envServingRankOf,
  envTierRoleOf,
  isCanonicalTier,
  type DeploymentEnvKey,
  type EnvRankInput,
  type EnvTierRole,
};
type DeploymentStatus = 'linked' | 'live' | 'updating' | 'failed' | 'stopped' | 'unknown' | 'none';

interface DeploymentEnvRow {
  key: DeploymentEnvKey;
  /** The agent's row there, if it has one. */
  row?: AgentRow;
  status: DeploymentStatus;
  /** The `env` the hub names (`stg`, `prd`, `staging`): what a trace-series read for it asks for. */
  env?: string;
}

const statusOf = (row: AgentRow | undefined): DeploymentStatus => {
  if (!row) return 'none';
  const kind = classifyRowState(row);
  if (kind === 'local') return 'linked';
  if (kind === 'not-deployed') return 'none';
  if (rowStateMeta(kind).failing) return 'failed';
  if (kind === 'updating') return 'updating';
  if (kind === 'serving') return 'live';
  if (kind === 'inactive') return 'stopped';
  return 'unknown';
};

/** The table's rows: Local (when the agent has a repo here), Development, Staging, Production, then any other environment. */
export function deploymentEnvRows(rows: readonly AgentRow[]): DeploymentEnvRow[] {
  const deployed = rows.filter((r) => isEndpointRow(r) && !!r.env);
  const byKey = new Map<DeploymentEnvKey, AgentRow>();
  for (const r of deployed) {
    const key = envKeyOf(r.env!);
    const held = byKey.get(key);
    // A serving row wins over a failing or undeployed one of the same environment (a canary beside a live service).
    if (!held || (statusOf(held) !== 'live' && statusOf(r) === 'live')) byKey.set(key, r);
  }
  const canonical = deploymentEnvs();
  const extra = [...byKey.keys()].filter((k) => !canonical.includes(k)).sort();
  const local = rows.find((r) => r.target === 'local');
  return [
    ...(local ? [{ key: 'local', row: local, status: 'linked' as const }] : []),
    ...[...canonical, ...extra].map((key) => {
      const row = byKey.get(key);
      return { key, row, status: statusOf(row), ...(row?.env ? { env: row.env } : {}) };
    }),
  ];
}

/**
 * Revision label for an `agents-list/v1` deployment row: the recorded git commit `ref` when present, else the live
 * runtime `active_revision` (Cloud Run revision name or Agent Runtime revision id) when reported, else null.
 */
export function deploymentRowRevisionOf(row: Pick<AgentRow, 'ref' | 'active_revision'>): string | null {
  const ref = typeof row.ref === 'string' ? row.ref.trim() : '';
  if (ref) return ref;
  const active = typeof row.active_revision === 'string' ? row.active_revision.trim() : '';
  return active || null;
}

/** Primary revision across an agent's serving rows, highest-tier environment first (Production before Staging/Dev). */
export function activeDeploymentRevisionOf(rows: readonly AgentRow[]): string | null {
  const ordered = [...rows].sort(compareEnvServing);
  for (const row of ordered) {
    const rev = deploymentRowRevisionOf(row);
    if (rev) return rev;
  }
  return null;
}

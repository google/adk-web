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

import type { Deployment } from '../core/adkTypes.ts';
import { TARGET_GLYPH, TARGET_LABEL, deploymentName, shortId } from '../core/format.ts';
import { compareEnvServing, envKeyOf, envLabelOf, envTierRoleOf } from './agentDeploymentsModel.ts';
import { classifyDeploymentState, rowStateMeta } from './rowState.ts';
import { ACC_ENV_TIER_UNSET, ADK_TRY_SWITCHER_FAILED } from '../../copy.ts';

export interface DeploymentOption {
  deployment: Deployment;
  id: string;
  optionKey: string;
  rawEnv: string | null;
  headline: string;
  supportingText: string;
  selectLabel: string;
  glyph: string;
  disabled: boolean;
  failed: boolean;
  isProd: boolean;
}

export function rawEnvOf(d: Pick<Deployment, 'env' | 'labels'>): string | null {
  const raw = (d.env ?? d.labels?.env ?? d.labels?.stage ?? '').trim();
  return raw || null;
}

function envOptionKeyOf(d: Pick<Deployment, 'id' | 'env' | 'labels'>): string {
  const raw = rawEnvOf(d);
  return raw ? envKeyOf(raw) : d.id;
}

export const canTalkToDeployment = (d: Deployment | undefined): boolean => Boolean(d && d.state !== 'failed');

export function stateLabelOf(d: Deployment): string {
  const kind = classifyDeploymentState(d);
  if (kind === 'failed') return ADK_TRY_SWITCHER_FAILED;
  return rowStateMeta(kind).label;
}

export function isProdDeployment(d: Pick<Deployment, 'env' | 'labels' | 'tier' | 'stage'> | undefined): boolean {
  if (!d) return false;
  const explicitEnv = d.env?.trim() || (!d.stage ? d.labels?.env?.trim() : '');
  if (!explicitEnv) return false;
  return envTierRoleOf({ env: explicitEnv, tier: d.tier, stage: d.stage }) === 'prod';
}

function appendUnique(parts: string[], value: string | null | undefined): string[] {
  const trimmed = value?.trim();
  if (!trimmed || parts.includes(trimmed)) return parts;
  return [...parts, trimmed];
}

function buildSelectLabel(d: Deployment, envHeadline: string | null, parts: readonly string[]): string {
  const name = deploymentName(d);
  const selectParts =
    envHeadline && envHeadline.toLowerCase() !== name.toLowerCase() ? appendUnique([envHeadline], undefined).concat(parts) : [...parts];
  const withUniqueName =
    envHeadline && selectParts.includes(name) ? selectParts.filter((p) => p !== name) : selectParts;
  return `${name}: ${withUniqueName.join(', ')}`;
}

/**
 * Formats deployments for environment pickers and dropdowns, disambiguating any rows whose headline and
 * metadata would otherwise collide by appending deployment name, GCP project, or short resource ID.
 */
export function formatDeploymentOptions(
  deployments: readonly Deployment[],
  options: { sort?: boolean } = {},
): DeploymentOption[] {
  const { sort = true } = options;
  const list = sort
    ? [...deployments].sort((a, b) =>
        compareEnvServing(
          { env: rawEnvOf(a), tier: a.tier, stage: a.stage, order: a.order },
          { env: rawEnvOf(b), tier: b.tier, stage: b.stage, order: b.order },
        ),
      )
    : [...deployments];

  interface DraftOption {
    deployment: Deployment;
    rawEnv: string | null;
    envHeadline: string | null;
    headline: string;
    parts: string[];
    selectParts: string[];
  }

  const drafts: DraftOption[] = list.map((d) => {
    const rawEnv = rawEnvOf(d);
    const envHeadline = rawEnv ? envLabelOf(rawEnv) : null;
    const headline = envHeadline ?? deploymentName(d);
    const baseParts = [
      TARGET_LABEL[d.target],
      stateLabelOf(d),
      d.region,
      d.tier === null ? ACC_ENV_TIER_UNSET : undefined,
    ].filter((p): p is string => Boolean(p));
    return {
      deployment: d,
      rawEnv,
      envHeadline,
      headline,
      parts: [...baseParts],
      selectParts: [...baseParts],
    };
  });

  const disambiguate = (keyFn: (item: DraftOption) => string, extraFn: (item: DraftOption) => string | null | undefined, target: 'menu' | 'select') => {
    const groups = new Map<string, DraftOption[]>();
    for (const item of drafts) {
      const k = keyFn(item);
      const bucket = groups.get(k);
      if (bucket) bucket.push(item);
      else groups.set(k, [item]);
    }
    for (const group of groups.values()) {
      if (group.length < 2) continue;
      for (const item of group) {
        const extra = extraFn(item);
        if (target === 'menu') item.parts = appendUnique(item.parts, extra);
        else item.selectParts = appendUnique(item.selectParts, extra);
      }
    }
  };

  // Disambiguate TrySwitcher menu rows (headline + parts).
  const menuKey = (item: DraftOption) => `${item.headline}\0${item.parts.join(', ')}`;
  disambiguate(menuKey, (item) => {
    const name = deploymentName(item.deployment);
    return name !== item.headline ? name : undefined;
  }, 'menu');
  disambiguate(menuKey, (item) => item.deployment.project, 'menu');
  disambiguate(menuKey, (item) => shortId(item.deployment.resourceName || item.deployment.id), 'menu');
  disambiguate(menuKey, (item) => shortId(item.deployment.id), 'menu');

  // Disambiguate TryDeployedDialog single-line select labels.
  const selectKey = (item: DraftOption) => buildSelectLabel(item.deployment, item.envHeadline, item.selectParts);
  disambiguate(selectKey, (item) => item.deployment.project, 'select');
  disambiguate(selectKey, (item) => shortId(item.deployment.resourceName || item.deployment.id), 'select');
  disambiguate(selectKey, (item) => shortId(item.deployment.id), 'select');

  return drafts.map((item) => {
    const d = item.deployment;
    return {
      deployment: d,
      id: d.id,
      optionKey: envOptionKeyOf(d),
      rawEnv: item.rawEnv,
      headline: item.headline,
      supportingText: item.parts.join(', '),
      selectLabel: buildSelectLabel(d, item.envHeadline, item.selectParts),
      glyph: TARGET_GLYPH[d.target],
      disabled: !canTalkToDeployment(d),
      failed: d.state === 'failed',
      isProd: isProdDeployment(d),
    };
  });
}

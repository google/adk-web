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
 * The header's environment picker: the environments the agent runs in, from the distinct `env` values on its
 * `agents-list/v1` rows (`HubClient.listAgents`, read through `useSelectedDeployment`). It replaces the deployment
 * picker Sessions, Logs and Monitoring drew in their filter rows: the hub reads by environment
 * (`/agents/{agent}/envs/{env}`), so one environment is one choice. The trigger names the environment and leads with
 * its runtime's glyph; each menu row adds where it runs (target · region). Environments declared in the manifest but
 * not deployed are not supported yet, so only deployed ones are listed. An All agents page uses `AdkEnvFilter` (Env: all).
 */
import React from 'react';
import { compareEnvServing, envKeyOf, envLabelOf } from '../../ui/shared/environment.ts';
import { deploymentEnvOf } from '../core/runtimeScope.ts';
import { TARGET_GLYPH, TARGET_LABEL } from '../core/format.ts';
import type { Deployment } from '../core/adkTypes.ts';
import { PillSelect } from './PageFrame.tsx';
import { ACC_ENV_ALL, ACC_ENV_ALL_SUPPORTING, ADK_PAGE_ENVIRONMENT, accEnvFilterLabel } from '../../copy.ts';

/** A deployment's environment: the row's `env` (kept in `labels.env`), else its id's `<agent>-<env>` suffix. */
const deploymentEnv = (app: string, d: Deployment): string => deploymentEnvOf(app, d);

export interface Environment {
  env: string;
  /** The deployment that serves it: the picked one when it is in this environment, else the first listed. */
  deployment: Deployment;
}

/** The agent's environments, once each, in Production-first promotion order. */
export function environments(app: string, deployments: readonly Deployment[], selectedId?: string): Environment[] {
  const ordered = [...deployments].sort((a, b) =>
    compareEnvServing(
      { env: deploymentEnv(app, a), tier: a.tier, stage: a.stage, order: a.order },
      { env: deploymentEnv(app, b), tier: b.tier, stage: b.stage, order: b.order },
    ),
  );
  const out = new Map<string, Environment>();
  for (const d of ordered) {
    const env = deploymentEnv(app, d);
    const seen = out.get(env);
    if (!seen) out.set(env, { env, deployment: d });
    else if (d.id === selectedId) seen.deployment = d;
  }
  return [...out.values()];
}

export const EnvPicker: React.FC<{
  id: string;
  app: string;
  deployments: readonly Deployment[];
  /** The picked deployment's id (`?deployment=`). */
  value: string;
  onChange: (deploymentId: string) => void;
}> = ({ id, app, deployments, value, onChange }) => {
  const envs = environments(app, deployments, value);
  const current = envs.find((e) => e.deployment.id === value) ?? envs[0];
  if (!current) return null;
  return (
    <PillSelect
      id={id}
      label={ADK_PAGE_ENVIRONMENT}
      compact
      value={current.env}
      onChange={(env) => {
        const next = envs.find((e) => e.env === env);
        if (next) onChange(next.deployment.id);
      }}
      options={envs.map(({ env, deployment: d }) => ({
        value: env,
        label: envLabelOf(env),
        supporting: `${TARGET_LABEL[d.target]}, ${d.region}`,
        icon: TARGET_GLYPH[d.target],
      }))}
    />
  );
};

/** `AdkEnvFilter`'s value for every environment. */
export const ADK_ENV_ALL = 'all';

/**
 * Env: all: the title row's environment filter on an All agents page, where no one agent's deployments
 * pick the list. `envs` are the environments the page's rows name (`AgentRow.env`, once each); `all` comes first and is
 * the default. Declared but undeployed environments are not supported yet. The page filters its own rows by the value.
 */
export const EnvFilter: React.FC<{
  id: string;
  envs: readonly string[];
  /** An env from `envs`, or `ADK_ENV_ALL`. */
  value: string;
  onChange: (env: string) => void;
}> = ({ id, envs, value, onChange }) => {
  const seenKeys = new Set<string>();
  const uniqueEnvs = envs.filter((env) => {
    if (!env || env === ADK_ENV_ALL) return false;
    const key = envKeyOf(env);
    if (seenKeys.has(key)) return false;
    seenKeys.add(key);
    return true;
  });
  const options = [
    { value: ADK_ENV_ALL, label: ACC_ENV_ALL, supporting: ACC_ENV_ALL_SUPPORTING },
    ...uniqueEnvs.map((env) => ({ value: env, label: accEnvFilterLabel(envLabelOf(env)) })),
  ];
  const matched =
    value === ADK_ENV_ALL
      ? ADK_ENV_ALL
      : (options.find((o) => o.value === value || (o.value !== ADK_ENV_ALL && envKeyOf(o.value) === envKeyOf(value)))?.value ??
          ADK_ENV_ALL);
  return (
    <PillSelect
      id={id}
      label={ADK_PAGE_ENVIRONMENT}
      compact
      value={matched}
      onChange={onChange}
      options={options}
    />
  );
};

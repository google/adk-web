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

// The header's environment picker lists the agent's environments once each, from the `env` on its agents-list/v1
// rows, and picks the deployment that serves the chosen one. It replaced the deployment picker.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { EnvPicker, environments } from '../EnvPicker.tsx';
import { deploymentEnvironments } from '../../../hub/fixtureEnvironments.ts';
import type { Deployment } from '../../core/adkTypes.ts';
import { ADK_PAGE_ENVIRONMENT } from '../../../copy.ts';

const base = { project: 'p', matchesApp: true, agent: 'billing' };
const dep = (id: string, env: string | undefined, target: Deployment['target'], region = 'us-central1'): Deployment => ({
  ...base,
  id,
  target,
  region,
  resourceName: `projects/p/locations/${region}/services/${id}`,
  labels: env ? { env } : {},
});

const PROD_RUN = dep('billing-prod', 'prod', 'cloud_run');
const STAGING = dep('billing-staging', 'staging', 'agent_runtime', 'europe-west1');
// A second row for prod (another region): one environment, still one choice.
const PROD_EU = dep('billing-prod-eu', 'prod', 'cloud_run', 'europe-west1');
// No env label: the id's `<agent>-<env>` suffix names it.
const DEV = dep('billing-dev', undefined, 'cloud_run');

afterEach(cleanup);

describe('adkEnvironments', () => {
  it('lists each environment once, in row order, falling back to the id suffix', () => {
    expect(environments('billing', [PROD_RUN, STAGING, PROD_EU, DEV]).map((e) => [e.env, e.deployment.id])).toEqual([
      ['prod', 'billing-prod'],
      ['staging', 'billing-staging'],
      ['dev', 'billing-dev'],
    ]);
  });

  it('keeps the picked deployment for its environment', () => {
    expect(environments('billing', [PROD_RUN, PROD_EU], 'billing-prod-eu')[0].deployment.id).toBe('billing-prod-eu');
  });

  it('orders environments Production-first regardless of input row order', () => {
    const devFirst = [
      dep('b-canary', 'canary-us', 'cloud_run', 'us-central1'),
      DEV,
      PROD_RUN,
    ];
    expect(environments('billing', devFirst).map((e) => e.env)).toEqual(['prod', 'dev', 'canary-us']);
  });

  it('keeps custom env deployments with -canary service suffix in deploymentEnvironments sorted by tier', () => {
    const bound = deploymentEnvironments([
      { id: 'c', target: 'cloud_run', state: 'ready', variant: 'canary', env: 'canary-us', tier: 'staging', project: 'p-stg', region: 'us-central1' },
      { id: 'd', target: 'cloud_run', state: 'ready', variant: 'main', env: 'dev', tier: 'dev', project: 'p-stg', region: 'us-central1' },
      { id: 'p', target: 'cloud_run', state: 'ready', variant: 'main', env: 'prod', tier: 'prod', project: 'p-prd', region: 'us-central1' },
    ]);
    expect(bound.map((b) => b.id)).toEqual(['prod', 'canary-us', 'dev']);
  });
});

describe('AdkEnvPicker', () => {
  it('names the environment on the trigger and where each runs in the menu; a pick reports its deployment', async () => {
    const onChange = vi.fn();
    render(<EnvPicker id="env" app="billing" deployments={[PROD_RUN, STAGING, DEV]} value="billing-prod" onChange={onChange} />);
    const trigger = document.getElementById('env')!;
    expect(trigger.getAttribute('aria-label')).toBe(`${ADK_PAGE_ENVIRONMENT}: Production, Cloud Run, us-central1`);
    // Compact: the trigger shows the canonical environment label only; where it runs stays in its name and the menu.
    expect(trigger.textContent).toContain('Production');
    expect(trigger.textContent).not.toContain('us-central1');
    fireEvent.click(trigger);
    expect(await screen.findByText('Agent Runtime, europe-west1')).toBeTruthy();
    fireEvent.click(screen.getByText('Staging'));
    expect(onChange).toHaveBeenCalledWith('billing-staging');
  });

  it('draws nothing without a deployment', () => {
    render(<EnvPicker id="env" app="billing" deployments={[]} value="" onChange={vi.fn()} />);
    expect(document.getElementById('env')).toBeNull();
  });
});

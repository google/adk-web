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

import { describe, expect, it } from 'vitest';
import { formatDeploymentOptions, isProdDeployment } from '../deploymentOptions.ts';
import type { Deployment } from '../../core/adkTypes.ts';

const base = (over: Partial<Deployment>): Deployment => ({
  id: 'd1',
  target: 'cloud_run',
  region: 'us-central1',
  project: 'acme-dev',
  resourceName: 'projects/acme-dev/locations/us-central1/services/issue-triage',
  displayName: 'issue-triage',
  state: 'ready',
  labels: {},
  matchesApp: true,
  ...over,
});

describe('formatDeploymentOptions', () => {
  it('disambiguates identical service names across environments and GCP projects', () => {
    const options = formatDeploymentOptions([
      base({
        id: 'stg-1',
        env: 'staging',
        stage: 'Staging',
        project: 'acme-staging',
        resourceName: 'projects/acme-staging/locations/us-central1/services/issue-triage',
        labels: { env: 'staging' },
      }),
      base({
        id: 'prd-1',
        env: 'prod',
        stage: 'Prod',
        project: 'acme-prod',
        resourceName: 'projects/acme-prod/locations/us-central1/services/issue-triage',
        labels: { env: 'prod' },
      }),
    ]);

    expect(options.map((o) => o.headline)).toEqual(['Production', 'Staging']);
    expect(new Set(options.map((o) => o.selectLabel)).size).toBe(2);
    expect(options[0].selectLabel).toContain('Production');
    expect(options[1].selectLabel).toContain('Staging');

    const unlabelled = formatDeploymentOptions(
      [
        base({ id: 'a', project: 'proj-alpha', resourceName: 'projects/proj-alpha/locations/us-central1/services/issue-triage' }),
        base({ id: 'b', project: 'proj-beta', resourceName: 'projects/proj-beta/locations/us-central1/services/issue-triage' }),
      ],
      { sort: false },
    );
    expect(new Set(unlabelled.map((o) => o.supportingText)).size).toBe(2);
    expect(unlabelled[0].supportingText).toContain('proj-alpha');
    expect(unlabelled[1].supportingText).toContain('proj-beta');
    expect(new Set(unlabelled.map((o) => o.selectLabel)).size).toBe(2);
  });

  it('disambiguates multiple deployments sharing the same environment', () => {
    const options = formatDeploymentOptions([
      base({
        id: 'dev-a',
        env: 'dev',
        stage: 'Dev',
        displayName: 'triage-canary',
        resourceName: 'projects/acme-dev/locations/us-central1/services/triage-canary',
        labels: { env: 'dev' },
      }),
      base({
        id: 'dev-b',
        env: 'dev',
        stage: 'Dev',
        displayName: 'triage-primary',
        resourceName: 'projects/acme-dev/locations/us-central1/services/triage-primary',
        labels: { env: 'dev' },
      }),
    ]);

    expect(options[0].supportingText).toContain('triage-canary');
    expect(options[1].supportingText).toContain('triage-primary');
    expect(new Set(options.map((o) => o.supportingText)).size).toBe(2);
  });
});

describe('isProdDeployment', () => {
  it('treats explicit prod env as prod while keeping unlisted rows with no env non-prod', () => {
    expect(isProdDeployment({ env: 'prod', stage: 'Prod', labels: { env: 'prod' } })).toBe(true);
    expect(isProdDeployment({ env: 'dev', stage: 'Dev', labels: { env: 'dev' } })).toBe(false);
    expect(isProdDeployment({ stage: 'Prod', labels: { env: 'prod' } })).toBe(false);
    expect(isProdDeployment({ env: 'preprod', stage: 'Dev', tier: null, labels: { env: 'preprod' } })).toBe(false);
  });
});

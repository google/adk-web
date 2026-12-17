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

// The Deployments page's rows, pure: promotion order, the deployment page's title, when it
// was last deployed, and the traffic split and active revision.
import { describe, expect, it } from 'vitest';
import type { Deployment } from '../../../platform/core/adkTypes.ts';
import { activeRevisionOf, cardTitleOf, endpointUrlOf, lastDeployAtOf, sortCards, toDeploymentCardRow, trafficSplitOf } from '../deploymentCardsModel.ts';

const dep = (id: string, over: Partial<Deployment> = {}): Deployment => ({
  id,
  target: 'cloud_run',
  region: 'us-central1',
  project: 'p',
  resourceName: id,
  labels: {},
  matchesApp: true,
  ...over,
});

describe('rows', () => {
  it('sorts Production, Staging, Dev, then deployments that serve none', () => {
    const rows = [
      toDeploymentCardRow(dep('x')),
      toDeploymentCardRow(dep('d', { env: 'dev' })),
      toDeploymentCardRow(dep('p', { env: 'prod' })),
      toDeploymentCardRow(dep('s', { env: 'staging' })),
    ];
    expect(sortCards(rows).map((r) => r.deployment.id)).toEqual(['p', 's', 'd', 'x']);
  });

  it('orders custom 5-env, multi-prod, and unset-tier deployments by tier then manifest order and extracts serviceName/envTag', () => {
    const rows = [
      toDeploymentCardRow(dep('legacy', { env: 'legacy-qa', tier: null, stage: 'Dev', resourceName: 'projects/p/locations/us-central1/services/cs-legacy' })),
      toDeploymentCardRow(dep('preprod', { env: 'preprod', tier: 'staging', order: 3 })),
      toDeploymentCardRow(dep('eu', { env: 'eu-prod', tier: 'prod', order: 5, displayName: 'cs-eu' })),
      toDeploymentCardRow(dep('qa', { env: 'qa', tier: 'staging', order: 2 })),
      toDeploymentCardRow(dep('dev', { env: 'dev', tier: 'dev', order: 0 })),
      toDeploymentCardRow(dep('us', { env: 'us-prod', tier: 'prod', order: 4 })),
      toDeploymentCardRow(dep('test', { env: 'test', tier: 'staging', order: 1 })),
    ];
    expect(sortCards(rows).map((r) => r.deployment.id)).toEqual(['us', 'eu', 'test', 'qa', 'preprod', 'dev', 'legacy']);
    expect(rows.find((r) => r.deployment.id === 'legacy')?.tierUnset).toBe(true);
    expect(rows.find((r) => r.deployment.id === 'legacy')?.serviceName).toBe('cs-legacy');
    expect(rows.find((r) => r.deployment.id === 'legacy')?.envTag).toBe('legacy-qa');
    expect(rows.find((r) => r.deployment.id === 'qa')?.tierUnset).toBe(false);
    expect(rows.find((r) => r.deployment.id === 'qa')?.envTag).toBe('qa');
    expect(rows.find((r) => r.deployment.id === 'eu')?.serviceName).toBe('cs-eu');
    expect(rows.find((r) => r.deployment.id === 'eu')?.envTag).toBe('eu-prod');
    expect(rows.find((r) => r.deployment.id === 'dev')?.envTag).toBe('dev');
  });

  it('titles a deployment by its service name regardless of environment tag', () => {
    expect(cardTitleOf(toDeploymentCardRow(dep('p', { target: 'agent_runtime', resourceName: 'projects/p/locations/us-central1/reasoningEngines/99', env: 'prod' })))).toBe('99');
    expect(cardTitleOf(toDeploymentCardRow(dep('svc', { displayName: 'my-svc', env: 'prod-eu' })))).toBe('my-svc');
    expect(cardTitleOf(toDeploymentCardRow(dep('untagged', { resourceName: 'projects/p/locations/us-central1/services/my-cloud-svc' })))).toBe('my-cloud-svc');
  });

  it('dates the last deploy from a deploy from here, else the update time, else the newest revision', () => {
    const revisions = [
      { name: 'r1', trafficPercent: 100, createTime: '2026-11-10T00:00:00Z' },
      { name: 'r2', trafficPercent: 0, createTime: '2026-11-12T00:00:00Z' },
    ];
    const bare = toDeploymentCardRow(dep('p', { env: 'prod' }));
    expect(lastDeployAtOf(bare, '2026-11-15T00:00:00Z', revisions)).toBe('2026-11-15T00:00:00Z');
    expect(lastDeployAtOf(toDeploymentCardRow(dep('p', { updateTime: '2026-11-14T00:00:00Z' })), null, revisions)).toBe('2026-11-14T00:00:00Z');
    expect(lastDeployAtOf(bare, null, revisions)).toBe(Date.parse('2026-11-12T00:00:00Z'));
    expect(lastDeployAtOf(bare, null, undefined)).toBeNull();
  });
});

describe('traffic', () => {
  const revisions = [
    { name: 'r1', trafficPercent: 10 },
    { name: 'r3', trafficPercent: 0 },
    { name: 'r2', trafficPercent: 90 },
  ];
  it('splits traffic most first, leaving out revisions with none', () => {
    expect(trafficSplitOf(revisions)).toEqual([
      { name: 'r2', percent: 90 },
      { name: 'r1', percent: 10 },
    ]);
  });
  it('names the active revision from traffic, else the labeled revision', () => {
    expect(activeRevisionOf(revisions, dep('p', { labels: { revision: 'f00ba12' } }))).toBe('r2');
    expect(activeRevisionOf(undefined, dep('p', { labels: { revision: 'f00ba12' } }))).toBe('f00ba12');
    expect(activeRevisionOf([], undefined)).toBeNull();
  });
  it('resolves the live endpoint URL from serviceUrl, else liveUrl, else null', () => {
    expect(endpointUrlOf(dep('p', { serviceUrl: 'https://svc.run.app' }), 'https://fallback.run.app')).toBe('https://svc.run.app');
    expect(endpointUrlOf(dep('p', { target: 'agent_runtime' }), 'https://engine-a2a.example.com')).toBe('https://engine-a2a.example.com');
    expect(endpointUrlOf(dep('p', { target: 'agent_runtime' }), null)).toBeNull();
  });
});

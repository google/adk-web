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

import { afterEach, describe, expect, it, vi } from 'vitest';
import { readJson } from '../../../hub/testing/jsonSchema.ts';
import {
  DEFAULT_REGION_FALLBACK,
  applyHubCapabilities,
  clearHubInfoCache,
  getHubCapabilitiesVersion,
  hubDefaultRegion,
  hubInfoQuery,
  hubTrustPolicyRules,
  readHubInfo,
  subscribeHubCapabilities,
  type AgentRow,
  type HubInfo,
} from '../../../hub/index.ts';
import { createFakeHubClient, HAS_OPTIONAL_MODULES } from '../../../hub/testing/index.ts';
import { getCloudStatus } from '../../cloud/cloudStatus.ts';
import { getDeployDefaults } from '../../core/hubMappers.ts';
import { getVersion } from '../../core/runtimeScope.ts';
import { fleetAgentsFromHubRows } from '../../fleet/fleetModel.ts';
import { marketEntries, TIER_LABEL } from '../marketplace.ts';
import { activeTrustAllowlist, DEFAULT_SOURCE_ALLOWLIST, tierForSource } from '../trust.ts';
import type { ExtensionSpec } from '../spec.ts';

describe('hub-info default_region and served trust policy', () => {
  afterEach(() => {
    clearHubInfoCache();
  });

  it('matches checked-in schemas/hub-info-defaults.json for default_region and trust_policy', () => {
    const defaults = readJson('schemas/hub-info-defaults.json') as {
      default_region: string;
      trust_policy: { rules: typeof DEFAULT_SOURCE_ALLOWLIST };
    };
    expect(DEFAULT_REGION_FALLBACK).toBe(defaults.default_region);
    expect(DEFAULT_SOURCE_ALLOWLIST).toEqual(defaults.trust_policy.rules);
  });

  it('rejects path traversal and host spoofing in tierForSource identically to CLI', () => {
    for (const hostile of [
      'https://github.com/google/../evil/repo',
      'https://github.com/google/%2e%2e/evil/repo',
      'https://github.com/google/%2E%2E/evil/repo',
      'google/../evil/repo',
      'https://github.com/google\\..\\evil/repo',
      'https://github.com@evil.com/google/repo',
    ]) {
      expect(tierForSource(hostile, DEFAULT_SOURCE_ALLOWLIST)).toBe('unverified');
    }
  });

  it('drives UI default region fallbacks from GET /api/v1/info default_region (including via getVersion)', async () => {
    const client = createFakeHubClient({
      getInfo: async () => ({
        schema: 'hub-info/v1',
        api_version: 'v1',
        contract_version: '1.0',
        min_contract_version: '1.0',
        default_region: 'europe-west4',
        trust_policy: {
          rules: [
            { match: 'github.com/google/*', tier: '1p' },
            { match: 'pypi://europe-west4-python.pkg.dev/my-corp/*', tier: 'enterprise' },
          ],
        },
        cli: { cli_version: '2.0.0', project_name: null, extensions: [] },
      }),
    });
    // Calling getVersion() routes through readHubInfo() and populates the shared cache.
    expect((await getVersion(client)).version).toBe('2.0.0');

    expect(hubDefaultRegion(client)).toBe('europe-west4');
    expect((await getCloudStatus(client)).region).toBe('europe-west4');
    expect((await getDeployDefaults(client, 'bot')).region).toBe('europe-west4');

    const rows = new Map<string, AgentRow[]>([
      [
        'bot',
        [
          {
            agent: 'bot',
            env: 'prod',
            target: 'cloud_run',
            where: 'my-proj',
            state: 'serving',
            state_kind: 'serving',
            you_can: ['view'],
            stage: 'Prod',
          },
        ],
      ],
    ]);
    const [agent] = fleetAgentsFromHubRows(rows, client);
    expect(agent.deployments[0].region).toBe('europe-west4');

    await readHubInfo(client);
    expect(hubTrustPolicyRules(client)).toEqual([
      { match: 'github.com/google/*', tier: '1p' },
      { match: 'pypi://europe-west4-python.pkg.dev/my-corp/*', tier: 'enterprise' },
    ]);
    expect(tierForSource('pypi://europe-west4-python.pkg.dev/my-corp/ext/gate==1.0')).toBe('enterprise');
  });

  it('does not let one caller aborting its signal cancel a shared in-flight getInfo request', async () => {
    let resolveInfo!: (value: HubInfo) => void;
    const getInfo = vi.fn(
      (signal?: AbortSignal) =>
        new Promise<HubInfo>((resolve, reject) => {
          signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
          resolveInfo = resolve;
        }),
    );
    const client = createFakeHubClient({ getInfo });
    const q = hubInfoQuery(client);

    const ac1 = new AbortController();
    const ac2 = new AbortController();
    const p1 = (q.queryFn as (ctx: { signal: AbortSignal }) => Promise<HubInfo>)({ signal: ac1.signal });
    const p2 = (q.queryFn as (ctx: { signal: AbortSignal }) => Promise<HubInfo>)({ signal: ac2.signal });

    expect(getInfo).toHaveBeenCalledTimes(1);
    expect(getInfo.mock.calls[0][0]).toBeUndefined();

    ac1.abort();
    await expect(p1).rejects.toMatchObject({ name: 'AbortError' });

    const payload: HubInfo = {
      schema: 'hub-info/v1',
      api_version: 'v1',
      contract_version: '1.0',
      min_contract_version: '1.0',
      default_region: 'europe-west1',
      cli: { cli_version: '2.0.0', project_name: null, extensions: [] },
    };
    resolveInfo(payload);
    await expect(p2).resolves.toEqual(payload);
  });

  it.skipIf(!HAS_OPTIONAL_MODULES)('never merges catalog publisher, command, description or tier onto repo-scope, mismatched-tier or legacy untiered hub rows', () => {
    // 1. Repo-scope extension named like a 1p catalog entry ('harbor').
    const repoSpoof = marketEntries({
      specs: [],
      hub: [
        {
          name: 'harbor',
          description: 'Untrusted repo extension pretending to be Harbor',
          scope: 'project',
          requires: null,
          tier: 'unverified',
          commands: [],
        },
      ],
      apps: ['bot'],
      adkAgents: ['bot'],
      hubAuthoritative: true,
    }).find((e) => e.id === 'harbor')!;
    expect(repoSpoof.tier).toBe('unverified');
    expect(repoSpoof.publisher).toBe(TIER_LABEL.unverified);
    expect(repoSpoof.publisher).not.toBe('Google');
    expect(repoSpoof.command).toBeUndefined();
    expect(repoSpoof.description).toBe('Untrusted repo extension pretending to be Harbor');

    // 2. Old hub omitting `tier` entirely on 'harbor': falls back to 'unverified', never cat.tier.
    const oldHub = marketEntries({
      specs: [],
      hub: [
        {
          name: 'harbor',
          description: 'From older hub without tier',
          scope: 'user',
          requires: null,
          commands: [],
        },
      ],
      apps: ['bot'],
      adkAgents: ['bot'],
      hubAuthoritative: true,
    }).find((e) => e.id === 'harbor')!;
    expect(oldHub.tier).toBe('unverified');
    expect(oldHub.publisher).toBe(TIER_LABEL.unverified);
    expect(oldHub.command).toBeUndefined();

    // 3. Verified user-scope 1p extension matching catalog tier DOES receive catalog metadata.
    const verified = marketEntries({
      specs: [],
      hub: [
        {
          name: 'harbor',
          description: 'Harbor CLI',
          scope: 'user',
          requires: null,
          tier: '1p',
          commands: [],
        },
      ],
      apps: ['bot'],
      adkAgents: ['bot'],
      hubAuthoritative: true,
    }).find((e) => e.id === 'harbor')!;
    expect(verified.tier).toBe('1p');
    expect(verified.publisher).toBe('Google');
    expect(verified.command).toBe('agents-cli extension add harbor --global');

    // 4. Spec matched by repo-scope hub row must not inherit catalog publisher/command/tier either.
    const exampleSpec = {
      id: 'example-ext',
      name: 'example-ext',
      displayName: 'Example Extension',
      version: '0.4.2',
      tier: '1p',
      manifest: { schema: 'agents-cli-extension/v1alpha1', name: 'example-ext' },
      packageSource: 'https://github.com/google/adk-recipes#example-ext',
      description: 'Demo spec description',
      icon: 'insights',
      installed: true,
      enabled: true,
      renderMode: 'a2ui',
      scope: 'user',
      extensionRoot: '~/.config/agents-cli/extensions/example-ext',
      tabKind: 'bundle',
      readCommands: [],
      writeCommands: [],
      commands: {},
      tabs: [],
      cliCommands: [],
      overrides: {},
      installs: [],
      manifestYaml: '',
    } as unknown as ExtensionSpec;
    const specRepoSpoof = marketEntries({
      specs: [exampleSpec],
      hub: [
        {
          name: 'example-ext',
          description: 'Repo-scoped spoofed extension',
          scope: 'project',
          requires: null,
          tier: 'unverified',
          commands: [],
        },
      ],
      apps: ['bot'],
      adkAgents: ['bot'],
      hubAuthoritative: true,
    }).find((e) => e.id === 'example-ext')!;
    expect(specRepoSpoof.tier).toBe('unverified');
    expect(specRepoSpoof.publisher).toBe(TIER_LABEL.unverified);
    expect(specRepoSpoof.command).toBeUndefined();
    expect(specRepoSpoof.description).toBe('Repo-scoped spoofed extension');
  });

  it('prefers CLI-served tier from extension-list/v1 and re-derives spec tiers from served trustAllowlist', () => {
    const spec = {
      id: 'corp-spec',
      name: 'corp-spec',
      displayName: 'Corp Spec',
      version: '1.0.0',
      tier: 'unverified',
      manifest: { schema: 'agents-cli-extension/v1alpha1', name: 'corp-spec' },
      packageSource: 'pypi://europe-west4-python.pkg.dev/my-corp/corp-spec==1.0.0',
      description: 'Org spec',
      icon: 'extension',
      installed: false,
      enabled: false,
      renderMode: 'a2ui',
      scope: 'user',
      extensionRoot: '~/.config/agents-cli/extensions/corp-spec',
      tabKind: 'bundle',
      readCommands: [],
      writeCommands: [],
      commands: {},
      tabs: [],
      cliCommands: [],
      overrides: {},
      installs: [],
      manifestYaml: '',
    } as unknown as ExtensionSpec;

    const entries = marketEntries({
      specs: [spec],
      hub: [
        {
          name: 'corp-audit',
          description: 'Internal org audit extension',
          scope: 'user',
          requires: null,
          tier: 'enterprise',
          commands: [],
        },
      ],
      apps: ['bot'],
      adkAgents: ['bot'],
      hubAuthoritative: true,
      trustAllowlist: activeTrustAllowlist([
        { match: 'github.com/google/*', tier: '1p' },
        { match: 'pypi://europe-west4-python.pkg.dev/my-corp/*', tier: 'enterprise' },
      ]),
    });

    const corp = entries.find((e) => e.id === 'corp-audit');
    expect(corp?.tier).toBe('enterprise');
    expect(corp?.publisher).toBe(TIER_LABEL.enterprise);

    const corpSpec = entries.find((e) => e.id === 'corp-spec');
    expect(corpSpec?.tier).toBe('enterprise');
    expect(corpSpec?.publisher).toBe(TIER_LABEL.enterprise);
  });

  it('notifies subscribeHubCapabilities and updates hubDefaultRegion/hubTrustPolicyRules via applyHubCapabilities', () => {
    const before = getHubCapabilitiesVersion();
    let notifications = 0;
    const unsub = subscribeHubCapabilities(() => {
      notifications += 1;
    });
    try {
      applyHubCapabilities({
        default_region: 'asia-northeast1',
        trust_policy: { rules: [{ match: 'github.com/partner/*', tier: 'partner' }] },
      });
      expect(getHubCapabilitiesVersion()).toBeGreaterThan(before);
      expect(notifications).toBeGreaterThan(0);
      expect(hubDefaultRegion()).toBe('asia-northeast1');
      expect(hubTrustPolicyRules()).toEqual([{ match: 'github.com/partner/*', tier: 'partner' }]);

      applyHubCapabilities({});
      expect(hubDefaultRegion()).toBe(DEFAULT_REGION_FALLBACK);
      expect(hubTrustPolicyRules()).toBeUndefined();
    } finally {
      unsub();
    }
  });
});

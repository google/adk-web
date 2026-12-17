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

// The marketplace model: per-extension catalog files, YAML parser helpers, and merging with store specs and hub rows.
import { describe, expect, it, vi } from 'vitest';
import type { ExtensionSummary } from '../../../hub/index.ts';
import type { ExtensionSpec } from '../../../platform/extensions/spec.ts';
import {
  MARKETPLACE_CATALOG,
  installScopeOfEntry,
  marketEntries,
  marketMatches,
  parseCatalogFile,
  parseListing,
  parseMarketplace,
} from '../../../platform/extensions/marketplace.ts';

const hubRow = (name: string, scope: 'user' | 'project' = 'user', tier: ExtensionSummary['tier'] = scope === 'user' ? '1p' : 'unverified'): ExtensionSummary => ({
  name,
  description: `${name} from agents-cli`,
  scope,
  requires: null,
  tier,
  commands: [{ name: `hub.${name}.tabs`, kind: 'add', description: '' }],
});

function makeSpec(id: string, over: Partial<ExtensionSpec> = {}): ExtensionSpec {
  return {
    id,
    name: id,
    displayName: id,
    version: '1.0.0',
    tier: 'partner',
    manifest: { schema: 'agents-cli-extension/v1alpha1', name: id },
    packageSource: `pypi:${id}`,
    description: `${id} description`,
    icon: 'extension',
    installed: true,
    enabled: true,
    renderMode: 'a2ui',
    scope: 'user',
    extensionRoot: `~/.config/agents-cli/extensions/${id}`,
    tabKind: 'bundle',
    readCommands: [],
    writeCommands: [],
    commands: {},
    tabs: [],
    cliCommands: [],
    overrides: {},
    installs: [{ name: id, source: `pypi:${id}`, ref: '1.0.0', sha: '0'.repeat(40), scope: 'user' }],
    manifestYaml: '',
    ...over,
  };
}

describe('per-extension catalog and YAML parsers', () => {
  it('lists ADK built in first in MARKETPLACE_CATALOG, even when __ACC_OPTIONAL_MODULES__ is false', async () => {
    expect(MARKETPLACE_CATALOG[0]).toMatchObject({ displayName: 'ADK', builtin: true });

    vi.stubGlobal('__ACC_OPTIONAL_MODULES__', false);
    vi.resetModules();
    try {
      const alpha = await import('../../../platform/extensions/marketplace.ts');
      const entries = alpha.marketEntries({ specs: [], hub: [], apps: ['my_agent'], adkAgents: ['my_agent'] });
      expect(entries.map((e) => e.id)).toEqual(['adk']);
    } finally {
      vi.unstubAllGlobals();
      vi.resetModules();
    }
  });

  it('skips nameless entries and falls back on unknown values', () => {
    const parsed = parseMarketplace('extensions:\n  - display_name: Nameless\n  - names: [x]\n    category: nope\n    tier: nope\n    fits: nope\n');
    expect(parsed).toHaveLength(1);
    expect(parsed[0]).toMatchObject({ displayName: 'x', category: 'other', tier: 'unverified', fits: 'none', icon: 'extension' });
  });

  it('parses per-extension catalog.yaml files and resolves hero/logo URLs', () => {
    const src = [
      'names: [example-ext]',
      'display_name: Example Ext',
      'publisher: Partner',
      'tier: partner',
      'category: quality',
      'stage: evaluate',
      'icon: anchor',
      'color: "#00ACC1"',
      'tagline: Example tagline',
      'description: Full example extension description.',
      'command: agents-cli extension add example-ext --global',
      'fits: local',
      'slots:',
      '  - { where: evaluate, label: Example tab }',
      'listing:',
      '  hero: example-ext/ui/hero.svg',
      '  logo: example-ext/ui/logo.svg',
      '  overview:',
      '    - Does one thing.',
    ].join('\n');
    const parsed = parseCatalogFile(
      src,
      { './catalog/example-ext/ui/hero.svg': '/ex/hero.svg' },
      { './catalog/example-ext/ui/logo.svg': '/ex/logo.svg' },
    );
    expect(parsed.entry).toMatchObject({ names: ['example-ext'], displayName: 'Example Ext', category: 'quality', stage: 'evaluate' });
    expect(parsed.taglines).toEqual({ 'example-ext': 'Example tagline' });
    expect(parsed.listing).toEqual(['example-ext', { hero: '/ex/hero.svg', logo: '/ex/logo.svg', overview: ['Does one thing.'] }]);
  });
});

describe('marketEntries', () => {
  it('lists ADK built-in first, then specs and authoritative hub rows without duplicates', () => {
    const partnerSpec = makeSpec('partner-ext', {
      displayName: 'Partner Ext',
      tabs: [{ id: 'checks', title: 'Checks', description: '', group: 'evaluate', icon: 'fact_check', route: '/ext/partner-ext/checks' }],
    });
    const entries = marketEntries({
      specs: [partnerSpec],
      hub: [hubRow('partner-ext'), { ...hubRow('custom-ext', 'project'), agent: 'repo_agent' }],
      apps: ['a', 'b'],
      adkAgents: ['a', 'b'],
      hubAuthoritative: true,
    });
    expect(entries.map((e) => e.id)).toContain('adk');
    expect(entries.filter((e) => e.id === 'partner-ext')).toHaveLength(1);
    expect(entries.find((e) => e.id === 'partner-ext')).toMatchObject({ installed: true, from: 'You', agents: ['a', 'b'] });
    expect(entries.find((e) => e.id === 'custom-ext')).toMatchObject({ installed: true, from: 'repo_agent repo', agents: ['repo_agent'] });
  });

  it('matches by name, publisher, description or slot within a category', () => {
    const [adk] = marketEntries({ specs: [], hub: [], apps: ['a'], adkAgents: ['a'] });
    expect(marketMatches(adk, 'deployments', 'all')).toBe(true);
    expect(marketMatches(adk, 'deployments', 'frameworks')).toBe(true);
    expect(marketMatches(adk, 'deployments', 'quality')).toBe(false);
    expect(marketMatches(adk, 'nonexistent', 'all')).toBe(false);
  });

  it('treats hubAuthoritative as sole source of install scope across user and project repos', () => {
    const repo = (name: string, agent: string) => ({ ...hubRow(name, 'project'), agent });
    const spec = makeSpec('partner-ext', {
      installed: true,
      installs: [{ name: 'partner-ext', source: 'pypi:partner-ext', ref: '1.0.0', sha: '0'.repeat(40), scope: 'project', project: 'app_one' }],
    });
    const hub = [repo('partner-ext', 'app_two'), repo('partner-ext', 'app_three')];
    const entry = marketEntries({
      specs: [spec],
      hub,
      apps: ['app_one', 'app_two', 'app_three'],
      adkAgents: [],
      hubAuthoritative: true,
    }).find((e) => e.id === 'partner-ext')!;
    expect(entry.agents).toEqual(['app_two', 'app_three']);
    expect(entry.from).toBe('app_two, app_three repos');
    expect(installScopeOfEntry(entry)).toEqual(['app_two', 'app_three']);
  });
});

describe('parseListing', () => {
  it('resolves a logo path against the logo files and drops one that names no file, as it does a hero', () => {
    const src = [
      'listing:',
      '  a:',
      '    hero: a/ui/hero.svg',
      '    logo: a/ui/logo.svg',
      '    overview:',
      '      - Does one thing.',
      '  b:',
      '    logo: b/ui/logo.png',
      '  c:',
      '    overview:',
      '      - Has no logo.',
      '',
    ].join('\n');
    const parsed = parseListing(
      src,
      { './catalog/a/ui/hero.svg': '/a/hero.svg' },
      { './catalog/a/ui/logo.svg': '/a/logo.svg' },
    );
    expect(parsed.a).toEqual({ hero: '/a/hero.svg', logo: '/a/logo.svg', overview: ['Does one thing.'] });
    expect(parsed.b).toEqual({ overview: [] });
    expect(parsed.c).toEqual({ overview: ['Has no logo.'] });
  });

  it('uses a validated same-origin hub extension logo and rejects untrusted external URLs', () => {
    const entries = marketEntries({
      specs: [],
      hub: [
        {
          name: 'custom-manager',
          description: 'Custom extension',
          scope: 'user',
          requires: '>=0.1',
          tier: 'unverified',
          logo: '/brand/extensions/custom-manager/logo?v=0123456789abcdef',
          commands: [],
        },
        {
          name: 'bad-logo-ext',
          description: 'Untrusted logo URL',
          scope: 'user',
          requires: '>=0.1',
          tier: 'unverified',
          logo: 'https://evil.example/logo.svg',
          commands: [],
        },
      ],
      apps: [],
      adkAgents: [],
    });
    expect(entries.find((e) => e.id === 'custom-manager')?.logo).toBe(
      '/brand/extensions/custom-manager/logo?v=0123456789abcdef',
    );
    expect(entries.find((e) => e.id === 'bad-logo-ext')?.logo).toBeUndefined();
  });
});

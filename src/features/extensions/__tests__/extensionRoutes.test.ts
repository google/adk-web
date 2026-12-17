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
import { ROUTES } from '../../../routes.ts';
import { navModelFor, navItems } from '../../navigation/navModel.ts';
import { extensionModulesFor } from '../testing/nav.ts';
import { createExtensionHost } from '../../../platform/extensions/index.ts';
import { extensionSpecs, loadExtensionSources, parseExtensionList, parseManifest } from '../../../platform/extensions/loader.ts';
import { extensionForTab, extensionTabRoute } from '../../../platform/extensions/routes.ts';
import { SOURCE_ALLOWLIST, activeTrustAllowlist, tierForSource } from '../../../platform/extensions/trust.ts';
import type { ExtensionSpec } from '../../../platform/extensions/spec.ts';

const PARTNER_MANIFEST = [
  'schema: agents-cli-extension/v1alpha1',
  'name: partner-ext',
  'description: Partner observability tools.',
  'commands:',
  '  add:',
  '    partner-status:',
  '      run: [uv, run, partner, status]',
  '      effects: read',
  '    partner-sync:',
  '      run: [uv, run, partner, sync]',
  '      effects: write',
  'acc:',
  '  display_name: Partner Ext',
  '  tabs:',
  '    drift:',
  '      title: Drift',
  '      description: Track quality drift',
  '      group: evaluate',
  '      icon: insights',
  '      view:',
  '        command: partner-status',
  '        actions:',
  '          sync: partner-sync',
].join('\n');

const ENTERPRISE_MANIFEST = [
  'schema: agents-cli-extension/v1alpha1',
  'name: enterprise-ext',
  'description: Enterprise runtime link.',
  'commands:',
  '  add:',
  '    ent-ui:',
  '      run: [uv, run, ent, ui]',
  'acc:',
  '  display_name: Enterprise Ext',
  '  tabs:',
  '    console:',
  '      title: Console',
  '      group: operate',
  '      icon: memory',
  '      link:',
  '        command: ent-ui',
].join('\n');

const PROJECT_RECORDS = [
  'extensions:',
  '  - name: partner-ext',
  '    source: pypi:acc-ext-partner==1.2.0',
  '    ref: 1.2.0',
  '    sha: aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  '    scope: project',
].join('\n');

const SYNTHETIC_SPECS: ExtensionSpec[] = extensionSpecs({
  manifests: [
    { path: 'extensions/partner-ext/agents-cli-extension.yaml', yaml: PARTNER_MANIFEST, manifest: parseManifest(PARTNER_MANIFEST, 'partner-ext') },
    { path: 'extensions/enterprise-ext/agents-cli-extension.yaml', yaml: ENTERPRISE_MANIFEST, manifest: parseManifest(ENTERPRISE_MANIFEST, 'enterprise-ext') },
  ],
  installed: parseExtensionList(PROJECT_RECORDS, 'projects/billing_assistant/agents-cli-extensions.yaml').map((e) => ({
    name: e.name,
    source: e.source ?? '',
    ref: e.ref ?? '',
    sha: e.sha ?? '',
    scope: 'project' as const,
    project: 'billing_assistant',
  })),
  catalog: [
    {
      name: 'enterprise-ext',
      source: 'pypi://us-central1-python.pkg.dev/acme-prod/ext/enterprise-ext==2.0.0',
      ref: '2.0.0',
      scope: 'user',
    },
  ],
});

const ext = (id: string) => SYNTHETIC_SPECS.find((e) => e.id === id)!;

describe('the store, from extension manifests and install records', () => {
  it('lists installed extensions before catalog offers', () => {
    expect(SYNTHETIC_SPECS.map((e) => `${e.id}${e.installed ? '' : ' (offered)'}`)).toEqual([
      'partner-ext',
      'enterprise-ext (offered)',
    ]);
    expect(loadExtensionSources().manifests.every((f) => f.manifest.schema === 'agents-cli-extension/v1alpha1')).toBe(true);
  });

  it('derives version, tier, scope and source from install records/catalog and allowlist', () => {
    expect([ext('partner-ext').version, ext('partner-ext').tier, ext('partner-ext').scope, ext('partner-ext').installed]).toEqual([
      '1.2.0',
      'partner',
      'project',
      true,
    ]);
    expect([ext('enterprise-ext').version, ext('enterprise-ext').tier, ext('enterprise-ext').scope, ext('enterprise-ext').installed]).toEqual([
      '2.0.0',
      'enterprise',
      'user',
      false,
    ]);
    expect(ext('enterprise-ext').packageSource).toBe('pypi://us-central1-python.pkg.dev/acme-prod/ext/enterprise-ext==2.0.0');
  });

  it('trusts sources only through the allowlist', () => {
    expect(SOURCE_ALLOWLIST.length).toBeGreaterThan(0);
    expect(tierForSource('https://github.com/google/adk-recipes#sample')).toBe('1p');
    const customAllowlist = activeTrustAllowlist([{ match: 'pypi:acc-ext-*', tier: 'partner' }]);
    expect(tierForSource('pypi:acc-ext-demo==1.0.0', customAllowlist)).toBe('partner');
    expect(tierForSource('https://github.com/someone/google-lookalike')).toBe('unverified');
    expect(tierForSource('https://github.com.evil.example/google/x')).toBe('unverified');
  });

  it('reads read and write commands and link specs from manifests', () => {
    expect([ext('partner-ext').readCommands, ext('partner-ext').writeCommands]).toEqual([['partner-status'], ['partner-sync']]);
    expect(ext('enterprise-ext').linkSpec).toEqual({ command: 'ent-ui' });
  });
});

describe('generic extension routes', () => {
  it('resolves a bare tab id to its owning extension', () => {
    expect(extensionForTab(SYNTHETIC_SPECS, { tab: 'drift' })?.id).toBe('partner-ext');
    expect(extensionForTab(SYNTHETIC_SPECS, { extension: 'enterprise-ext', tab: 'drift' })).toBeUndefined();
  });
});

describe('nav entries from manifests', () => {
  it('mounts installed extension tabs in nav and highlights selected extension tab', () => {
    const host = createExtensionHost({ initialExtensions: SYNTHETIC_SPECS });
    host.installExtension('enterprise-ext', 'billing_assistant');
    const modules = extensionModulesFor(host.getState().extensions, 'billing_assistant');
    expect(modules.map((m) => `${m.id} ${m.route}`)).toEqual([
      `drift ${extensionTabRoute('partner-ext', 'drift')}`,
      `console ${extensionTabRoute('enterprise-ext', 'console')}`,
    ]);
    const nav = navModelFor({
      path: extensionTabRoute('partner-ext', 'drift'),
      app: 'billing_assistant',
      extensionModules: modules,
    });
    expect(nav.level).toBe('agent');
    expect(navItems(nav).filter((i) => i.selected).map((i) => i.id)).toEqual(['drift']);
    const items = navItems(
      navModelFor({
        path: ROUTES.DEV_TOOLS_ADK_PLAYGROUND,
        app: 'billing_assistant',
        localApps: ['billing_assistant'],
        extensionModules: modules,
      }),
    ).map((i) => `${i.id}${i.externalLink ? ' ↗' : ''}`);
    expect(items).toContain('console ↗');
  });
});

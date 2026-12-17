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
import type { AgentRow, ExtensionBindingsDoc, SignalsDoc } from '../../../../hub/index.ts';
import type { MarketEntry } from '../../../../platform/extensions/marketplace.ts';
import { buildToolbarExtensions } from '../../toolbar/extToolbarModel.ts';
import { factSectionsOf } from '../extensionFacts.ts';
import { boundModelOf, type ExtensionAgentsModel } from '../ExtensionAgentsTab.tsx';

const deployedRow = (agent: string, url: string): AgentRow =>
  ({ agent, target: 'cloud_run', url, state_kind: 'serving', env: 'prod' }) as AgentRow;
const undeployedRow = (agent: string): AgentRow => ({ agent, target: 'cloud_run' }) as AgentRow;
const rows = [deployedRow('support', 'https://support.run.app'), deployedRow('triage', 'https://triage.run.app'), undeployedRow('evals-only')];
const all: ExtensionAgentsModel = { kind: 'all', enabled: ['support', 'triage', 'evals-only'], candidates: [] };
const bindings: ExtensionBindingsDoc = {
  schema: 'extension-bindings/v1',
  extension: 'agent-channels',
  applies_to: 'binds',
  bind: { title: 'Publish an agent', ready: 'Ready to publish' },
  bindings: [
    { agent: 'support', summary: 'Gateway', panel: 'channels' },
    { agent: 'not-listed', summary: 'Gateway' },
  ],
  notes: [],
};

describe('boundModelOf ([extension bound agents])', () => {
  it('is on the bound agents the hub lists, and ready on the deployed rest', () => {
    const model = boundModelOf(all, bindings, rows);
    expect(model).toMatchObject({ kind: 'bound', enabled: ['support'], candidates: ['triage'], bind: bindings.bind });
    expect(model.bindings?.get('support')?.panel).toBe('channels');
  });

  it('includes a deployed Agent Runtime row without a url in candidates', () => {
    const runtimeRow = {
      agent: 'travel_desk_agent',
      target: 'agent_runtime',
      state: 'deployed',
      state_kind: 'serving',
      env: 'prod',
      registered: true,
      you_can: ['view', 'chat'],
    } as AgentRow;
    const base: ExtensionAgentsModel = { kind: 'all', enabled: ['support', 'travel_desk_agent', 'evals-only'], candidates: [] };
    const model = boundModelOf(base, bindings, [rows[0], runtimeRow, rows[2]]);
    expect(model).toMatchObject({ kind: 'bound', enabled: ['support'], candidates: ['travel_desk_agent'], bind: bindings.bind });
  });

  it('excludes a row with a url when state_kind is missing', () => {
    const missingRow = {
      agent: 'stale_agent',
      target: 'cloud_run',
      url: 'https://stale.run.app',
      state_kind: 'missing',
      env: 'prod',
    } as AgentRow;
    const base: ExtensionAgentsModel = { kind: 'all', enabled: ['support', 'stale_agent'], candidates: [] };
    const model = boundModelOf(base, bindings, [rows[0], missingRow]);
    expect(model).toMatchObject({ kind: 'bound', enabled: ['support'], candidates: [], bind: bindings.bind });
  });

  it('keeps the base model for any other shape, no bind words, or no read yet', () => {
    expect(boundModelOf(all, { ...bindings, applies_to: 'overlays' }, rows)).toBe(all);
    expect(boundModelOf(all, { ...bindings, bind: undefined }, rows)).toBe(all);
    expect(boundModelOf(all, undefined, rows)).toBe(all);
  });

  it('filters candidate rows by bind.targets when specified', () => {
    const runtimeRow = {
      agent: 'travel_desk_agent',
      target: 'agent_runtime',
      state: 'deployed',
      state_kind: 'serving',
      env: 'prod',
    } as AgentRow;
    const targetFiltered: ExtensionBindingsDoc = {
      ...bindings,
      bind: { title: 'Publish an agent', ready: 'Ready to publish', targets: ['cloud_run'] },
    };
    const base: ExtensionAgentsModel = { kind: 'all', enabled: ['support', 'triage', 'travel_desk_agent'], candidates: [] };
    const model = boundModelOf(base, targetFiltered, [rows[0], rows[1], runtimeRow]);
    expect(model.candidates).toEqual(['triage']);
  });
});

describe('factSectionsOf (About page polish)', () => {
  it('renders slots, CLI & skills, structured permissions without router hooks, and omits missing version', () => {
    const entry = {
      id: 'example-channels',
      name: 'Example Channels',
      publisher: 'Google',
      tier: '1p',
      category: 'channels',
      stage: 'operate',
      description: 'Publish agents to chat.',
      command: 'agents-cli extension add example-channels --global',
      cliCommands: ['agents-cli publish slack', 'agents-cli channels'],
      skills: ['agents-cli-example-channels'],
      reads: ['hub.example-channels', 'hub.example-channels.panels', 'hub.example-channels.bindings', 'hub.example-channels.signals'],
      runs: ['hub.example-channels.actions'],
      slots: [
        { where: 'Operate', label: 'Channels' },
        { where: 'Actions', label: 'Publish to Slack and WhatsApp' },
      ],
      version: undefined,
    } as unknown as MarketEntry;

    const sections = factSectionsOf(entry);
    expect(sections.map((s) => s.id)).toEqual(['adds', 'cli', 'permissions', 'information']);
    expect(sections[0].facts).toEqual([
      { label: 'Operate', value: 'Channels' },
      { label: 'Actions', value: 'Publish to Slack and WhatsApp' },
    ]);
    expect(sections[1].facts).toEqual([
      { label: 'Install', value: 'agents-cli extension add example-channels --global', mono: true },
      {
        label: 'Commands',
        value: 'agents-cli publish slack; agents-cli channels',
        items: ['agents-cli publish slack', 'agents-cli channels'],
        mono: true,
      },
      { label: 'Skills', value: 'agents-cli-example-channels', mono: true },
    ]);
    expect(sections[2].facts[0].items).toEqual([
      'Reads extension dashboards and agent status pages',
      'Reads which agents this extension is connected to',
      'Checks for health warnings and attention items',
    ]);
    expect(sections[2].facts[0].value).not.toContain('Example channels');
    expect(sections[2].facts[0].value).not.toContain('hub.example-channels');
    expect(sections[2].facts[1].value).toBe('Runs extension actions when you trigger them');
    expect(sections[3].facts.find((f) => f.label === 'Version')).toBeUndefined();
  });
});

describe('buildToolbarExtensions (signal badges for binding extensions)', () => {
  it('surfaces open high-severity signals from a binding extension as an error attention badge', () => {
    const signals: SignalsDoc['signals'] = [
      {
        id: 'gateway-not-ready.github-channels',
        agent: 'github',
        source: 'example-channels',
        category: 'reliability',
        kind: 'channels.gateway_not_ready',
        severity: 'high',
        state: 'open',
        title: "github's chat gateway isn't ready",
        reason: 'Cloud Run reports github-channels as not ready.',
        links: {},
        first_seen: '2026-12-08T00:00:00Z',
        last_seen: '2026-12-08T00:00:00Z',
        admitted_to_attention: true,
      },
    ];
    const items = buildToolbarExtensions({
      declaredHooks: { 'example-channels': ['bindings', 'panels', 'signals'] },
      entries: [],
      agentRows: [],
      unread: [],
      hubExtensions: [
        {
          name: 'example-channels',
          scope: 'user',
          requires: null,
          commands: [],
          description: '',
        },
      ],
      storeExtensions: [],
      mode: 'builder',
      signals,
    });
    const ext = items.find((i) => i.id === 'example-channels');
    expect(ext).toBeDefined();
    expect(ext?.attentionLevel).toBe('error');
    expect(ext?.issueAgents).toBe(1);
    expect(ext?.attentionReason).toBe("github's chat gateway isn't ready");
  });
});

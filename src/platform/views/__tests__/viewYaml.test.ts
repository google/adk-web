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
import { BUILTIN_VIEWS } from '../builtinViews.ts';
import { CUSTOM_MODULE_MEASURES, customModuleFits, customModuleKinds } from '../customModules.ts';
import { accCustomModuleYamlUnreported } from '../../../copy.ts';
import { buildCodingAgentPrompt, parseSectionYaml, parseViewYaml, serializeSectionYaml, serializeViewYaml } from '../viewYaml.ts';

describe('viewYaml', () => {
  it('round-trips every built-in view faithfully', () => {
    for (const view of BUILTIN_VIEWS) {
      const yaml = serializeViewYaml(view);
      const parsed = parseViewYaml(yaml);
      expect(parsed.ok, yaml).toBe(true);
      if (!parsed.ok) continue;
      expect(parsed.view.id).toBe(view.id);
      expect(parsed.view.name).toBe(view.name);
      expect(parsed.view.description).toBe(view.description);
      expect(parsed.view.icon).toBe(view.icon);
      expect(parsed.view.scope).toEqual(view.scope);
      expect(parsed.view.sections).toEqual(view.sections);
    }
  });

  it('parses full YAML including multiline strings, comments, group_by alias, and table kind', () => {
    const raw = [
      '# Custom spend & latency view',
      'id: latency-health',
      'name: "Latency & Spend"',
      'description: |',
      '  Tracks spend volume',
      '  and p95 latency across agents.',
      'baseProfile: builder',
      'scope:',
      '  agents: [support_agent, gear_advisor]',
      '  env: prd',
      '  range: 1d',
      'sections:',
      '  - id: perf-board',
      '    type: board',
      '    title: Fleet Telemetry',
      '    cards:',
      '      - id: c1',
      '        kind: kpi',
      '        metric: spend',
      '        width: third',
      '      - id: c2',
      '        kind: table',
      '        metric: latency_p95',
      '        group_by: agent',
      '        width: full',
      '        title: Latency by agent',
      '  - id: ext-1',
      '    type: extension_module',
      '    extensionId: example-ext',
    ].join('\n');

    const parsed = parseViewYaml(raw);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.view.name).toBe('Latency & Spend');
    expect(parsed.view.description).toBe('Tracks spend volume\nand p95 latency across agents.');
    expect(parsed.view.scope).toEqual({
      agents: ['support_agent', 'gear_advisor'],
      env: 'prd',
      range: '1d',
    });
    expect(parsed.view.sections).toEqual([
      {
        id: 'perf-board',
        type: 'board',
        title: 'Fleet Telemetry',
        cards: [
          { id: 'c1', kind: 'kpi', metric: 'spend', width: 'third' },
          {
            id: 'c2',
            kind: 'table',
            metric: 'latency_p95',
            groupBy: 'agent',
            width: 'full',
            title: 'Latency by agent',
          },
        ],
      },
      {
        id: 'ext-1',
        type: 'extension_module',
        extensionId: 'example-ext',
      },
    ]);
  });

  it('builds a coding-agent prompt containing schema docs and starter YAML', () => {
    const prompt = buildCodingAgentPrompt(BUILTIN_VIEWS.find((v) => v.id === 'cost-cache')!);
    expect(prompt).toContain('ACC View YAML Schema');
    expect(prompt).toContain('groupBy');
    expect(prompt).toContain('width: quarter | third | half | two-thirds | three-quarters | full');
    expect(prompt).toContain('rowSpan?: 1 | 2');
    expect(prompt).toContain('id: cost-cache');
  });

  it('accepts hub-native fleet_metrics measures like spend_mtd', () => {
    const res = parseViewYaml(
      [
        'id: mtd-budget',
        'name: Budget posture',
        'sections:',
        '  - id: s1',
        '    type: board',
        '    title: Spend',
        '    cards:',
        '      - id: c1',
        '        kind: meter',
        '        source: fleet_metrics',
        '        measure: spend_mtd',
        '        max: 5000',
        '        width: full',
      ].join('\n'),
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const section = res.view.sections[0];
    expect(section?.type).toBe('board');
    if (section?.type !== 'board') return;
    expect(section.cards[0]?.measure).toBe('spend_mtd');
  });

  it('rejects missing names and unknown metrics or section types with clear errors', () => {
    const res = parseViewYaml(
      [
        'id: bad-view',
        'baseProfile: manager',
        'sections:',
        '  - id: s1',
        '    type: board',
        '    title: Broken',
        '    cards:',
        '      - { id: c1, kind: kpi, metric: unknown_metric, width: third }',
        '  - id: s2',
        '    type: nonsense_section',
      ].join('\n'),
    );
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.errors.join(' ')).toMatch(/name/i);
    expect(res.errors.join(' ')).toMatch(/unknown_metric/);
    expect(res.errors.join(' ')).toMatch(/nonsense_section/);
  });

  it('round-trips a custom icon and rejects icons missing from the subset', () => {
    const parsed = parseViewYaml(
      ['id: spend-watch', 'name: Spend Watch', 'icon: paid', 'sections: []'].join('\n'),
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.view.icon).toBe('paid');
    expect(serializeViewYaml(parsed.view)).toContain('icon: paid');

    const bad = parseViewYaml(
      ['id: bad-icon', 'name: Bad Icon', 'icon: space_dashboard_2', 'sections: []'].join('\n'),
    );
    expect(bad.ok).toBe(false);
    if (bad.ok) return;
    expect(bad.errors.join(' ')).toMatch(/icon/i);
  });

  it('round-trips open namespaced data sources, custom dimensions, and blank board sections', () => {
    const raw = [
      'id: open-sources',
      'name: Open Sources',
      'sections:',
      '  - id: blank-sec',
      '    type: board',
      '    title: Untitled section',
      '    cards: []',
      '  - id: ext-sec',
      '    type: board',
      '    title: Providers',
      '    cards:',
      '      - id: c-sub',
      '        kind: kpi',
      '        source: ext.substrate',
      '        measure: substrate_runs',
      '        width: third',
      '      - id: c-dd',
      '        kind: bar_breakdown',
      '        source: ext.datadog',
      '        measure: request_rate',
      '        groupBy: service',
      '        width: half',
      '      - id: c-gcp',
      '        kind: time_series',
      '        source: gcp.cloud_monitoring',
      '        measure: container_cpu',
      '        width: half',
    ].join('\n');

    const parsed = parseViewYaml(raw);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.view.sections).toHaveLength(2);
    const blank = parsed.view.sections[0];
    expect(blank?.type).toBe('board');
    if (blank?.type === 'board') {
      expect(blank.cards).toEqual([]);
    }
    const yaml = serializeViewYaml(parsed.view);
    expect(yaml).toContain('source: ext.substrate');
    expect(yaml).toContain('source: ext.datadog');
    expect(yaml).toContain('groupBy: service');
    expect(yaml).toContain('source: gcp.cloud_monitoring');
    const reparsed = parseViewYaml(yaml);
    expect(reparsed.ok).toBe(true);

    const badBuiltInGroup = parseViewYaml([
      'id: bad-builtin-group',
      'name: Bad Builtin Group',
      'sections:',
      '  - id: s1',
      '    type: board',
      '    title: Core',
      '    cards:',
      '      - { id: c1, kind: bar_breakdown, metric: spend, groupBy: service, width: half }',
    ].join('\n'));
    expect(badBuiltInGroup.ok).toBe(false);
  });
});

// The add slot's YAML option: one section, only an existing type, with each
// board card a data point of the custom-module fit table in the leaf's words, its chart kind checked against its data
// point and breakdown through `customModuleKinds`: only pairs the fleet reports (code review #6, UI review 13).
describe('parseSectionYaml', () => {
  it('round-trips every built-in section whose cards the fleet reports, and rejects a template board of preview pairs', () => {
    let rejected = 0;
    for (const view of BUILTIN_VIEWS) {
      for (const section of view.sections) {
        const parsed = parseSectionYaml(serializeSectionYaml(section));
        const reported = section.type !== 'board' || section.cards.every((c) => customModuleFits(c));
        expect(parsed.ok, `${view.id}/${section.id}: ${parsed.ok ? '' : parsed.errors.join(' ')}`).toBe(reported);
        // A board read from section YAML is marked `reported`: it reads through the custom-module path (code review #6).
        if (parsed.ok) expect(parsed.section).toEqual(section.type === 'board' ? { ...section, reported: true } : section);
        else rejected += 1;
      }
    }
    // The tool and error type templates hold preview pairs, so YAML refuses them; the template boards themselves keep them.
    expect(rejected).toBeGreaterThan(0);
  });

  it('reads a card in the leaf’s words (`metric: open_signals`), and refuses a data point the fleet does not report', () => {
    const signals = parseSectionYaml('type: board\ntitle: Signals\ncards:\n  - { id: c1, kind: donut_share, metric: open_signals, groupBy: category, width: half }\n');
    expect(signals.ok, signals.ok ? '' : signals.errors.join(' ')).toBe(true);
    if (signals.ok && signals.section.type === 'board') {
      expect(signals.section.cards[0]).toMatchObject({ source: 'signals', measure: 'open_signals', groupBy: 'category', kind: 'donut_share' });
    }
    for (const card of ['kind: kpi, metric: tool_calls', 'kind: bar_breakdown, metric: error_rate, groupBy: error_type', 'kind: bar_breakdown, metric: requests, groupBy: model']) {
      const parsed = parseSectionYaml(`type: board\ntitle: B\ncards:\n  - { id: c1, ${card}, width: third }\n`);
      expect(parsed.ok, card).toBe(false);
    }
    const unreported = parseSectionYaml('type: board\ntitle: B\ncards:\n  - { id: c1, kind: kpi, metric: tool_calls, width: third }\n');
    if (!unreported.ok) expect(unreported.errors.join(' ')).toBe(accCustomModuleYamlUnreported('tool_calls', 'board', [...CUSTOM_MODULE_MEASURES.map((m) => m.id), 'extension_metrics.<id>']));
  });

  it('marks a section YAML board `reported`, keeps the mark through view YAML, and holds a marked board to reported pairs', () => {
    const board = parseSectionYaml('type: board\ntitle: Spend\ncards:\n  - { id: c1, kind: bar_breakdown, metric: spend, groupBy: env, width: half }\n');
    expect(board.ok, board.ok ? '' : board.errors.join(' ')).toBe(true);
    if (!board.ok || board.section.type !== 'board') return;
    expect(board.section.reported).toBe(true);
    const view = { ...BUILTIN_VIEWS[0]!, id: 'view-yaml', category: 'custom' as const, builtin: false, sections: [board.section] };
    const round = parseViewYaml(serializeViewYaml(view));
    expect(round.ok).toBe(true);
    if (round.ok) expect(round.view.sections[0]).toEqual(board.section);
    // A template board in a view document stays unmarked; one that says `reported: true` takes only reported pairs.
    // Failed requests is a catalog metric no custom module offers (the tool figures it once used were removed).
    const template = 'id: v\nname: V\nscope: { agents: [] }\nsections:\n  - id: b\n    type: board\n    title: B\n';
    const plain = parseViewYaml(`${template}    cards:\n      - { id: c1, kind: kpi, metric: failed_requests, width: third }\n`);
    expect(plain.ok, plain.ok ? '' : plain.errors.join(' ')).toBe(true);
    if (plain.ok && plain.view.sections[0]?.type === 'board') expect(plain.view.sections[0].reported).toBeUndefined();
    const marked = parseViewYaml(`${template}    reported: true\n    cards:\n      - { id: c1, kind: kpi, metric: failed_requests, width: third }\n`);
    expect(marked.ok).toBe(false);
  });

  it('parses an operational section and gives it its type as id when it names none', () => {
    const parsed = parseSectionYaml('type: cost\ntitle: Spend this week\n');
    expect(parsed).toEqual({ ok: true, section: { id: 'cost', type: 'cost', title: 'Spend this week' } });
  });

  it('parses a board whose cards fit the table', () => {
    const groupedKind = customModuleKinds('spend', 'model')[0]!;
    const overallKind = customModuleKinds('spend', 'none')[0]!;
    const parsed = parseSectionYaml(
      [
        'id: tools',
        'type: board',
        'title: Tool calls',
        'cards:',
        `  - { id: c1, kind: ${overallKind}, metric: spend, width: third }`,
        `  - { id: c2, kind: ${groupedKind}, metric: spend, groupBy: model, width: half }`,
      ].join('\n'),
    );
    expect(parsed.ok, parsed.ok ? '' : parsed.errors.join(' ')).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.section).toMatchObject({ id: 'tools', type: 'board', title: 'Tool calls' });
    expect(parsed.section.type === 'board' && parsed.section.cards.map((c) => c.id)).toEqual(['c1', 'c2']);
  });

  it('rejects an unknown metric, a chart that does not fit its data point, an unknown type and a missing type', () => {
    const unknownMetric = parseSectionYaml('type: board\ntitle: B\ncards:\n  - { id: c1, kind: kpi, metric: made_up, width: third }\n');
    expect(unknownMetric.ok).toBe(false);
    if (!unknownMetric.ok) expect(unknownMetric.errors.join(' ')).toMatch(/made_up/);

    const misfit = (['kpi', 'time_series', 'bar_breakdown', 'donut_share', 'table'] as const).find(
      (k) => !customModuleKinds('spend', 'none').includes(k),
    );
    expect(misfit, 'the fit table refuses one chart kind for spend with no breakdown').toBeDefined();
    const pair = parseSectionYaml(`type: board\ntitle: B\ncards:\n  - { id: c1, kind: ${misfit}, metric: spend, width: third }\n`);
    expect(pair.ok).toBe(false);
    if (!pair.ok) expect(pair.errors.join(' ')).toMatch(new RegExp(`"${misfit}".*"spend"`));

    const unknownType = parseSectionYaml('type: free_form\n');
    expect(unknownType.ok).toBe(false);
    if (!unknownType.ok) expect(unknownType.errors.join(' ')).toMatch(/free_form/);

    const noType = parseSectionYaml('title: Lost\n');
    expect(noType.ok).toBe(false);
    if (!noType.ok) expect(noType.errors.join(' ')).toMatch(/type/);

    expect(parseSectionYaml('').ok).toBe(false);
    expect(parseSectionYaml('- type: cost\n').ok).toBe(false);
    expect(parseSectionYaml('type: [unclosed\n').ok).toBe(false);
  });

  it('keeps parseViewYaml free of the pair check, so whole views and their boards still parse', () => {
    const misfit = (['kpi', 'time_series', 'bar_breakdown', 'donut_share', 'table'] as const).find(
      (k) => !customModuleKinds('spend', 'none').includes(k),
    )!;
    const view = parseViewYaml(`name: V\nsections:\n  - { id: b, type: board, title: B, cards: [{ id: c1, kind: ${misfit}, metric: spend, width: third }] }\n`);
    expect(view.ok).toBe(true);
  });

  it('round-trips all six card widths and rowSpan: 2 in both section and view YAML', () => {
    const widths = ['quarter', 'third', 'half', 'two-thirds', 'three-quarters', 'full'] as const;
    const section = {
      id: 'sized-board',
      type: 'board' as const,
      title: 'Sized cards',
      reported: true as const,
      sources: ['fleet_metrics', 'signals', 'agents', 'extension_metrics'] as const,
      cards: [
        { id: 'w-quarter', kind: 'kpi' as const, metric: 'spend' as const, width: widths[0], title: 'Spend' },
        { id: 'w-third', kind: 'kpi' as const, metric: 'tokens' as const, width: widths[1], rowSpan: 2 as const, title: 'Tokens' },
        {
          id: 'w-half',
          kind: 'bar_breakdown' as const,
          metric: 'spend' as const,
          groupBy: 'model' as const,
          width: widths[2],
          rowSpan: 2 as const,
          title: 'Spend by model',
        },
        {
          id: 'w-two-thirds',
          kind: 'donut_share' as const,
          source: 'signals' as const,
          measure: 'open_signals',
          metric: 'spend' as const,
          groupBy: 'category' as const,
          width: widths[3],
          title: 'Open signals by category',
        },
        {
          id: 'w-three-quarters',
          kind: 'table' as const,
          source: 'extension_metrics' as const,
          measure: 'substrate_runs',
          metric: 'spend' as const,
          groupBy: 'extension' as const,
          width: widths[4],
          rowSpan: 2 as const,
          title: 'Substrate runs by extension',
        },
        {
          id: 'w-full',
          kind: 'time_series' as const,
          metric: 'error_rate' as const,
          width: widths[5],
          title: 'Error rate over time',
        },
      ],
    };

    const sectionYaml = serializeSectionYaml(section);
    for (const width of widths) {
      expect(sectionYaml).toContain(`width: ${width}`);
    }
    expect(sectionYaml).toContain('rowSpan: 2');
    expect(sectionYaml).toContain('source: signals');
    expect(sectionYaml).toContain('measure: open_signals');
    expect(sectionYaml).toContain('source: extension_metrics');
    expect(sectionYaml).toContain('measure: substrate_runs');

    const parsedSection = parseSectionYaml(sectionYaml);
    expect(parsedSection.ok, parsedSection.ok ? '' : parsedSection.errors.join(' ')).toBe(true);
    if (!parsedSection.ok) return;
    expect(parsedSection.section).toEqual(section);

    const view = {
      ...BUILTIN_VIEWS[0]!,
      id: 'sized-view',
      name: 'Sized View',
      category: 'custom' as const,
      builtin: false,
      sections: [section],
    };
    const viewYaml = serializeViewYaml(view);
    const parsedView = parseViewYaml(viewYaml);
    expect(parsedView.ok, parsedView.ok ? '' : parsedView.errors.join(' ')).toBe(true);
    if (!parsedView.ok) return;
    expect(parsedView.view.sections).toEqual([section]);
  });

  it('omits rowSpan when 1, accepts row_span alias, and rejects invalid rowSpan values', () => {
    const withStandard = serializeSectionYaml({
      id: 'std',
      type: 'board',
      title: 'Standard',
      cards: [{ id: 'c1', kind: 'kpi', metric: 'spend', width: 'quarter', rowSpan: 1 }],
    });
    expect(withStandard).not.toContain('rowSpan');

    const parsedSnake = parseSectionYaml(
      [
        'id: snake-board',
        'type: board',
        'title: Snake',
        'cards:',
        '  - { id: c1, kind: kpi, metric: spend, width: quarter, row_span: 1 }',
        '  - { id: c2, kind: time_series, metric: spend, width: two-thirds, row_span: 2 }',
      ].join('\n'),
    );
    expect(parsedSnake.ok, parsedSnake.ok ? '' : parsedSnake.errors.join(' ')).toBe(true);
    if (parsedSnake.ok && parsedSnake.section.type === 'board') {
      expect(parsedSnake.section.cards[0]?.rowSpan).toBeUndefined();
      expect(parsedSnake.section.cards[1]?.rowSpan).toBe(2);
    }

    for (const bad of ['rowSpan: 0', 'rowSpan: 3', 'rowSpan: -1', 'rowSpan: 1.5', 'rowSpan: "2"', 'rowSpan: null', 'row_span: 4']) {
      const sectionRes = parseSectionYaml(`type: board\ntitle: Bad\ncards:\n  - { id: c1, kind: kpi, metric: spend, width: half, ${bad} }\n`);
      expect(sectionRes.ok, `section ${bad}`).toBe(false);
      if (!sectionRes.ok) expect(sectionRes.errors.join(' ')).toMatch(/rowSpan/i);

      const viewRes = parseViewYaml(`name: Bad\nsections:\n  - { id: b, type: board, title: Bad, cards: [{ id: c1, kind: kpi, metric: spend, width: half, ${bad} }] }\n`);
      expect(viewRes.ok, `view ${bad}`).toBe(false);
      if (!viewRes.ok) expect(viewRes.errors.join(' ')).toMatch(/rowSpan/i);
    }
  });
});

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

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { MetricsDoc, SourceStatusDoc } from '../../../hub/index.ts';
import {
  ACC_CUSTOM_SECTION_DEFAULT_TITLE,
  ACC_CUSTOM_SECTION_SOURCES_ALL,
  ACC_VIEW_SOURCE_FLEET_LABEL,
  ACC_VIEW_SOURCE_SIGNALS_LABEL,
  accCustomSectionSourcesCount,
  accCustomSectionSourcesSetupNote,
} from '../../../copy.ts';
import {
  DEFAULT_CUSTOM_SECTION_CARD_IDS,
  addViewSection,
  availableCustomSources,
  buildCustomSectionSpec,
  cardSourceOf,
  customModuleFits,
  defaultCardWidthFor,
  extensionMeasuresOf,
  formatSourcesSummary,
  getViewSections,
  inferCustomSectionSources,
  parseSectionYaml,
  presetModulesForSources,
  resetCustomViews,
  saveCustomView,
  serializeSectionYaml,
  sourcesSetupNotice,
  updateViewSection,
} from '../index.ts';

const SAMPLE_EXT_DOC: MetricsDoc = {
  schema: 'metrics/v1',
  window: '7d',
  metrics: [
    {
      id: 'runs',
      label: 'Runs',
      unit: 'count',
      aggregate: 'sum',
      total: 42,
      sources: [{ extension: 'ext_demo', label: 'Demo Ext', fleet: null, total: 42 }],
    },
  ],
  rows: [{ agent: 'alpha', env: 'prod', extension: 'ext_demo', fleet: null, values: { runs: 42 } }],
  notes: [],
};

const SAMPLE_SOURCES_DOC: SourceStatusDoc = {
  schema: 'source-status/v1',
  project: 'demo-proj',
  notes: [],
  sources: [
    {
      id: 'cloud_monitoring',
      label: 'Cloud Monitoring',
      category: 'reliability',
      status: 'ready',
      feeds: ['request_rate'],
      requirements: [],
    },
    {
      id: 'cloud_trace',
      label: 'Cloud Trace & BigQuery',
      category: 'reliability',
      status: 'needs_setup',
      feeds: ['traces'],
      requirements: [],
    },
    {
      id: 'scc',
      label: 'Security Command Center',
      category: 'security',
      status: 'needs_setup',
      feeds: ['security_incidents'],
      requirements: [],
    },
  ],
};

beforeEach(() => {
  if (typeof window !== 'undefined') window.localStorage.clear();
  resetCustomViews();
});

afterEach(() => {
  if (typeof window !== 'undefined') window.localStorage.clear();
  resetCustomViews();
});

describe('customSectionModel', () => {
  it('lists core sources by default and includes extension_metrics dynamically when extensions report metrics', () => {
    expect(availableCustomSources().map((s) => s.id)).toEqual(['fleet_metrics', 'agents', 'signals']);
    const extras = extensionMeasuresOf(SAMPLE_EXT_DOC);
    expect(availableCustomSources(extras).map((s) => s.id)).toEqual([
      'fleet_metrics',
      'agents',
      'signals',
      'extension_metrics',
    ]);
  });

  it('produces only real-data preset cards allowed by customModuleFits for every selected source', () => {
    const extras = extensionMeasuresOf(SAMPLE_EXT_DOC);
    const allSources = availableCustomSources(extras).map((s) => s.id);
    const presets = presetModulesForSources(allSources, extras);
    expect(presets.length).toBeGreaterThanOrEqual(13);
    for (const card of presets) {
      expect(customModuleFits(card, extras), card.id).toBe(true);
    }
    for (const starterId of DEFAULT_CUSTOM_SECTION_CARD_IDS) {
      expect(presets.some((c) => c.id === starterId), starterId).toBe(true);
    }
    // Filtering to signals returns only signals presets.
    const signalsOnly = presetModulesForSources(['signals'], extras);
    expect(signalsOnly.length).toBe(2);
    expect(signalsOnly.every((c) => cardSourceOf(c, extras) === 'signals')).toBe(true);
  });

  it('infers sources from existing cards and formats MultiSelectField summaries cleanly', () => {
    const extras = extensionMeasuresOf(SAMPLE_EXT_DOC);
    const all = availableCustomSources(extras);
    const cards = [
      ...presetModulesForSources(['agents'], extras).slice(0, 1),
      ...presetModulesForSources(['signals'], extras).slice(0, 1),
    ];
    expect(inferCustomSectionSources(cards, extras)).toEqual(['agents', 'signals']);

    expect(formatSourcesSummary([], all)).toBeNull();
    expect(formatSourcesSummary(all.map((s) => s.id), all)).toBe(ACC_CUSTOM_SECTION_SOURCES_ALL);
    expect(formatSourcesSummary(['fleet_metrics', 'signals'], all)).toBe(
      `${ACC_VIEW_SOURCE_FLEET_LABEL}, ${ACC_VIEW_SOURCE_SIGNALS_LABEL}`,
    );
    expect(formatSourcesSummary(['fleet_metrics', 'agents', 'signals'], all)).toBe(
      accCustomSectionSourcesCount(3),
    );
  });

  it('reports setup notices only when selected sources rely on unready backing sources', () => {
    expect(sourcesSetupNotice(['agents'], SAMPLE_SOURCES_DOC)).toBeNull();
    expect(sourcesSetupNotice(['fleet_metrics'], SAMPLE_SOURCES_DOC)).toBe(
      accCustomSectionSourcesSetupNote(['Cloud Trace & BigQuery']),
    );
    expect(sourcesSetupNotice(['fleet_metrics', 'signals'], SAMPLE_SOURCES_DOC)).toBe(
      accCustomSectionSourcesSetupNote(['Cloud Trace & BigQuery', 'Security Command Center']),
    );
  });

  it('picks sensible default card widths and builds + round-trips YAML specs with sources', () => {
    expect(defaultCardWidthFor('kpi', 'none')).toBe('third');
    expect(defaultCardWidthFor('bar_breakdown', 'model')).toBe('half');
    expect(defaultCardWidthFor('table', 'agent')).toBe('full');

    const presets = presetModulesForSources(['fleet_metrics', 'signals']);
    const spec = buildCustomSectionSpec({
      title: '  ',
      sources: ['fleet_metrics', 'signals'],
      cards: [presets[0]!, presets[presets.length - 1]!],
    });
    expect(spec.title).toBe(ACC_CUSTOM_SECTION_DEFAULT_TITLE);
    expect(spec.reported).toBe(true);
    expect(spec.sources).toEqual(['fleet_metrics', 'signals']);

    const yaml = serializeSectionYaml(spec);
    const parsed = parseSectionYaml(yaml);
    expect(parsed.ok).toBe(true);
    if (parsed.ok && parsed.section.type === 'board') {
      expect(parsed.section.sources).toEqual(['fleet_metrics', 'signals']);
      expect(parsed.section.cards).toHaveLength(2);
    }
  });

  it('updates custom sections in place via updateViewSection on both built-in views and custom views', () => {
    const fleetCards = presetModulesForSources(['fleet_metrics']).slice(0, 2);
    const signalCards = presetModulesForSources(['signals']);

    // Built-in view (stored in acc.views.added.v1).
    const added = addViewSection(
      'builder',
      buildCustomSectionSpec({ title: 'Ops pulse', sources: ['fleet_metrics'], cards: fleetCards }),
    );
    const updated = updateViewSection(
      'builder',
      added.id,
      buildCustomSectionSpec({ id: added.id, title: 'Signals focus', sources: ['signals'], cards: signalCards }),
    );
    expect(updated?.type).toBe('board');
    if (updated?.type === 'board') {
      expect(updated.title).toBe('Signals focus');
      expect(updated.sources).toEqual(['signals']);
      expect(updated.cards.map((c) => c.id)).toEqual(signalCards.map((c) => c.id));
    }
    const storedOnBuilder = getViewSections('builder').find((s) => s.id === added.id);
    expect(storedOnBuilder?.type === 'board' && storedOnBuilder.title).toBe('Signals focus');

    // Custom view (stored in acc.views.v1).
    saveCustomView({
      id: 'ops-view',
      name: 'Ops',
      description: '',
      category: 'custom',
      scope: { agents: [], env: 'all', range: '7d' },
      sections: [buildCustomSectionSpec({ id: 'sec-custom', title: 'Initial', sources: ['fleet_metrics'], cards: fleetCards })],
    });
    const updatedCustom = updateViewSection(
      'ops-view',
      'sec-custom',
      buildCustomSectionSpec({ id: 'sec-custom', title: 'Refined', sources: ['signals'], cards: signalCards }),
    );
    expect(updatedCustom?.type === 'board' && updatedCustom.title).toBe('Refined');
    const storedOnCustom = getViewSections('ops-view').find((s) => s.id === 'sec-custom');
    expect(storedOnCustom?.type === 'board' && storedOnCustom.sources).toEqual(['signals']);
  });
});

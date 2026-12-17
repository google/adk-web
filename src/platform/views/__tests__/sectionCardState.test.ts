// @vitest-environment jsdom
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

import React from 'react';
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetAllStoredStates } from '../../storage/storedState.ts';
import { createLocalStorage } from '../../../sdk/core/preferences/storage.ts';
import { customModuleFits, customModulesStore } from '../customModules.ts';
import {
  CustomModuleProvider,
  useCardConfigModal,
  useSectionYamlModal,
  type CardConfigModalProps,
  type CustomModuleLeafComponent,
  type SectionYamlModalProps,
} from '../customModuleContext.tsx';
import {
  applyYamlToCardSection,
  cardSectionToYamlSpec,
  defaultCardSpecForKey,
  removeSectionCardOverride,
  removeSectionCardSize,
  resetSectionCardOverrides,
  resetSectionCardSizes,
  resetSectionCardState,
  sectionCardOverridesKey,
  sectionCardOverridesStore,
  sectionCardSizesKey,
  sectionCardSizesStore,
  sectionStandaloneTitleKey,
  sectionStandaloneTitleStore,
  sectionTailHiddenKey,
  sectionTailHiddenStore,
  setSectionCardOverride,
  setSectionCardSize,
  setSectionStandaloneTitle,
  setSectionTailHidden,
  useSectionCardOverrides,
  useSectionCardSizes,
  useSectionStandaloneTitle,
  useSectionTailHidden,
} from '../sectionCardState.ts';
import {
  SectionInlineEditProvider,
  useSectionInlineEdit,
  useSyncSectionInlineEdit,
  type SectionInlineEditActions,
} from '../sectionInlineEdit.tsx';
import { SECTION_TITLE_MAX } from '../viewStore.ts';
import type { ViewCardSpec } from '../viewTypes.ts';
import { parseSectionYaml, serializeSectionYaml } from '../viewYaml.ts';

const STORE_KEY = 'acc.managerHome.g2';
const OTHER_KEY = 'acc.kpis.builder.home';

beforeEach(() => {
  resetAllStoredStates();
});

afterEach(() => {
  cleanup();
  resetAllStoredStates();
});

describe('section card sizes store', () => {
  it('persists, updates, removes, and resets per-card widths and rowSpans', () => {
    const raw = createLocalStorage(sectionCardSizesKey(STORE_KEY));
    expect(sectionCardSizesStore(STORE_KEY).get()).toEqual({});
    expect(raw.get()).toBeNull();

    setSectionCardSize(STORE_KEY, 'spend', { width: 'half', rowSpan: 2 });
    setSectionCardSize(STORE_KEY, 'tokens', { width: 'two-thirds', rowSpan: 1 });

    expect(sectionCardSizesStore(STORE_KEY).get()).toEqual({
      spend: { width: 'half', rowSpan: 2 },
      tokens: { width: 'two-thirds' },
    });
    expect(JSON.parse(raw.get() ?? '{}')).toEqual({
      spend: { width: 'half', rowSpan: 2 },
      tokens: { width: 'two-thirds' },
    });

    // Reloading from storage restores the exact normalized map.
    sectionCardSizesStore(STORE_KEY).reload();
    expect(sectionCardSizesStore(STORE_KEY).get()).toEqual({
      spend: { width: 'half', rowSpan: 2 },
      tokens: { width: 'two-thirds' },
    });

    // Isolated from other section keys.
    expect(sectionCardSizesStore(OTHER_KEY).get()).toEqual({});

    removeSectionCardSize(STORE_KEY, 'spend');
    expect(sectionCardSizesStore(STORE_KEY).get()).toEqual({
      tokens: { width: 'two-thirds' },
    });

    removeSectionCardSize(STORE_KEY, 'tokens');
    expect(sectionCardSizesStore(STORE_KEY).get()).toEqual({});
    expect(raw.get()).toBeNull();

    setSectionCardSize(STORE_KEY, 'spend', { width: 'full' });
    resetSectionCardSizes(STORE_KEY);
    expect(sectionCardSizesStore(STORE_KEY).get()).toEqual({});
    expect(raw.get()).toBeNull();
  });

  it('ignores corrupt entries in storage and reacts through useSectionCardSizes', () => {
    const raw = createLocalStorage(sectionCardSizesKey(STORE_KEY));
    raw.set(
      JSON.stringify({
        spend: { width: 'half', rowSpan: 2 },
        badWidth: { width: 'gigantic' },
        badSpan: { width: 'third', rowSpan: 5 },
      }),
    );
    sectionCardSizesStore(STORE_KEY).reload();
    expect(sectionCardSizesStore(STORE_KEY).get()).toEqual({
      spend: { width: 'half', rowSpan: 2 },
    });

    const { result } = renderHook(() => useSectionCardSizes(STORE_KEY));
    expect(result.current).toEqual({ spend: { width: 'half', rowSpan: 2 } });

    act(() => {
      setSectionCardSize(STORE_KEY, 'requests', { width: 'quarter' });
    });
    expect(result.current).toEqual({
      spend: { width: 'half', rowSpan: 2 },
      requests: { width: 'quarter' },
    });

    const { result: empty } = renderHook(() => useSectionCardSizes(undefined));
    expect(empty.current).toEqual({});
  });
});

describe('section card overrides store', () => {
  const overrideSpec: ViewCardSpec = {
    id: 'spend',
    kind: 'bar_breakdown',
    source: 'fleet_metrics',
    measure: 'spend',
    metric: 'spend',
    groupBy: 'model',
    limit: 5,
    width: 'half',
    rowSpan: 2,
    title: 'Spend by model',
  };

  it('persists, updates, removes, and resets per-card ViewCardSpec overrides', () => {
    const raw = createLocalStorage(sectionCardOverridesKey(STORE_KEY));
    expect(sectionCardOverridesStore(STORE_KEY).get()).toEqual({});

    setSectionCardOverride(STORE_KEY, 'spend', overrideSpec);
    expect(sectionCardOverridesStore(STORE_KEY).get()).toEqual({ spend: overrideSpec });
    expect(raw.get()).toBeTruthy();

    sectionCardOverridesStore(STORE_KEY).reload();
    expect(sectionCardOverridesStore(STORE_KEY).get()).toEqual({ spend: overrideSpec });

    removeSectionCardOverride(STORE_KEY, 'spend');
    expect(sectionCardOverridesStore(STORE_KEY).get()).toEqual({});
    expect(raw.get()).toBeNull();

    setSectionCardOverride(STORE_KEY, 'tail', { ...overrideSpec, id: 'tail' });
    resetSectionCardOverrides(STORE_KEY);
    expect(sectionCardOverridesStore(STORE_KEY).get()).toEqual({});
    expect(raw.get()).toBeNull();
  });

  it('sanitizes invalid entries and updates React subscribers', () => {
    const raw = createLocalStorage(sectionCardOverridesKey(STORE_KEY));
    raw.set(
      JSON.stringify({
        spend: overrideSpec,
        corrupt: { id: 'bad', kind: 'unknown_kind', metric: 'spend', width: 'third' },
      }),
    );
    sectionCardOverridesStore(STORE_KEY).reload();
    expect(sectionCardOverridesStore(STORE_KEY).get()).toEqual({ spend: overrideSpec });

    const { result } = renderHook(() => useSectionCardOverrides(STORE_KEY));
    expect(result.current).toEqual({ spend: overrideSpec });

    const { result: empty } = renderHook(() => useSectionCardOverrides(undefined));
    expect(empty.current).toEqual({});
  });
});

describe('section tail hidden store', () => {
  it('defaults to false, persists true, and clears storage on false', () => {
    const raw = createLocalStorage(sectionTailHiddenKey(STORE_KEY));
    expect(sectionTailHiddenStore(STORE_KEY).get()).toBe(false);
    expect(raw.get()).toBeNull();

    const { result } = renderHook(() => useSectionTailHidden(STORE_KEY));
    expect(result.current).toBe(false);

    act(() => {
      setSectionTailHidden(STORE_KEY, true);
    });
    expect(result.current).toBe(true);
    expect(raw.get()).toBe('true');

    sectionTailHiddenStore(STORE_KEY).reload();
    expect(sectionTailHiddenStore(STORE_KEY).get()).toBe(true);

    act(() => {
      setSectionTailHidden(STORE_KEY, false);
    });
    expect(result.current).toBe(false);
    expect(raw.get()).toBeNull();

    const { result: none } = renderHook(() => useSectionTailHidden(undefined));
    expect(none.current).toBe(false);
  });
});

describe('standalone section title store', () => {
  it('persists trimmed titles, clamps to SECTION_TITLE_MAX, and clears on null/empty', () => {
    const raw = createLocalStorage(sectionStandaloneTitleKey(OTHER_KEY));
    expect(sectionStandaloneTitleStore(OTHER_KEY).get()).toBeNull();

    const { result } = renderHook(() => useSectionStandaloneTitle(OTHER_KEY));
    expect(result.current).toBeNull();

    act(() => {
      setSectionStandaloneTitle(OTHER_KEY, '  Production KPIs  ');
    });
    expect(result.current).toBe('Production KPIs');
    expect(raw.get()).toBe('Production KPIs');

    const longTitle = 'A'.repeat(SECTION_TITLE_MAX + 25);
    act(() => {
      setSectionStandaloneTitle(OTHER_KEY, longTitle);
    });
    expect(result.current).toHaveLength(SECTION_TITLE_MAX);

    act(() => {
      setSectionStandaloneTitle(OTHER_KEY, '   ');
    });
    expect(result.current).toBeNull();
    expect(raw.get()).toBeNull();

    // resetSectionCardState clears all four stores together.
    act(() => {
      setSectionCardSize(OTHER_KEY, 'active', { width: 'half' });
      setSectionCardOverride(OTHER_KEY, 'active', defaultCardSpecForKey('active', 'Active'));
      setSectionTailHidden(OTHER_KEY, true);
      setSectionStandaloneTitle(OTHER_KEY, 'Custom KPIs');
      resetSectionCardState(OTHER_KEY);
    });
    expect(sectionCardSizesStore(OTHER_KEY).get()).toEqual({});
    expect(sectionCardOverridesStore(OTHER_KEY).get()).toEqual({});
    expect(sectionTailHiddenStore(OTHER_KEY).get()).toBe(false);
    expect(sectionStandaloneTitleStore(OTHER_KEY).get()).toBeNull();
  });
});

describe('defaultCardSpecForKey', () => {
  const KNOWN_KEYS = [
    'active',
    'requests',
    'errors',
    'turn_error_rate',
    'latency',
    'request_latency',
    'spend',
    'spend_mtd',
    'spend-mtd',
    'tokens',
    'ext-tokens',
    'incidents',
    'pass-rate',
    'eval_coverage',
    'eval-coverage',
    'agents',
    'projects',
    'usage-spikes',
    'spikes',
    'limit-breaches',
    'limits',
    'alerts',
    'firing',
    'errors-latency',
    'health',
    'vulnerable',
    'security',
    'shadow',
    'no-identity',
    'identity',
    'unapproved',
    'models',
    'tail',
  ] as const;

  it('maps every known built-in catalog key to a valid fit-table ViewCardSpec', () => {
    for (const key of KNOWN_KEYS) {
      const spec = defaultCardSpecForKey(key);
      expect(spec.id, key).toBe(key);
      expect(spec.title, key).toBeTruthy();
      expect(customModuleFits(spec), `${key} (${spec.source}/${spec.measure}/${spec.metric}/${spec.kind})`).toBe(true);
    }
  });

  it('maps representative keys to accurate data sources, measures, and kinds', () => {
    expect(defaultCardSpecForKey('active', 'Active deployments', 'quarter')).toMatchObject({
      id: 'active',
      source: 'agents',
      measure: 'active_agents',
      metric: 'active_agents',
      kind: 'kpi',
      width: 'quarter',
      title: 'Active deployments',
    });
    expect(defaultCardSpecForKey('errors-latency', 'Errors & latency')).toMatchObject({
      id: 'errors-latency',
      source: 'fleet_metrics',
      measure: 'error_rate',
      metric: 'error_rate',
      kind: 'time_series',
      title: 'Errors & latency',
    });
    expect(defaultCardSpecForKey('alerts', 'Alerts firing')).toMatchObject({
      id: 'alerts',
      source: 'signals',
      measure: 'open_signals',
      groupBy: 'category',
      kind: 'bar_breakdown',
      title: 'Alerts firing',
    });
    expect(defaultCardSpecForKey('tail', 'Spend by model')).toMatchObject({
      id: 'tail',
      source: 'fleet_metrics',
      measure: 'spend',
      metric: 'spend',
      groupBy: 'model',
      kind: 'bar_breakdown',
      width: 'half',
      title: 'Spend by model',
    });
    expect(defaultCardSpecForKey('extension_metrics.queue_depth', 'Queue depth')).toMatchObject({
      id: 'extension_metrics.queue_depth',
      source: 'extension_metrics',
      measure: 'queue_depth',
      kind: 'kpi',
      title: 'Queue depth',
    });
    const fallback = defaultCardSpecForKey('unknown-metric-key', 'Custom card', 'half');
    expect(fallback).toMatchObject({ id: 'unknown-metric-key', width: 'half', title: 'Custom card' });
    expect(customModuleFits(fallback)).toBe(true);
  });
});

describe('YAML export and apply round-trip', () => {
  it('round-trips a Key metrics section without creating spurious overrides on untouched cards', () => {
    const customCard: ViewCardSpec = {
      id: 'cm-spend-model',
      kind: 'bar_breakdown',
      metric: 'spend',
      groupBy: 'model',
      limit: 5,
      width: 'half',
      title: 'Spend by model',
    };
    const catalogTitles = {
      active: 'Active deployments',
      requests: 'Requests',
      errors: 'Error rate',
      latency: 'Latency (p95)',
    };

    const exported = cardSectionToYamlSpec({
      sectionId: 'kpis',
      title: 'Key metrics',
      shownKeys: ['active', 'requests', 'custom.cm-spend-model'],
      catalogTitles,
      customModules: [customCard],
      sizes: { requests: { width: 'half', rowSpan: 2 } },
      defaultWidth: 'quarter',
    });

    expect(exported.type).toBe('board');
    expect(exported.reported).toBe(true);
    expect(exported.cards.map((c) => c.id)).toEqual(['active', 'requests', 'cm-spend-model']);
    expect(exported.cards[1]).toMatchObject({ id: 'requests', width: 'half', rowSpan: 2 });

    const yamlText = serializeSectionYaml(exported);
    const parsed = parseSectionYaml(yamlText);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const shownUpdates: string[][] = [];
    const result = applyYamlToCardSection(parsed.section, {
      storeKey: OTHER_KEY,
      catalogKeys: Object.keys(catalogTitles),
      catalogTitles,
      defaultWidth: 'quarter',
      defaultTitle: 'Key metrics',
      onShownKeysChange: (keys) => shownUpdates.push(keys),
    });

    expect(result.applied).toBe(true);
    expect(result.shownKeys).toEqual(['active', 'requests', 'custom.cm-spend-model']);
    expect(shownUpdates).toEqual([['active', 'requests', 'custom.cm-spend-model']]);
    // Untouched built-in `active` and size-only-changed `requests` produce zero card overrides.
    expect(sectionCardOverridesStore(OTHER_KEY).get()).toEqual({});
    expect(sectionCardSizesStore(OTHER_KEY).get()).toEqual({
      requests: { width: 'half', rowSpan: 2 },
      'custom.cm-spend-model': { width: 'half' },
    });
    expect(customModulesStore(OTHER_KEY).get()).toHaveLength(1);
    expect(customModulesStore(OTHER_KEY).get()[0]?.id).toBe('cm-spend-model');
    expect(sectionStandaloneTitleStore(OTHER_KEY).get()).toBeNull();
  });

  it('applies YAML edits (renames, card overrides, resizing, custom additions, and tail hide/move)', () => {
    const catalogTitles = {
      spend: 'Spend',
      'spend-mtd': 'Month to date',
      spikes: 'Usage spikes',
      limits: 'Limit breaches',
    };

    const exported = cardSectionToYamlSpec({
      sectionId: 'cost',
      title: 'Cost & usage',
      shownKeys: ['spend', 'spend-mtd'],
      catalogTitles,
      defaultWidth: 'third',
      tail: { key: 'tail', title: 'Spend by model', hidden: false, at: 1, defaultWidth: 'two-thirds' },
    });
    expect(exported.cards.map((c) => c.id)).toEqual(['spend', 'tail', 'spend-mtd']);

    // Edit the exported spec as if the user modified YAML:
    // - rename section
    // - convert `spend` to a time_series with a new title and half width
    // - remove `tail` (hides tail chart)
    // - add a new custom card `tokens-by-env`
    const edited = {
      ...exported,
      title: 'Cloud spend',
      cards: [
        {
          id: 'spend',
          kind: 'time_series' as const,
          metric: 'spend' as const,
          width: 'half' as const,
          title: 'Daily spend',
        },
        exported.cards[2]!, // untouched `spend-mtd`
        {
          id: 'tokens-by-env',
          kind: 'bar_breakdown' as const,
          metric: 'tokens' as const,
          groupBy: 'env' as const,
          limit: 5,
          width: 'half' as const,
          rowSpan: 2 as const,
          title: 'Tokens by environment',
        },
      ],
    };

    const parsed = parseSectionYaml(serializeSectionYaml(edited));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const renames: string[] = [];
    const tailPlaces: Array<number | null> = [];
    const result = applyYamlToCardSection(parsed.section, {
      storeKey: STORE_KEY,
      catalogKeys: Object.keys(catalogTitles),
      catalogTitles,
      defaultWidth: 'third',
      tail: { key: 'tail', title: 'Spend by model', defaultWidth: 'two-thirds' },
      onRename: (next) => renames.push(next),
      onTailPlaceChange: (at) => tailPlaces.push(at),
    });

    expect(result.applied).toBe(true);
    expect(renames).toEqual(['Cloud spend']);
    expect(result.shownKeys).toEqual(['spend', 'spend-mtd', 'custom.tokens-by-env']);
    expect(sectionCardOverridesStore(STORE_KEY).get().spend).toMatchObject({
      id: 'spend',
      kind: 'time_series',
      metric: 'spend',
      title: 'Daily spend',
    });
    expect(sectionCardOverridesStore(STORE_KEY).get()['spend-mtd']).toBeUndefined();
    expect(sectionCardSizesStore(STORE_KEY).get()).toEqual({
      spend: { width: 'half' },
      'custom.tokens-by-env': { width: 'half', rowSpan: 2 },
    });
    expect(customModulesStore(STORE_KEY).get().map((c) => c.id)).toEqual(['tokens-by-env']);
    expect(sectionTailHiddenStore(STORE_KEY).get()).toBe(true);
    expect(tailPlaces).toEqual([null]);

    // Non-board sections are rejected cleanly without mutating stores.
    const ignored = applyYamlToCardSection(
      { id: 'cost', type: 'cost', title: 'Cost & usage' },
      { storeKey: STORE_KEY, catalogKeys: Object.keys(catalogTitles) },
    );
    expect(ignored.applied).toBe(false);
  });
});

describe('SectionInlineEditProvider and CustomModuleHost modal hooks', () => {
  it('returns null outside a provider and synchronizes body actions without re-render loops', () => {
    const { result: outside } = renderHook(() => useSectionInlineEdit());
    expect(outside.current).toBeNull();

    const onCancel = vi.fn();
    const onSave = vi.fn();
    const onExit = vi.fn();

    const wrapper: React.FC<{ children: React.ReactNode }> = ({ children }) =>
      React.createElement(SectionInlineEditProvider, { staged: true, children });

    const { result, rerender } = renderHook(
      ({ withCancel }: { withCancel: boolean }) => {
        const ctx = useSectionInlineEdit();
        // Passing a fresh inline object on every render verifies no infinite update loop occurs.
        const actions: SectionInlineEditActions = {
          ...(withCancel ? { onCancel } : {}),
          onSave,
          onExit,
        };
        useSyncSectionInlineEdit(actions);
        return ctx;
      },
      { wrapper, initialProps: { withCancel: false } },
    );

    expect(result.current?.staged).toBe(true);
    expect(result.current?.editing).toBe(true);
    expect(result.current?.bodyActions?.onCancel).toBeUndefined();

    rerender({ withCancel: true });
    expect(result.current?.bodyActions?.onCancel).toBeTypeOf('function');

    act(() => {
      result.current?.bodyActions?.onCancel?.();
      result.current?.bodyActions?.onSave?.();
    });
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledTimes(1);

    act(() => {
      result.current?.setEditing(false);
    });
    expect(result.current?.editing).toBe(false);
    expect(onExit).toHaveBeenCalledTimes(1);

    act(() => {
      result.current?.toggleEditing();
    });
    expect(result.current?.editing).toBe(true);
  });

  it('exposes optional CardModal and YamlModal through useCardConfigModal and useSectionYamlModal', () => {
    const DummyLeaf: CustomModuleLeafComponent = () => null;
    const DummyCardModal: React.FC<CardConfigModalProps> = () => null;
    const DummyYamlModal: React.FC<SectionYamlModalProps> = () => null;

    const { result: none } = renderHook(() => ({
      card: useCardConfigModal(),
      yaml: useSectionYamlModal(),
    }));
    expect(none.current).toEqual({ card: null, yaml: null });

    const wrapper: React.FC<{ children: React.ReactNode }> = ({ children }) =>
      React.createElement(CustomModuleProvider, {
        value: { Leaf: DummyLeaf, CardModal: DummyCardModal, YamlModal: DummyYamlModal },
        children,
      });

    const { result } = renderHook(
      () => ({
        card: useCardConfigModal(),
        yaml: useSectionYamlModal(),
      }),
      { wrapper },
    );
    expect(result.current.card).toBe(DummyCardModal);
    expect(result.current.yaml).toBe(DummyYamlModal);
  });
});

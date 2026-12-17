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

import { describe, expect, it, vi } from 'vitest';
import { BUILTIN_VIEWS } from '../../views/builtinViews.ts';
import type { ViewSpec } from '../../views/viewTypes.ts';
import {
  ACC_A2UI_CATALOG,
  ACC_A2UI_CATALOG_ID,
  a2uiComponentToCardKind,
  a2uiSurfaceToViewSpec,
  cardKindToA2uiComponent,
  catalogEntryOf,
  createA2uiSurfaceStore,
  getAtPointer,
  isPathBinding,
  parsePointer,
  parseSurfaceA2uiJson,
  resolveDynamicValue,
  serializeSurfaceA2uiJson,
  setAtPointer,
  viewSpecToA2uiSurface,
} from '../index.ts';

describe('jsonPointer', () => {
  it('parses RFC 6901 pointers and unescapes ~1 and ~0 in order', () => {
    expect(parsePointer('')).toEqual([]);
    expect(parsePointer('/')).toEqual([]);
    expect(parsePointer('/data/card-a')).toEqual(['data', 'card-a']);
    expect(parsePointer('/a~1b/c~0d/e~01f')).toEqual(['a/b', 'c~d', 'e~1f']);
  });

  it('reads nested object and array paths safely', () => {
    const doc = {
      scope: { env: 'prod', agents: ['alpha', 'beta'] },
      data: { 'card-a': { value: 42 } },
    };
    expect(getAtPointer(doc, '/scope/env')).toBe('prod');
    expect(getAtPointer(doc, '/scope/agents/1')).toBe('beta');
    expect(getAtPointer(doc, '/data/card-a/value')).toBe(42);
    expect(getAtPointer(doc, '/data/missing/value')).toBeUndefined();
    expect(getAtPointer(doc, '/')).toEqual(doc);
  });

  it('immutably upserts missing containers, preserves untouched branches, and deletes on null', () => {
    const untouched = { count: 9 };
    const initial = { data: { b: untouched, a: { count: 1 } } };

    const upserted = setAtPointer(initial, '/data/c/nested', 'ok');
    expect(getAtPointer(upserted, '/data/c/nested')).toBe('ok');
    expect(getAtPointer(initial, '/data/c/nested')).toBeUndefined();
    expect((upserted.data as Record<string, unknown>).b).toBe(untouched);

    const deleted = setAtPointer(upserted, '/data/a', null);
    expect(getAtPointer(deleted, '/data/a')).toBeUndefined();
    expect('a' in (deleted.data as Record<string, unknown>)).toBe(false);
    expect(getAtPointer(deleted, '/data/c/nested')).toBe('ok');

    const replaced = setAtPointer(deleted, '/', { scope: { env: 'staging' } });
    expect(replaced).toEqual({ scope: { env: 'staging' } });

    const replacedEmpty = setAtPointer(deleted, '', { fresh: true });
    expect(replacedEmpty).toEqual({ fresh: true });
  });

  it('resolves static values and @path bindings', () => {
    const model = { title: 'Spend', nested: { n: 12 } };
    expect(isPathBinding({ '@path': '/title' })).toBe(true);
    expect(isPathBinding({ '@call': 'acc.query' })).toBe(false);
    expect(resolveDynamicValue('Literal', model)).toBe('Literal');
    expect(resolveDynamicValue({ '@path': '/nested/n' }, model)).toBe(12);
    expect(resolveDynamicValue({ '@call': 'acc.query', args: {} }, model)).toBeUndefined();
  });
});

describe('surfaceStore', () => {
  it('handles createSurface, updateComponents, updateDataModel, deleteSurface, and query extraction', () => {
    const store = createA2uiSurfaceStore();
    const surfaceListener = vi.fn();
    store.subscribe(surfaceListener);

    store.dispatch({
      createSurface: {
        surfaceId: 'view:custom-1',
        catalogId: ACC_A2UI_CATALOG_ID,
        components: [
          {
            id: 'root',
            component: 'Section',
            title: 'Custom',
            children: ['b1'],
          },
          {
            id: 'b1',
            component: 'Board',
            title: 'Board 1',
            children: ['c1'],
          },
          {
            id: 'c1',
            component: 'Scorecard',
            width: 'third',
            data: { '@path': '/data/c1' },
            binding: {
              '@call': 'acc.query',
              args: {
                source: 'fleet_metrics',
                measure: 'spend',
                scope: { '@path': '/scope' },
              },
            },
          },
        ],
        dataModel: {
          scope: { agents: [], env: 'all', range: '7d' },
          data: {},
        },
      },
    });

    expect(surfaceListener).toHaveBeenCalledTimes(1);
    expect(store.extractSurfaceQueries()).toHaveLength(1);
    expect(store.extractActiveSources()).toEqual(new Set(['fleet_metrics']));

    store.dispatch({
      updateComponents: {
        surfaceId: 'view:custom-1',
        components: [
          {
            id: 'c2',
            component: 'BarChart',
            width: 'half',
            data: { '@path': '/data/c2' },
            binding: {
              '@call': 'acc.query',
              args: {
                source: 'signals',
                measure: 'error_rate',
                groupBy: 'agent',
                scope: { '@path': '/scope' },
              },
            },
          },
        ],
      },
    });

    expect(surfaceListener).toHaveBeenCalledTimes(2);
    expect(store.extractSurfaceQueries().map((q) => q.componentId)).toEqual(['c1', 'c2']);
    expect(store.extractActiveSources()).toEqual(new Set(['fleet_metrics', 'signals']));

    store.dispatch({
      updateDataModel: {
        surfaceId: 'view:custom-1',
        path: '/data/c1',
        value: { value: 123 },
      },
    });
    expect(surfaceListener).toHaveBeenCalledTimes(2);
    expect(getAtPointer(store.getSnapshot().dataModel, '/data/c1/value')).toBe(123);

    store.dispatch({
      updateDataModel: {
        surfaceId: 'view:custom-1',
        path: '/data/c1',
        value: null,
      },
    });
    expect(getAtPointer(store.getSnapshot().dataModel, '/data/c1')).toBeUndefined();

    store.dispatch({ deleteSurface: { surfaceId: 'view:custom-1' } });
    expect(surfaceListener).toHaveBeenCalledTimes(3);
    expect(store.getSnapshot().components).toEqual({});
    expect(store.getSnapshot().dataModel).toEqual({});
  });

  it('isolates @path subscriptions so unrelated paths do not fire', () => {
    const store = createA2uiSurfaceStore({
      createSurface: {
        surfaceId: 's1',
        catalogId: ACC_A2UI_CATALOG_ID,
        components: [],
        dataModel: { data: { a: { v: 1 }, a2: { v: 2 }, b: { v: 3 } } },
      },
    });

    const onSurface = vi.fn();
    const onData = vi.fn();
    const onA = vi.fn();
    const onAChild = vi.fn();
    const onA2 = vi.fn();
    const onB = vi.fn();

    store.subscribe(onSurface);
    store.subscribePath('/data', onData);
    const unsubA = store.subscribePath('/data/a', onA);
    store.subscribePath('/data/a/v', onAChild);
    store.subscribePath('/data/a2', onA2);
    store.subscribePath('/data/b', onB);

    store.dispatch({
      updateDataModel: {
        surfaceId: 's1',
        path: '/data/a',
        value: { v: 10 },
      },
    });

    expect(onSurface).toHaveBeenCalledTimes(0);
    expect(onData).toHaveBeenCalledTimes(1);
    expect(onA).toHaveBeenCalledTimes(1);
    expect(onAChild).toHaveBeenCalledTimes(1);
    expect(onA2).toHaveBeenCalledTimes(0);
    expect(onB).toHaveBeenCalledTimes(0);

    unsubA();
    store.dispatch({
      updateDataModel: {
        surfaceId: 's1',
        path: '/data/a',
        value: { v: 20 },
      },
    });
    expect(onA).toHaveBeenCalledTimes(1);
    expect(onAChild).toHaveBeenCalledTimes(2);
    expect(onB).toHaveBeenCalledTimes(0);
  });
});

describe('catalog', () => {
  it('defines all 10 catalog entries and maps card kinds bidirectionally', () => {
    expect(ACC_A2UI_CATALOG).toHaveLength(10);
    expect(catalogEntryOf('Scorecard')?.icon).toBe('numbers');
    expect(catalogEntryOf('Connections')?.group).toBe('operational');
    expect(cardKindToA2uiComponent('kpi')).toBe('Scorecard');
    expect(cardKindToA2uiComponent('time_series')).toBe('LineChart');
    expect(cardKindToA2uiComponent('bar_breakdown')).toBe('BarChart');
    expect(cardKindToA2uiComponent('donut_share')).toBe('DonutChart');
    expect(cardKindToA2uiComponent('table')).toBe('DataTable');
    expect(cardKindToA2uiComponent('meter')).toBe('Meter');
    expect(cardKindToA2uiComponent('key_value')).toBe('KeyValue');
    expect(cardKindToA2uiComponent('timeline')).toBe('Timeline');
    expect(cardKindToA2uiComponent('notice')).toBe('Notice');
    expect(cardKindToA2uiComponent('connections')).toBe('Connections');
    expect(a2uiComponentToCardKind('Scorecard')).toBe('kpi');
    expect(a2uiComponentToCardKind('Notice')).toBe('notice');
    expect(a2uiComponentToCardKind('Board')).toBeNull();
  });
});

describe('viewCodec', () => {
  it('round-trips every built-in view through A2UI surface and JSON serialization', () => {
    for (const view of BUILTIN_VIEWS) {
      const surface = viewSpecToA2uiSurface(view);
      const json = serializeSurfaceA2uiJson(surface);
      expect(json).toContain('\n  "createSurface"');

      const parsed = parseSurfaceA2uiJson(json);
      expect(parsed.ok, json).toBe(true);
      if (!parsed.ok) continue;

      const reconstructed = a2uiSurfaceToViewSpec(parsed.surface, { id: view.id });
      expect(reconstructed.id).toBe(view.id);
      expect(reconstructed.name).toBe(view.name);
      expect(reconstructed.description).toBe(view.description);
      expect(reconstructed.category).toBe(view.category);
      expect(reconstructed.builtin).toBe(view.builtin);
      expect(reconstructed.scope).toEqual(view.scope);
      expect(reconstructed.sections).toHaveLength(view.sections.length);
    }
  });

  it('preserves source, measure, metric, groupBy, limit, sort, width, title, and extension_module', () => {
    const customView: ViewSpec = {
      id: 'ext-quality',
      name: 'Extension Quality',
      description: 'Tracks custom extension metrics',
      category: 'custom',
      builtin: false,
      scope: { agents: ['alpha', 'beta'], env: 'prod', range: '30d' },
      sections: [
        {
          id: 'board-1',
          type: 'board',
          title: 'Quality board',
          cards: [
            {
              id: 'card-1',
              kind: 'bar_breakdown',
              source: 'extension_metrics',
              measure: 'custom_ext_calls',
              metric: 'requests',
              groupBy: 'extension',
              limit: 5,
              sort: 'desc',
              title: 'Calls by extension',
              width: 'half',
            },
          ],
        },
        {
          id: 'sec-ext',
          type: 'extension_module',
          extensionId: 'sample-ext',
          title: 'Sample extension',
        },
      ],
    };

    const surface = viewSpecToA2uiSurface(customView);
    const store = createA2uiSurfaceStore(surface);
    expect(store.extractActiveSources()).toEqual(new Set(['extension_metrics']));

    const roundTripped = a2uiSurfaceToViewSpec(surface, { id: 'fallback-id' });
    expect(roundTripped).toEqual(customView);
  });

  it('round-trips open namespaced source IDs and empty blank boards through A2UI', () => {
    const view: ViewSpec = {
      id: 'open-provider-view',
      name: 'Open Providers',
      description: 'Namespaced providers and empty board',
      category: 'custom',
      builtin: false,
      scope: { agents: [], env: 'all', range: '7d' },
      sections: [
        {
          id: 'blank-board',
          type: 'board',
          title: 'Untitled section',
          cards: [],
        },
        {
          id: 'providers-board',
          type: 'board',
          title: 'Providers',
          cards: [
            {
              id: 'card-sub',
              kind: 'kpi',
              source: 'ext.substrate',
              measure: 'substrate_runs',
              metric: 'spend',
              width: 'third',
            },
            {
              id: 'card-gcp',
              kind: 'time_series',
              source: 'gcp.cloud_monitoring',
              measure: 'container_cpu',
              metric: 'spend',
              width: 'half',
            },
          ],
        },
      ],
    };

    const surface = viewSpecToA2uiSurface(view);
    const store = createA2uiSurfaceStore(surface);
    expect(store.extractActiveSources()).toEqual(new Set(['ext.substrate', 'gcp.cloud_monitoring']));
    const roundTripped = a2uiSurfaceToViewSpec(surface, { id: 'fallback-id' });
    expect(roundTripped).toEqual(view);
  });

  it('rejects invalid A2UI JSON payloads with descriptive errors', () => {
    expect(parseSurfaceA2uiJson('{not-json').ok).toBe(false);
    expect(parseSurfaceA2uiJson('{}').ok).toBe(false);
    expect(
      parseSurfaceA2uiJson(JSON.stringify({ createSurface: { surfaceId: '', catalogId: ACC_A2UI_CATALOG_ID, components: [] } }))
        .ok,
    ).toBe(false);
    expect(
      parseSurfaceA2uiJson(JSON.stringify({ createSurface: { surfaceId: 's1', catalogId: 'https://other/v1', components: [] } }))
        .ok,
    ).toBe(false);
    expect(
      parseSurfaceA2uiJson(
        JSON.stringify({
          createSurface: {
            surfaceId: 's1',
            catalogId: ACC_A2UI_CATALOG_ID,
            components: [{ id: 'bad', component: 'UnknownWidget' }],
          },
        }),
      ).ok,
    ).toBe(false);
  });
});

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

// Per-view section layouts: order, hidden and folded per view, the
// Manager tab on its old `acc.managerHome.*` keys, Builder fresh (never `acc.builderHome.*`), and the sections a person
// adds to a default view (`acc.views.added.v1`). The file brings its own Storage, so it runs the same under any
// environment (the node runner's `localStorage` global is not the page's).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  get length() {
    return this.map.size;
  }
  clear() {
    this.map.clear();
  }
  getItem(key: string) {
    return this.map.has(key) ? this.map.get(key)! : null;
  }
  key(i: number) {
    return [...this.map.keys()][i] ?? null;
  }
  removeItem(key: string) {
    this.map.delete(key);
  }
  setItem(key: string, value: string) {
    this.map.set(key, String(value));
  }
}

const storage = new MemoryStorage();

type Layout = typeof import('../viewLayoutStore.ts');
type Store = typeof import('../viewStore.ts');
type Groups = typeof import('../../fleet/homeGroupStores.ts');
let layout: Layout;
let views: Store;
let groups: Groups;

beforeEach(async () => {
  storage.clear();
  vi.stubGlobal('localStorage', storage);
  Object.defineProperty(window, 'localStorage', { configurable: true, value: storage });
  vi.resetModules();
  layout = await import('../viewLayoutStore.ts');
  views = await import('../viewStore.ts');
  groups = await import('../../fleet/homeGroupStores.ts');
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const BUILDER = ['agents'];
const MANAGER = ['kpis', 'fleet', 'inventory', 'cost', 'issues', 'governance'];

describe('viewLayoutStore', () => {
  it('keys every view uniformly under acc.views.layout.<viewId>.<part>', () => {
    expect(layout.viewLayoutKey('fleet', 'order')).toBe('acc.views.layout.fleet.order');
    expect(layout.viewLayoutKey('fleet', 'folded')).toBe('acc.views.layout.fleet.folded');
    expect(layout.viewLayoutKey('fleet', 'hidden')).toBe('acc.views.layout.fleet.hidden');
    expect(layout.viewLayoutKey('agents', 'order')).toBe('acc.views.layout.agents.order');
    expect(layout.viewLayoutKey('latency-watch', 'folded')).toBe('acc.views.layout.latency-watch.folded');
    for (const part of ['order', 'hidden', 'folded'] as const) {
      expect(layout.viewLayoutKey('agents', part)).not.toMatch(/^acc\.builderHome\./);
    }
  });

  it('folds a section in one view only, though two views share the id `kpis`', () => {
    layout.setViewFolded('agents', 'kpis', true);
    expect([...layout.getViewFolded('agents')]).toEqual(['kpis']);
    expect([...layout.getViewFolded('fleet')]).toEqual([]);
    expect(storage.getItem('acc.views.layout.agents.folded')).toBe('["kpis"]');
    expect(storage.getItem('acc.views.layout.fleet.folded')).toBeNull();
    layout.setViewFolded('agents', 'kpis', false);
    expect([...layout.getViewFolded('agents')]).toEqual([]);
  });

  it('stores an order, reconciles it with the view’s sections, and stores nothing for the spec’s own order', () => {
    const sample = ['kpis', 'attention', 'agents'];
    layout.setViewOrder('agents', ['agents', 'kpis', 'attention'], sample);
    expect(layout.getViewOrder('agents', sample)).toEqual(['agents', 'kpis', 'attention']);
    // A section the person adds later joins after its spec predecessor; an unknown id drops.
    expect(layout.getViewOrder('agents', [...sample, 'cost'])).toEqual(['agents', 'cost', 'kpis', 'attention']);
    expect(layout.getViewOrder('agents', ['kpis', 'agents'])).toEqual(['agents', 'kpis']);
    layout.setViewOrder('agents', sample, sample);
    expect(storage.getItem('acc.views.layout.agents.order')).toBeNull();
  });

  it('reads Fleet overview layout through the fleet view and the homeGroupStores wrappers', async () => {
    storage.setItem('acc.views.layout.fleet.order', JSON.stringify(['governance', 'fleet', 'ext-agent-channels']));
    storage.setItem('acc.views.layout.fleet.hidden', JSON.stringify(['cost']));
    vi.resetModules();
    layout = await import('../viewLayoutStore.ts');
    groups = await import('../../fleet/homeGroupStores.ts');
    // A stale pinned-extension id drops in the reconcile.
    expect(layout.getViewOrder('fleet', MANAGER)).toEqual(['kpis', 'governance', 'fleet', 'inventory', 'cost', 'issues']);
    expect(groups.getHomeGroupOrder(MANAGER)).toEqual(layout.getViewOrder('fleet', MANAGER));
    expect([...layout.getViewHidden('fleet')]).toEqual(['cost']);
    expect([...groups.getHomeGroupHidden()]).toEqual(['cost']);
    groups.setHomeGroupFolded('fleet', true);
    expect([...layout.getViewFolded('fleet')]).toEqual(['fleet']);
  });

  it('hides sections and resets to the spec’s order with every section shown, keeping folds', () => {
    const sample = ['kpis', 'attention', 'agents'];
    layout.setViewHiddenAll('agents', ['attention']);
    layout.setViewOrder('agents', ['agents', 'kpis', 'attention'], sample);
    layout.setViewFolded('agents', 'agents', true);
    expect([...layout.getViewHidden('agents')]).toEqual(['attention']);
    layout.resetViewLayout('agents');
    expect([...layout.getViewHidden('agents')]).toEqual([]);
    expect(layout.getViewOrder('agents', sample)).toEqual(sample);
    expect([...layout.getViewFolded('agents')]).toEqual(['agents']);
  });
});

describe('viewStore sections', () => {
  it('aligns the default views with the ids each Home draws and stores', () => {
    expect(views.getViewSections('agents').map((s) => s.id)).toEqual(BUILDER);
    expect(views.getViewSections('fleet').map((s) => [s.id, s.type])).toEqual([
      ['kpis', 'key_metrics'],
      ['fleet', 'fleet_map'],
      ['inventory', 'inventory'],
      ['cost', 'cost'],
      ['issues', 'issues'],
      ['governance', 'governance'],
    ]);
  });

  it('appends a section to a default view in acc.views.added.v1, with an id unique in the view', () => {
    const added = views.addViewSection('agents', { id: 'agents', type: 'cost' });
    expect(added.id).toBe('agents-2');
    expect(views.getViewSections('agents').map((s) => s.id)).toEqual([...BUILDER, 'agents-2']);
    expect(JSON.parse(storage.getItem('acc.views.added.v1') ?? '{}')).toEqual({ agents: [{ id: 'agents-2', type: 'cost' }] });
    expect(views.getViewSections('fleet').map((s) => s.id)).toEqual(MANAGER);
  });

  it('appends a section to a custom view in its own spec, and to a derived (pinned) view from its base', () => {
    const custom = views.saveCustomView({
      id: '',
      name: 'Ops cost',
      description: '',
      category: 'custom',
      scope: { agents: [], env: 'all', range: '7d' },
      sections: [{ id: 'sec-cost', type: 'cost' }],
    });
    views.addViewSection(custom.id, { id: 'sec-issues', type: 'issues' });
    expect(views.getViewById(custom.id)?.sections.map((s) => s.id)).toEqual(['sec-cost', 'sec-issues']);
    expect(storage.getItem('acc.views.added.v1')).toBeNull();

    const base = [{ id: 'ext', type: 'extension_module' as const, extensionId: 'agent-channels', title: 'Agent Channels' }];
    views.addViewSection('ext-agent-channels', { id: 'kpis', type: 'key_metrics' }, base);
    expect(views.getViewSections('ext-agent-channels', base).map((s) => s.id)).toEqual(['ext', 'kpis']);
  });

  it('reserves the ext- prefix for pinned extension views', () => {
    expect(views.slugifyViewId('ext agent channels', new Set())).toBe('view-ext-agent-channels');
    const saved = views.saveCustomView({
      id: 'ext-agent-channels',
      name: 'Mine',
      description: '',
      category: 'custom',
      scope: { agents: [], env: 'all', range: '7d' },
      sections: [],
    });
    expect(saved.id).toBe('mine');
  });
});

describe('viewStore reads what earlier builds stored (code review #3, #7)', () => {
  const custom = (id: string, name: string) => ({
    id,
    name,
    description: '',
    category: 'custom',
    scope: { agents: [], env: 'all', range: '7d' },
    sections: [{ id: 'sec-cost', type: 'cost' }],
  });

  it('re-slugs a stored custom view whose id took the ext- prefix, keeps it, moves its layout and stores the new id', async () => {
    storage.setItem('acc.views.v1', JSON.stringify([custom('ext-tools', 'Ext tools'), custom('view-ext-tools', 'Taken')]));
    storage.setItem('acc.views.layout.ext-tools.order', JSON.stringify(['sec-cost']));
    vi.resetModules();
    views = await import('../viewStore.ts');
    const ids = views.getAllViews().filter((v) => v.category === 'custom').map((v) => v.id);
    // Kept, not dropped; the slug a new view of that name would get is taken, so it takes the next one.
    expect(ids).toEqual(['view-ext-tools-2', 'view-ext-tools']);
    expect(views.getViewById('view-ext-tools-2')?.name).toBe('Ext tools');
    expect(JSON.parse(storage.getItem('acc.views.v1') ?? '[]').map((v: { id: string }) => v.id)).toEqual(['view-ext-tools-2', 'view-ext-tools']);
    expect(storage.getItem('acc.views.layout.ext-tools.order')).toBeNull();
    expect(storage.getItem('acc.views.layout.view-ext-tools-2.order')).toBe('["sec-cost"]');
  });

  it('keeps Builder’s body for a Key metrics a person added to All agents before the flavor was the section’s', async () => {
    storage.setItem(
      'acc.views.added.v1',
      JSON.stringify({ agents: [{ id: 'kpis-2', type: 'key_metrics' }], fleet: [{ id: 'kpis-2', type: 'key_metrics' }] }),
    );
    vi.resetModules();
    views = await import('../viewStore.ts');
    expect(views.getViewSections('agents').at(-1)).toEqual({ id: 'kpis-2', type: 'key_metrics', flavor: 'builder' });
    // Anywhere else it drew Manager's body, which an unset flavor still means.
    expect(views.getViewSections('fleet').at(-1)).toEqual({ id: 'kpis-2', type: 'key_metrics' });
  });
});

describe('section scopes (code review #4, #17)', () => {
  it('keeps the default tabs’ own keys and ids, and scopes every other section by view and section', async () => {
    const scope = await import('../sectionScope.ts');
    const built = await import('../builtinViews.ts');
    const own = { viewId: 'fleet', sectionId: 'cost', own: built.isOwnSection('fleet', { id: 'cost', type: 'cost' }) };
    expect(own.own).toBe(true);
    expect(scope.scopedStoreKey('acc.managerHome.g2', own)).toBe('acc.managerHome.g2');
    expect(scope.scopedDomId('acc-manager-home-cost', own)).toBe('acc-manager-home-cost');
    expect(scope.scopedStoreKey('acc.managerHome.g2', null)).toBe('acc.managerHome.g2');
    const ops = { viewId: 'ops', sectionId: 'sec-cost', own: built.isOwnSection('ops', { id: 'sec-cost', type: 'cost' }) };
    expect(ops.own).toBe(false);
    expect(scope.scopedStoreKey('acc.managerHome.g2', ops)).toBe('acc.managerHome.g2--ops--sec-cost');
    expect(scope.scopedDomId('acc-manager-home-cost', ops)).toBe('acc-manager-home-cost--ops--sec-cost');
    // All agents' own section is Agents; an added Key metrics is scoped to its own key/id.
    expect(built.isOwnSection('agents', { id: 'agents', type: 'agents_table' })).toBe(true);
    expect(built.isOwnSection('agents', { id: 'kpis', type: 'key_metrics', flavor: 'builder' })).toBe(false);
    expect(built.isOwnSection('agents', { id: 'kpis', type: 'key_metrics', flavor: 'manager' })).toBe(false);
    expect(built.isOwnSection('fleet', { id: 'cost-2', type: 'cost' })).toBe(false);
    expect(built.isOwnSection('evaluations', { id: 'cost', type: 'cost' })).toBe(false);
  });

  it('forgets a deleted custom view’s layout, added sections and scoped stores, and nothing of another view', async () => {
    const saved = views.saveCustomView({
      id: 'ops',
      name: 'Ops',
      description: '',
      category: 'custom',
      scope: { agents: [], env: 'all', range: '7d' },
      sections: [{ id: 'sec-cost', type: 'cost' }],
    });
    layout.setViewFolded(saved.id, 'sec-cost', true);
    storage.setItem('acc.managerHome.g2--ops--sec-cost', JSON.stringify(['spend']));
    storage.setItem('acc.managerHome.g2--ops--sec-cost.custom', JSON.stringify([{ id: 'm', kind: 'kpi', metric: 'spend', width: 'third' }]));
    storage.setItem('acc.agentsTable.cols.acc-home-all--ops--agents', JSON.stringify(['agent']));
    storage.setItem('acc.managerHome.g2--ops-2--sec-cost', JSON.stringify(['spend']));
    storage.setItem('acc.managerHome.g2', JSON.stringify(['spend']));
    views.deleteCustomView(saved.id);
    expect(storage.getItem('acc.views.layout.ops.folded')).toBeNull();
    expect(storage.getItem('acc.managerHome.g2--ops--sec-cost')).toBeNull();
    expect(storage.getItem('acc.managerHome.g2--ops--sec-cost.custom')).toBeNull();
    expect(storage.getItem('acc.agentsTable.cols.acc-home-all--ops--agents')).toBeNull();
    expect(storage.getItem('acc.managerHome.g2--ops-2--sec-cost')).toBe('["spend"]');
    expect(storage.getItem('acc.managerHome.g2')).toBe('["spend"]');
  });
});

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

// Section rename, the store: every section of every view keeps the
// name the person gives it, in the store that owns the section, with the same spec object while nothing changed.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ViewSectionSpec } from '../viewTypes.ts';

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

let store: typeof import('../viewStore.ts');
let layout: typeof import('../viewLayoutStore.ts');
let scopeDefaults: typeof import('../builtinViews.ts');

/** A fresh store load over the same storage: what a reload of the page reads. */
const load = async () => {
  vi.resetModules();
  store = await import('../viewStore.ts');
  layout = await import('../viewLayoutStore.ts');
  scopeDefaults = await import('../builtinViews.ts');
};

const titleOf = (viewId: string, id: string, base?: readonly ViewSectionSpec[]) => {
  const s = store.getViewSections(viewId, base).find((x) => x.id === id);
  return s && 'title' in s ? s.title : undefined;
};
const stored = (key: string): unknown => JSON.parse(storage.getItem(key) ?? 'null');

beforeEach(async () => {
  storage.clear();
  vi.stubGlobal('localStorage', storage);
  Object.defineProperty(window, 'localStorage', { configurable: true, value: storage });
  await load();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('store.renameViewSection: a default view\'s own section', () => {
  it('keeps the name in the titles store, which getViewSections applies', () => {
    expect(store.renameViewSection('fleet', 'cost', '  Spend  ')?.id).toBe('cost');
    expect(titleOf('fleet', 'cost')).toBe('Spend');
    expect(stored(store.SECTION_TITLES_STORAGE_KEY)).toEqual({ fleet: { cost: 'Spend' } });
    // The code spec itself never changes.
    expect(store.getViewById('fleet')?.sections.find((s) => s.id === 'cost')).not.toHaveProperty('title');
  });

  it('hands out the same spec object, and the same list, while nothing changed', () => {
    const before = store.getViewSections('fleet');
    store.renameViewSection('fleet', 'cost', 'Spend');
    const a = store.getViewSections('fleet');
    const b = store.getViewSections('fleet');
    expect(a).toBe(b);
    expect(a.find((s) => s.id === 'cost')).toBe(b.find((s) => s.id === 'cost'));
    // An untouched section stays the code's own object.
    expect(a.find((s) => s.id === 'issues')).toBe(before.find((s) => s.id === 'issues'));
    store.renameViewSection('fleet', 'issues', 'Fires');
    const c = store.getViewSections('fleet');
    expect(c.find((s) => s.id === 'cost')).toBe(a.find((s) => s.id === 'cost'));
  });

  it('gives the default name back for an empty name, and forgets the entry', () => {
    store.renameViewSection('fleet', 'cost', 'Spend');
    store.renameViewSection('fleet', 'cost', '   ');
    expect(titleOf('fleet', 'cost')).toBeUndefined();
    expect(storage.getItem(store.SECTION_TITLES_STORAGE_KEY)).toBeNull();
  });

  it('cuts a name at the limit and names no unknown section', () => {
    const long = 'x'.repeat(store.SECTION_TITLE_MAX + 20);
    store.renameViewSection('fleet', 'governance', long);
    expect(titleOf('fleet', 'governance')).toHaveLength(store.SECTION_TITLE_MAX);
    expect(store.renameViewSection('fleet', 'nope', 'A')).toBeNull();
  });

  it('keeps the name after a reload (a new store load reads it)', async () => {
    store.renameViewSection('agents', 'agents', 'Our agents');
    await load();
    expect(titleOf('agents', 'agents')).toBe('Our agents');
  });

  it('a delete keeps the name while its Undo can run, and forgets it once it cannot', () => {
    store.renameViewSection('fleet', 'issues', 'Fires');
    const undo = store.deleteViewSection('fleet', 'issues');
    expect(layout.getViewHidden('fleet').has('issues')).toBe(true);
    undo?.();
    expect(titleOf('fleet', 'issues')).toBe('Fires');
    store.deleteViewSection('fleet', 'issues');
    store.forgetDeletedViewSection('fleet', 'issues');
    expect(titleOf('fleet', 'issues')).toBeUndefined();
  });

  it('a delete whose Undo ran keeps the name when the toast leaves', () => {
    store.renameViewSection('fleet', 'issues', 'Fires');
    store.deleteViewSection('fleet', 'issues')?.();
    store.forgetDeletedViewSection('fleet', 'issues');
    expect(titleOf('fleet', 'issues')).toBe('Fires');
  });

  it('a duplicate of the view keeps its sections\' names', () => {
    store.renameViewSection('fleet', 'cost', 'Spend');
    const copy = store.duplicateView('fleet', 'Ops');
    expect(copy.sections.find((s) => s.id === 'cost')).toMatchObject({ title: 'Spend' });
  });
});

describe('store.renameViewSection: a pinned view\'s own section (base)', () => {
  const base: readonly ViewSectionSpec[] = [{ id: 'mod', type: 'extension_module', extensionId: 'acme.tools' }];
  it('keeps the name in the titles store and applies it over the derived spec', () => {
    store.renameViewSection('ext-acme', 'mod', 'Tools', base);
    expect(titleOf('ext-acme', 'mod', base)).toBe('Tools');
    expect(store.renameViewSection('ext-acme', 'other', 'X', base)).toBeNull();
  });
});

describe('store.renameViewSection: a section the person added', () => {
  it('keeps the name in the added store; an empty name takes it off; Undo of a delete brings it back', () => {
    const added = store.addViewSection('fleet', { id: 'cost', type: 'cost' });
    store.renameViewSection('fleet', added.id, 'Spend 2');
    expect(titleOf('fleet', added.id)).toBe('Spend 2');
    expect(stored(store.ADDED_SECTIONS_STORAGE_KEY)).toEqual({ fleet: [{ id: added.id, type: 'cost', title: 'Spend 2' }] });
    expect(storage.getItem(store.SECTION_TITLES_STORAGE_KEY)).toBeNull();
    const undo = store.deleteViewSection('fleet', added.id);
    expect(titleOf('fleet', added.id)).toBeUndefined();
    undo?.();
    expect(titleOf('fleet', added.id)).toBe('Spend 2');
    store.renameViewSection('fleet', added.id, '');
    expect(store.getViewSections('fleet').find((s) => s.id === added.id)).not.toHaveProperty('title');
  });
});

describe('store.renameViewSection: a custom view', () => {
  const view = () =>
    store.saveCustomView({
      id: '',
      name: 'Ops',
      description: '',
      category: 'custom',
      builtin: false,
      scope: scopeDefaults.DEFAULT_VIEW_SCOPE,
      sections: [
        { id: 'cost', type: 'cost' },
        { id: 'b', type: 'board', title: 'Board one', cards: [] },
      ],
    });

  it('keeps the name in the view\'s own spec (so its YAML shows it)', () => {
    const v = view();
    store.renameViewSection(v.id, 'cost', 'Spend');
    expect(titleOf(v.id, 'cost')).toBe('Spend');
    const views = stored(store.VIEWS_STORAGE_KEY) as { sections: { id: string; title?: string }[] }[];
    expect(views[0].sections.find((s) => s.id === 'cost')?.title).toBe('Spend');
    expect(storage.getItem(store.SECTION_TITLES_STORAGE_KEY)).toBeNull();
  });

  it('a board keeps its name for an empty name, and takes a new one', () => {
    const v = view();
    store.renameViewSection(v.id, 'b', '');
    expect(titleOf(v.id, 'b')).toBe('Board one');
    store.renameViewSection(v.id, 'b', 'Board two');
    expect(titleOf(v.id, 'b')).toBe('Board two');
  });
});

describe('a later copy reads the names the person gave (`[section rename]` rule 3)', () => {
  const nameOf = (s: ViewSectionSpec) => ('title' in s && s.title ? s.title : s.type === 'cost' ? 'Cost & usage' : s.type);
  it('numbers against the shown names: a renamed own section frees its default name, a renamed copy frees its number', () => {
    expect(store.freeViewSectionTitle('fleet', 'Cost & usage', nameOf)).toBe('Cost & usage 2');
    store.renameViewSection('fleet', 'cost', 'Spend');
    expect(store.freeViewSectionTitle('fleet', 'Cost & usage', nameOf)).toBe('Cost & usage');
    store.renameViewSection('fleet', 'cost', '');
    const copy = store.addViewSection('fleet', { id: 'cost', type: 'cost', title: 'Cost & usage 2' });
    expect(store.freeViewSectionTitle('fleet', 'Cost & usage', nameOf)).toBe('Cost & usage 3');
    store.renameViewSection('fleet', copy.id, 'Cloud bill');
    expect(store.freeViewSectionTitle('fleet', 'Cost & usage', nameOf)).toBe('Cost & usage 2');
  });
});

// The default name an Edit dialog gives back: a copy's is its
// numbered name, never the name of another section of the view.
describe('store.defaultViewSectionTitle: a copy keeps its numbered name as its default', () => {
  const nameOf = (s: ViewSectionSpec) => ('title' in s && s.title ? s.title : s.type === 'cost' ? 'Cost & usage' : s.type);
  const sectionOf = (id: string) => store.getViewSections('fleet').find((s) => s.id === id)!;
  it('gives an own section its spec name and a copy its numbered name, the kind\'s name once it is free', () => {
    expect(store.defaultViewSectionTitle('fleet', sectionOf('cost'), nameOf)).toBe('Cost & usage');
    const copy = store.addViewSection('fleet', { id: 'cost', type: 'cost', title: 'Cost & usage 2' });
    expect(store.defaultViewSectionTitle('fleet', sectionOf(copy.id), nameOf)).toBe('Cost & usage 2');
    // Renamed, the copy's default is still a free numbered name.
    store.renameViewSection('fleet', copy.id, 'Cloud bill');
    expect(store.defaultViewSectionTitle('fleet', sectionOf(copy.id), nameOf)).toBe('Cost & usage 2');
    // With the own section renamed, the kind's name is free again.
    store.renameViewSection('fleet', 'cost', 'Spend');
    expect(store.defaultViewSectionTitle('fleet', sectionOf(copy.id), nameOf)).toBe('Cost & usage');
    // The own section's default stays its spec's name.
    expect(store.defaultViewSectionTitle('fleet', sectionOf('cost'), nameOf)).toBe('Cost & usage');
  });

  it('keeps a later copy\'s own number while it is free ("Cost & usage 3" stays itself)', () => {
    const second = store.addViewSection('fleet', { id: 'cost', type: 'cost', title: 'Cost & usage 2' });
    const third = store.addViewSection('fleet', { id: 'cost', type: 'cost', title: 'Cost & usage 3' });
    // "Cost & usage 2" goes for good: the first free number is 2 now, but the third copy keeps its own.
    store.deleteViewSection('fleet', second.id);
    store.forgetDeletedViewSection('fleet', second.id);
    expect(store.defaultViewSectionTitle('fleet', sectionOf(third.id), nameOf)).toBe('Cost & usage 3');
  });
});

// A deleted section whose Undo can still run keeps its name.
describe('store.freeViewSectionTitle: a pending delete keeps its name', () => {
  const nameOf = (s: ViewSectionSpec) => ('title' in s && s.title ? s.title : s.type === 'cost' ? 'Cost & usage' : s.type);
  it('numbers past the name of a deleted copy while its Undo can run, and frees it once the Undo cannot', () => {
    const copy = store.addViewSection('fleet', { id: 'cost', type: 'cost', title: 'Cost & usage 2' });
    const undo = store.deleteViewSection('fleet', copy.id);
    expect(undo).toBeTypeOf('function');
    expect(store.freeViewSectionTitle('fleet', 'Cost & usage', nameOf)).toBe('Cost & usage 3');
    store.forgetDeletedViewSection('fleet', copy.id);
    expect(store.freeViewSectionTitle('fleet', 'Cost & usage', nameOf)).toBe('Cost & usage 2');
  });
});

describe('store.unnamedViewSection: the section without the person\'s name', () => {
  const pinned: readonly ViewSectionSpec[] = [{ id: 'mod', type: 'extension_module', extensionId: 'acme.tools', title: 'Acme tools' }];
  it('is the spec\'s own section for a default or pinned view, the section without its title for an added or custom one', () => {
    store.renameViewSection('fleet', 'cost', 'Spend');
    const renamed = store.getViewSections('fleet').find((s) => s.id === 'cost')!;
    expect(store.unnamedViewSection('fleet', renamed)).not.toHaveProperty('title');
    store.renameViewSection('ext-acme', 'mod', 'Tools', pinned);
    const mod = store.getViewSections('ext-acme', pinned).find((s) => s.id === 'mod')!;
    expect(mod).toHaveProperty('title', 'Tools');
    expect(store.unnamedViewSection('ext-acme', mod, pinned)).toBe(pinned[0]);
    const copy = store.addViewSection('fleet', { id: 'cost', type: 'cost', title: 'Cost & usage 2' });
    expect(store.unnamedViewSection('fleet', copy)).not.toHaveProperty('title');
    const v = store.saveCustomView({
      id: '',
      name: 'Ops',
      description: '',
      category: 'custom',
      builtin: false,
      scope: scopeDefaults.DEFAULT_VIEW_SCOPE,
      sections: [
        { id: 'cost', type: 'cost', title: 'Money' },
        { id: 'b', type: 'board', title: 'Board one', cards: [] },
      ],
    });
    const [cost, board] = store.getViewSections(v.id);
    expect(store.unnamedViewSection(v.id, cost!)).not.toHaveProperty('title');
    expect(store.unnamedViewSection(v.id, board!)).toBe(board);
  });
});

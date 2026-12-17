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

/**
 * A view's section layout, per view: the order
 * of its sections, the sections a person hid (Edit) and the sections a person folded. Every view keeps its own, so
 * folding one view's Key metrics leaves another's open, though both use the section id `kpis`.
 *
 * Keys: `acc.views.layout.<viewId>.order|hidden|folded`. Legacy `acc.managerHome.*` and `acc.views.layout.manager|builder.*`
 * keys migrate once on boot (`storageMigration.ts`) to `acc.views.layout.fleet|agents.*`.
 *
 * The view's sections come from `viewStore.ts` (`useViewSections`); this store only orders, hides and folds them.
 */
import { useMemo, useSyncExternalStore } from 'react';
import { keyMetricsStore, type KeyMetricsStore } from '../shared/keyMetricsStore.ts';

export type ViewLayoutPart = 'order' | 'hidden' | 'folded';

/** The storage key of one part of a view's layout. */
export const viewLayoutKey = (viewId: string, part: ViewLayoutPart): string =>
  `acc.views.layout.${viewId}.${part}`;

/** A section id the stores keep (the key-list rule: a short slug). */
const isSectionId = (k: string): boolean => /^[a-z0-9][a-z0-9._:-]{0,95}$/i.test(k);

const stores = new Map<string, KeyMetricsStore>();
const storeOf = (viewId: string, part: ViewLayoutPart): KeyMetricsStore => {
  const key = viewLayoutKey(viewId, part);
  let store = stores.get(key);
  if (!store) {
    store = keyMetricsStore(key, { isKey: isSectionId });
    stores.set(key, store);
  }
  return store;
};

/**
 * Reconciles a stored order against `ids`: drops unknown ids and inserts missing sections after their nearest
 * default-order predecessor, so a section added later (a new section type, a section the person added) keeps the
 * person's order around it.
 */
export function homeGroupOrderOf(stored: readonly string[] | null | undefined, ids: readonly string[]): string[] {
  const out = [...new Set((stored ?? []).filter((id) => ids.includes(id)))];
  ids.forEach((id, i) => {
    if (out.includes(id)) return;
    const before = i === 0 ? -1 : out.indexOf(ids[i - 1]);
    out.splice(before + 1, 0, id);
  });
  return out;
}

const sameOrder = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((id, i) => id === b[i]);

const useStored = (store: KeyMetricsStore) => useSyncExternalStore(store.subscribe, store.get, store.get);

export const getViewOrder = (viewId: string, ids: readonly string[]): string[] =>
  homeGroupOrderOf(storeOf(viewId, 'order').get(), ids);

/** Stores a view's order; the spec's own order stores nothing, so the view follows its spec. */
export function setViewOrder(viewId: string, order: readonly string[], ids: readonly string[]): void {
  const whole = homeGroupOrderOf(order, ids);
  storeOf(viewId, 'order').set(sameOrder(whole, ids) ? [] : whole);
}

export function useViewOrder(viewId: string, ids: readonly string[]): string[] {
  const stored = useStored(storeOf(viewId, 'order'));
  return useMemo(() => homeGroupOrderOf(stored, ids), [stored, ids]);
}

const setOf = (store: KeyMetricsStore): ReadonlySet<string> => new Set(store.get() ?? []);

const toggleIn = (store: KeyMetricsStore, id: string, on: boolean) => {
  const now = setOf(store);
  if (now.has(id) === on) return;
  store.set(on ? [...now, id] : [...now].filter((g) => g !== id));
};

export const getViewFolded = (viewId: string): ReadonlySet<string> => setOf(storeOf(viewId, 'folded'));

export function setViewFolded(viewId: string, id: string, folded: boolean): void {
  toggleIn(storeOf(viewId, 'folded'), id, folded);
}

export function useViewFolded(viewId: string): ReadonlySet<string> {
  const stored = useStored(storeOf(viewId, 'folded'));
  return useMemo(() => new Set(stored ?? []), [stored]);
}

export const getViewHidden = (viewId: string): ReadonlySet<string> => setOf(storeOf(viewId, 'hidden'));

export function setViewHidden(viewId: string, id: string, hidden: boolean): void {
  toggleIn(storeOf(viewId, 'hidden'), id, hidden);
}

/** Replaces the view's hidden set (the Edit dialog's Save). */
export function setViewHiddenAll(viewId: string, ids: readonly string[]): void {
  storeOf(viewId, 'hidden').set([...new Set(ids)]);
}

export function useViewHidden(viewId: string): ReadonlySet<string> {
  const stored = useStored(storeOf(viewId, 'hidden'));
  return useMemo(() => new Set(stored ?? []), [stored]);
}

/** Reset to default (the Edit dialog): the spec's order with every section shown. Folds stay as the person left them. */
export function resetViewLayout(viewId: string): void {
  storeOf(viewId, 'order').reset();
  storeOf(viewId, 'hidden').reset();
}

/** Every part of a view's layout back to the default (tests, and a deleted custom view). */
export function clearViewLayout(viewId: string): void {
  for (const part of ['order', 'hidden', 'folded'] as const) storeOf(viewId, part).reset();
}

/** Forgets the cached stores, so the next read starts from storage (tests that clear localStorage). */
export function resetViewLayoutStoresForTests(): void {
  stores.clear();
}

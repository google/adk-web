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
 * Where a section's edits belong: to the place where the
 * person made them. A section body reads the scope of the view section it draws, and keys its stores (picks, custom
 * modules, a chart's place, a table's columns) and its DOM ids by it:
 *
 * - The default tabs' own sections (Builder's `kpis`, `attention`, `agents`; Manager's six, `isOwnSection`) keep the
 *   keys and ids they always had, so stored picks and every test that names an id survive.
 * - Any other section (one in a custom view or a pinned extension's tab, a building block added to Builder or Manager, a
 *   second section of one type) appends `--<view id>--<section id>` to both, so it starts from its type's defaults and
 *   an edit there leaves every other place alone.
 *
 * Outside a view (an agent's Overview, a Manager detail page) there is no scope, and every key stays as it is.
 * `clearViewSectionStorage` forgets everything a deleted view's sections stored: a view id is a slug, which never holds
 * `--`, so `--<view id>--` names that view's keys alone.
 */
import { createContext, useContext } from 'react';
import { keyMetricsStore, type KeyMetricsStore } from '../shared/keyMetricsStore.ts';
import { readStored, storedKeys, writeStored } from '../storage/webStorage.ts';

export interface SectionScope {
  readonly viewId: string;
  readonly sectionId: string;
  /** One of the default tabs' own sections in its own tab: its keys and ids stay unscoped. */
  readonly own: boolean;
  /**
   * The section's name as the view shows it, a rename included: a body that names its section (its
   * Edit's name, its dialog's title) reads it, and falls back to its own name outside a view.
   */
  readonly title?: string;
  /**
   * The section's default name (`defaultViewSectionTitle`): what an empty name and "Reset to default" give back in its
   * Edit dialog. Unset: `title`.
   */
  readonly defaultTitle?: string;
  /**
   * The default name is a name of its own, not the one the section shows with no title: a copy's numbered name ("Cost &
   * usage 2"). An empty name and Reset then store it as the section's title.
   */
  readonly defaultIsTitle?: boolean;
}

const SectionScopeContext = createContext<SectionScope | null>(null);

/** The scope of the view section a body draws (`HomeGroup` and `SectionPreview` provide it). */
export const SectionScopeProvider = SectionScopeContext.Provider;

/** The scope of the section around a body; null outside a view. */
export const useSectionScope = (): SectionScope | null => useContext(SectionScopeContext);

/** The marker every key and id of a view's scoped sections holds. */
const viewMarker = (viewId: string): string => `--${viewId}--`;

/** What a scoped section appends to its keys and ids; nothing for an own section or outside a view. */
export const sectionScopeSuffix = (scope: SectionScope | null): string =>
  scope && !scope.own ? `${viewMarker(scope.viewId)}${scope.sectionId}` : '';

/** A store key (`acc.managerHome.g2`, `acc.kpis.builder.home`) for the section in `scope`. */
export const scopedStoreKey = (base: string, scope: SectionScope | null): string => `${base}${sectionScopeSuffix(scope)}`;

/** A DOM id (`acc-manager-home-cost`, `acc-home-kpis`) for the section in `scope`. */
export const scopedDomId = (base: string, scope: SectionScope | null): string => `${base}${sectionScopeSuffix(scope)}`;

/** `scopedDomId` for the section around the caller. */
export const useSectionDomId = (base: string): string => scopedDomId(base, useSectionScope());

const scopedLists = new Map<string, KeyMetricsStore>();

/**
 * A pick list for the section in `scope`: `own` itself for an own section or outside a view, else one list under the
 * scoped key, empty at first, so the section shows its type's defaults (no legacy list is read for it).
 */
export function sectionKeyMetricsStore(own: KeyMetricsStore, scope: SectionScope | null): KeyMetricsStore {
  if (!scope || scope.own) return own;
  const key = scopedStoreKey(own.storageKey, scope);
  let store = scopedLists.get(key);
  if (!store) {
    store = keyMetricsStore(key);
    scopedLists.set(key, store);
  }
  return store;
}

/**
 * Forgets what a view's scoped sections stored (picks, custom modules, chart places, table columns): the cleanup of a
 * deleted view. Stores read storage again on their next read, so nothing stale comes back when a later
 * view takes the same id.
 */
export function clearViewSectionStorage(viewId: string): void {
  const marker = viewMarker(viewId);
  for (const key of storedKeys('local')) {
    if (key.startsWith('acc.') && key.includes(marker)) writeStored(key, null);
  }
}

/**
 * Moves scoped section keys from an in-memory draft view id to its committed slug id (`commitDraftView`), leaving no
 * orphan draft keys behind in storage.
 */
export function migrateViewSectionStorage(fromViewId: string, toViewId: string): void {
  if (fromViewId === toViewId) return;
  const fromMarker = viewMarker(fromViewId);
  const toMarker = viewMarker(toViewId);
  for (const key of storedKeys('local')) {
    if (!key.startsWith('acc.') || !key.includes(fromMarker)) continue;
    const value = readStored(key);
    if (value !== null) writeStored(key.replace(fromMarker, toMarker), value);
    writeStored(key, null);
  }
}

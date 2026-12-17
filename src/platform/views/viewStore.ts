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
 * The one store of view specs: the person's custom views (`acc.views.v1`) and the sections
 * they added to a view whose spec is code or derived (`acc.views.added.v1`), and the names they gave such a view's own
 * sections (`acc.views.titles.v1`, `renameViewSection`). The open tab lives in the URL, never here
 * so the store keeps no active or default view: `acc.views.active` and `acc.views.default` are
 * retired.
 *
 * Deleting a custom view forgets everything it stored: its spec, its layout (`viewLayoutStore`) and its sections'
 * picks, modules and columns (`clearViewSectionStorage`). Unpinning an extension deletes nothing, so a
 * new pin brings its tab back as the person left it.
 */
import { useMemo, useSyncExternalStore } from 'react';
import { readPref, writePref } from '../../ui/shared/prefStorage.ts';
import { hasMaterialSymbol } from '../../styles/materialSymbolsSubset.ts';
import { BUILTIN_VIEWS, DEFAULT_VIEW_SCOPE, PINNED_VIEW_PREFIX, isBuiltinViewId, isPinnedViewId } from './builtinViews.ts';
import type { ViewSectionSpec, ViewSpec } from './viewTypes.ts';
import {
  clearViewLayout,
  getViewFolded,
  getViewHidden,
  getViewOrder,
  setViewFolded,
  setViewHidden,
  setViewHiddenAll,
  setViewOrder,
  viewLayoutKey,
} from './viewLayoutStore.ts';
import { clearViewSectionStorage, migrateViewSectionStorage } from './sectionScope.ts';
import { storedKeys, writeStored } from '../storage/webStorage.ts';
import { accSectionNumberedTitle } from '../../copy.ts';

function sanitizeViewIcon(icon: unknown): string | undefined {
  if (typeof icon !== 'string') return undefined;
  const trimmed = icon.trim();
  return trimmed && hasMaterialSymbol(trimmed) ? trimmed : undefined;
}

export const VIEWS_STORAGE_KEY = 'acc.views.v1';
/**
 * Sections a person added to a view whose spec is code (the default tabs) or derived (a pinned extension's tab):
 * `{ [viewId]: ViewSectionSpec[] }`. A custom view keeps its added sections in its own spec (`acc.views.v1`).
 */
export const ADDED_SECTIONS_STORAGE_KEY = 'acc.views.added.v1';
/**
 * The names a person gave the own sections of a view whose spec is code or derived (a default tab's, a pinned
 * extension's tab's): `{ [viewId]: { [sectionId]: title } }`. A custom view keeps a section's name in
 * its own spec, and a section the person added keeps it in `acc.views.added.v1`, so neither has an entry here.
 */
export const SECTION_TITLES_STORAGE_KEY = 'acc.views.titles.v1';
/** The longest name a section takes; a longer one is cut. */
export const SECTION_TITLE_MAX = 60;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isValidSection(raw: unknown): raw is ViewSectionSpec {
  if (!isRecord(raw) || typeof raw.id !== 'string' || typeof raw.type !== 'string') return false;
  // Drop sidelined Needs attention sections persisted in older localStorage specs.
  if (raw.type === 'needs_attention') return false;
  if (raw.type === 'board') {
    return typeof raw.title === 'string' && Array.isArray(raw.cards);
  }
  if (raw.type === 'extension_module') {
    return typeof raw.extensionId === 'string';
  }
  if (raw.type === 'a2ui_block') {
    return typeof raw.component === 'string';
  }
  return true;
}

/**
 * A stored custom view whose id takes the pinned extensions' `ext-` prefix (the base's `slugifyViewId` made one for a
 * name that starts with "Ext"): re-slugged as a new view of that name would be (`view-ext-...`), its layout moved with
 * it, instead of dropped (code review #7). The next write stores the new id.
 */
function reslugPinnedId(id: string, taken: ReadonlySet<string>): string {
  let next = `view-${id}`;
  for (let n = 2; taken.has(next) || isBuiltinViewId(next); n++) next = `view-${id}-${n}`;
  for (const part of ['order', 'hidden', 'folded'] as const) {
    const from = viewLayoutKey(id, part);
    const stored = readPref(from);
    if (stored === null) continue;
    if (readPref(viewLayoutKey(next, part)) === null) writePref(viewLayoutKey(next, part), stored);
    writePref(from, null);
  }
  return next;
}

function normalizeCustomView(raw: unknown): ViewSpec | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.id !== 'string' || !raw.id || isBuiltinViewId(raw.id)) return null;
  if (typeof raw.name !== 'string' || !raw.name.trim()) return null;
  const rawScope = isRecord(raw.scope) ? raw.scope : {};
  const agents = Array.isArray(rawScope.agents)
    ? rawScope.agents.filter((a): a is string => typeof a === 'string')
    : [];
  const env = typeof rawScope.env === 'string' && rawScope.env ? rawScope.env : DEFAULT_VIEW_SCOPE.env;
  const range =
    rawScope.range === '1h' ||
    rawScope.range === '6h' ||
    rawScope.range === '1d' ||
    rawScope.range === '7d' ||
    rawScope.range === '30d'
      ? rawScope.range
      : DEFAULT_VIEW_SCOPE.range;
  const sections = Array.isArray(raw.sections) ? raw.sections.filter(isValidSection) : [];
  const icon = sanitizeViewIcon(raw.icon);
  return {
    id: raw.id,
    name: raw.name.trim(),
    description: typeof raw.description === 'string' ? raw.description : '',
    ...(icon ? { icon } : {}),
    category: 'custom',
    builtin: false,
    scope: { agents, env, range },
    sections,
  };
}

function readStoredCustomViews(): ViewSpec[] {
  try {
    const raw = readPref(VIEWS_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const normalized = parsed.map(normalizeCustomView);
    const seen = new Set<string>(normalized.flatMap((v) => (v && !isPinnedViewId(v.id) ? [v.id] : [])));
    const out: ViewSpec[] = [];
    const kept = new Set<string>();
    let reslugged = false;
    for (const view of normalized) {
      if (!view) continue;
      const id = isPinnedViewId(view.id) ? reslugPinnedId(view.id, seen) : view.id;
      if (kept.has(id)) continue;
      seen.add(id);
      kept.add(id);
      reslugged ||= id !== view.id;
      out.push(id === view.id ? view : { ...view, id });
    }
    // A re-slugged view is stored under its new id at once, so a link to it and its layout agree from now on.
    if (reslugged) writePref(VIEWS_STORAGE_KEY, JSON.stringify(out));
    return out;
  } catch {
    return [];
  }
}

/**
 * A Key metrics a person added to Builder before the flavor was the section's (code review #3) drew Builder's body
 * there, and Manager's anywhere else: it keeps the body it drew.
 */
const withStoredFlavor = (viewId: string, section: ViewSectionSpec): ViewSectionSpec =>
  section.type === 'key_metrics' && !('flavor' in section && section.flavor) && (viewId === 'agents' || viewId === 'builder')
    ? { ...section, flavor: 'builder' }
    : section;

function readStoredAddedSections(): Readonly<Record<string, readonly ViewSectionSpec[]>> {
  try {
    const raw = readPref(ADDED_SECTIONS_STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return {};
    const out: Record<string, readonly ViewSectionSpec[]> = {};
    for (const [viewId, list] of Object.entries(parsed)) {
      if (!Array.isArray(list)) continue;
      const sections = list.filter(isValidSection).map((s) => withStoredFlavor(viewId, s));
      if (sections.length > 0) out[viewId] = sections;
    }
    return out;
  } catch {
    return {};
  }
}

type SectionTitles = Readonly<Record<string, Readonly<Record<string, string>>>>;

function readStoredSectionTitles(): SectionTitles {
  try {
    const raw = readPref(SECTION_TITLES_STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return {};
    const out: Record<string, Record<string, string>> = {};
    for (const [viewId, titles] of Object.entries(parsed)) {
      if (!isRecord(titles)) continue;
      const kept: Record<string, string> = {};
      for (const [sectionId, title] of Object.entries(titles)) {
        const name = typeof title === 'string' ? cleanSectionTitle(title) : '';
        if (name) kept[sectionId] = name;
      }
      if (Object.keys(kept).length > 0) out[viewId] = kept;
    }
    return out;
  } catch {
    return {};
  }
}

/** A name as a section keeps it: trimmed, at most `SECTION_TITLE_MAX` characters. Empty means "the default name". */
function cleanSectionTitle(title: string): string {
  return title.trim().slice(0, SECTION_TITLE_MAX).trim();
}

let customViews: ViewSpec[] = typeof window === 'undefined' ? [] : readStoredCustomViews();
const draftViews = new Map<string, ViewSpec>();
let addedSections: Readonly<Record<string, readonly ViewSectionSpec[]>> =
  typeof window === 'undefined' ? {} : readStoredAddedSections();
let sectionTitles: SectionTitles = typeof window === 'undefined' ? {} : readStoredSectionTitles();

const listeners = new Set<() => void>();
let snapshotVersion = 0;

/**
 * Per view, the deleted sections whose undo can still run (their toast shows), by id. Their ids count as taken, so a
 * section added meanwhile takes a new id (`cost-2`) and never inherits the deleted one's stores, and the undo stays exact;
 * their names count as used, so a section added meanwhile never takes the name the Undo brings back. A section leaves the map when the undo runs or can no longer run
 * (`forgetDeletedViewSection`); a reload empties it, and the sweep at load forgets what such a section left behind.
 */
const undoableDeletes = new Map<string, Map<string, ViewSectionSpec>>();
/** Marks or unmarks a pending delete; true when the map changed. */
const markUndoable = (viewId: string, section: ViewSectionSpec | string, on: boolean): boolean => {
  const sections = undoableDeletes.get(viewId) ?? new Map<string, ViewSectionSpec>();
  let changed: boolean;
  if (on && typeof section !== 'string') {
    changed = sections.get(section.id) !== section;
    sections.set(section.id, section);
  } else changed = sections.delete(typeof section === 'string' ? section : section.id);
  if (sections.size > 0) undoableDeletes.set(viewId, sections);
  else undoableDeletes.delete(viewId);
  return changed;
};
/** The ids of a view's deleted sections whose undo can still run. */
const undoableIds = (viewId: string): ReadonlySet<string> => new Set(undoableDeletes.get(viewId)?.keys() ?? []);

function emit(): void {
  snapshotVersion += 1;
  listeners.forEach((l) => l());
}

function subscribeViews(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const deletedListeners = new Set<(viewId: string) => void>();
/**
 * Runs `listener` with a view's id once the store has deleted that view, for a per-view store this one cannot import
 * (the view's environment, `viewEnvironment.ts`, reads this store): every delete path forgets it, not only one caller.
 */
export function onViewDeleted(listener: (viewId: string) => void): () => void {
  deletedListeners.add(listener);
  return () => deletedListeners.delete(listener);
}

function persistCustomViews(next: ViewSpec[]): void {
  customViews = next;
  writePref(VIEWS_STORAGE_KEY, next.length > 0 ? JSON.stringify(next) : null);
  emit();
}

const isCustomView = (id: string): boolean => customViews.some((v) => v.id === id);

/** Whether `id` names an uncommitted in-memory draft custom view. */
export const isDraftView = (id: string | null | undefined): boolean => Boolean(id && draftViews.has(id));

export function getAllViews(): readonly ViewSpec[] {
  return [...BUILTIN_VIEWS, ...customViews];
}

export function getViewById(id: string | null | undefined): ViewSpec | undefined {
  if (!id) return undefined;
  return BUILTIN_VIEWS.find((v) => v.id === id) ?? customViews.find((v) => v.id === id) ?? draftViews.get(id);
}

export function slugifyViewId(name: string, existing: ReadonlySet<string>): string {
  const base =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'custom-view';
  // A pinned extension's view owns the `ext-` prefix: a custom view named "ext ..." takes `view-ext-...`.
  const free = base.startsWith(PINNED_VIEW_PREFIX) ? `view-${base}` : base;
  let candidate = free;
  let suffix = 2;
  while (existing.has(candidate) || isBuiltinViewId(candidate)) {
    candidate = `${free}-${suffix}`;
    suffix += 1;
  }
  return candidate;
}

function allocateDraftId(name: string): string {
  const taken = new Set([...customViews.map((v) => v.id), ...draftViews.keys()]);
  const baseSlug = slugifyViewId(name, taken);
  let candidate = `draft-${baseSlug}`;
  let suffix = 2;
  while (taken.has(candidate) || isBuiltinViewId(candidate)) {
    candidate = `draft-${baseSlug}-${suffix}`;
    suffix += 1;
  }
  return candidate;
}

function cloneViewSpec(source: ViewSpec, id: string, name: string, iconOverride?: string): ViewSpec {
  const icon = sanitizeViewIcon(iconOverride ?? source.icon);
  const cloned: ViewSpec = {
    ...source,
    id,
    name,
    ...(icon ? { icon } : {}),
    category: 'custom',
    builtin: false,
    scope: { ...source.scope, agents: [...source.scope.agents] },
    // The copy keeps the names the person gave the source's own sections.
    sections: namedOwnSections(
      source.sections,
      isCustomView(source.id) || isDraftView(source.id) ? undefined : sectionTitles[source.id],
    ).map((s) => (s.type === 'board' ? { ...s, cards: s.cards.map((c) => ({ ...c })) } : { ...s })),
  };
  if (!icon) delete (cloned as { icon?: string }).icon;
  return cloned;
}

export function saveCustomView(spec: ViewSpec): ViewSpec {
  const existingIds = new Set(customViews.map((v) => v.id));
  const id = !spec.id || isBuiltinViewId(spec.id) || isPinnedViewId(spec.id) ? slugifyViewId(spec.name, existingIds) : spec.id;
  const icon = sanitizeViewIcon(spec.icon);
  const saved: ViewSpec = {
    ...spec,
    id,
    ...(icon ? { icon } : {}),
    category: 'custom',
    builtin: false,
  };
  if (!icon) delete (saved as { icon?: string }).icon;
  const index = customViews.findIndex((v) => v.id === id);
  const next = index >= 0 ? customViews.map((v, i) => (i === index ? saved : v)) : [...customViews, saved];
  persistCustomViews(next);
  return saved;
}

/**
 * Stages an in-memory draft custom view without persisting to `acc.views.v1` or exposing it in `getAllViews()` until
 * explicitly confirmed via `commitDraftView`.
 */
export function createDraftView(spec: ViewSpec): ViewSpec {
  const id = allocateDraftId(spec.name);
  const draft = cloneViewSpec(spec, id, spec.name.trim() || spec.name);
  draftViews.set(id, draft);
  emit();
  return draft;
}

/** Stages an in-memory draft cloned from an existing view or template. */
export function createDraftFromView(sourceId: string, customName?: string, iconOverride?: string): ViewSpec {
  const source = getViewById(sourceId) ?? BUILTIN_VIEWS[0]!;
  const name = customName?.trim() || `${source.name} copy`;
  const id = allocateDraftId(name);
  const draft = cloneViewSpec(source, id, name, iconOverride);
  draftViews.set(id, draft);
  emit();
  return draft;
}

/** Updates an existing in-memory draft custom view without persisting it to `acc.views.v1`. */
export function updateDraftView(spec: ViewSpec): ViewSpec | null {
  if (!draftViews.has(spec.id)) return null;
  const icon = sanitizeViewIcon(spec.icon);
  const updated: ViewSpec = {
    ...spec,
    ...(icon ? { icon } : {}),
    category: 'custom',
    builtin: false,
  };
  if (!icon) delete (updated as { icon?: string }).icon;
  draftViews.set(spec.id, updated);
  emit();
  return updated;
}

/**
 * Commits an in-memory draft view to `acc.views.v1` under a slug derived from its final name, migrating any draft
 * layout and scoped section storage to the committed view id.
 */
export function commitDraftView(draftId: string): ViewSpec | null {
  const draft = draftViews.get(draftId);
  if (!draft) return null;
  const existingIds = new Set(customViews.map((v) => v.id));
  const finalId = slugifyViewId(draft.name, existingIds);
  const sectionIds = draft.sections.map((s) => s.id);
  setViewOrder(finalId, getViewOrder(draftId, sectionIds), sectionIds);
  const hidden = [...getViewHidden(draftId)];
  if (hidden.length > 0) setViewHiddenAll(finalId, hidden);
  for (const secId of getViewFolded(draftId)) setViewFolded(finalId, secId, true);
  clearViewLayout(draftId);
  migrateViewSectionStorage(draftId, finalId);
  draftViews.delete(draftId);
  undoableDeletes.delete(draftId);
  const saved = saveCustomView({ ...draft, id: finalId });
  for (const listener of deletedListeners) listener(draftId);
  return saved;
}

/** Discards an uncommitted in-memory draft view and cleans up its temporary layout, section storage, and env state. */
export function discardDraftView(draftId: string): void {
  if (!draftViews.has(draftId)) return;
  draftViews.delete(draftId);
  undoableDeletes.delete(draftId);
  clearViewLayout(draftId);
  clearViewSectionStorage(draftId);
  emit();
  for (const listener of deletedListeners) listener(draftId);
}

export function duplicateView(sourceId: string, customName?: string, iconOverride?: string): ViewSpec {
  const source = getViewById(sourceId) ?? BUILTIN_VIEWS[0]!;
  const existingIds = new Set(customViews.map((v) => v.id));
  const name = customName?.trim() || `${source.name} copy`;
  const id = slugifyViewId(name, existingIds);
  const cloned = cloneViewSpec(source, id, name, iconOverride);
  persistCustomViews([...customViews, cloned]);
  return cloned;
}

/**
 * Deletes a custom view and everything it stored: its spec, its layout (order, hidden, folded), any
 * sections stored for it in `acc.views.added.v1`, and its sections' picks, custom modules, chart places and columns,
 * and through `onViewDeleted` its environment. A later view that takes the same id starts clean.
 */
export function deleteCustomView(id: string): void {
  if (isBuiltinViewId(id)) return;
  const next = customViews.filter((v) => v.id !== id);
  if (next.length === customViews.length) return;
  customViews = next;
  writePref(VIEWS_STORAGE_KEY, next.length > 0 ? JSON.stringify(next) : null);
  if (addedSections[id]) {
    const { [id]: _gone, ...rest } = addedSections;
    addedSections = rest;
    writePref(ADDED_SECTIONS_STORAGE_KEY, Object.keys(rest).length > 0 ? JSON.stringify(rest) : null);
  }
  undoableDeletes.delete(id);
  clearViewLayout(id);
  clearViewSectionStorage(id);
  emit();
  for (const listener of deletedListeners) listener(id);
}

const NO_SECTIONS: readonly ViewSectionSpec[] = [];

/**
 * A view's sections, in its spec's order: the spec's own, then any a person added (`acc.views.added.v1`) when the spec
 * is code or derived. `base` is the spec's sections for a view the store does not hold (a pinned extension's tab).
 * Order, hidden and folded live in `viewLayoutStore`, never here.
 */
export function getViewSections(viewId: string, base?: readonly ViewSectionSpec[]): readonly ViewSectionSpec[] {
  const spec = base ?? getViewById(viewId)?.sections ?? NO_SECTIONS;
  const custom = customViews.some((v) => v.id === viewId) || draftViews.has(viewId);
  const own = custom ? spec : namedOwnSections(spec, sectionTitles[viewId]);
  const added = custom ? NO_SECTIONS : (addedSections[viewId] ?? NO_SECTIONS);
  return added.length > 0 ? [...own, ...added] : own;
}

/**
 * `section` with `title` as its name: the same object when it already has it; an empty `title` takes the name off, so
 * the section shows its default name again, except on a board, whose name is its own and stays.
 */
function withSectionTitle(section: ViewSectionSpec, title: string): ViewSectionSpec {
  const current = 'title' in section ? section.title : undefined;
  if (!title) {
    if (section.type === 'board' || current === undefined) return section;
    const { title: _gone, ...rest } = section as ViewSectionSpec & { title?: string };
    return rest as ViewSectionSpec;
  }
  return current === title ? section : ({ ...section, title } as ViewSectionSpec);
}

/**
 * A spec's own sections with the names the person gave them (`acc.views.titles.v1`). Each named section is one object
 * while its spec object and its name stay (`titledSections`), and the list is one array while the spec's list and the
 * view's names stay, so a re-render hands the stack the same specs and no body mounts again (`bodyOf` keys by spec).
 */
const titledSections = new WeakMap<ViewSectionSpec, { title: string; section: ViewSectionSpec }>();
const namedLists = new WeakMap<readonly ViewSectionSpec[], { titles: Readonly<Record<string, string>>; list: readonly ViewSectionSpec[] }>();
function namedOwnSections(
  spec: readonly ViewSectionSpec[],
  titles: Readonly<Record<string, string>> | undefined,
): readonly ViewSectionSpec[] {
  if (!titles) return spec;
  const known = namedLists.get(spec);
  if (known && known.titles === titles) return known.list;
  const list = spec.map((s) => {
    const title = titles[s.id];
    if (!title) return s;
    const kept = titledSections.get(s);
    if (kept && kept.title === title) return kept.section;
    const section = withSectionTitle(s, title);
    titledSections.set(s, { title, section });
    return section;
  });
  namedLists.set(spec, { titles, list });
  return list;
}

/** Stores the view's own-section names and tells the subscribers. */
function persistSectionTitles(next: SectionTitles): void {
  sectionTitles = next;
  writePref(SECTION_TITLES_STORAGE_KEY, Object.keys(next).length > 0 ? JSON.stringify(next) : null);
  emit();
}

/** The names without the view's name for `sectionId`; a view left with none drops its entry. Null: no such name. */
function withoutSectionTitle(viewId: string, sectionId: string): SectionTitles | null {
  const titles = sectionTitles[viewId];
  if (!titles || !(sectionId in titles)) return null;
  const { [sectionId]: _gone, ...rest } = titles;
  if (Object.keys(rest).length > 0) return { ...sectionTitles, [viewId]: rest };
  const { [viewId]: _view, ...others } = sectionTitles;
  return others;
}

/**
 * Renames one section of a view, and returns the section as the view
 * now holds it, or null when `sectionId` names no section of the view.
 *
 * - A custom view keeps the name in its own spec (`acc.views.v1`), so its YAML shows it.
 * - A section the person added to a default or pinned view keeps it in `acc.views.added.v1`.
 * - A default or pinned view's own section (its spec is code) keeps it in `acc.views.titles.v1`, which
 *   `getViewSections` applies.
 *
 * The name is trimmed and cut at `SECTION_TITLE_MAX` characters. An empty name gives the section its default name back
 * (a board keeps its name: it has no other). `base` is the spec's sections for a view the store does not hold (a pinned
 * extension's tab), as in `getViewSections`; without it, an id that is neither the custom view's nor an added one is
 * taken as the spec's own.
 */
export function renameViewSection(
  viewId: string,
  sectionId: string,
  title: string,
  base?: readonly ViewSectionSpec[],
): ViewSectionSpec | null {
  const name = cleanSectionTitle(title);
  const draft = draftViews.get(viewId);
  if (draft) {
    const section = draft.sections.find((s) => s.id === sectionId);
    if (!section) return null;
    const next = withSectionTitle(section, name);
    if (next !== section) {
      draftViews.set(viewId, { ...draft, sections: draft.sections.map((s) => (s === section ? next : s)) });
      emit();
    }
    return next;
  }

  const custom = customViews.find((v) => v.id === viewId);
  if (custom) {
    const section = custom.sections.find((s) => s.id === sectionId);
    if (!section) return null;
    const next = withSectionTitle(section, name);
    if (next !== section) persistCustomViews(customViews.map((v) => (v.id === viewId ? { ...v, sections: v.sections.map((s) => (s === section ? next : s)) } : v)));
    return next;
  }
  const added = addedSections[viewId] ?? NO_SECTIONS;
  const addedAt = added.findIndex((s) => s.id === sectionId);
  if (addedAt >= 0) {
    const section = added[addedAt];
    const next = withSectionTitle(section, name);
    if (next !== section) persistAddedSections({ ...addedSections, [viewId]: added.map((s, i) => (i === addedAt ? next : s)) });
    return next;
  }
  const spec = base ?? getViewById(viewId)?.sections;
  const own = spec?.find((s) => s.id === sectionId);
  if (spec && !own) return null;
  // The spec's own name (a board's title) is no name of the person's: typing it, or nothing, forgets theirs.
  const specTitle = own && 'title' in own ? own.title : undefined;
  if (!name || name === specTitle) {
    const next = withoutSectionTitle(viewId, sectionId);
    if (next) persistSectionTitles(next);
  } else if (sectionTitles[viewId]?.[sectionId] !== name) {
    persistSectionTitles({ ...sectionTitles, [viewId]: { ...sectionTitles[viewId], [sectionId]: name } });
  }
  return getViewSections(viewId, base).find((s) => s.id === sectionId) ?? null;
}

/** Whether the person's own store holds the section: a custom/draft view's section, or one added to a default or pinned view. */
const isPersonSection = (viewId: string, sectionId: string): boolean =>
  customViews.some((v) => v.id === viewId) ||
  draftViews.has(viewId) ||
  (addedSections[viewId] ?? NO_SECTIONS).some((s) => s.id === sectionId);

/**
 * The section as it stands without the person's name, so its shown name is its kind's name: a custom view's or an added
 * section without its `title` (a board keeps its own), a default or pinned view's own section as its spec has it.
 * `base` as in `getViewSections`. Its default name is `defaultViewSectionTitle`.
 */
export function unnamedViewSection(viewId: string, section: ViewSectionSpec, base?: readonly ViewSectionSpec[]): ViewSectionSpec {
  if (isPersonSection(viewId, section.id)) return withSectionTitle(section, '');
  return (base ?? getViewById(viewId)?.sections)?.find((s) => s.id === section.id) ?? section;
}

/**
 * A section's default name: what an empty name and "Reset to default" in its Edit dialog give back. A default or pinned view's own section, or a board: its spec's name. Any other section of a custom view, or
 * one the person added: its kind's name while no other section of the view (nor a deleted one whose Undo can still
 * run) goes by it, else its numbered name as an add gives it: the one it shows when that is
 * free ("Cost & usage 3" stays itself), else the first free "<name> 2", "<name> 3". So a copy's Reset never gives it
 * another section's name. `nameOf` gives a section's shown name, as for `freeViewSectionTitle`.
 */
export function defaultViewSectionTitle(
  viewId: string,
  section: ViewSectionSpec,
  nameOf: (section: ViewSectionSpec) => string,
  base?: readonly ViewSectionSpec[],
): string {
  const plain = nameOf(unnamedViewSection(viewId, section, base));
  // A board's name is its own, never its kind's: it keeps it.
  if (!isPersonSection(viewId, section.id) || section.type === 'board') return plain;
  const used = usedSectionNames(viewId, nameOf, base, section.id);
  if (!used.has(plain.trim().toLowerCase())) return plain;
  const shown = nameOf(section).trim();
  const n = Number(/(\d+)$/.exec(shown)?.[1] ?? Number.NaN);
  if (n >= 2 && accSectionNumberedTitle(plain, n).toLowerCase() === shown.toLowerCase() && !used.has(shown.toLowerCase())) return shown;
  return firstFreeNumbered(plain, used);
}

/**
 * The names a view's sections go by, lowercased: every section of the view (hidden ones included) but `except`, and the
 * deleted ones whose Undo can still run.
 */
function usedSectionNames(
  viewId: string,
  nameOf: (section: ViewSectionSpec) => string,
  base: readonly ViewSectionSpec[] | undefined,
  except?: string,
): Set<string> {
  const sections = [...getViewSections(viewId, base).filter((s) => s.id !== except), ...(undoableDeletes.get(viewId)?.values() ?? [])];
  return new Set(sections.map((s) => nameOf(s).trim().toLowerCase()));
}

/** The first "<name> 2", "<name> 3"... that `used` (lowercased names) does not hold. */
function firstFreeNumbered(name: string, used: ReadonlySet<string>): string {
  for (let n = 2; ; n += 1) {
    const next = accSectionNumberedTitle(name, n);
    if (!used.has(next.toLowerCase())) return next;
  }
}

/** A section id unique in the view, and not a deleted section's whose undo can still run: `wanted`, else `wanted-2`... */
function uniqueSectionId(wanted: string, taken: readonly ViewSectionSpec[], reserved: ReadonlySet<string> = new Set()): string {
  const ids = new Set([...taken.map((s) => s.id), ...reserved]);
  const base = wanted.trim() || 'section';
  let candidate = base;
  let n = 2;
  while (ids.has(candidate)) candidate = `${base}-${n++}`;
  return candidate;
}

/**
 * The name a new section takes in a view: `name` while no section
 * of the view goes by it, else the first free "<name> 2", "<name> 3", as a custom module's title (compared without case,
 * against every section of the view, hidden ones included, and against a deleted section whose Undo can still run, so
 * the Undo never brings back a second section of the same name). `nameOf` gives a section's shown name (its `title`,
 * else its kind's name). The add control's preview shows it and the add stores it as the section's `title`.
 */
export function freeViewSectionTitle(
  viewId: string,
  name: string,
  nameOf: (section: ViewSectionSpec) => string,
  base?: readonly ViewSectionSpec[],
): string {
  const used = usedSectionNames(viewId, nameOf, base);
  if (!used.has(name.trim().toLowerCase())) return name;
  return firstFreeNumbered(name, used);
}

/**
 * Appends one section to a view, at its end, and returns it as stored (its id made unique in the view). A custom view
 * takes it into its own spec; a default or pinned view into `acc.views.added.v1`, since its spec is code.
 */
export function addViewSection(
  viewId: string,
  section: ViewSectionSpec,
  base?: readonly ViewSectionSpec[],
): ViewSectionSpec {
  const now = getViewSections(viewId, base);
  const stored = { ...section, id: uniqueSectionId(section.id, now, undoableIds(viewId)) } as ViewSectionSpec;
  // A section the person adds goes last (R3.1g), also after they reordered the view: the stored order gets its id at the
  // end. Left to the reconcile, it would land after its spec predecessor, before a section moved below it (a section added
  // after Cost & usage was moved above Agents would go between them).
  const ids = now.map((s) => s.id);
  setViewOrder(viewId, [...getViewOrder(viewId, ids), stored.id], [...ids, stored.id]);
  const draft = draftViews.get(viewId);
  if (draft) {
    draftViews.set(viewId, { ...draft, sections: [...draft.sections, stored] });
    emit();
    return stored;
  }

  const custom = customViews.find((v) => v.id === viewId);
  if (custom) {
    persistCustomViews(customViews.map((v) => (v.id === viewId ? { ...v, sections: [...v.sections, stored] } : v)));
    return stored;
  }
  addedSections = { ...addedSections, [viewId]: [...(addedSections[viewId] ?? NO_SECTIONS), stored] };
  writePref(ADDED_SECTIONS_STORAGE_KEY, Object.keys(addedSections).length > 0 ? JSON.stringify(addedSections) : null);
  emit();
  return stored;
}

/**
 * Updates one user-owned section in place (a custom view's section in `acc.views.v1`, or a section added to a default
 * or pinned view in `acc.views.added.v1`), keeping its `id` fixed. Used by `CustomSectionDialog` when editing a custom
 * section's name, data sources, and modules. Returns the stored section, or `null` when no user-owned section matches.
 */
export function updateViewSection(
  viewId: string,
  sectionId: string,
  next: ViewSectionSpec,
): ViewSectionSpec | null {
  const normalizedTitle = 'title' in next && typeof next.title === 'string' ? cleanSectionTitle(next.title) : undefined;
  const updated = (
    normalizedTitle !== undefined && 'title' in next
      ? { ...next, id: sectionId, title: normalizedTitle || next.title }
      : { ...next, id: sectionId }
  ) as ViewSectionSpec;

  const draft = draftViews.get(viewId);
  if (draft) {
    if (!draft.sections.some((s) => s.id === sectionId)) return null;
    draftViews.set(viewId, {
      ...draft,
      sections: draft.sections.map((s) => (s.id === sectionId ? updated : s)),
    });
    emit();
    return updated;
  }

  const custom = customViews.find((v) => v.id === viewId);
  if (custom) {
    if (!custom.sections.some((s) => s.id === sectionId)) return null;
    persistCustomViews(
      customViews.map((v) =>
        v.id === viewId
          ? { ...v, sections: v.sections.map((s) => (s.id === sectionId ? updated : s)) }
          : v,
      ),
    );
    return updated;
  }

  const added = addedSections[viewId] ?? NO_SECTIONS;
  const addedAt = added.findIndex((s) => s.id === sectionId);
  if (addedAt < 0) return null;
  persistAddedSections({
    ...addedSections,
    [viewId]: added.map((s, i) => (i === addedAt ? updated : s)),
  });
  return updated;
}

/**
 * Whether a person may delete a section: a view keeps at least one shown section, so the
 * view's only shown section cannot go. `shownIds` is the view's shown sections (its order without the hidden ones); a
 * section that is not shown cannot be deleted either.
 */
export function canDeleteViewSection(shownIds: readonly string[], sectionId: string): boolean {
  return shownIds.length > 1 && shownIds.includes(sectionId);
}

/** Puts `id` back into `order` after its nearest predecessor in `before` that `order` still holds (else first). */
function reinsertAfterPredecessor(order: readonly string[], before: readonly string[], id: string): string[] {
  const rest = order.filter((o) => o !== id);
  const at = before.indexOf(id);
  for (let i = at - 1; i >= 0; i--) {
    const j = rest.indexOf(before[i]);
    if (j >= 0) return [...rest.slice(0, j + 1), id, ...rest.slice(j + 1)];
  }
  return [id, ...rest];
}

/** Stores `addedSections` and tells the subscribers. */
function persistAddedSections(next: Readonly<Record<string, readonly ViewSectionSpec[]>>): void {
  addedSections = next;
  writePref(ADDED_SECTIONS_STORAGE_KEY, Object.keys(next).length > 0 ? JSON.stringify(next) : null);
  emit();
}

/** The added sections without the view's one at `index`; a view left with none drops its entry. */
function withoutAddedAt(viewId: string, index: number): Readonly<Record<string, readonly ViewSectionSpec[]>> {
  const list = (addedSections[viewId] ?? NO_SECTIONS).filter((_, i) => i !== index);
  if (list.length > 0) return { ...addedSections, [viewId]: list };
  const { [viewId]: _gone, ...rest } = addedSections;
  return rest;
}

/** `list` with `item` put back at `index` (or at its end, when the list got shorter since). */
function insertAt<T>(list: readonly T[], index: number, item: T): T[] {
  return [...list.slice(0, index), item, ...list.slice(index)];
}

/**
 * Deletes one section from a view, and
 * returns the function that undoes it, or `null` when `sectionId` names no section of the view, or names a default
 * section the view already hides (nothing changes then).
 *
 * - A section the person added is removed from storage: from `acc.views.added.v1` on a default or pinned view, from the
 *   view's own spec on a custom view.
 * - A section of a default view's or a pinned view's own spec is hidden (`setViewHidden`): its spec is code, not the
 *   person's to change. The Edit dialog's check shows it again.
 *
 * The section's own stores (picks, custom modules, columns, fold) stay, so the undo is exact: it puts the section back
 * in the same place (its spec index and its place in the view's order) with the same state. A section that is gone for
 * good forgets them through `forgetDeletedViewSection` once its undo can no longer run. Calling the undo a second time,
 * or after a section with the same id took the place, does nothing.
 *
 * `base` is the spec's sections for a view the store does not hold (a pinned extension's tab), as in `getViewSections`.
 */
export function deleteViewSection(
  viewId: string,
  sectionId: string,
  base?: readonly ViewSectionSpec[],
): (() => void) | null {
  const sections = getViewSections(viewId, base);
  if (!sections.some((s) => s.id === sectionId)) return null;
  const idsBefore = sections.map((s) => s.id);
  const orderBefore = getViewOrder(viewId, idsBefore);
  let undone = false;
  /** Puts a removed section's id back in its place in the view's order, after its spec came back. */
  const restoreOrder = () => {
    const ids = getViewSections(viewId, base).map((s) => s.id);
    setViewOrder(viewId, reinsertAfterPredecessor(getViewOrder(viewId, ids), orderBefore, sectionId), ids);
  };
  const taken = () => getViewSections(viewId, base).some((s) => s.id === sectionId);

  const draft = draftViews.get(viewId);
  if (draft) {
    const index = draft.sections.findIndex((s) => s.id === sectionId);
    const section = draft.sections[index];
    draftViews.set(viewId, { ...draft, sections: draft.sections.filter((s) => s.id !== sectionId) });
    markUndoable(viewId, section, true);
    emit();
    return () => {
      if (undone || taken()) return;
      undone = true;
      markUndoable(viewId, sectionId, false);
      const now = draftViews.get(viewId);
      if (!now) return;
      draftViews.set(viewId, { ...now, sections: insertAt(now.sections, index, section) });
      restoreOrder();
      emit();
    };
  }

  const custom = customViews.find((v) => v.id === viewId);
  if (custom) {
    const index = custom.sections.findIndex((s) => s.id === sectionId);
    const section = custom.sections[index];
    persistCustomViews(customViews.map((v) => (v.id === viewId ? { ...v, sections: v.sections.filter((s) => s.id !== sectionId) } : v)));
    markUndoable(viewId, section, true);
    return () => {
      if (undone || taken()) return;
      undone = true;
      markUndoable(viewId, sectionId, false);
      const now = customViews.find((v) => v.id === viewId);
      if (!now) return;
      persistCustomViews(customViews.map((v) => (v.id === viewId ? { ...v, sections: insertAt(v.sections, index, section) } : v)));
      restoreOrder();
    };
  }

  const added = addedSections[viewId] ?? NO_SECTIONS;
  const addedIndex = added.findIndex((s) => s.id === sectionId);
  if (addedIndex >= 0) {
    const section = added[addedIndex];
    persistAddedSections(withoutAddedAt(viewId, addedIndex));
    markUndoable(viewId, section, true);
    return () => {
      if (undone || taken()) return;
      undone = true;
      markUndoable(viewId, sectionId, false);
      persistAddedSections({ ...addedSections, [viewId]: insertAt(addedSections[viewId] ?? NO_SECTIONS, addedIndex, section) });
      restoreOrder();
    };
  }

  // A section of the spec itself (a default tab's or a pinned extension's): hidden, never removed.
  if (getViewHidden(viewId).has(sectionId)) return null;
  setViewHidden(viewId, sectionId, true);
  return () => {
    if (undone) return;
    undone = true;
    setViewHidden(viewId, sectionId, false);
  };
}

/**
 * Forgets what a deleted section stored, once its undo can no longer run (the toast left without Undo): its scoped
 * picks, custom modules, chart places and columns (`--<view id>--<section id>` keys, `sectionScope.ts`) and its id in the
 * view's fold and hidden sets, so a later section that takes the same id starts clean. Does nothing while the view still
 * holds a section of that id (the undo ran, a new section took the id, or the section was a spec section, only hidden).
 */
export function forgetDeletedViewSection(viewId: string, sectionId: string, base?: readonly ViewSectionSpec[]): void {
  // Its name stops counting as used: a copy's default name and the add control's free names are read again.
  if (markUndoable(viewId, sectionId, false)) emit();
  if (getViewSections(viewId, base).some((s) => s.id === sectionId)) {
    // A spec section the delete hid keeps its stores, but not the name the person gave it:
    // the delete is final now, so showing it again (the view's Edit dialog) shows its default name.
    if (getViewHidden(viewId).has(sectionId)) forgetSectionTitle(viewId, sectionId);
    return;
  }
  forgetSectionState(viewId, sectionId);
}

/** Forgets the name the person gave a default or pinned view's own section (`acc.views.titles.v1`), if any. */
function forgetSectionTitle(viewId: string, sectionId: string): void {
  const next = withoutSectionTitle(viewId, sectionId);
  if (next) persistSectionTitles(next);
}

/** Forgets one section's scoped keys (`--<view id>--<section id>`) and its id in the view's fold and hidden sets. */
function forgetSectionState(viewId: string, sectionId: string): void {
  const suffix = `--${viewId}--${sectionId}`;
  for (const key of storedKeys('local')) {
    if (key.startsWith('acc.') && (key.endsWith(suffix) || key.includes(`${suffix}.`))) writeStored(key, null);
  }
  setViewFolded(viewId, sectionId, false);
  setViewHidden(viewId, sectionId, false);
  forgetSectionTitle(viewId, sectionId);
}

/**
 * Once at store load: forgets what deleted sections left behind when their toast never closed (a reload while it
 * showed), so no later section that takes the id starts with them (code review M1). For each default and custom view
 * (a pinned extension's spec is derived elsewhere, so its views are left alone): every scoped key and every fold or
 * hidden id, and every name (`acc.views.titles.v1`), that names a section the view no longer holds. A hidden default
 * section is still held, so it keeps its stores and its name.
 */
export function sweepOrphanedSectionState(): void {
  for (const view of getAllViews()) {
    if (isPinnedViewId(view.id)) continue;
    const held = new Set(getViewSections(view.id).map((s) => s.id));
    const marker = `--${view.id}--`;
    const orphans = new Set<string>();
    for (const key of storedKeys('local')) {
      if (!key.startsWith('acc.')) continue;
      const at = key.indexOf(marker);
      if (at < 0) continue;
      const rest = key.slice(at + marker.length);
      // The section id ends the key, or a `.` part follows it; a known id wins over a shorter reading of the key.
      const sectionId = held.has(rest) ? rest : rest.split('.')[0];
      if (sectionId && !held.has(sectionId) && !held.has(rest)) orphans.add(sectionId);
    }
    for (const id of [...getViewFolded(view.id), ...getViewHidden(view.id)]) if (!held.has(id)) orphans.add(id);
    for (const id of Object.keys(sectionTitles[view.id] ?? {})) if (!held.has(id)) orphans.add(id);
    for (const id of orphans) forgetSectionState(view.id, id);
  }
}

export function resetCustomViews(): void {
  customViews = [];
  draftViews.clear();
  addedSections = {};
  sectionTitles = {};
  undoableDeletes.clear();
  writePref(ADDED_SECTIONS_STORAGE_KEY, null);
  writePref(SECTION_TITLES_STORAGE_KEY, null);
  writePref(VIEWS_STORAGE_KEY, null);
  emit();
}

function getVersion(): number {
  return snapshotVersion;
}

/**
 * The views list as one array that stays the same while no view changed: a section added to a default view (stored
 * beside its spec, `addedSections`) bumps the store's version but changes no view, so a host of the whole list (the
 * Home tabs, `UnifiedHome`) does not render the page again for it (else an add re-renders the top bar,
 * the hero search and every tab before its section can mount).
 */
let viewsSnapshot: readonly ViewSpec[] = [];
function getViewsSnapshot(): readonly ViewSpec[] {
  const next = getAllViews();
  if (next.length === viewsSnapshot.length && next.every((view, i) => view === viewsSnapshot[i])) return viewsSnapshot;
  viewsSnapshot = next;
  return next;
}

export function useViews(): readonly ViewSpec[] {
  return useSyncExternalStore(subscribeViews, getViewsSnapshot, getViewsSnapshot);
}

/** The views store's change count, live: a host that reads several views' sections (`getViewSections`) reads again on it. */
export const useViewsVersion = (): number => useSyncExternalStore(subscribeViews, getVersion, getVersion);

/** `getViewSections` as a hook: re-renders when a view's spec, its added sections or its sections' names change. */
export function useViewSections(viewId: string, base?: readonly ViewSectionSpec[]): readonly ViewSectionSpec[] {
  const version = useSyncExternalStore(subscribeViews, getVersion, getVersion);
  return useMemo(() => {
    void version;
    return getViewSections(viewId, base);
  }, [version, viewId, base]);
}

// The store's load: what a deleted section left behind goes once, before any view reads it.
if (typeof window !== 'undefined') sweepOrphanedSectionState();

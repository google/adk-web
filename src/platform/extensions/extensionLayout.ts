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
 * The installed extensions' order and pins: one
 * stored record, keyed by each extension's canonical id (`MarketEntry.id`, the catalog's first name, so the hub's
 * `substrate` and the catalog's `ax-substrate` are one key). The drawer's Installed section, Home's pinned tabs and the
 * agent panel's extension rows all read it, so the three always agree.
 *
 * - `order`: the ids the person dragged into place. Installed extensions in it come first, in its order; the others
 *   follow A to Z by name, so a new install lands at the end until it is moved.
 * - `pinned`: the ids pinned as Home tabs, each its own tab after Builder, Manager and the custom views,
 *   as many as the person likes (there is no limit on how many can be
 *   pinned). Empty by default. The tabs follow `order`, never the order they were pinned. A pin of an extension that is
 *   no longer installed has no tab, and the next pin change drops it.
 */
import { createStoredState } from '../storage/index.ts';

const ACC_EXTENSION_LAYOUT_KEY = 'acc.extensions.layout';

export interface ExtensionLayout {
  order: readonly string[];
  pinned: readonly string[];
  /** Extensions that declared a Home entry (`acc.entries`) and were explicitly unpinned by the person. */
  unpinned: readonly string[];
}

const EMPTY: ExtensionLayout = Object.freeze({
  order: Object.freeze([]),
  pinned: Object.freeze([]),
  unpinned: Object.freeze([]),
});

const idList = (v: unknown): string[] =>
  Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && x.length > 0))] : [];

function parseLayout(raw: string): ExtensionLayout {
  const parsed: unknown = JSON.parse(raw);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return EMPTY;
  const rec = parsed as Record<string, unknown>;
  return { order: idList(rec.order), pinned: idList(rec.pinned), unpinned: idList(rec.unpinned) };
}

const serializeLayout = (next: ExtensionLayout): string | null => {
  if (next.order.length === 0 && next.pinned.length === 0 && next.unpinned.length === 0) return null;
  const out: Record<string, readonly string[]> = { order: next.order, pinned: next.pinned };
  if (next.unpinned.length > 0) out.unpinned = next.unpinned;
  return JSON.stringify(out);
};

const layoutStore = createStoredState<ExtensionLayout>({
  key: ACC_EXTENSION_LAYOUT_KEY,
  defaultValue: EMPTY,
  parse: parseLayout,
  serialize: serializeLayout,
});

export const useExtensionLayout = (): ExtensionLayout => layoutStore.useValue();
export const getExtensionLayout = (): ExtensionLayout => layoutStore.get();
export const resetExtensionLayoutForTests = (): void => layoutStore.reset();
/** Calls `listener` on every change of the layout (a pin, an unpin, an order), from any path. Returns its unsubscribe. */
export const subscribeExtensionLayout = (listener: () => void): (() => void) => layoutStore.subscribe(listener);

/**
 * `items` in the person's order: those named in `layout.order` first, in its order, then the rest A to Z by name.
 * Pure, so every consumer orders the same list the same way.
 */
export function orderExtensions<T>(
  items: readonly T[],
  layout: Pick<ExtensionLayout, 'order'>,
  idOf: (item: T) => string,
  nameOf: (item: T) => string,
): T[] {
  const rank = new Map(layout.order.map((id, i) => [id, i] as const));
  const placed = items.filter((i) => rank.has(idOf(i))).sort((a, b) => (rank.get(idOf(a)) ?? 0) - (rank.get(idOf(b)) ?? 0));
  const rest = items.filter((i) => !rank.has(idOf(i))).sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
  return [...placed, ...rest];
}

/** Whether `id` is pinned as a Home tab (explicitly pinned, or default-pinned via `acc.entries` and not unpinned). */
export function isExtensionPinned(
  id: string,
  layout: Pick<ExtensionLayout, 'pinned'> & Partial<Pick<ExtensionLayout, 'unpinned'>>,
  defaultPinned?: ReadonlySet<string>,
): boolean {
  const unpinned = layout.unpinned ?? [];
  if (unpinned.includes(id)) return false;
  return layout.pinned.includes(id) || Boolean(defaultPinned?.has(id));
}

/** The pinned ones among `ordered` (already in the person's order): Home's pinned tabs, every one of them. */
export function pinnedExtensions<T>(
  ordered: readonly T[],
  layout: Pick<ExtensionLayout, 'pinned'> & Partial<Pick<ExtensionLayout, 'unpinned'>>,
  idOf: (item: T) => string,
  defaultPinned?: ReadonlySet<string>,
): T[] {
  return ordered.filter((i) => isExtensionPinned(idOf(i), layout, defaultPinned));
}

/** Saves the order the person dropped: the installed ids, first to last. Ids already stored for others keep their place. */
export function setExtensionOrder(ids: readonly string[]): void {
  layoutStore.set((current) => {
    const kept = current.order.filter((id) => !ids.includes(id));
    return { ...current, order: [...ids, ...kept] };
  });
}

export type PinResult = 'pinned' | 'unpinned';

/**
 * Pins `id` to Home, or takes it off (`pinned`). `installed` is every installed id: pins of extensions that are gone are
 * dropped on the way. Default-pinned extensions (`acc.entries`) record an explicit unpin in `unpinned` so it persists.
 */
export function setExtensionPinned(
  id: string,
  pinned: boolean,
  installed: readonly string[],
  defaultPinned?: ReadonlySet<string>,
): void {
  layoutStore.set((current) => {
    const livePinned = current.pinned.filter((p) => installed.includes(p) && p !== id);
    const liveUnpinned = current.unpinned.filter((p) => installed.includes(p) && p !== id);
    if (pinned) {
      return { ...current, pinned: [...livePinned, id], unpinned: liveUnpinned };
    }
    const nextUnpinned = defaultPinned?.has(id) ? [...liveUnpinned, id] : liveUnpinned;
    return { ...current, pinned: livePinned, unpinned: nextUnpinned };
  });
}

/** Unpins `id` from Home without pruning unrelated entries (used by the tab's own menu). */
export function unpinExtension(id: string, defaultPinned?: ReadonlySet<string>): void {
  layoutStore.set((current) => {
    const nextPinned = current.pinned.filter((p) => p !== id);
    const wasExplicit = current.pinned.includes(id);
    const shouldMarkUnpinned = defaultPinned ? defaultPinned.has(id) : !wasExplicit;
    const nextUnpinned =
      shouldMarkUnpinned && !current.unpinned.includes(id) ? [...current.unpinned, id] : current.unpinned;
    return { ...current, pinned: nextPinned, unpinned: nextUnpinned };
  });
}

/** Pins `id` to Home when it is not, else unpins it; says which it did. */
export function toggleExtensionPin(
  id: string,
  installed: readonly string[],
  defaultPinned?: ReadonlySet<string>,
): PinResult {
  const pinned = !isExtensionPinned(id, layoutStore.get(), defaultPinned);
  setExtensionPinned(id, pinned, installed, defaultPinned);
  return pinned ? 'pinned' : 'unpinned';
}

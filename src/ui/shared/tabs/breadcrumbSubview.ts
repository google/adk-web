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
 * The hand-off between a page's sub-view and the top bar's breadcrumb, the one way up. A back link
 * beside the breadcrumb would be redundant, so a page draws no back link: `AdkPage` hands its sub-view here, its title ends the trail
 * (`Home / support_agent / Evaluations / checkout_faq`), and the trail's parent crumb and Back take the page's own way
 * back, so the list keeps whatever state it kept.
 *
 * A tiny external store, read with `useSyncExternalStore`, so the two sides (the bar's breadcrumb and the route's page)
 * stay apart in the tree. It lives in the module's hot data, so a dev-server update never splits it between two copies
 * of this module (one copy read by the bar, another written by the page).
 */
import { useLayoutEffect, useRef, useSyncExternalStore } from 'react';

/** The top bar's Back: a page hands it focus when a sub-view opens (Back is the one way up). */
export const ACC_BREADCRUMB_BACK_ID = 'acc-breadcrumb-back';

/** An intermediate in-page parent step before the active sub-view (e.g. an experiment folder or run above a case). */
export interface BreadcrumbSubviewParent {
  label: string;
  onBack: () => void;
}

/**
 * What a page's sub-view hands the breadcrumb: its title, optional intermediate parents, and its way back. Back names the
 * crumb it goes to, so a sub-view gives no back label of its own.
 */
export interface BreadcrumbSubview {
  label: string;
  parents?: readonly BreadcrumbSubviewParent[];
  onBack: () => void;
}

interface SubviewStore {
  entries: { view: BreadcrumbSubview }[];
  current: BreadcrumbSubview | null;
  listeners: Set<() => void>;
}

const hot = import.meta.hot?.data as { store?: SubviewStore } | undefined;
const store: SubviewStore = hot?.store ?? { entries: [], current: null, listeners: new Set() };
if (hot) hot.store = store;

const emit = () => {
  store.current = store.entries.length ? store.entries[store.entries.length - 1].view : null;
  store.listeners.forEach((listener) => listener());
};

const subscribe = (listener: () => void) => {
  store.listeners.add(listener);
  return () => {
    store.listeners.delete(listener);
  };
};

/**
 * A page registers its sub-view (`null` when it shows its list). The way back is read when pressed, so the registration
 * only changes with the title; the newest page's sub-view wins while two are mounted.
 */
export function useBreadcrumbSubview(view: BreadcrumbSubview | null): void {
  const latest = useRef(view);
  useLayoutEffect(() => {
    latest.current = view;
  });
  const label = view ? view.label : null;
  const parentsKey = view?.parents?.map((p) => p.label).join('\0') ?? '';
  useLayoutEffect(() => {
    if (label == null) return;
    const parents = (latest.current?.parents ?? []).map((p, idx) => ({
      label: p.label,
      onBack: () => latest.current?.parents?.[idx]?.onBack(),
    }));
    const entry = {
      view: {
        label,
        ...(parents.length ? { parents } : {}),
        onBack: () => latest.current?.onBack(),
      },
    };
    store.entries = [...store.entries, entry];
    emit();
    return () => {
      store.entries = store.entries.filter((e) => e !== entry);
      emit();
    };
  }, [label, parentsKey]);
}

/** The sub-view on screen, if a page registered one. */
export function useBreadcrumbSubviewOf(): BreadcrumbSubview | null {
  return useSyncExternalStore(
    subscribe,
    () => store.current,
    () => null,
  );
}

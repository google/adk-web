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
 * The name an extension's details page shows, handed to the top bar's breadcrumb: the trail's
 * leaf reads the page's own title ("Substrate", the hub's label), never a second guess from the address. The same tiny
 * external store as `ui/shared/tabs/breadcrumbSubview.ts`: the page writes it in a layout effect and the bar reads it
 * with `useSyncExternalStore`, so the bar needs none of the catalog's reads on every page. It lives in the module's hot
 * data, so a dev-server update never splits it between two copies of this module.
 */
import { useLayoutEffect, useSyncExternalStore } from 'react';
import { ROUTES } from '../../routes.ts';

interface NameStore {
  names: Map<string, string>;
  listeners: Set<() => void>;
}

const hot = import.meta.hot?.data as { extensionPageNames?: NameStore } | undefined;
const store: NameStore = hot?.extensionPageNames ?? { names: new Map(), listeners: new Set() };
if (hot) hot.extensionPageNames = store;

const emit = () => store.listeners.forEach((listener) => listener());

const subscribe = (listener: () => void) => {
  store.listeners.add(listener);
  return () => {
    store.listeners.delete(listener);
  };
};

/** The extension id an address shows the details or entry page of (`/extensions/<id>` or `/entry/<id>/...`), or null. */
export function extensionIdOfPath(path: string): string | null {
  for (const base of [ROUTES.DEV_TOOLS_ADK_EXTENSIONS, ROUTES.DEV_TOOLS_ADK_ENTRY]) {
    const prefix = `${base}/`;
    if (path.startsWith(prefix)) {
      const id = decodeURIComponent(path.slice(prefix.length).split('/')[0] ?? '');
      return id || null;
    }
  }
  return null;
}

/** The details or entry page names itself while it shows (`id`: the extension's canonical id, the one in its address). */
export function useNameExtensionPage(id: string, name: string): void {
  useLayoutEffect(() => {
    if (!id || !name) return;
    store.names.set(id, name);
    emit();
    return () => {
      if (store.names.get(id) !== name) return;
      store.names.delete(id);
      emit();
    };
  }, [id, name]);
}

/** The breadcrumb's read: the name the details page at `/extensions/<id>` shows, or null until it shows one. */
export function useExtensionPageNameOf(id: string | null): string | null {
  return useSyncExternalStore(
    subscribe,
    () => (id ? (store.names.get(id) ?? null) : null),
    () => null,
  );
}

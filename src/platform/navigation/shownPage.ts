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
 * The page on screen: the location of the page `AdkRoutes` presents. It trails the URL by the outgoing page's
 * fade (`ADK_VIEW_EXIT`, 150ms): a click changes the URL at once, but the old page keeps showing until it has
 * faded out, and only then does the new one mount.
 */
import { useSyncExternalStore } from 'react';

export interface ShownPage {
  pathname: string;
  search: string;
}

let shown: ShownPage | null = null;
const listeners = new Set<() => void>();

/** Called by `AdkRoutes` only: on its first page, on a query change inside the page, and when a page has faded out. */
export const setAccShownPage = (next: ShownPage | null) => {
  if (next === shown || (next && shown && next.pathname === shown.pathname && next.search === shown.search)) return;
  shown = next && { pathname: next.pathname, search: next.search };
  listeners.forEach((l) => l());
};
export const getAccShownPage = () => shown;

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

/** The page on screen, or null before `AdkRoutes` has presented one (then the URL's page is on screen). */
export const useShownPage = () => useSyncExternalStore(subscribe, () => shown, () => null);

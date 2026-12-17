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

import { useEffect, useState } from 'react';

/**
 * Clicking the nav rail item for the page you're already on does nothing by
 * default (it navigates to the same route). Pages wrapped in
 * `RemountOnNavReselect` listen for this event and start over: `RemountOnNavReselect` mounts the page
 * afresh, a clean session with every default.
 */
const NAV_RAIL_RESELECT_EVENT = 'nav-rail:reselect';

/** Fired by the rail with the reselected route in `detail.route`. */
export const announceNavReselect = (route: string) =>
  window.dispatchEvent(new CustomEvent(NAV_RAIL_RESELECT_EVENT, { detail: { route } }));

/** Subscribe to reselects of `route`; returns the unsubscribe. */
function onNavReselect(route: string, handler: () => void) {
  const listener = (e: Event) => {
    if ((e as CustomEvent<{ route: string }>).detail?.route === route) handler();
  };
  window.addEventListener(NAV_RAIL_RESELECT_EVENT, listener);
  return () => window.removeEventListener(NAV_RAIL_RESELECT_EVENT, listener);
}

/** How many times `route` has been reselected: a key that remounts its page each time. */
export function useNavReselectCount(route: string) {
  const [count, setCount] = useState(0);
  useEffect(() => onNavReselect(route, () => setCount((c) => c + 1)), [route]);
  return count;
}

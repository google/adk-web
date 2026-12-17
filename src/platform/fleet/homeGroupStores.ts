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
 * The Fleet overview tab's section layout, kept for callers that predate per-view layouts: thin
 * wrappers over `viewLayoutStore` on view `fleet`. Every view's layout lives in
 * `platform/views/viewLayoutStore.ts`. DOM ids stay
 * `acc-home-group-<id>` on every view.
 */
import { FLEET_VIEW_ID as FLEET } from '../views/builtinViews.ts';
import {
  clearViewLayout,
  getViewFolded,
  getViewHidden,
  getViewOrder,
  homeGroupOrderOf,
  setViewFolded,
  setViewHidden,
  setViewOrder,
} from '../views/viewLayoutStore.ts';

export { homeGroupOrderOf };

export type HomeGroupId = string;

export const homeGroupId = (id: HomeGroupId) => `acc-home-group-${id}`;
export const homeGroupTitleId = (id: HomeGroupId) => `${homeGroupId(id)}-title`;
export const homeGroupBodyId = (id: HomeGroupId) => `${homeGroupId(id)}-body`;

export const getHomeGroupOrder = (ids: readonly HomeGroupId[]): HomeGroupId[] => getViewOrder(FLEET, ids);
export const setHomeGroupOrder = (order: readonly string[], ids: readonly HomeGroupId[]) => setViewOrder(FLEET, order, ids);
export const getHomeGroupFolded = (): ReadonlySet<HomeGroupId> => getViewFolded(FLEET);
export const setHomeGroupFolded = (id: HomeGroupId, folded: boolean) => setViewFolded(FLEET, id, folded);
export const getHomeGroupHidden = (): ReadonlySet<HomeGroupId> => getViewHidden(FLEET);
export const setHomeGroupHidden = (id: HomeGroupId, hidden: boolean) => setViewHidden(FLEET, id, hidden);
export const resetHomeGroupStores = () => clearViewLayout(FLEET);

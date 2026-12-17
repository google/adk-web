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
 * Pinned extension tabs: a pinned extension is its own Home tab at the same level as All agents, Fleet overview
 * and custom views, rendering the extension's details view content directly (`ExtensionDetailsView` over
 * `ExtensionDetailsContent`). There is no separate homepage summary module.
 *
 * - `usePinnedViews`: one derived, never stored `ViewSpec` per pin (`acc.extensions.layout`), in the person's extension
 *   order: id `ext-<canonical id>` (`pinnedViewId`), the extension's name, category `extension`,
 *   canonical `extensionId`, and `sections: []`. `useViewTabs` appends them after the custom views, and `ViewCanvas`
 *   renders `ExtensionDetailsView` directly for `category === 'extension'`. An unpinned or uninstalled extension has no
 *   view, so its address opens All agents.
 * - `usePinAsTab`: the pin on the drawer's card and on the extension's page. A pin always lands (no limit) and its toast names the tab, with Open tab (`/?view=ext-<id>`). An unpin raises nothing: the pin and the
 *   tab strip show it.
 */
import { useCallback, useMemo } from 'react';
import { ROUTES } from '../../../routes.ts';
import { useAppNavigate } from '../../../platform/core/state.ts';
import { toggleExtensionPin } from '../../../platform/extensions/extensionLayout.ts';
import { useHubExtensionRows } from '../../../platform/extensions/commandRuns.ts';
import type { MarketEntry } from '../../../platform/extensions/marketplace.ts';
import { DEFAULT_VIEW_SCOPE, pinnedViewId, type ViewSpec } from '../../../platform/views/index.ts';
import { toast } from '../../../sdk/patterns/toast/toastStore.ts';
import { useExtensionCatalog } from '../catalog/useExtensionCatalog.ts';
import { ACC_EXT_PINNED_TAB_OPEN, accExtPinnedTabToast } from '../../../copy.ts';

type Pinnable = Pick<MarketEntry, 'id' | 'name'>;

/** A pinned extension's Home view: derived from the pin, pointing straight to the extension's details content. */
export function pinnedViewOf(entry: Pinnable): ViewSpec {
  return {
    id: pinnedViewId(entry.id),
    name: entry.name,
    description: '',
    category: 'extension',
    extensionId: entry.id,
    scope: DEFAULT_VIEW_SCOPE,
    sections: [],
  };
}

/** The pinned extensions' views, in the person's extension order. */
export function usePinnedViews(): readonly ViewSpec[] {
  const { pinned } = useExtensionCatalog();
  // The catalog hands over new entries on every hub read; the views change only when a pin, its order or a name does.
  const key = pinned.map((e) => `${e.id}\u0000${e.name}`).join('\u0001');
  return useMemo(
    () => pinned.map(pinnedViewOf),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key],
  );
}

/**
 * Whether the pinned views may still grow: the hub's extension list (which decides what is installed, so which pins
 * count) has not answered yet. A `?view=ext-<id>` address waits while this is true, so a reload or a deep link on a
 * live hub never falls back to Builder before the pin resolves. An error settles it.
 */
export function usePinnedViewsPending(): boolean {
  return useHubExtensionRows().pending;
}

/** The drawer's and the details page's pin: toggles it, and a pin names its tab (`beforeOpen` runs before Open tab). */
export function usePinAsTab(): (
  entry: Pinnable,
  installedIds: readonly string[],
  beforeOpen?: () => void,
  defaultPinnedIds?: ReadonlySet<string>,
) => void {
  const navigate = useAppNavigate();
  return useCallback(
    (
      entry: Pinnable,
      installedIds: readonly string[],
      beforeOpen?: () => void,
      defaultPinnedIds?: ReadonlySet<string>,
    ) => {
      if (toggleExtensionPin(entry.id, installedIds, defaultPinnedIds) !== 'pinned') return;
      toast.show(accExtPinnedTabToast(entry.name), {
        action: {
          label: ACC_EXT_PINNED_TAB_OPEN,
          onClick: () => {
            beforeOpen?.();
            navigate(ROUTES.DEV_TOOLS_ADK_HOME, { app: '', view: pinnedViewId(entry.id) });
          },
        },
      });
    },
    [navigate],
  );
}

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
 * A view tab's overflow menu: the `MoreMenu` trigger right after its tab's text
 * (`SubTabs` `trailing` with `trailingAt="label"`, outside the tablist; `look="inline"`), opening under the tab, its
 * start edge on the tab's (the hover fill's edge), so the menu stays in the page column.
 * Edit comes first on customizable tabs (All agents, Fleet overview, custom views) and opens the view's section dialog
 * (`ViewSectionsDialog`). Environment follows: the view's
 * own environment, its current pick muted at the row's end, and a submenu of All environments and each environment the
 * fleet reports, with a check on the pick. A pick applies at once, to this view only, and opens no tab. The row shows
 * while the fleet reports two or more environments and the view has a section that can narrow. A custom tab then
 * carries Duplicate (the copy opens as its own tab) and Delete (`DeleteViewDialog`; the open tab goes back to All
 * agents), while renaming lives inline in Edit (`ViewSectionsDialog`). A pinned extension's tab renders the
 * extension's details view directly (no customizable sections), so its menu holds About
 * (opens `/extensions/<id>?tab=about` for listing, Settings and Remove) and Unpin (`push_pin`; an open tab goes back
 * to All agents). Every dialog opens in place over Home, keyed per opening.
 */
import React, { useState } from 'react';
import { ROUTES } from '../../routes.ts';
import { useAppNavigate } from '../../platform/core/state.ts';
import { envLabelOf } from '../../ui/shared/environment.ts';
import { MoreMenu, type MoreMenuItem } from '../../ui/shared/MoreMenu.tsx';
import { toast } from '../../sdk/patterns/toast/toastStore.ts';
import { unpinExtension } from '../../platform/extensions/extensionLayout.ts';
import {
  deleteCustomView,
  duplicateView,
  getViewHidden,
  getViewOrder,
  getViewSections,
  pinnedExtensionIdOf,
  setViewHiddenAll,
  setViewOrder,
  VIEW_ENV_ALL,
  getViewEnv,
  setViewEnv,
  useViewEnv,
  useViewEnvironments,
  useViewSections,
  viewReadsEnv,
  type ViewSpec,
} from '../../platform/views/index.ts';
import {
  ACC_PAGE_ABOUT_ITEM,
  ACC_VIEW_TAB_DELETE,
  ACC_VIEW_TAB_DUPLICATE,
  ACC_VIEW_TAB_EDIT,
  ACC_VIEW_TAB_ENV,
  ACC_VIEW_TAB_ENV_ALL,
  ACC_VIEW_TAB_ENV_ALL_VALUE,
  ACC_VIEW_TAB_UNPIN,
  accViewTabDuplicated,
  accViewTabMore,
} from '../../copy.ts';
import { ViewSectionsDialog } from './ViewSectionsDialog.tsx';
import { DeleteViewDialog } from './viewTabDialogs.tsx';
import { useSetViewEnv } from './useViewTabs.ts';

type TabDialog = 'edit' | 'delete';

/** Duplicates a custom view with its layout (order and hidden sections), so the copy looks as the view did. */
function duplicateWithLayout(view: ViewSpec): ViewSpec {
  const copy = duplicateView(view.id);
  const ids = getViewSections(view.id).map((s) => s.id);
  const copyIds = getViewSections(copy.id).map((s) => s.id);
  setViewOrder(copy.id, getViewOrder(view.id, ids), copyIds);
  setViewHiddenAll(copy.id, [...getViewHidden(view.id)]);
  setViewEnv(copy, getViewEnv(view));
  return copy;
}

export const ViewTabMenu: React.FC<{
  view: ViewSpec;
  /** Whether this tab is the open one (Delete then goes back to the first tab). */
  open: boolean;
  /** Opens a tab by view id (the strip's own navigation). */
  onOpenView: (viewId: string | null) => void;
  /** The DOM id of this menu's tab: the menu opens under it. */
  tabId: string;
}> = ({ view, open, onOpenView, tabId }) => {
  const navigate = useAppNavigate();
  const [dialog, setDialog] = useState<TabDialog | null>(null);
  // Each opening mounts its dialog fresh, so a draft starts from the view as it is now.
  const [seq, setSeq] = useState(0);
  const show = (next: TabDialog) => {
    setSeq((n) => n + 1);
    setDialog(next);
  };
  const close = () => setDialog(null);
  const custom = view.category === 'custom';
  const pinnedId = pinnedExtensionIdOf(view);
  const env = useViewEnv(view);
  const setEnv = useSetViewEnv();
  const environments = useViewEnvironments();
  const sections = useViewSections(view.id, pinnedId ? view.sections : undefined);
  // The old Env picker's condition: two or more environments, and a section-based view that can narrow (`viewReadsEnv`).
  const environment: MoreMenuItem[] =
    !pinnedId && environments.length > 1 && viewReadsEnv(sections)
      ? [
          {
            type: 'submenu',
            id: 'environment',
            label: ACC_VIEW_TAB_ENV,
            icon: 'layers',
            value: env === VIEW_ENV_ALL ? ACC_VIEW_TAB_ENV_ALL_VALUE : envLabelOf(env),
            items: [
              {
                type: 'radio',
                id: 'environment-all',
                label: ACC_VIEW_TAB_ENV_ALL,
                checked: env === VIEW_ENV_ALL,
                onSelect: () => setEnv(view, VIEW_ENV_ALL, open),
              },
              // A view narrowed to an environment the fleet no longer reports keeps it listed, checked.
              ...[...environments, ...(env !== VIEW_ENV_ALL && !environments.includes(env) ? [env] : [])].map((key) => ({
                type: 'radio' as const,
                id: `environment-${key}`,
                label: envLabelOf(key),
                checked: env === key,
                onSelect: () => setEnv(view, key, open),
              })),
            ],
          },
        ]
      : [];
  // A pinned extension tab renders the extension's details view directly (no customizable sections): its menu holds
  // About (the extension's listing, Settings and Remove) and Unpin, never Edit sections.
  const items: MoreMenuItem[] = pinnedId
    ? [
        {
          id: 'about',
          label: ACC_PAGE_ABOUT_ITEM,
          icon: 'info',
          onSelect: () => navigate(`${ROUTES.DEV_TOOLS_ADK_EXTENSIONS}/${encodeURIComponent(pinnedId)}`, { app: '', view: '', tab: 'about' }),
        },
        {
          id: 'unpin',
          label: ACC_VIEW_TAB_UNPIN,
          icon: 'push_pin',
          onSelect: () => {
            // Its environment goes with the pin (`viewEnvironment.ts`).
            unpinExtension(pinnedId);
            if (open) onOpenView(null);
          },
        },
      ]
    : [
        { id: 'edit', label: ACC_VIEW_TAB_EDIT, icon: 'edit', onSelect: () => show('edit') },
        ...environment,
        ...(custom
          ? [
              {
                id: 'duplicate',
                label: ACC_VIEW_TAB_DUPLICATE,
                icon: 'content_copy',
                onSelect: () => {
                  const copy = duplicateWithLayout(view);
                  toast.show(accViewTabDuplicated(copy.name));
                  onOpenView(copy.id);
                },
              },
              { id: 'delete', label: ACC_VIEW_TAB_DELETE, icon: 'delete', onSelect: () => show('delete') },
            ]
          : []),
      ];
  return (
    <>
      <MoreMenu
        idPrefix={`acc-view-tab-${view.id}`}
        label={accViewTabMore(view.name)}
        align="start"
        look="inline"
        anchor={() => document.getElementById(tabId)}
        items={items}
      />
      {dialog === 'edit' && <ViewSectionsDialog key={seq} view={view} open onClose={close} />}
      {dialog === 'delete' && custom && (
        <DeleteViewDialog
          key={seq}
          view={view}
          open
          onClose={close}
          onDelete={() => {
            close();
            // The store forgets the view's layout and environment with it (`deleteCustomView`, `onViewDeleted`).
            deleteCustomView(view.id);
            if (open) onOpenView(null);
          }}
        />
      )}
    </>
  );
};

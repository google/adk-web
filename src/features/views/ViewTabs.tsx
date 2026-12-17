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
 * Home's view tabs: one strip under the hero search, drawn with
 * the tab owner `SubTabs` in its underline look: plain labels, the open
 * one marked by an ink underline. Builder, Manager, custom views, then pinned extensions (`useViewTabs`). Each tab
 * carries its overflow menu (`ViewTabMenu`, a sibling of the tab) right after its text: the open tab shows it at rest, the others on hover and
 * keyboard focus. An icon-only + after the last tab opens Create custom view (`/views/new`). The open tab is the URL:
 * bare `/` is Builder, any other tab `/?view=<id>`, with the view's own environment as `?env=`.
 *
 * A view narrowed to one environment says so on its tab, open or not: the environment's name after the label in muted
 * ink ("Manager · Production"), so a filter is never hidden and the strip keeps its
 * width on a tab change.
 *
 * The strip is one group (the tabs and the + after them) that Home centers on the search field's axis
 * (`features/home/UnifiedHome.tsx`): it adds no offset of its own, so its box is what is centered.
 */
import React, { useMemo } from 'react';
import { ROUTES } from '../../routes.ts';
import { useAppNavigate } from '../../platform/core/state.ts';
import { SubTabs, subTabId } from '../../platform/shared/SubTabs.tsx';
import { HeaderIconButton } from '../../ui/shared/HeaderIconButton.tsx';
import {
  VIEW_ENV_ALL,
  getViewById,
  getViewEnv,
  useViewEnvRecord,
  useViewsVersion,
  viewEnvIn,
  viewTakesEnv,
  type ViewSpec,
} from '../../platform/views/index.ts';
import { envLabelOf } from '../../ui/shared/environment.ts';
import { ACC_VIEW_TAB_NEW, ACC_VIEW_TABS_LABEL } from '../../copy.ts';
import { ViewTabMenu } from './ViewTabMenu.tsx';

export const VIEW_TABS_ID = 'acc-home-view-tabs';

export const ViewTabs: React.FC<{ tabs: readonly ViewSpec[]; current: ViewSpec | undefined }> = ({ tabs, current }) => {
  const navigate = useAppNavigate();
  const envs = useViewEnvRecord();
  const version = useViewsVersion();
  const items = useMemo(() => {
    void version;
    return tabs.map((v) => {
      const env = viewTakesEnv(v) ? viewEnvIn(envs, v) : VIEW_ENV_ALL;
      return { key: v.id, title: v.name, detail: env === VIEW_ENV_ALL ? undefined : envLabelOf(env), view: v };
    });
  }, [tabs, envs, version]);
  // `null` (or the first tab) opens bare `/`: Builder, the default tab (R2.1c). The address takes the next view's own
  // environment (`?env=`, none for all), never the last view's.
  const open = (viewId: string | null) => {
    // A view made a moment ago (Duplicate) is in the store before it is in this render's tabs.
    const target = (viewId ? (tabs.find((v) => v.id === viewId) ?? getViewById(viewId)) : undefined) ?? tabs[0];
    const env = target && viewTakesEnv(target) ? getViewEnv(target) : VIEW_ENV_ALL;
    navigate(ROUTES.DEV_TOOLS_ADK_HOME, {
      view: !viewId || viewId === tabs[0]?.id ? '' : viewId,
      app: '',
      scope: '',
      focus: '',
      tab: '',
      env: env === VIEW_ENV_ALL ? '' : env,
    });
  };
  return (
    <div data-view-tabs="" className="min-w-0">
      <SubTabs
        id={VIEW_TABS_ID}
        label={ACC_VIEW_TABS_LABEL}
        look="underline"
        tabs={items}
        current={items.find((t) => t.key === current?.id)}
        onOpen={(tab) => open(tab.key)}
        trailing={(tab) => (
          <ViewTabMenu view={tab.view} open={tab.key === current?.id} onOpenView={open} tabId={subTabId(VIEW_TABS_ID, tab)} />
        )}
        trailingAt="label"
        trailingAtRest={(tab) => tab.key === current?.id}
        end={
          <HeaderIconButton
            id={`${VIEW_TABS_ID}-new`}
            icon="add_2"
            label={ACC_VIEW_TAB_NEW}
            onClick={() => navigate(ROUTES.DEV_TOOLS_ADK_NEW_VIEW, { app: '', scope: '', view: '', tab: '', from: '' })}
          />
        }
      />
    </div>
  );
};

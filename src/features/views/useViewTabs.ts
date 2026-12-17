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
 * The Home view tabs, in their order: Builder, Manager, the person's custom views
 * in the order they were made, then the pinned extensions' views in pin order. Analytical built-ins are `/views/new`
 * templates, never tabs.
 */
import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { DEFAULT_TAB_VIEW_IDS, VIEW_ENV_ALL, setViewEnv, useViews, viewEnvKeyOf, type ViewSpec } from '../../platform/views/index.ts';
import { usePinnedViews } from '../extensions/index.ts';

export function useViewTabs(): readonly ViewSpec[] {
  const views = useViews();
  const pinned = usePinnedViews();
  return useMemo(() => {
    const defaults = DEFAULT_TAB_VIEW_IDS.flatMap((id) => views.filter((v) => v.id === id));
    const custom = views.filter((v) => v.category === 'custom');
    return [...defaults, ...custom, ...pinned];
  }, [views, pinned]);
}

/** The tab a Home address opens: `?view=<id>` when it names a tab, else Builder (R2.1c). */
export function viewTabOf(tabs: readonly ViewSpec[], viewParam: string | null): ViewSpec | undefined {
  return (viewParam ? tabs.find((v) => v.id === viewParam) : undefined) ?? tabs[0];
}

/** The address with the open view's environment in `?env=` (none for all environments). */
export function withViewEnvParam(params: URLSearchParams, env: string): URLSearchParams {
  const next = new URLSearchParams(params);
  const key = viewEnvKeyOf(env);
  if (key === VIEW_ENV_ALL) next.delete('env');
  else next.set('env', key);
  return next;
}

/**
 * Sets a view's environment: stored per view, and for the open view also written to
 * the address's `?env=` (replacing the entry), so a link carries it. A closed tab's pick leaves the address alone and
 * does not open the tab.
 */
export function useSetViewEnv(): (view: Pick<ViewSpec, 'id' | 'scope'>, env: string, open: boolean) => void {
  const [, setParams] = useSearchParams();
  return useCallback(
    (view, env, open) => {
      setViewEnv(view, env);
      if (open) setParams((prev) => withViewEnvParam(prev, env), { replace: true });
    },
    [setParams],
  );
}

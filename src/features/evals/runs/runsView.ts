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

// The contract between the Eval runs page and its view (the list of runs and the
// results and case pages it opens). The page owns one frame (`AdkPage`)
// so a query change swaps the content without replaying the page's entrance; the
// view is a hook that returns what goes in the frame's slots.
import type React from 'react';
import type { MoreMenuItem } from '../../../ui/shared/MoreMenu.tsx';
import type { BreadcrumbSubviewParent } from '../../../ui/shared/tabs/breadcrumbSubview.ts';
import type { useParams } from '../../../platform/core/state.ts';
import { pageKeyMetricsStore } from '../../../platform/shared/keyMetricsStore.ts';

export interface EvalRunsSlots {
  title: string;
  /** A sub-view's way back to the list: the top bar's trail and Back take it (`AdkPage` draws no back link). */
  back?: { onClick: () => void };
  /** Intermediate sub-view crumbs above `title` when nested inside an experiment or run. */
  subviewParents?: readonly BreadcrumbSubviewParent[];
  /** The header's icons, then its view controls, then its labeled actions (`AdkPage`'s order). */
  actions?: React.ReactNode;
  controls?: React.ReactNode;
  primary?: React.ReactNode;
  /** The view's own rows in the header's More. */
  more?: readonly MoreMenuItem[];
  body: React.ReactNode;
  /** What sits under the page's column on the wave band, full bleed (Compare's run columns). */
  band?: React.ReactNode;
  /** The case the page is open on, when it is a case page. */
  caseName?: string;
  /** The dataset id currently in scope on the page (for preselecting Run eval). */
  activeDataset?: string | null;
}

export interface EvalRunsContext {
  app: string;
  params: URLSearchParams;
  update: ReturnType<typeof useParams>['update'];
}

export const RUNS_ID = 'adk-eval-runs';
/** The Key metrics shared by the list's header and its settings (scoped per agent). */
const EVAL_RUNS_KPI_PAGE = 'eval-runs';
export const evalRunsKeyMetricsStore = (agent?: string) => pageKeyMetricsStore(EVAL_RUNS_KPI_PAGE, agent);

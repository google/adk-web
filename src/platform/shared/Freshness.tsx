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

import React from 'react';
import { HeaderIconButton } from '../../ui/shared/HeaderIconButton.tsx';
import { relativeTime } from '../core/format.ts';
import {
  ADK_PAGE_REFRESH,
  ADK_PAGE_REFRESH_TIP,
  ADK_PAGE_REFRESHING,
  ADK_PAGE_REFRESHING_TIP,
} from '../../copy.ts';

/** The refresh tooltip's words. It mounts when the tooltip opens, so the time is the hover's, not the page's last draw. */
const AdkFreshnessTip: React.FC<{ updatedAt: number; refreshing: boolean }> = ({ updatedAt, refreshing }) => {
  if (!updatedAt) return <>{refreshing ? ADK_PAGE_REFRESHING : ADK_PAGE_REFRESH}</>;
  return <>{(refreshing ? ADK_PAGE_REFRESHING_TIP : ADK_PAGE_REFRESH_TIP).replace('{time}', relativeTime(updatedAt).toLowerCase())}</>;
};

/**
 * The page's refresh button. Its tooltip says how fresh the data is ("Refresh (updated 2 minutes ago)"); no label sits
 * beside it.
 */
export const Freshness: React.FC<{
  id: string;
  updatedAt: number;
  refreshing: boolean;
  onRefresh: () => void;
  disableWhileRefreshing?: boolean;
}> = ({ id, updatedAt, refreshing, onRefresh, disableWhileRefreshing }) => (
  <HeaderIconButton
    id={`${id}-refresh`}
    icon="refresh"
    label={ADK_PAGE_REFRESH}
    tooltip={<AdkFreshnessTip updatedAt={updatedAt} refreshing={refreshing} />}
    // aria-disabled, not disabled: the button keeps focus while it reads.
    aria-disabled={disableWhileRefreshing && refreshing ? true : undefined}
    onClick={disableWhileRefreshing && refreshing ? undefined : onRefresh}
    className={refreshing ? '[&_span]:animate-spin' : undefined}
  />
);

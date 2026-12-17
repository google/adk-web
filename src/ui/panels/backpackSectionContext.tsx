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
 * Leaf module: the two Backpack contexts that menu rows read.
 *
 * `lum/menu` (MenuItem, MenuDivider, MenuHeader) needs only these contexts,
 * never the Backpack panels themselves. Keep this file free of imports beyond
 * React. The Backpack panels that once owned these contexts are deleted;
 * this module is the only owner.
 */
import React from 'react';

/* ---------- BackpackPanel search registry ---------- */

export interface SearchItemGroup {
  /** Stable id used to bucket items together (e.g. parent app id). */
  id: string;
  /** Display label rendered on the group header row. */
  label: string;
  /** Optional icon/logo rendered on the group header row. */
  leadingContent?: React.ReactNode;
  /** Optional click handler on the group header. Defaults to expand/collapse. */
  onHeaderClick?: (e: any) => void;
}

interface SearchItem {
  id: string;
  headline: string;
  supportingText?: string;
  onClick?: (e: any) => void;
  leadingContent?: React.ReactNode;
  className?: string;
  /**
   * When set, this item is grouped under a parent header in search results
   * (instead of appearing as a top-level flat row).
   */
  searchGroup?: SearchItemGroup;
}

export interface BackpackSearchContextProps {
  registerItem: (item: SearchItem) => void;
  unregisterItem: (id: string) => void;
}

export const BackpackSearchContext = React.createContext<BackpackSearchContextProps | null>(null);

/* ---------- BackpackPanelSection membership ---------- */

const BackpackPanelSectionContext = React.createContext<{
  inSection: boolean;
  isFullView: boolean;
  setIsFullView: (isFullView: boolean) => void;
}>({ inSection: false, isFullView: false, setIsFullView: () => {} });

export const useBackpackPanelSection = () => React.useContext(BackpackPanelSectionContext);

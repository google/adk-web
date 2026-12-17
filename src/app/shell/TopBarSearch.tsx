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
 * The top bar's Search box (`#acc-nav-search`) and its thin vertical divider:
 * sits directly to the right of the breadcrumb on non-Home / leaf pages as a compact 32px search box matching Home's
 * header search (`HomeBarSearch`) on desktop, and as a compact icon trigger on `<640px` phones.
 */
import React from 'react';
import { cn } from '../../lib/utils.ts';
import { TopBarInlineSearch } from '../../features/ask/index.ts';

export const ACC_NAV_SEARCH_ID = 'acc-nav-search';

export const TopBarSearchDivider: React.FC<{ className?: string }> = ({ className }) => (
  <span
    aria-hidden
    data-acc-search-divider=""
    className={cn('h-4 w-px shrink-0 bg-ui-on-surface-low', className)}
  />
);

export const TopBarSearchButton: React.FC = () => <TopBarInlineSearch id={ACC_NAV_SEARCH_ID} />;

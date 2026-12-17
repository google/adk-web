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
 * The compact Home search in the top bar: when the
 * hero search scrolls above the fold, the search shows in the bar beside the lockup; when the hero search is back in
 * view, it leaves. It fades in place like the lockup (no vertical or horizontal sliding), and shares the hero field's
 * query and dropdown (one state in `platform/ask/homeSearchStore.ts`).
 *
 * Mounted by `app/shell/BreadcrumbBand.tsx` right after `BarLockup` while the shell shows Home (`isHome`), so it also
 * marks the page as Home for ⌘K (`AskHost`: on Home, ⌘K focuses the visible field and never opens the lightbox).
 */
import React, { useEffect } from 'react';
import { cn } from '../../lib/utils.ts';
import { markHomeSearchPage, useHomeSearchAnchor } from '../../platform/ask/homeSearchStore.ts';
import { HomeSearchField } from './HomeAgentSearch.tsx';

export const ACC_BAR_SEARCH_ID = 'acc-bar-search';

export const HomeBarSearch: React.FC<{ home: boolean }> = ({ home }) => {
  useEffect(() => (home ? markHomeSearchPage() : undefined), [home]);
  const shown = useHomeSearchAnchor(home) === 'bar' && home;
  if (!home) return null;
  return (
    <div
      data-acc-bar-search=""
      data-acc-bar-search-shown={shown ? 'true' : 'false'}
      aria-hidden={shown ? undefined : true}
      inert={!shown || undefined}
      className={cn(
        // The 32px inline field: up to 360px beside the lockup, shrinking first on a phone's one-row bar.
        'ms-1 min-w-0 flex-1 basis-0 max-w-[360px] transition-opacity duration-short4 ease-standard motion-reduce:transition-none',
        shown ? 'opacity-100' : 'pointer-events-none select-none opacity-0',
      )}
    >
      <HomeSearchField id={ACC_BAR_SEARCH_ID} placement="bar" shown={shown} />
    </div>
  );
};

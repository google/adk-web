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

import React, { useLayoutEffect, useRef } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { StatusBadge } from '../../ui/foundation/StatusBadge.tsx';
import { MoreMenu, type MoreMenuItem } from '../../ui/shared/MoreMenu.tsx';
import { ADK_HEADER_SEARCH_MIN, ADK_HEADER_SEARCH_WIDTH } from './HeaderSearch.tsx';
import { ACC_EASE_GLIDE } from '../../ui/shared/motion.ts';
import { cn } from '../../lib/utils.ts';
import { ACC_ONB_PRODUCT } from '../../copy.ts';
import { ACC_HERO_GAP, HomeHero } from '../brand/HomeHero.tsx';
import { PageHeaderColumn, pageHeaderRowWraps } from '../../sdk/patterns/page-header/PageHeader.tsx';
import { InlineEditableTitle } from './InlineEditableTitle.tsx';

/** The header search fades in after the body commit mounts without moving beside controls. */
const HEADER_SEARCH_ARRIVE = { duration: 0.2, ease: ACC_EASE_GLIDE };

/** A control in the run after the header's search makes it paired, so it rests as its icon. */
const HEADER_CONTROL = 'button, a[href], input, select, [role="button"], [role="radio"], [role="tab"], [tabindex]:not([tabindex="-1"])';

export interface PageFrameHeaderProps {
  id: string;
  title: string;
  scopeLabel?: string;
  wrapTitle?: boolean | 'unclamped';
  hero?: boolean;
  tag?: string | readonly React.ReactNode[];
  lockup?: { media: React.ReactNode; byline: React.ReactNode };
  titleHidden?: boolean;
  onRenameTitle?: (nextTitle: string) => void;
  renameTitleLabel?: string;
  titleFocusable?: boolean;
  phoneTitleWraps?: boolean;
  actions?: React.ReactNode;
  controls?: React.ReactNode;
  environment?: React.ReactNode;
  primary?: React.ReactNode;
  morePrefix: string;
  moreItems: readonly MoreMenuItem[];
  searchShown: boolean;
  searchCompact: boolean;
  onSearchCompactChange: (compact: boolean) => void;
  onSearchOpenWidthChange: (width: number) => void;
  setSearchHost: (el: HTMLDivElement | null) => void;
  setIconsHost: (el: HTMLDivElement | null) => void;
  setControlsHost: (el: HTMLDivElement | null) => void;
  setEnvironmentHost: (el: HTMLDivElement | null) => void;
}

export const PageFrameHeader: React.FC<PageFrameHeaderProps> = ({
  id,
  title,
  scopeLabel,
  wrapTitle,
  hero,
  tag,
  lockup,
  titleHidden,
  onRenameTitle,
  renameTitleLabel,
  titleFocusable,
  phoneTitleWraps,
  actions,
  controls,
  environment,
  primary,
  morePrefix,
  moreItems,
  searchShown,
  searchCompact,
  onSearchCompactChange,
  onSearchOpenWidthChange,
  setSearchHost,
  setIconsHost,
  setControlsHost,
  setEnvironmentHost,
}) => {
  const reduceMotion = useReducedMotion();
  const headerRow = useRef<HTMLDivElement>(null);
  const headerTitle = useRef<HTMLHeadingElement>(null);
  const headerCluster = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const row = headerRow.current;
    if (!searchShown || !row || wrapTitle) return;
    const measure = () => {
      const clusterEl = headerCluster.current;
      const paired = !![...(clusterEl?.children ?? [])].some(
        (el) => el.getAttribute('data-adk-header-slot') !== 'search' && !!el.querySelector(HEADER_CONTROL),
      );
      // A row with no layout yet (or none at all, as in jsdom) can't measure: a lone field stays open at full width.
      if (!row.clientWidth) {
        onSearchOpenWidthChange(ADK_HEADER_SEARCH_WIDTH);
        return onSearchCompactChange(paired);
      }
      const h1 = headerTitle.current;
      // The rest of the cluster after the search: each filled spot and the cluster's 12px gap before it.
      const rest = [...(clusterEl?.children ?? [])]
        .filter((el) => el.getAttribute('data-adk-header-slot') !== 'search')
        .reduce((t, el) => t + ((el as HTMLElement).offsetWidth ? (el as HTMLElement).offsetWidth + 12 : 0), 0);
      // Below PAGE_HEADER_WRAP_WIDTH the cluster drops under the title when it doesn't fit beside it,
      // so it only needs its own row.
      const wraps = pageHeaderRowWraps(row.clientWidth);
      const most = row.clientWidth - (titleHidden || wraps || !h1 ? 0 : 16) - rest - 1;
      const room = most - (titleHidden || wraps || !h1 ? 0 : h1.scrollWidth);
      onSearchOpenWidthChange(Math.round(Math.max(36, Math.min(most, Math.max(ADK_HEADER_SEARCH_MIN, Math.min(ADK_HEADER_SEARCH_WIDTH, room))))));
      onSearchCompactChange(paired || room < ADK_HEADER_SEARCH_MIN);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(row);
    const mutations = new MutationObserver(measure);
    if (headerCluster.current) {
      observer.observe(headerCluster.current);
      mutations.observe(headerCluster.current, { childList: true, subtree: true });
    }
    return () => {
      observer.disconnect();
      mutations.disconnect();
    };
  }, [searchShown, title, titleHidden, scopeLabel, wrapTitle, onSearchCompactChange, onSearchOpenWidthChange]);

  // One order on every page: search, the page's icons, its view controls, the environment, its labeled actions,
  // then More in the top-right corner. Each spot is `empty:hidden`, so an unused one takes no gap; search, controls
  // and environment are also portal hosts for the page's body (`AdkHeaderPortal`). `more_vert` draws its dots 16px
  // inside its 36px button, so More reaches 16px past the content edge and the dots' ink lands on it, as the title's
  // starts on the left.
  const searchOpen = searchShown && !searchCompact;
  const cluster = (
    <div
      ref={headerCluster}
      data-adk-header-controls=""
      className={cn(
        'acc-touch-coarse flex flex-wrap items-center justify-end gap-3 group-data-[wraps]/header-row:min-w-0 group-data-[wraps]/header-row:max-w-full group-data-[wraps]/header-row:shrink [&:not(:has(>:not(:empty)))]:hidden',
        searchOpen ? 'min-w-0 shrink' : 'shrink-0',
      )}
    >
      {searchShown && (
        <motion.div
          ref={setSearchHost}
          data-adk-header-slot="search"
          data-adk-header-search={searchCompact ? 'compact' : 'open'}
          initial={reduceMotion ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={HEADER_SEARCH_ARRIVE}
          className={cn(
            'flex items-center empty:hidden group-data-[wraps]/header-row:min-w-0 group-data-[wraps]/header-row:max-w-full',
            searchCompact ? 'shrink-0' : 'w-[280px] min-w-40 shrink',
          )}
        />
      )}
      <div ref={setIconsHost} data-adk-header-slot="icons" className="flex items-center gap-2 empty:hidden group-data-[wraps]/header-row:min-w-0 group-data-[wraps]/header-row:max-w-full group-data-[wraps]/header-row:flex-wrap">
        {actions}
      </div>
      <div ref={setControlsHost} data-adk-header-slot="controls" className="flex items-center gap-2 empty:hidden group-data-[wraps]/header-row:max-w-full group-data-[wraps]/header-row:flex-wrap">
        {controls}
      </div>
      <div ref={setEnvironmentHost} data-adk-header-slot="environment" className="flex items-center gap-2 empty:hidden group-data-[wraps]/header-row:flex-wrap">
        {environment}
      </div>
      <div data-adk-header-slot="primary" className="flex items-center gap-2 empty:hidden group-data-[wraps]/header-row:flex-wrap">
        {primary}
      </div>
      {moreItems.length > 0 && (
        <div data-adk-header-more="" className="-me-4 ms-1 flex">
          <MoreMenu idPrefix={morePrefix} items={moreItems} />
        </div>
      )}
    </div>
  );

  // The row is the page-header pattern's (`PageHeaderColumn`, FT-08): one owner for every page's header row. This
  // file keeps what only a column page has: the header search's measure and the portal hosts in `cluster`.
  const titleId = tag || titleFocusable ? `${id}-title` : undefined;
  const tagItems = tag ? (typeof tag === 'string' ? [tag] : tag) : [];
  const scopeBadge =
    !hero && scopeLabel ? (
      <StatusBadge key={`scope:${scopeLabel}`} id={`${id}-scope`} data-adk-page-scope="" variant="label" label={scopeLabel} className="shrink-0" />
    ) : null;
  const resolvedTags =
    tagItems.length > 0 || scopeBadge
      ? [
          ...tagItems.map((label, k) =>
            typeof label === 'string' ? (
              <StatusBadge key={label} id={k === 0 ? `${id}-tag` : `${id}-tag-${k}`} variant="label" label={label} className="shrink-0" />
            ) : (
              <React.Fragment key={k}>{label}</React.Fragment>
            ),
          ),
          ...(scopeBadge ? [scopeBadge] : []),
        ]
      : undefined;
  return (
    <PageHeaderColumn
      title={
        onRenameTitle && !titleHidden && !hero ? (
          <InlineEditableTitle
            id={`${id}-inline-title`}
            value={title}
            ariaLabel={renameTitleLabel ?? title}
            inputClassName="mx-0 max-w-full"
            onCommit={onRenameTitle}
          />
        ) : (
          title
        )
      }
      titleText={!hero && !onRenameTitle && wrapTitle !== 'unclamped' ? title : undefined}
      titleId={titleId}
      titleHidden={titleHidden}
      phoneTitleWraps={phoneTitleWraps}
      wrapTitle={wrapTitle}
      hero={
        hero
          ? {
              content: <HomeHero name={ACC_ONB_PRODUCT} />,
              gapClass: ACC_HERO_GAP,
              scope: scopeLabel ? (
                <span data-adk-page-scope="" className="body-small text-ui-on-surface-variant">
                  {scopeLabel}
                </span>
              ) : null,
            }
          : undefined
      }
      tags={resolvedTags}
      lockup={lockup}
      holdTitle={searchOpen}
      end={cluster}
      rowRef={headerRow}
      titleRef={headerTitle}
    />
  );
};

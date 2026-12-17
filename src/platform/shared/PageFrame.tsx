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

// The frame of the ADK's agent pages (Eval runs, Datasets, Deployments, Sessions,
// Logs, Monitoring): a centered 1200px column on the UI kit spacing scale,
// 24px sides, 24px above and below; the title in Headline L with the page's
// header's controls on its row (one order on every page: search, icons, view
// controls, environment, labeled actions, More), then blocks 24px
// apart (filter rows and section titles sit 12px above their content). One left
// edge: titles, filters, table text and hairlines and empty states all start on
// the column's edge (a table row's highlight reaches 8px past, `AdkScrollX`);
// text outside a card sits on the page's text axis, 4px in.
// Shared page primitives live in sibling modules and are re-exported below.
import React, { startTransition, useContext, useEffect, useState } from 'react';
import { PresenceContext, motion, useReducedMotion } from 'framer-motion';
import { cn } from '../../lib/utils.ts';
import type { MoreMenuItem } from '../../ui/shared/MoreMenu.tsx';
import { ADK_HEADER_SEARCH_WIDTH, HeaderSlots, useHeaderHosts } from './HeaderSearch.tsx';
import { PageFrameHeader } from './PageFrameHeader.tsx';
import {
  ACC_ENTRANCE_MS,
  ACC_LATE_ANIMATE,
  ACC_LATE_INITIAL,
  stagger,
  titleItem,
} from '../../ui/shared/motion.ts';
import { PageScroller } from '../../sdk/patterns/page-scroller/PageScroller.tsx';
import { useBreadcrumbSubview, type BreadcrumbSubviewParent } from '../../ui/shared/tabs/breadcrumbSubview.ts';

export interface PageFrameProps {
  id: string;
  title: string;
  /**
   * The icon cluster on the title's row: the page's icon buttons (Refresh, its tooltip the freshness) and quiet status (Live), right after the
   * page's search (`AdkHeaderSearch`) and before the view controls. Icon-only inside, labeled outside.
   */
  actions?: React.ReactNode;
  /** The page's view controls (a time range, `AdkRangeMenu`; a view toggle): after the icons, before the environment. */
  controls?: React.ReactNode;
  /** The environment picker (`AdkEnvPicker`): after the view controls, before the labeled actions. */
  environment?: React.ReactNode;
  /** The page's labeled actions (`size="ui-small"` buttons, the one accent last): they end the row, before More. */
  primary?: React.ReactNode;
  /** The page's own rows in the header's More (⋮). The page draws one More, the row's last control. */
  more?: readonly MoreMenuItem[];
  /** The More menu's id prefix: `<moreId>-more`, `<moreId>-more-menu`. The page's id by default. */
  moreId?: string;
  /**
   * A sub-view's way up. The page hands it to the top bar's breadcrumb, whose trail ends with the sub-view and whose
   * parent crumb and Back take this way up. The page draws no back link of its own: one trail, never a second one
   * under it.
   */
  back?: { onClick: () => void };
  /** Overrides `title` as the breadcrumb leaf when `back` is set and the page keeps its section `<h1>` (e.g. Deployments canvas). */
  subviewLabel?: string;
  /** Optional intermediate sub-view steps above `subviewLabel ?? title` (e.g. Experiment -> Run -> Case). */
  subviewParents?: readonly BreadcrumbSubviewParent[];
  /**
   * Lets a prompt-length title use the full width, with the header's controls on the row below: `true` wraps it up to
   * 2 lines; `'unclamped'` wraps it to as many lines as it needs (a title that must be read whole). A wrapped header
   * draws no `tag`.
   */
  wrapTitle?: boolean | 'unclamped';
  /** A label tag after the title: what serves the page's object (an extension agent's `extension_label`), as Home tags it. */
  tag?: string | readonly React.ReactNode[];
  /**
   * An object page's lockup (an extension's details page): its tile before the title and its
   * byline under it, the object's card one size up. No other page draws a line under its title. A hairline across the
   * content column parts the lockup header from the body, the page gap above and below it.
   */
  lockup?: { media: React.ReactNode; byline: React.ReactNode };
  /** On a phone the title wraps to two lines instead of one truncated line (a long run title). */
  phoneTitleWraps?: boolean;
  /**
   * The page's scope after its title, muted ("Eval runs · all agents"): the lane passes the label (T12). The title stays
   * the page's name for the entrance and About; the scope reads as part of the heading.
   */
  scopeLabel?: string;
  /** Hides the visible heading when the outer tab already names the page. */
  titleHidden?: boolean;
  /** Makes clicking the title edit it inline (e.g. custom views). */
  onRenameTitle?: (nextTitle: string) => void;
  /** Accessible label for inline title editing. */
  renameTitleLabel?: string;
  /**
   * Makes the title a focus target out of the tab order (`<id>-title`), for a page that hands it focus when a new view
   * opens in place (a trace's child run). A tagged title is one already.
   */
  titleFocusable?: boolean;
  /** Renders the centred stacked Home hero (`AccHomeHero`) as the page's h1. */
  hero?: boolean;
  /**
   * A full-bleed block under the page's column, such as an `AccWaveBand` (Eval runs Compare's run columns):
   * it spans the canvas and runs to the page's end; its body keeps the column's width.
   */
  band?: React.ReactNode;
  children: React.ReactNode;
}

export const PageFrame: React.FC<PageFrameProps> = ({
  id,
  title,
  actions,
  controls,
  environment,
  primary,
  more,
  moreId,
  back,
  subviewLabel,
  subviewParents,
  wrapTitle,
  tag,
  lockup,
  phoneTitleWraps,
  scopeLabel,
  titleHidden,
  onRenameTitle,
  renameTitleLabel,
  titleFocusable,
  hero,
  band,
  children,
}) => {
  const reduceMotion = useReducedMotion();
  const morePrefix = moreId ?? id;
  // The header's search is the open field while it is the header's only control and the row holds it at its least width
  // beside the whole title. Paired with another control, or short of room, it rests as its
  // icon and grows to `searchOpenWidth` when pressed.
  const [searchCompact, setSearchCompact] = useState(false);
  const [searchOpenWidth, setSearchOpenWidth] = useState(ADK_HEADER_SEARCH_WIDTH);
  const { hosts, searchMode, searchShown, setSearchHost, setIconsHost, setControlsHost, setEnvironmentHost } = useHeaderHosts(
    searchCompact,
    searchOpenWidth,
  );
  const moreItems: MoreMenuItem[] = [...(more ?? [])];
  // The trail names the sub-view and goes back, so the page draws no back link of its own.
  useBreadcrumbSubview(
    back
      ? {
          label: subviewLabel ?? title,
          parents: subviewParents,
          onBack: back.onClick,
        }
      : null,
  );
  const bare = !!titleHidden && !searchShown && !actions && !controls && !environment && !primary && !moreItems.length;
  const presence = useContext(PresenceContext);
  const [entered, setEntered] = useState(() => presence?.initial === false);
  const [enteredTitle, setEnteredTitle] = useState(title);
  if (title !== enteredTitle) {
    setEnteredTitle(title);
    setEntered(false);
  }
  const [bodyShown, setBodyShown] = useState(() => !!reduceMotion || presence?.initial === false || bare);
  useEffect(() => {
    if (!bodyShown) startTransition(() => setBodyShown(true));
  }, [bodyShown]);
  useEffect(() => {
    if (entered || !bodyShown) return;
    const timer = window.setTimeout(() => setEntered(true), ACC_ENTRANCE_MS);
    return () => window.clearTimeout(timer);
  }, [entered, bodyShown]);
  // A band under the column owns the room above it, so the column drops its foot.
  const banded = bodyShown && Boolean(band);
  return (
    <motion.div
      id={id}
      variants={stagger}
      initial={reduceMotion ? false : entered ? ACC_LATE_INITIAL : 'hidden'}
      animate={entered && !reduceMotion ? ACC_LATE_ANIMATE : 'visible'}
      data-adk-page-body={bodyShown ? 'shown' : 'pending'}
      className="relative flex h-full w-full flex-col overflow-hidden bg-ui-surface"
    >
      <PageScroller>
        <div data-acc-page-ground="" className="relative isolate flex min-h-full flex-col overflow-clip">
          <div className={cn('mx-auto flex w-full max-w-[1200px] flex-col gap-6 px-6 py-6', banded && 'pb-0')}>
            {bare ? (
              <h1 className="sr-only">
                {scopeLabel ? `${title}, ${scopeLabel}` : title}
              </h1>
            ) : (
              <PageFrameHeader
                id={id}
                title={title}
                scopeLabel={scopeLabel}
                wrapTitle={wrapTitle}
                hero={hero}
                tag={tag}
                lockup={lockup}
                titleHidden={titleHidden}
                onRenameTitle={onRenameTitle}
                renameTitleLabel={renameTitleLabel}
                titleFocusable={titleFocusable}
                phoneTitleWraps={phoneTitleWraps}
                actions={actions}
                controls={controls}
                environment={environment}
                primary={primary}
                morePrefix={morePrefix}
                moreItems={moreItems}
                searchShown={searchShown}
                searchCompact={searchCompact}
                onSearchCompactChange={setSearchCompact}
                onSearchOpenWidthChange={setSearchOpenWidth}
                setSearchHost={setSearchHost}
                setIconsHost={setIconsHost}
                setControlsHost={setControlsHost}
                setEnvironmentHost={setEnvironmentHost}
              />
            )}
            {lockup && !bare && (
              <motion.div variants={titleItem} aria-hidden data-page-header-divider="" className="h-px shrink-0 bg-ui-on-surface-low" />
            )}
            <HeaderSlots hosts={hosts} searchMode={searchMode}>
              {bodyShown ? children : null}
            </HeaderSlots>
          </div>
          {bodyShown && band}
        </div>
      </PageScroller>
    </motion.div>
  );
};

export { ADK_CONTENT_DELAY, sectionDelay } from './pageTiming.ts';
export { Freshness } from './Freshness.tsx';
export { Section, SectionLevelContext, SectionSkeleton, useSectionLevel } from './PageSection.tsx';
export { PageTableHead, ScrollX } from './PageTable.tsx';
export { InlineSearch } from './InlineSearch.tsx';
export { PillSelect } from './PillSelect.tsx';
export { PageStatusMark, StateMark, type PageStatusTone } from './PageStatusMark.tsx';
export { CommandRow } from './CommandRow.tsx';
export { EmptyState, type EmptyStateProps } from './EmptyState.tsx';
export { ErrorState } from './ErrorState.tsx';
export { Loading, PageLoading, type PageLoadingContent, type PageLoadingTable } from './PageLoading.tsx';

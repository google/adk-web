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

// A page's header: the Display M
// title alone on its line, with no lead text, meta or subtitle under it and no info glyph after it; the page's facts
// behind "About", which leads the header's More (⋮); the icon run, then the one labeled primary, accent last; equal
// insets, the title 28px in and the last glyph 28px from the end (20px to the box plus the button's 8px).
// The one owner of every page's header row (FT-08), in two layouts:
// - `PageHeader`: a full-bleed page that draws its own 56px header row beside a side panel (the Playground). Its
//   drawing is the kit's `src/ui/shared/PageHeader.tsx`, which only this file imports (`pageHeaderOwner.test.tsx`
//   fails on any other caller); this owner adds the About row and names the parts through the kit's `part` prop, on
//   every render (FT-14: naming them once at mount lost them on a re-render).
// - `PageHeaderColumn`: a page in the 1200px column. `PageFrame` (`src/platform/shared/PageFrame.tsx`) draws its
//   header through it, so a page takes `PageFrame`'s props (`title`, `actions`, `primary`, `about`, `more`) and never
//   this component directly.
// The props hold no subtitle, meta or titleInfo, so none can be passed. One exception, for an object's
// own page (the extension details page): `lockup` draws the object's tile before the title and its byline
// under it, the same lockup as the object's card, one size up.

import React, { useCallback, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { motion } from 'framer-motion';
import { PageHeader as KitPageHeader } from '../../../ui/shared/PageHeader.tsx';
import type { MoreMenuItem } from '../../../ui/shared/MoreMenu.tsx';
import { Tooltip } from '../../../ui/tooltip/Tooltip.tsx';
import { useOverflow } from '../../../ui/shared/useOverflow.ts';
import { titleItem } from '../../../ui/shared/motion.ts';
import { ACC_HERO_TITLE, ACC_PAGE_TITLE, ACC_TEXT_INSET } from '../../../ui/shared/calm/calm.ts';

const cn = (...classes: (string | undefined | null | false)[]) => classes.filter(Boolean).join(' ');

type KitProps = React.ComponentProps<typeof KitPageHeader>;

export interface PageFacts {
  /** The More row's label ("About"), from `src/copy*`. */
  label: string;
  /** Opens the page's facts (the About dialog). */
  onOpen: () => void;
}

export interface PageHeaderPatternProps extends Omit<KitProps, 'className' | 'part'> {
  /** What the page's object is: "About" leads the More menu and opens them. Never a line under the title. */
  facts?: PageFacts;
}

/** The one header row for a page: title, then More with About first, the page's icons, the one primary. */
export const PageHeader: React.FC<PageHeaderPatternProps> = ({ facts, moreItems, idPrefix, ...kit }) => {
  const items: MoreMenuItem[] = [
    ...(facts ? [{ id: `${idPrefix}-about`, label: facts.label, icon: 'info', onSelect: facts.onOpen }] : []),
    ...(moreItems ?? []),
  ];
  return (
    // `contents`: the wrapper draws no box, so the header keeps its place in the page's flex column.
    <div data-sdk-pattern="page-header" data-sdk-variant={kit.titleInset === 'control' ? 'control' : undefined} className="contents">
      <KitPageHeader {...kit} idPrefix={idPrefix} moreItems={items} part="page-header" />
    </div>
  );
};

/**
 * Row width below which a column header's controls may wrap under the title.
 * Matches the former 1280px viewport breakpoint minus the 240px left rail, 48px frame padding,
 * 8px text inset and scrollbar gutter, so collapsing the rail keeps controls beside the title when they fit.
 */
export const PAGE_HEADER_WRAP_WIDTH = 960;

/** Whether a column header row of this width allows controls to wrap under the title. */
export const pageHeaderRowWraps = (width: number): boolean => width > 0 && width < PAGE_HEADER_WRAP_WIDTH;

/** The column title: Headline L, one truncating line (two on a phone when the page asks). */
const COLUMN_TITLE = `min-w-0 truncate max-sm:line-clamp-2 max-sm:whitespace-normal ${ACC_PAGE_TITLE}`;
const PHONE_WRAP = 'max-sm:line-clamp-2 max-sm:whitespace-normal';
const TRUNCATED_FOCUS =
  'rounded-small focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface';

function assignRef<T>(ref: React.Ref<T> | undefined, value: T | null): void {
  if (typeof ref === 'function') ref(value);
  else if (ref) ref.current = value;
}

function useRowWraps(enabled: boolean): [(el: HTMLDivElement | null) => void, boolean] {
  const rowRef = useRef<HTMLDivElement | null>(null);
  const narrowRef = useRef(false);
  const listenersRef = useRef<Set<() => void>>(new Set());

  const emit = useCallback((next: boolean) => {
    if (narrowRef.current === next) return;
    narrowRef.current = next;
    listenersRef.current.forEach((listener) => listener());
  }, []);

  const setRow = useCallback((el: HTMLDivElement | null) => {
    rowRef.current = el;
  }, []);

  useLayoutEffect(() => {
    const el = rowRef.current;
    if (!enabled || !el) return;
    const sync = (fallback = 0) => {
      // Read integer `clientWidth` first to match `PageFrameHeader` at fractional zoom; fall back to `contentRect.width` when unlaid-out (jsdom).
      const width = el.clientWidth || fallback;
      if (width > 0) emit(pageHeaderRowWraps(width));
    };
    sync();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => sync(entries[0]?.contentRect.width ?? 0));
    ro.observe(el);
    return () => ro.disconnect();
  }, [enabled, emit]);

  const subscribe = useCallback((listener: () => void) => {
    const listeners = listenersRef.current;
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);

  const narrow = useSyncExternalStore(
    subscribe,
    () => (enabled ? narrowRef.current : false),
    () => false,
  );
  return [setRow, narrow];
}

export interface PageHeaderColumnProps {
  /** The heading's content: the page's name, then its muted scope when it has one ("Eval runs · all agents"). */
  title: React.ReactNode;
  /** The whole heading as text for the overflow tooltip when the heading truncates or clamps (unused when `wrapTitle="unclamped"`). */
  titleText?: string;
  /** Makes the h1 a focus target out of the tab order with this id (a page that hands it focus in place). */
  titleId?: string;
  /** The outer tab already names the page: the h1 is for screen readers only, the row keeps its controls. */
  titleHidden?: boolean;
  /** On a phone the title wraps to two lines instead of one truncated line. */
  phoneTitleWraps?: boolean;
  /**
   * A prompt-length title over the whole width, the controls on the line below. `true` clamps it to two lines;
   * `'unclamped'` wraps it to as many lines as it needs, for a title that must be read whole (one insight's label).
   * Label tags have no place in a wrapped header.
   */
  wrapTitle?: boolean | 'unclamped';
  /**
   * Home's centred hero lockup as the h1: its content, its gap class, the scope under it, the h1's id,
   * and `aside`: quiet status pinned to the row's top end (Builder Home's "Some agents didn't load"), out of the centring.
   */
  hero?: { content: React.ReactNode; gapClass: string; scope?: React.ReactNode; id?: string; aside?: React.ReactNode };
  /** Label tags after the title (what serves the page's object), as Home tags it. */
  tags?: React.ReactNode;
  /**
   * An object page's lockup, its card's one size up (an extension's details page): `media` (its 64px tile) before the
   * title and `byline` (publisher and tagline, Body M muted) under it, centred on the tile.
   */
  lockup?: { media: React.ReactNode; byline: React.ReactNode };
  /** The title holds its width while the header's search is open beside it; the field gives way. */
  holdTitle?: boolean;
  /** The header's controls, in the column order (search, icons, view controls, environment, labeled actions, More). */
  end: React.ReactNode;
  rowRef?: React.Ref<HTMLDivElement>;
  titleRef?: React.Ref<HTMLHeadingElement>;
}

/**
 * The header of a page in the 1200px column, on the page's text axis at both ends (4px in): the
 * Headline L title alone on its line, the controls at the line's end; below `PAGE_HEADER_WRAP_WIDTH` row width they
 * drop under the title when they do not fit. `PageFrame` draws it; pages pass `PageFrame` their title
 * and controls.
 */
export const PageHeaderColumn: React.FC<PageHeaderColumnProps> = ({
  title,
  titleText,
  titleId,
  titleHidden,
  phoneTitleWraps,
  wrapTitle,
  hero,
  tags,
  lockup,
  holdTitle,
  end,
  rowRef,
  titleRef,
}) => {
  // The root's id: the contract's structure facts look the header up by it.
  const rootId = `sdk-page-header-${React.useId().replace(/[^A-Za-z0-9_-]/g, '')}`;
  const [setMeasuredRow, narrow] = useRowWraps(!wrapTitle);
  const attachRow = useCallback(
    (el: HTMLDivElement | null) => {
      setMeasuredRow(el);
      assignRef(rowRef, el);
    },
    [setMeasuredRow, rowRef],
  );
  const unclamped = wrapTitle === 'unclamped';
  const clamped = wrapTitle === true;
  const tipText = unclamped ? undefined : (titleText ?? (typeof title === 'string' ? title : undefined));
  const { ref: overflowRef, truncated } = useOverflow<HTMLHeadingElement>(
    [tipText, title, wrapTitle ?? false, Boolean(titleHidden), Boolean(hero)],
    clamped,
  );
  const setHeadingRef = useCallback(
    (el: HTMLHeadingElement | null) => {
      overflowRef(el);
      assignRef(titleRef, el);
    },
    [overflowRef, titleRef],
  );
  const cut = Boolean(!titleHidden && !hero && !unclamped && truncated && tipText);
  const variant = titleHidden ? 'column-untitled' : hero ? 'column-hero' : 'column';
  const titlePart = titleHidden ? undefined : 'page-header-title';
  const titleWrap = wrapTitle ? (unclamped ? 'unclamped' : 'clamped') : undefined;
  const rawHeading = (
    <h1
      ref={titleHidden ? titleRef : setHeadingRef}
      id={titleId}
      tabIndex={cut ? 0 : titleId ? -1 : undefined}
      data-sdk-part={titlePart}
      data-sdk-title-wrap={titleWrap}
      data-truncated={cut ? '' : undefined}
      className={
        titleHidden
          ? 'sr-only'
          : wrapTitle
            ? cn(unclamped ? 'break-words' : 'line-clamp-2', ACC_PAGE_TITLE, cut && TRUNCATED_FOCUS)
            : cn(
                COLUMN_TITLE,
                titleId && !cut && 'focus:outline-none',
                cut && TRUNCATED_FOCUS,
                holdTitle && !tags && 'shrink-0',
                phoneTitleWraps && PHONE_WRAP,
              )
      }
    >
      {title}
    </h1>
  );
  const heading =
    titleHidden || !tipText || unclamped ? (
      rawHeading
    ) : (
      <Tooltip content={tipText} placement="bottom" align="start" disabled={!cut}>
        {rawHeading}
      </Tooltip>
    );
  return (
    <motion.div
      variants={titleItem}
      id={rootId}
      data-sdk-pattern="page-header"
      data-sdk-variant={variant}
      data-wraps={wrapTitle || narrow ? '' : undefined}
      className={cn('group/header-row flex flex-col gap-1', ACC_TEXT_INSET)}
    >
      {wrapTitle ? (
        <>
          {heading}
          {end}
        </>
      ) : (
        <div ref={attachRow} data-sdk-part="page-header-row" className={cn('flex min-h-9 items-center justify-between gap-4', narrow && 'flex-wrap gap-y-2')}>
          {hero ? (
            <div className={hero.aside ? 'relative flex min-w-0 flex-1 flex-col items-center gap-1' : 'flex min-w-0 flex-1 flex-col items-center gap-1'}>
              <h1
                ref={titleRef}
                id={hero.id}
                data-o22-mark="c-head-1"
                data-adk-page-hero=""
                data-sdk-part="page-header-title"
                className={cn('flex min-w-0 flex-col items-center', hero.gapClass, ACC_HERO_TITLE)}
              >
                {hero.content}
              </h1>
              {hero.scope}
              {/* `-end-1`: the aside ends on the column's edge, 4px past the text axis, where Builder Home had it. */}
              {hero.aside && <div className="absolute -end-1 top-0 flex shrink-0 items-center gap-3">{hero.aside}</div>}
            </div>
          ) : lockup ? (
            <div data-sdk-part="page-header-lockup" className="flex min-w-0 items-center gap-4">
              {lockup.media}
              <div className="flex min-w-0 flex-col">
                {heading}
                <p data-sdk-part="page-header-byline" className="min-w-0 truncate body-medium text-ui-on-surface-variant">
                  {lockup.byline}
                </p>
              </div>
            </div>
          ) : tags ? (
            <div className={cn('flex min-w-0 items-center gap-2 max-sm:flex-wrap', holdTitle && 'shrink-0')}>
              {heading}
              {tags}
            </div>
          ) : (
            heading
          )}
          {end}
        </div>
      )}
    </motion.div>
  );
};

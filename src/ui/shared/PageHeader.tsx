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

import React, { createContext, useContext, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { MoreMenu, type MoreMenuItem } from './MoreMenu.tsx';
import { HeaderIconButton } from './HeaderIconButton.tsx';
import { Tooltip } from '../tooltip/Tooltip.tsx';
import { useOverflow } from './useOverflow.ts';
import { TOOLTIP_HIDE_PANEL, TOOLTIP_SHOW_PANEL } from '../../copy.ts';
import { headerItem } from './motion.ts';
import { ACC_PAGE_HEADER_CLASS } from './panelGeometry.ts';
import { ACC_PAGE_TITLE } from './calm/calm.ts';

const cn = (...classes: (string | undefined | null | false)[]) => classes.filter(Boolean).join(' ');

/**
 * Controls a layout puts before the page title, provided around the page: the
 * rail layout's collapsed projects panel hands its toggle and New chat here
 * (`AccProjectsLayout`: a collapsed panel leaves no
 * strip, its two controls sit beside the header). Null: the title starts 28px in.
 */
const AccPageHeaderLeading = createContext<React.ReactNode>(null);

/**
 * A text title is the page title every page shows (`ACC_PAGE_TITLE`, Headline L) and truncates. A
 * title of controls (the Playground's session picker) keeps the pickers' Body L emphasized, muted, lays them out in a row
 * and leaves truncation to them.
 */
const titleClass = (inset: 'text' | 'control', cut = false) =>
  inset === 'control'
    ? 'flex min-w-0 items-center gap-1 body-large-emphasized text-ui-on-surface-variant'
    : cn('min-w-0 truncate', ACC_PAGE_TITLE, cut && TRUNCATED_FOCUS);

const TRUNCATED_FOCUS =
  'rounded-small focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface';

interface AccPageHeaderProps {
  /** Page title shown on the left, e.g. "Playground". */
  title: React.ReactNode;
  /** Controls placed directly beside the title (e.g. the Playground's New session button beside the session pill), outside `<h1>`. */
  titleActions?: React.ReactNode;
  /**
   * Prefix for every DOM id in the header (`${idPrefix}-more`). Must be unique per page.
   */
  idPrefix: string;
  /** Page-specific icons, rendered right of More. Use `AccHeaderIconButton` so they stay standalone. */
  actions?: React.ReactNode;
  /**
   * The page's one labeled primary action (an accent `Button`, `size="ui-small"`). It ends the header's labeled run,
   * after the icon cluster (More, then `actions`) and the view controls (calm density rule 3). Only the side panel
   * toggle, when shown, on the panel's edge, sits after it.
   */
  primary?: React.ReactNode;
  /** Overflow (`more_vert`) menu rows: actions, toggles (switch) and dividers. Omit or pass [] to hide More. */
  moreItems?: MoreMenuItem[];
  /**
   * The side panel toggle (`side_nav`, mirrored), as in the Gemini Enterprise
   * conversation header. It only brings the side panel back: it shows while the
   * panel is closed, and the open panel closes with its own ✕ (no
   * Hide panel button beside an open panel). Sits last, at the
   * row's right end after the page's actions, on the side the panel opens.
   */
  panelToggle?: { open: boolean; onToggle: () => void; disabled?: boolean };
  /**
   * Entrance motion.
   * - `'self'` (default): plays `accHeaderItem` (fade, no travel) on mount by itself.
   * - `'inherit'`: only sets `variants={accHeaderItem}`, for headers rendered inside a `accStagger` parent.
   * - `'none'`: no motion.
   * Reduced motion always renders in place.
   */
  entrance?: 'self' | 'inherit' | 'none';
  /**
   * `'text'` (default): the title is text, 28px in, truncating.
   * `'control'`: the title holds controls (the ADK Playground's agent and session
   * pickers): the row starts 20px in so a control's 8px padding puts its content on
   * the 28px line, and the title doesn't clip, so each control's hover pill shows whole.
   */
  titleInset?: 'text' | 'control';
  className?: string;
  /**
   * A pattern's part prefix: the row takes `data-sdk-part="<part>-row"` and the title `<part>-title`, on every render
   * (the SDK page-header pattern passes `page-header`, so a census and `checkTreatment` always find them).
   */
  part?: string;
}

/**
 * The drawing of the page-header pattern's full-bleed row. Do not import it from a page: import `PageHeader` from
 * `src/sdk/patterns/page-header/PageHeader.tsx`, the one owner of every page's header row
 * (`platform/shared/__tests__/pageHeaderOwner.test.tsx` fails on any other caller).
 *
 * AccPageHeader — the one header row for a page, in three groups: the title (no line under it);
 * the view controls; then the actions: More at the icon run's far left,
 * the page's icons, and its one labeled `primary` action. While the panel is closed, the side panel toggle sits at the
 * far right.
 *
 * @example
 * <AccPageHeader
 *   title={ADK_PLAYGROUND_TITLE}
 *   idPrefix="adk-header"
 *   panelToggle={{ open: panelOpen, onToggle: () => setPanelOpen((v) => !v) }}
 * />
 */
export const PageHeader: React.FC<AccPageHeaderProps> = ({
  title,
  titleActions,
  idPrefix,
  actions,
  primary,
  moreItems,
  panelToggle,
  entrance = 'self',
  titleInset = 'text',
  className,
  part,
}) => {
  const reduceMotion = useReducedMotion();
  const leading = useContext(AccPageHeaderLeading);
  // Like the nav rail toggle: a neutral `side_nav` at rest, the directional
  // glyph only while hovered.
  const [toggleHover, setToggleHover] = useState(false);
  const motionProps =
    entrance === 'none'
      ? {}
      : entrance === 'inherit'
        ? { variants: headerItem }
        : { variants: headerItem, initial: reduceMotion ? false : 'hidden', animate: 'visible' };
  // More leads the icon run, at its far left: the page's
  // icons follow it, then the labeled primary. Only the side panel toggle sits at the row's end, on the panel's edge.
  const toggleShown = !!panelToggle && !panelToggle.open;
  const more = moreItems && moreItems.length > 0 && (
    // Optical inset: `more_vert`'s dots draw ~8px inside its 20px glyph box, where most glyphs reach 1–2px from it.
    // Left alone at the row's end (every action folded into it), More moves 6px right so its ink lands on the title's
    // inset (±2px); `last:` drops the shift while the page's icons follow it.
    <span data-acc-header-more="" className={toggleShown || !!primary ? 'flex' : 'flex last:-mr-1.5'}>
      <MoreMenu idPrefix={idPrefix} items={moreItems} />
    </span>
  );

  const tipText = titleInset === 'text' && typeof title === 'string' ? title : undefined;
  const { ref: headingRef, truncated } = useOverflow<HTMLHeadingElement>([tipText, titleInset], false);
  const cut = Boolean(tipText && truncated);
  const rawHeading = (
    <h1
      ref={tipText ? headingRef : undefined}
      tabIndex={cut ? 0 : undefined}
      data-sdk-part={part ? `${part}-title` : undefined}
      data-truncated={cut ? '' : undefined}
      className={titleClass(titleInset, cut)}
    >
      {title}
    </h1>
  );
  const heading = tipText ? (
    <Tooltip content={tipText} placement="bottom" align="start" disabled={!cut}>
      {rawHeading}
    </Tooltip>
  ) : (
    rawHeading
  );

  return (
    <motion.header
      {...motionProps}
      data-sdk-part={part ? `${part}-row` : undefined}
      // A 56px row, 24px above a 32px title row, so a title picker starts 24px down with the
      // agent panel's first row and the 36px controls centre on its line (`ACC_PAGE_HEADER_CLASS`),
      // title 28px in. The right side mirrors the left (equal
      // padding on the left and right): the last action's
      // glyph sits 28px from the header's right edge (20px + the button's 8px).
      // A host with a right-hand panel reserves up to the panel's edge on a wrapper
      // (without the 24px air), so the 28px is measured to the panel.
      // With leading controls the row starts 12px in (the 36px buttons set flush,
      // then 8px to the title), and the right side matches: 12px.
      // At phone width the actions drop to a second row so the title keeps the full width.
      className={cn(
        'flex shrink-0 items-center justify-between gap-4 max-sm:flex-wrap max-sm:gap-y-1',
        leading ? 'pl-3 pr-3' : titleInset === 'control' ? 'pl-5 pr-5' : 'pl-7 pr-5',
        ACC_PAGE_HEADER_CLASS,
        'max-sm:h-auto',
        className,
      )}
    >
      {/* Figma Studio Explorations 1974:212998: a picker title in Body L emphasized,
          muted (a text title is the page title); 36px Small on-surface icon buttons with 20px muted glyphs
          (`AccHeaderIconButton`), set flush. The band and insets
          are ours. Calm pass (Oct 23): three groups. The title, the icon cluster, then the labeled controls (view
          controls, the one primary last): icon-only inside, labeled outside. */}
      <div data-o22-mark="c-head-1" className="flex min-w-0 flex-col max-sm:w-full">
        {leading || titleActions ? (
          <div className="flex min-h-9 min-w-0 items-center gap-2">
            {leading && <div className="flex shrink-0 items-center">{leading}</div>}
            {heading}
            {titleActions && (
              <div data-sdk-part={part ? `${part}-title-actions` : undefined} className="flex shrink-0 items-center">
                {titleActions}
              </div>
            )}
          </div>
        ) : (
          heading
        )}
      </div>
      <div className="acc-touch-coarse flex h-9 shrink-0 items-center gap-3 max-sm:ml-auto">
        {/* The icon cluster first: More at its far left, then the page's icons, set flush.
            Icon-only inside, labeled outside, accent last. */}
        <div data-o22-mark="c-head-3" className="flex items-center empty:hidden">
          {more}
          {actions}
        </div>
        {primary && (
          <div data-o22-mark="c-head-5" data-acc-header-primary className="flex items-center">
            {primary}
          </div>
        )}
        {toggleShown && panelToggle && (
          <HeaderIconButton
            id={`${idPrefix}-panel`}
            icon={toggleHover ? (panelToggle.open ? 'left_panel_close' : 'left_panel_open') : 'side_navigation'}
            label={panelToggle.open ? TOOLTIP_HIDE_PANEL : TOOLTIP_SHOW_PANEL}
            aria-pressed={panelToggle.open}
            disabled={panelToggle.disabled}
            onMouseEnter={() => setToggleHover(true)}
            onMouseLeave={() => setToggleHover(false)}
            onClick={panelToggle.onToggle}
            // The panel lives on the right, so the rail glyph is mirrored.
            mirrored
          />
        )}
      </div>
    </motion.header>
  );
};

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

// A page section's frame: the title alone on
// its line, an optional total right after it (muted Body M, "Agents 4"), the section gap (16px token) to the body, the
// line's controls at its end on the text axis, icon-only actions hidden at rest and shown while the pointer or focus is
// in the section, and nothing under the title (no caption or meta line). The line's end slot is 24px tall whatever it
// holds (`ACC_TITLE_LINE_SLOT`): a 36px or 40px control overflows it evenly, so the line stays 24px.

import React from 'react';
import { motion, type Variants } from 'framer-motion';
import {
  ACC_SECTION,
  ACC_SECTION_TITLE,
  ACC_SECTION_TITLE_ROW,
  ACC_TEXT_INSET_END,
  ACC_TITLE_LINE_SLOT,
} from '../../../ui/shared/calm/calm.ts';
import { ACC_FOCUS_RING } from '../../../ui/shared/hoverInk.ts';
import { ADD_SLOT_PREVIEW_WORD } from '../../../ui/shared/addSlot.ts';
import { accSectionCount } from '../../../copy/managerHome.ts';
import { SectionEmptyScope, useSectionEmptyHost } from './sectionEmpty.tsx';

export { SectionEmptyScope, SectionEmptySuppress, useRegisterEmptyState, useSectionEmptyHost } from './sectionEmpty.tsx';

const cn = (...classes: (string | false | null | undefined)[]) => classes.filter(Boolean).join(' ');

type Data = Record<`data-${string}`, string | undefined>;

/**
 * The named group of a whole section: `SectionHeader` puts it on its section, and a host that draws the row with
 * `SectionTitleRow` inside its own section element (a motion section, a section that folds) puts it there, so the
 * actions also reveal while the pointer is over the section's body. Without it the row still reveals its actions on
 * its own hover and whenever one of them has focus (FT-04): a host cannot hide a focused action by forgetting a class.
 */
export const SECTION_HEADER_GROUP = 'group/sdk-section';

/**
 * Icon-only actions at rest: hidden; shown on the section's hover or focus, on the title line's own hover, while focus
 * is inside the actions themselves, while a header search holds a query, always on touch and phones; 150ms fade.
 */
export const SECTION_ACTIONS_REVEAL =
  'opacity-0 transition-opacity duration-short3 ease-standard group-hover/sdk-section:opacity-100 group-focus-within/sdk-section:opacity-100 group-has-[:focus-visible]/sdk-section:opacity-100 group-hover/sdk-section-row:opacity-100 focus-within:opacity-100 has-[:focus-visible]:opacity-100 has-[[data-adk-header-search-field=open]]:opacity-100 max-sm:opacity-100 [@media(hover:none)]:opacity-100 motion-reduce:transition-none';

/** The title line's own group: the fallback reveal when no section group sits above the row. */
const ROW_GROUP = 'group/sdk-section-row';

/**
 * The named group of a section that folds to its title line (Home's groups, `fold`): its host puts it on the section.
 * A name of its own, so a folding section's hover never reveals the actions of a section header inside its body.
 */
export const SECTION_FOLD_GROUP = 'group/sdk-fold';

/** A folding section's title line: the summary 16px after the title, wrapping 8px under it, ending on the text axis. */
const FOLD_ROW = `flex min-h-6 min-w-0 flex-wrap items-baseline justify-between gap-x-4 gap-y-2 ${ACC_TEXT_INSET_END}`;

/**
 * A folding section's controls (its search, icons, grip and fold chevron): hidden at rest and shown on the section's
 * hover or focus, while a header search holds a query, always on touch and phones; 150ms fade.
 */
const FOLD_REVEAL =
  'transition-opacity duration-short3 ease-standard group-hover/sdk-fold:opacity-100 group-has-[:focus-visible]/sdk-fold:opacity-100 group-focus-within/sdk-fold:opacity-100 has-[[data-adk-header-search-field=open]]:opacity-100 motion-reduce:transition-none';
const FOLD_REST = 'opacity-0 max-sm:opacity-100 [@media(hover:none)]:opacity-100';

/**
 * Title looks by column. `page`: Headline S (`ACC_SECTION_TITLE`, 4px in on the text axis) 16px over the body.
 * `narrow`: one role down for a narrow column such as a drawer under a Sheet's Headline S title: Emphasized Body L, 12px over the body.
 */
const LOOKS = {
  page: { title: ACC_SECTION_TITLE, section: ACC_SECTION },
  narrow: { title: 'body-large-emphasized text-ui-on-surface', section: 'flex flex-col gap-3' },
} as const;

export type SectionHeaderLevel = keyof typeof LOOKS;

/** The title and its total, one unit: the figure sits 8px after the title's last glyph, on its baseline. */
export const SECTION_TITLE_WITH_COUNT = 'flex min-w-0 items-baseline gap-x-2';
/** The total after a title: a bare figure in muted Body M, never a pill or a sentence. */
export const SECTION_COUNT = 'shrink-0 body-medium text-ui-on-surface-variant';

export interface SectionTitleRowProps {
  /** The title's id; the section's `aria-labelledby`. */
  titleId: string;
  /** A plural noun or a name from `src/copy*`, never a data value. */
  title: string;
  /** Optional custom heading content (e.g. inline-editable section title). */
  titleContent?: React.ReactNode;
  level?: SectionHeaderLevel;
  /** The heading element: h2 at page level, h3 at narrow level (under a Sheet's or a section's title) by default. */
  as?: 'h2' | 'h3';
  /**
   * The section's count, right after the title ("Agents 4"): for a table section, the number of rows currently in the
   * table (following active column filters and search). 0, null and undefined draw nothing. Never
   * a second line, a pill or a phrase such as "4 agents".
   */
  count?: number | null;
  /** What a screen reader hears instead of the bare figure ("4 agents"), from `src/copy*`. */
  countLabel?: string;
  /** The count's id (default `<titleId>-count`). */
  countId?: string;
  /**
   * One muted word right beside the section title, on the left: a state of the section that is no data, such as
   * "Preview" on a section that is not added yet. Body S, muted ink, one line (`ADD_SLOT_PREVIEW_WORD`),
   * on the title's baseline; the title truncates before the word moves or wraps. Never a pill, a glyph or a sentence.
   */
  mark?: string;
  /**
   * Controls that stay shown, at the line's outer end: non-filter state
   * (a legend, a picker naming its pick) and labeled create/action buttons, such as "Add schedule". Never a table
   * filter toggle or quick-filter button: every table filter lives in its column header.
   * A labeled button here is the 36px one, `<Button variant="on-surface" size="ui-small">`; the slot is 24px tall, so
   * it adds no height. Labeled controls sit 12px apart, outside the icon-only actions.
   */
  end?: React.ReactNode;
  /** Icon-only actions (`HeaderIconButton`): hidden at rest, shown on the section's hover or focus. */
  actions?: React.ReactNode;
  /** Keeps the actions shown (their dialog is open, a grip is held). */
  actionsShown?: boolean;
  /** Data attributes for the title line (a census or a host test finds the row by them). */
  rowData?: Data;
  /** Data attributes for the actions box. */
  actionsData?: Data;
  /**
   * A section that folds to its title line (Home's groups; its host puts `SECTION_FOLD_GROUP` on the section): the
   * title is a focus target that toggles the fold when `onToggle` is given, `summary` stands on the line while folded,
   * 16px after the title, and every control rests hidden (the fold chevron too) until the section is hovered or focused.
   *
   * Folding and reordering are abilities of a section, off by default (`home-fold-and-reorder.md`: every Home view's
   * sections have both, through `HomeGroupStack`; a page section elsewhere may have neither). A section folds only when its host passes `fold.onToggle` (the
   * line then carries `data-sdk-fold="on"`) and draws the chevron in `actions`; it reorders only when its host's reorder
   * owner passes a grip in `actions`. The pattern keeps no fold or order state: the host owns both. A section without
   * them shows no chevron and no grip, and its title toggles nothing (`fold` without `onToggle` is the look alone).
   */
  fold?: { onToggle?: () => void; summary?: React.ReactNode };
  /** The line's entrance, when the host staggers its sections: framer-motion variants and their `custom` value. */
  entrance?: { variants: Variants; custom?: unknown };
}

/** The section's total after its title: a bare muted figure; a screen reader hears `label` when one is given. */
const SectionCount: React.FC<{ id: string; count: number; label?: string }> = ({ id, count, label }) => (
  <span id={id} data-sdk-part="section-header-count" data-section-count="" className={SECTION_COUNT}>
    {label ? (
      <>
        <span aria-hidden="true">{accSectionCount(count)}</span>
        <span className="sr-only">{label}</span>
      </>
    ) : (
      accSectionCount(count)
    )}
  </span>
);

/**
 * The title line alone, for a host that owns its section element. Put `SECTION_HEADER_GROUP` on that element so the
 * actions reveal over the whole section; without it they reveal over the line and while they hold focus.
 */
export const SectionTitleRow: React.FC<SectionTitleRowProps> = ({
  titleId,
  title,
  titleContent,
  level = 'page',
  as: Heading = level === 'narrow' ? 'h3' : 'h2',
  count,
  countLabel,
  countId,
  mark,
  end,
  actions,
  actionsShown,
  rowData,
  actionsData,
  fold,
  entrance,
}) => {
  const total = typeof count === 'number' && count > 0 ? count : 0;
  const counted = total > 0;
  const hasMark = Boolean(mark);
  const lead = counted || hasMark;
  // A folding title keeps its whole width while the line has room: the row wraps the summary and the run under it
  // first. A title wider than the column on its own line (a long name the person gave the section) shrinks with its
  // lead and ends in an ellipsis; the count or mark after it keeps its width. It never runs past the column or the window.
  const heading = fold ? (
    <Heading
      id={titleId}
      tabIndex={-1}
      onClick={fold.onToggle}
      data-sdk-part="section-header-title"
      className={cn(LOOKS[level].title, ACC_FOCUS_RING, 'min-w-0 truncate focus:outline-none', fold.onToggle && 'cursor-pointer select-none')}
    >
      {titleContent ?? title}
    </Heading>
  ) : (
    <Heading
      id={titleId}
      data-sdk-part="section-header-title"
      className={cn('min-w-0', !titleContent && lead && 'truncate', LOOKS[level].title, ACC_FOCUS_RING)}
    >
      {titleContent ?? title}
    </Heading>
  );
  // The mark beside the title on the left, on the title's baseline: 12px from the title text (`gap-x-2` + `ms-1`),
  // leaving 8px clear of an inline-editable title's hover/focus box.
  const markWord = mark && (
    <span data-sdk-part="section-header-mark" data-preview-word="" className={cn('ms-1', ADD_SLOT_PREVIEW_WORD)}>
      {mark}
    </span>
  );
  const titled = (
    <>
      {lead || fold ? (
        <div data-sdk-part="section-header-lead" className={SECTION_TITLE_WITH_COUNT}>
          {heading}
          {counted && <SectionCount id={countId ?? `${titleId}-count`} count={total} label={countLabel} />}
          {markWord}
        </div>
      ) : (
        heading
      )}
      {fold?.summary}
    </>
  );
  const line = (
    <>
      {titled}
      {(end || actions) && (
        <div data-sdk-part="section-header-run" className={cn('ms-auto min-w-0 shrink-0 gap-3', ACC_TITLE_LINE_SLOT)}>
          {actions && (
            <div
              {...actionsData}
              data-sdk-part="section-header-actions"
              // Last on the line, the 36px icon buttons give back their 8px, so the last glyph ends on the 4px axis
              // while a labeled control after them keeps its box on the axis, as Builder Home's Agents line.
              // A folding section's last control is its chevron, which sets its own end inset.
              className={
                fold
                  ? cn('flex min-w-0 items-center justify-end gap-0.5', FOLD_REVEAL, actionsShown ? 'opacity-100' : FOLD_REST)
                  : cn('flex items-center gap-0.5', !end && '-me-2', actionsShown ? 'opacity-100' : SECTION_ACTIONS_REVEAL)
              }
            >
              {actions}
            </div>
          )}
          {end && (
            <div data-sdk-part="section-header-end" className="flex items-center gap-3">
              {end}
            </div>
          )}
        </div>
      )}
    </>
  );
  const rowProps = {
    ...rowData,
    'data-sdk-part': 'section-header-row',
    'data-section-title-row': '',
    // The fold ability, for the contract and a census: present only when the host passes the toggle.
    'data-sdk-fold': fold?.onToggle ? 'on' : undefined,
  };
  if (fold) {
    return entrance ? (
      <motion.div {...rowProps} variants={entrance.variants} custom={entrance.custom} className={FOLD_ROW}>
        {line}
      </motion.div>
    ) : (
      <div {...rowProps} className={FOLD_ROW}>
        {line}
      </div>
    );
  }
  return entrance ? (
    <motion.div {...rowProps} variants={entrance.variants} custom={entrance.custom} className={cn(ROW_GROUP, ACC_SECTION_TITLE_ROW)}>
      {line}
    </motion.div>
  ) : (
    <div {...rowProps} className={cn(ROW_GROUP, ACC_SECTION_TITLE_ROW)}>
      {line}
    </div>
  );
};

export interface SectionHeaderProps extends Omit<SectionTitleRowProps, 'titleId'> {
  /** The section's id; its title is `<id>-title`. */
  id: string;
  /**
   * The section is showing an empty state: drops the visible title
   * line, count, actions, and section gap while keeping the heading `sr-only` for `aria-labelledby`. Set automatically
   * when an `EmptyState` lockup mounts inside the section.
   */
  empty?: boolean;
  /**
   * For attention or action-queue sections: when `empty` is true,
   * omit the entire section (`null`) instead of rendering a header or placeholder line.
   */
  hideWhenEmpty?: boolean;
  children: React.ReactNode;
}

/**
 * The root's `data-sdk-variant`, so a page audit checks each look with its own contract (`treatmentApplies`): `empty`
 * when the section shows an empty-state lockup, `narrow` for the narrow level, `fold`
 * for a page section whose host passed the fold ability (`fold.onToggle`), none for a page section without it.
 */
const variantOf = (level: SectionHeaderLevel, fold: SectionTitleRowProps['fold'], empty: boolean) =>
  empty ? 'empty' : level === 'narrow' ? 'narrow' : fold?.onToggle ? 'fold' : undefined;

/**
 * A titled section: the title line, then the body one section gap under it. A section that folds is its own fold group
 * (`SECTION_FOLD_GROUP`), so its controls reveal on its hover as a host-owned folding section's do. When its body
 * mounts an `EmptyState` lockup (or `empty` is passed), the visible header hides; with
 * `hideWhenEmpty`, an empty attention/queue section renders nothing. A section that is
 * not added yet (a preview) carries the `mark` "Preview" at its title line's end; its host draws the dashed card edges
 * (`PREVIEW_EDGES`).
 */
export const SectionHeader: React.FC<SectionHeaderProps> = ({ id, level = 'page', empty = false, hideWhenEmpty = false, children, ...row }) => {
  const { hasEmpty, register } = useSectionEmptyHost();
  const isEmpty = Boolean(empty) || hasEmpty;
  if (empty && hideWhenEmpty) return null;
  const Heading = row.as ?? (level === 'narrow' ? 'h3' : 'h2');
  // Keep a folding section's header visible while it shows its folded summary so the person can expand it.
  const hideHeader = isEmpty && !row.fold?.summary;
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      data-sdk-pattern="section-header"
      data-sdk-level={level}
      data-sdk-variant={variantOf(level, row.fold, hideHeader)}
      className={cn(SECTION_HEADER_GROUP, row.fold && SECTION_FOLD_GROUP, 'min-w-0', hideHeader ? 'flex flex-col' : LOOKS[level].section)}
    >
      {hideHeader ? (
        <Heading id={`${id}-title`} data-sdk-part="section-header-title" className="sr-only">
          {row.title}
        </Heading>
      ) : (
        <SectionTitleRow titleId={`${id}-title`} level={level} {...row} />
      )}
      <SectionEmptyScope value={register}>{children}</SectionEmptyScope>
    </section>
  );
};

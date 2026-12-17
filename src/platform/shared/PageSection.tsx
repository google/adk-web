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

import React, { createContext, useContext, useLayoutEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { cardClass } from '../../ui/shared/motion.ts';
import { TimelineBlockContext } from '../../ui/shared/motion.ts';
import { DisclosureChevron, useReveal } from '../../ui/shared/Disclosure.tsx';
import { cn } from '../../lib/utils.ts';
import { ACC_FOCUS_RING, ACC_HOVER_LAYER } from '../../ui/shared/hoverInk.ts';
import { ACC_SECTION_BODY, ACC_SECTION_TITLE, ACC_TEXT_INSET_END, ACC_TEXT_INSET_START } from '../../ui/shared/calm/calm.ts';
import { ADK_CONTENT_DELAY } from './pageTiming.ts';
import { SectionCard } from '../../ui/shared/calm/SectionCard.tsx';
import { ACC_CARD_ROW } from '../../ui/shared/card.ts';
import { SkeletonBone, SkeletonLine } from '../../ui/feedback/Skeleton.tsx';
import { SectionEmptyScope, useSectionEmptyHost } from '../../sdk/patterns/section-header/SectionHeader.tsx';

export const SectionLevelContext = createContext<2 | 3>(2);
export const useSectionLevel = (): 2 | 3 => useContext(SectionLevelContext);

export interface SectionProps {
  id: string;
  title: string;
  /** Keeps the section heading for assistive tech only (`sr-only`), e.g. under a Manager Home group header. */
  titleHidden?: boolean;
  /** @deprecated Section titles carry no subtext; non-string interactive controls render in `end`. */
  caption?: React.ReactNode;
  /** A control at the title line's end. */
  end?: React.ReactNode;
  /**
   * `end` is a run of labeled controls (a segmented filter, delta pills): their words sit on the title's baseline, 12px
   * apart, and the run wraps under the title, right-aligned, when the line runs short.
   */
  endRun?: boolean;
  /** Folds from its title row (the dev UI's Rest of project and Deploy activity). */
  collapsible?: boolean;
  defaultOpen?: boolean;
  delay?: number;
  /** 3 for a section under another section's heading (Settings' Extensions); its title is Body L emphasized. */
  headingLevel?: 2 | 3;
  children: React.ReactNode;
}

const ADK_SECTION_RUN_ON_LINE = 'relative top-0.5 -my-2';

/** The title row of a section with an end run: wraps the run under the title when the line runs short. */
const AdkSectionRunRow: React.FC<{ title: React.ReactNode; end: React.ReactNode }> = ({ title, end }) => {
  const rowRef = useRef<HTMLDivElement>(null);
  const runRef = useRef<HTMLDivElement>(null);
  const [wrapped, setWrapped] = useState(false);
  useLayoutEffect(() => {
    const row = rowRef.current;
    const run = runRef.current;
    if (!row || !run) return;
    const check = () => {
      const heading = row.firstElementChild as HTMLElement | null;
      setWrapped(!!heading && heading.offsetHeight > 0 && run.offsetTop >= heading.offsetTop + heading.offsetHeight);
    };
    check();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(check);
    observer.observe(row);
    observer.observe(run);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={rowRef} className={cn('flex min-h-6 flex-wrap items-center justify-between gap-x-4 gap-y-3', ACC_TEXT_INSET_END)}>
      {title}
      <div ref={runRef} data-adk-section-run="" className={cn('ml-auto flex min-w-0 flex-wrap items-center justify-end gap-3', !wrapped && ADK_SECTION_RUN_ON_LINE)}>
        {end}
      </div>
    </div>
  );
};

/**
 * A page section: Headline S title, no count and no caption/subtext, 16px to the
 * content (`ACC_SECTION_BODY`). The title starts 4px in (`ACC_SECTION_TITLE`), and its line's `end` ends 4px in
 * (`ACC_TEXT_INSET_END`).
 */
export const Section: React.FC<SectionProps> = ({
  id,
  title,
  titleHidden = false,
  caption,
  end,
  endRun,
  collapsible,
  defaultOpen = true,
  delay = ADK_CONTENT_DELAY,
  headingLevel,
  children,
}) => {
  const [open, setOpen] = useState(defaultOpen);
  const { hasEmpty, register } = useSectionEmptyHost();
  const contextLevel = useSectionLevel();
  const level = headingLevel ?? contextLevel;
  const Heading = level === 3 ? 'h3' : 'h2';
  const reveal = useReveal();
  const expanded = !collapsible || open;
  // An illustrated EmptyState lockup in an open section hides its visible header.
  const hideHeader = titleHidden || (expanded && hasEmpty);
  const trailing = end ?? (typeof caption === 'string' ? undefined : caption);
  const hasTrailing = trailing !== undefined && trailing !== null && trailing !== false;
  const titleClass = hideHeader
    ? 'sr-only'
    : headingLevel === 3
      ? cn('body-large-emphasized text-ui-on-surface', ACC_TEXT_INSET_START)
      : ACC_SECTION_TITLE;
  return (
    <motion.section variants={cardClass} custom={delay} aria-labelledby={`${id}-title`} className="flex flex-col">
      {hideHeader ? (
        <Heading id={`${id}-title`} className="sr-only">
          {title}
        </Heading>
      ) : endRun && hasTrailing ? (
        <AdkSectionRunRow
          title={
            <Heading id={`${id}-title`} className={titleClass}>
              {title}
            </Heading>
          }
          end={trailing}
        />
      ) : (
        <div className={cn('flex min-h-6 items-center justify-between gap-4', ACC_TEXT_INSET_END)}>
          <Heading id={`${id}-title`} className={titleClass}>
            {collapsible ? (
              <button
                id={`${id}-toggle`}
                type="button"
                aria-expanded={open}
                aria-controls={`${id}-body`}
                onClick={() => setOpen((v) => !v)}
                className={cn('-mx-2 -my-1.5 flex h-9 items-center gap-1 rounded-full px-2 max-sm:h-auto max-sm:py-1.5 max-sm:text-left', ACC_HOVER_LAYER, ACC_FOCUS_RING)}
              >
                <span>{title}</span>
                <span className="flex size-6 items-center justify-center text-ui-on-surface">
                  <DisclosureChevron open={open} size={20} />
                </span>
              </button>
            ) : (
              title
            )}
          </Heading>
          {hasTrailing && <div className="-my-1.5 flex shrink-0 items-center">{trailing}</div>}
        </div>
      )}
      {/* initial={false}: the body arrives open with the page; only a toggle folds it. */}
      <AnimatePresence initial={false}>
        {expanded && (
          <motion.div key="body" id={`${id}-body`} {...(collapsible ? reveal : {})}>
            <TimelineBlockContext.Provider value>
              <SectionEmptyScope value={register}>
                {hideHeader ? children : <div className={ACC_SECTION_BODY}>{children}</div>}
              </SectionEmptyScope>
            </TimelineBlockContext.Provider>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.section>
  );
};

/** Bone lengths for a section's rows: a name and its value, varied from row to row so they read as words. */
const SECTION_ROW_BONES: readonly [number, number][] = [
  [176, 64],
  [136, 48],
  [208, 72],
  [152, 56],
  [120, 40],
];

/**
 * A page section while its content loads: its title line as `Section`
 * draws it (the title in its words: the page knows its sections before their data), then its body in the section card,
 * `rows` list rows (`ACC_CARD_ROW`, 40px) of a name and a value, each a bone whose glint starts a beat after the row
 * above. Decorative: the host's status names what is loading. `title` left out: a bone stands in for it too.
 * `children`: a body of the section's own skeleton (the Fleet map's squares) in place of the card of rows.
 */
export const SectionSkeleton: React.FC<{ id: string; title?: string; rows?: number; headingLevel?: 2 | 3; children?: React.ReactNode }> = ({
  id,
  title,
  rows = 3,
  headingLevel,
  children,
}) => {
  const contextLevel = useSectionLevel();
  const level = headingLevel ?? contextLevel;
  const Heading = level === 3 ? 'h3' : 'h2';
  return (
    <section aria-labelledby={title ? `${id}-title` : undefined} data-section-skeleton="" className="flex flex-col">
      <div className={cn('flex min-h-6 items-center justify-between gap-4', ACC_TEXT_INSET_END)}>
        {title ? (
          <Heading id={`${id}-title`} className={ACC_SECTION_TITLE}>
            {title}
          </Heading>
        ) : (
          <SkeletonLine className={ACC_SECTION_TITLE} width={160} />
        )}
      </div>
      <div className={ACC_SECTION_BODY}>
        {children ?? (
        <SectionCard innerClassName="flex flex-col">
          {Array.from({ length: rows }, (_, i) => {
            const [name, value] = SECTION_ROW_BONES[i % SECTION_ROW_BONES.length];
            return (
              <div key={i} className={cn(ACC_CARD_ROW, 'justify-between body-medium')}>
                <SkeletonBone width={name} delay={i * 60} />
                <SkeletonBone width={value} delay={i * 60 + 120} />
              </div>
            );
          })}
        </SectionCard>
        )}
      </div>
    </section>
  );
};

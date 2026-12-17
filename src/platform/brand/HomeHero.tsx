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
 * Home's hero: the product's mark over its full name, centred,
 * rendered inside `<h1>` on Home (`UnifiedHome`, the same for every view tab: Builder, Manager, a custom view, a pinned
 * extension), through `PageHeaderColumn`'s `hero`, and on full-page onboarding (`AccModeOnboarding`).
 *
 * The entrance follows the page's variant labels (`hidden` -> `visible`, from `UnifiedHome`'s root):
 * - the mark is drawn in place (`AccBrandMarkDrawn`) and answers hover/click
 * - each word of the name rises 20px out of its own mask clearing a 6px blur at 60ms stagger
 * When Home mounts behind full-page onboarding or during its post-pick wipe (`data-acc-onboarding` on `<html>`), Home's
 * copy mounts at rest (`settledBehindOnboarding`) so the gliding onboarding lockup hands off to it with zero redraw.
 */
import React, { useContext, useState } from 'react';
import { motion, MotionContext, useReducedMotion, type Transition, type Variants } from 'framer-motion';
import { ACC_EASE_GLIDE } from '../../ui/shared/motion.ts';
import { BrandMarkDrawn } from './BrandMarkDrawn.tsx';
import { BrandMark } from './brand.tsx';
import { useLogo } from './logo.ts';

/** The hero's gap, mark to name: 8px at a 36px title, so the mark's ink sits about one cap height over the name. */
export const ACC_HERO_GAP = 'gap-[0.2222em]';

/** The hero mark's size, baked. */
export const ACC_HERO_MARK_PX = 112;
const HERO_MARK = 'block size-[112px] max-w-none';
const WORD_START_S = 0.08;
const WORD_STAGGER_S = 0.06;
const WORD_S = 0.6;
const WORD_EASE = [0.22, 1, 0.36, 1] as const;

const clock = (duration: number, ease: Transition['ease'] = ACC_EASE_GLIDE): Transition => ({ duration, ease });

const wordsVariants: Variants = {
  hidden: {},
  visible: { transition: { delayChildren: WORD_START_S, staggerChildren: WORD_STAGGER_S } },
};

const wordVariants: Variants = {
  hidden: { opacity: 0, filter: 'blur(6px)', transform: 'translateY(20px)' },
  visible: { opacity: 1, filter: 'blur(0px)', transform: 'translateY(0px)', transition: clock(WORD_S, WORD_EASE) },
};

// A custom logo is drawn as it is: the mascot's draw-in and hover are the ADK mark's own.
const HeroMark: React.FC<{ draws: boolean; onboarding?: boolean }> = ({ draws, onboarding }) =>
  useLogo() ? (
    <BrandMark
      size={ACC_HERO_MARK_PX}
      className={HERO_MARK}
      data-acc-hero-mark=""
      data-onb-mark={onboarding ? '' : undefined}
    />
  ) : (
    <BrandMarkDrawn
      size={ACC_HERO_MARK_PX}
      className={HERO_MARK}
      draws={draws}
      data-acc-hero-mark=""
      data-onb-mark={onboarding ? '' : undefined}
    />
  );

export const HomeHero: React.FC<{ name: string; onboarding?: boolean }> = ({ name, onboarding = false }) => {
  const reduceMotion = useReducedMotion();
  const { initial } = useContext(MotionContext);
  const [settledBehindOnboarding] = useState(
    () => !onboarding && typeof document !== 'undefined' && document.documentElement.hasAttribute('data-acc-onboarding'),
  );
  const [draws] = useState(() => !reduceMotion && !settledBehindOnboarding && (onboarding || initial === 'hidden'));
  if (reduceMotion) {
    return (
      <>
        <HeroMark draws={false} onboarding={onboarding} />
        <span className="min-w-0 truncate max-sm:whitespace-normal max-sm:text-center" data-onb-title={onboarding ? '' : undefined}>
          {name}
        </span>
      </>
    );
  }
  return (
    <>
      <HeroMark draws={draws} onboarding={onboarding} />
      <span className="sr-only">{name}</span>
      <motion.span
        initial={settledBehindOnboarding ? false : undefined}
        animate={settledBehindOnboarding ? 'visible' : undefined}
        variants={wordsVariants}
        aria-hidden="true"
        className="flex whitespace-pre max-sm:flex-wrap max-sm:justify-center"
        data-acc-hero-name=""
        data-onb-title={onboarding ? '' : undefined}
      >
        {name
          .split(/(\s+)/)
          .filter(Boolean)
          .map((part, i) =>
            /^\s+$/.test(part) ? (
              <span key={i}>{part}</span>
            ) : (
              <span key={i} className="-mx-2 -mb-1 overflow-hidden px-2 pb-1">
                <motion.span variants={wordVariants} className="inline-block">
                  {part}
                </motion.span>
              </span>
            ),
          )}
      </motion.span>
    </>
  );
};

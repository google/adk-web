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

import React from 'react';
import { motion, type Variants } from 'framer-motion';
import { Icon } from '../../styles/Icons.tsx';
import { ACC_ROW_HOVER } from './hoverInk.ts';
import { cardClass, fadeItem, listStagger } from './motion.ts';

/**
 * The starter entrance on the page's clocks: rows 30ms apart (`listStagger`), each
 * fading over 200ms on the ease-out (`fadeItem`), or with travel the 8px transform-string rise (`cardClass`). The old
 * 70ms steps, 350ms rise and framer `y` read as slow.
 */
const LIST = listStagger;
const ITEM = cardClass;
/** Fade only: for a list that appears because the user switched sessions, where nothing travels. */
const ITEM_FADE = fadeItem;

interface AccStarterPromptsProps {
  /** DOM id prefix: each row is `${idPrefix}-${index}`. */
  idPrefix: string;
  prompts: string[];
  /** A pick: the Playground fills the chat box for editing, the test session sends. */
  onPick: (prompt: string) => void;
  /**
   * Variants a parent drives (the Playground passes its page's grid and text variants). Without
   * them the list plays its own entrance when it mounts.
   */
  variants?: { list: Variants; item: Variants; custom?: unknown };
  /**
   * `false`: the rows fade in place, no rise (the ADK Playground, where the list comes and goes as
   * the user switches sessions).
   */
  travel?: boolean;
  className?: string;
}

/**
 * The starter prompts: no title, a left-aligned list pinned just above the chat box, each row
 * the prompt-suggestion arrow (`prompt_suggestion`) in muted ink and the prompt in Body M on one line. Hover
 * paints the state layer over the whole row; the arrow and the prompt keep their ink (AGENTS.md "Hover: highlight the container,
 * never underline"). What a pick does is the page's call (`onPick`).
 */
export const StarterPrompts: React.FC<AccStarterPromptsProps> = ({ idPrefix, prompts, onPick, variants, travel = true, className }) => (
  <motion.ul
    variants={variants?.list ?? LIST}
    custom={variants?.custom}
    {...(variants ? {} : { initial: 'hidden', animate: 'visible' })}
    className={className ?? 'flex flex-col pb-2'}
  >
    {prompts.map((prompt, i) => (
      <motion.li key={prompt} variants={variants?.item ?? (travel ? ITEM : ITEM_FADE)}>
        <button
          id={`${idPrefix}-${i}`}
          type="button"
          onClick={() => onPick(prompt)}
          className={`${ACC_ROW_HOVER} relative flex w-full items-center gap-3 px-2 py-2 text-left`}
        >
          <Icon size={20} className="shrink-0 text-ui-on-surface-variant">prompt_suggestion</Icon>
          <span className="body-medium truncate text-ui-on-surface">{prompt}</span>
        </button>
      </motion.li>
    ))}
  </motion.ul>
);

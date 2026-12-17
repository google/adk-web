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

import React, { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Icon } from '../../../styles/Icons.tsx';
import { CODE_FONT_FAMILY } from '../../code/codeFont.ts';
import { DisclosureChevron, useReveal } from '../Disclosure.tsx';
import { ACC_ROW_HOVER } from '../hoverInk.ts';
import { PANEL_ROW_INSET, PANEL_ROW_PAD, PANEL_STACK_BOX } from './PanelSection.tsx';

const cn = (...classes: (string | undefined | null | false)[]) => classes.filter(Boolean).join(' ');

interface PanelFactRowProps {
  id?: string;
  /** A 20px leading glyph (a ligature or a node). Rows in one list all lead with one, or none do. */
  icon?: string | React.ReactNode;
  /** What the value is ("Instruction", "Traffic"), in Body M. */
  label: string;
  /** The value at the line's end, in Body S muted (code in Google Sans Code); it truncates before the label does. */
  value?: React.ReactNode;
  /** The value is code: a model id, a revision, a state value. */
  mono?: boolean;
  /**
   * More than the line holds (a long image digest, a nested state value): the row becomes a fold, its chevron in the
   * end slot, and opens this under it on the content edges. While open the block is the value, so the line shows none.
   */
  detail?: React.ReactNode;
}

const ROW = cn('flex w-full min-w-0 items-center gap-2 text-left', PANEL_ROW_INSET, PANEL_ROW_PAD);

/**
 * A fact row in the card panel: a label and its value on one line, the
 * Playground State row's anatomy. The optional 20px glyph, 8px, the label in Body M (it keeps its width up to 60%),
 * then the value at the line's end in Body S muted, then a 20px slot, empty unless the row folds, so every value in a
 * panel ends on one edge with the entry rows' values (`PanelEntryRow`), before their chevron. A plain row does
 * nothing on hover; a row with `detail` is the fold's button and lights as a row.
 */
export const PanelFactRow: React.FC<PanelFactRowProps> = ({ id, icon, label, value, mono, detail }) => {
  const [open, setOpen] = useState(false);
  const reveal = useReveal();
  const line = (
    <>
      {icon !== undefined && (
        <span aria-hidden className="flex size-5 shrink-0 items-center justify-center text-ui-on-surface">
          {typeof icon === 'string' ? <Icon size={20}>{icon}</Icon> : icon}
        </span>
      )}
      <span className="min-w-0 max-w-[60%] shrink-0 truncate body-medium text-ui-on-surface">{label}</span>
      <span
        data-panel-fact-value=""
        className={cn(
          'min-w-0 flex-1 truncate text-right tabular-nums text-ui-on-surface-variant',
          mono ? 'text-[13px] leading-5' : 'body-small',
        )}
        style={mono ? { fontFamily: CODE_FONT_FAMILY } : undefined}
      >
        {detail && open ? null : value}
      </span>
    </>
  );
  if (!detail) {
    return (
      <div id={id} data-panel-fact-row="" className={ROW}>
        {line}
        <span aria-hidden className="size-5 shrink-0" />
      </div>
    );
  }
  return (
    <div data-panel-fact-row="">
      <button
        id={id}
        type="button"
        aria-expanded={open}
        aria-controls={id ? `${id}-detail` : undefined}
        onClick={() => setOpen((was) => !was)}
        className={cn(ACC_ROW_HOVER, ROW)}
      >
        {line}
        <DisclosureChevron open={open} className="shrink-0 text-ui-on-surface-variant" />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div key="detail" id={id ? `${id}-detail` : undefined} {...reveal}>
            {/* On the content edges, 4px under its row and 8px over the next. */}
            <div className={cn('pb-2 pt-1', PANEL_STACK_BOX)}>{detail}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

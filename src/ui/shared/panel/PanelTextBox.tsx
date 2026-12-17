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

import React, { useLayoutEffect, useRef, useState } from 'react';
import { Icon } from '../../../styles/Icons.tsx';
import { Tooltip } from '../../tooltip/Tooltip.tsx';

const cn = (...classes: (string | undefined | null | false)[]) => classes.filter(Boolean).join(' ');

interface PanelTextBoxProps {
  /** Prefix for DOM ids (`${id}-text`, `${id}-toggle`). */
  id: string;
  text: string;
  /** Lines shown while folded. */
  lines?: number;
  /** The chevron's tooltip and name while folded ("Show full instruction") and while open ("Show less"). */
  moreLabel: string;
  lessLabel: string;
}

/**
 * A long text in the card panel, such as an agent's instruction: a surface-dim box on the
 * content edges, Body S, folded to `lines`. Text past that opens as the prompt bubble does (`PromptBubble`): a 32 x 22
 * chevron pill in the box's bottom corner, turned up while open, its words in its tooltip, never a text button.
 * The box measures its text, so a short one shows no chevron.
 */
export const PanelTextBox: React.FC<PanelTextBoxProps> = ({ id, text, lines = 4, moreLabel, lessLabel }) => {
  const textRef = useRef<HTMLParagraphElement>(null);
  const [overflowing, setOverflowing] = useState(false);
  const [open, setOpen] = useState(false);

  useLayoutEffect(() => {
    const el = textRef.current;
    if (!el || open) return;
    const measure = () => setOverflowing(el.scrollHeight > el.clientHeight + 1);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [text, open]);

  const label = open ? lessLabel : moreLabel;
  return (
    <div className="flex w-full flex-col rounded-small bg-ui-surface-dim p-3">
      <p
        ref={textRef}
        id={`${id}-text`}
        className="whitespace-pre-wrap break-words body-small text-ui-on-surface"
        style={open ? undefined : { display: '-webkit-box', WebkitLineClamp: lines, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}
      >
        {text}
      </p>
      {(overflowing || open) && (
        <Tooltip content={label}>
          <button
            id={`${id}-toggle`}
            type="button"
            aria-expanded={open}
            aria-controls={`${id}-text`}
            aria-label={label}
            onClick={() => setOpen((was) => !was)}
            className="relative mt-1 grid h-[22px] w-8 shrink-0 place-items-center self-end overflow-hidden rounded-full bg-ui-surface-bright text-ui-on-surface ui-state-layer focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface"
          >
            <Icon
              size={20}
              className={cn('transition-transform duration-short4 ease-standard motion-reduce:transition-none', open && 'rotate-180')}
            >
              keyboard_arrow_down
            </Icon>
          </button>
        </Tooltip>
      )}
    </div>
  );
};

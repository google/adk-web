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

// The user prompt in every thread, after the UI kit "Prompt" bubble
// (UI kit/components/chat): a right-aligned surface-dim block that collapses
// past five lines behind a chevron. Sized by the chat treatment in
// chatStyles.ts. Composed here instead of rendering `prompt/Prompt.tsx`, whose
// hover action row reserves height under every bubble and whose Copy action
// offers "Start new chat", which leaves the page.
import React, { useEffect, useRef, useState } from 'react';
import { Icon } from '../../styles/Icons.tsx';
import { Tooltip } from '../tooltip/Tooltip.tsx';
import { BUTTON_SHOW_LESS, BUTTON_SHOW_MORE } from '../../copy.ts';
import { CHAT_LINE_HEIGHT, CHAT_TEXT, PROMPT_BUBBLE, PROMPT_CLAMP_LINES } from './chatStyles.ts';

/**
 * Marks a turn in a thread: every sent `PromptBubble` carries it, a queued one ("Up next") does not.
 */
export const ACC_TURN_ATTR = 'data-acc-turn';

const CLAMP_HEIGHT = PROMPT_CLAMP_LINES * CHAT_LINE_HEIGHT;
/** Short prompts with fewer than five lines cannot overflow the 5-line clamp at any supported viewport width. */
const SHORT_PROMPT_CHARS = 60;

const cn = (...classes: (string | false | null | undefined)[]) => classes.filter(Boolean).join(' ');

const mayOverflowClamp = (text: string): boolean => {
  if (text.length >= SHORT_PROMPT_CHARS) return true;
  let newlines = 0;
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 10 && ++newlines >= PROMPT_CLAMP_LINES) return true;
  }
  return false;
};

// One shared ResizeObserver + read-before-write batcher so many bubbles never force N synchronous layouts.
type OverflowSetter = (overflowing: boolean) => void;
const observedSetters = new Map<Element, OverflowSetter>();
const pendingElements = new Set<Element>();
let sharedObserver: ResizeObserver | null = null;
let flushFrame: number | null = null;

function flushOverflowReads(): void {
  flushFrame = null;
  if (pendingElements.size === 0) return;
  const results: [OverflowSetter, boolean][] = [];
  for (const el of pendingElements) {
    const set = observedSetters.get(el);
    if (!set) continue;
    results.push([set, el.scrollHeight > CLAMP_HEIGHT + 1]);
  }
  pendingElements.clear();
  for (const [set, next] of results) set(next);
}

function scheduleOverflowRead(el: Element): void {
  pendingElements.add(el);
  if (flushFrame !== null) return;
  if (typeof requestAnimationFrame === 'function') {
    flushFrame = requestAnimationFrame(flushOverflowReads);
  } else {
    flushFrame = 0;
    queueMicrotask(flushOverflowReads);
  }
}

function observeOverflow(el: Element, set: OverflowSetter): () => void {
  observedSetters.set(el, set);
  if (typeof ResizeObserver !== 'undefined') {
    if (!sharedObserver) {
      sharedObserver = new ResizeObserver((entries) => {
        for (const entry of entries) scheduleOverflowRead(entry.target);
      });
    }
    sharedObserver.observe(el);
  }
  scheduleOverflowRead(el);
  return () => {
    observedSetters.delete(el);
    pendingElements.delete(el);
    sharedObserver?.unobserve(el);
  };
}

interface PromptBubbleProps {
  text: string;
  /** Stable id for the collapse toggle, so tests and a11y tools can target it. */
  id?: string;
  className?: string;
  /**
   * A sent turn (default): marked with `ACC_TURN_ATTR`.
   * False for a prompt that's only queued ("Up next").
   */
  turn?: boolean;
}

export const PromptBubble: React.FC<PromptBubbleProps> = ({ text, id, className, turn = true }) => {
  const textRef = useRef<HTMLParagraphElement>(null);
  const canOverflow = mayOverflowClamp(text);
  const [measuredOverflow, setMeasuredOverflow] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const overflowing = canOverflow && measuredOverflow;

  useEffect(() => {
    const el = textRef.current;
    if (!el || !canOverflow) return;
    return observeOverflow(el, setMeasuredOverflow);
  }, [text, canOverflow]);

  return (
    <div className={cn(PROMPT_BUBBLE, className)} {...(turn ? { [ACC_TURN_ATTR]: '' } : {})}>
      <p ref={textRef} className={cn('whitespace-pre-wrap break-words', CHAT_TEXT, canOverflow && !expanded && 'line-clamp-5')}>
        {text}
      </p>
      {overflowing && (
        // Icon-only, so it names itself in the kit tooltip: what a press does now.
        <Tooltip content={expanded ? BUTTON_SHOW_LESS : BUTTON_SHOW_MORE}>
          <button
            type="button"
            id={id ? `${id}-toggle` : undefined}
            aria-expanded={expanded}
            aria-label={expanded ? BUTTON_SHOW_LESS : BUTTON_SHOW_MORE}
            onClick={() => setExpanded((e) => !e)}
            className="relative float-right mt-1 grid h-[22px] w-8 place-items-center overflow-hidden rounded-full bg-ui-surface-bright text-ui-on-surface ui-state-layer focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface"
          >
            <Icon
              size={20}
              className={cn('transition-transform duration-short4 ease-standard motion-reduce:transition-none', expanded && 'rotate-180')}
            >
              keyboard_arrow_down
            </Icon>
          </button>
        </Tooltip>
      )}
    </div>
  );
};

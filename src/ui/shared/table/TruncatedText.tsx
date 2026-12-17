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

import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { cn } from '../../../lib/utils.ts';
import { bindLayer } from '../../../sdk/core/popups/bindLayer.ts';
import { Tooltip } from '../../tooltip/Tooltip.tsx';
import { ACC_CELL_TRUNCATE } from './Table.tsx';

/**
 * One line of cell text that ends in an ellipsis when the column runs short, its whole text in the kit `Tooltip` once
 * it is cut (never a native `title`). While it is cut
 * the text is a Tab stop, so the keyboard reaches the tooltip as the pointer does (WCAG 2.1.1, 1.4.13); whole, it is
 * plain text. `tip` replaces the tooltip's text when the cut value needs more words (a project's region).
 *
 * In a row that is itself the Tab stop (a trace row that opens the trace), pass `focusable={false}` so the cut text adds
 * no stop, and `open` while the row has focus, so the keyboard still reads the whole text (the Traces table's asked
 * cell). That tip keeps the tooltip rules: it holds the page's one tooltip slot, so a
 * hovered tip or a hover card takes it down and it takes theirs down; Escape and a scroll take it down at once, focus
 * staying on the row; it shows again the next time the row takes focus. One owner for every cut cell (F3c request 5).
 *
 * The SDK owner is the `truncated-text` pattern (`src/sdk/patterns/truncated-text/`): screens import it from there, with
 * its contract and docs. The code stays here because the pattern draws the kit `Tooltip`, and the kit may not import
 * the patterns tier; the span carries `data-sdk-pattern="truncated-text"` for `checkTreatment`.
 */
export type TruncatedTextProps = {
  text: string;
  tip?: string;
  id?: string;
  className?: string;
  /** Optional `data-*` attributes attached to the truncated text span. */
  data?: Record<string, string | undefined>;
  /** Cut text is a Tab stop. False in a row that is its own Tab stop. Defaults to true. */
  focusable?: boolean;
  /** Shows the tooltip now while the text is cut (the row around it has focus). */
  open?: boolean;
};

export const TruncatedText: React.FC<TruncatedTextProps> = ({ text, tip, id, className, data, focusable = true, open }) => {
  const ref = useRef<HTMLSpanElement>(null);
  const [cut, setCut] = useState(false);
  // Taken down by Escape, a scroll, an outside press or another tip while the row keeps focus; back once `open` ends.
  const [dismissed, setDismissed] = useState(false);
  if (!open && dismissed) setDismissed(false);
  const shown = !!open && cut && !dismissed;
  const tipId = `${useId()}-tip`;
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setCut(el.scrollWidth > el.clientWidth + 1);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [text]);
  // While shown: controlled `<Tooltip open>` claims the page's one hover/tooltip slot itself; bind a layer in the
  // popup stack so one Escape takes this tip down and nothing beneath it (the tip's popup may mount a frame late).
  useEffect(() => {
    if (!shown) return undefined;
    let unbind: (() => void) | null = null;
    const bind = () => {
      const popup = document.getElementById(tipId);
      if (!popup) return false;
      unbind = bindLayer(popup, {
        closeOnOutsidePress: false,
        anchor: () => ref.current,
        onDismiss: (reason) => {
          if (reason === 'escape-key') setDismissed(true);
        },
      });
      return true;
    };
    const frame = bind() ? 0 : window.requestAnimationFrame(() => void bind());
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      unbind?.();
    };
  }, [shown, tipId]);
  return (
    <Tooltip
      id={tipId}
      content={tip ?? text}
      placement="top"
      disabled={!cut}
      open={shown ? true : undefined}
      onOpenChange={(next) => {
        if (!next) setDismissed(true);
      }}
    >
      <span
        ref={ref}
        id={id}
        {...data}
        data-sdk-pattern="truncated-text"
        data-truncated={cut ? '' : undefined}
        tabIndex={cut && focusable ? 0 : undefined}
        className={cn(ACC_CELL_TRUNCATE, className)}
      >
        {text}
      </span>
    </Tooltip>
  );
};

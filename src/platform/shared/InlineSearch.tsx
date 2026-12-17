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
 * UI kit inline search: a 36px bordered pill on surface-bright, the 16px muted glyph 12px in, Body M; Clear only with
 * a query. Clear hands focus back to the field, since it leaves with the words. Escape with words empties the field and
 * goes no further (a drawer or dialog around it stays); Escape on an empty field is the page's or the layer's. One owner
 * for every field that filters
 * a page or a panel, the page header's search included (`AdkHeaderSearch`, open at rest).
 * `AdkPage.tsx` re-exports it.
 */
import React, { useImperativeHandle, useRef } from 'react';
import { Icon } from '../../styles/Icons.tsx';
import { Tooltip } from '../../ui/tooltip/Tooltip.tsx';
import { cn } from '../../lib/utils.ts';
import { isComposing } from '../../sdk/core/kernel/events.ts';
import { isSubmitKey } from '../../sdk/core/text/enterKey.ts';
import { ADK_PAGE_SEARCH_CLEAR } from '../../copy.ts';

export const InlineSearch: React.FC<{
  id: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  /** Accessible name for the input when it should carry more scope than the ghost text (`placeholder`). */
  ariaLabel?: string;
  onSubmit?: () => void;
  icon?: string;
  className?: string;
  /** A panel's search: the field fills its column, its glyph and words 10px apart and 10px in. */
  fill?: boolean;
  /**
   * The field takes its host's width instead of its own 280px, with the standard insets: the page header's search, whose
   * host gives up width before the page title does.
   */
  fluid?: boolean;
  /** Keys the host handles first (the panel's ArrowDown into its results); a handled key calls `preventDefault`. */
  onKeyDown?: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  inputRef?: React.Ref<HTMLInputElement>;
}> = ({ id, value, onChange, placeholder, ariaLabel, onSubmit, icon = 'search', className, fill = false, fluid = false, onKeyDown, inputRef }) => {
  const input = useRef<HTMLInputElement | null>(null);
  // The host's handle on the field (the Builder panel focuses it after the collapsed search row opens the panel).
  useImperativeHandle(inputRef, () => input.current as HTMLInputElement, []);
  return (
    <label
      className={cn(
        'flex h-9 shrink-0 cursor-text items-center rounded-full border border-ui-on-surface-low bg-ui-surface-bright',
        fill ? 'w-full gap-2.5 pl-2.5' : fluid ? 'w-full gap-2 pl-3' : 'w-[280px] gap-2 pl-3',
        value ? 'pr-1' : 'pr-3',
        'transition-colors duration-short3 ease-standard hover:border-ui-on-surface-variant focus-within:!border-ui-on-surface',
        className,
      )}
    >
      <Icon size={16} className="shrink-0 text-ui-on-surface-variant" aria-hidden>
        {icon}
      </Icon>
      <input
        ref={input}
        id={id}
        type="text"
        // A search field to assistive technology; `type="search"` would add the browser's own clear button.
        role="searchbox"
        // With words in it, the field keeps its Escape (it clears them) and a layer around it (a drawer, a dialog)
        // waits for the next one, as the command bar does (overlays m-02, lead default).
        data-sdk-own-escape={value ? '' : undefined}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          onKeyDown?.(e);
          // Escape and Enter belong to an input method while it composes (cancel, confirm a candidate).
          if (e.defaultPrevented || isComposing(e)) return;
          if (e.key === 'Escape') onChange('');
          if (isSubmitKey(e)) onSubmit?.();
        }}
        placeholder={placeholder}
        aria-label={ariaLabel ?? placeholder}
        className="h-full min-w-0 flex-1 bg-transparent body-medium text-ui-on-surface outline-none placeholder:text-ui-on-surface-variant"
      />
      {value && (
        // Icon-only, so it names itself in the kit tooltip.
        <Tooltip content={ADK_PAGE_SEARCH_CLEAR}>
          <button
            id={`${id}-clear`}
            type="button"
            aria-label={ADK_PAGE_SEARCH_CLEAR}
            onClick={() => {
              onChange('');
              input.current?.focus();
            }}
            className="ui-state-layer relative flex size-6 shrink-0 items-center justify-center rounded-full text-ui-on-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface"
          >
            <Icon size={16}>close</Icon>
          </button>
        </Tooltip>
      )}
    </label>
  );
};

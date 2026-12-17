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

import React, { useId, useState } from 'react';
import { cn } from '../../lib/utils.ts';
import { CODE_FONT_FAMILY } from '../code/codeFont.ts';
import { HeaderIconButton } from './HeaderIconButton.tsx';
import { canHighlight, highlightLines } from './codeHighlight.tsx';
import { ACC_TEXT_ACTION } from './hoverInk.ts';
import { LABEL_COPIED, TOOLTIP_COPY_CODE, TRACES_SNIPPET_COLLAPSE, TRACES_SNIPPET_EXPAND, TRACES_SNIPPET_NO_WRAP, TRACES_SNIPPET_WRAP } from '../../copy.ts';

/** A bounded snippet shows this many lines before Expand (20px lines, 240px). */
const BOUNDED_LINES = 12;

/**
 * A read-only snippet: a header with its language (or file name) and Copy, then the code in the
 * product's code palette (`shared/accCodeHighlight`).
 *
 * Laid out like the UI kit code block (title and Copy in a header on the block's own fill, no
 * divider), at the shared code metrics: Google Sans Code (`CODE_FONT_FAMILY`, not the
 * `font-google-code` class, which resolves to Google Sans Code) at 13/20, 16px in from the sides.
 * Light mode is the white block with a hairline and the light `code-light-*` palette (AA on
 * white), like the response code blocks; dark mode is the UI kit code background with
 * the `code-*` palette it was tuned for.
 */
export const GetCodeSnippet: React.FC<{
  code: string;
  /** Grammar for the colour, e.g. "python", "javascript", "shell" (`canHighlight`). */
  language: string;
  /** The header's label: the language, or a file name for a whole file. Defaults to `language`. */
  label?: string;
  /** For output of any length (tool results): a wrap toggle, and a height cap with Expand. */
  bounded?: boolean;
  /** Wrap long lines instead of horizontal scroll (for single-line commands inside narrow containers or dialogs). */
  wrap?: boolean;
}> = ({ code, language, label = language, bounded = false, wrap: defaultWrap = false }) => {
  const id = `get-code-snippet-${useId().replace(/:/g, '')}`;
  const [copied, setCopied] = useState(false);
  const [wrapOverride, setWrapOverride] = useState<boolean | null>(null);
  const wrap = wrapOverride ?? defaultWrap;
  const [expanded, setExpanded] = useState(false);
  const rows = canHighlight(language) ? highlightLines(code, language) : code.split('\n').map((line) => [line]);

  const tall = bounded && (rows.length > BOUNDED_LINES || code.length > 800);
  const handleCopy = () => {
    navigator.clipboard?.writeText(code).then(
      () => {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2000);
      },
      () => {
        /* no-op: clipboard unavailable */
      },
    );
  };

  return (
    <div
      id={id}
      role="group"
      aria-label={label}
      className="overflow-hidden rounded-large border border-ui-on-surface-low bg-ui-surface-bright dark:bg-[var(--sys-color-code-background)]"
    >
      {/* 40px header: the label on the code's 16px inset, Copy as a 32px button 4px from the edge. */}
      <div className="flex h-10 items-center justify-between gap-2 pl-4 pr-1">
        <span className="min-w-0 truncate body-small text-ui-on-surface-variant">{label}</span>
        <span className="flex shrink-0 items-center">
          {bounded && (
            <HeaderIconButton id={`${id}-wrap`} icon="wrap_text" label={wrap ? TRACES_SNIPPET_NO_WRAP : TRACES_SNIPPET_WRAP} pressed={wrap} onClick={() => setWrapOverride(!wrap)} />
          )}
          <HeaderIconButton
            id={`${id}-copy`}
            icon={copied ? 'check' : 'content_copy'}
            label={TOOLTIP_COPY_CODE}
            tooltip={copied ? LABEL_COPIED : undefined}
            onClick={handleCopy}
          />
        </span>
        <span className="sr-only" aria-live="polite">
          {copied ? LABEL_COPIED : ''}
        </span>
      </div>
      <pre
        id={`${id}-code`}
        className={cn('scroll-thin px-4 pb-3', wrap ? 'overflow-x-hidden whitespace-pre-wrap break-words' : 'overflow-x-auto', tall && !expanded && 'max-h-60 overflow-y-auto')}
      >
        <code
          className="block text-[13px] leading-5 text-[color:var(--sys-color-code-light-primary-text)] dark:text-[color:var(--sys-color-code-primary-text)]"
          style={{ fontFamily: CODE_FONT_FAMILY }}
        >
          {/* Real newlines between the coloured lines, so selecting and copying keeps them. */}
          {rows.map((row, i) => (
            <React.Fragment key={i}>
              {i > 0 && '\n'}
              {row}
            </React.Fragment>
          ))}
        </code>
      </pre>
      {tall && (
        <div className="px-4 pb-2">
          <button id={`${id}-expand`} type="button" aria-expanded={expanded} className={ACC_TEXT_ACTION} onClick={() => setExpanded((v) => !v)}>
            {expanded ? TRACES_SNIPPET_COLLAPSE : TRACES_SNIPPET_EXPAND}
          </button>
        </div>
      )}
    </div>
  );
};

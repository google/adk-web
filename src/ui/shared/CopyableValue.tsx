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

import React, { useEffect, useId, useState } from 'react';
import { cn } from '../../lib/utils.ts';
import { TruncatedText } from './table/TruncatedText.tsx';
import { CODE_FONT_FAMILY } from '../code/codeFont.ts';
import { Tooltip } from '../tooltip/Tooltip.tsx';
import { HeaderIconButton } from './HeaderIconButton.tsx';

export interface CopyableValueProps {
  id?: string;
  copyButtonId?: string;
  value: string;
  displayText?: string;
  href?: string;
  mono?: boolean;
  copyLabel: string;
  copiedLabel: string;
  className?: string;
}

const COPY_RESET_MS = 2000;

/** Truncated value (optional link or monospace code face) paired with an inline copy button. */
export const CopyableValue: React.FC<CopyableValueProps> = ({
  id,
  copyButtonId,
  value,
  displayText,
  href,
  mono = false,
  copyLabel,
  copiedLabel,
  className,
}) => {
  const [copied, setCopied] = useState(false);
  const generatedCopyId = `${useId()}-copy`;
  const buttonId = copyButtonId ?? generatedCopyId;

  useEffect(() => {
    if (!copied) return undefined;
    const timer = window.setTimeout(() => setCopied(false), COPY_RESET_MS);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const safeHref = href && /^https?:\/\//i.test(href) ? href : undefined;
  const shown = displayText ?? value;
  const hasShortDisplay = shown !== value;
  const textFaceClass = mono ? 'text-[13px] leading-5' : undefined;
  const linkClass =
    'min-w-0 truncate text-[color:var(--sys-color-accent-fixed)] transition-opacity duration-short3 ease-standard hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ui-on-surface focus-visible:ring-offset-2 rounded-extra-small';

  let content: React.ReactNode;
  if (hasShortDisplay) {
    content = (
      <Tooltip content={value} placement="top">
        {safeHref ? (
          <a
            id={id}
            href={safeHref}
            target="_blank"
            rel="noopener noreferrer"
            className={cn(linkClass, textFaceClass)}
            style={mono ? { fontFamily: CODE_FONT_FAMILY } : undefined}
          >
            {shown}
          </a>
        ) : (
          <span
            id={id}
            tabIndex={0}
            className={cn('min-w-0 truncate', textFaceClass)}
            style={mono ? { fontFamily: CODE_FONT_FAMILY } : undefined}
          >
            {shown}
          </span>
        )}
      </Tooltip>
    );
  } else if (safeHref) {
    content = (
      <a
        href={safeHref}
        target="_blank"
        rel="noopener noreferrer"
        className={cn(linkClass, 'inline-flex max-w-full')}
      >
        <TruncatedText
          id={id}
          text={value}
          focusable={false}
          className={cn(textFaceClass, 'text-[color:var(--sys-color-accent-fixed)]')}
        />
      </a>
    );
  } else {
    content = (
      <span style={mono ? { fontFamily: CODE_FONT_FAMILY } : undefined} className="min-w-0 max-w-full inline-flex">
        <TruncatedText id={id} text={value} className={textFaceClass} />
      </span>
    );
  }

  return (
    <span className={cn('inline-flex min-w-0 max-w-full items-center gap-1', className)}>
      {content}
      <HeaderIconButton
        id={buttonId}
        className="-my-2 shrink-0"
        icon={copied ? 'check' : 'content_copy'}
        label={copied ? copiedLabel : copyLabel}
        onClick={() => {
          void navigator.clipboard?.writeText(value).catch(() => {});
          setCopied(true);
        }}
      />
    </span>
  );
};

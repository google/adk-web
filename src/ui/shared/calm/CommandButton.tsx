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
 * The command twin without the clutter (calm density, AGENTS.md "Calm density" rule 5). Every step, check and fix keeps
 * its `agents-cli` command, but as one muted 36px icon button at the end of the action it mirrors, not a code block in
 * the page. Its tooltip shows the whole command in code type, so a developer reads it before copying; a press copies it
 * and the tooltip says so. Linear and Apple both keep secondary actions one gesture away instead of always on screen
 * (research/oct23/linear.md, apple.md); the values stay UI kit (the header icon button's 36px and 20px muted glyph).
 */
import React, { useEffect, useState } from 'react';
import { CODE_FONT_FAMILY } from '../../code/codeFont.ts';
import { HeaderIconButton } from '../HeaderIconButton.tsx';
import {
  ACC_CALM_COPIED,
  ACC_CALM_COPY_COMMAND,
} from '../../../copy.ts';

interface AccCommandButtonProps {
  id: string;
  command: string;
  /** Accessible name; defaults to "Copy agents-cli command". */
  label?: string;
  /** What the tooltip says instead of the command: a prose prompt names itself rather than show 600 characters in code. */
  tooltip?: React.ReactNode;
  /**
   * `quiet` (default): the muted icon button. `tonal`: the surface-dim circle with the glyph in ink, for the one action a
   * row leads to, such as the Manifest empty state's Copy command (`AccHeaderIconButton`'s `tone`).
   */
  tone?: 'quiet' | 'tonal';
  className?: string;
  'data-o22-mark'?: string;
}

/**
 * The one copy-and-confirm owner: copies `command` to the clipboard, holds `copied` for 1.6s, and announces "Copied" in
 * a polite live region. Shared by `AccCommandButton` (icon-only twins) and a labeled copy CTA (`ManifestSection`).
 */
export function useCommandCopy(command: string) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = window.setTimeout(() => setCopied(false), 1600);
    return () => window.clearTimeout(t);
  }, [copied]);
  const copy = () => {
    void navigator.clipboard?.writeText(command);
    setCopied(true);
  };
  const live = (
    <span className="sr-only" aria-live="polite">
      {copied ? ACC_CALM_COPIED : ''}
    </span>
  );
  return { copied, copy, live };
}

export const CommandButton: React.FC<AccCommandButtonProps> = ({
  id,
  command,
  label = ACC_CALM_COPY_COMMAND,
  tooltip,
  tone,
  className,
  ...rest
}) => {
  const { copied, copy, live } = useCommandCopy(command);
  const commandTip =
    tooltip !== undefined ? (
      tooltip
    ) : (
      <span className="block max-w-[420px] whitespace-pre-wrap text-[13px] leading-5 [overflow-wrap:anywhere]" style={{ fontFamily: CODE_FONT_FAMILY }}>
        {command}
      </span>
    );
  return (
    <>
      <HeaderIconButton
        id={id}
        icon="content_copy"
        label={label}
        tone={tone}
        className={className}
        data-o22-mark={rest['data-o22-mark']}
        tooltip={copied ? ACC_CALM_COPIED : commandTip}
        onClick={copy}
      />
      {live}
    </>
  );
};

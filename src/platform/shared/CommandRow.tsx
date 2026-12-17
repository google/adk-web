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
import { Icon } from '../../styles/Icons.tsx';
import { Tooltip } from '../../ui/tooltip/Tooltip.tsx';
import { cn } from '../../lib/utils.ts';
import {
  ACC_CALM_COPIED,
  ACC_HV2_COPY_COMMAND,
} from '../../copy.ts';
import { useCommandCopy } from '../../ui/shared/calm/CommandButton.tsx';
import { CODE_FONT_FAMILY } from '../../ui/code/codeFont.ts';

const COMMAND_TOOLTIP_MIN_LEN = 56;

export interface CommandRowProps {
  id: string;
  command: string;
  copyText?: string;
  label?: string;
  className?: string;
  /** Connected fill: `accent` on empty states (lone committing action); `tonal` inside dialogs. */
  tone?: 'accent' | 'tonal';
  kind?: 'cli' | 'prompt';
  agent?: string;
  source?: string;
}

/**
 * Streamlined CLI CTA: renders one interactive 36px tonal pill button pairing
 * `Copy command` + `content_copy` (flipping to `check` + `Copied` with zero width shift) with the monospace command.
 */
export const CommandRow: React.FC<CommandRowProps> = ({
  id,
  command,
  copyText,
  label,
  className,
}) => {
  const resolvedCommand = copyText ?? command;
  const { copied, copy, live } = useCommandCopy(resolvedCommand);
  const ariaLabel = label ?? `${ACC_HV2_COPY_COMMAND}: ${command}`;

  const button = (
    <button
      id={`${id}-copy`}
      type="button"
      aria-label={ariaLabel}
      onClick={copy}
      className="relative inline-flex min-h-9 min-w-0 max-w-full cursor-pointer items-center gap-2.5 overflow-hidden rounded-full bg-ui-on-surface-low pl-3 pr-4 py-1.5 text-start transition-colors duration-short3 ease-[cubic-bezier(0.23,1,0.32,1)] ui-state-layer button--kit-focus-ring max-sm:flex-wrap max-sm:rounded-large"
    >
      <span className="inline-grid shrink-0 items-center justify-items-center body-medium text-ui-on-surface">
        <span
          aria-hidden={copied || undefined}
          className={cn('inline-flex items-center gap-2 [grid-area:1/1]', copied && 'invisible')}
        >
          <span className="flex h-[1lh] shrink-0 items-center body-medium">
            <Icon size={20}>content_copy</Icon>
          </span>
          <span>{ACC_HV2_COPY_COMMAND}</span>
        </span>
        {copied && (
          <span className="inline-flex items-center gap-2 [grid-area:1/1]">
            <span className="flex h-[1lh] shrink-0 items-center body-medium">
              <Icon size={20}>check</Icon>
            </span>
            <span>{ACC_CALM_COPIED}</span>
          </span>
        )}
      </span>
      <span aria-hidden className="h-4 w-px shrink-0 bg-ui-on-surface-low max-sm:hidden" />
      <code
        className="min-w-0 flex-1 text-[13px] leading-5 text-ui-on-surface-variant sm:truncate max-sm:whitespace-normal max-sm:[overflow-wrap:anywhere]"
        style={{ fontFamily: CODE_FONT_FAMILY }}
      >
        {command}
      </code>
    </button>
  );
  return (
    <div id={id} data-adk-command="" className={cn('inline-flex max-w-full min-w-0 items-center', className)}>
      {command.length > COMMAND_TOOLTIP_MIN_LEN ? (
        <Tooltip
          content={
            <span
              className="block max-w-[480px] whitespace-pre-wrap text-[13px] leading-5 [overflow-wrap:anywhere]"
              style={{ fontFamily: CODE_FONT_FAMILY }}
            >
              {command}
            </span>
          }
        >
          {button}
        </Tooltip>
      ) : (
        button
      )}
      {live}
    </div>
  );
};

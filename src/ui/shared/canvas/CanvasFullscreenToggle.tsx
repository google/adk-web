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

// The canvas header's full screen control: diagonal arrows out (`open_in_full`, enter) and in (`close_fullscreen`,
// exit), the pair Gmail's compose window uses for full screen. Clearer than corner brackets: arrows say "grow to fill" and "shrink back", where brackets read as a frame.
import React, { useEffect, useState } from 'react';
import { cn } from '../../../lib/utils.ts';
import { Icon } from '../../../styles/Icons.tsx';
import { IconButton } from '../../actions/IconButton.tsx';
import { Tooltip } from '../../tooltip/Tooltip.tsx';
import { ACC_CANVAS_ENTER_FULL_SCREEN, ACC_CANVAS_EXIT_FULL_SCREEN } from '../../../copy.ts';

interface CanvasFullscreenToggleProps {
  id: string;
  expanded: boolean;
  onToggle: () => void;
  className?: string;
  /** `xsmall` (default): 32px with an 18px glyph. `ui-small`: the expanded view header's 36px tool button, 20px glyph. */
  size?: 'xsmall' | 'ui-small';
}

/** How long the tooltip stays suppressed after a click, so it doesn't trail the moving canvas. */
const TOOLTIP_QUIET_MS = 700;

export const CanvasFullscreenToggle: React.FC<CanvasFullscreenToggleProps> = ({ id, expanded, onToggle, className, size = 'xsmall' }) => {
  const [quiet, setQuiet] = useState(false);
  const label = expanded ? ACC_CANVAS_EXIT_FULL_SCREEN : ACC_CANVAS_ENTER_FULL_SCREEN;

  useEffect(() => {
    if (!quiet) return;
    const t = setTimeout(() => setQuiet(false), TOOLTIP_QUIET_MS);
    return () => clearTimeout(t);
  }, [quiet]);

  return (
    <Tooltip content={label} disabled={quiet}>
      <span className="relative inline-flex">
        <IconButton
          id={id}
          variant="on-surface"
          size={size}
          aria-label={label}
          aria-pressed={expanded}
          className={cn('!text-ui-on-surface', className)}
          onClick={() => {
            setQuiet(true);
            onToggle();
          }}
        >
          {/* Material Symbols Rounded with its optical balance in `Icons.tsx`, so the arrows ink like their 20px neighbors. */}
          <Icon size={size === 'ui-small' ? 20 : 18} data-state={expanded ? 'collapse' : 'expand'}>
            {expanded ? 'close_fullscreen' : 'open_in_full'}
          </Icon>
        </IconButton>
      </span>
    </Tooltip>
  );
};

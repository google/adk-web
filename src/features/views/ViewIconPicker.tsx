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
import { IconButton } from '../../ui/actions/IconButton.tsx';
import { Tooltip } from '../../ui/tooltip/Tooltip.tsx';
import { ACC_ACTION_GLYPH } from '../../ui/shared/HeaderIconButton.tsx';
import { VIEW_ICON_OPTIONS, resolveViewIcon } from '../../platform/views/index.ts';
import { ACC_VIEW_ICON_PICKER_TITLE } from '../../copy.ts';

export interface ViewIconPickerProps {
  readonly id: string;
  readonly value?: string | null;
  readonly onChange: (icon: string) => void;
  /** Optional display mode kept for dialog callers; always renders the inline 7-column icon grid. */
  readonly variant?: 'header' | 'field';
}

export const ViewIconPicker: React.FC<ViewIconPickerProps> = ({ id, value, onChange }) => {
  const resolved = resolveViewIcon(value);

  return (
    <div id={id} className="col-span-full flex min-w-0 flex-col gap-2">
      <span id={`${id}-label`} className="body-small text-ui-on-surface-variant">
        {ACC_VIEW_ICON_PICKER_TITLE}
      </span>
      <div
        role="group"
        aria-labelledby={`${id}-label`}
        className="grid grid-cols-7 gap-1"
      >
        {VIEW_ICON_OPTIONS.map((opt) => {
          const selected = opt.id === resolved;
          return (
            <Tooltip key={opt.id} content={opt.label}>
              <IconButton
                id={`${id}-option-${opt.id}`}
                type="button"
                variant="on-surface"
                size="ui-small"
                selected={selected}
                aria-label={opt.label}
                aria-pressed={selected}
                onClick={() => onChange(opt.id)}
              >
                <Icon size={ACC_ACTION_GLYPH} filled={selected}>
                  {opt.id}
                </Icon>
              </IconButton>
            </Tooltip>
          );
        })}
      </div>
    </div>
  );
};

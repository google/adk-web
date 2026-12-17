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

import React, { useMemo } from 'react';
import { Icon } from '../../styles/Icons.tsx';
import { Select } from '../../sdk/patterns/select/Select.tsx';
import { cn } from '../../ui/shared/conversation/threadParts.tsx';
import { ACC_HOVER_LAYER } from '../../ui/shared/hoverInk.ts';
import { duration } from '../core/format.ts';
import { ADK_TRACE_INVOCATION } from '../../copy.ts';

const ID = 'adk-trace';
/** The picker's arrow: muted ink in every state (the pill's state layer is its hover). */
const ROW_MUTED = 'text-ui-on-surface-variant';

export interface RunPickerItem {
  id: string;
  durationMs?: number;
}

/**
 * The run picker: the run's number and prompt, a list of every run in the session. The Graph tab shares it. A select
 * (`sdk/patterns/select`): the pill is a combobox that keeps focus, so Escape and a pick leave it on the pill.
 */
export const RunPicker: React.FC<{ runs: readonly RunPickerItem[]; activeIndex: number; prompts: readonly string[]; onPick: (i: number) => void; idPrefix?: string }> = ({
  runs,
  activeIndex,
  prompts,
  onPick,
  idPrefix = ID,
}) => {
  const label = (i: number) => `${ADK_TRACE_INVOCATION} ${i + 1}${prompts[i] ? `: ${prompts[i]}` : ''}`;
  const options = useMemo(
    () =>
      runs.map((run, i) => ({
        value: String(i),
        label: `${ADK_TRACE_INVOCATION} ${i + 1}${prompts[i] ? `: ${prompts[i]}` : ''}`,
        supporting: run.durationMs !== undefined ? duration(run.durationMs) : undefined,
      })),
    [runs, prompts],
  );
  return (
    <Select
      id={`${idPrefix}-run`}
      label={ADK_TRACE_INVOCATION}
      value={String(activeIndex)}
      options={options}
      onValueChange={(value) => onPick(Number(value))}
      renderTrigger={(trigger) => (
        <button
          {...trigger.props({
            'aria-label': label(activeIndex),
            className: cn(
              // A picker: the state layer over the whole pill on hover, held while its menu is open; the label stays on the toolbar's axis.
              '-ml-2 flex h-8 min-w-[72px] max-w-[368px] items-center gap-1 rounded-full pl-2 pr-1 body-small-emphasized text-ui-on-surface',
              ACC_HOVER_LAYER,
              trigger.open && 'bg-ui-state-hover',
              'focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-ui-on-surface',
            ),
          })}
        >
          <span className="min-w-0 truncate">{label(activeIndex)}</span>
          <Icon size={18} className={cn('shrink-0', ROW_MUTED)}>
            arrow_drop_down
          </Icon>
        </button>
      )}
    />
  );
};

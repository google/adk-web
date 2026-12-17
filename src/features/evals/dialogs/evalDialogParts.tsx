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

// Pieces the eval run dialog shares (ported from the design prototype's `evalDialogParts.tsx`):
// a metric line (the UI kit checkbox, the metric's name, a field at the line's end) and
// a "why" said in a tooltip and through `aria-describedby`. A metric line is 32px, 8px from the next, and sits in the
// value column of the dialog's text rows.
import React from 'react';
import { ACC_HOVER_LAYER, ACC_ROW_SHAPE } from '../../../ui/shared/hoverInk.ts';
import { Checkbox } from '../../../ui/switches-controls/Checkbox.tsx';
import { Tooltip } from '../../../ui/tooltip/Tooltip.tsx';
import { cn } from '../../../lib/utils.ts';

/** Text only assistive tech reads: a control's "why", reached through `aria-describedby`. */
export const SrOnly: React.FC<{ id: string; children: React.ReactNode }> = ({ id, children }) => (
  <span id={id} className="sr-only">
    {children}
  </span>
);

/** The plain UI kit tooltip over a row's anchor, above it and on its start edge; it opens on hover and keyboard focus. */
export const HelpTip: React.FC<{ tip: React.ReactNode; children: React.ReactElement }> = ({ tip, children }) => (
  <Tooltip content={tip} placement="top" align="start">
    {children}
  </Tooltip>
);

/** A metric line's keyboard focus: the row's ring, on the label while the checkbox inside it has focus. */
const LINE_FOCUS =
  'has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:-outline-offset-2 has-[:focus-visible]:outline-ui-on-surface';

/**
 * A metric's line, 32px tall: the checkbox and the metric's name as one label that takes the row's state layer, then
 * `trailing` at the line's end. The label is the line's one hover surface, so the checkbox's own disc stays quiet, and
 * it draws the 2px on-surface ring inside itself while its checkbox has keyboard focus. The metric's help is the
 * label's tooltip and the checkbox's `aria-describedby`.
 */
export const MetricLine: React.FC<{
  id: string;
  checked: boolean;
  onChange: (on: boolean) => void;
  label: React.ReactNode;
  help: React.ReactNode;
  trailing?: React.ReactNode;
}> = ({ id, checked, onChange, label, help, trailing }) => (
  <div className="relative flex min-w-0 flex-col">
    <div data-metric-line="" className="-ms-2 flex h-8 min-w-0 items-center gap-2">
      <HelpTip tip={help}>
        <label htmlFor={id} className={cn('relative flex h-8 min-w-0 flex-1 cursor-pointer items-center gap-1 pr-2', ACC_ROW_SHAPE, ACC_HOVER_LAYER, LINE_FOCUS)}>
          <Checkbox id={id} checked={checked} onChange={onChange} className="no-state-layer -my-1 shrink-0" aria-describedby={`${id}-help`} />
          <span className="flex min-w-0 flex-1 items-center body-medium text-ui-on-surface">{label}</span>
        </label>
      </HelpTip>
      {trailing}
    </div>
    <SrOnly id={`${id}-help`}>{help}</SrOnly>
  </div>
);

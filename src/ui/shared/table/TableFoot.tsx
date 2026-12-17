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
 * A table's foot (Show more, Load older entries, "Latest N", "N done · Undo") is one more 48px row under a hairline that
 * parts it from the last row, the rows' own line tone (on-surface-low), spanning the content; its action centred as a
 * quiet text action (`ACC_TEXT_ACTION`), its meta at the row's end. A lit last row hides the foot's line; a foot that
 * ends a card-as-table card sits on the card's bottom border as a last row does (index.css).
 *
 * Never a card-edge tone, never a margin above it: the host places the foot right after the table (its `AdkScrollX`) and
 * draws nothing of its own around it. A new table's pagination or count renders this foot; never draw one by hand.
 */
import React from 'react';
import { cn } from '../../../lib/utils.ts';
import { DIVIDER_ABOVE } from '../../foundation/Divider.tsx';

/**
 * The foot row: the hairline on its top edge (`DIVIDER_ABOVE`, marked `acc-line-above`), 48px (`h-12`, a table row's
 * height), and a grid of `1fr auto 1fr`, so the action stays centred whatever sits at the end.
 */
export const ACC_TABLE_FOOT = cn(DIVIDER_ABOVE, 'grid h-12 min-w-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3');

export const TableFoot: React.FC<{
  id?: string;
  /** The foot's action, centred (Show more, Load older entries): a quiet text action. */
  action?: React.ReactNode;
  /** Meta at the row's end, ending on the content edge ("Latest N", "N done · Undo"). */
  end?: React.ReactNode;
  className?: string;
}> = ({ id, action, end, className }) => {
  if (!action && !end) return null;
  return (
    <div id={id} data-acc-table-foot="" className={cn(ACC_TABLE_FOOT, className)}>
      {action && <div className="col-start-2 flex items-center justify-center">{action}</div>}
      {end && <div className="col-start-3 flex min-w-0 items-center justify-end gap-3">{end}</div>}
    </div>
  );
};

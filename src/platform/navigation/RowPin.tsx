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
 * Per-view row pin:
 * 28px icon button holding a 16px upright `push_pin` beside the agent name, hidden at rest on desktop
 * until the pointer enters the `<tr>` or focus lands on the button (`@media(hover:none)` always visible),
 * disappearing immediately on pointer-leave (`transition-none` out, `[tr:hover_&]:transition-opacity` in).
 */
import React from 'react';
import { cn } from '../../lib/utils.ts';
import { Icon } from '../../styles/Icons.tsx';
import { Tooltip } from '../../ui/tooltip/Tooltip.tsx';
import { TruncatedText } from '../../sdk/patterns/truncated-text/TruncatedText.tsx';
import { ACC_ACTION_INK } from '../../ui/shared/HeaderIconButton.tsx';
import { useViewPinList, toggleAccViewPin } from './pins.ts';
import { useFleetPinView } from './fleetPinView.ts';
import { ACC_PIN_TIP, ACC_UNPIN_TIP, accPinAgent, accUnpinAgent } from '../../copy.ts';

/**
 * Upright Material `push_pin` glyph, filled at medium weight when pinned: 16px beside a row's name, or the size a
 * control hands it (a header icon button's 20px, an extension card's pin).
 */
export const PinGlyph: React.FC<{ pinned: boolean; className?: string; size?: number }> = ({ pinned, className, size = 16 }) => (
  <Icon
    size={size}
    filled={pinned}
    data-acc-pin-glyph=""
    aria-hidden="true"
    className={className}
  >
    push_pin
  </Icon>
);

interface RowPinProps {
  id: string;
  name: string;
  className?: string;
}

const PIN_HIDE = 'opacity-0 transition-none group-hover/row:opacity-100 [tr:hover_&]:opacity-100 [tr:hover_&]:transition-opacity [tr:hover_&]:duration-150 focus-visible:opacity-100 [@media(hover:none)]:opacity-100';

/** Pin toggle inside an agent row; renders nothing outside a `FleetPinViewContext` (e.g., disabled rows). */
export const RowPin: React.FC<RowPinProps> = ({ id, name, className }) => {
  const ctx = useFleetPinView();
  const viewPins = useViewPinList(ctx?.view ?? '');
  if (!ctx) return null;
  const pinned = viewPins.includes(id);
  const tip = pinned ? ACC_UNPIN_TIP : ACC_PIN_TIP;
  const label = pinned ? accUnpinAgent(name) : accPinAgent(name);

  const toggle = () => {
    ctx.beforeChange();
    toggleAccViewPin(ctx.view, id);
  };

  return (
    <Tooltip content={tip} placement="top">
      <button
        type="button"
        data-row-pin={id}
        data-pinned={pinned ? '' : undefined}
        aria-pressed={pinned}
        aria-label={label}
        className={cn(
          'inline-flex size-7 shrink-0 items-center justify-center rounded-full select-none',
          ACC_ACTION_INK,
          pinned ? 'opacity-100' : PIN_HIDE,
          className,
        )}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          toggle();
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            e.stopPropagation();
            toggle();
          }
        }}
      >
        <PinGlyph pinned={pinned} />
      </button>
    </Tooltip>
  );
};

export interface FleetAgentCellProps {
  id: string;
  name: string;
  lead?: React.ReactNode;
  trail?: React.ReactNode;
  className?: string;
  /** Opens the truncated-name tooltip while the enclosing focusable row has focus. */
  open?: boolean;
}

/** Agent name followed directly by its inline `RowPin` button inside a flex container. */
export const FleetAgentCell: React.FC<FleetAgentCellProps> = ({ id, name, lead, trail, className, open }) => (
  <div className={cn('flex min-w-0 max-w-full items-center gap-1', className)}>
    {lead}
    <span data-agent-name="" className="min-w-0">
      <TruncatedText text={name} focusable={false} open={open} />
    </span>
    {trail}
    <RowPin id={id} name={name} />
  </div>
);

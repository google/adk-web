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
 * A time range as a quiet menu button: the one way an agent page picks its window.
 * The trigger is the label in ink and a muted 20px `arrow_drop_down`, with no border, fill or glyph
 * at rest, and the state layer on hover and press. A select (`sdk/patterns/select`): the kit menu's surface lists the
 * ranges, the current one checked, and focus stays on the trigger. A page passes it to `AdkPage controls` (the header's
 * top right, before the environment picker).
 */
import React from 'react';
import { Icon } from '../../styles/Icons.tsx';
import { Select } from '../../sdk/patterns/select/Select.tsx';
import { ACC_CARD_STATE_LAYER } from '../../ui/shared/card.ts';
import { cn } from '../../lib/utils.ts';
import { ADK_PAGE_RANGE, adkPageRangeButton } from '../../copy.ts';

/** The quiet menu button: a 36px pill with its label 12px in, no border or fill at rest. */
export const ADK_QUIET_BUTTON = [
  'inline-flex h-9 max-w-[240px] items-center gap-0.5 rounded-full pl-3 pr-2 body-medium text-ui-on-surface',
  ACC_CARD_STATE_LAYER,
  'focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface',
].join(' ');

/** Shared quiet menu trigger owning the muted 20px `arrow_drop_down` glyph beside the primary-ink label. */
export const QuietMenuButton = React.forwardRef<
  HTMLButtonElement,
  React.ButtonHTMLAttributes<HTMLButtonElement> & { readonly open?: boolean }
>(({ open = false, className, children, ...props }, ref) => (
  <button
    ref={ref}
    {...props}
    className={cn(ADK_QUIET_BUTTON, 'shrink-0', open && 'after:bg-ui-state-pressed', className)}
  >
    <span className="min-w-0 truncate">{children}</span>
    <Icon size={20} aria-hidden className="shrink-0 text-ui-on-surface-variant">
      arrow_drop_down
    </Icon>
  </button>
));
QuietMenuButton.displayName = 'QuietMenuButton';

export interface RangeOption<T extends string> {
  value: T;
  label: string;
  /** Shown but not pickable, as on the select's option (`SelectOption`); `reason` says why. */
  disabled?: boolean;
  reason?: string;
}

/** How far back a range reaches, for the hub's `since` (and `until`, now). */
export const RANGE_MS = {
  '15m': 15 * 60_000,
  '1h': 3_600_000,
  '6h': 6 * 3_600_000,
  '1d': 24 * 3_600_000,
  '24h': 24 * 3_600_000,
  '7d': 7 * 24 * 3_600_000,
  '30d': 30 * 24 * 3_600_000,
} as const;

export type TimeRange = keyof typeof RANGE_MS;

/** The hub's `since` and `until` for a range ending at `now` (ISO 8601, as `ReadQuery` takes them). */
export const rangeQuery = (range: TimeRange, now: number) => ({ since: new Date(now - RANGE_MS[range]).toISOString(), until: new Date(now).toISOString() });

export const RangeMenu = <T extends string>({
  id,
  value,
  options,
  onChange,
}: {
  id: string;
  value: T;
  options: readonly RangeOption<T>[];
  /** Not an inference site, so a state setter (`setRange`) passes as is. */
  onChange: (value: NoInfer<T>) => void;
}) => {
  const label = options.find((o) => o.value === value)?.label ?? '';
  return (
    <Select
      id={id}
      label={ADK_PAGE_RANGE}
      value={value}
      options={options}
      onValueChange={onChange}
      rowInset={4}
      hideSelectedBackground
      renderTrigger={(trigger) => (
        <button {...trigger.props({ 'aria-label': adkPageRangeButton(label), className: cn(ADK_QUIET_BUTTON, 'shrink-0', trigger.open && 'after:bg-ui-state-pressed') })}>
          <span className="min-w-0 truncate">{label}</span>
          <Icon size={20} aria-hidden className="shrink-0 text-ui-on-surface-variant">
            arrow_drop_down
          </Icon>
        </button>
      )}
    />
  );
};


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
 * A segmented switch on the canvas: one choice among two to five short options that apply to the same thing, such as the
 * Fleet map's grouping (By deployment or By lifecycle, on the section header's row). It is the UI kit segmented button at its 32px size (a 2px
 * inset, 28px segments, Body S, 12px sides) in the canvas tabs' track language: the track
 * on-surface-low, the raised segment surface-bright in light and one more on-surface-low layer in dark. A surface-dim
 * track would take the canvas's own value under the dark canvas scope, so its selection would read 1.09:1 there. The segment slides on the tabs' compositor spring (`useAccSegment`). The current option is
 * full ink, the others muted and full ink on hover, with no fill (on the track a hover fill matched the dark segment).
 * Labels keep one weight in every state. A radiogroup on the SDK's roving focus (`useRovingFocus`): one tab stop
 * on the current option; every arrow (Left and Right swapped in right-to-left text), Home and End move from the focused
 * option and pick, wrapping at the ends, as the UI kit segmented button's keyboard does.
 *
 * `iconOnly` (with hover text to explain what each icon means): every segment is its option's 16px glyph with 8px sides, the
 * UI kit icon-only segment. The option's label names the radio and shows in a plain UI kit tooltip above it, on
 * hover and on keyboard focus (so the arrow keys show what each glyph means). Never mix icon and labeled segments.
 */
import React, { useRef } from 'react';
import { cn } from '../../lib/utils.ts';
import { smoothCornersFor } from '../../styles/cornerSmoothing.ts';
import { Icon } from '../../styles/Icons.tsx';
import { Tooltip } from '../tooltip/Tooltip.tsx';
import { useSegment } from './segment.ts';
import { useRovingFocus } from '../../sdk/react/useRovingFocus.ts';
import { useCoarseTouch } from './viewport.ts';

export interface SegmentedOption<T extends string> {
  id: T;
  /** The visible label; an icon-only switch's segment name and tooltip. */
  label: string;
  /** The option's glyph (a Material Symbols Rounded subset name), drawn alone by an `iconOnly` switch. */
  icon?: string;
  /** How many things the option holds (a dataset's "Cases 8"), after the label in muted ink in every state. */
  count?: number;
}

/** The segments' height (`h-7`); the segment's ends are half of it. */
const SEGMENT_HEIGHT = 28;
const SEGMENT_RADIUS = SEGMENT_HEIGHT / 2;
/** On a touch screen below `lg` each segment is a 44px target (`h-11`); the track grows with it. */
const SEGMENT_HEIGHT_TOUCH = 44;
const SEGMENT_RADIUS_TOUCH = SEGMENT_HEIGHT_TOUCH / 2;
/** An icon-only segment's glyph: the UI kit segmented button's icon (`.ui-icon-s`). */
export const ACC_SEGMENT_GLYPH = 16;
const COLOR_TRANSITION = 'transition-colors duration-150 ease-[cubic-bezier(0.4,0,0.2,1)] motion-reduce:transition-none';
// Inset, as UI kit draws a segment's ring, so it stays inside the track.
const FOCUS_RING = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ui-on-surface';

/**
 * A roving item's ref as the kit Tooltip's child. The Tooltip calls its child's ref with null on unmount (and on
 * StrictMode's rehearsal) instead of running the cleanup the ref returned, which left an item joined twice. This runs
 * that cleanup on null (integrator request: let `useRovingFocus` do it).
 */
const tooltipChildRefs = new WeakMap<React.RefCallback<HTMLElement>, React.RefCallback<HTMLElement>>();
function tooltipChildRef(ref: React.RefCallback<HTMLElement>): React.RefCallback<HTMLElement> {
  let adapted = tooltipChildRefs.get(ref);
  if (!adapted) {
    let cleanup: (() => void) | undefined;
    adapted = (el) => {
      cleanup?.();
      cleanup = undefined;
      if (!el) return;
      const result = ref(el);
      if (typeof result === 'function') cleanup = result;
    };
    tooltipChildRefs.set(ref, adapted);
  }
  return adapted;
}

export function SegmentedSwitch<T extends string>({
  id,
  label,
  options,
  value,
  onChange,
  iconOnly = false,
  disabled = false,
  className,
}: {
  id: string;
  /** What the switch chooses, for assistive tech ("Group the fleet map"). */
  label: string;
  options: readonly SegmentedOption<T>[];
  value: T;
  // Inferred from the options and the value, never from the handler (a state setter would widen it to string).
  onChange: (value: NoInfer<T>) => void;
  /** Glyphs only; each option's label becomes its segment's name and tooltip. Every option needs an `icon`. */
  iconOnly?: boolean;
  /** Shown but not changeable: the UI kit's disabled opacity, no pointer. */
  disabled?: boolean;
  className?: string;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const segRef = useRef<HTMLSpanElement>(null);
  const touch = useCoarseTouch();
  const height = touch ? SEGMENT_HEIGHT_TOUCH : SEGMENT_HEIGHT;
  const radius = touch ? SEGMENT_RADIUS_TOUCH : SEGMENT_RADIUS;
  const segmentHeight = touch ? 'h-11' : 'h-7';
  useSegment(trackRef, segRef, value, '[role="radio"][aria-checked="true"]', radius);
  // A radio group: the checked option holds the stop, the arrows walk from the focused option and check where they land.
  const roving = useRovingFocus({
    orientation: 'both',
    loop: true,
    remember: false,
    skipDisabled: true,
    onMove: (move) => {
      const to = options.find((o) => o.id === move.key);
      if (to && to.id !== value) onChange(to.id);
      // Focus moves without scrolling; a narrow track that scrolls sideways brings the option into view.
      trackRef.current?.querySelector<HTMLElement>(`#${CSS.escape(`${id}-${move.key}`)}`)?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    },
  });
  return (
    <div
      ref={trackRef}
      id={id}
      role="radiogroup"
      aria-label={label}
      aria-disabled={disabled || undefined}
      data-acc-segmented=""
      data-sdk-part="segmented-switch"
      className={cn('relative inline-flex shrink-0 items-center rounded-full bg-ui-on-surface-low p-0.5 max-sm:max-w-full max-sm:overflow-x-auto max-sm:[scrollbar-width:none]', disabled && 'pointer-events-none opacity-38', className)}
    >
      <span
        ref={segRef}
        aria-hidden
        data-acc-segment=""
        className={cn('pointer-events-none absolute left-0 top-0.5 origin-left bg-ui-surface-bright dark:bg-ui-on-surface-low', segmentHeight)}
        style={smoothCornersFor(radius, height)}
      />
      {options.map((o) => {
        const on = o.id === value;
        const item = roving.itemProps(o.id, { preferred: on, disabled });
        const segment = (
          <button
            key={o.id}
            {...item}
            ref={tooltipChildRef(item.ref)}
            id={`${id}-${o.id}`}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={iconOnly ? o.label : undefined}
            data-sdk-part="segmented-switch-option"
            disabled={disabled}
            onClick={() => !on && onChange(o.id)}
            // Positioned, after the segment, so its label paints over it.
            className={cn(
              'relative flex shrink-0 items-center whitespace-nowrap rounded-full outline-none',
              segmentHeight,
              iconOnly ? 'px-2' : 'px-3 max-sm:px-2 body-small',
              on ? 'text-ui-on-surface' : 'text-ui-on-surface-variant hover:text-ui-on-surface',
              COLOR_TRANSITION,
              FOCUS_RING,
            )}
          >
            {iconOnly ? <Icon size={ACC_SEGMENT_GLYPH}>{o.icon ?? ''}</Icon> : o.label}
            {!iconOnly && o.count !== undefined && (
              <>
                {/* A space for the name ("Cases 8"); a flex row draws none. */}{' '}
                <span className="ml-1.5 tabular-nums text-ui-on-surface-variant">{o.count}</span>
              </>
            )}
          </button>
        );
        // A plain tooltip above the segment, as UI kit places one (the Tooltip takes no box, so the radio stays the
        // track's child, where the segment finds it).
        return iconOnly ? (
          <Tooltip key={o.id} content={o.label} placement="top">
            {segment}
          </Tooltip>
        ) : (
          segment
        );
      })}
    </div>
  );
}

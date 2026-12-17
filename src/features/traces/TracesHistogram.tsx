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
 * Stacked Volume & Trouble histogram strip: neutral tonal bars for conversation count,
 * amber caps on buckets with `Trouble`, and click-or-drag brushing to zoom `from=`/`to=`.
 * Hovering or focusing a bar never changes the card: the bucket's
 * readout floats over the bar in a tooltip, and only the marks dim.
 */
import React, { useMemo, useRef, useState } from 'react';
import { cn } from '../../lib/utils.ts';
import { Tooltip } from '../../ui/tooltip/Tooltip.tsx';
import { ACC_CARD } from '../../ui/shared/card.ts';
import { useCompact } from '../../ui/shared/viewport.ts';
import { ACC_FOCUS_RING, ACC_TEXT_ACTION } from '../../ui/shared/hoverInk.ts';
import { VIZ_INK, VIZ_TICK, vizNiceMax } from '../../ui/shared/dataviz/viz.ts';
import { VizSkeleton } from '../../ui/shared/dataviz/VizParts.tsx';
import type { HistogramBucket } from './tracesWaterfallModel.ts';
import {
  ACC_TRACES_SWIM_HISTOGRAM_ARIA,
  ACC_TRACES_SWIM_RESET_WINDOW,
  accTracesSwimBucketAria,
  accTracesSwimReadout,
} from '../../copy.ts';

const GRID_TOP_STYLE: React.CSSProperties = { borderTop: `1px dotted ${VIZ_INK.grid}` };
const BASELINE_STYLE: React.CSSProperties = { borderBottom: `1px solid ${VIZ_INK.baseline}` };
const OK_BAR_STYLE: React.CSSProperties = { background: VIZ_INK.context };
/** The brush's selection wash is ink, the Monitoring brush's (`VIZ_INK.wash`: selection washes are ink). */
const BRUSH_WASH_STYLE: React.CSSProperties = { background: VIZ_INK.wash };

function axisIndices(count: number, ticks = 6): number[] {
  if (count <= 0) return [];
  if (count <= ticks) return Array.from({ length: count }, (_, i) => i);
  const seen = new Set<number>();
  for (let k = 0; k < ticks; k++) {
    seen.add(Math.min(count - 1, Math.round((k / (ticks - 1)) * (count - 1))));
  }
  return [...seen].sort((a, b) => a - b);
}

export const TracesHistogram: React.FC<{
  id: string;
  buckets: readonly HistogramBucket[];
  windowed: boolean;
  onBrush: (fromMs: number, toMs: number) => void;
  onResetWindow: () => void;
}> = ({ id, buckets, windowed, onBrush, onResetWindow }) => {
  const [hovered, setHovered] = useState<number | null>(null);
  const [dragRange, setDragRange] = useState<[number, number] | null>(null);
  const dragStart = useRef<number | null>(null);
  const didDrag = useRef(false);
  const trackRef = useRef<HTMLDivElement>(null);

  const niceMax = useMemo(
    () => vizNiceMax(buckets.reduce((m, b) => Math.max(m, b.total), 0)),
    [buckets],
  );
  const compact = useCompact();
  const ticks = useMemo(() => axisIndices(buckets.length, compact ? 3 : 6), [buckets.length, compact]);

  const bucketFromClientX = (clientX: number): number | null => {
    const el = trackRef.current;
    if (!el || buckets.length === 0) return null;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return null;
    const ratio = (clientX - rect.left) / rect.width;
    return Math.max(0, Math.min(buckets.length - 1, Math.floor(ratio * buckets.length)));
  };

  const commitRange = (lo: number, hi: number) => {
    const first = buckets[Math.min(lo, hi)];
    const last = buckets[Math.max(lo, hi)];
    if (first && last) onBrush(first.startMs, last.endMs);
  };

  const activeRange =
    dragRange !== null ? [Math.min(dragRange[0], dragRange[1]), Math.max(dragRange[0], dragRange[1])] : null;
  // The readout floats while the pointer or focus rests on a bar, never while a brush is drawn.
  const tipIndex = activeRange === null ? hovered : null;

  return (
    <section
      id={id}
      aria-label={ACC_TRACES_SWIM_HISTOGRAM_ARIA}
      className={ACC_CARD}
    >
      {windowed && (
        <div className="flex min-h-5 items-center justify-end pl-9">
          <button id={`${id}-reset`} type="button" className={ACC_TEXT_ACTION} onClick={onResetWindow}>
            {ACC_TRACES_SWIM_RESET_WINDOW}
          </button>
        </div>
      )}

      <div className="flex items-stretch gap-2">
        <div
          className={cn(
            'flex w-7 shrink-0 flex-col justify-between text-right text-ui-on-surface-variant',
            VIZ_TICK,
          )}
        >
          <span>{niceMax}</span>
          <span>0</span>
        </div>

        <div
          ref={trackRef}
          data-histogram-track=""
          style={{ ...GRID_TOP_STYLE, ...BASELINE_STYLE }}
          onPointerMove={(e) => {
            if (dragStart.current === null) return;
            const idx = bucketFromClientX(e.clientX);
            if (idx !== null) {
              if (idx !== dragStart.current) didDrag.current = true;
              setDragRange([dragStart.current, idx]);
              setHovered(idx);
            }
          }}
          onPointerUp={() => {
            if (dragStart.current === null) return;
            const range = dragRange ?? [dragStart.current, dragStart.current];
            const dragged = didDrag.current;
            dragStart.current = null;
            setDragRange(null);
            if (dragged) commitRange(range[0], range[1]);
          }}
          onPointerCancel={() => {
            dragStart.current = null;
            didDrag.current = false;
            setDragRange(null);
          }}
          onPointerLeave={() => {
            if (dragStart.current === null) setHovered(null);
          }}
          className="relative flex h-20 min-w-0 flex-1 select-none items-end gap-1 px-0.5 max-sm:gap-0"
        >
          {buckets.map((b) => {
            const okPct = niceMax > 0 ? (b.ok / niceMax) * 100 : 0;
            const troublePct = niceMax > 0 ? (b.trouble / niceMax) * 100 : 0;
            const inBrush = activeRange !== null && b.index >= activeRange[0] && b.index <= activeRange[1];
            const dimmed = hovered !== null && activeRange === null && hovered !== b.index;
            const barTopPct = (b.ok > 0 ? Math.max(3, okPct) : 0) + (b.trouble > 0 ? Math.max(4, troublePct) : 0);
            return (
              <button
                key={b.index}
                id={`${id}-bar-${b.index}`}
                type="button"
                data-bucket={b.index}
                data-trouble={b.trouble > 0 ? b.trouble : undefined}
                aria-label={accTracesSwimBucketAria(b.label, b.total, b.trouble)}
                onPointerDown={(e) => {
                  dragStart.current = b.index;
                  didDrag.current = false;
                  setDragRange([b.index, b.index]);
                  e.currentTarget.parentElement?.setPointerCapture?.(e.pointerId);
                }}
                onPointerEnter={() => {
                  setHovered(b.index);
                  if (dragStart.current !== null) {
                    if (b.index !== dragStart.current) didDrag.current = true;
                    setDragRange([dragStart.current, b.index]);
                  }
                }}
                onFocus={() => setHovered(b.index)}
                onBlur={() => setHovered(null)}
                onClick={() => {
                  if (didDrag.current) {
                    didDrag.current = false;
                    return;
                  }
                  dragStart.current = null;
                  setDragRange(null);
                  commitRange(b.index, b.index);
                }}
                style={inBrush ? BRUSH_WASH_STYLE : undefined}
                className={cn(
                  'group relative flex h-full min-w-0 flex-1 flex-col justify-end rounded-t-extra-small px-0.5 transition-opacity duration-short2',
                  dimmed && 'opacity-65',
                  ACC_FOCUS_RING,
                )}
              >
                {b.trouble > 0 && (
                  <span
                    data-trouble-cap=""
                    style={{ height: `${Math.max(4, troublePct)}%` }}
                    className="w-full rounded-t-extra-small bg-ui-warning"
                  />
                )}
                {b.ok > 0 && (
                  <span
                    data-volume-bar=""
                    style={{ ...OK_BAR_STYLE, height: `${Math.max(3, okPct)}%` }}
                    className={cn('w-full', b.trouble === 0 && 'rounded-t-extra-small')}
                  />
                )}
                {tipIndex === b.index && (
                  <Tooltip
                    content={accTracesSwimReadout(b.label, b.total, b.trouble)}
                    open
                    onOpenChange={(next) => {
                      if (!next) setHovered(null);
                    }}
                    placement="top"
                    showArrow={false}
                  >
                    <span
                      aria-hidden
                      data-histogram-tip-anchor=""
                      className="pointer-events-none absolute left-1/2 h-2 w-2 -translate-x-1/2 translate-y-1/2"
                      style={{ bottom: `${barTopPct}%` }}
                    />
                  </Tooltip>
                )}
              </button>
            );
          })}
        </div>
      </div>

      <div className={cn('relative h-4 pl-9 text-ui-on-surface-variant', VIZ_TICK)}>
        {ticks.map((idx, pos) => {
          const b = buckets[idx];
          if (!b) return null;
          const pct = buckets.length > 1 ? (idx / (buckets.length - 1)) * 100 : 0;
          const align =
            pos === 0 ? 'translateX(0)' : pos === ticks.length - 1 ? 'translateX(-100%)' : 'translateX(-50%)';
          return (
            <span
              key={idx}
              style={{ left: `${pct}%`, transform: align }}
              className="absolute top-0 whitespace-nowrap"
            >
              {b.label}
            </span>
          );
        })}
      </div>
    </section>
  );
};

/**
 * The histogram while the conversations load: its card, the tick
 * column's room and the 80px track, the bars a chart skeleton whose glint runs inside the bars only, and the axis line's
 * room under it, so the chart takes its place without moving the table under it.
 */
export const TracesHistogramSkeleton: React.FC<{ label: string }> = ({ label }) => (
  <section aria-hidden data-traces-histogram-skeleton="" className={ACC_CARD}>
    <div className="flex items-stretch gap-2">
      <div className="w-7 shrink-0" />
      <VizSkeleton kind="bars" bars={30} height={80} label={label} className="min-w-0 flex-1" />
    </div>
    <div className="h-4" />
  </section>
);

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

import React, { useMemo, useState } from 'react';
import { cn } from '../../../lib/utils.ts';
import { SkeletonBone, SkeletonLine, boneWidth } from '../../../ui/feedback/Skeleton.tsx';
import { ACC_CARD, ACC_CARD_HEADER } from '../../../ui/shared/card.ts';
import { ACC_FOCUS_RING, ACC_ROW_HOVER } from '../../../ui/shared/hoverInk.ts';
import { VIZ_INK, VIZ_SERIES } from '../../../ui/shared/dataviz/viz.ts';
import { TruncatedText } from '../../../sdk/patterns/truncated-text/TruncatedText.tsx';
import {
  ACC_VIEW_BLOCK_EMPTY,
  ACC_VIEW_DONUT_OTHER,
  ACC_VIEW_TOTAL_LABEL,
  ACC_VIEW_WIDGET_LOADING,
  accViewDonutShare,
  accViewDonutShareOnly,
} from '../../../copy.ts';
import { ViewWidgetHeaderControls, WidgetCardTitle, type ViewWidgetFrameProps } from './KpiStatWidget.tsx';

/** Stepped-blue + ink ramp (pie chart usage: max 5 slices, no multi-hue palette). */
const SLICE_INK: readonly string[] = [
  VIZ_SERIES[0],
  VIZ_SERIES[1],
  VIZ_SERIES[2],
  VIZ_INK.secondary,
  VIZ_INK.context,
];

const MAX_SLICES = 5;
/** The rest row a reading already folded ("Other", past its top 5): a sixth slice in the quietest ink, always last. */
const REST_INK = VIZ_INK.grid;
const RADIUS = 42;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
const SLICE_GAP_PX = 2.5;

/**
 * The donut and its legend, without a card: the board widget's body, and a custom module's face inside a Key metrics
 * card (`features/views/CustomModuleFace.tsx`).
 *
 * Shares are of every row the reading holds. A reading that folds its own tail into a rest row (a custom module: its
 * top 5, then "Other", UI review 2) keeps that row last, so the shares are of the full total and agree with the
 * section's own chart of the same split. A reading with more than 5 rows and no rest row folds here (top 4, then Other).
 *
 * The legend stands beside the ring while a name and its amount fit on one line beside it, and wraps under the ring
 * in a narrower card (a module in a Key metrics card, a third-width board card), so model names stay readable (UI
 * review 7); a name still too long is cut with its whole value in the tooltip (`TruncatedText`).
 */
export const DonutShareChart: React.FC<{
  readonly title: string;
  readonly reading: ViewWidgetFrameProps['reading'];
  /** The total in the ring's middle; off where the card's figure already says it. Default on. */
  readonly total?: boolean;
  readonly onSelectItem?: ViewWidgetFrameProps['onSelectItem'];
}> = ({ title, reading, total: showTotal = true, onSelectItem }) => {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  const segments = useMemo(() => {
    const rows = (reading.breakdown ?? []).filter((item) => item.value > 0);
    const rest = rows.filter((item) => item.rest);
    const sorted = rows.filter((item) => !item.rest).sort((a, b) => b.value - a.value);

    const hasExplicitShares =
      rest.length === 0 &&
      sorted.length > 0 &&
      sorted.every((item) => typeof item.share === 'number' && Number.isFinite(item.share));

    type SliceEntry = {
      label: string;
      target?: string;
      value: number;
      displayValue: string;
      rest?: boolean;
      explicitShare?: number;
    };

    const baseSlices: SliceEntry[] =
      rest.length > 0
        ? [
            ...sorted.slice(0, MAX_SLICES).map((item) => ({
              label: item.label,
              target: item.agent ?? item.label,
              value: item.value,
              displayValue: item.displayValue,
            })),
            ...rest.map((item) => ({
              label: item.label,
              value: item.value,
              displayValue: item.displayValue,
              rest: true,
            })),
          ]
        : sorted.length > MAX_SLICES
          ? [
              ...sorted.slice(0, MAX_SLICES - 1).map((item) => ({
                label: item.label,
                target: item.agent ?? item.label,
                value: item.value,
                displayValue: item.displayValue,
                ...(hasExplicitShares ? { explicitShare: item.share } : {}),
              })),
              {
                label: ACC_VIEW_DONUT_OTHER,
                value: sorted.slice(MAX_SLICES - 1).reduce((s, item) => s + item.value, 0),
                displayValue: '',
                ...(hasExplicitShares
                  ? { explicitShare: sorted.slice(MAX_SLICES - 1).reduce((s, item) => s + (item.share ?? 0), 0) }
                  : {}),
              },
            ]
          : sorted.map((item) => ({
              label: item.label,
              target: item.agent ?? item.label,
              value: item.value,
              displayValue: item.displayValue,
              ...(hasExplicitShares ? { explicitShare: item.share } : {}),
            }));

    // When backend sliced a larger list and provided full-total shares, surface the remainder honestly as Other.
    if (hasExplicitShares && baseSlices.length < MAX_SLICES && (reading.totalItems ?? 0) > sorted.length) {
      const coveredShare = baseSlices.reduce((sum, item) => sum + (item.explicitShare ?? 0), 0);
      const remainderShare = Math.max(0, 1 - coveredShare);
      if (remainderShare >= 0.01) {
        baseSlices.push({
          label: ACC_VIEW_DONUT_OTHER,
          value: 0,
          displayValue: '',
          explicitShare: remainderShare,
        });
      }
    }

    const total = baseSlices.reduce((sum, item) => sum + item.value, 0);
    const shareTotal = hasExplicitShares
      ? baseSlices.reduce((sum, item) => sum + Math.max(0, item.explicitShare ?? 0), 0)
      : 0;
    const gap = baseSlices.length > 1 ? SLICE_GAP_PX : 0;

    return baseSlices.reduce<
      { label: string; target?: string; displayValue: string; sharePct: number; length: number; offset: number; color: string }[]
    >((acc, item, index) => {
      const isRest = item.rest === true;
      const trueShare =
        hasExplicitShares && item.explicitShare !== undefined
          ? Math.max(0, item.explicitShare)
          : total > 0
            ? item.value / total
            : 0;
      const arcShare = hasExplicitShares && shareTotal > 0 ? trueShare / shareTotal : trueShare;
      const rawLength = arcShare * CIRCUMFERENCE;
      const length = Math.max(0, rawLength - gap);
      const prev = acc[index - 1];
      const offset = index === 0 ? 0 : prev!.offset + prev!.length + gap;
      const sharePct = Math.round(trueShare * 100);
      acc.push({
        label: item.label,
        ...(item.target ? { target: item.target } : {}),
        displayValue: item.displayValue,
        sharePct,
        length,
        offset,
        color: isRest ? REST_INK : SLICE_INK[index % SLICE_INK.length]!,
      });
      return acc;
    }, []);
  }, [reading.breakdown, reading.totalItems]);

  const emptyMessage = reading.unreadReason || ACC_VIEW_BLOCK_EMPTY;

  if (segments.length === 0) {
    if (reading.loading) {
      return (
        <div role="status" aria-label={ACC_VIEW_WIDGET_LOADING} className="flex flex-wrap items-center gap-6">
          <SkeletonBone shape="circle" width={112} height={112} />
          <div className="flex min-w-[160px] flex-1 flex-col gap-2">
            {[0, 1, 2].map((i) => (
              <SkeletonLine key={i} width={`${boneWidth(80, i)}%`} delay={i * 60} className="body-small" />
            ))}
          </div>
        </div>
      );
    }
    return <span className="body-medium text-ui-on-surface-variant">{emptyMessage}</span>;
  }

  return (
    <div className="flex flex-wrap items-center gap-6">
      <div className="relative flex size-28 shrink-0 items-center justify-center">
        <svg viewBox="0 0 112 112" className="size-28 -rotate-90" aria-label={title}>
          <circle cx="56" cy="56" r={RADIUS} fill="none" stroke={VIZ_INK.track} strokeWidth="12" />
          {segments.map((seg, idx) => (
            <circle
              key={seg.label}
              cx="56"
              cy="56"
              r={RADIUS}
              fill="none"
              stroke={seg.color}
              strokeWidth="12"
              strokeDasharray={`${seg.length} ${CIRCUMFERENCE}`}
              strokeDashoffset={-seg.offset}
              className={cn(
                'transition-opacity duration-short3 ease-standard',
                onSelectItem && seg.target && 'cursor-pointer',
              )}
              style={{ opacity: activeIndex !== null && activeIndex !== idx ? 0.38 : 1 }}
              onMouseEnter={() => setActiveIndex(idx)}
              onMouseLeave={() => setActiveIndex(null)}
              onClick={onSelectItem && seg.target ? () => onSelectItem(seg.target!) : undefined}
            />
          ))}
        </svg>
        {showTotal && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
            <span className="body-medium-emphasized tabular-nums text-ui-on-surface">
              {reading.displayValue}
            </span>
            <span className="body-small text-ui-on-surface-variant">{ACC_VIEW_TOTAL_LABEL}</span>
          </div>
        )}
      </div>
      {/* 17rem holds a model name and its amount on one line; below that the legend wraps under the ring. */}
      <div className="flex min-w-[17rem] flex-1 flex-col gap-1">
        {segments.map((seg, idx) => {
          const clickable = Boolean(onSelectItem && seg.target);
          return (
            <button
              key={seg.label}
              type="button"
              onMouseEnter={() => setActiveIndex(idx)}
              onMouseLeave={() => setActiveIndex(null)}
              onFocus={() => setActiveIndex(idx)}
              onBlur={() => setActiveIndex(null)}
              onClick={clickable ? () => onSelectItem!(seg.target!) : undefined}
              className={cn(
                'flex items-center justify-between gap-3 rounded-extra-small px-1.5 py-0.5 text-left transition-opacity duration-short3 ease-standard',
                clickable && cn(ACC_ROW_HOVER, 'cursor-pointer'),
                ACC_FOCUS_RING,
              )}
              style={{ opacity: activeIndex !== null && activeIndex !== idx ? 0.38 : 1 }}
            >
              <span className="flex min-w-0 items-center gap-2">
                <span
                  aria-hidden
                  className="size-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: seg.color }}
                />
                <TruncatedText text={seg.label} focusable={false} className="body-small text-ui-on-surface" />
              </span>
              {/* A row with no amount of its own (the Other a board folds) says its share alone, once. */}
              <span className="shrink-0 body-small tabular-nums text-ui-on-surface-variant">
                {seg.displayValue ? accViewDonutShare(seg.displayValue, seg.sharePct) : accViewDonutShareOnly(seg.sharePct)}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
};

export const DonutShareWidget: React.FC<ViewWidgetFrameProps> = ({
  id,
  title,
  reading,
  className,
  handle,
  customizing,
  onEdit,
  onRemove,
  onRenameTitle,
  onSelectItem,
}) => (
  <div id={id} aria-busy={reading.loading || undefined} className={cn(ACC_CARD, 'group/view-card', className)}>
    <div className={cn(ACC_CARD_HEADER, 'justify-between gap-2')}>
      <WidgetCardTitle id={id} title={title} onRenameTitle={onRenameTitle} />
      <ViewWidgetHeaderControls
        id={id}
        customizing={customizing}
        onEdit={onEdit}
        onRemove={onRemove}
        handle={handle}
      />
    </div>
    <DonutShareChart title={title} reading={reading} onSelectItem={onSelectItem} />
  </div>
);

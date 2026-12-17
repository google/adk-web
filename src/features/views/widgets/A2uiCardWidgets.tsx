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
import { cn } from '../../../lib/utils.ts';
import { Icon } from '../../../styles/Icons.tsx';
import { StatusBadge } from '../../../ui/foundation/StatusBadge.tsx';
import { SkeletonLine, boneWidth } from '../../../ui/feedback/Skeleton.tsx';
import { Tooltip } from '../../../ui/tooltip/Tooltip.tsx';
import { ACC_CARD, ACC_CARD_FIGURE, ACC_CARD_HEADER } from '../../../ui/shared/card.ts';
import { VIZ_INK } from '../../../ui/shared/dataviz/viz.ts';
import { ACC_TEXT_ACTION_SMALL } from '../../../ui/shared/hoverInk.ts';
import { compactNumber } from '../../../platform/core/format.ts';
import { formatReadoutValue } from '../../../platform/metrics/readout/index.ts';
import {
  ACC_VIEW_BLOCK_CLIENTS_LABEL,
  ACC_VIEW_BLOCK_EMPTY,
  ACC_VIEW_BLOCK_HUB_LABEL,
  ACC_VIEW_WIDGET_LOADING,
} from '../../../copy.ts';
import { ViewWidgetHeaderControls, WidgetCardTitle, type ViewWidgetFrameProps } from './KpiStatWidget.tsx';

function niceAutoMax(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 100;
  const raw = value * 1.25;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const scaled = raw / magnitude;
  const nice = scaled <= 1.2 ? 1.2 : scaled <= 1.5 ? 1.5 : scaled <= 2 ? 2 : scaled <= 2.5 ? 2.5 : scaled <= 5 ? 5 : 10;
  return Math.max(1, Math.round(nice * magnitude * 100) / 100);
}

/** Formats a meter target or figure using the shared readout formatting conventions. */
export function formatMeterValue(value: number, unit?: string): string {
  const lowered = unit?.toLowerCase();
  if (lowered === 'usd') return formatReadoutValue(value, 'usd');
  if (lowered === 'ms') return formatReadoutValue(value, 'ms');
  if (unit === '%') {
    const pct = Number.isInteger(value) ? String(value) : value.toFixed(1).replace(/\.0$/, '');
    return `${pct}%`;
  }
  if (lowered === 'tokens' || lowered === 'agents') {
    return `${compactNumber(Math.round(value))} ${unit}`;
  }
  const formatted =
    Math.abs(value) >= 1000
      ? compactNumber(Math.round(value))
      : Number.isInteger(value)
        ? String(value)
        : value.toLocaleString('en-US', { maximumFractionDigits: 2 });
  return unit ? `${formatted} ${unit}` : formatted;
}

/** Computes consistent meter percentage & target display across ratios (0..1 -> %) and scalar units. */
export function resolveMeterProgress(
  value: number,
  unit: string | undefined,
  max?: number,
): { readonly pct: number; readonly targetLabel: string } {
  const isPercentRatio = unit === '%';
  const normalizedValue = isPercentRatio && value >= 0 && value <= 1 ? value * 100 : value;
  const effectiveMax =
    typeof max === 'number' && Number.isFinite(max) && max > 0
      ? isPercentRatio && max <= 1
        ? max * 100
        : max
      : isPercentRatio
        ? 100
        : niceAutoMax(normalizedValue);
  const pct =
    effectiveMax > 0
      ? Math.max(0, Math.min(100, Math.round((normalizedValue / effectiveMax) * 100)))
      : 0;
  return {
    pct,
    targetLabel: `Target ${formatMeterValue(effectiveMax, unit)}`,
  };
}

export const MeterBody: React.FC<{
  readonly displayValue: string;
  readonly pct: number;
  readonly detail?: string;
  readonly hint?: string;
  readonly loading?: boolean;
}> = ({ displayValue, pct, detail, hint, loading }) => {
  const figure = loading ? (
    <span role="status" aria-label={ACC_VIEW_WIDGET_LOADING} className="inline-flex">
      <SkeletonLine width={88} className="headline-small" />
    </span>
  ) : (
    <span className={ACC_CARD_FIGURE}>{displayValue}</span>
  );
  return (
    <>
      {hint && !loading ? (
        <Tooltip content={hint} placement="bottom">
          {figure}
        </Tooltip>
      ) : (
        figure
      )}
      <div className="h-1 w-full overflow-hidden rounded-full" style={{ backgroundColor: VIZ_INK.track }}>
        <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: VIZ_INK.accent }} />
      </div>
      {detail && <span className="body-small truncate text-ui-on-surface-variant">{detail}</span>}
    </>
  );
};

export interface KeyValueItemRow {
  readonly label: string;
  readonly value: string;
  readonly target?: string;
}

export const KeyValueBody: React.FC<{
  readonly id?: string;
  readonly rows: readonly KeyValueItemRow[];
  readonly loading?: boolean;
  readonly emptyText?: string;
  readonly onSelectItem?: (target: string) => void;
}> = ({ id, rows, loading = false, emptyText = ACC_VIEW_BLOCK_EMPTY, onSelectItem }) => {
  if (rows.length === 0) {
    if (loading) {
      return (
        <div id={id} role="status" aria-label={ACC_VIEW_WIDGET_LOADING} className="flex flex-col gap-2">
          {[0, 1, 2].map((i) => (
            <SkeletonLine key={i} width={`${boneWidth(80, i)}%`} delay={i * 60} className="body-medium" />
          ))}
        </div>
      );
    }
    return <span className="body-medium text-ui-on-surface-variant">{emptyText}</span>;
  }
  return (
    <div id={id} className="flex flex-col gap-2">
      {rows.map((row) => (
        <div key={row.label} className="flex items-center justify-between gap-3 py-1">
          {onSelectItem && row.target ? (
            <button
              type="button"
              onClick={() => onSelectItem(row.target!)}
              className={cn(ACC_TEXT_ACTION_SMALL, 'min-w-0 truncate text-left')}
            >
              {row.label}
            </button>
          ) : (
            <span className="body-medium min-w-0 truncate text-ui-on-surface">{row.label}</span>
          )}
          <span className="body-medium shrink-0 tabular-nums text-ui-on-surface-variant">
            {row.value}
          </span>
        </div>
      ))}
    </div>
  );
};

export interface TimelineItemRow {
  readonly title: string;
  readonly time: string;
  readonly detail?: string;
  readonly target?: string;
}

export const TimelineBody: React.FC<{
  readonly id?: string;
  readonly items: readonly TimelineItemRow[];
  readonly loading?: boolean;
  readonly emptyText?: string;
  readonly onSelectItem?: (target: string) => void;
}> = ({ id, items, loading = false, emptyText = ACC_VIEW_BLOCK_EMPTY, onSelectItem }) => {
  if (items.length === 0) {
    if (loading) {
      return (
        <div id={id} role="status" aria-label={ACC_VIEW_WIDGET_LOADING} className="flex flex-col gap-2">
          {[0, 1, 2].map((i) => (
            <SkeletonLine key={i} width={`${boneWidth(84, i)}%`} delay={i * 60} className="body-medium" />
          ))}
        </div>
      );
    }
    return <span className="body-medium text-ui-on-surface-variant">{emptyText}</span>;
  }
  return (
    <div id={id} className="flex flex-col gap-2">
      {items.map((item, idx) => (
        <div key={`${item.title}-${idx}`} className="flex items-baseline justify-between gap-3 py-1">
          <div className="flex min-w-0 flex-1 flex-col">
            {onSelectItem && item.target ? (
              <button
                type="button"
                onClick={() => onSelectItem(item.target!)}
                className={cn(ACC_TEXT_ACTION_SMALL, 'truncate text-left')}
              >
                {item.title}
              </button>
            ) : (
              <span className="body-medium truncate text-ui-on-surface">{item.title}</span>
            )}
            {item.detail && <span className="body-small truncate text-ui-on-surface-variant">{item.detail}</span>}
          </div>
          <span className="body-small shrink-0 tabular-nums text-ui-on-surface-variant">{item.time}</span>
        </div>
      ))}
    </div>
  );
};

export const NoticeBody: React.FC<{
  readonly tone?: 'neutral' | 'positive' | 'warning' | 'error';
  readonly text: string;
}> = ({ tone = 'neutral', text }) => {
  const dotColor =
    tone === 'error'
      ? VIZ_INK.bad
      : tone === 'warning'
        ? VIZ_INK.warning
        : tone === 'positive'
          ? VIZ_INK.good
          : null;
  return (
    <div className="flex items-center gap-2">
      {dotColor && (
        <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ backgroundColor: dotColor }} />
      )}
      <span className="body-medium text-ui-on-surface">{text}</span>
    </div>
  );
};

export const ConnectionsBody: React.FC<{
  readonly sources?: readonly string[];
  readonly via?: string;
  readonly targets: readonly string[];
  readonly loading?: boolean;
  readonly emptyText?: string;
}> = ({
  sources = [ACC_VIEW_BLOCK_CLIENTS_LABEL],
  via = ACC_VIEW_BLOCK_HUB_LABEL,
  targets,
  loading = false,
  emptyText = ACC_VIEW_BLOCK_EMPTY,
}) => {
  if (targets.length === 0) {
    if (loading) {
      return (
        <div role="status" aria-label={ACC_VIEW_WIDGET_LOADING} className="flex items-center gap-2">
          <SkeletonLine width={96} className="body-medium" />
          <SkeletonLine width={120} delay={60} className="body-medium" />
        </div>
      );
    }
    return <span className="body-medium text-ui-on-surface-variant">{emptyText}</span>;
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex flex-wrap items-center gap-2">
        {sources.map((src) => (
          <StatusBadge key={src} variant="label" label={src} />
        ))}
      </div>
      <Icon size={16} aria-hidden className="text-ui-on-surface-variant">
        arrow_forward
      </Icon>
      {via && (
        <>
          <StatusBadge variant="label" label={via} />
          <Icon size={16} aria-hidden className="text-ui-on-surface-variant">
            arrow_forward
          </Icon>
        </>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {targets.map((tgt) => (
          <StatusBadge key={tgt} variant="label" label={tgt} />
        ))}
      </div>
    </div>
  );
};

export const MeterCardWidget: React.FC<ViewWidgetFrameProps & { readonly max?: number }> = ({
  id,
  title,
  reading,
  max,
  className,
  handle,
  customizing,
  onEdit,
  onRemove,
  onRenameTitle,
}) => {
  const { pct, targetLabel } = resolveMeterProgress(reading.value, reading.unit, max);
  const showTarget = reading.unit !== '%' || (typeof max === 'number' && Number.isFinite(max) && max > 0);
  const detail = reading.loading
    ? undefined
    : reading.unreadReason
      ? reading.unreadReason
      : showTarget
        ? targetLabel
        : undefined;

  return (
    <div
      id={id}
      aria-busy={reading.loading || undefined}
      className={cn(ACC_CARD, 'group/view-card justify-between', className)}
    >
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
      <MeterBody
        displayValue={reading.displayValue}
        pct={reading.hasValue === false ? 0 : pct}
        detail={detail}
        hint={reading.unreadReason || reading.basisLabel}
        loading={Boolean(reading.loading && !reading.hasValue)}
      />
    </div>
  );
};

export const KeyValueCardWidget: React.FC<ViewWidgetFrameProps> = ({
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
  footerAction,
}) => {
  const rows: KeyValueItemRow[] =
    reading.breakdown !== undefined
      ? reading.breakdown.map((b) => ({
          label: b.label,
          value: b.displayValue,
          target: b.agent ?? b.label,
        }))
      : reading.loading && !reading.hasValue
        ? []
        : [{ label: title, value: reading.displayValue }];
  const emptyText = reading.unreadReason || ACC_VIEW_BLOCK_EMPTY;

  return (
    <div
      id={id}
      aria-busy={reading.loading || undefined}
      className={cn(ACC_CARD, 'group/view-card justify-between', className)}
    >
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
      <KeyValueBody
        id={`${id}-kv`}
        rows={rows}
        loading={Boolean(reading.loading && !reading.hasValue)}
        emptyText={emptyText}
        onSelectItem={reading.breakdown !== undefined ? onSelectItem : undefined}
      />
      {footerAction && (
        <button
          id={`${id}-all`}
          type="button"
          className={ACC_TEXT_ACTION_SMALL}
          onClick={footerAction.onClick}
        >
          {footerAction.label}
        </button>
      )}
    </div>
  );
};

export const TimelineCardWidget: React.FC<ViewWidgetFrameProps> = ({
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
  footerAction,
}) => {
  const items: TimelineItemRow[] =
    reading.breakdown !== undefined
      ? reading.breakdown.map((b) => ({
          title: b.label,
          time: b.displayValue,
          target: b.agent ?? b.label,
        }))
      : reading.loading && !reading.hasValue
        ? []
        : [{ title, time: reading.displayValue }];
  const emptyText = reading.unreadReason || ACC_VIEW_BLOCK_EMPTY;

  return (
    <div
      id={id}
      aria-busy={reading.loading || undefined}
      className={cn(ACC_CARD, 'group/view-card justify-between', className)}
    >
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
      <TimelineBody
        id={`${id}-timeline`}
        items={items}
        loading={Boolean(reading.loading && !reading.hasValue)}
        emptyText={emptyText}
        onSelectItem={reading.breakdown !== undefined ? onSelectItem : undefined}
      />
      {footerAction && (
        <button
          id={`${id}-all`}
          type="button"
          className={ACC_TEXT_ACTION_SMALL}
          onClick={footerAction.onClick}
        >
          {footerAction.label}
        </button>
      )}
    </div>
  );
};

export const NoticeCardWidget: React.FC<
  ViewWidgetFrameProps & {
    readonly noticeTone?: 'neutral' | 'positive' | 'warning' | 'error';
    readonly noticeText?: string;
  }
> = ({
  id,
  title,
  noticeTone = 'neutral',
  noticeText = '',
  className,
  handle,
  customizing,
  onEdit,
  onRemove,
  onRenameTitle,
}) => (
  <div id={id} className={cn(ACC_CARD, 'group/view-card justify-between', className)}>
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
    <NoticeBody tone={noticeTone} text={noticeText} />
  </div>
);

export const ConnectionsCardWidget: React.FC<ViewWidgetFrameProps> = ({
  id,
  title,
  reading,
  className,
  handle,
  customizing,
  onEdit,
  onRemove,
  onRenameTitle,
}) => {
  const targets =
    reading.breakdown !== undefined
      ? reading.breakdown.map((b) => `${b.label} (${b.displayValue})`)
      : reading.loading && !reading.hasValue
        ? []
        : [`${title} (${reading.displayValue})`];
  const emptyText = reading.unreadReason || ACC_VIEW_BLOCK_EMPTY;

  return (
    <div
      id={id}
      aria-busy={reading.loading || undefined}
      className={cn(ACC_CARD, 'group/view-card justify-between', className)}
    >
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
      <ConnectionsBody
        targets={targets}
        loading={Boolean(reading.loading && !reading.hasValue)}
        emptyText={emptyText}
      />
    </div>
  );
};

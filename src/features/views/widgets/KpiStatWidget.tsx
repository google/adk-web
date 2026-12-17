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
import { SkeletonLine } from '../../../ui/feedback/Skeleton.tsx';
import { ACC_CARD, ACC_CARD_FIGURE, ACC_CARD_HEADER, ACC_CARD_TITLE } from '../../../ui/shared/card.ts';
import { HOVER_CARD_FIGURE_TRIGGER, HoverCard } from '../../../sdk/patterns/hover-card/HoverCard.tsx';
import { HeaderIconButton } from '../../../ui/shared/HeaderIconButton.tsx';
import { InlineDeleteGlyph } from '../../../ui/shared/InlineDeleteButton.tsx';
import { InlineEditableTitle } from '../../../platform/shared/InlineEditableTitle.tsx';
import { VizSparkline } from '../../../ui/shared/dataviz/VizParts.tsx';
import { VIZ_TONE_TEXT, vizTone, type VizDirection } from '../../../ui/shared/dataviz/viz.ts';
import type { ViewCardWidth, ViewMetricReading } from '../../../platform/views/index.ts';
import {
  ACC_VIEW_ACTION_REMOVE_WIDGET,
  ACC_VIEW_RENAME_WIDGET,
  ACC_VIEW_WIDGET_EDIT,
  ACC_VIEW_WIDGET_LOADING,
} from '../../../copy.ts';

interface ViewWidgetFooterAction {
  readonly label: string;
  readonly onClick: () => void;
}

export interface ViewWidgetFrameProps {
  readonly id: string;
  readonly title: string;
  readonly width?: ViewCardWidth;
  readonly reading: ViewMetricReading;
  readonly className?: string;
  readonly handle?: React.ReactNode;
  readonly customizing?: boolean;
  readonly onEdit?: () => void;
  readonly onRemove?: () => void;
  readonly onRenameTitle?: (nextTitle: string) => void;
  readonly onSelectItem?: (label: string) => void;
  readonly footerAction?: ViewWidgetFooterAction;
}

export const WidgetCardTitle: React.FC<{
  readonly id: string;
  readonly title: string;
  readonly onRenameTitle?: (nextTitle: string) => void;
}> = ({ id, title, onRenameTitle }) => (
  <h3 className={cn(ACC_CARD_TITLE, 'min-w-0', !onRenameTitle && 'truncate')}>
    {onRenameTitle ? (
      <InlineEditableTitle
        id={`${id}-inline-title`}
        value={title}
        ariaLabel={ACC_VIEW_RENAME_WIDGET}
        allowEmpty
        onCommit={onRenameTitle}
      />
    ) : (
      title
    )}
  </h3>
);

export const ViewWidgetHeaderControls: React.FC<{
  id: string;
  customizing?: boolean;
  onEdit?: () => void;
  onRemove?: () => void;
  handle?: React.ReactNode;
}> = ({ id, customizing, onEdit, onRemove, handle }) => {
  if (!customizing && !handle) return null;

  return (
    <div
      className={cn(
        'flex shrink-0 items-center gap-0.5 transition-opacity duration-short3 ease-standard motion-reduce:transition-none',
        'opacity-0 group-hover/view-card:opacity-100 group-focus-within/view-card:opacity-100 [@media(hover:none)]:opacity-100',
      )}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      {customizing && onEdit && (
        <HeaderIconButton id={`${id}-edit`} icon="edit" label={ACC_VIEW_WIDGET_EDIT} onClick={onEdit} />
      )}
      {customizing && onRemove && (
        <HeaderIconButton
          id={`${id}-remove`}
          icon={<InlineDeleteGlyph />}
          label={ACC_VIEW_ACTION_REMOVE_WIDGET}
          onClick={onRemove}
        />
      )}
      {handle}
    </div>
  );
};

export const KpiStatWidget: React.FC<ViewWidgetFrameProps> = ({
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
  const dir: VizDirection =
    reading.deltaDirection === 'up' || reading.deltaDirection === 'down' ? reading.deltaDirection : 'none';
  const tone = vizTone(dir, reading.upIsGood ?? null);
  const ink = dir === 'none' ? undefined : VIZ_TONE_TEXT[tone];
  const sparkValues = reading.series?.map((p) => p.value);
  const sparkPoints = reading.series?.map((p) => `${p.label}: ${p.displayValue ?? String(p.value)}`);
  const deltaShort = reading.deltaShort ?? reading.deltaText;
  const isInitialLoading = Boolean(reading.loading && !reading.hasValue);
  const figureHint = reading.unreadReason || reading.basisLabel;
  const statusHint = !isInitialLoading && reading.hasValue === false && reading.unreadReason
    ? reading.unreadReason
    : undefined;

  const figureEl = isInitialLoading ? (
    <span role="status" aria-label={ACC_VIEW_WIDGET_LOADING} className="inline-flex">
      <SkeletonLine width={88} className="headline-small" />
    </span>
  ) : (
    <span className={ACC_CARD_FIGURE}>{reading.displayValue}</span>
  );

  return (
    <div
      id={id}
      aria-busy={reading.loading || undefined}
      className={cn(ACC_CARD, 'group/view-card justify-between', className)}
    >
      <div className={cn(ACC_CARD_HEADER, 'justify-between gap-2')}>
        {!onRenameTitle && figureHint && !isInitialLoading ? (
          <h3 className={cn(ACC_CARD_TITLE, 'min-w-0 truncate')}>
            <HoverCard
              title={title}
              bullets={[figureHint]}
              interactive={false}
              trigger={(props) => (
                <button type="button" {...props} className={cn(HOVER_CARD_FIGURE_TRIGGER, 'min-w-0 max-w-full')}>
                  <span className="truncate">{title}</span>
                </button>
              )}
            />
          </h3>
        ) : (
          <WidgetCardTitle id={id} title={title} onRenameTitle={onRenameTitle} />
        )}
        <ViewWidgetHeaderControls
          id={id}
          customizing={customizing}
          onEdit={onEdit}
          onRemove={onRemove}
          handle={handle}
        />
      </div>
      <div className="flex min-w-0 flex-col gap-1">
        <div className="flex min-w-0 items-end justify-between gap-3">
          <div className="flex min-w-0 items-baseline gap-2">
            {figureHint && !isInitialLoading ? (
              <HoverCard
                title={title}
                bullets={[figureHint]}
                interactive={false}
                trigger={(props) => (
                  <button type="button" {...props} className={HOVER_CARD_FIGURE_TRIGGER}>
                    {figureEl}
                  </button>
                )}
              />
            ) : (
              figureEl
            )}
            {deltaShort && (
              <>
                {reading.deltaText && <span className="sr-only">{reading.deltaText}</span>}
                <span
                  aria-hidden
                  className={cn('inline-flex shrink-0 items-center gap-0.5 body-small font-[500] tabular-nums', ink)}
                >
                  {dir !== 'none' && (
                    <Icon size={16} className={ink}>
                      {dir === 'up' ? 'arrow_upward' : 'arrow_downward'}
                    </Icon>
                  )}
                  <span>{deltaShort}</span>
                </span>
              </>
            )}
          </div>
          {sparkValues && sparkValues.length > 1 && (
            <div className="w-[84px] shrink-0">
              <VizSparkline
                values={sparkValues}
                points={sparkPoints}
                height={26}
                min={0}
                label={title}
              />
            </div>
          )}
        </div>
        {statusHint && (
          <span className="body-small truncate text-ui-on-surface-variant">{statusHint}</span>
        )}
      </div>
    </div>
  );
};

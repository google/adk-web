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
import { SkeletonLine, boneWidth } from '../../../ui/feedback/Skeleton.tsx';
import { ACC_CARD, ACC_CARD_HEADER } from '../../../ui/shared/card.ts';
import { ACC_TEXT_ACTION_SMALL } from '../../../ui/shared/hoverInk.ts';
import { ACC_VIEW_BLOCK_EMPTY, ACC_VIEW_WIDGET_LOADING } from '../../../copy.ts';
import { ManagerBars, type ManagerBarItem } from '../../fleet/index.ts';
import { ViewWidgetHeaderControls, WidgetCardTitle, type ViewWidgetFrameProps } from './KpiStatWidget.tsx';

export const BarBreakdownWidget: React.FC<ViewWidgetFrameProps> = ({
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
  const items = reading.breakdown ?? [];
  const maxVal = items.reduce((m, item) => Math.max(m, item.value), 0) || 1;
  const rows: ManagerBarItem[] = items.map((item, idx) => ({
    id: `${item.label}-${idx}`,
    label: item.label,
    count: item.value,
    total: maxVal,
    value: item.displayValue,
    onClick: onSelectItem ? () => onSelectItem(item.agent ?? item.label) : undefined,
  }));
  const emptyMessage = reading.unreadReason || ACC_VIEW_BLOCK_EMPTY;

  return (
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
      {rows.length === 0 ? (
        reading.loading ? (
          <div role="status" aria-label={ACC_VIEW_WIDGET_LOADING} className="flex flex-col gap-2">
            {[0, 1, 2].map((i) => (
              <SkeletonLine key={i} width={`${boneWidth(85, i)}%`} delay={i * 60} className="body-medium" />
            ))}
          </div>
        ) : (
          <span className="body-medium text-ui-on-surface-variant">{emptyMessage}</span>
        )
      ) : (
        <ManagerBars
          id={`${id}-bars`}
          rows={rows}
          footer={
            footerAction ? (
              <button
                id={`${id}-all`}
                type="button"
                className={ACC_TEXT_ACTION_SMALL}
                onClick={footerAction.onClick}
              >
                {footerAction.label}
              </button>
            ) : undefined
          }
        />
      )}
    </div>
  );
};

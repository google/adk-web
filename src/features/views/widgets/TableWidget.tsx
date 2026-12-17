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

import React, { useMemo } from 'react';
import { cn } from '../../../lib/utils.ts';
import { Table, TableSkeleton, type TablePatternColumn } from '../../../sdk/patterns/table/Table.tsx';
import { ACC_TEXT_ACTION_SMALL } from '../../../ui/shared/hoverInk.ts';
import { ACC_CELL_TRUNCATE } from '../../../ui/shared/table/Table.tsx';
import { InlineBar } from '../../../ui/shared/dataviz/InlineBar.tsx';
import { InlineEditableTitle } from '../../../platform/shared/InlineEditableTitle.tsx';
import {
  ACC_VIEW_BLOCK_EMPTY,
  ACC_VIEW_RENAME_WIDGET,
  ACC_VIEW_TABLE_COL_ITEM,
  ACC_VIEW_TABLE_COL_SHARE,
  ACC_VIEW_TABLE_COL_VALUE,
  ACC_VIEW_WIDGET_LOADING,
} from '../../../copy.ts';
import { ViewWidgetHeaderControls, type ViewWidgetFrameProps } from './KpiStatWidget.tsx';

interface BreakdownTableRow {
  readonly label: string;
  readonly agent?: string;
  readonly value: number;
  readonly displayValue: string;
  readonly sharePct: number | null;
}

export const TableWidget: React.FC<ViewWidgetFrameProps> = ({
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
  const items = useMemo(() => reading.breakdown ?? [], [reading.breakdown]);
  const showShare = reading.isAdditive !== false;
  const rows = useMemo<readonly BreakdownTableRow[]>(() => {
    const total = showShare ? items.reduce((sum, item) => sum + Math.max(0, item.value), 0) : 0;
    return items.map((item) => {
      const share =
        !showShare
          ? null
          : typeof item.share === 'number' && Number.isFinite(item.share)
            ? item.share
            : total > 0
              ? Math.max(0, item.value) / total
              : 0;
      return {
        label: item.label,
        ...(item.agent ? { agent: item.agent } : {}),
        value: item.value,
        displayValue: item.displayValue,
        sharePct: share !== null ? Math.round(share * 100) : null,
      };
    });
  }, [items, showShare]);

  const maxVal = useMemo(() => items.reduce((m, item) => Math.max(m, item.value), 0) || 1, [items]);

  const columns = useMemo<readonly TablePatternColumn<BreakdownTableRow>[]>(() => {
    const base: TablePatternColumn<BreakdownTableRow>[] = [
      {
        key: 'label',
        label: ACC_VIEW_TABLE_COL_ITEM,
        fill: true,
        shrink: true,
        value: (r) => r.label,
        cell: (row) => (
          <InlineBar as="div" value={row.value} max={maxVal} className="min-w-0 px-2 py-1">
            <span className={ACC_CELL_TRUNCATE}>{row.label}</span>
          </InlineBar>
        ),
      },
      {
        key: 'value',
        label: ACC_VIEW_TABLE_COL_VALUE,
        numeric: true,
        value: (r) => r.value,
        cell: (row) => <span className="tabular-nums">{row.displayValue}</span>,
      },
    ];
    if (showShare) {
      base.push({
        key: 'share',
        label: ACC_VIEW_TABLE_COL_SHARE,
        numeric: true,
        value: (r) => r.sharePct ?? 0,
        cell: (row) => <span className="tabular-nums">{row.sharePct !== null ? `${row.sharePct}%` : '\u2013'}</span>,
      });
    }
    return base;
  }, [maxVal, showShare]);

  const emptyText = reading.unreadReason || ACC_VIEW_BLOCK_EMPTY;

  return (
    <div id={id} aria-busy={reading.loading || undefined} className={cn('group/view-card flex min-w-0 flex-1 flex-col', className)}>
      {reading.loading && rows.length === 0 ? (
        <TableSkeleton
          id={`${id}-grid`}
          title={title}
          label={ACC_VIEW_WIDGET_LOADING}
          columns={columns}
          rows={3}
          level={3}
        />
      ) : (
        <Table
          id={`${id}-grid`}
          title={title}
          titleContent={
            onRenameTitle ? (
              <InlineEditableTitle
                id={`${id}-inline-title`}
                value={title}
                ariaLabel={ACC_VIEW_RENAME_WIDGET}
                allowEmpty
                onCommit={onRenameTitle}
              />
            ) : undefined
          }
          level={3}
          headerActions={
            <ViewWidgetHeaderControls
              id={id}
              customizing={customizing}
              onEdit={onEdit}
              onRemove={onRemove}
              handle={handle}
            />
          }
          columns={columns}
          rows={rows}
          rowKey={(r) => r.label}
          initialSort={{ key: 'value', descending: true }}
          onOpen={onSelectItem ? (row) => onSelectItem(row.agent ?? row.label) : undefined}
          rowLabel={onSelectItem ? (row) => row.label : undefined}
          empty={{ text: emptyText }}
          resize={false}
        />
      )}
      {footerAction && (
        <div className="px-1 pt-2">
          <button
            id={`${id}-all`}
            type="button"
            className={ACC_TEXT_ACTION_SMALL}
            onClick={footerAction.onClick}
          >
            {footerAction.label}
          </button>
        </div>
      )}
    </div>
  );
};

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
 * Extension panel chart section body: renders each `chart` block as its own individual `ChartCard` separated by the
 * 16px card gap (`ConnectedColumns spacing="separate"`, never nested inside an outer wrapping card). When the chart
 * blocks opt into `customizable: true`, reuses core ACC's drag-to-reorder (`ConnectedColumns`), inline section edit
 * dismiss with Undo toast, tail `SectionGhostCard` + kit `Menu` restore, and `viewLayoutStore` persistence.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useReducedMotion } from 'framer-motion';
import { cn } from '../../lib/utils.ts';
import type { PanelChartBlock as PanelChartBlockType } from '../../hub/index.ts';
import { ConnectedColumns } from '../shared/calm/ConnectedColumns.tsx';
import {
  setViewHidden,
  setViewHiddenAll,
  setViewOrder,
  useViewHidden,
  useViewOrder,
} from '../views/viewLayoutStore.ts';
import { bindShortcuts } from '../../sdk/core/platform/shortcuts.ts';
import { toast } from '../../sdk/patterns/toast/toastStore.ts';
import { Menu } from '../../ui/menu/Menu.tsx';
import { MenuItem } from '../../ui/menu/MenuItem.tsx';
import { SectionGhostCard, SectionGhostRow } from '../../ui/shared/SectionGhostCard.tsx';
import { PanelChartBlock } from './PanelChartBlock.tsx';
import {
  ACC_PANEL_CHARTS_RESTORE_ALL,
  ACC_PANEL_CHARTS_RESTORE_TITLE,
  ACC_VIEW_SECTION_UNDO,
  accCardRemovedToast,
  accPanelChartsHiddenSubtitle,
  accPanelChartsRestoreAria,
} from '../../copy.ts';

export interface PanelChartItem {
  /** Stable identifier persisted in `viewLayoutStore` (`block.id` or derived slug). */
  readonly key: string;
  readonly block: PanelChartBlockType;
  readonly index: number;
}

const NOOP_REORDER = () => undefined;

function summaryForRange(block: PanelChartBlockType, activeRange?: string): string | undefined {
  const views = block.views;
  if (views && views.length > 0) {
    const active =
      (activeRange ? views.find((v) => v.id === activeRange) : undefined) ??
      (block.default_view ? views.find((v) => v.id === block.default_view) : undefined) ??
      views[0];
    if (active?.summary) return active.summary;
  }
  return block.summary;
}

export interface PanelChartGroupProps {
  readonly id: string;
  readonly sectionTitle: string;
  readonly storageViewId: string;
  readonly items: readonly PanelChartItem[];
  readonly activeRange?: string;
  readonly customizable: boolean;
  readonly editing: boolean;
  readonly onCancelEdit?: () => void;
  /** Optional left-aligned range selector rendered directly under the section title above the charts. */
  readonly topControl?: React.ReactNode;
}

export const PanelChartGroup: React.FC<PanelChartGroupProps> = ({
  id,
  sectionTitle,
  storageViewId,
  items,
  activeRange,
  customizable,
  editing,
  onCancelEdit,
  topControl,
}) => {
  const reduce = !!useReducedMotion();
  const [restoreAnchor, setRestoreAnchor] = useState<HTMLElement | null>(null);

  const defaultKeys = useMemo(() => items.map((item) => item.key), [items]);
  const byKey = useMemo(() => new Map(items.map((item) => [item.key, item])), [items]);

  const storedOrder = useViewOrder(storageViewId, defaultKeys);
  const storedHidden = useViewHidden(storageViewId);

  const orderedKeys = useMemo(
    () => (customizable ? storedOrder.filter((k) => byKey.has(k)) : defaultKeys),
    [customizable, storedOrder, byKey, defaultKeys],
  );
  const hiddenSet = useMemo(
    () => (customizable ? storedHidden : new Set<string>()),
    [customizable, storedHidden],
  );

  const shownItems = useMemo(
    () => orderedKeys.filter((k) => !hiddenSet.has(k)).map((k) => byKey.get(k)!),
    [orderedKeys, hiddenSet, byKey],
  );
  const hiddenItems = useMemo(
    () => defaultKeys.filter((k) => hiddenSet.has(k)).map((k) => byKey.get(k)!),
    [defaultKeys, hiddenSet, byKey],
  );

  const handleReorder = useCallback(
    (nextShownIds: string[]) => {
      if (!customizable) return;
      const queue = [...nextShownIds];
      const merged = orderedKeys.map((k) => (hiddenSet.has(k) ? k : (queue.shift() ?? k)));
      setViewOrder(storageViewId, merged, defaultKeys);
    },
    [customizable, orderedKeys, hiddenSet, storageViewId, defaultKeys],
  );

  const handleDismiss = useCallback(
    (chartKey: string, chartTitle: string) => {
      if (!customizable) return;
      setViewHidden(storageViewId, chartKey, true);
      toast.show(accCardRemovedToast(chartTitle), {
        action: {
          label: ACC_VIEW_SECTION_UNDO,
          onClick: () => {
            setViewHidden(storageViewId, chartKey, false);
          },
        },
      });
    },
    [customizable, storageViewId],
  );

  const handleRestore = useCallback(
    (chartKey: string) => {
      setViewHidden(storageViewId, chartKey, false);
      toast.dismiss();
      setRestoreAnchor(null);
    },
    [storageViewId],
  );

  const handleRestoreAll = useCallback(() => {
    setViewHiddenAll(storageViewId, []);
    toast.dismiss();
    setRestoreAnchor(null);
  }, [storageViewId]);

  useEffect(() => {
    if (!editing || !onCancelEdit) return undefined;
    return bindShortcuts(window, [
      {
        keys: 'escape',
        allowInInput: true,
        skipWhilePresent: '[role="dialog"], [role="menu"]',
        when: () => restoreAnchor === null,
        run: () => onCancelEdit(),
      },
    ]);
  }, [editing, onCancelEdit, restoreAnchor]);

  const showGhost = customizable && hiddenItems.length > 0 && (editing || shownItems.length === 0);
  const menuOpen = Boolean(restoreAnchor && showGhost && hiddenItems.length > 0);
  const ghostId = `${id}-restore-charts`;

  return (
    <div data-block="chart" data-panel-chart-group="" className="flex min-w-0 flex-col">
      {topControl && <div className="mb-4 min-w-0">{topControl}</div>}
      {shownItems.length > 0 && (
        <ConnectedColumns
          id={`${id}-charts`}
          label={sectionTitle}
          spacing="separate"
          frame="host"
          ghost="card"
          reorderable={customizable}
          columnsClassName={shownItems.length === 1 ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2'}
          items={shownItems.map((item) => ({
            id: item.key,
            label: item.block.title ?? item.key,
          }))}
          onReorder={customizable ? handleReorder : NOOP_REORDER}
          renderCard={(cardItem, ctx) => {
            const entry = byKey.get(cardItem.id)!;
            const chartTitle = entry.block.title ?? entry.key;
            return (
              <PanelChartBlock
                id={`${id}-chart-${entry.key}`}
                block={entry.block}
                activeRange={activeRange}
                handle={ctx.handle}
                editing={customizable && editing}
                onDismiss={customizable && editing ? () => handleDismiss(entry.key, chartTitle) : undefined}
                cardClassName={ctx.corners}
              />
            );
          }}
        />
      )}
      {customizable && (
        <SectionGhostRow open={showGhost} gap={false} reduce={reduce}>
          <div className={cn('flex w-full min-w-0', shownItems.length > 0 && 'pt-4')}>
            <SectionGhostCard
              id={ghostId}
              title={ACC_PANEL_CHARTS_RESTORE_TITLE}
              subtitle={accPanelChartsHiddenSubtitle(hiddenItems.length)}
              ariaLabel={accPanelChartsRestoreAria(sectionTitle)}
              onClick={() =>
                setRestoreAnchor((prev) => (prev ? null : document.getElementById(ghostId)))
              }
            />
          </div>
        </SectionGhostRow>
      )}
      {customizable && hiddenItems.length > 0 && (
        <Menu
          id={`${id}-restore-menu`}
          aria-labelledby={ghostId}
          anchorEl={restoreAnchor}
          open={menuOpen}
          onClose={() => setRestoreAnchor(null)}
          anchorInteractive
          className="min-w-[220px]"
        >
          {hiddenItems.map((entry) => (
            <MenuItem
              key={entry.key}
              id={`${id}-restore-${entry.key}`}
              role="menuitem"
              data-panel-chart-restore={entry.key}
              headline={entry.block.title ?? entry.key}
              trailingText={summaryForRange(entry.block, activeRange)}
              onClick={() => handleRestore(entry.key)}
            />
          ))}
          {hiddenItems.length > 1 && (
            <MenuItem
              id={`${id}-restore-all`}
              role="menuitem"
              data-panel-chart-restore-all=""
              headline={ACC_PANEL_CHARTS_RESTORE_ALL}
              onClick={handleRestoreAll}
            />
          )}
        </Menu>
      )}
    </div>
  );
};

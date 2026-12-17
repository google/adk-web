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
 * Shared board-card grid renderer (`ConnectedColumns` + `BoardCardSlot`) used by both `AnalyticsBoardSection` (on the
 * page canvas) and `CustomSectionDialog` (live preview pane) so both draw identical cards with zero circular imports.
 */
import React, { useCallback, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useReducedMotion } from 'framer-motion';
import { cn } from '../../../lib/utils.ts';
import { ROUTES } from '../../../routes.ts';
import { useAppNavigate } from '../../../platform/core/state.ts';
import { ConnectedColumns } from '../../../platform/shared/calm/ConnectedColumns.tsx';
import { ACC_CARD_RESIZING } from '../../../platform/shared/calm/StatusCard.tsx';
import {
  ALL_CARD_SPAN_STEPS,
  SPAN_BY_WIDTH,
  adjustRowSpansOnResize,
  widthOfSpan,
} from '../../../sdk/core/groups/cardSpans.ts';
import type { GridReflowItem } from '../../../sdk/core/motion/gridReflow.ts';
import { GridReflowMotion } from '../../../sdk/react/GridReflowMotion.tsx';
import {
  BOARD_ITEM,
  BOARD_ROOT,
  boardCornerClasses,
} from '../../../sdk/patterns/connected-cards/board.ts';
import { CardResizeHandle } from '../../../ui/shared/CardResizeHandle.tsx';
import { SectionGhostRow } from '../../../ui/shared/SectionGhostCard.tsx';
import { ACC_GROUP_GAP, ACC_STATUS_MORPH } from '../../../ui/shared/calm/statusGroup.ts';
import {
  getAtPointer,
  type A2uiSurfaceStore,
  type DataSourceDescriptor,
  type DataSourceReading,
} from '../../../platform/a2ui/index.ts';
import { findDataSourceMeasure } from '../../../platform/datasources/index.ts';
import {
  agentDrillTarget,
  customModuleDefaultTitle,
  customModuleMeasure,
  customModuleMeasureOf,
  defaultCardTitle,
  defaultCardWidthFor,
  resolveCardReading,
  type ViewCardSpec,
  type ViewCardWidth,
  type ViewMetricReading,
  type ViewScope,
  type ViewTelemetryState,
} from '../../../platform/views/index.ts';
import {
  ACC_CARD_WIDTH_FULL,
  ACC_CARD_WIDTH_HALF,
  ACC_CARD_WIDTH_QUARTER,
  ACC_CARD_WIDTH_THIRD,
  ACC_CARD_WIDTH_THREE_QUARTERS,
  ACC_CARD_WIDTH_TWO_THIRDS,
  ACC_VIEW_CARD_KIND_NOTICE,
  ACC_VIEW_GROUP_BY_AGENT,
  ACC_VIEW_GROUP_BY_CATEGORY,
  ACC_VIEW_GROUP_BY_ENV,
  ACC_VIEW_GROUP_BY_ERROR_TYPE,
  ACC_VIEW_GROUP_BY_EXTENSION,
  ACC_VIEW_GROUP_BY_MODEL,
  ACC_VIEW_GROUP_BY_NONE,
  ACC_VIEW_GROUP_BY_STAGE,
  ACC_VIEW_GROUP_BY_TOOL,
  accCardResizeCornerLabel,
  accCardResizeLabel,
  accCardSizeBadge,
  accViewAllAgentsLink,
} from '../../../copy.ts';
import {
  ConnectionsCardWidget,
  KeyValueCardWidget,
  MeterCardWidget,
  NoticeCardWidget,
  TimelineCardWidget,
} from './A2uiCardWidgets.tsx';
import { BarBreakdownWidget } from './BarBreakdownWidget.tsx';
import { DonutShareWidget } from './DonutShareWidget.tsx';
import { KpiStatWidget } from './KpiStatWidget.tsx';
import { TableWidget } from './TableWidget.tsx';
import { TimeSeriesWidget } from './TimeSeriesWidget.tsx';

const VIEW_GROUP_BY_LABELS: Readonly<Record<string, string>> = {
  none: ACC_VIEW_GROUP_BY_NONE,
  agent: ACC_VIEW_GROUP_BY_AGENT,
  model: ACC_VIEW_GROUP_BY_MODEL,
  tool: ACC_VIEW_GROUP_BY_TOOL,
  error_type: ACC_VIEW_GROUP_BY_ERROR_TYPE,
  env: ACC_VIEW_GROUP_BY_ENV,
  category: ACC_VIEW_GROUP_BY_CATEGORY,
  stage: ACC_VIEW_GROUP_BY_STAGE,
  extension: ACC_VIEW_GROUP_BY_EXTENSION,
};

const WIDTH_LABELS: Readonly<Record<ViewCardWidth, string>> = {
  quarter: ACC_CARD_WIDTH_QUARTER,
  third: ACC_CARD_WIDTH_THIRD,
  half: ACC_CARD_WIDTH_HALF,
  'two-thirds': ACC_CARD_WIDTH_TWO_THIRDS,
  'three-quarters': ACC_CARD_WIDTH_THREE_QUARTERS,
  full: ACC_CARD_WIDTH_FULL,
};

const formatBoardCardSize = (colSpan: number, rowSpan: 1 | 2): string =>
  accCardSizeBadge(WIDTH_LABELS[widthOfSpan(colSpan)], rowSpan === 2);

/** Keeps board card edit/delete controls and drag grip visible at rest while inline editing is active. */
const BOARD_EDITING_CONTROLS_VISIBLE =
  '[&_div.opacity-0]:!opacity-100 [&_[data-acc-col-grip-slot]>span]:!opacity-100';

const BOARD_GHOST_ROW_CORNERS = `rounded-ss-small rounded-se-small rounded-es-card rounded-ee-card ${ACC_STATUS_MORPH} group-has-[[data-acc-held]]/board:rounded-card`;

function queryBoardItems(host: HTMLElement): GridReflowItem[] {
  const out: GridReflowItem[] = [];
  for (const slot of host.querySelectorAll<HTMLElement>(':scope > [data-acc-col]')) {
    const key = slot.getAttribute('data-acc-col');
    const box = [...slot.children].find(
      (c): c is HTMLElement => c instanceof HTMLElement && !c.hasAttribute('data-acc-col-corner-grip'),
    );
    if (key && box) out.push({ key, el: slot, box });
  }
  return out;
}

function useCardReading(
  card: ViewCardSpec,
  store: A2uiSurfaceStore | undefined,
  telemetry: ViewTelemetryState | undefined,
  own?: ViewMetricReading | null,
): ViewMetricReading {
  const pointer = `/data/${card.id}`;
  const surfaceReading = useSyncExternalStore(
    (listener) => (store ? store.subscribePath(pointer, listener) : () => {}),
    () => (store ? (getAtPointer(store.getSnapshot().dataModel, pointer) as DataSourceReading | undefined) : undefined),
  );
  if (own !== undefined) {
    return own ?? { id: card.metric, provenance: 'preview', value: 0, displayValue: '\u2013', basisLabel: '' };
  }
  if (surfaceReading && typeof surfaceReading === 'object' && 'displayValue' in surfaceReading) {
    return {
      id: card.metric,
      provenance: surfaceReading.provenance,
      value: surfaceReading.value,
      displayValue: surfaceReading.displayValue,
      ...(surfaceReading.unit ? { unit: surfaceReading.unit } : {}),
      ...(surfaceReading.deltaText ? { deltaText: surfaceReading.deltaText } : {}),
      ...(surfaceReading.deltaShort ? { deltaShort: surfaceReading.deltaShort } : {}),
      ...(surfaceReading.deltaDirection ? { deltaDirection: surfaceReading.deltaDirection } : {}),
      ...(surfaceReading.upIsGood !== undefined ? { upIsGood: surfaceReading.upIsGood } : {}),
      ...(surfaceReading.series ? { series: surfaceReading.series } : {}),
      ...(surfaceReading.breakdown ? { breakdown: surfaceReading.breakdown } : {}),
      ...(surfaceReading.totalItems !== undefined ? { totalItems: surfaceReading.totalItems } : {}),
      basisLabel: surfaceReading.basisLabel,
    };
  }
  if (telemetry) {
    return resolveCardReading(telemetry, card);
  }
  return {
    id: card.metric,
    provenance: 'preview',
    value: 0,
    displayValue: '\u2013',
    basisLabel: '',
  };
}

function resolveTitleForCard(
  card: ViewCardSpec,
  descriptors?: readonly DataSourceDescriptor[],
): string {
  if (card.title) return card.title;
  if (card.kind === 'notice') return ACC_VIEW_CARD_KIND_NOTICE;
  const groupLabel = card.groupBy && card.groupBy !== 'none' ? (VIEW_GROUP_BY_LABELS[card.groupBy] ?? card.groupBy) : undefined;
  const sourceId = card.source ?? 'fleet_metrics';
  const measureId = card.measure ?? card.metric;
  const match = descriptors ? findDataSourceMeasure(descriptors, sourceId, measureId) : undefined;
  if (match) {
    return groupLabel ? `${match.measure.label} (${groupLabel})` : match.measure.label;
  }
  return defaultCardTitle(card.metric, card.groupBy, groupLabel);
}

/**
 * A card's title on a board written as section YAML or built as a custom section (`reported`): an untitled card is
 * named the way the leaf names a module ("Open signals by category"), so the leaf, custom sections and YAML speak one
 * vocabulary (UI review 13). Any other card keeps the board's own naming.
 */
export function boardCardTitle(
  card: ViewCardSpec,
  descriptors: readonly DataSourceDescriptor[] | undefined,
  reported: boolean,
): string {
  const measure = customModuleMeasureOf(card);
  if (reported && !card.title && card.kind !== 'notice' && customModuleMeasure(measure)) {
    return customModuleDefaultTitle(measure, card.groupBy ?? 'none');
  }
  return resolveTitleForCard(card, descriptors);
}

const BoardCardSlot: React.FC<{
  readonly viewId: string;
  readonly card: ViewCardSpec;
  readonly cardTitle: string;
  readonly scope?: ViewScope;
  readonly store?: A2uiSurfaceStore;
  readonly telemetry?: ViewTelemetryState;
  readonly customizing: boolean;
  readonly editable: boolean;
  readonly isSelected: boolean;
  readonly isResizing: boolean;
  readonly frameClass: string;
  readonly corners: string | undefined;
  readonly handle: React.ReactNode;
  readonly onSelectCard?: (cardId: string) => void;
  readonly onUpdateCard?: (cardId: string, next: ViewCardSpec) => void;
  readonly onEditCard?: (card: ViewCardSpec) => void;
  readonly onRemoveCard?: (cardId: string) => void;
  readonly onResizingChange?: (cardId: string | null) => void;
  readonly ownReading?: ViewMetricReading | null;
}> = ({
  viewId,
  card,
  cardTitle,
  scope,
  store,
  telemetry,
  customizing,
  editable,
  isSelected,
  isResizing,
  frameClass,
  corners,
  handle,
  onSelectCard,
  onUpdateCard,
  onEditCard,
  onRemoveCard,
  onResizingChange,
  ownReading,
}) => {
  const navigate = useAppNavigate();
  const reading = useCardReading(card, store, telemetry, ownReading);
  const isAgentCard = card.groupBy === 'agent';
  const totalItems = reading.totalItems ?? 0;
  const shownItems = reading.breakdown?.length ?? 0;
  const isCustomizingCard = customizing && editable;
  const isTall = card.rowSpan === 2;

  const commonProps = {
    id: `${viewId}-${card.id}`,
    title: cardTitle,
    width: card.width,
    reading,
    className: cn(frameClass, isTall && 'min-h-[280px]'),
    handle,
    customizing: isCustomizingCard,
    onEdit: isCustomizingCard && onEditCard ? () => onEditCard(card) : undefined,
    onRemove: isCustomizingCard && onRemoveCard ? () => onRemoveCard(card.id) : undefined,
    onRenameTitle:
      isCustomizingCard && onUpdateCard
        ? (nextTitle: string) => {
            const trimmed = nextTitle.trim();
            if (trimmed) {
              onUpdateCard(card.id, { ...card, title: trimmed });
            } else {
              const { title: _drop, ...rest } = card;
              onUpdateCard(card.id, rest);
            }
          }
        : undefined,
    onSelectItem:
      isAgentCard && !isCustomizingCard
        ? (agent: string) => {
            const target = agentDrillTarget(card.metric, agent);
            navigate(target.route, target.params);
          }
        : undefined,
    footerAction:
      isAgentCard && !isCustomizingCard && totalItems > shownItems
        ? {
            label: accViewAllAgentsLink(totalItems),
            onClick: () =>
              navigate(ROUTES.DEV_TOOLS_ADK_FLEET, {
                app: '',
                scope: '',
                view: '',
                env: scope && scope.env !== 'all' ? scope.env : '',
              }),
          }
        : undefined,
  };

  let widgetNode: React.ReactNode;
  if (card.kind === 'bar_breakdown') {
    widgetNode = <BarBreakdownWidget {...commonProps} />;
  } else if (card.kind === 'donut_share') {
    widgetNode = <DonutShareWidget {...commonProps} />;
  } else if (card.kind === 'time_series') {
    widgetNode = <TimeSeriesWidget {...commonProps} />;
  } else if (card.kind === 'table') {
    widgetNode = <TableWidget {...commonProps} />;
  } else if (card.kind === 'meter') {
    widgetNode = <MeterCardWidget {...commonProps} max={card.max} />;
  } else if (card.kind === 'key_value') {
    widgetNode = <KeyValueCardWidget {...commonProps} />;
  } else if (card.kind === 'timeline') {
    widgetNode = <TimelineCardWidget {...commonProps} />;
  } else if (card.kind === 'notice') {
    widgetNode = (
      <NoticeCardWidget
        {...commonProps}
        noticeTone={card.noticeTone}
        noticeText={card.noticeText}
      />
    );
  } else if (card.kind === 'connections') {
    widgetNode = <ConnectionsCardWidget {...commonProps} />;
  } else {
    widgetNode = <KpiStatWidget {...commonProps} />;
  }

  const defaultColSpan = SPAN_BY_WIDTH[defaultCardWidthFor(card.kind, card.groupBy ?? 'none')] ?? 4;

  return (
    <div
      data-card-editing={isCustomizingCard ? '' : undefined}
      data-card-resizing={isResizing ? '' : undefined}
      data-board-row-span={isTall ? '2' : undefined}
      className={cn(
        'group/view-card relative flex min-w-0 flex-1 flex-col rounded-card transition-colors',
        corners,
        isTall && 'min-h-[280px]',
        isCustomizingCard && BOARD_EDITING_CONTROLS_VISIBLE,
        isCustomizingCard && onSelectCard && 'cursor-pointer',
        isResizing
          ? ACC_CARD_RESIZING
          : isSelected
            ? 'outline outline-2 -outline-offset-2 outline-ui-on-surface'
            : isCustomizingCard && 'hover:outline hover:outline-1 hover:-outline-offset-1 hover:outline-ui-on-surface-low',
      )}
      onClickCapture={
        isCustomizingCard
          ? (e) => {
              const anchor = (e.target as HTMLElement | null)?.closest('a[href]');
              if (anchor) e.preventDefault();
            }
          : undefined
      }
      onClick={isCustomizingCard && onSelectCard ? () => onSelectCard(card.id) : undefined}
    >
      {widgetNode}
      {isCustomizingCard && onUpdateCard && (
        <CardResizeHandle
          id={`${viewId}-${card.id}-resize`}
          colSpan={SPAN_BY_WIDTH[card.width] ?? 4}
          steps={ALL_CARD_SPAN_STEPS}
          rowSpan={isTall ? 2 : 1}
          defaultColSpan={defaultColSpan}
          defaultRowSpan={1}
          resizeLabel={accCardResizeLabel(cardTitle)}
          cornerLabel={accCardResizeCornerLabel(cardTitle)}
          formatValueText={formatBoardCardSize}
          containerSelector="[data-acc-columns]"
          onDraggingChange={(dragging) => onResizingChange?.(dragging ? card.id : null)}
          onChange={({ colSpan, rowSpan }) => {
            const nextWidth = widthOfSpan(colSpan);
            const { rowSpan: _prevRowSpan, ...baseCard } = card;
            const nextCard: ViewCardSpec = {
              ...baseCard,
              width: nextWidth,
              ...(rowSpan === 2 ? { rowSpan: 2 as const } : {}),
            };
            onUpdateCard(card.id, nextCard);
          }}
        />
      )}
    </div>
  );
};

export interface BoardCardsGridProps {
  readonly viewId: string;
  readonly sectionId: string;
  readonly title: string;
  readonly items: readonly ViewCardSpec[];
  readonly byId: ReadonlyMap<string, ViewCardSpec>;
  readonly scope?: ViewScope;
  readonly telemetry?: ViewTelemetryState;
  readonly store?: A2uiSurfaceStore;
  readonly descriptors?: readonly DataSourceDescriptor[];
  readonly reported: boolean;
  readonly customizing: boolean;
  readonly editable: boolean;
  readonly selectedCardId?: string | null;
  readonly moduleReadings: ReadonlyMap<string, ViewMetricReading | null>;
  /** Optional tail ghost card rendered as the final connected card in the flex-wrap board when `customizing && editable`. */
  readonly ghostCard?: React.ReactNode;
  readonly onReorder?: (nextIds: string[]) => void;
  readonly onSelectCard?: (cardId: string) => void;
  readonly onUpdateCard?: (cardId: string, next: ViewCardSpec) => void;
  readonly onEditCard?: (card: ViewCardSpec) => void;
  readonly onRemoveCard?: (cardId: string) => void;
}

const NOOP_REORDER = () => undefined;

export const BoardCardsGrid: React.FC<BoardCardsGridProps> = ({
  viewId,
  sectionId,
  title,
  items,
  byId,
  scope,
  telemetry,
  store,
  descriptors,
  reported,
  customizing,
  editable,
  selectedCardId = null,
  moduleReadings,
  ghostCard,
  onReorder,
  onSelectCard,
  onUpdateCard,
  onEditCard,
  onRemoveCard,
}) => {
  const reduce = !!useReducedMotion();
  const boardId = `${viewId}-${sectionId}-board`;
  const showGhost = customizing && editable && Boolean(ghostCard);
  const [resizingCardId, setResizingCardId] = useState<string | null>(null);
  const boardHostRef = useRef<HTMLElement | null>(null);
  const heightShellRef = useRef<HTMLDivElement | null>(null);

  const bindBoardWrap = useCallback((el: HTMLDivElement | null) => {
    boardHostRef.current = el?.querySelector<HTMLElement>('[data-acc-columns]') ?? null;
  }, []);

  const itemIds = useMemo(() => items.map((c) => c.id), [items]);
  const sizeSignature = items.map((c) => `${c.id}:${c.width}:${c.rowSpan ?? 1}`).join('|');

  const handleUpdateCard = useCallback(
    (cardId: string, next: ViewCardSpec) => {
      const prev = byId.get(cardId);
      if (prev && prev.width !== next.width && onUpdateCard) {
        const idx = items.findIndex((c) => c.id === cardId);
        if (idx >= 0) {
          const rawSpans = items.map((c) => SPAN_BY_WIDTH[c.width] ?? 4);
          const adjusted = adjustRowSpansOnResize(rawSpans, idx, SPAN_BY_WIDTH[next.width] ?? 4, 3, 12);
          items.forEach((c, i) => {
            if (c.id === cardId) return;
            const nextSibWidth = widthOfSpan(adjusted[i] ?? 4);
            if (nextSibWidth !== c.width) {
              onUpdateCard(c.id, { ...c, width: nextSibWidth });
            }
          });
        }
      }
      onUpdateCard?.(cardId, next);
    },
    [byId, items, onUpdateCard],
  );

  // Preserve the exact board card layout while editing; connect bottom outer corners to the full-width ghost row below.
  const allCorners = showGhost ? boardCornerClasses(items.map((c) => c.width), true) : null;

  const styledGhost =
    showGhost && React.isValidElement<{ corners?: string; className?: string }>(ghostCard)
      ? React.cloneElement(ghostCard, {
          corners: BOARD_GHOST_ROW_CORNERS,
          className: cn('min-h-[132px]', ghostCard.props.className),
        })
      : ghostCard;

  if (items.length === 0) {
    if (!showGhost) return null;
    const renderEmptySlot = (slotIdx: 0 | 1) => {
      const slotCorners =
        slotIdx === 0
          ? 'rounded-ss-card rounded-se-card rounded-es-small rounded-ee-small sm:rounded-se-small sm:rounded-es-card'
          : 'rounded-ss-small rounded-se-small rounded-es-card rounded-ee-card sm:rounded-se-card sm:rounded-es-small';
      const node = React.isValidElement<{ id?: string; corners?: string; className?: string }>(ghostCard)
        ? React.cloneElement(ghostCard, {
            id: slotIdx === 0 ? ghostCard.props.id : `${ghostCard.props.id ?? boardId}-2`,
            corners: cn(slotCorners, ACC_STATUS_MORPH),
            className: cn('min-h-[132px]', ghostCard.props.className),
          })
        : ghostCard;
      return (
        <div
          key={slotIdx}
          role="listitem"
          data-board-ghost=""
          data-board-empty-slot={slotIdx}
          data-board-width="half"
          className={cn('relative flex min-w-0 flex-col', BOARD_ITEM)}
        >
          {node}
        </div>
      );
    };
    return (
      <div
        id={boardId}
        role="list"
        aria-label={title}
        data-acc-columns=""
        data-board-empty-pair=""
        className={cn('relative', ACC_GROUP_GAP, BOARD_ROOT)}
      >
        {renderEmptySlot(0)}
        {renderEmptySlot(1)}
      </div>
    );
  }

  return (
    <div key={boardId} ref={bindBoardWrap} className="group/board min-w-0">
      <div ref={heightShellRef} data-grid-height-shell="" className="min-w-0">
        <ConnectedColumns
          id={boardId}
          label={title}
          form="board"
          frame="host"
          ghost="card"
          items={items.map((c) => ({
            id: c.id,
            label: boardCardTitle(c, descriptors, reported),
            width: c.width,
          }))}
          onReorder={onReorder ?? NOOP_REORDER}
          renderCard={(item, ctx) => {
            const card = byId.get(item.id)!;
            const cardTitle = boardCardTitle(card, descriptors, reported);
            const isSelected = customizing && editable && selectedCardId === card.id;
            const corners = allCorners
              ? ctx.held
                ? ACC_STATUS_MORPH
                : cn(allCorners[ctx.index], ACC_STATUS_MORPH)
              : ctx.corners;
            return (
              <BoardCardSlot
                viewId={viewId}
                card={card}
                cardTitle={cardTitle}
                scope={scope}
                store={store}
                telemetry={telemetry}
                customizing={customizing}
                editable={editable}
                isSelected={isSelected}
                isResizing={resizingCardId === card.id}
                frameClass={cn('flex-1', corners)}
                corners={corners}
                handle={ctx.handle}
                onSelectCard={onSelectCard}
                onUpdateCard={onUpdateCard ? handleUpdateCard : undefined}
                onEditCard={onEditCard}
                onRemoveCard={onRemoveCard}
                onResizingChange={setResizingCardId}
                ownReading={moduleReadings.has(card.id) ? moduleReadings.get(card.id) : undefined}
              />
            );
          }}
        />
      </div>
      <SectionGhostRow
        open={showGhost}
        gap={items.length > 0}
        reduce={reduce}
        className="group-has-[[data-acc-drag-source]]/board:pointer-events-none"
      >
        {styledGhost}
      </SectionGhostRow>
      <GridReflowMotion
        hostRef={boardHostRef}
        shellRef={heightShellRef}
        ids={itemIds}
        layoutSig={sizeSignature}
        dragging={false}
        fast={resizingCardId !== null}
        reduce={reduce}
        queryItems={queryBoardItems}
      />
    </div>
  );
};

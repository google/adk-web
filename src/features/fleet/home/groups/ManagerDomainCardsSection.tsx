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
 * Shared Manager domain section card cluster:
 * renders a 3-column-max `StatusGrid` inside `StatusCluster`, with the section's chart or table as the grid's
 * `tail` (it fills the last row's empty slots), portals header controls into `HomeGroup`, and enters
 * full inline editing directly on the page (no `KeyMetricsDialog` modal).
 *
 * Every card moves, resizes, edits, and deletes inline — the tail chart card too (`__tail__` in `sectionCardState.ts`):
 * - Cards' pick/order live in the section's `KeyMetricsStore`; the tail chart's place lives in `<store key>.tail`.
 * - Per-card width/rowSpan overrides (`<store key>.sizes`), in-place `ViewCardSpec` overrides (`<store key>.overrides`,
 *   including `__tail__`), tail visibility (`<store key>.tailHidden`), and standalone title (`<store key>.title`) live
 *   in `platform/views/sectionCardState.ts`.
 * - Custom modules (`<store key>.custom`) and overridden cards read through `CustomModuleEntries` from the section's
 *   own `moduleSources` so figures and breakdowns always agree with the section (`platform/views/customModules.ts`).
 * - `CardModal` is accessed strictly through `useCustomModuleHost()` (`customModuleContext.tsx`) so
 *   `features/fleet/` never imports from `features/views/`.
 */
import React, { useCallback, useContext, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ACC_CARD_WIDTH_FULL,
  ACC_CARD_WIDTH_HALF,
  ACC_CARD_WIDTH_QUARTER,
  ACC_CARD_WIDTH_THIRD,
  ACC_CARD_WIDTH_THREE_QUARTERS,
  ACC_CARD_WIDTH_TWO_THIRDS,
  ACC_GHOST_CARD_SUBTITLE,
  ACC_GHOST_CARD_TITLE,
  ACC_KM_DIALOG_MIN,
  ACC_VIEW_SECTION_UNDO,
  accCardAddedToast,
  accCardDeleteLabel,
  accCardEditLabel,
  accCardRemovedToast,
  accCardResizeCornerLabel,
  accCardResizeLabel,
  accCardSizeBadge,
  accCardUpdatedToast,
  accEditSection,
  accGhostCardAria,
} from '../../../../copy.ts';
import { cn } from '../../../../lib/utils.ts';
import type { KeyMetricsEntry } from '../../../../platform/metrics/keyMetricsTypes.ts';
import { HeaderControl, HeaderControlSlot, useHeaderControlSlot } from '../../../../platform/shared/HeaderControl.tsx';
import {
  ACC_CARD_RESIZING,
  ACC_STATUS_CORNER_INLINE,
  ACC_STATUS_HANDLE_EDITING,
  StatusCard,
  type Status,
} from '../../../../platform/shared/calm/StatusCard.tsx';
import { StatusGrid } from '../../../../platform/shared/calm/StatusGrid.tsx';
import { StatusTailCard } from '../../../../platform/shared/calm/StatusTailCard.tsx';
import { keyMetricsStore, shownKeysOf, useKeyMetricList } from '../../../../platform/shared/keyMetricsStore.ts';
import { createStoredState, type StoredState } from '../../../../platform/storage/storedState.ts';
import {
  CustomModuleEntries,
  SectionAddModuleInline,
  customModuleTitleOf,
  useCustomModuleHost,
  useSectionCustomModules,
} from '../../../../platform/views/customModuleContext.tsx';
import {
  addCustomModule,
  customModuleKey,
  customModulesStore,
  isCustomModuleKey,
  removeCustomModule,
  sectionFiguresOf,
  type CustomModuleSources,
} from '../../../../platform/views/customModules.ts';
import {
  defaultCardSpecForKey,
  removeSectionCardOverride,
  removeSectionCardSize,
  sectionCardOverridesStore,
  sectionCardSizesStore,
  sectionTailHiddenStore,
  setSectionCardOverride,
  setSectionCardSize,
  setSectionCardSizesBatch,
  setSectionTailHidden,
  useSectionCardOverrides,
  useSectionCardSizes,
  useSectionStandaloneTitle,
  useSectionTailHidden,
  type CardSizeSpec,
} from '../../../../platform/views/sectionCardState.ts';
import { useSectionEdit } from '../../../../platform/views/sectionDelete.tsx';
import { useSectionInlineEdit, useSyncSectionInlineEdit } from '../../../../platform/views/sectionInlineEdit.tsx';
import { sectionScopeSuffix, useSectionScope } from '../../../../platform/views/sectionScope.ts';
import type { ViewCardSpec, ViewCardWidth } from '../../../../platform/views/viewTypes.ts';
import {
  RESIZE_SPAN_STEPS,
  SPAN_BY_WIDTH,
  adjustRowSpansOnResize,
  baseSpansFromFill,
  defaultSpanForColumns,
  packSpanRows,
  widthOfSpan,
  type CardSpanSpec,
} from '../../../../sdk/core/groups/cardSpans.ts';
import { toast } from '../../../../sdk/patterns/toast/toastStore.ts';
import { CardResizeHandle } from '../../../../ui/shared/CardResizeHandle.tsx';
import { HeaderIconButton } from '../../../../ui/shared/HeaderIconButton.tsx';
import { InlineDeleteGlyph } from '../../../../ui/shared/InlineDeleteButton.tsx';
import { SectionGhostCard } from '../../../../ui/shared/SectionGhostCard.tsx';
import { StatusCluster, StatusTailGripContext, useStatusCluster } from '../../../../ui/shared/calm/StatusCluster.tsx';
import { useCardTargetLinkBuilder, useManagerDetailLinkBuilder, type CardLinkTarget } from '../detail/HomeDetailLink.tsx';
import { useManagerHomeData } from '../managerHomeContext.tsx';
import { COST_KPI_STORE_KEY } from './costModel.ts';
import { GOVERNANCE_KPI_STORE_KEY } from './governanceModel.ts';
import { INVENTORY_KPI_STORE_KEY } from './inventoryModel.ts';
import { ISSUES_KPI_STORE_KEY } from './issuesModel.ts';

export interface ManagerDomainCardItem {
  key: string;
  view?: string;
  to?: CardLinkTarget;
  status: Status;
}

/** Each section's chart place (`<store key>.tail`): the cards before it, or null for last. One store per key. */
const tailPlaces = new Map<string, StoredState<number | null>>();
export function tailPlaceStore(storeKey: string): StoredState<number | null> {
  let place = tailPlaces.get(storeKey);
  if (!place) {
    place = createStoredState<number | null>({
      key: `${storeKey}.tail`,
      defaultValue: null,
      parse: (raw) => (/^\d+$/.test(raw) ? Number(raw) : undefined),
      serialize: (at) => (at === null ? null : String(at)),
    });
    tailPlaces.set(storeKey, place);
  }
  return place;
}

export interface ManagerDomainCardsSectionProps {
  id: string;
  sectionTitle: string;
  storeKey: string;
  items: readonly ManagerDomainCardItem[];
  defaults: readonly string[];
  /** The section's chart or table, the cluster's closing card (`StatusTailCard`). */
  tail?: React.ReactNode;
  /** Its title: the name its grip and the live region use. */
  tailLabel?: string;
  /** Inside a view, enables adding custom cards in this section. Default on. */
  customModules?: boolean;
  /** The data point the card modal starts on; default the section's own first measure. */
  customModuleDefault?: string;
  /**
   * The section's own splits by `sectionBreakdownKey` (Cost & usage: Spend by model), so a module of the same pair
   * shows the section's rows (R5.3a).
   */
  moduleBreakdowns?: CustomModuleSources['sectionBreakdowns'];
  /**
   * Controls that lead Edit on the header's title line (Active issues' Data sources): drawn
   * in a slot just before Edit, so the run keeps one order however late a control mounts (UI review 5).
   */
  headerLead?: React.ReactNode;
}

/** Key used in `cardOverrides` and `cardSizes` for a Manager domain section's tail chart card. */
const TAIL_KEY = '__tail__';

/** Each section's first measure, where the card modal starts. */
const MODULE_DEFAULT_BY_STORE: Readonly<Record<string, string>> = {
  [INVENTORY_KPI_STORE_KEY]: 'active_agents',
  [COST_KPI_STORE_KEY]: 'spend',
  [ISSUES_KPI_STORE_KEY]: 'error_rate',
  [GOVERNANCE_KPI_STORE_KEY]: 'open_signals',
};

/** Built-in descriptor key in `defaultCardSpecForKey` for each Manager domain section's tail chart card. */
const TAIL_DESCRIPTOR_BY_STORE: Readonly<Record<string, string>> = {
  [INVENTORY_KPI_STORE_KEY]: 'tail-inventory',
  [COST_KPI_STORE_KEY]: 'tail-cost',
  [ISSUES_KPI_STORE_KEY]: 'tail-issues',
  [GOVERNANCE_KPI_STORE_KEY]: 'tail-governance',
};

const WIDTH_LABELS: Readonly<Record<ViewCardWidth, string>> = {
  quarter: ACC_CARD_WIDTH_QUARTER,
  third: ACC_CARD_WIDTH_THIRD,
  half: ACC_CARD_WIDTH_HALF,
  'two-thirds': ACC_CARD_WIDTH_TWO_THIRDS,
  'three-quarters': ACC_CARD_WIDTH_THREE_QUARTERS,
  full: ACC_CARD_WIDTH_FULL,
};

const formatCardSizeText = (colSpan: number, rowSpan: 1 | 2): string => {
  const exact = colSpan === 3 || colSpan === 4 || colSpan === 6 || colSpan === 8 || colSpan === 9 || colSpan === 12;
  const label = exact ? WIDTH_LABELS[widthOfSpan(colSpan)] : `${colSpan}/12`;
  return accCardSizeBadge(label, rowSpan === 2);
};

const NO_ENTRIES: readonly KeyMetricsEntry[] = [];
const EMPTY_OVERRIDE_STATUSES: ReadonlyMap<string, Status> = new Map();

type StatusTailCardProps = React.ComponentProps<typeof StatusTailCard>;
const isStatusTailCardElement = (node: React.ReactNode): node is React.ReactElement<StatusTailCardProps> =>
  React.isValidElement(node) && node.type === StatusTailCard;

type CardModalTarget =
  | { readonly mode: 'add' }
  | { readonly mode: 'edit'; readonly targetKey: string; readonly isTail: boolean; readonly initialCard: ViewCardSpec };

/** Computes the default 12-track span the tail card takes in `MetricGrid` given the KPI cards' spans. */
function computeDefaultTailColSpan(
  keys: readonly string[],
  cardSizes: Readonly<Record<string, CardSizeSpec>>,
): number {
  if (keys.length === 0) return 12;
  const baseSpan = defaultSpanForColumns(3);
  const spans = keys.map((key) => {
    const cardId = isCustomModuleKey(key) ? key.slice('custom.'.length) : undefined;
    const size = cardSizes[key] ?? (cardId ? cardSizes[cardId] : undefined);
    return size ? (size.colSpan ?? SPAN_BY_WIDTH[size.width]) : baseSpan;
  });
  const rows = packSpanRows(spans, 12);
  if (rows.length === 0) return 12;
  const lastRow = rows[rows.length - 1]!;
  const used = lastRow.reduce((sum, idx) => sum + spans[idx]!, 0);
  const rem = 12 - used;
  return rem >= 3 ? rem : 12;
}

/** What the section's modules read (Manager Home data): the section draws its modules and overrides from it, and `CardModal` previews from the same sources. */
function useDomainModuleSources(
  items: ManagerDomainCardsSectionProps['items'],
  moduleBreakdowns: ManagerDomainCardsSectionProps['moduleBreakdowns'],
) {
  const { fleetMetrics, scope } = useManagerHomeData();
  return useMemo(
    () => ({
      fleet: fleetMetrics ?? null,
      agents: scope.team ? new Set(scope.byAgent.keys()) : null,
      sectionFigures: sectionFiguresOf(items),
      sectionBreakdowns: moduleBreakdowns,
    }),
    [fleetMetrics, scope.team, scope.byAgent, items, moduleBreakdowns],
  );
}

/**
 * Renders an overridden tail card (`cardOverrides['__tail__']`) as a `StatusCard` inside the `StatusGrid` tail slot,
 * consuming `StatusTailGripContext` and `useStatusCluster()` so drag-reordering and connected corners stay intact.
 */
const OverriddenTailCard: React.FC<{
  readonly status: Status;
  readonly editing: boolean;
  readonly editActions?: React.ReactNode;
  readonly resizeOverlay?: React.ReactNode;
  readonly resizing: boolean;
}> = ({ status, editing, editActions, resizeOverlay, resizing }) => {
  const grip = useContext(StatusTailGripContext);
  const cluster = useStatusCluster();
  return (
    <StatusCard
      status={status}
      frame="cell"
      corners={cluster?.tailCorners}
      morph={cluster?.morph}
      handle={grip}
      editing={editing}
      editActions={editing ? editActions : undefined}
      resizeOverlay={editing ? resizeOverlay : undefined}
      resizing={resizing}
      className="flex-1"
    />
  );
};

/**
 * Wraps composite tail chart components (`InventoryDeploymentsChart`, `IssuesSeverityChart`) during inline edit mode
 * with aligned top-right edit/delete + grip controls and edge/corner resize handles while keeping body interactions off.
 */
const TailEditWrapper: React.FC<{
  readonly editActions: React.ReactNode;
  readonly resizeOverlay: React.ReactNode;
  readonly resizing: boolean;
  readonly children: React.ReactNode;
}> = ({ editActions, resizeOverlay, resizing, children }) => {
  const grip = useContext(StatusTailGripContext);
  const cluster = useStatusCluster();
  return (
    <div
      data-card-editing=""
      data-acc-tail-edit-wrapper=""
      className={cn(
        'relative flex min-w-0 flex-1 rounded-card',
        cluster?.tailCorners,
        '[&_[data-acc-status-tail-head]]:pe-28',
        '[&_[data-acc-status-tail-body]]:pointer-events-none',
        resizing && ACC_CARD_RESIZING,
      )}
    >
      <StatusTailGripContext.Provider value={null}>{children}</StatusTailGripContext.Provider>
      <span
        className="absolute end-6 top-6 z-10 flex shrink-0 items-center gap-0.5 body-small"
        data-acc-status-actions=""
      >
        <span className="inline-flex h-[1lh] shrink-0 items-center gap-0.5" data-acc-status-edit-actions="">
          {editActions}
        </span>
        {grip && (
          <span className={ACC_STATUS_CORNER_INLINE} data-acc-status-corner="">
            <span className={ACC_STATUS_HANDLE_EDITING} data-acc-status-handle="">
              {grip}
            </span>
          </span>
        )}
      </span>
      {resizeOverlay}
    </div>
  );
};

interface DomainGridViewProps {
  readonly id: string;
  readonly effectiveTitle: string;
  readonly storeKey: string;
  readonly items: readonly ManagerDomainCardItem[];
  readonly shown: readonly string[];
  readonly defaultKeys: readonly string[];
  readonly change: (keys: readonly string[]) => void;
  readonly reset: () => void;
  readonly tail?: React.ReactNode;
  readonly tailTitle: string;
  readonly tailAt: number | null;
  readonly tailPlace: StoredState<number | null>;
  readonly tailHidden: boolean;
  readonly showTail: boolean;
  readonly cardSizes: Readonly<Record<string, CardSizeSpec>>;
  readonly cardOverrides: Readonly<Record<string, ViewCardSpec>>;
  readonly modules: readonly ViewCardSpec[];
  readonly extra: readonly KeyMetricsEntry[];
  readonly overrideStatuses: ReadonlyMap<string, Status>;
  readonly editing: boolean;
  readonly resizingId: string | null;
  readonly setResizingId: React.Dispatch<React.SetStateAction<string | null>>;
  readonly canEditCards: boolean;
  readonly canAddCards: boolean;
  readonly defaultTailColSpan: number;
  readonly onOpenAddCard: (triggerId?: string) => void;
  readonly onOpenEditCard: (cardKey: string, title: string, triggerId?: string) => void;
  readonly onOpenEditTail: (title: string, triggerId?: string) => void;
  readonly onDeleteCard: (cardKey: string, title: string) => void;
  readonly onDeleteTail: (title: string) => void;
  readonly onResizeCard: (cardKey: string, colSpan: number, rowSpan: 1 | 2, defaultColSpan: number) => void;
}

const DomainGridView: React.FC<DomainGridViewProps> = ({
  id,
  effectiveTitle,
  items,
  shown,
  defaultKeys,
  change,
  reset,
  tail,
  tailTitle,
  tailAt,
  tailPlace,
  showTail,
  cardSizes,
  extra,
  overrideStatuses,
  editing,
  resizingId,
  setResizingId,
  canEditCards,
  canAddCards,
  defaultTailColSpan,
  onOpenAddCard,
  onOpenEditCard,
  onOpenEditTail,
  onDeleteCard,
  onDeleteTail,
  onResizeCard,
}) => {
  const linkFor = useManagerDetailLinkBuilder();
  const targetLinkFor = useCardTargetLinkBuilder();

  const catalog = useMemo<KeyMetricsEntry[]>(
    () => [
      ...items.map((item) => {
        const overridden = overrideStatuses.get(item.key);
        if (overridden) {
          return {
            key: item.key,
            status: {
              ...overridden,
              id: item.status.id,
            },
          };
        }
        return {
          key: item.key,
          status: {
            ...item.status,
            link: item.to
              ? targetLinkFor(item.to, item.status.title)
              : item.view
                ? linkFor(item.view, item.status.title)
                : undefined,
          },
        };
      }),
      ...extra.map((entry) => {
        const overridden = overrideStatuses.get(entry.key);
        if (!overridden) return entry;
        return {
          key: entry.key,
          status: {
            ...overridden,
            id: entry.status.id,
          },
        };
      }),
    ],
    [items, overrideStatuses, linkFor, targetLinkFor, extra],
  );

  const byKey = useMemo(() => new Map(catalog.map((e) => [e.key, e])), [catalog]);
  const keyOf = useMemo(() => new Map(catalog.map((e) => [e.status.id, e.key])), [catalog]);
  const titleOfStatus = useMemo(() => new Map(catalog.map((e) => [e.status.id, e.status.title])), [catalog]);

  const statuses = useMemo(
    () =>
      shown.flatMap((k) => {
        const entry = byKey.get(k);
        return entry ? [entry.status] : [];
      }),
    [shown, byKey],
  );

  const tailDomId = `${id}-tail`;
  const tailOverrideStatus = useMemo<Status | null>(() => {
    const overridden = overrideStatuses.get(TAIL_KEY);
    if (!overridden) return null;
    return {
      ...overridden,
      id: `${id}-tail-card`,
    };
  }, [overrideStatuses, id]);

  const tailDisplayTitle = tailOverrideStatus?.title ?? tailTitle;

  const customSpans = useMemo<Readonly<Record<string, CardSpanSpec>> | undefined>(() => {
    const out: Record<string, CardSpanSpec> = {};
    let hasAny = false;
    for (const status of statuses) {
      const key = keyOf.get(status.id);
      if (!key) continue;
      const cardId = isCustomModuleKey(key) ? key.slice('custom.'.length) : undefined;
      const size = cardSizes[key] ?? (cardId ? cardSizes[cardId] : undefined);
      if (size) {
        out[status.id] = {
          colSpan: size.colSpan ?? SPAN_BY_WIDTH[size.width],
          ...(size.rowSpan === 2 ? { rowSpan: 2 as const } : {}),
        };
        hasAny = true;
      }
    }
    const tailSize = cardSizes[TAIL_KEY];
    if (showTail && tailSize) {
      out[tailDomId] = {
        colSpan: tailSize.colSpan ?? SPAN_BY_WIDTH[tailSize.width],
        ...(tailSize.rowSpan === 2 ? { rowSpan: 2 as const } : {}),
      };
      hasAny = true;
    }
    return hasAny ? out : undefined;
  }, [statuses, keyOf, cardSizes, showTail, tailDomId]);

  const shownKey = shown.join('|');
  const defaultKeysKey = defaultKeys.join('|');
  const reorder = useCallback(
    (ids: string[], at?: number) => {
      const keys = ids.flatMap((statusId) => keyOf.get(statusId) ?? []);
      // A move of the chart alone leaves the cards' list as it was (a default list stays unstored).
      if (keys.join('|') !== shownKey) {
        if (keys.join('|') === defaultKeysKey) reset();
        else change(keys);
      }
      if (at !== undefined) tailPlace.set(at >= keys.length ? null : at);
    },
    [keyOf, shownKey, defaultKeysKey, reset, change, tailPlace],
  );

  const renderItemActions = useCallback(
    (statusId: string) => {
      const cardKey = keyOf.get(statusId);
      if (!cardKey) return null;
      const cardTitle = titleOfStatus.get(statusId) ?? cardKey;
      const isLastCard = shown.length <= 1;
      return (
        <>
          {canEditCards && (
            <HeaderIconButton
              id={`${statusId}-edit-card`}
              icon="edit"
              label={accCardEditLabel(cardTitle)}
              data-card-edit-action=""
              onClick={() => onOpenEditCard(cardKey, cardTitle, `${statusId}-edit-card`)}
            />
          )}
          <HeaderIconButton
            id={`${statusId}-delete-card`}
            icon={<InlineDeleteGlyph />}
            label={accCardDeleteLabel(cardTitle)}
            disabledReason={isLastCard ? ACC_KM_DIALOG_MIN : undefined}
            data-card-delete-action=""
            onClick={() => onDeleteCard(cardKey, cardTitle)}
          />
        </>
      );
    },
    [keyOf, titleOfStatus, shown.length, canEditCards, onOpenEditCard, onDeleteCard],
  );

  const defaultCardSpan = defaultSpanForColumns(3);
  const renderItemResize = useCallback(
    (statusId: string, ctx: { colSpan: number; rowSpan: 1 | 2 }) => {
      const cardKey = keyOf.get(statusId);
      if (!cardKey) return null;
      const cardTitle = titleOfStatus.get(statusId) ?? cardKey;
      return (
        <CardResizeHandle
          id={`${statusId}-resize`}
          colSpan={ctx.colSpan}
          steps={RESIZE_SPAN_STEPS}
          rowSpan={ctx.rowSpan}
          defaultColSpan={defaultCardSpan}
          defaultRowSpan={1}
          resizeLabel={accCardResizeLabel(cardTitle)}
          cornerLabel={accCardResizeCornerLabel(cardTitle)}
          formatValueText={formatCardSizeText}
          onChange={({ colSpan, rowSpan }) => onResizeCard(cardKey, colSpan, rowSpan, defaultCardSpan)}
          onDraggingChange={(dragging) =>
            setResizingId((cur) => (dragging ? statusId : cur === statusId ? null : cur))
          }
        />
      );
    },
    [keyOf, titleOfStatus, defaultCardSpan, onResizeCard, setResizingId],
  );

  const renderGhostCell = useCallback(
    ({ corners }: { corners: string | undefined; spanClass: string }) => (
      <SectionGhostCard
        id={`${id}-ghost-card`}
        title={ACC_GHOST_CARD_TITLE}
        subtitle={ACC_GHOST_CARD_SUBTITLE}
        ariaLabel={accGhostCardAria(effectiveTitle)}
        corners={corners}
        onClick={() => onOpenAddCard(`${id}-ghost-card`)}
      />
    ),
    [id, effectiveTitle, onOpenAddCard],
  );

  const tailSize = cardSizes[TAIL_KEY];
  const tailColSpan = tailSize ? (tailSize.colSpan ?? SPAN_BY_WIDTH[tailSize.width]) : defaultTailColSpan;
  const tailRowSpan: 1 | 2 = tailSize?.rowSpan === 2 ? 2 : 1;
  const tailResizing = resizingId === tailDomId;

  const tailCardNode = useMemo(() => {
    if (!showTail) return null;

    const tailEditActions = editing ? (
      <>
        {canEditCards && (
          <HeaderIconButton
            id={`${tailDomId}-edit-card`}
            icon="edit"
            label={accCardEditLabel(tailDisplayTitle)}
            data-card-edit-action=""
            onClick={() => onOpenEditTail(tailDisplayTitle, `${tailDomId}-edit-card`)}
          />
        )}
        <HeaderIconButton
          id={`${tailDomId}-delete-card`}
          icon={<InlineDeleteGlyph />}
          label={accCardDeleteLabel(tailDisplayTitle)}
          data-card-delete-action=""
          onClick={() => onDeleteTail(tailDisplayTitle)}
        />
      </>
    ) : undefined;

    const tailResizeOverlay = editing ? (
      <CardResizeHandle
        id={`${tailDomId}-resize`}
        colSpan={tailColSpan}
        steps={RESIZE_SPAN_STEPS}
        rowSpan={tailRowSpan}
        defaultColSpan={defaultTailColSpan}
        defaultRowSpan={1}
        resizeLabel={accCardResizeLabel(tailDisplayTitle)}
        cornerLabel={accCardResizeCornerLabel(tailDisplayTitle)}
        formatValueText={formatCardSizeText}
        onChange={({ colSpan, rowSpan }) => onResizeCard(TAIL_KEY, colSpan, rowSpan, defaultTailColSpan)}
        onDraggingChange={(dragging) =>
          setResizingId((cur) => (dragging ? tailDomId : cur === tailDomId ? null : cur))
        }
      />
    ) : undefined;

    if (tailOverrideStatus) {
      return (
        <OverriddenTailCard
          status={tailOverrideStatus}
          editing={editing}
          editActions={tailEditActions}
          resizeOverlay={tailResizeOverlay}
          resizing={tailResizing}
        />
      );
    }

    if (!tail) return null;

    if (!editing) return tail;

    if (isStatusTailCardElement(tail)) {
      return React.cloneElement(tail, {
        editing: true,
        editActions: tailEditActions,
        resizeOverlay: tailResizeOverlay,
        resizing: tailResizing,
      });
    }

    return (
      <TailEditWrapper
        editActions={tailEditActions}
        resizeOverlay={tailResizeOverlay}
        resizing={tailResizing}
      >
        {tail}
      </TailEditWrapper>
    );
  }, [
    showTail,
    editing,
    canEditCards,
    tailDomId,
    tailDisplayTitle,
    onOpenEditTail,
    onDeleteTail,
    tailColSpan,
    tailRowSpan,
    defaultTailColSpan,
    onResizeCard,
    setResizingId,
    tailOverrideStatus,
    tailResizing,
    tail,
  ]);

  const tailSpec = useMemo(
    () => (tailCardNode ? { id: tailDomId, label: tailDisplayTitle, at: tailAt, card: tailCardNode } : undefined),
    [tailCardNode, tailDomId, tailDisplayTitle, tailAt],
  );

  return (
    <StatusCluster count={statuses.length} tailAt={tailAt ?? undefined} hasTail={showTail} maxColumns={3}>
      {/* The tail fills the last row's empty slots, or takes a row of its own, and moves with the cards. */}
      <StatusGrid
        statuses={statuses}
        onReorder={reorder}
        maxColumns={3}
        tail={tailSpec}
        editing={editing}
        customSpans={customSpans}
        resizingId={resizingId}
        renderItemActions={editing ? renderItemActions : undefined}
        renderItemResize={editing ? renderItemResize : undefined}
        renderGhostCell={editing && canAddCards ? renderGhostCell : undefined}
      />
    </StatusCluster>
  );
};

interface OverrideReadPair {
  readonly targetKey: string;
  readonly card: ViewCardSpec;
}

const DomainGridWithReadings: React.FC<
  Omit<DomainGridViewProps, 'extra' | 'overrideStatuses'> & {
    readonly readCards: readonly ViewCardSpec[];
    readonly overridePairs: readonly OverrideReadPair[];
    readonly sources: ReturnType<typeof useDomainModuleSources>;
  }
> = ({ readCards, overridePairs, sources, modules, ...gridProps }) => (
  <CustomModuleEntries cards={readCards} sources={sources}>
    {(allEntries) => {
      const extra = allEntries.slice(0, modules.length);
      const overrideMap = new Map<string, Status>();
      for (let i = 0; i < overridePairs.length; i++) {
        const pair = overridePairs[i]!;
        const entry = allEntries[modules.length + i];
        if (entry) overrideMap.set(pair.targetKey, entry.status);
      }
      return <DomainGridView {...gridProps} modules={modules} extra={extra} overrideStatuses={overrideMap} />;
    }}
  </CustomModuleEntries>
);

/**
 * Inside a view, the section's stores and ids are its scope's (code review #4): Manager's own sections keep
 * `acc.managerHome.g<n>` and `acc-manager-home-<section>`; any other copy (a custom view's, a second one, the
 * add-section preview) appends `--<view>--<section>` to the store key (its picks, chart place, overrides, sizes, and
 * custom modules), to its DOM ids and to its cards' ids, so it starts from the defaults and an edit there stays there.
 */
export const ManagerDomainCardsSection: React.FC<ManagerDomainCardsSectionProps> = ({
  id: baseId,
  sectionTitle: defaultSectionTitle,
  storeKey: baseStoreKey,
  items,
  defaults,
  tail,
  tailLabel,
  customModules = true,
  customModuleDefault,
  moduleBreakdowns,
  headerLead,
}) => {
  const scope = useSectionScope();
  const suffix = sectionScopeSuffix(scope);
  const id = `${baseId}${suffix}`;
  const storeKey = `${baseStoreKey}${suffix}`;
  const defaultMeasure = customModuleDefault ?? MODULE_DEFAULT_BY_STORE[baseStoreKey];
  const tailDescriptorKey = TAIL_DESCRIPTOR_BY_STORE[baseStoreKey] ?? 'tail';

  const scopedItems = useMemo(
    () => (suffix ? items.map((item) => ({ ...item, status: { ...item.status, id: `${item.status.id}${suffix}` } })) : items),
    [items, suffix],
  );

  // Claim section edit so `HomeGroup`'s `SectionEditAction` doesn't render a duplicate Edit button.
  useSectionEdit();
  const inlineEdit = useSectionInlineEdit();
  const [localEditing, setLocalEditing] = useState(false);
  const editing = inlineEdit ? inlineEdit.editing : localEditing;
  const setEditing = useCallback(
    (next: boolean) => {
      if (inlineEdit) inlineEdit.setEditing(next);
      else setLocalEditing(next);
    },
    [inlineEdit],
  );

  const standaloneTitle = useSectionStandaloneTitle(storeKey);
  // The section's live title: view rename (in `HomeGroup`), standalone rename, else default title.
  const effectiveTitle = scope?.title ?? standaloneTitle ?? defaultSectionTitle;
  const tailTitle = tailLabel ?? effectiveTitle;

  const host = useCustomModuleHost();
  const CardModal = host?.CardModal ?? null;
  const canAddCards = Boolean(customModules && (CardModal || host?.Leaf));
  const canEditCards = Boolean(CardModal);

  const inHeader = useHeaderControlSlot();
  const [leadHost, setLeadHost] = useState<HTMLElement | null>(null);
  const [addingModule, setAddingModule] = useState(false);
  const [cardModal, setCardModal] = useState<CardModalTarget | null>(null);
  const [resizingId, setResizingId] = useState<string | null>(null);
  const returnFocusIdRef = useRef<string | null>(null);

  const modules = useSectionCustomModules(customModules === false ? undefined : storeKey);
  const cardSizes = useSectionCardSizes(storeKey);
  const cardOverrides = useSectionCardOverrides(storeKey);
  const tailHidden = useSectionTailHidden(storeKey);

  const store = useMemo(() => keyMetricsStore(storeKey), [storeKey]);
  const tailPlace = useMemo(() => tailPlaceStore(storeKey), [storeKey]);
  const tailAt = tailPlace.useValue();

  const catalogKeys = useMemo(() => scopedItems.map((item) => item.key), [scopedItems]);
  const listKeys = useMemo(() => [...catalogKeys, ...modules.map(customModuleKey)], [catalogKeys, modules]);
  const { shown, change, reset } = useKeyMetricList(listKeys, { store, defaults });
  const defaultKeys = useMemo(() => shownKeysOf(null, catalogKeys, defaults), [catalogKeys, defaults]);

  const moduleSources = useDomainModuleSources(scopedItems, moduleBreakdowns);

  const hasBaseTail = Boolean(tail);
  const showTail = (hasBaseTail || Boolean(cardOverrides[TAIL_KEY])) && !tailHidden;
  const defaultTailColSpan = useMemo(
    () => computeDefaultTailColSpan(shown, cardSizes),
    [shown, cardSizes],
  );
  const tailDefaultWidth = useMemo<ViewCardWidth>(
    () => widthOfSpan(defaultTailColSpan),
    [defaultTailColSpan],
  );

  const overridePairs = useMemo<readonly OverrideReadPair[]>(
    () =>
      Object.entries(cardOverrides).map(([targetKey, spec]) => ({
        targetKey,
        card: { ...spec, id: `ov-${targetKey}` },
      })),
    [cardOverrides],
  );
  const readCards = useMemo<readonly ViewCardSpec[]>(
    () => [...modules, ...overridePairs.map((pair) => pair.card)],
    [modules, overridePairs],
  );

  const takenTitles = useMemo(() => {
    const list: string[] = scopedItems.map((item) => {
      const ov = cardOverrides[item.key];
      return ov ? customModuleTitleOf(ov) : item.status.title;
    });
    for (const mod of modules) {
      const key = customModuleKey(mod);
      const ov = cardOverrides[key];
      list.push(ov ? customModuleTitleOf(ov) : customModuleTitleOf(mod));
    }
    if (showTail) {
      const tailOv = cardOverrides[TAIL_KEY];
      list.push(tailOv ? customModuleTitleOf(tailOv) : tailTitle);
    }
    return list;
  }, [scopedItems, cardOverrides, modules, showTail, tailTitle]);

  const previewSizeOf = useMemo(() => {
    const moduleKeys = new Set(modules.map(customModuleKey));
    const first = shown.find((k) => scopedItems.some((item) => item.key === k && !moduleKeys.has(k)));
    return scopedItems.find((item) => item.key === first)?.status.id;
  }, [shown, scopedItems, modules]);

  // Snapshot pre-edit store state when entering inline editing so Cancel / Escape reverts every edit cleanly.
  const editSnapRef = useRef<{
    readonly storedShown: readonly string[] | null;
    readonly tailAt: number | null;
    readonly tailHidden: boolean;
    readonly cardSizes: Readonly<Record<string, CardSizeSpec>>;
    readonly cardOverrides: Readonly<Record<string, ViewCardSpec>>;
    readonly modules: readonly ViewCardSpec[];
  } | null>(null);
  const prevEditingRef = useRef(false);
  useLayoutEffect(() => {
    const was = prevEditingRef.current;
    prevEditingRef.current = editing;
    if (!was && editing) {
      const curShown = store.get();
      editSnapRef.current = {
        storedShown: curShown ? [...curShown] : null,
        tailAt: tailPlace.get(),
        tailHidden: sectionTailHiddenStore(storeKey).get(),
        cardSizes: { ...sectionCardSizesStore(storeKey).get() },
        cardOverrides: { ...sectionCardOverridesStore(storeKey).get() },
        modules: [...customModulesStore(storeKey).get()],
      };
    } else if (was && !editing) {
      editSnapRef.current = null;
    }
  }, [editing, store, tailPlace, storeKey]);

  const handleCancelEdit = useCallback(() => {
    const snap = editSnapRef.current;
    editSnapRef.current = null;
    setResizingId(null);
    setCardModal(null);
    setAddingModule(false);
    if (!snap) return;

    let reverted = false;
    const curShown = store.get();
    if (snap.storedShown === null) {
      if (curShown !== null) {
        reverted = true;
        store.reset();
      }
    } else if (JSON.stringify(curShown) !== JSON.stringify(snap.storedShown)) {
      reverted = true;
      store.set([...snap.storedShown]);
    }
    if (tailPlace.get() !== snap.tailAt) {
      reverted = true;
      if (snap.tailAt === null) tailPlace.reset();
      else tailPlace.set(snap.tailAt);
    }
    if (sectionTailHiddenStore(storeKey).get() !== snap.tailHidden) {
      reverted = true;
      setSectionTailHidden(storeKey, snap.tailHidden);
    }
    if (JSON.stringify(sectionCardSizesStore(storeKey).get()) !== JSON.stringify(snap.cardSizes)) {
      reverted = true;
      if (Object.keys(snap.cardSizes).length === 0) sectionCardSizesStore(storeKey).reset();
      else sectionCardSizesStore(storeKey).set(snap.cardSizes);
    }
    if (JSON.stringify(sectionCardOverridesStore(storeKey).get()) !== JSON.stringify(snap.cardOverrides)) {
      reverted = true;
      if (Object.keys(snap.cardOverrides).length === 0) sectionCardOverridesStore(storeKey).reset();
      else sectionCardOverridesStore(storeKey).set(snap.cardOverrides);
    }
    if (JSON.stringify(customModulesStore(storeKey).get()) !== JSON.stringify(snap.modules)) {
      reverted = true;
      if (snap.modules.length === 0) customModulesStore(storeKey).reset();
      else customModulesStore(storeKey).set([...snap.modules]);
    }
    if (reverted) toast.dismiss();
  }, [store, tailPlace, storeKey]);

  const handleExitEdit = useCallback(() => {
    editSnapRef.current = null;
    setResizingId(null);
    setCardModal(null);
    setAddingModule(false);
  }, []);

  useSyncSectionInlineEdit({
    onCancel: handleCancelEdit,
    onSave: handleExitEdit,
    onExit: handleExitEdit,
  });

  const handleOpenAddCard = useCallback(
    (triggerId?: string) => {
      if (CardModal) {
        returnFocusIdRef.current = triggerId ?? null;
        setAddingModule(false);
        setCardModal({ mode: 'add' });
      } else if (host?.Leaf) {
        setAddingModule(true);
      }
    },
    [CardModal, host?.Leaf],
  );

  const handleOpenEditCard = useCallback(
    (cardKey: string, title: string, triggerId?: string) => {
      if (!CardModal) return;
      returnFocusIdRef.current = triggerId ?? null;
      const cardId = isCustomModuleKey(cardKey) ? cardKey.slice('custom.'.length) : undefined;
      const size = cardSizes[cardKey] ?? (cardId ? cardSizes[cardId] : undefined);
      let base: ViewCardSpec;
      if (cardId) {
        const existing = cardOverrides[cardKey] ?? modules.find((m) => m.id === cardId);
        base = existing ?? defaultCardSpecForKey(cardId, title, 'third');
      } else {
        base = cardOverrides[cardKey] ?? defaultCardSpecForKey(cardKey, title, 'third');
      }
      const initialCard: ViewCardSpec = {
        ...base,
        width: size?.width ?? base.width,
        rowSpan: size?.rowSpan ?? base.rowSpan ?? 1,
      };
      setCardModal({ mode: 'edit', targetKey: cardKey, isTail: false, initialCard });
    },
    [CardModal, cardSizes, cardOverrides, modules],
  );

  const handleOpenEditTail = useCallback(
    (currentTitle: string, triggerId?: string) => {
      if (!CardModal) return;
      returnFocusIdRef.current = triggerId ?? null;
      const size = cardSizes[TAIL_KEY];
      const currentWidth = size?.width ?? tailDefaultWidth;
      const base = cardOverrides[TAIL_KEY] ?? {
        ...defaultCardSpecForKey(tailDescriptorKey, currentTitle, currentWidth),
        id: TAIL_KEY,
      };
      const initialCard: ViewCardSpec = {
        ...base,
        id: TAIL_KEY,
        width: size?.width ?? currentWidth,
        rowSpan: size?.rowSpan ?? base.rowSpan ?? 1,
      };
      setCardModal({ mode: 'edit', targetKey: TAIL_KEY, isTail: true, initialCard });
    },
    [CardModal, cardSizes, tailDefaultWidth, cardOverrides, tailDescriptorKey],
  );

  const handleCloseCardModal = useCallback(() => {
    const keyboard =
      document.activeElement instanceof HTMLElement && document.activeElement.matches(':focus-visible');
    const targetId = returnFocusIdRef.current;
    returnFocusIdRef.current = null;
    setCardModal(null);
    if (keyboard && targetId) {
      requestAnimationFrame(() => document.getElementById(targetId)?.focus({ preventScroll: true }));
    }
  }, []);

  const handleCardModalSave = useCallback(
    (savedCard: ViewCardSpec) => {
      const target = cardModal;
      if (!target || target.mode === 'add') {
        const prevShown = [...shown];
        const wasStored = store.get() !== null;
        const nextKey = customModuleKey(savedCard);
        addCustomModule(storeKey, savedCard);
        setSectionCardSize(storeKey, nextKey, {
          width: savedCard.width,
          ...(savedCard.rowSpan === 2 ? { rowSpan: 2 } : {}),
        });
        change([...prevShown, nextKey]);
        const title = customModuleTitleOf(savedCard);
        toast.show(accCardAddedToast(title), {
          action: {
            label: ACC_VIEW_SECTION_UNDO,
            onClick: () => {
              removeCustomModule(storeKey, savedCard.id);
              removeSectionCardSize(storeKey, nextKey);
              const cur = store.get();
              const remaining = cur ? cur.filter((k) => k !== nextKey) : prevShown;
              if (!wasStored && remaining.join('|') === defaultKeys.join('|')) reset();
              else if (remaining.length > 0) change(remaining);
              else reset();
            },
          },
        });
        return;
      }

      const { targetKey, isTail } = target;
      const nextSize: CardSizeSpec = {
        width: savedCard.width,
        ...(savedCard.rowSpan === 2 ? { rowSpan: 2 } : {}),
      };

      if (isTail) {
        const prevOverride = sectionCardOverridesStore(storeKey).get()[TAIL_KEY];
        const prevSize = sectionCardSizesStore(storeKey).get()[TAIL_KEY];
        const nextSpec: ViewCardSpec = { ...savedCard, id: TAIL_KEY };
        setSectionCardOverride(storeKey, TAIL_KEY, nextSpec);
        setSectionCardSize(storeKey, TAIL_KEY, nextSize);
        toast.show(accCardUpdatedToast(customModuleTitleOf(nextSpec)), {
          action: {
            label: ACC_VIEW_SECTION_UNDO,
            onClick: () => {
              if (prevOverride) setSectionCardOverride(storeKey, TAIL_KEY, prevOverride);
              else removeSectionCardOverride(storeKey, TAIL_KEY);
              if (prevSize) setSectionCardSize(storeKey, TAIL_KEY, prevSize);
              else removeSectionCardSize(storeKey, TAIL_KEY);
            },
          },
        });
        return;
      }

      if (isCustomModuleKey(targetKey)) {
        const cardId = targetKey.slice('custom.'.length);
        const prevModules = [...customModulesStore(storeKey).get()];
        const prevOverride = sectionCardOverridesStore(storeKey).get()[targetKey];
        const prevSize = sectionCardSizesStore(storeKey).get()[targetKey];
        const nextCard: ViewCardSpec = { ...savedCard, id: cardId };
        const exists = prevModules.some((c) => c.id === cardId);
        customModulesStore(storeKey).set(
          exists ? prevModules.map((c) => (c.id === cardId ? nextCard : c)) : [...prevModules, nextCard],
        );
        removeSectionCardOverride(storeKey, targetKey);
        setSectionCardSize(storeKey, targetKey, nextSize);
        toast.show(accCardUpdatedToast(customModuleTitleOf(nextCard)), {
          action: {
            label: ACC_VIEW_SECTION_UNDO,
            onClick: () => {
              customModulesStore(storeKey).set(prevModules);
              if (prevOverride) setSectionCardOverride(storeKey, targetKey, prevOverride);
              else removeSectionCardOverride(storeKey, targetKey);
              if (prevSize) setSectionCardSize(storeKey, targetKey, prevSize);
              else removeSectionCardSize(storeKey, targetKey);
            },
          },
        });
        return;
      }

      const prevOverride = sectionCardOverridesStore(storeKey).get()[targetKey];
      const prevSize = sectionCardSizesStore(storeKey).get()[targetKey];
      const nextSpec: ViewCardSpec = { ...savedCard, id: targetKey };
      setSectionCardOverride(storeKey, targetKey, nextSpec);
      setSectionCardSize(storeKey, targetKey, nextSize);
      toast.show(accCardUpdatedToast(customModuleTitleOf(nextSpec)), {
        action: {
          label: ACC_VIEW_SECTION_UNDO,
          onClick: () => {
            if (prevOverride) setSectionCardOverride(storeKey, targetKey, prevOverride);
            else removeSectionCardOverride(storeKey, targetKey);
            if (prevSize) setSectionCardSize(storeKey, targetKey, prevSize);
            else removeSectionCardSize(storeKey, targetKey);
          },
        },
      });
    },
    [cardModal, shown, store, storeKey, change, defaultKeys, reset],
  );

  const handleDeleteCard = useCallback(
    (cardKey: string, title: string) => {
      if (shown.length <= 1) return;
      const index = shown.indexOf(cardKey);
      if (index === -1) return;
      const prevShown = [...shown];
      const wasStored = store.get() !== null;
      const prevTailAt = tailPlace.get();
      const prevOverride = sectionCardOverridesStore(storeKey).get()[cardKey];
      const prevSize = sectionCardSizesStore(storeKey).get()[cardKey];
      const customCardId = isCustomModuleKey(cardKey) ? cardKey.slice('custom.'.length) : null;
      const prevCustomCard = customCardId
        ? customModulesStore(storeKey).get().find((c) => c.id === customCardId)
        : undefined;

      const nextShown = prevShown.filter((k) => k !== cardKey);
      change(nextShown);
      if (prevTailAt !== null) {
        const adjusted = prevTailAt > index ? prevTailAt - 1 : prevTailAt;
        tailPlace.set(adjusted >= nextShown.length ? null : adjusted);
      }
      if (prevOverride) removeSectionCardOverride(storeKey, cardKey);
      if (prevSize) removeSectionCardSize(storeKey, cardKey);
      if (customCardId) removeCustomModule(storeKey, customCardId);

      toast.show(accCardRemovedToast(title), {
        action: {
          label: ACC_VIEW_SECTION_UNDO,
          onClick: () => {
            if (prevCustomCard) addCustomModule(storeKey, prevCustomCard);
            if (prevOverride) setSectionCardOverride(storeKey, cardKey, prevOverride);
            if (prevSize) setSectionCardSize(storeKey, cardKey, prevSize);
            if (!wasStored && prevShown.join('|') === defaultKeys.join('|')) {
              reset();
            } else {
              const currentStored = store.get();
              if (currentStored && !currentStored.includes(cardKey)) {
                const restored = [...currentStored];
                restored.splice(Math.min(index, restored.length), 0, cardKey);
                store.set(restored);
              } else {
                change(prevShown);
              }
            }
            if (tailPlace.get() !== prevTailAt) tailPlace.set(prevTailAt);
          },
        },
      });
    },
    [shown, store, tailPlace, storeKey, change, defaultKeys, reset],
  );

  const handleDeleteTail = useCallback(
    (title: string) => {
      const prevTailAt = tailPlace.get();
      const prevOverride = sectionCardOverridesStore(storeKey).get()[TAIL_KEY];
      const prevSize = sectionCardSizesStore(storeKey).get()[TAIL_KEY];
      setSectionTailHidden(storeKey, true);
      toast.show(accCardRemovedToast(title), {
        action: {
          label: ACC_VIEW_SECTION_UNDO,
          onClick: () => {
            setSectionTailHidden(storeKey, false);
            if (prevOverride) setSectionCardOverride(storeKey, TAIL_KEY, prevOverride);
            if (prevSize) setSectionCardSize(storeKey, TAIL_KEY, prevSize);
            if (tailPlace.get() !== prevTailAt) tailPlace.set(prevTailAt);
          },
        },
      });
    },
    [tailPlace, storeKey],
  );

  const handleResizeCard = useCallback(
    (cardKey: string, colSpan: number, rowSpan: 1 | 2, defaultColSpan: number) => {
      const baseSpan = defaultSpanForColumns(3);
      const currentSizes = sectionCardSizesStore(storeKey).get();
      // Build piece list matching `MetricGrid` order (cards + tail at `tailAt` when shown).
      const pieces: string[] = [...shown];
      if (showTail) {
        const at = tailAt == null ? pieces.length : Math.max(0, Math.min(Math.floor(tailAt), pieces.length));
        pieces.splice(at, 0, TAIL_KEY);
      }
      const idx = pieces.indexOf(cardKey);
      if (idx < 0) {
        const width = widthOfSpan(colSpan);
        if (colSpan === defaultColSpan && rowSpan === 1 && !isCustomModuleKey(cardKey)) {
          removeSectionCardSize(storeKey, cardKey);
          return;
        }
        setSectionCardSize(storeKey, cardKey, {
          width,
          colSpan,
          ...(rowSpan === 2 ? { rowSpan: 2 } : {}),
        });
        return;
      }

      const fillDefaults = baseSpansFromFill(shown.length, 3, showTail, tailAt ?? shown.length);
      const rawSpans = pieces.map((k, i) => {
        const s = currentSizes[k];
        if (s) return s.colSpan ?? SPAN_BY_WIDTH[s.width];
        return fillDefaults[i] ?? (k === TAIL_KEY ? defaultTailColSpan : baseSpan);
      });
      const adjusted = adjustRowSpansOnResize(rawSpans, idx, colSpan, 3, 12);
      const batch: Record<string, CardSizeSpec> = {};
      pieces.forEach((k, i) => {
        const prev = currentSizes[k];
        const fallback = fillDefaults[i] ?? (k === TAIL_KEY ? defaultTailColSpan : baseSpan);
        const nextSpan = adjusted[i] ?? fallback;
        const nextRow = k === cardKey ? rowSpan : prev?.rowSpan === 2 ? 2 : 1;
        const prevSpan = prev ? (prev.colSpan ?? SPAN_BY_WIDTH[prev.width]) : fallback;
        if (k === cardKey || nextSpan !== prevSpan || prev !== undefined || nextSpan !== (k === TAIL_KEY ? defaultTailColSpan : baseSpan)) {
          batch[k] = {
            width: widthOfSpan(nextSpan),
            colSpan: nextSpan,
            ...(nextRow === 2 ? { rowSpan: 2 as const } : {}),
          };
        }
      });
      setSectionCardSizesBatch(storeKey, batch);
    },
    [storeKey, shown, showTail, tailAt, defaultTailColSpan],
  );

  const commitInlineModule = useCallback(
    (card: ViewCardSpec) => {
      const prevShown = [...shown];
      const wasStored = store.get() !== null;
      const nextKey = customModuleKey(card);
      addCustomModule(storeKey, card);
      setSectionCardSize(storeKey, nextKey, {
        width: card.width,
        ...(card.rowSpan === 2 ? { rowSpan: 2 } : {}),
      });
      change([...prevShown, nextKey]);
      return () => {
        removeCustomModule(storeKey, card.id);
        removeSectionCardSize(storeKey, nextKey);
        if (!wasStored) reset();
        else change(prevShown);
      };
    },
    [storeKey, shown, store, change, reset],
  );

  const closeInlineAdd = useCallback(() => {
    const keys = document.activeElement instanceof HTMLElement && document.activeElement.matches(':focus-visible');
    setAddingModule(false);
    if (keys) requestAnimationFrame(() => document.getElementById(`${id}-ghost-card`)?.focus({ preventScroll: true }));
  }, [id]);

  // One Edit name for every section (K4): "Edit" and the section's title.
  const editLabel = accEditSection(effectiveTitle);
  const editButton = (
    <HeaderIconButton
      id={`${id}-edit`}
      icon="edit"
      label={editLabel}
      onClick={() => {
        setAddingModule(false);
        setEditing(!editing);
      }}
    />
  );

  const sharedGridProps: Omit<DomainGridViewProps, 'extra' | 'overrideStatuses'> = {
    id,
    effectiveTitle,
    storeKey,
    items: scopedItems,
    shown,
    defaultKeys,
    change,
    reset,
    tail,
    tailTitle,
    tailAt,
    tailPlace,
    tailHidden,
    showTail,
    cardSizes,
    cardOverrides,
    modules,
    editing,
    resizingId,
    setResizingId,
    canEditCards,
    canAddCards,
    defaultTailColSpan,
    onOpenAddCard: handleOpenAddCard,
    onOpenEditCard: handleOpenEditCard,
    onOpenEditTail: handleOpenEditTail,
    onDeleteCard: handleDeleteCard,
    onDeleteTail: handleDeleteTail,
    onResizeCard: handleResizeCard,
  };

  return (
    <>
      {inHeader && (
        <HeaderControl>
          {headerLead !== undefined && <span ref={setLeadHost} data-header-lead="" className="contents" />}
          {!editing && editButton}
        </HeaderControl>
      )}
      {headerLead !== undefined && (inHeader ? <HeaderControlSlot host={leadHost}>{headerLead}</HeaderControlSlot> : headerLead)}
      {readCards.length > 0 ? (
        <DomainGridWithReadings
          {...sharedGridProps}
          readCards={readCards}
          overridePairs={overridePairs}
          sources={moduleSources}
        />
      ) : (
        <DomainGridView {...sharedGridProps} extra={NO_ENTRIES} overrideStatuses={EMPTY_OVERRIDE_STATUSES} />
      )}
      {!CardModal && canAddCards && (
        <SectionAddModuleInline
          id={`${id}-add-module-inline`}
          open={addingModule}
          onClose={closeInlineAdd}
          scope={storeKey}
          defaultMeasure={defaultMeasure}
          takenTitles={takenTitles}
          sources={moduleSources}
          sizeOf={previewSizeOf}
          onCommit={commitInlineModule}
        />
      )}
      {CardModal && (
        <CardModal
          id={`${id}-card-modal`}
          open={cardModal !== null}
          mode={cardModal?.mode ?? 'add'}
          onClose={handleCloseCardModal}
          initialCard={cardModal?.mode === 'edit' ? cardModal.initialCard : null}
          defaultMeasure={defaultMeasure}
          takenTitles={takenTitles}
          sources={moduleSources}
          onSave={handleCardModalSave}
        />
      )}
    </>
  );
};

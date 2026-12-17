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
 * A board of cards (a custom view's `board` section, or a user-created custom section with `reported: true`).
 * In a view's stack (`bare`), clicking Edit enters inline editing directly on the page (`useSectionInlineEdit`):
 * every card exposes inline title editing, Edit (`CardConfigModal`), Delete (immediate with Undo toast),
 * drag reorder, and 2D resize (`CardResizeHandle`), with a tail `SectionGhostCard` to add cards, and Cancel / Save
 * controls in the header (`SectionInlineEditBar`) that revert or commit the session's edits.
 */
import React, { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { cn } from '../../../lib/utils.ts';
import { useColumnOrder } from '../../../platform/shared/calm/ConnectedColumns.tsx';
import { SectionHeader } from '../../../sdk/patterns/section-header/SectionHeader.tsx';
import { InlineEditableTitle } from '../../../platform/shared/InlineEditableTitle.tsx';
import { HeaderControl, useHeaderControlSlot } from '../../../platform/shared/HeaderControl.tsx';
import { keyMetricsStore, useKeyMetricList, type KeyMetricsStore } from '../../../platform/shared/keyMetricsStore.ts';
import { toast } from '../../../sdk/patterns/toast/toastStore.ts';
import { HeaderIconButton } from '../../../ui/shared/HeaderIconButton.tsx';
import { SectionGhostCard } from '../../../ui/shared/SectionGhostCard.tsx';
import { SectionInlineEditBar } from '../../../ui/shared/SectionInlineEditBar.tsx';
import { ACC_FOCUS_RING } from '../../../ui/shared/hoverInk.ts';
import type { A2uiSurfaceStore, DataSourceDescriptor } from '../../../platform/a2ui/index.ts';
import {
  CustomModuleReadings,
  addCustomModule,
  customModuleMeasureOf,
  customModulesStore,
  inferCustomSectionSources,
  removeCustomModule,
  removeSectionCardSize,
  sectionCardOverridesStore,
  sectionCardSizesStore,
  setSectionCardOverride,
  setSectionCardSize,
  updateViewSection,
  useSectionCardOverrides,
  useSectionCardSizes,
  useSectionCustomModules,
  useSectionEdit,
  useSectionInlineEdit,
  useSectionScope,
  useSyncSectionInlineEdit,
  type CardSizeSpec,
  type CustomModuleSectionSources,
  type CustomSectionSource,
  type ViewCardSpec,
  type ViewMetricReading,
  type ViewScope,
  type ViewSectionSpec,
  type ViewTelemetryState,
} from '../../../platform/views/index.ts';
import {
  ACC_GHOST_CARD_SUBTITLE,
  ACC_GHOST_CARD_TITLE,
  ACC_VIEW_ACTION_ADD_WIDGET,
  ACC_VIEW_RENAME_SECTION,
  ACC_VIEW_SECTION_EMPTY_BODY,
  ACC_VIEW_SECTION_EMPTY_READONLY,
  ACC_VIEW_SECTION_UNDO,
  accCardAddedToast,
  accCardRemovedToast,
  accCardUpdatedToast,
  accEditBoardCards,
  accGhostCardAria,
} from '../../../copy.ts';
import { parseViewDragPayload, type ViewDragPayload } from '../viewDrag.ts';
import { CardConfigModal } from '../CardConfigModal.tsx';
import { BoardCardsGrid, boardCardTitle } from './BoardCards.tsx';

export interface AnalyticsBoardSectionProps {
  readonly viewId: string;
  readonly sectionId: string;
  readonly title: string;
  readonly cards: readonly ViewCardSpec[];
  /** Custom sections store the enabled data sources so Edit and YAML keep the exact selection. */
  readonly sources?: readonly CustomSectionSource[];
  readonly scope?: ViewScope;
  readonly telemetry?: ViewTelemetryState;
  readonly store?: A2uiSurfaceStore;
  readonly descriptors?: readonly DataSourceDescriptor[];
  readonly customizing: boolean;
  readonly editable: boolean;
  readonly selectedCardId?: string | null;
  readonly onSelectCard?: (cardId: string) => void;
  readonly onReorderCards?: (orderedIds: readonly string[]) => void;
  readonly onUpdateCard?: (cardId: string, next: ViewCardSpec) => void;
  readonly onEditCard?: (card: ViewCardSpec) => void;
  readonly onRemoveCard?: (cardId: string) => void;
  readonly onRenameSection?: (nextTitle: string) => void;
  readonly onAddWidget?: () => void;
  readonly onDropPayload?: (payload: ViewDragPayload, targetBoardId: string) => void;
  readonly headerExtraActions?: React.ReactNode;
  /**
   * Body only: the board's cards with no section header and no drop zone, for a view's section stack, whose `HomeGroup`
   * draws the title line (`features/views/sectionRegistry.tsx`).
   */
  readonly bare?: boolean;
  /**
   * A board built as a custom section or written as section YAML (`reported` on its spec, code review #6): its cards
   * read through `customModuleReading` from real hub documents, never the template path that spreads totals by hash.
   */
  readonly reported?: boolean;
  /**
   * Optional updater for a staged (unconfirmed) section in `AddSectionSlot`, so edits to a staged reported board
   * update staging state before `addViewSection` commits it.
   */
  readonly onUpdateSectionSpec?: (updater: (prev: ViewSectionSpec) => ViewSectionSpec) => void;
}

/** The storage key of a board's list in a view (its modules at `<key>.custom`). */
export const boardListKey = (viewId: string, sectionId: string): string => `acc.views.board.${viewId}.${sectionId}`;

const boardLists = new Map<string, KeyMetricsStore>();
const boardListStore = (key: string): KeyMetricsStore => {
  let store = boardLists.get(key);
  if (!store) {
    store = keyMetricsStore(key);
    boardLists.set(key, store);
  }
  return store;
};

const NO_MODULES: readonly ViewCardSpec[] = [];
const NO_OVERRIDES: Readonly<Record<string, ViewCardSpec>> = Object.freeze({});
const NO_READINGS: ReadonlyMap<string, ViewMetricReading | null> = new Map();
/** A board's modules read no section figures (`CustomModuleReadings` gets none), so neither does its composer. */
const BOARD_MODULE_SOURCES: CustomModuleSectionSources = {};

function applySizeOverride(card: ViewCardSpec, size: CardSizeSpec | undefined): ViewCardSpec {
  if (!size) return card;
  const { rowSpan: _prevRowSpan, ...rest } = card;
  return {
    ...rest,
    width: size.width,
    ...(size.rowSpan === 2 ? { rowSpan: 2 as const } : {}),
  };
}

function sameSemanticCard(a: ViewCardSpec, b: ViewCardSpec): boolean {
  if (a.kind !== b.kind) return false;
  if (customModuleMeasureOf(a) !== customModuleMeasureOf(b)) return false;
  if ((a.groupBy ?? 'none') !== (b.groupBy ?? 'none')) return false;
  if ((a.title?.trim() ?? '') !== (b.title?.trim() ?? '')) return false;
  if ((a.limit ?? undefined) !== (b.limit ?? undefined)) return false;
  if ((a.sort ?? undefined) !== (b.sort ?? undefined)) return false;
  return true;
}

function uniqueBoardCardId(wanted: string, existingIds: readonly string[]): string {
  const taken = new Set(existingIds);
  const base = wanted.trim() || 'card';
  if (!taken.has(base)) return base;
  for (let n = 2; ; n += 1) {
    const candidate = `${base}-${n}`;
    if (!taken.has(candidate)) return candidate;
  }
}

const ReadingsForwarder: React.FC<{
  readonly readings: ReadonlyMap<string, ViewMetricReading | null>;
  readonly onReadings: (readings: ReadonlyMap<string, ViewMetricReading | null>) => void;
}> = ({ readings, onReadings }) => {
  useLayoutEffect(() => onReadings(readings), [readings, onReadings]);
  useLayoutEffect(() => () => onReadings(NO_READINGS), [onReadings]);
  return null;
};

export const AnalyticsBoardSection: React.FC<AnalyticsBoardSectionProps> = (props) => {
  const { reported = false, cards } = props;
  const boardScope = props.bare ? boardListKey(props.viewId, props.sectionId) : undefined;
  // Only a view's board (bare, in the stack) holds per-section modules, overrides, and sizes.
  const modules = useSectionCustomModules(boardScope);
  const overrides = useSectionCardOverrides(boardScope && !reported ? boardScope : undefined);
  const sizes = useSectionCardSizes(boardScope && !reported ? boardScope : undefined);
  const read = useMemo(() => {
    // When ViewSurfaceProvider supplies `store`, `cards` (section.cards) are already bound via `/api/v1/sources/*/query`.
    if (reported && props.store) return modules;
    if (reported) return [...cards, ...modules];
    const overridden = Object.values(overrides);
    return overridden.length > 0 ? [...modules, ...overridden] : modules;
  }, [reported, props.store, cards, modules, overrides]);
  const [moduleReadings, setModuleReadings] = useState<ReadonlyMap<string, ViewMetricReading | null>>(NO_READINGS);

  return (
    <>
      {read.length > 0 && (
        <CustomModuleReadings cards={read} scope={props.scope}>
          {(readings) => <ReadingsForwarder readings={readings} onReadings={setModuleReadings} />}
        </CustomModuleReadings>
      )}
      <AnalyticsBoard
        {...props}
        modules={read.length > 0 ? modules : NO_MODULES}
        overrides={read.length > 0 ? overrides : NO_OVERRIDES}
        sizes={sizes}
        moduleReadings={read.length > 0 ? moduleReadings : NO_READINGS}
      />
    </>
  );
};

type CardModalState = { readonly mode: 'add' } | { readonly mode: 'edit'; readonly card: ViewCardSpec } | null;

const AnalyticsBoard: React.FC<
  AnalyticsBoardSectionProps & {
    readonly modules: readonly ViewCardSpec[];
    readonly overrides: Readonly<Record<string, ViewCardSpec>>;
    readonly sizes: Readonly<Record<string, CardSizeSpec>>;
    readonly moduleReadings: ReadonlyMap<string, ViewMetricReading | null>;
  }
> = ({
  viewId,
  sectionId,
  title,
  cards: specCards,
  sources,
  scope,
  telemetry,
  store,
  descriptors,
  customizing,
  editable,
  selectedCardId = null,
  onSelectCard,
  onReorderCards,
  onUpdateCard,
  onEditCard,
  onRemoveCard,
  onRenameSection,
  onAddWidget,
  onDropPayload,
  headerExtraActions,
  bare = false,
  reported = false,
  onUpdateSectionSpec,
  modules,
  overrides,
  sizes,
  moduleReadings,
}) => {
  const [dragOver, setDragOver] = useState(false);
  const sectionScope = useSectionScope();
  const displayTitle = bare ? (sectionScope?.title ?? title) : title;
  // Claim section Edit for bare view boards so HomeGroup does not render a duplicate Edit button.
  useSectionEdit({ claim: bare });
  const inlineEdit = useSectionInlineEdit();
  const [localEditing, setLocalEditing] = useState(false);
  const isEditing = bare ? (inlineEdit ? inlineEdit.editing : localEditing) : customizing;
  const setEditing = useCallback(
    (next: boolean) => {
      if (inlineEdit) inlineEdit.setEditing(next);
      else setLocalEditing(next);
    },
    [inlineEdit],
  );

  const [cardModal, setCardModal] = useState<CardModalState>(null);

  const boardScope = boardListKey(viewId, sectionId);
  const specById = useMemo(() => new Map(specCards.map((c) => [c.id, c])), [specCards]);
  const rawCards = useMemo(
    () => (modules.length > 0 ? [...specCards, ...modules] : specCards),
    [specCards, modules],
  );
  const cards = useMemo(
    () =>
      bare && !reported
        ? rawCards.map((card) => applySizeOverride(overrides[card.id] ?? card, sizes[card.id]))
        : rawCards,
    [bare, reported, rawCards, overrides, sizes],
  );

  const [storedOrder, setStoredOrder] = useColumnOrder(
    `view-board-${viewId}-${sectionId}`,
    specCards.map((c) => c.id),
  );
  const byId = useMemo(() => new Map(cards.map((c) => [c.id, c])), [cards]);
  const listStore = boardListStore(boardScope);
  const cardIds = useMemo(() => cards.map((c) => c.id), [cards]);
  const specIds = useMemo(() => specCards.map((c) => c.id), [specCards]);
  const list = useKeyMetricList(cardIds, { store: listStore, defaults: specIds });

  const orderedIds = bare
    ? reported
      ? cardIds
      : list.shown
    : editable
      ? specIds
      : storedOrder.filter((id) => byId.has(id));
  const shownItems = useMemo(
    () => orderedIds.map((id) => byId.get(id)).filter((c): c is ViewCardSpec => Boolean(c)),
    [orderedIds, byId],
  );
  const takenTitles = useMemo(
    () => shownItems.map((c) => boardCardTitle(c, descriptors, reported)),
    [shownItems, descriptors, reported],
  );

  const inHeader = useHeaderControlSlot() && bare && !editable;

  const persistReportedSpec = useCallback(
    (updater: (prev: Extract<ViewSectionSpec, { type: 'board' }>) => Extract<ViewSectionSpec, { type: 'board' }>) => {
      const current: Extract<ViewSectionSpec, { type: 'board' }> = {
        id: sectionId,
        type: 'board',
        title: displayTitle,
        reported: true,
        ...(sources && sources.length > 0 ? { sources: [...sources] } : {}),
        cards: specCards.map((c) => ({ ...c })),
      };
      const next = updater(current);
      const nextSources =
        next.sources && next.sources.length > 0 ? [...next.sources] : inferCustomSectionSources(next.cards);
      const finalized: Extract<ViewSectionSpec, { type: 'board' }> = {
        ...next,
        id: sectionId,
        type: 'board',
        reported: true,
        ...(nextSources.length > 0 ? { sources: nextSources } : {}),
      };
      if (onUpdateSectionSpec) {
        onUpdateSectionSpec(() => finalized);
      } else {
        updateViewSection(viewId, sectionId, finalized);
      }
      return finalized;
    },
    [sectionId, displayTitle, sources, specCards, onUpdateSectionSpec, viewId],
  );

  const handleSaveAddedCard = useCallback(
    (added: ViewCardSpec) => {
      const uniqueCard: ViewCardSpec = {
        ...added,
        id: uniqueBoardCardId(added.id, cardIds),
      };
      if (reported) {
        persistReportedSpec((prev) => ({ ...prev, cards: [...prev.cards, uniqueCard] }));
      } else {
        addCustomModule(boardScope, uniqueCard);
        list.change([...list.shown, uniqueCard.id]);
      }
      toast.show(accCardAddedToast(boardCardTitle(uniqueCard, descriptors, true)));
    },
    [cardIds, reported, persistReportedSpec, boardScope, list, descriptors],
  );

  const handleSaveEditedCard = useCallback(
    (updated: ViewCardSpec) => {
      if (reported) {
        persistReportedSpec((prev) => ({
          ...prev,
          cards: prev.cards.map((c) => (c.id === updated.id ? updated : c)),
        }));
      } else if (modules.some((m) => m.id === updated.id)) {
        addCustomModule(boardScope, updated);
        removeSectionCardSize(boardScope, updated.id);
      } else {
        setSectionCardOverride(boardScope, updated.id, updated);
        removeSectionCardSize(boardScope, updated.id);
      }
      toast.show(accCardUpdatedToast(boardCardTitle(updated, descriptors, true)));
    },
    [reported, persistReportedSpec, modules, boardScope, descriptors],
  );

  const handleInlineRemoveCard = useCallback(
    (cardId: string) => {
      const removed = byId.get(cardId);
      if (!removed) return;
      const removedTitle = boardCardTitle(removed, descriptors, reported);
      if (reported) {
        const prevIndex = specCards.findIndex((c) => c.id === cardId);
        persistReportedSpec((prev) => ({
          ...prev,
          cards: prev.cards.filter((c) => c.id !== cardId),
        }));
        toast.show(accCardRemovedToast(removedTitle), {
          action: {
            label: ACC_VIEW_SECTION_UNDO,
            onClick: () => {
              persistReportedSpec((prev) => {
                if (prev.cards.some((c) => c.id === removed.id)) return prev;
                const at = Math.min(Math.max(0, prevIndex), prev.cards.length);
                return {
                  ...prev,
                  cards: [...prev.cards.slice(0, at), removed, ...prev.cards.slice(at)],
                };
              });
            },
          },
        });
        return;
      }

      const prevShown = [...list.shown];
      const wasCustom = modules.find((m) => m.id === cardId);
      const prevOverride = overrides[cardId];
      const prevSize = sizes[cardId];
      list.change(prevShown.filter((id) => id !== cardId));
      if (wasCustom) removeCustomModule(boardScope, cardId);
      toast.show(accCardRemovedToast(removedTitle), {
        action: {
          label: ACC_VIEW_SECTION_UNDO,
          onClick: () => {
            if (wasCustom) addCustomModule(boardScope, wasCustom);
            if (prevOverride) setSectionCardOverride(boardScope, cardId, prevOverride);
            if (prevSize) setSectionCardSize(boardScope, cardId, prevSize);
            list.change(prevShown);
          },
        },
      });
    },
    [byId, descriptors, reported, specCards, persistReportedSpec, list, modules, overrides, sizes, boardScope],
  );

  const handleInlineUpdateCard = useCallback(
    (cardId: string, next: ViewCardSpec) => {
      if (reported) {
        persistReportedSpec((prev) => ({
          ...prev,
          cards: prev.cards.map((c) => (c.id === cardId ? next : c)),
        }));
        return;
      }
      if (modules.some((m) => m.id === cardId)) {
        addCustomModule(boardScope, next);
        removeSectionCardSize(boardScope, cardId);
        return;
      }
      const base = overrides[cardId] ?? specById.get(cardId);
      if (base && sameSemanticCard(base, next)) {
        setSectionCardSize(
          boardScope,
          cardId,
          next.rowSpan === 2 ? { width: next.width, rowSpan: 2 } : { width: next.width },
        );
      } else {
        setSectionCardOverride(boardScope, cardId, next);
        removeSectionCardSize(boardScope, cardId);
      }
    },
    [reported, persistReportedSpec, modules, boardScope, overrides, specById],
  );

  const handleReorder = useCallback(
    (nextIds: string[]) => {
      if (editable && onReorderCards) {
        onReorderCards(nextIds);
        return;
      }
      if (bare && reported) {
        persistReportedSpec((prev) => {
          const map = new Map(prev.cards.map((c) => [c.id, c]));
          const reordered = nextIds.flatMap((id) => {
            const c = map.get(id);
            return c ? [c] : [];
          });
          for (const c of prev.cards) {
            if (!nextIds.includes(c.id)) reordered.push(c);
          }
          return { ...prev, cards: reordered };
        });
        return;
      }
      if (bare) list.change(nextIds);
      else setStoredOrder(nextIds);
    },
    [editable, onReorderCards, bare, reported, persistReportedSpec, list, setStoredOrder],
  );

  // Snapshot pre-edit state when entering inline editing so Cancel / Escape reverts every card edit cleanly.
  const editSnapRef = useRef<{
    readonly reportedSpec?: Extract<ViewSectionSpec, { type: 'board' }>;
    readonly storedShown?: readonly string[] | null;
    readonly modules?: readonly ViewCardSpec[];
    readonly overrides?: Readonly<Record<string, ViewCardSpec>>;
    readonly sizes?: Readonly<Record<string, CardSizeSpec>>;
  } | null>(null);
  const prevEditingRef = useRef(false);
  const liveReportedRef = useRef({ sectionId, displayTitle, sources, specCards });
  useLayoutEffect(() => {
    liveReportedRef.current = { sectionId, displayTitle, sources, specCards };
  });
  useLayoutEffect(() => {
    const was = prevEditingRef.current;
    prevEditingRef.current = isEditing;
    if (!bare) return;
    if (!was && isEditing) {
      if (reported) {
        const cur = liveReportedRef.current;
        editSnapRef.current = {
          reportedSpec: {
            id: cur.sectionId,
            type: 'board',
            title: cur.displayTitle,
            reported: true,
            ...(cur.sources && cur.sources.length > 0 ? { sources: [...cur.sources] } : {}),
            cards: cur.specCards.map((c) => ({ ...c })),
          },
        };
      } else {
        const curShown = listStore.get();
        editSnapRef.current = {
          storedShown: curShown ? [...curShown] : null,
          modules: [...customModulesStore(boardScope).get()],
          overrides: { ...sectionCardOverridesStore(boardScope).get() },
          sizes: { ...sectionCardSizesStore(boardScope).get() },
        };
      }
    } else if (was && !isEditing) {
      editSnapRef.current = null;
    }
  }, [bare, isEditing, reported, listStore, boardScope]);

  const handleCancelEdit = useCallback(() => {
    const snap = editSnapRef.current;
    editSnapRef.current = null;
    setCardModal(null);
    if (!snap) return;

    let reverted = false;
    if (reported) {
      if (snap.reportedSpec) {
        const cur = liveReportedRef.current;
        if (
          JSON.stringify(cur.specCards) !== JSON.stringify(snap.reportedSpec.cards) ||
          JSON.stringify(cur.sources ?? []) !== JSON.stringify(snap.reportedSpec.sources ?? [])
        ) {
          reverted = true;
          persistReportedSpec(() => snap.reportedSpec!);
        }
      }
    } else {
      const curShown = listStore.get();
      if (snap.storedShown === null) {
        if (curShown !== null) {
          reverted = true;
          listStore.reset();
        }
      } else if (snap.storedShown && JSON.stringify(curShown) !== JSON.stringify(snap.storedShown)) {
        reverted = true;
        listStore.set([...snap.storedShown]);
      }
      if (snap.modules && JSON.stringify(customModulesStore(boardScope).get()) !== JSON.stringify(snap.modules)) {
        reverted = true;
        if (snap.modules.length === 0) customModulesStore(boardScope).reset();
        else customModulesStore(boardScope).set([...snap.modules]);
      }
      if (snap.overrides && JSON.stringify(sectionCardOverridesStore(boardScope).get()) !== JSON.stringify(snap.overrides)) {
        reverted = true;
        if (Object.keys(snap.overrides).length === 0) sectionCardOverridesStore(boardScope).reset();
        else sectionCardOverridesStore(boardScope).set(snap.overrides);
      }
      if (snap.sizes && JSON.stringify(sectionCardSizesStore(boardScope).get()) !== JSON.stringify(snap.sizes)) {
        reverted = true;
        if (Object.keys(snap.sizes).length === 0) sectionCardSizesStore(boardScope).reset();
        else sectionCardSizesStore(boardScope).set(snap.sizes);
      }
    }
    if (reverted) toast.dismiss();
  }, [reported, persistReportedSpec, listStore, boardScope]);

  const handleExitEdit = useCallback(() => {
    editSnapRef.current = null;
    setCardModal(null);
  }, []);

  useSyncSectionInlineEdit(
    bare
      ? {
          onCancel: handleCancelEdit,
          onSave: handleExitEdit,
          onExit: handleExitEdit,
        }
      : null,
  );

  const effectiveCustomizing = bare ? (isEditing || shownItems.length === 0) : customizing;
  const effectiveEditable = bare ? (isEditing || shownItems.length === 0) : editable;

  const ghostCard =
    bare && (isEditing || shownItems.length === 0) ? (
      <SectionGhostCard
        id={`${viewId}-${sectionId}-add-card`}
        title={ACC_GHOST_CARD_TITLE}
        subtitle={ACC_GHOST_CARD_SUBTITLE}
        ariaLabel={accGhostCardAria(displayTitle)}
        onClick={() => setCardModal({ mode: 'add' })}
      />
    ) : undefined;

  const board = (
    <BoardCardsGrid
      viewId={viewId}
      sectionId={sectionId}
      title={displayTitle}
      items={shownItems}
      byId={byId}
      scope={scope}
      telemetry={telemetry}
      store={store}
      descriptors={descriptors}
      reported={reported}
      customizing={effectiveCustomizing}
      editable={effectiveEditable}
      selectedCardId={selectedCardId}
      moduleReadings={moduleReadings}
      ghostCard={ghostCard}
      onReorder={handleReorder}
      onSelectCard={onSelectCard}
      onUpdateCard={bare ? (isEditing ? handleInlineUpdateCard : undefined) : onUpdateCard}
      onEditCard={bare ? (isEditing ? (card) => setCardModal({ mode: 'edit', card }) : undefined) : onEditCard}
      onRemoveCard={bare ? (isEditing ? handleInlineRemoveCard : undefined) : onRemoveCard}
    />
  );

  if (bare) {
    return (
      <>
        {inHeader && !isEditing && (
          <HeaderControl>
            <HeaderIconButton
              id={`${viewId}-${sectionId}-edit`}
              icon="edit"
              label={accEditBoardCards(displayTitle)}
              onClick={() => setEditing(true)}
            />
          </HeaderControl>
        )}
        {inHeader && isEditing && !inlineEdit && (
          <HeaderControl>
            <SectionInlineEditBar
              id={`${viewId}-${sectionId}`}
              sectionLabel={displayTitle}
              onCancel={() => {
                handleCancelEdit();
                setEditing(false);
              }}
              onSave={() => {
                handleExitEdit();
                setEditing(false);
              }}
            />
          </HeaderControl>
        )}
        {board}
        {cardModal && (
          <CardConfigModal
            id={`${viewId}-${sectionId}-card-modal`}
            open
            mode={cardModal.mode}
            initialCard={cardModal.mode === 'edit' ? cardModal.card : undefined}
            onClose={() => setCardModal(null)}
            takenTitles={takenTitles}
            sources={BOARD_MODULE_SOURCES}
            viewScope={scope}
            reported={reported}
            descriptors={descriptors}
            onSave={cardModal.mode === 'edit' ? handleSaveEditedCard : handleSaveAddedCard}
          />
        )}
      </>
    );
  }

  return (
    <div
      data-board-drop-zone={customizing && editable ? 'active' : undefined}
      onDragOver={(e) => {
        if (!customizing || !editable || !onDropPayload) return;
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
        if (!dragOver) setDragOver(true);
      }}
      onDragLeave={() => {
        if (dragOver) setDragOver(false);
      }}
      onDrop={(e) => {
        setDragOver(false);
        if (!customizing || !editable || !onDropPayload) return;
        const payload = parseViewDragPayload(e.dataTransfer);
        if (!payload) return;
        e.preventDefault();
        e.stopPropagation();
        onDropPayload(payload, sectionId);
      }}
      className={cn(
        'rounded-card transition-colors',
        dragOver && 'outline outline-2 -outline-offset-2 outline-ui-on-surface',
      )}
    >
      <SectionHeader
        id={`${viewId}-${sectionId}`}
        title={title}
        titleContent={
          editable && onRenameSection ? (
            <InlineEditableTitle
              id={`${viewId}-${sectionId}-inline-title`}
              value={title}
              ariaLabel={ACC_VIEW_RENAME_SECTION}
              onCommit={onRenameSection}
            />
          ) : undefined
        }
        actions={
          <>
            {customizing && editable && onAddWidget && (
              <HeaderIconButton
                id={`${viewId}-${sectionId}-add-widget`}
                icon="add_2"
                label={ACC_VIEW_ACTION_ADD_WIDGET}
                onClick={onAddWidget}
              />
            )}
            {headerExtraActions}
          </>
        }
      >
        {shownItems.length > 0 ? (
          board
        ) : customizing && editable ? (
          <button
            id={`${viewId}-${sectionId}-empty-drop`}
            type="button"
            onClick={() => onAddWidget?.()}
            className={cn(
              ACC_FOCUS_RING,
              'w-full cursor-pointer rounded-card ring-1 ring-inset ring-ui-on-surface-low px-6 py-8 text-center transition-colors hover:bg-ui-state-hover',
            )}
          >
            <span className="body-medium text-ui-on-surface-variant">{ACC_VIEW_SECTION_EMPTY_BODY}</span>
          </button>
        ) : (
          <p className="body-medium text-ui-on-surface-variant">{ACC_VIEW_SECTION_EMPTY_READONLY}</p>
        )}
      </SectionHeader>
    </div>
  );
};

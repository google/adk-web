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
 * Every page's Key metrics section. One owner, so both Homes, every
 * agent's Overview, Eval runs and the Manager's pages read and act alike:
 *
 * - the title, "Key metrics", with no freshness after it, then Edit at the line's end: the icon-only action
 *   button (36px, 20px `edit`, "Edit Key metrics" in its tooltip and name (`accEditSection`, one pattern for every
 *   section)), toggling inline editing in place (`SectionInlineEditBar`: icon-only Cancel and Save);
 * - the person's metrics, one card each (`StatusCard`), in their order, each with a drag grip (`StatusGrid`) plus
 *   inline edit/delete controls, 2D resize handles (`CardResizeHandle`), and a tail `SectionGhostCard` while editing;
 * - card add/edit (`CardModal`) provided via `useCustomModuleHost()` so `features/metrics` never imports from
 *   `features/views`, with Cancel reverting all edits made in the session and Save committing them.
 *
 * A card never acts.
 *
 * The page owns the catalog and the list. The Homes and every Overview share one list (`SharedKeyMetricsSection`,
 * `acc.kpis`); a page with metrics of its own keeps its own (`pageKeyMetricsStore`, read with `useKeyMetricList`).
 * Catalogs: `fleetKpiCatalog` (`fleetKpis.ts`, the Homes) and `agentKpiCatalog` (`agent/overview/overviewMetrics.ts`).
 */
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useHref, useInRouterContext, useSearchParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { cn } from '../../lib/utils.ts';
import type { Status, StatusFooterRow, StatusLink } from '../../platform/shared/calm/StatusCard.tsx';
import { StatusGrid, StatusGridSkeleton } from '../../platform/shared/calm/StatusGrid.tsx';
import { AsyncSurface } from '../../platform/asyncState/AsyncSurface.tsx';
import type { AsyncSource } from '../../platform/asyncState/asyncView.ts';
import { Menu } from '../../ui/menu/Menu.tsx';
import { MenuItem } from '../../ui/menu/MenuItem.tsx';
import { CardResizeHandle } from '../../ui/shared/CardResizeHandle.tsx';
import { HeaderIconButton } from '../../ui/shared/HeaderIconButton.tsx';
import { InlineDeleteGlyph } from '../../ui/shared/InlineDeleteButton.tsx';
import { SectionGhostCard } from '../../ui/shared/SectionGhostCard.tsx';
import { SectionInlineEditBar } from '../../ui/shared/SectionInlineEditBar.tsx';
import { ACC_SECTION } from '../../ui/shared/calm/calm.ts';
import { SECTION_HEADER_GROUP, SectionTitleRow } from '../../sdk/patterns/section-header/SectionHeader.tsx';
import {
  RESIZE_SPAN_STEPS,
  SPAN_BY_WIDTH,
  adjustRowSpansOnResize,
  baseSpansFromFill,
  defaultSpanForColumns,
  widthOfSpan,
  type CardSpanSpec,
} from '../../sdk/core/groups/cardSpans.ts';
import { isComposing } from '../../sdk/core/kernel/events.ts';
import { bindShortcuts } from '../../sdk/core/platform/shortcuts.ts';
import { toast } from '../../sdk/patterns/toast/toastStore.ts';
import { cardClass } from '../../ui/shared/motion.ts';
import { spotQuery, type SpotId } from '../../ui/shared/spot.ts';
import type { AgentRow, FleetMetricsDoc, FleetMetricsQuery, SignalsDoc } from '../../hub/index.ts';
import { ROUTES } from '../../routes.ts';
import { deployTargetOf, useAppNavigate } from '../../platform/core/state.ts';
import { agentKpiCatalog, agentKpiDefaults, agentTraceTargetsOf, type OverviewSources } from '../../platform/metrics/overviewMetrics.ts';
import { HeaderControl, HeaderControlSlot, useHeaderControlSlot } from '../../platform/shared/HeaderControl.tsx';
import { SectionNameField, type SectionNameDraft } from '../../platform/shared/SectionNameField.tsx';
import {
  BUILDER_FLEET_KPI_DEFAULTS,
  fleetMetricsCatalog,
  isServingRow,
  kpiTotals,
  useBuilderFleetMetrics,
  useBuilderSources,
  useFleetKpiCatalog,
  useKpiSeries,
  useRowsWithMetricSpend,
  type FleetMetricsSourceAction,
} from '../../platform/metrics/fleetKpis.ts';
import { agentReadingsOf, fleetMetricsQuery, useFleetMetrics, useFleetMetricsScope } from '../../platform/metrics/readout/index.ts';
import { useSignals } from '../../platform/signals/index.ts';
import { useHubClient, useHubQueryClient } from '../../platform/query/index.ts';
import { isSelfServeRequirement, SourceSetupDialog, SourcesSetupAction } from '../sources/index.ts';
import { discoveredAgentCountOf, rowProjectOf } from '../../platform/fleet/fleetFacts.ts';
import { useHubAgents } from '../../platform/fleet/useHubAgents.ts';
import { useHubMetricsPending } from '../../platform/metrics/useHubMetrics.ts';
import { KEY_METRICS_DEFAULTS_BY_MODE, overviewKeyMetricsStore, shownKeysOf, useKeyMetricList } from '../../platform/shared/keyMetricsStore.ts';
import { sectionKeyMetricsStore, useSectionScope } from '../../platform/views/sectionScope.ts';
import { useSectionEdit } from '../../platform/views/sectionDelete.tsx';
import { useSectionInlineEdit, useSyncSectionInlineEdit } from '../../platform/views/sectionInlineEdit.tsx';
import {
  defaultCardSpecForKey,
  removeSectionCardOverride,
  removeSectionCardSize,
  sectionCardOverridesStore,
  sectionCardSizesStore,
  setSectionCardOverride,
  setSectionCardSize,
  setSectionCardSizesBatch,
  setSectionStandaloneTitle,
  useSectionCardOverrides,
  useSectionCardSizes,
  useSectionStandaloneTitle,
  type CardSizeSpec,
} from '../../platform/views/sectionCardState.ts';
import { SECTION_TITLE_MAX } from '../../platform/views/viewStore.ts';
import { useCapabilities } from '../../platform/shared/capabilitiesStore.ts';
import { useMode, type Mode } from '../../platform/shared/mode.ts';
import {
  ACC_AGENT_STAT_NONE,
  ACC_FOLDED_KPI,
  ACC_KM_DIALOG_LEAD_AGENT,
  ACC_KM_DIALOG_LEAD_PAGE,
  ACC_KM_EDIT,
  ACC_KM_TITLE,
  ACC_VIEW_SECTION_UNDO,
  accEditSection,
  accFoldedKpis,
  accOpenDetail,
} from '../../copy.ts';
import {
  ACC_BM_KEY_METRICS_EMPTY,
  ACC_BM_KEY_METRICS_LOADING,
  ACC_BM_KEY_METRICS_NOT_READY_HINT,
} from '../../copy/builderMetrics.ts';
import {
  ACC_CARD_WIDTH_FULL,
  ACC_CARD_WIDTH_HALF,
  ACC_CARD_WIDTH_QUARTER,
  ACC_CARD_WIDTH_THIRD,
  ACC_CARD_WIDTH_THREE_QUARTERS,
  ACC_CARD_WIDTH_TWO_THIRDS,
  ACC_GHOST_CARD_SUBTITLE,
  ACC_GHOST_CARD_TITLE,
  accCardAddedToast,
  accCardDeleteLabel,
  accCardEditLabel,
  accCardRemovedToast,
  accCardResizeCornerLabel,
  accCardResizeLabel,
  accCardSizeBadge,
  accCardUpdatedToast,
  accGhostCardAria,
} from '../../copy/inlineSectionEdit.ts';
import { ACC_SOURCES_HOW_TO_SET_UP, ACC_SOURCES_SET_UP } from '../../copy/sources.ts';
import { ACC_KM_EMPTY_SET_UP_SOURCES } from '../../copy/sdkFrames.ts';

import { useSectionLevel } from '../../platform/shared/PageFrame.tsx';
import {
  CustomModuleEntries,
  customModuleTitleOf,
  useCustomModuleHost,
  useSectionCustomModules,
} from '../../platform/views/customModuleContext.tsx';
import {
  addCustomModule,
  customModuleKey,
  customModulesStore,
  isCustomModuleKey,
  removeCustomModule,
  sectionFiguresOf,
} from '../../platform/views/customModules.ts';
import type { ViewCardSpec, ViewCardWidth } from '../../platform/views/viewTypes.ts';
import type { KeyMetricsEntry } from '../../platform/metrics/keyMetricsTypes.ts';
export type { KeyMetricsBreakdown, KeyMetricsBreakdownRow, KeyMetricsEntry } from '../../platform/metrics/keyMetricsTypes.ts';

/** One agent's environments: every serving row it has (an agent rarely has more than three). */
const AGENT_KPI_READ_CAP = 6;

/** Wraps module `AccStatus[]` entries into `KeyMetricsEntry[]` keyed by `status.id` suffix after `prefix-`. */
export function keyMetricsEntriesOf(statuses: readonly Status[], prefix: string): KeyMetricsEntry[] {
  const lead = `${prefix}-`;
  return statuses.map((status) => ({
    key: status.id.startsWith(lead) ? status.id.slice(lead.length) : status.id,
    status,
  }));
}

/**
 * A Key metrics section's folded line: its first two picked values that read
 * as a phrase ("6.5B tokens · $11,400 spend"), in the person's order. Builder's and Manager's flavors fold alike.
 */
export function foldedKeyMetricsLine(keys: readonly string[], catalog: readonly KeyMetricsEntry[]): string | null {
  const byKey = new Map(catalog.map((entry) => [entry.key, entry]));
  const parts: string[] = [];
  for (const key of keys) {
    const val = byKey.get(key)?.status.value;
    const fmt = ACC_FOLDED_KPI[key];
    if (!val || val === ACC_AGENT_STAT_NONE || !fmt) continue;
    parts.push(fmt(val));
    if (parts.length === 2) break;
  }
  return parts.length > 0 ? accFoldedKpis(parts) : null;
}

export interface KeyMetricsSectionProps {
  /** The section's id (`acc-home-kpis`, `agent-kpis`, ...): Edit is `<id>-edit`, the dialog `<id>-dialog`. */
  id: string;
  /** Optional section title overriding "Key metrics". */
  title?: string;
  /** Every metric the page can show, in the order the dialog lists them. */
  catalog: readonly KeyMetricsEntry[];
  /** The keys the page shows, in their order. */
  shown: readonly string[];
  /** A new pick or order, by key: a drop, an arrow key on a grip, or the dialog's Save. */
  onChange: (keys: string[]) => void;
  /** Overview/Home/Experiments layout (visible title, Edit button, dialog, card footers); false strips Edit & footers. */
  overview?: boolean;
  /** Keep cards' footers and feet with sr-only title and no Edit. `overview` implies it. */
  footers?: boolean;
  /** Suppresses card breakdown footers and feet while keeping overview header, Edit, and dialog. */
  hideFooters?: boolean;
  /** Maximum columns in the KPI grid (`3` on Manager sections, `4` default). */
  maxColumns?: 3 | 4;
  /** Optional card + key-number deep link resolver (used on Manager Home). */
  cardLink?: (entry: KeyMetricsEntry) => StatusLink | undefined;
  /** Clears the stored list, so the page shows its default: what a Save of the named `defaults` calls. */
  onReset?: () => void;
  /**
   * The keys the page shows while nothing is stored, in their order: what the dialog's Reset to default brings back.
   * Left out, the default is every metric in the catalog's order (`shownKeysOf`), the default of a page's own store.
   */
  defaults?: readonly string[];
  /** The dialog's supporting line: where the pick applies. */
  lead?: string;
  /** The section's entrance delay, in seconds (`adkSectionDelay(n)`). */
  delay?: number;
  className?: string;
  /**
   * Inside a view: the store key of the section's own modules (`<key>.custom`).
   * With it, Edit ends with "Add custom module", and an added module joins `shown` as `custom.<card id>`.
   */
  customModuleScope?: string;
  /** The section's modules (`useSectionCustomModules`): each a card of the grid and a row of the dialog. */
  customModules?: readonly ViewCardSpec[];
  /** The data point the leaf starts on. */
  customModuleDefault?: string;
  /**
   * Controls that lead Edit on the header's title line (Builder's Data sources): drawn in a
   * slot just before Edit, so the run keeps one order however late a control mounts (UI review 5).
   */
  headerLead?: React.ReactNode;
}

const NO_CARDS: readonly ViewCardSpec[] = [];
const EMPTY_KEYS: readonly string[] = [];
const EMPTY_SIZES: Readonly<Record<string, CardSizeSpec>> = Object.freeze({});
const EMPTY_OVERRIDES: Readonly<Record<string, ViewCardSpec>> = Object.freeze({});
const OVERRIDE_CARD_PREFIX = '__ovr__:';
const OVERRIDE_KEY_PREFIX = `custom.${OVERRIDE_CARD_PREFIX}`;

interface KeyMetricsEditSnapshot {
  readonly shown: readonly string[];
  readonly wasDefaultShown: boolean;
  readonly cardSizes: Readonly<Record<string, CardSizeSpec>>;
  readonly cardOverrides: Readonly<Record<string, ViewCardSpec>>;
  readonly customModules: readonly ViewCardSpec[];
  readonly standaloneTitle: string | null;
}

const WIDTH_LABELS: Readonly<Record<ViewCardWidth, string>> = {
  quarter: ACC_CARD_WIDTH_QUARTER,
  third: ACC_CARD_WIDTH_THIRD,
  half: ACC_CARD_WIDTH_HALF,
  'two-thirds': ACC_CARD_WIDTH_TWO_THIRDS,
  'three-quarters': ACC_CARD_WIDTH_THREE_QUARTERS,
  full: ACC_CARD_WIDTH_FULL,
};

const formatCardSize = (colSpan: number, rowSpan: 1 | 2): string => {
  const exact = colSpan === 3 || colSpan === 4 || colSpan === 6 || colSpan === 8 || colSpan === 9 || colSpan === 12;
  const label = exact ? WIDTH_LABELS[widthOfSpan(colSpan)] : `${colSpan}/12`;
  return accCardSizeBadge(label, rowSpan === 2);
};

interface KeyMetricsSectionInternalProps extends KeyMetricsSectionProps {
  readonly baseCatalog: readonly KeyMetricsEntry[];
  readonly customModules: readonly ViewCardSpec[];
  readonly cardOverrides: Readonly<Record<string, ViewCardSpec>>;
  readonly onLocalOverrideChange: React.Dispatch<React.SetStateAction<Readonly<Record<string, ViewCardSpec>>>>;
  readonly onLocalCustomModulesChange: React.Dispatch<React.SetStateAction<readonly ViewCardSpec[]>>;
}

/**
 * Merges live `CustomModuleEntries` (both custom modules and overridden built-in cards) back onto `baseCatalog`.
 * Built-in card overrides preserve their original `status.id` so `StatusGrid` keeps DOM identity, order, and size keys.
 */
const KeyMetricsMergedView: React.FC<
  KeyMetricsSectionInternalProps & { readonly liveEntries: readonly KeyMetricsEntry[] }
> = ({ baseCatalog, liveEntries, ...rest }) => {
  const catalog = useMemo(() => {
    const overrideStatusByKey = new Map<string, Status>();
    const customEntries: KeyMetricsEntry[] = [];
    for (const entry of liveEntries) {
      if (entry.key.startsWith(OVERRIDE_KEY_PREFIX)) {
        overrideStatusByKey.set(entry.key.slice(OVERRIDE_KEY_PREFIX.length), entry.status);
      } else {
        customEntries.push(entry);
      }
    }
    const mergedBase =
      overrideStatusByKey.size === 0
        ? baseCatalog
        : baseCatalog.map((entry) => {
            const overrideStatus = overrideStatusByKey.get(entry.key);
            if (!overrideStatus) return entry;
            return {
              key: entry.key,
              status: { ...overrideStatus, id: entry.status.id },
            };
          });
    return [...mergedBase, ...customEntries];
  }, [baseCatalog, liveEntries]);

  return <KeyMetricsSectionView {...rest} baseCatalog={baseCatalog} catalog={catalog} />;
};

const NO_LIVE_ENTRIES: readonly KeyMetricsEntry[] = [];

const EntriesForwarder: React.FC<{
  readonly entries: readonly KeyMetricsEntry[];
  readonly onEntries: (entries: readonly KeyMetricsEntry[]) => void;
}> = ({ entries, onEntries }) => {
  useLayoutEffect(() => onEntries(entries), [entries, onEntries]);
  useLayoutEffect(() => () => onEntries(NO_LIVE_ENTRIES), [onEntries]);
  return null;
};

/**
 * The section, with its custom modules and per-card built-in overrides resolved through `CustomModuleEntries` when any
 * exist. `CustomModuleEntries` mounts beside `KeyMetricsMergedView` (never wrapping it) so adding or editing the first
 * card never remounts `KeyMetricsSectionView` or drops inline edit state.
 */
export const KeyMetricsSection: React.FC<KeyMetricsSectionProps> = (props) => {
  const storedModules = useSectionCustomModules(
    props.customModules === undefined ? props.customModuleScope : undefined,
  );
  const [localCustomModules, setLocalCustomModules] = useState<readonly ViewCardSpec[]>(NO_CARDS);
  const customModules = props.customModules ?? (props.customModuleScope ? storedModules : localCustomModules);

  const storedOverrides = useSectionCardOverrides(props.customModuleScope);
  const [localOverrides, setLocalOverrides] = useState<Readonly<Record<string, ViewCardSpec>>>(EMPTY_OVERRIDES);
  const cardOverrides = props.customModuleScope ? storedOverrides : localOverrides;

  const overrideCards = useMemo<readonly ViewCardSpec[]>(() => {
    const entries = Object.entries(cardOverrides);
    if (entries.length === 0) return NO_CARDS;
    return entries
      .filter(([key]) => !isCustomModuleKey(key))
      .map(([key, spec]) => ({ ...spec, id: `${OVERRIDE_CARD_PREFIX}${key}` }));
  }, [cardOverrides]);

  const liveCards = useMemo(
    () => (overrideCards.length === 0 ? customModules : [...customModules, ...overrideCards]),
    [customModules, overrideCards],
  );
  const sources = useMemo(() => ({ sectionFigures: sectionFiguresOf(props.catalog) }), [props.catalog]);
  const [liveEntries, setLiveEntries] = useState<readonly KeyMetricsEntry[]>(NO_LIVE_ENTRIES);

  return (
    <>
      {liveCards.length > 0 && (
        <CustomModuleEntries cards={liveCards} sources={sources}>
          {(entries) => <EntriesForwarder entries={entries} onEntries={setLiveEntries} />}
        </CustomModuleEntries>
      )}
      <KeyMetricsMergedView
        {...props}
        baseCatalog={props.catalog}
        customModules={customModules}
        cardOverrides={cardOverrides}
        onLocalOverrideChange={setLocalOverrides}
        onLocalCustomModulesChange={setLocalCustomModules}
        liveEntries={liveCards.length > 0 ? liveEntries : NO_LIVE_ENTRIES}
      />
    </>
  );
};

const KeyMetricsSectionView: React.FC<KeyMetricsSectionInternalProps> = ({
  id,
  title = ACC_KM_TITLE,
  baseCatalog,
  catalog,
  shown,
  onChange,
  overview = true,
  footers = false,
  hideFooters = false,
  maxColumns = 4,
  cardLink,
  onReset,
  defaults,
  delay = 0,
  className,
  customModuleScope,
  customModules,
  customModuleDefault,
  headerLead,
  cardOverrides,
  onLocalOverrideChange,
  onLocalCustomModulesChange,
}) => {
  const sectionLevel = useSectionLevel();
  const Heading = sectionLevel === 3 ? 'h3' : 'h2';
  const byKey = useMemo(() => new Map(catalog.map((e) => [e.key, e])), [catalog]);
  const keyOf = useMemo(() => new Map(catalog.map((e) => [e.status.id, e.key])), [catalog]);
  const withFooters = hideFooters ? false : overview || footers;
  const inHeader = useHeaderControlSlot() && overview;
  const sectionScope = useSectionScope();
  // Inside a view, claim section edit so HomeGroup's fallback SectionEditAction doesn't render a second pencil.
  useSectionEdit({ claim: inHeader });
  const viewTitle = sectionScope?.title;

  // Inline edit state: shared with HomeGroup / staged preview when provided, else local for standalone sections.
  const inlineEdit = useSectionInlineEdit();
  const [localEditing, setLocalEditing] = useState(false);
  const editing = inlineEdit ? inlineEdit.editing : localEditing;
  const setEditing = inlineEdit ? inlineEdit.setEditing : setLocalEditing;

  const storedStandaloneTitle = useSectionStandaloneTitle(customModuleScope);
  const [localStandaloneTitle, setLocalStandaloneTitle] = useState<string | null>(null);
  const effectiveStandaloneTitle = customModuleScope ? storedStandaloneTitle : localStandaloneTitle;
  const displayTitle = inHeader ? (viewTitle ?? title) : (effectiveStandaloneTitle ?? title);
  const [titleDraft, setTitleDraft] = useState<string>(() => effectiveStandaloneTitle ?? title);

  const storedCardSizes = useSectionCardSizes(customModuleScope);
  const [localCardSizes, setLocalCardSizes] = useState<Readonly<Record<string, CardSizeSpec>>>(EMPTY_SIZES);
  const cardSizes = customModuleScope ? storedCardSizes : localCardSizes;

  const [clearedInEdit, setClearedInEdit] = useState(false);
  const [resizingId, setResizingId] = useState<string | null>(null);
  const [cardModal, setCardModal] = useState<{
    readonly mode: 'add' | 'edit';
    readonly targetKey: string | null;
  } | null>(null);
  const [catalogMenuAnchor, setCatalogMenuAnchor] = useState<HTMLElement | null>(null);
  const returnFocusIdRef = useRef<string | null>(null);

  const host = useCustomModuleHost();
  const CardModal = host?.CardModal ?? null;
  const defaultCardWidth = widthOfSpan(defaultSpanForColumns(maxColumns));

  // While inline editing, deleting the last card shows 0 cards + the Ghost Card so the user can add, Undo, or Reset.
  const effectiveShown = editing && clearedInEdit ? EMPTY_KEYS : shown;

  const statuses = useMemo(
    () =>
      effectiveShown.flatMap((k): Status[] => {
        const e = byKey.get(k);
        if (!e) return [];
        const overridden = k in cardOverrides;
        const link = overridden ? undefined : cardLink?.(e);
        // Custom modules and overridden built-in cards draw their configured breakdown/chart even when hideFooters is set.
        const base =
          withFooters || isCustomModuleKey(k) || overridden
            ? e.status
            : { ...e.status, footer: undefined, foot: undefined };
        return [link ? { ...base, link } : base];
      }),
    [effectiveShown, byKey, cardOverrides, withFooters, cardLink],
  );

  const customSpans = useMemo<Readonly<Record<string, CardSpanSpec>> | undefined>(() => {
    const entries: [string, CardSpanSpec][] = [];
    for (const status of statuses) {
      const key = keyOf.get(status.id);
      if (!key) continue;
      const size = cardSizes[key];
      if (!size) continue;
      const colSpan = size.colSpan ?? SPAN_BY_WIDTH[size.width];
      entries.push([
        status.id,
        size.rowSpan === 2 ? { colSpan, rowSpan: 2 } : { colSpan },
      ]);
    }
    return entries.length > 0 ? Object.fromEntries(entries) : undefined;
  }, [statuses, keyOf, cardSizes]);

  // The default as the page would draw it: its built-in keys in their order.
  const defaultKeys = useMemo(
    () =>
      shownKeysOf(
        null,
        baseCatalog.map((e) => e.key),
        defaults,
      ),
    [baseCatalog, defaults],
  );

  const hiddenCatalog = useMemo(
    () => baseCatalog.filter((e) => !effectiveShown.includes(e.key)),
    [baseCatalog, effectiveShown],
  );

  const reorder = useCallback(
    (ids: string[]) => onChange(ids.flatMap((i) => keyOf.get(i) ?? [])),
    [keyOf, onChange],
  );

  const inlineSources = useMemo(() => ({ sectionFigures: sectionFiguresOf(baseCatalog) }), [baseCatalog]);
  const takenTitles = useMemo(() => catalog.map((e) => e.status.title), [catalog]);

  // Snapshot pre-edit state on entering inline editing so Cancel / Escape restores every edit cleanly.
  const editSnapRef = useRef<KeyMetricsEditSnapshot | null>(null);
  const prevEditingRef = useRef(false);
  const liveEditStateRef = useRef({
    shown,
    clearedInEdit,
    defaultKeys,
    cardSizes,
    cardOverrides,
    customModules,
    effectiveStandaloneTitle,
  });
  useLayoutEffect(() => {
    liveEditStateRef.current = {
      shown,
      clearedInEdit,
      defaultKeys,
      cardSizes,
      cardOverrides,
      customModules,
      effectiveStandaloneTitle,
    };
  });
  useLayoutEffect(() => {
    const was = prevEditingRef.current;
    prevEditingRef.current = editing;
    if (!was && editing) {
      const s = liveEditStateRef.current;
      editSnapRef.current = {
        shown: [...s.shown],
        wasDefaultShown: s.shown.join('|') === s.defaultKeys.join('|'),
        cardSizes: { ...s.cardSizes },
        cardOverrides: { ...s.cardOverrides },
        customModules: [...s.customModules],
        standaloneTitle: s.effectiveStandaloneTitle,
      };
    } else if (was && !editing) {
      editSnapRef.current = null;
    }
  }, [editing]);

  // The lead slot (`headerLead`): a host inside Edit's own portal, before Edit, so a lead control that mounts later
  // (Data sources once its read lands) still sits before Edit, never after it.
  const [leadHost, setLeadHost] = useState<HTMLElement | null>(null);

  const effectiveTitleValue = titleDraft.trim().slice(0, SECTION_TITLE_MAX).trim() || title;
  const standaloneNameDraft = useMemo<SectionNameDraft>(
    () => ({
      value: titleDraft,
      set: (next: string) => setTitleDraft(next),
      changed: effectiveTitleValue !== (effectiveStandaloneTitle ?? title),
      atDefault: effectiveTitleValue === title,
      reset: () => setTitleDraft(editSnapRef.current?.standaloneTitle ?? title),
      commit: () => {
        const normalized = titleDraft.trim().slice(0, SECTION_TITLE_MAX).trim();
        const toStore = !normalized || normalized === title.trim() ? null : normalized;
        setTitleDraft(toStore ?? title);
        if (customModuleScope) setSectionStandaloneTitle(customModuleScope, toStore);
        else setLocalStandaloneTitle(toStore);
      },
    }),
    [titleDraft, effectiveTitleValue, effectiveStandaloneTitle, title, customModuleScope],
  );

  const restoreStandaloneFocus = useCallback(() => {
    if (!inHeader) {
      requestAnimationFrame(() => document.getElementById(`${id}-edit`)?.focus({ preventScroll: true }));
    }
  }, [inHeader, id]);

  const restoreEditSnapshot = useCallback(() => {
    const snap = editSnapRef.current;
    editSnapRef.current = null;
    const live = liveEditStateRef.current;
    setClearedInEdit(false);
    setResizingId(null);
    setCardModal(null);
    setCatalogMenuAnchor(null);
    if (!snap) return;

    let reverted = false;
    if (JSON.stringify(live.cardSizes) !== JSON.stringify(snap.cardSizes)) {
      reverted = true;
      if (customModuleScope) {
        if (Object.keys(snap.cardSizes).length === 0) sectionCardSizesStore(customModuleScope).reset();
        else sectionCardSizesStore(customModuleScope).set(snap.cardSizes);
      } else {
        setLocalCardSizes(snap.cardSizes);
      }
    }
    if (JSON.stringify(live.cardOverrides) !== JSON.stringify(snap.cardOverrides)) {
      reverted = true;
      if (customModuleScope) {
        if (Object.keys(snap.cardOverrides).length === 0) sectionCardOverridesStore(customModuleScope).reset();
        else sectionCardOverridesStore(customModuleScope).set(snap.cardOverrides);
      } else {
        onLocalOverrideChange(snap.cardOverrides);
      }
    }
    if (JSON.stringify(live.customModules) !== JSON.stringify(snap.customModules)) {
      reverted = true;
      if (customModuleScope) {
        if (snap.customModules.length === 0) customModulesStore(customModuleScope).reset();
        else customModulesStore(customModuleScope).set([...snap.customModules]);
      } else {
        onLocalCustomModulesChange([...snap.customModules]);
      }
    }
    if (!inHeader) {
      setTitleDraft(snap.standaloneTitle ?? title);
      if (live.effectiveStandaloneTitle !== snap.standaloneTitle) {
        reverted = true;
        if (customModuleScope) setSectionStandaloneTitle(customModuleScope, snap.standaloneTitle);
        else setLocalStandaloneTitle(snap.standaloneTitle);
      }
    }
    if (live.clearedInEdit || live.shown.join('|') !== snap.shown.join('|')) {
      reverted = true;
      if (snap.wasDefaultShown && onReset) onReset();
      else onChange([...snap.shown]);
    }
    if (reverted) toast.dismiss();
  }, [customModuleScope, inHeader, title, onLocalOverrideChange, onLocalCustomModulesChange, onReset, onChange]);

  const enterEditing = useCallback(() => {
    if (!inHeader) setTitleDraft(effectiveStandaloneTitle ?? title);
    setEditing(true);
  }, [inHeader, effectiveStandaloneTitle, title, setEditing]);

  const saveEditing = useCallback(
    (restoreFocus = false) => {
      const keyboard =
        restoreFocus ||
        (document.activeElement instanceof HTMLElement && document.activeElement.matches(':focus-visible'));
      if (!inHeader) standaloneNameDraft.commit();
      editSnapRef.current = null;
      setClearedInEdit(false);
      setResizingId(null);
      setCardModal(null);
      setCatalogMenuAnchor(null);
      setEditing(false);
      if (keyboard) restoreStandaloneFocus();
    },
    [inHeader, standaloneNameDraft, setEditing, restoreStandaloneFocus],
  );

  const cancelEditing = useCallback(
    (restoreFocus = false) => {
      const keyboard =
        restoreFocus ||
        (document.activeElement instanceof HTMLElement && document.activeElement.matches(':focus-visible'));
      restoreEditSnapshot();
      setEditing(false);
      if (keyboard) restoreStandaloneFocus();
    },
    [restoreEditSnapshot, setEditing, restoreStandaloneFocus],
  );

  const toggleEditing = useCallback(() => {
    if (editing) saveEditing();
    else enterEditing();
  }, [editing, saveEditing, enterEditing]);

  const handleInlineExit = useCallback(() => {
    editSnapRef.current = null;
    setClearedInEdit(false);
    setResizingId(null);
    setCardModal(null);
    setCatalogMenuAnchor(null);
  }, []);

  useSyncSectionInlineEdit(
    inHeader
      ? {
          onCancel: restoreEditSnapshot,
          onSave: handleInlineExit,
          onExit: handleInlineExit,
        }
      : null,
  );

  // Escape cancels standalone inline editing when no modal dialog or catalog menu is open.
  useEffect(() => {
    if (inHeader || !editing) return undefined;
    return bindShortcuts(window, [
      {
        keys: 'escape',
        allowInInput: true,
        skipWhilePresent: '[role="dialog"]',
        when: () => cardModal === null && catalogMenuAnchor === null,
        run: () => cancelEditing(true),
      },
    ]);
  }, [inHeader, editing, cardModal, catalogMenuAnchor, cancelEditing]);

  const openCardModal = useCallback((mode: 'add' | 'edit', targetKey: string | null, triggerId?: string) => {
    returnFocusIdRef.current = triggerId ?? null;
    setCardModal({ mode, targetKey });
  }, []);

  const closeCardModal = useCallback(() => {
    const keyboard =
      document.activeElement instanceof HTMLElement && document.activeElement.matches(':focus-visible');
    const targetId = returnFocusIdRef.current;
    returnFocusIdRef.current = null;
    setCardModal(null);
    if (keyboard) {
      requestAnimationFrame(() => {
        const el =
          (targetId ? document.getElementById(targetId) : null) ??
          document.getElementById(`${id}-save`) ??
          document.getElementById(`${id}-edit`);
        el?.focus({ preventScroll: true });
      });
    }
  }, [id]);

  const handleSaveCard = useCallback(
    (card: ViewCardSpec) => {
      if (!cardModal) return;
      const sizeSpec: CardSizeSpec = card.rowSpan === 2 ? { width: card.width, rowSpan: 2 } : { width: card.width };

      if (cardModal.mode === 'add') {
        const cardKey = customModuleKey(card);
        const prevShown = effectiveShown;
        const wasCleared = clearedInEdit;
        const wasDefault = !wasCleared && Boolean(defaults && onReset && prevShown.join('|') === defaultKeys.join('|'));
        if (customModuleScope) {
          addCustomModule(customModuleScope, card);
          setSectionCardSize(customModuleScope, cardKey, sizeSpec);
        } else {
          onLocalCustomModulesChange((prev) => [...prev.filter((c) => c.id !== card.id), card]);
          setLocalCardSizes((prev) => ({ ...prev, [cardKey]: sizeSpec }));
        }
        setClearedInEdit(false);
        onChange([...prevShown, cardKey]);
        toast.show(accCardAddedToast(customModuleTitleOf(card)), {
          action: {
            label: ACC_VIEW_SECTION_UNDO,
            onClick: () => {
              if (customModuleScope) {
                removeCustomModule(customModuleScope, card.id);
                removeSectionCardSize(customModuleScope, cardKey);
              } else {
                onLocalCustomModulesChange((prev) => prev.filter((c) => c.id !== card.id));
                setLocalCardSizes((prev) => {
                  const next = { ...prev };
                  delete next[cardKey];
                  return next;
                });
              }
              if (wasCleared) {
                setClearedInEdit(true);
                onChange([]);
              } else if (wasDefault && onReset) {
                onReset();
              } else {
                onChange([...prevShown]);
              }
            },
          },
        });
        return;
      }

      const targetKey = cardModal.targetKey;
      if (!targetKey) return;
      if (isCustomModuleKey(targetKey)) {
        const customId = targetKey.slice('custom.'.length);
        const updatedCard: ViewCardSpec = { ...card, id: customId };
        if (customModuleScope) {
          addCustomModule(customModuleScope, updatedCard);
          setSectionCardSize(customModuleScope, targetKey, sizeSpec);
        } else {
          onLocalCustomModulesChange((prev) => [...prev.filter((c) => c.id !== customId), updatedCard]);
          setLocalCardSizes((prev) => ({ ...prev, [targetKey]: sizeSpec }));
        }
      } else {
        const updatedOverride: ViewCardSpec = { ...card, id: targetKey };
        if (customModuleScope) {
          setSectionCardOverride(customModuleScope, targetKey, updatedOverride);
          setSectionCardSize(customModuleScope, targetKey, sizeSpec);
        } else {
          onLocalOverrideChange((prev) => ({ ...prev, [targetKey]: updatedOverride }));
          setLocalCardSizes((prev) => ({ ...prev, [targetKey]: sizeSpec }));
        }
      }
      toast.show(accCardUpdatedToast(customModuleTitleOf(card)));
    },
    [
      cardModal,
      effectiveShown,
      clearedInEdit,
      defaults,
      onReset,
      defaultKeys,
      customModuleScope,
      onLocalCustomModulesChange,
      onLocalOverrideChange,
      onChange,
    ],
  );

  const handleDeleteCard = useCallback(
    (key: string, cardTitle: string) => {
      const prevShown = effectiveShown;
      const wasDefault = Boolean(defaults && onReset && prevShown.join('|') === defaultKeys.join('|'));
      const prevSize = cardSizes[key];
      const prevOverride = cardOverrides[key];
      const isCustom = isCustomModuleKey(key);
      const customId = isCustom ? key.slice('custom.'.length) : null;
      const prevCustomCard = customId ? customModules.find((c) => c.id === customId) : undefined;
      const nextShown = prevShown.filter((k) => k !== key);

      if (customModuleScope) {
        if (isCustom && customId) removeCustomModule(customModuleScope, customId);
        if (prevOverride) removeSectionCardOverride(customModuleScope, key);
        if (prevSize) removeSectionCardSize(customModuleScope, key);
      } else {
        if (isCustom && customId) onLocalCustomModulesChange((prev) => prev.filter((c) => c.id !== customId));
        if (prevOverride) {
          onLocalOverrideChange((prev) => {
            const next = { ...prev };
            delete next[key];
            return next;
          });
        }
        if (prevSize) {
          setLocalCardSizes((prev) => {
            const next = { ...prev };
            delete next[key];
            return next;
          });
        }
      }

      if (nextShown.length === 0) {
        setClearedInEdit(true);
        onChange([]);
      } else {
        onChange(nextShown);
      }

      toast.show(accCardRemovedToast(cardTitle), {
        action: {
          label: ACC_VIEW_SECTION_UNDO,
          onClick: () => {
            setClearedInEdit(false);
            if (customModuleScope) {
              if (isCustom && prevCustomCard) addCustomModule(customModuleScope, prevCustomCard);
              if (prevOverride) setSectionCardOverride(customModuleScope, key, prevOverride);
              if (prevSize) setSectionCardSize(customModuleScope, key, prevSize);
            } else {
              if (isCustom && prevCustomCard) {
                onLocalCustomModulesChange((prev) => [...prev.filter((c) => c.id !== prevCustomCard.id), prevCustomCard]);
              }
              if (prevOverride) onLocalOverrideChange((prev) => ({ ...prev, [key]: prevOverride }));
              if (prevSize) setLocalCardSizes((prev) => ({ ...prev, [key]: prevSize }));
            }
            if (wasDefault && onReset) onReset();
            else onChange([...prevShown]);
          },
        },
      });
    },
    [
      effectiveShown,
      defaults,
      onReset,
      defaultKeys,
      cardSizes,
      cardOverrides,
      customModules,
      customModuleScope,
      onLocalCustomModulesChange,
      onLocalOverrideChange,
      onChange,
    ],
  );

  const handleCardSizeChange = useCallback(
    (key: string, next: { colSpan: number; rowSpan: 1 | 2 }) => {
      const defaultSpan = defaultSpanForColumns(maxColumns);
      const visibleKeys = statuses.flatMap((s) => {
        const k = keyOf.get(s.id);
        return k ? [k] : [];
      });
      const idx = visibleKeys.indexOf(key);
      if (idx < 0) {
        const spec: CardSizeSpec = {
          width: widthOfSpan(next.colSpan),
          colSpan: next.colSpan,
          ...(next.rowSpan === 2 ? { rowSpan: 2 as const } : {}),
        };
        if (customModuleScope) setSectionCardSize(customModuleScope, key, spec);
        else setLocalCardSizes((prev) => ({ ...prev, [key]: spec }));
        return;
      }

      const fillDefaults = baseSpansFromFill(visibleKeys.length, maxColumns);
      const rawSpans = visibleKeys.map((k, i) => {
        const s = cardSizes[k];
        return s ? (s.colSpan ?? SPAN_BY_WIDTH[s.width]) : (fillDefaults[i] ?? defaultSpan);
      });
      const adjusted = adjustRowSpansOnResize(rawSpans, idx, next.colSpan, 3, 12);
      const batch: Record<string, CardSizeSpec> = {};
      visibleKeys.forEach((k, i) => {
        const prev = cardSizes[k];
        const colSpan = adjusted[i] ?? (fillDefaults[i] ?? defaultSpan);
        const rowSpan = k === key ? next.rowSpan : prev?.rowSpan === 2 ? 2 : 1;
        const prevCol = prev ? (prev.colSpan ?? SPAN_BY_WIDTH[prev.width]) : (fillDefaults[i] ?? defaultSpan);
        if (k === key || colSpan !== prevCol || prev !== undefined || colSpan !== defaultSpan) {
          batch[k] = {
            width: widthOfSpan(colSpan),
            colSpan,
            ...(rowSpan === 2 ? { rowSpan: 2 as const } : {}),
          };
        }
      });
      if (customModuleScope) setSectionCardSizesBatch(customModuleScope, batch);
      else setLocalCardSizes((prev) => ({ ...prev, ...batch }));
    },
    [customModuleScope, maxColumns, statuses, keyOf, cardSizes],
  );

  const cardModalInitialCard = useMemo<ViewCardSpec | null>(() => {
    if (!cardModal || cardModal.mode !== 'edit' || !cardModal.targetKey) return null;
    const targetKey = cardModal.targetKey;
    const size = cardSizes[targetKey];
    const applySize = (base: ViewCardSpec): ViewCardSpec => {
      const { rowSpan: baseRowSpan, ...rest } = base;
      const width = size?.width ?? base.width;
      const tall = size ? size.rowSpan === 2 : baseRowSpan === 2;
      return { ...rest, width, ...(tall ? { rowSpan: 2 as const } : {}) };
    };
    if (isCustomModuleKey(targetKey)) {
      const customId = targetKey.slice('custom.'.length);
      const custom = customModules.find((c) => c.id === customId);
      if (custom) return applySize(custom);
    }
    const existingOverride = cardOverrides[targetKey];
    if (existingOverride) return applySize(existingOverride);
    const entry = byKey.get(targetKey);
    const fallback = defaultCardSpecForKey(targetKey, entry?.status.title, size?.width ?? defaultCardWidth);
    return applySize(fallback);
  }, [cardModal, cardSizes, customModules, cardOverrides, byKey, defaultCardWidth]);

  const modalTakenTitles = useMemo(() => {
    if (cardModal?.mode === 'edit' && cardModal.targetKey) {
      return catalog.filter((e) => e.key !== cardModal.targetKey).map((e) => e.status.title);
    }
    return takenTitles;
  }, [cardModal, catalog, takenTitles]);

  const renderItemActions = useCallback(
    (statusId: string) => {
      const key = keyOf.get(statusId);
      const entry = key ? byKey.get(key) : undefined;
      if (!key || !entry) return null;
      return (
        <>
          {CardModal && (
            <HeaderIconButton
              id={`${statusId}-edit`}
              icon="edit"
              label={accCardEditLabel(entry.status.title)}
              data-card-edit-action=""
              onClick={() => openCardModal('edit', key, `${statusId}-edit`)}
            />
          )}
          <HeaderIconButton
            id={`${statusId}-delete`}
            icon={<InlineDeleteGlyph />}
            label={accCardDeleteLabel(entry.status.title)}
            data-card-delete-action=""
            onClick={() => handleDeleteCard(key, entry.status.title)}
          />
        </>
      );
    },
    [keyOf, byKey, CardModal, openCardModal, handleDeleteCard],
  );

  const renderItemResize = useCallback(
    (statusId: string, ctx: { colSpan: number; rowSpan: 1 | 2 }) => {
      const key = keyOf.get(statusId);
      const entry = key ? byKey.get(key) : undefined;
      if (!key || !entry) return null;
      return (
        <CardResizeHandle
          id={`${statusId}-resize`}
          colSpan={ctx.colSpan}
          rowSpan={ctx.rowSpan}
          steps={RESIZE_SPAN_STEPS}
          defaultColSpan={defaultSpanForColumns(maxColumns)}
          defaultRowSpan={1}
          resizeLabel={accCardResizeLabel(entry.status.title)}
          cornerLabel={accCardResizeCornerLabel(entry.status.title)}
          formatValueText={formatCardSize}
          onChange={(next) => handleCardSizeChange(key, next)}
          onDraggingChange={(dragging) =>
            setResizingId((prev) => (dragging ? statusId : prev === statusId ? null : prev))
          }
        />
      );
    },
    [keyOf, byKey, maxColumns, handleCardSizeChange],
  );

  const renderGhostCell = useCallback(
    ({ corners }: { corners: string | undefined }) => (
      <SectionGhostCard
        id={`${id}-ghost-card`}
        title={ACC_GHOST_CARD_TITLE}
        subtitle={ACC_GHOST_CARD_SUBTITLE}
        ariaLabel={accGhostCardAria(displayTitle)}
        corners={corners}
        onClick={() => {
          if (CardModal) {
            openCardModal('add', null, `${id}-ghost-card`);
          } else if (hiddenCatalog.length > 0) {
            setCatalogMenuAnchor((prev) => (prev ? null : document.getElementById(`${id}-ghost-card`)));
          }
        }}
      />
    ),
    [id, displayTitle, CardModal, hiddenCatalog.length, openCardModal],
  );

  const editButton = (
    <HeaderIconButton
      id={`${id}-edit`}
      icon="edit"
      label={viewTitle ? accEditSection(viewTitle) : effectiveStandaloneTitle ? accEditSection(effectiveStandaloneTitle) : ACC_KM_EDIT}
      aria-pressed={editing}
      onClick={toggleEditing}
    />
  );

  const standaloneEditBar = (
    <SectionInlineEditBar
      id={id}
      sectionLabel={displayTitle}
      alignEnd={!inHeader}
      onCancel={() => cancelEditing()}
      onSave={() => saveEditing()}
    />
  );

  return (
    <>
      <motion.section
        id={id}
        variants={cardClass}
        custom={delay}
        aria-labelledby={`${id}-title`}
        data-key-metrics=""
        data-section-editing={editing ? '' : undefined}
        className={cn(ACC_SECTION, 'min-w-0 scroll-mt-6', overview && SECTION_HEADER_GROUP, className)}
      >
        {overview && !inHeader ? (
          // Standalone section header: inline title field and icon-only Cancel / Save bar while editing.
          <SectionTitleRow
            titleId={`${id}-title`}
            title={displayTitle}
            titleContent={
              editing ? (
                <span
                  className="flex min-w-0 max-w-full items-center pe-1"
                  onKeyDown={(e) => {
                    if (isComposing(e)) return;
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      (e.target as HTMLElement).blur();
                    }
                  }}
                >
                  <SectionNameField
                    id={`${id}-name`}
                    draft={standaloneNameDraft}
                    placeholder={title}
                    maxLength={SECTION_TITLE_MAX}
                  />
                </span>
              ) : undefined
            }
            as={Heading}
            actionsShown={editing}
            actions={
              editing ? (
                standaloneEditBar
              ) : (
                <>
                  {headerLead}
                  {editButton}
                </>
              )
            }
          />
        ) : (
          <Heading id={`${id}-title`} className="sr-only">
            {displayTitle}
          </Heading>
        )}
        <StatusGrid
          statuses={statuses}
          onReorder={reorder}
          maxColumns={maxColumns}
          rippleDelay={delay}
          editing={editing}
          customSpans={customSpans}
          resizingId={resizingId}
          renderItemActions={editing ? renderItemActions : undefined}
          renderItemResize={editing ? renderItemResize : undefined}
          renderGhostCell={editing && (CardModal || hiddenCatalog.length > 0) ? renderGhostCell : undefined}
        />
      </motion.section>
      {inHeader && (
        <HeaderControl>
          {headerLead !== undefined && <span ref={setLeadHost} data-header-lead="" className="contents" />}
          {editing ? (
            inlineEdit ? null : standaloneEditBar
          ) : (
            editButton
          )}
        </HeaderControl>
      )}
      {inHeader && headerLead !== undefined && <HeaderControlSlot host={leadHost}>{headerLead}</HeaderControlSlot>}
      {!overview && headerLead !== undefined && headerLead}
      {overview && CardModal && (
        <CardModal
          id={`${id}-card-modal`}
          open={cardModal !== null}
          mode={cardModal?.mode ?? 'add'}
          onClose={closeCardModal}
          initialCard={cardModalInitialCard}
          defaultMeasure={customModuleDefault}
          defaultWidth={defaultCardWidth}
          takenTitles={modalTakenTitles}
          sources={inlineSources}
          onSave={handleSaveCard}
        />
      )}
      {overview && !CardModal && hiddenCatalog.length > 0 && (
        <Menu
          id={`${id}-add-catalog-menu`}
          aria-labelledby={`${id}-ghost-card`}
          anchorEl={catalogMenuAnchor}
          open={Boolean(editing && catalogMenuAnchor)}
          onClose={() => setCatalogMenuAnchor(null)}
          anchorInteractive
          className="min-w-[220px]"
        >
          {hiddenCatalog.map((entry) => (
            <MenuItem
              key={entry.key}
              id={`${id}-add-catalog-${entry.key}`}
              role="menuitem"
              headline={entry.status.title}
              trailingText={`${entry.status.value}${entry.status.unit ? ` ${entry.status.unit}` : ''}`}
              onClick={() => {
                setClearedInEdit(false);
                onChange([...effectiveShown, entry.key]);
                setCatalogMenuAnchor(null);
              }}
            />
          ))}
        </Menu>
      )}
    </>
  );
};

/**
 * The section while its readings load: its title line as the loaded
 * section draws it ("Key metrics"; Edit comes with the cards, and in a page whose header holds Edit the title stays for
 * a screen reader only), then the grid in its skeleton form (`StatusGridSkeleton`): each card's frame and room, a known
 * title as words, the rest as bones. `titles` (`null` for one that comes with the readings) or `count` say how many cards.
 */
export const KeyMetricsSkeleton: React.FC<{
  id: string;
  title?: string;
  titles?: readonly (string | null)[];
  count?: number;
  maxColumns?: 3 | 4;
  /** False: the host's cards have no visible title line (`overview={false}`). Default true. */
  overview?: boolean;
  /** Rows of the cards' footer when the loaded cards carry one (Builder Home's top agents per card). */
  footerRows?: number;
}> = ({ id, title = ACC_KM_TITLE, titles, count, maxColumns, overview = true, footerRows }) => {
  const sectionLevel = useSectionLevel();
  const Heading = sectionLevel === 3 ? 'h3' : 'h2';
  const inHeader = useHeaderControlSlot() && overview;
  return (
    <section aria-labelledby={`${id}-title`} data-key-metrics-skeleton="" className={cn(ACC_SECTION, 'min-w-0', overview && SECTION_HEADER_GROUP)}>
      {overview && !inHeader ? (
        <SectionTitleRow titleId={`${id}-title`} title={title} as={Heading} />
      ) : (
        <Heading id={`${id}-title`} className="sr-only">
          {title}
        </Heading>
      )}
      <StatusGridSkeleton titles={titles} count={count} maxColumns={maxColumns} footerRows={footerRows} />
    </section>
  );
};

/**
 * The section over a scoped Home or Overview list (`acc.kpis.<mode>.home` or `acc.kpis.<mode>.agent.<id>`):
 * an edit stays on the Home or agent Overview in that mode.
 */
export const SharedKeyMetricsSection: React.FC<
  Omit<KeyMetricsSectionProps, 'shown' | 'onChange' | 'onReset' | 'defaults' | 'lead'> & {
    /** Agent id for Agent Overview scoping (`acc.kpis.<mode>.agent.<agent>`); omit on Home. */
    agent?: string;
    /** Explicit mode override (`builder` on Builder Home, `manager` on Manager Home); defaults to active `useAccMode()`. */
    mode?: Mode;
    /** Optional default keys overriding the mode's default (e.g. fact-keyed defaults for an agent's Overview). */
    defaults?: readonly string[];
  }
> = ({ agent, mode: explicitMode, defaults: explicitDefaults, ...props }) => {
  const { mode: activeMode } = useMode();
  const mode = explicitMode ?? activeMode;
  // Inside a view, a section other than Builder's or Manager's own keeps its picks and modules under keys of its own
  // (code review #4): an edit stays in the view and section where the person made it.
  const scope = useSectionScope();
  const store = useMemo(() => sectionKeyMetricsStore(overviewKeyMetricsStore(mode, agent), scope), [mode, agent, scope]);
  // Inside a view, the section's own modules sit in its list beside the catalog's metrics (none elsewhere).
  const modules = useSectionCustomModules(store.storageKey);
  const keys = useMemo(() => [...props.catalog.map((e) => e.key), ...modules.map(customModuleKey)], [props.catalog, modules]);
  const defaults = explicitDefaults ?? KEY_METRICS_DEFAULTS_BY_MODE[mode];
  const { shown, change, reset } = useKeyMetricList(keys, { store, defaults });
  return (
    <KeyMetricsSection
      {...props}
      shown={shown}
      onChange={change}
      onReset={reset}
      defaults={defaults}
      lead={agent ? ACC_KM_DIALOG_LEAD_AGENT : ACC_KM_DIALOG_LEAD_PAGE}
      customModuleScope={store.storageKey}
      customModules={modules}
    />
  );
};

function useRouteCardLinkBuilder(agent?: string): (entry: KeyMetricsEntry) => StatusLink | undefined {
  const navigate = useAppNavigate();
  const [params] = useSearchParams();
  const rootHref = useHref('/');
  return useCallback(
    (entry: KeyMetricsEntry): StatusLink | undefined => {
      if (!entry.route) return undefined;
      const raw = deployTargetOf(entry.route, params, agent ? { app: agent } : { ...(entry.query ?? {}) });
      const base = rootHref.endsWith('/') ? rootHref.slice(0, -1) : rootHref;
      return {
        href: `${base}${raw}`,
        label: accOpenDetail(entry.status.title),
        onOpen: () => {
          navigate(entry.route!, agent ? { app: agent } : { ...(entry.query ?? {}) });
          if (!agent && entry.route === ROUTES.DEV_TOOLS_ADK_HOME) {
            requestAnimationFrame(() => document.getElementById('acc-home-all')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
          }
        },
      };
    },
    [agent, navigate, params, rootHref],
  );
}

const RoutedSharedKeyMetrics: React.FC<
  React.ComponentProps<typeof SharedKeyMetricsSection>
> = (props) => {
  const routeCardLink = useRouteCardLinkBuilder(props.agent);
  return <SharedKeyMetricsSection {...props} cardLink={props.cardLink ?? routeCardLink} />;
};

const BUILDER_HERO_ROUTE_PATCH: Readonly<Record<string, { route: string; query?: Readonly<Record<string, string>> }>> = {
  // Active deployments and Security incidents take the catalog's own query: every
  // environment the card counts, and exactly the agents with an open incident on Monitoring.
  active: { route: ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS },
  // A trace-series figure adds up the agents whose reads counted a turn: Monitoring's rows above 0 requests, sorted by it.
  tokens: { route: ROUTES.DEV_TOOLS_ADK_MONITORING, query: { traffic: 'active', sort: 'requests' } },
  'ext-tokens': { route: ROUTES.DEV_TOOLS_ADK_MONITORING, query: { sort: 'requests' } },
  spend: { route: ROUTES.DEV_TOOLS_ADK_HOME, query: { view: 'agents', sort: 'spend' } },
  spend_mtd: { route: ROUTES.DEV_TOOLS_ADK_HOME, query: { view: 'agents', sort: 'spend' } },
  requests: { route: ROUTES.DEV_TOOLS_ADK_MONITORING, query: { traffic: 'active', sort: 'requests' } },
  errors: { route: ROUTES.DEV_TOOLS_ADK_MONITORING, query: { traffic: 'active', sort: 'errorRate' } },
  latency: { route: ROUTES.DEV_TOOLS_ADK_MONITORING, query: { traffic: 'active', sort: 'p95' } },
  turns: { route: ROUTES.DEV_TOOLS_ADK_MONITORING, query: { traffic: 'active', sort: 'requests' } },
  turn_error_rate: { route: ROUTES.DEV_TOOLS_ADK_MONITORING, query: { traffic: 'active', sort: 'errorRate' } },
  request_latency: { route: ROUTES.DEV_TOOLS_ADK_MONITORING, query: { traffic: 'active', sort: 'p95' } },
  incidents: { route: ROUTES.DEV_TOOLS_ADK_MONITORING },
  'pass-rate': { route: ROUTES.DEV_TOOLS_ADK_EVAL_RUNS },
  eval_coverage: { route: ROUTES.DEV_TOOLS_ADK_EVAL_RUNS },
};

/**
 * The filter a Builder card's footer row sets on the page its figure opens: the hero's
 * page and query, narrowed to the row. Only where that page filters by the row's kind: Active deployments by
 * environment, Spend's models by model. Agent rows on Monitoring's cards open the agent instead (`BUILDER_AGENT_SPOT`).
 */
const BUILDER_FOOTER_FILTER: Readonly<Record<string, (row: StatusFooterRow) => Record<string, string> | null>> = {
  active: (r) => ({ env: r.label }),
  spend: (r) => ({ model: r.label }),
};

/**
 * Where an agent row on a Builder card about an agent's health opens, where the person can act right away:
 * that agent's own Monitoring, landed on the section the card
 * measures (its `AccSpot`). Requests has no spot: Turns leads the page.
 */
const BUILDER_AGENT_SPOT: Readonly<Record<string, SpotId | undefined>> = {
  errors: 'monitoring:error-rate',
  latency: 'monitoring:latency',
  turn_error_rate: 'monitoring:error-rate',
  request_latency: 'monitoring:latency',
  incidents: 'monitoring:incidents',
  requests: undefined,
  turns: undefined,
};

function enrichBuilderKpiFooters(catalog: KeyMetricsEntry[]): KeyMetricsEntry[] {
  return catalog.map((entry) => {
    const heroPatch = BUILDER_HERO_ROUTE_PATCH[entry.key];
    const route = heroPatch?.route ?? entry.route;
    const query = heroPatch?.query ?? entry.query;
    if (!entry.status.footer?.rows.length) {
      return { ...entry, route, query };
    }
    const filterOf = BUILDER_FOOTER_FILTER[entry.key];
    const rows = entry.status.footer.rows.map((r) => {
      if (r.to) return r;
      if (r.agent && entry.key in BUILDER_AGENT_SPOT) {
        return { ...r, to: { route: ROUTES.DEV_TOOLS_ADK_MONITORING, query: spotQuery(BUILDER_AGENT_SPOT[entry.key], { app: r.agent }) } };
      }
      const filter = route ? filterOf?.(r) : null;
      if (filter && route) return { ...r, to: { route, query: Object.fromEntries(Object.entries({ ...(query ?? {}), ...filter }).filter(([, v]) => v)) } };
      // Tokens' models: Monitoring lists no models, so its rows keep All agents' model filter.
      if (entry.key === 'tokens' && !r.agent) {
        return { ...r, to: { route: ROUTES.DEV_TOOLS_ADK_HOME, query: { view: 'agents', model: r.label } } };
      }
      return r;
    });
    return {
      ...entry,
      route,
      query,
      status: { ...entry.status, footer: { ...entry.status.footer, rows } },
    };
  });
}

/**
 * A Home's Key metrics, ready to mount on Builder Home and Manager Home: the scoped
 * Home section over `useFleetKpiCatalog` (`listAgents`, `getTraceSeries`, `summarizeEvalRuns`). `rows` narrows it to a
 * scope (the Manager's team); unset, every row the viewer sees.
 */
export const FleetKeyMetricsSection: React.FC<{
  id: string;
  rows?: readonly AgentRow[];
  /** `rows` are not final yet: every card waits. */
  rowsPending?: boolean;
  fleetMetrics?: { data?: FleetMetricsDoc | null; isPending: boolean };
  signals?: { data?: SignalsDoc | null; isPending: boolean };
  mode?: Mode;
  maxColumns?: 3 | 4;
  catalogTransform?: (catalog: KeyMetricsEntry[]) => KeyMetricsEntry[];
  cardLink?: (entry: KeyMetricsEntry) => StatusLink | undefined;
  delay?: number;
  /** The data point a custom module's leaf starts on: the section's own (Manager's Key metrics: Spend). */
  customModuleDefault?: string;
}> = ({ id, rows, rowsPending, fleetMetrics, signals, mode, maxColumns, catalogTransform, cardLink, delay, customModuleDefault }) => {
  const inRouter = useInRouterContext();
  const rawCatalog = useFleetKpiCatalog({ rows, rowsPending, fleetMetrics, signals, prefix: id });
  const catalog = useMemo(
    () => (catalogTransform ? catalogTransform(rawCatalog) : enrichBuilderKpiFooters(rawCatalog)),
    [rawCatalog, catalogTransform],
  );
  if (inRouter) {
    return (
      <RoutedSharedKeyMetrics
        id={id}
        catalog={catalog}
        mode={mode}
        maxColumns={maxColumns}
        cardLink={cardLink}
        delay={delay}
        customModuleDefault={customModuleDefault}
      />
    );
  }
  return (
    <SharedKeyMetricsSection
      id={id}
      catalog={catalog}
      mode={mode}
      maxColumns={maxColumns}
      cardLink={cardLink}
      delay={delay}
      customModuleDefault={customModuleDefault}
    />
  );
};

/**
 * Builder Home's Key metrics backed directly by `fleet-metrics/v1` (`useFleetMetrics`) and
 * `source-status/v1`: quiet `StatusCard` tiles via `SharedKeyMetricsSection` (4-card default with
 * pencil Edit picker, sparklines, breakdown footers, and hover-only `basis`, `coverage`, and
 * `caveats`), inline `Not set up` action opening `<SourceSetupDialog>`, and a Data sources action on
 * the section title line when 1+ sources need setup.
 */
/** Hands the section its way to the Data sources page; drawn only inside a router (tests draw the section without one). */
const SourcesRoute: React.FC<{ onReady: (go: () => void) => void }> = ({ onReady }) => {
  const navigate = useAppNavigate();
  useEffect(() => onReady(() => navigate('/sources')), [navigate, onReady]);
  return null;
};

/** The data point a custom module of Builder's Key metrics starts on: the section's own measure of health. */
const BUILDER_MODULE_DEFAULT = 'error_rate';

/**
 * Builder's Key metrics folded (UI review 3, K3): its picked values, as Manager's Key metrics folds, read from the same
 * fleet-metrics doc and the section's own pick list (its scope's, `sectionKeyMetricsStore`).
 */
export function useBuilderKeyMetricsFolded(): string | null {
  const scope = useSectionScope();
  const store = useMemo(() => sectionKeyMetricsStore(overviewKeyMetricsStore('builder'), scope), [scope]);
  const stored = store.use();
  const doc = useBuilderFleetMetrics().metricsQuery.data;
  const catalog = useMemo(() => (doc ? fleetMetricsCatalog({ doc }) : []), [doc]);
  return foldedKeyMetricsLine(stored ?? BUILDER_FLEET_KPI_DEFAULTS, catalog);
}

export const BuilderKeyMetricsSection: React.FC<{
  id?: string;
  query?: FleetMetricsQuery;
  hideFooters?: boolean;
}> = ({ id = 'acc-home-kpis', query, hideFooters = false }) => {
  const inRouter = useInRouterContext();
  const [goToSources, setGoToSources] = useState<(() => void) | null>(null);
  const sourcesReady = useCallback((go: () => void) => setGoToSources(() => go), []);
  const { canWrite } = useCapabilities();
  const { metricsQuery, sourcesQuery, needsSetupSources } = useBuilderFleetMetrics(query);
  const hubAgents = useHubAgents();
  const discoveredCount = useMemo(() => {
    const rows = (hubAgents.data?.rows ?? []).filter(
      (r) =>
        (!query?.project || rowProjectOf(r) === query.project) &&
        (!query?.agent || r.agent === query.agent),
    );
    return discoveredAgentCountOf(rows);
  }, [hubAgents.data?.rows, query]);
  const [activeSourceId, setActiveSourceId] = useState<string | null>(null);

  const unreadyById = useMemo(
    () => new Map(needsSetupSources.map((entry) => [entry.id, entry])),
    [needsSetupSources],
  );
  const activeSource = useMemo(
    () =>
      activeSourceId
        ? (sourcesQuery.data?.sources.find((entry) => entry.id === activeSourceId) ??
            unreadyById.get(activeSourceId) ??
            null)
        : null,
    [activeSourceId, sourcesQuery.data?.sources, unreadyById],
  );

  const sourceSetupFor = useCallback(
    (sourceId: string): FleetMetricsSourceAction | undefined => {
      const entry = unreadyById.get(sourceId);
      if (!entry) return undefined;
      const hasSelfServe = entry.requirements.some((r) => !r.satisfied && isSelfServeRequirement(r));
      return {
        entry,
        actionLabel: hasSelfServe && canWrite ? ACC_SOURCES_SET_UP : ACC_SOURCES_HOW_TO_SET_UP,
        onOpen: () => setActiveSourceId(entry.id),
      };
    },
    [unreadyById, canWrite],
  );

  const doc = metricsQuery.data;
  const catalog = useMemo(
    () => (doc ? enrichBuilderKpiFooters(fleetMetricsCatalog({ doc, prefix: id, sourceSetupFor, discoveredCount })) : []),
    [doc, id, sourceSetupFor, discoveredCount],
  );

  const retryAll = useCallback(() => {
    void metricsQuery.refetch();
    void sourcesQuery.refetch();
  }, [metricsQuery, sourcesQuery]);

  const metricsSource = useMemo<AsyncSource<FleetMetricsDoc, Error>>(
    () => ({
      data: doc,
      isPending: metricsQuery.isPending,
      isFetching: metricsQuery.isFetching,
      error: metricsQuery.error ?? null,
      retry: retryAll,
      isEmpty: (d) => d.metrics.length === 0 && needsSetupSources.length === 0,
    }),
    [doc, metricsQuery.isPending, metricsQuery.isFetching, metricsQuery.error, retryAll, needsSetupSources.length],
  );

  const checkAgain = useCallback(async () => {
    await Promise.all([sourcesQuery.refetch(), metricsQuery.refetch()]);
  }, [sourcesQuery, metricsQuery]);

  const Section = inRouter ? RoutedSharedKeyMetrics : SharedKeyMetricsSection;

  return (
    <div id={catalog.length > 0 ? undefined : id} data-builder-key-metrics="" className="flex min-w-0 flex-col gap-3">
      {inRouter && <SourcesRoute onReady={sourcesReady} />}
      <AsyncSurface
        id={`${id}-surface`}
        source={metricsSource}
        nested
        loading={{
          label: ACC_BM_KEY_METRICS_LOADING,
          shape: 'cards',
          nested: true,
          // The section it will be: its title line and the default cards, which take their titles with the readings.
          skeleton: <KeyMetricsSkeleton id={`${id}-skeleton`} count={BUILDER_FLEET_KPI_DEFAULTS.length} footerRows={hideFooters ? 0 : 3} />,
        }}
        empty={{
          scene: 'traces',
          scope: 'section',
          title: ACC_BM_KEY_METRICS_EMPTY,
          body: ACC_BM_KEY_METRICS_NOT_READY_HINT,
          // The one call to action: the metrics come from data sources, so it opens their page.
          action: { label: ACC_KM_EMPTY_SET_UP_SOURCES, onClick: () => goToSources?.() },
          nested: true,
        }}
      >
        {() => {
          // Data sources leads Edit on the title line, through the section's lead slot.
          const sources = <SourcesSetupAction id={`${id}-sources`} count={needsSetupSources.length} />;
          return (
            <div className="flex min-w-0 flex-col gap-3">
              {catalog.length > 0 ? (
                <Section
                  id={id}
                  catalog={catalog}
                  mode="builder"
                  defaults={BUILDER_FLEET_KPI_DEFAULTS}
                  hideFooters={hideFooters}
                  customModuleDefault={BUILDER_MODULE_DEFAULT}
                  headerLead={sources}
                />
              ) : (
                sources
              )}
            </div>
          );
        }}
      </AsyncSurface>
      {activeSource && (
        <SourceSetupDialog
          open
          onClose={() => setActiveSourceId(null)}
          entry={activeSource}
          project={sourcesQuery.data?.project ?? null}
          onCheckAgain={checkAgain}
        />
      )}
    </div>
  );
};

/**
 * One agent's Key metrics, ready to mount: the scoped agent-Overview section over `agentKpiCatalog`, its series read for
 * the agent's serving rows. The host passes the readings it already has (`OverviewSources`: facts, graph, Monitoring).
 */
export const AgentKeyMetricsSection: React.FC<{
  id: string;
  sources: OverviewSources;
  agent?: string;
  delay?: number;
}> = ({ id, sources, agent, delay }) => {
  const inRouter = useInRouterContext();
  const { mode } = useMode();
  const resolvedAgent = agent ?? sources.facts.agent;
  const targets = useMemo(() => agentTraceTargetsOf(sources.facts.rows, AGENT_KPI_READ_CAP), [sources.facts.rows]);
  const { series } = useKpiSeries(targets);
  const totals = useMemo(() => (series ? kpiTotals(series) : undefined), [series]);
  // Reuse an already-cached fleet read first (zero extra requests when navigating from Home).
  const client = useHubClient();
  const queryClient = useHubQueryClient();
  const fleetScope = useFleetMetricsScope();
  const cachedFleetDoc = queryClient.getQueryData<FleetMetricsDoc>(fleetMetricsQuery(fleetScope.query, client).queryKey);
  const cachedReadings = useMemo(() => agentReadingsOf(cachedFleetDoc), [cachedFleetDoc]);
  const cachedHasAgent = useMemo(
    () => Boolean(cachedFleetDoc?.agents.some((a) => a.agent === resolvedAgent)),
    [cachedFleetDoc, resolvedAgent],
  );
  const cachedLatencyReading = useMemo(
    () => cachedReadings.getDisplayedLatency(resolvedAgent),
    [cachedReadings, resolvedAgent],
  );
  const cachedTokensReading = useMemo(
    () => cachedReadings.get(resolvedAgent, 'tokens'),
    [cachedReadings, resolvedAgent],
  );
  const cachedRequestsReading = useMemo(
    () => cachedReadings.get(resolvedAgent, 'requests'),
    [cachedReadings, resolvedAgent],
  );
  const cachedSpendReading = useMemo(
    () => cachedReadings.get(resolvedAgent, 'spend'),
    [cachedReadings, resolvedAgent],
  );
  const agentFleetQuery = useMemo<FleetMetricsQuery>(
    () => ({ range: '7d', agent: [resolvedAgent] }),
    [resolvedAgent],
  );
  const hasServingTarget = useMemo(() => sources.facts.rows.some(isServingRow), [sources.facts.rows]);
  // Reuse cached readings for this agent first (zero extra requests when Home already has it); fetch a 1-agent
  // `/fleet/metrics` when this agent's cached readings are absent (cold load, team-filtered Home cache, or capped doc)
  // in Manager mode (defaults include Tokens/Spend), for multi-env agents, or when trace-series settled without turn p95.
  const canQueryAgentFleet = targets.length > 0 || hasServingTarget;
  const singleEnvMissingTurnP95 = hasServingTarget && totals !== undefined && (totals.now?.p95 === null || totals.now?.p95 === undefined);
  const missingCachedManagerMetrics = !cachedHasAgent || (!cachedTokensReading && !cachedSpendReading);
  const needsAgentFleetMetrics =
    canQueryAgentFleet &&
    ((mode === 'manager' && missingCachedManagerMetrics) ||
      (!cachedLatencyReading && (targets.length > 1 || singleEnvMissingTurnP95)));
  const agentFleetRead = useFleetMetrics(agentFleetQuery, { enabled: needsAgentFleetMetrics });
  const scopedReadings = useMemo(() => agentReadingsOf(agentFleetRead.data), [agentFleetRead.data]);
  const scopedLatencyReading = useMemo(
    () => scopedReadings.getDisplayedLatency(resolvedAgent),
    [scopedReadings, resolvedAgent],
  );
  const latencyReading = cachedLatencyReading ?? scopedLatencyReading;
  const tokensReading = cachedTokensReading ?? scopedReadings.get(resolvedAgent, 'tokens');
  const requestsReading = cachedRequestsReading ?? scopedReadings.get(resolvedAgent, 'requests');
  const spendReading = cachedSpendReading ?? scopedReadings.get(resolvedAgent, 'spend');
  const latencyPending = needsAgentFleetMetrics && agentFleetRead.isPending;
  // An extension's running spend arrives as a metric, as on Home (`withMetricSpend`); wait for it before saying none.
  const spendRows = useRowsWithMetricSpend(sources.facts.rows);
  const metricsPending = useHubMetricsPending();
  const signalsQuery = useSignals({ view: 'all' });
  const sourcesQuery = useBuilderSources();
  const catalog = useMemo(
    () =>
      agentKpiCatalog({
        sources,
        totals,
        latencyReading,
        tokensReading,
        requestsReading,
        spendReading,
        latencyPending,
        prefix: id,
        spendRows,
        metricsPending,
        signals: signalsQuery.isStreaming ? null : (signalsQuery.data ?? null),
        signalsPending: signalsQuery.isPending || signalsQuery.isStreaming,
        sourcesStatus: sourcesQuery.data ?? null,
        sourcesPending: sourcesQuery.isPending,
        sourcesErrored: sourcesQuery.isError,
      }),
    [sources, totals, latencyReading, tokensReading, requestsReading, spendReading, latencyPending, id, spendRows, metricsPending, signalsQuery.data, signalsQuery.isPending, signalsQuery.isStreaming, sourcesQuery.data, sourcesQuery.isPending, sourcesQuery.isError],
  );
  const defaults = useMemo(() => agentKpiDefaults(sources.facts, mode, totals), [sources.facts, mode, totals]);
  if (catalog.length === 0) return null;
  if (inRouter) {
    return <RoutedSharedKeyMetrics id={id} agent={resolvedAgent} catalog={catalog} defaults={defaults} delay={delay} />;
  }
  return <SharedKeyMetricsSection id={id} agent={resolvedAgent} catalog={catalog} defaults={defaults} delay={delay} />;
};

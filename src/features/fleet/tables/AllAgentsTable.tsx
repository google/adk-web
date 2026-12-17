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
 * Unified Home / Fleet Agents table:
 *
 * - **Builder Home** (`variant === 'builder'`): section `'Agents'`, 6 default columns `[Agent, Stage, Status, Runtime,
 *   Latency (p95), Spend]`, filtering Stage, Status & Runtime, recent-first default (`initialSort = null`).
 * - **Manager Home / Detail** (`variant === 'manager'` or `initialSortKey === 'spend'`): section `'All agents'`,
 *   7 default catalog columns `[Agent, Status, Framework, Runtime, Revision, Stage, Owner]`, plus multi-owner
 *   `ContactDialog` (`FleetDrill`). Both draw the lifecycle stage as `AccLifecycleMini`.
 * - **Editable fields** (`#<id>-edit` -> `AllAgentsColumnsDialog`): per-surface column selection persisted under
 *   `acc.agentsTable.cols.<id>` with live preview and `Reset to default`.
 * - Per-view `RowPin` (`acc.viewPins`) with 260ms FLIP `usePinGlide`, URL-synced filters/search,
 *   `<AccTableFoot>`, and zero `on-surface-variant` body cell ink.
 */
import { VizSkeletonPill } from '../../../ui/shared/dataviz/VizParts.tsx';
import React, { startTransition, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useReducedMotion } from 'framer-motion';
import { Button } from '../../../ui/foundation/Button.tsx';
import { DataTableCell, DataTableHeaderCell, DataTableRow } from '../../../ui/data-display/DataTable.tsx';
import { Tooltip } from '../../../ui/tooltip/Tooltip.tsx';
import { Icon } from '../../../styles/Icons.tsx';
import { cn } from '../../../lib/utils.ts';
import { ACC_CARD, ACC_CARD_TEXT } from '../../../ui/shared/card.ts';
import type { AgentRow } from '../../../hub/types.ts';
import { HeaderIconButton } from '../../../ui/shared/HeaderIconButton.tsx';
import { ACC_TEXT_ACTION } from '../../../ui/shared/hoverInk.ts';
import { SectionCard } from '../../../ui/shared/calm/SectionCard.tsx';
import { LifecycleMini } from '../../agent/overview/lifecycle/LifecycleMini.tsx';
import { ColumnResizeHandle } from '../../../ui/shared/table/ColumnResizeHandle.tsx';
import { SortButton } from '../../../ui/shared/table/SortButton.tsx';
import {
  ColGroup,
  tableLayout,
} from '../../../ui/shared/table/Table.tsx';
import { ProgressiveShowMoreControls } from '../../../sdk/patterns/index.ts';
import { queryTableBodyRows } from '../../../sdk/core/motion/inlineExpand.ts';
import { InlineExpandMotion } from '../../../sdk/react/InlineExpandMotion.tsx';
import { TruncatedText } from '../../../sdk/patterns/truncated-text/TruncatedText.tsx';
import { TableFoot } from '../../../ui/shared/table/TableFoot.tsx';
import { measureAccTable, useTableColumns } from '../../../ui/shared/table/useTableColumns.ts';
import {
  nextAccSort,
  sortAccRows,
  type Sort,
  type SortColumn,
} from '../../../ui/shared/table/useTableSort.ts';
import { AsyncSurface, type AsyncSource } from '../../../platform/asyncState/index.ts';
import {
  ScrollX,
  Section,
  useSectionLevel,
  type PageLoadingTable,
} from '../../../platform/shared/PageFrame.tsx';
import {
  checkConfigurableColumns,
  tableColumnConfigData,
  type TableColumnConfig,
  type TableSkeletonColumn,
} from '../../../sdk/patterns/table/Table.tsx';
import { HeaderControl, useHeaderControlSlot } from '../../../platform/shared/HeaderControl.tsx';
import { ExpandableSearch, HeaderPortal, HeaderSearch } from '../../../platform/shared/HeaderSearch.tsx';
import { toast } from '../../../sdk/patterns/toast/toastStore.ts';
import { NO_METRIC_COLUMNS, type AgentMetricColumns } from '../../../platform/metrics/agentMetricColumns.ts';
import type { ExtensionColumn } from '../../../platform/extensions/extensionColumns.ts';
import { ExtensionMark } from '../../../platform/extensions/brandMarks.tsx';
import { recordAccVisit, useViewPinList, useVisitTimes } from '../../../platform/navigation/pins.ts';
import { recentFirst } from '../../../platform/navigation/recent.ts';
import {
  ACC_ASK_PARAM,
  askChipsFor,
  askNormalizeChips,
  decodeAskChips,
  encodeAskChips,
  type AskChip,
  type AskSurface,
} from '../../../platform/ask/askChips.ts';
import { askAgentPredicate, askAgentsFromRows } from '../../../platform/ask/askFilters.ts';
import { useCloudStatus } from '../../../platform/core/state.ts';
import { useAskUrlSync } from '../../../platform/ask/useAskUrlSync.ts';
import type { FleetEvalFact } from '../../../platform/fleet/fleetModel.ts';
import { ContactDialog } from '../drill/FleetDrill.tsx';
import { ACC_REGISTER_AGENT_ICON, catalogProjectOfRow, hubAddCommandOrNull, toCliAgentName } from '../../../platform/fleet/hubAddModel.ts';
import { RegisterAgentDialog } from '../../../platform/fleet/RegisterAgentDialog.tsx';
import { RuntimeCell, runtimeLabelOfGroup } from './CatalogCells.tsx';
import { AllAgentsColumnsDialog, type AllAgentsColumnOption } from './AllAgentsColumnsDialog.tsx';
import {
  ALL_AGENTS_COLUMN_KEYS,
  extensionColumnKey,
  isBuiltinAllAgentsFieldKey,
  readStoredAllAgentsColumns,
  useAllAgentsColumnList,
  type AllAgentsFieldKey,
  type BuiltinAllAgentsFieldKey,
} from './allAgentsColumnsStore.ts';
import { useColumnPick } from './useColumnPick.ts';
import { useAgentLifecycles, useLocalEvalFailing } from './useAgentEvalFacts.ts';
import { EvalScoreCell } from './EvalScoreCell.tsx';
import { useAgentLatency } from './useAgentLatency.ts';
import { LiveInCell, catalogLiveOf } from './LiveInCell.tsx';
import {
  ALL_AGENTS_PAGE,
  agentGroupsOf,
  groupKey,
  lifecycleRankOf,
  passRateOf,
  unlistedLast,
  withEvalVerdicts,
  withLifecycles,
  type AgentGroup,
} from '../../../platform/fleet/allAgentsModel.ts';
import { FleetFilterHead, type FleetFilterGroup } from './FleetHeaderFilter.tsx';
import { FleetHoverProvider } from './FleetHoverCard.tsx';
import { FleetPinViewContext, pinsFirst, usePinGlide, type FleetPinView } from '../../../platform/navigation/fleetPinView.ts';
import { expandStatusSelection, statusKeyOf, statusRankOf, statusWordOf, withStatusWords } from './statusCauses.ts';
import {
  HubMetricCell,
  NO_AGENT_FACET_FILTERS,
  OwnerCell,
  clearAgentFacetFilters,
  contactOwnersOf,
  facetAgentFiltersOf,
  facetCountsFor,
  filterAgentFacetGroups,
  latencyTextOf,
  modelOf,
  ownerSummaryOf,
  withFacetAgentFilters,
  withoutViewEnv,
  type AgentFacetFilters,
} from './fleetTableParts.tsx';
import { useViewOwnsEnvParam } from '../../../platform/views/viewEnvironment.ts';
import { useSectionEdit } from '../../../platform/views/sectionDelete.tsx';
import { useSectionRowCount } from '../home/sectionRowCount.ts';
import { createStoredState } from '../../../platform/storage/index.ts';
import { formatReadoutValue, useAgentReadings } from '../../../platform/metrics/readout/index.ts';
import { FleetAgentCell } from '../../../platform/navigation/RowPin.tsx';
import { useSignals } from '../../../platform/signals/index.ts';
import type { SignalRecord } from '../../../hub/types.ts';
import { StatusCell } from './StatusCell.tsx';
import { ACC_BM_CLOUD_MONITORING_7D, ACC_BM_LOCAL_SESSIONS_7D } from '../../../copy/builderMetrics.ts';
import {
  ACC_AGENTS_COLS_EDIT,
  ACC_DISCOVERED_BANNER_ACTION,
  ACC_DISCOVERED_BANNER_DISMISS,
  accDiscoveredBannerText,
  accEditSection,
  ACC_AGENT_STAT_P95,
  ACC_KM_LATENCY,
  ACC_KM_REQUEST_LATENCY,
  ACC_FLEET_CLEAR_LABEL,
  ACC_FLEET_MAP_CONTACT_OWNERS,
  ACC_NAV_SEARCH,
  ACC_HV2_COL_AGENT,
  ACC_HV2_COL_PASS,
  ACC_HV2_COL_SPEND,
  ACC_HV2_COL_SPEND_HINT,
  ACC_HV2_COL_STATUS,
  ACC_HV2_COPIED,
  ACC_HV2_EMPTY_BODY,
  ACC_HV2_EMPTY_COMMAND,
  ACC_HV2_EMPTY_TITLE,
  ACC_METRIC_TO_DATE,
  ACC_MGR_COL_RUNTIME,
  ACC_FLEET_FILTER_REGION,
  ACC_COL_REVISION,
  ACC_O24_LIST_COL_LIFECYCLE,
  ACC_O24_LIST_COL_OWNER,
  ACC_O24_LIST_SHOW_MORE,
  ACC_CARD_STACK_SHOW_LESS,
  ACC_O28T_COL_LATENCY_HINT,
  ACC_O28X_EMPTY,
  ACC_O28X_LAST_WEEK,
  ACC_REGISTER_ROW_ACTION,
  ACC_SCALE_DETAIL_MODEL,
  ADK_DATA_UNMEASURED,
  ADK_HOME_LOADING,
  REGISTER_BUTTON,
  accAgentsTableTitle,
  accHv2RowLabel,
  accRegisterCommandCopied,
  accRegisterRowAria,
} from '../../../copy.ts';

const NO_EVALS: Readonly<Record<string, FleetEvalFact | undefined>> = {};
const NO_EXTENSION_COLUMNS: readonly ExtensionColumn[] = [];
/** A Region pick in the Runtime column's filter, told apart from a runtime pick. */
const REGION_PICK = 'region:';
const discoveredBannerDismissedStore = createStoredState<readonly string[]>({
  key: 'acc.discoveredBanner.dismissed',
  defaultValue: [],
  storage: 'session',
  validate: (value): value is readonly string[] =>
    Array.isArray(value) && value.every((entry) => typeof entry === 'string'),
});
const domId = (agent: string) => agent.replace(/[^a-zA-Z0-9_-]/g, '_');

const RegisterRowAction: React.FC<{ tableId: string; agent: string; command: string }> = ({ tableId, agent, command }) => {
  const [copied, setCopied] = useState(false);
  const copiedLabel = accRegisterCommandCopied(agent, toCliAgentName(agent));
  const copy = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    void navigator.clipboard?.writeText(command);
    setCopied(true);
    toast.show(copiedLabel);
  };
  return (
    <Button
      id={`${tableId}-register-row-${domId(agent)}`}
      type="button"
      variant="on-surface"
      size="ui-small"
      icon={<Icon size={20} aria-hidden>{copied ? 'check' : ACC_REGISTER_AGENT_ICON}</Icon>}
      aria-label={copied ? copiedLabel : accRegisterRowAria(agent)}
      data-register-row-action={agent}
      onClick={copy}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') e.stopPropagation();
      }}
    >
      {copied ? ACC_HV2_COPIED : ACC_REGISTER_ROW_ACTION}
    </Button>
  );
};

/**
 * Short of room, names and words narrow (the widest first) before the table scrolls sideways, so a field picked in Edit
 * columns lands in view. Agent keeps 112px of name beside its 32px pin; Status keeps its glyph
 * and the short states (Healthy, Local only), its hover card holding every cause in full. At 1512px, Builder's 6
 * columns plus 3 picks fit with no sideways scroll.
 */
const AGENTS_TABLE_FIT = { squeeze: true } as const;
const AGENT_COL_FLOOR = 144;
const STATUS_COL_FLOOR = 120;

/** Each built-in field column as the header draws it before any reading: its label and alignment. */
const FIELD_SKELETON: Readonly<Record<BuiltinAllAgentsFieldKey, TableSkeletonColumn>> = {
  lifecycle: { key: 'lifecycle', label: ACC_O24_LIST_COL_LIFECYCLE, width: 72 },
  status: { key: 'status', label: ACC_HV2_COL_STATUS, floor: STATUS_COL_FLOOR, width: 72 },
  runtime: { key: 'runtime', label: ACC_MGR_COL_RUNTIME, width: 104 },
  latency: { key: 'latency', label: ACC_KM_LATENCY, numeric: true, width: 48 },
  spend: { key: 'spend', label: ACC_HV2_COL_SPEND, numeric: true, width: 48 },
  'pass-rate': { key: 'pass-rate', label: ACC_HV2_COL_PASS, numeric: true, width: 40 },
  revision: { key: 'revision', label: ACC_COL_REVISION, width: 96 },
  model: { key: 'model', label: ACC_SCALE_DETAIL_MODEL, width: 112 },
  owner: { key: 'owner', label: ACC_O24_LIST_COL_OWNER, width: 96 },
};

/**
 * The agents table while the agents load, for a host that draws the loading state itself (Builder Home, a stage's All
 * agents view): its title and the columns it opens with, the Agent column and then the person's
 * picked fields (else the mode's), under the labels the loaded table draws.
 */
export function useAgentsTableSkeleton(id: string, mode: 'builder' | 'manager', title?: string): PageLoadingTable {
  const { shown } = useAllAgentsColumnList(id, mode);
  return {
    title: title ?? accAgentsTableTitle(mode === 'builder'),
    columns: [
      { key: 'agent', label: ACC_HV2_COL_AGENT, shrink: true, floor: AGENT_COL_FLOOR, width: 144 },
      ...shown.flatMap((k) => (isBuiltinAllAgentsFieldKey(k) ? [FIELD_SKELETON[k]] : [])),
    ],
  };
}

export interface AllAgentsTableProps {
  id?: string;
  byAgent: ReadonlyMap<string, readonly AgentRow[]>;
  evals?: Readonly<Record<string, FleetEvalFact | undefined>>;
  /** The eval read is out: Pass rate shows a placeholder, not Unmeasured. */
  evalsPending?: boolean;
  /** The backing agents read is still pending: render table loading rather than an empty state. */
  isPending?: boolean;
  metricColumns?: AgentMetricColumns;
  /**
   * Optional columns contributed by installed extensions (`extension-bindings/v1` `column`, `useExtensionColumns`).
   * Hidden by default and exposed in the table's Configure Columns dialog.
   */
  extensionColumns?: readonly ExtensionColumn[];
  onOpen: (agent: string, repo?: string) => void;
  end?: React.ReactNode;
  initialSortKey?: 'spend' | null;
  variant?: 'builder' | 'manager';
  delay?: number;
  /** Portals search to the enclosing header/group row instead of drawing an inline toolbar search. */
  pageSearch?: boolean;
  /** Renders the section heading as sr-only (under an enclosing group or detail page heading). */
  titleHidden?: boolean;
  /** A small last row that opens how to add an agent (Manager Home). */
  addRow?: { label: string; onClick: () => void };
  /** Offers the icon-only Register agent (`agents-cli hub add`) action in the header. */
  allowRegister?: boolean;
  /** Offers the inline-expanding Search icon (`ExpandableSearch`) in the header. */
  allowSearch?: boolean;
  /**
   * The section's add action at the end of the header's run, in its top-end corner: icon-only `add_2` by default (an
   * extension's Agents tab: "Enable on more agents"), or a labeled accent button when `labeled: true` (an extension's
   * primary "New agent" action). The host leaves it out while the table is empty, where its empty state holds the
   * action.
   */
  addAction?: { id: string; label: string; onClick: () => void; labeled?: boolean; disabled?: boolean };
  /** The section's name (its heading and the table's name); by default "Agents" (Builder) or "All agents" (Manager). */
  title?: string;
  /**
   * Reports the current matching row count (after active column filters and search) to an enclosing section header.
   * Called with `null` on unmount.
   */
  onRowCountChange?: (count: number | null) => void;
  /**
   * The rows that show at first, and how many each Show more press adds (C3, R7a-c: a view's Agents passes 10; detail,
   * stage and extension pages keep `ALL_AGENTS_PAGE`). A filter, sort or search change goes back to this count.
   */
  initialPageSize?: number;
}

interface AllAgentsColumn extends SortColumn<AgentGroup> {
  label: React.ReactNode;
  name: string;
  hint?: string;
  numeric?: boolean;
  shrink?: boolean;
  floor?: number;
  filterGroups?: readonly FleetFilterGroup[];
  filterSelected?: readonly string[];
  onFilterToggle?: (value: string) => void;
  onFilterClear?: () => void;
  cell: (g: AgentGroup, rowFocused?: boolean) => React.ReactNode;
  cellData?: (g: AgentGroup) => Record<string, string | undefined>;
}

/**
 * An extension's column (`extension-bindings/v1` `column`): a bound agent's brand marks, then its label, in on-surface
 * Body M like every cell; the marks are the brands' own images, read out by name. Sorted by its words.
 */
function extensionColumnOf(column: ExtensionColumn): AllAgentsColumn {
  const wordsOf = (g: AgentGroup): string | null => {
    const b = column.cells.get(g.agent);
    if (!b) return null;
    const itemWords = (b.items ?? []).map((item) => item.label);
    return [...itemWords, b.label].filter(Boolean).join(', ') || null;
  };
  return {
    key: extensionColumnKey(column.extension),
    label: column.title,
    name: column.title,
    shrink: true,
    value: wordsOf,
    cell: (g) => {
      const b = column.cells.get(g.agent);
      if (!b) return null;
      return (
        <span className="inline-flex min-w-0 items-center gap-1" data-ext-column={column.extension}>
          {(b.items ?? []).map((item, idx) =>
            item.icon ? <ExtensionMark key={item.id ?? `${item.label}-${idx}`} icon={item.icon} size={16} /> : null,
          )}
          {b.label ? <TruncatedText text={b.label} focusable={false} /> : null}
          <span className="sr-only">{wordsOf(g)}</span>
        </span>
      );
    },
  };
}

function decodeUrlSort(
  raw: string | null,
  columns: readonly AllAgentsColumn[],
  fallback: Sort | null,
): Sort | null {
  if (!raw) return fallback;
  const reversed = raw.endsWith('-reverse');
  const rawKey = reversed ? raw.slice(0, -'-reverse'.length) : raw;
  const key = rawKey === 'name' ? 'agent' : rawKey;
  const col = columns.find((c) => c.key === key && c.value);
  if (!col) return fallback;
  const naturalDesc = Boolean(col.descendingFirst);
  return { key, descending: reversed ? !naturalDesc : naturalDesc };
}

function encodeUrlSort(
  sort: Sort | null,
  columns: readonly AllAgentsColumn[],
  fallback: Sort | null,
): string {
  if (!sort) return '';
  if (fallback && sort.key === fallback.key && sort.descending === fallback.descending) return '';
  const col = columns.find((c) => c.key === sort.key);
  const naturalDesc = Boolean(col?.descendingFirst);
  const urlKey = sort.key === 'agent' ? 'name' : sort.key;
  return sort.descending !== naturalDesc ? `${urlKey}-reverse` : urlKey;
}

function useDebouncedFind(urlFind: string, setParams: ReturnType<typeof useSearchParams>[1]) {
  const [findDraft, setFindDraft] = useState(urlFind);
  const lastUrlFindRef = useRef(urlFind);
  const findSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (urlFind !== lastUrlFindRef.current) {
      lastUrlFindRef.current = urlFind;
      setFindDraft(urlFind);
    }
  }, [urlFind]);
  useEffect(
    () => () => {
      if (findSyncTimerRef.current !== null) clearTimeout(findSyncTimerRef.current);
    },
    [],
  );
  const deferredFind = useDeferredValue(findDraft);
  const syncFind = useCallback((next: string) => {
    if (findSyncTimerRef.current !== null) {
      clearTimeout(findSyncTimerRef.current);
      findSyncTimerRef.current = null;
    }
    lastUrlFindRef.current = next;
    setFindDraft(next);
  }, []);
  const onFindChange = useCallback(
    (next: string) => {
      setFindDraft(next);
      if (findSyncTimerRef.current !== null) {
        clearTimeout(findSyncTimerRef.current);
        findSyncTimerRef.current = null;
      }
      const commit = () => {
        lastUrlFindRef.current = next;
        startTransition(() => {
          setParams((prev) => withFacetAgentFilters(prev, { find: next }), { replace: true });
        });
      };
      if (!next) commit();
      else findSyncTimerRef.current = setTimeout(commit, 120);
    },
    [setParams],
  );
  return { findDraft, deferredFind, syncFind, onFindChange };
}

export const AllAgentsTable: React.FC<AllAgentsTableProps> = ({
  id: givenId,
  byAgent,
  evals = NO_EVALS,
  evalsPending = false,
  isPending = false,
  metricColumns = NO_METRIC_COLUMNS,
  extensionColumns = NO_EXTENSION_COLUMNS,
  onOpen,
  end,
  initialSortKey = null,
  variant,
  delay,
  pageSearch = false,
  titleHidden = false,
  addRow,
  allowRegister = true,
  allowSearch = true,
  addAction,
  title,
  onRowCountChange,
  initialPageSize = ALL_AGENTS_PAGE,
}) => {
  const mode = variant ?? (initialSortKey === 'spend' ? 'manager' : 'builder');
  const id = givenId ?? (mode === 'manager' ? 'acc-fleet-all' : 'acc-home-all');
  const tableId = `${id}-table`;
  const sectionTitle = title ?? accAgentsTableTitle(mode === 'builder');
  // Inside a view's section its columns dialog is the section's Edit dialog: Edit names the section.
  const editSection = useSectionEdit({ claim: false });
  const sectionLevel = useSectionLevel();
  const HiddenHeading = sectionLevel === 3 ? 'h3' : 'h2';

  const reduce = useReducedMotion();
  const [params, setParams] = useSearchParams();
  // Inside a view the address's `?env=` is the view's environment (it already narrows `byAgent`): never one of this
  // table's filters, so it neither counts as one nor leaves with Clear.
  const viewOwnsEnv = useViewOwnsEnvParam();
  const urlFilters = useMemo(() => {
    const own = facetAgentFiltersOf(params);
    return viewOwnsEnv ? withoutViewEnv(own) : own;
  }, [params, viewOwnsEnv]);
  const { findDraft, deferredFind, syncFind, onFindChange } = useDebouncedFind(urlFilters.find, setParams);
  const filters = useMemo(
    () => (urlFilters.find === deferredFind ? urlFilters : { ...urlFilters, find: deferredFind }),
    [urlFilters, deferredFind],
  );
  const askSurface: AskSurface = mode === 'builder' ? 'agents' : 'fleet';
  const [askChips, setAskChips] = useState<AskChip[]>(() =>
    askNormalizeChips(askChipsFor(askSurface, decodeAskChips(params.get(ACC_ASK_PARAM)))),
  );
  useAskUrlSync(askSurface, askChips, setAskChips);

  // Every Stage cell, its sort and its filter read the Overview's own model,
  // and a local agent's failing eval is its status.
  const lifecycles = useAgentLifecycles(byAgent);
  const evalFailing = useLocalEvalFailing(byAgent);
  const attentionSignals = useSignals({ view: 'attention' }).data?.signals;
  const signalsByAgent = useMemo(() => {
    const map = new Map<string, SignalRecord[]>();
    for (const s of attentionSignals ?? []) {
      const list = map.get(s.agent) ?? [];
      list.push(s);
      map.set(s.agent, list);
    }
    return map;
  }, [attentionSignals]);
  // The Status cell's words go on each row once, so the column, its filter, sort, search and row name agree.
  // Every agents table shows all agents by default, unregistered included.
  const groups = useMemo(
    () => withStatusWords(withEvalVerdicts(withLifecycles(agentGroupsOf(byAgent), lifecycles), evalFailing), evals, signalsByAgent),
    [byAgent, lifecycles, evalFailing, evals, signalsByAgent],
  );
  const pinned = useViewPinList(id);
  const visitAt = useVisitTimes();

  // Latency (p95) and per-agent Spend both read from the surface's one hub fleet read (`fleet-metrics/v1`).
  const cachedLatency = useAgentLatency(groups);
  const { readings: hubReadings } = useAgentReadings({ enabled: groups.length > 0 });

  const medianLatencyText = useMemo(() => {
    const values = Array.from(cachedLatency.values())
      .map((f) => f.p95Ms)
      .filter((n) => Number.isFinite(n))
      .sort((a, b) => a - b);
    if (!values.length) return undefined;
    return latencyTextOf(values[Math.floor(values.length / 2)]);
  }, [cachedLatency]);

  const updateFilters = useCallback(
    (patch: Partial<AgentFacetFilters>) => {
      if (patch.find !== undefined) syncFind(patch.find);
      setParams((prev) => withFacetAgentFilters(prev, patch), { replace: true });
    },
    [setParams, syncFind],
  );

  const resetFilters = useCallback(() => {
    syncFind(NO_AGENT_FACET_FILTERS.find);
    setParams((prev) => withFacetAgentFilters(prev, clearAgentFacetFilters(viewOwnsEnv)), { replace: true });
  }, [setParams, syncFind, viewOwnsEnv]);

  // An older link (`?status=failing`) checks the words it stands for.
  const statusSelected = useMemo(() => expandStatusSelection(filters.status, groups), [filters.status, groups]);
  const toggleFacet = useCallback(
    (facet: 'status' | 'lifecycle' | 'runtime' | 'owner' | 'model' | 'region', value: string) => {
      const current = facet === 'status' ? statusSelected : filters[facet];
      const next = current.includes(value) ? current.filter((x) => x !== value) : [...current, value];
      updateFilters({ [facet]: next });
    },
    [filters, statusSelected, updateFilters],
  );

  const statusFacet = useMemo(() => facetCountsFor(groups, filters, 'status'), [groups, filters]);
  const lifecycleFacet = useMemo(() => facetCountsFor(groups, filters, 'lifecycle'), [groups, filters]);
  const runtimeFacet = useMemo(() => facetCountsFor(groups, filters, 'runtime'), [groups, filters]);
  const ownerFacet = useMemo(() => facetCountsFor(groups, filters, 'owner'), [groups, filters]);
  const modelFacet = useMemo(() => facetCountsFor(groups, filters, 'model'), [groups, filters]);
  const regionFacet = useMemo(() => facetCountsFor(groups, filters, 'region'), [groups, filters]);

  const availableExtensionColumns = useMemo(
    () => extensionColumns.filter((col) => [...col.cells.keys()].some((a) => byAgent.has(a))),
    [extensionColumns, byAgent],
  );
  const availableExtensionKeys = useMemo(
    () => availableExtensionColumns.map((col) => extensionColumnKey(col.extension)),
    [availableExtensionColumns],
  );

  const {
    shown: shownFieldKeys,
    defaults: defaultFieldKeys,
    change: changeFieldKeys,
  } = useAllAgentsColumnList(id, mode, availableExtensionKeys);
  const [previewFieldKeys, setPreviewFieldKeys] = useState<readonly AllAgentsFieldKey[] | null>(null);
  const baseFieldKeys = previewFieldKeys ?? shownFieldKeys;
  const activeFieldKeys = useMemo(
    (): readonly AllAgentsFieldKey[] => (filters.model.length > 0 && !baseFieldKeys.includes('model') ? [...baseFieldKeys, 'model'] : baseFieldKeys),
    [baseFieldKeys, filters.model.length],
  );

  const { agentCol, catalogByKey, columnCatalogOptions } = useMemo(() => {
    const agent: AllAgentsColumn = {
      key: 'agent',
      label: ACC_HV2_COL_AGENT,
      name: ACC_HV2_COL_AGENT,
      shrink: true,
      floor: AGENT_COL_FLOOR,
      value: (g) => g.displayName ?? g.agent,
      cell: (g, rowFocused) => <FleetAgentCell id={g.agent} name={g.displayName ?? g.agent} open={rowFocused} />,
    };

    const lifecycleCol: AllAgentsColumn = {
      key: 'lifecycle',
      label: ACC_O24_LIST_COL_LIFECYCLE,
      name: ACC_O24_LIST_COL_LIFECYCLE,
      value: lifecycleRankOf,
      descendingFirst: true,
      filterGroups: [
        {
          id: 'lifecycle',
          options: lifecycleFacet.options.map((s) => ({
            value: s,
            label: s,
            count: lifecycleFacet.counts.get(s) ?? 0,
          })),
        },
      ],
      filterSelected: filters.lifecycle,
      onFilterToggle: (v) => toggleFacet('lifecycle', v),
      onFilterClear: () => updateFilters({ lifecycle: [] }),
      cell: (g) => <LifecycleMini app={g.agent} lifecycle={g.lifecycle} />,
    };

    const statusCol: AllAgentsColumn = {
      key: 'status',
      label: ACC_HV2_COL_STATUS,
      name: ACC_HV2_COL_STATUS,
      shrink: true,
      floor: STATUS_COL_FLOOR,
      value: (g) => statusRankOf(g),
      filterGroups: [
        {
          id: 'status',
          options: statusFacet.options.map((s) => ({
            value: s,
            label: statusFacet.labels?.get(s) ?? s,
            count: statusFacet.counts.get(s) ?? 0,
          })),
        },
      ],
      filterSelected: statusSelected,
      onFilterToggle: (v) => toggleFacet('status', v),
      onFilterClear: () => updateFilters({ status: [] }),
      cell: (g) => <StatusCell group={g} evalFact={evals[g.agent]} signals={signalsByAgent.get(g.agent)} />,
      cellData: (g) => ({ 'data-status': g.status, 'data-status-key': statusKeyOf(g) }),
    };

    const runtimeCol: AllAgentsColumn = {
      key: 'runtime',
      label: ACC_MGR_COL_RUNTIME,
      name: ACC_MGR_COL_RUNTIME,
      shrink: true,
      value: (g) => runtimeLabelOfGroup(g),
      // Where it runs: the runtime, and (when the rows name one) the region (Home reads every region).
      filterGroups: [
        {
          id: 'runtime',
          ...(regionFacet.options.length ? { label: ACC_MGR_COL_RUNTIME } : {}),
          options: runtimeFacet.options.map((r) => ({
            value: r,
            label: r,
            count: runtimeFacet.counts.get(r) ?? 0,
          })),
        },
        ...(regionFacet.options.length
          ? [
              {
                id: 'region',
                label: ACC_FLEET_FILTER_REGION,
                options: regionFacet.options.map((r) => ({
                  value: `${REGION_PICK}${r}`,
                  label: r,
                  count: regionFacet.counts.get(r) ?? 0,
                })),
              },
            ]
          : []),
      ],
      filterSelected: [...filters.runtime, ...filters.region.map((r) => `${REGION_PICK}${r}`)],
      onFilterToggle: (v) => (v.startsWith(REGION_PICK) ? toggleFacet('region', v.slice(REGION_PICK.length)) : toggleFacet('runtime', v)),
      onFilterClear: () => updateFilters({ runtime: [], region: [] }),
      cell: (g) => <RuntimeCell group={g} />,
    };

    const latencyCol: AllAgentsColumn = {
      key: 'latency',
      label: ACC_KM_LATENCY,
      name: ACC_KM_LATENCY,
      hint: ACC_O28T_COL_LATENCY_HINT,
      numeric: true,
      descendingFirst: true,
      value: (g) => cachedLatency.get(g.agent)?.p95Ms ?? null,
      cell: (g) => {
        const fact = cachedLatency.get(g.agent);
        return (
          <HubMetricCell
            hoverKey={`latency-${g.agent}`}
            metric="latency"
            text={latencyTextOf(fact?.p95Ms)}
            title={fact?.isRequestLatency ? ACC_KM_REQUEST_LATENCY : ACC_AGENT_STAT_P95}
            period={fact?.isLocal ? ACC_BM_LOCAL_SESSIONS_7D : fact?.isRequestLatency ? ACC_BM_CLOUD_MONITORING_7D : undefined}
            deltaRatio={fact?.deltaRatio}
            medianText={medianLatencyText}
          />
        );
      },
    };

    const extSpendCol = metricColumns.columns.find((c) => c.unit === 'usd');
    const spendTitle = extSpendCol?.title ?? ACC_HV2_COL_SPEND;
    const spendCol: AllAgentsColumn = {
      key: 'spend',
      label: spendTitle,
      name: spendTitle,
      hint: extSpendCol ? undefined : ACC_HV2_COL_SPEND_HINT,
      numeric: true,
      descendingFirst: true,
      value: (g) => metricColumns.value(g.agent, 'usd') ?? hubReadings.get(g.agent, 'spend')?.value ?? g.spendValue,
      cell: (g) => {
        const m = metricColumns.cell(g.agent, 'usd');
        const hubSpend = m ? null : hubReadings.get(g.agent, 'spend');
        if (!m && !hubSpend && g.spend == null && metricColumns.pending) return <VizSkeletonPill />;
        const text =
          m?.text ??
          (hubSpend ? formatReadoutValue(hubSpend.value, 'usd') : null) ??
          g.spend ??
          ADK_DATA_UNMEASURED;
        // A running total shows its figure alone, like every other row; its hover card names the period.
        return (
          <HubMetricCell
            hoverKey={`cost-${g.agent}`}
            metric="cost"
            text={text}
            title={ACC_HV2_COL_SPEND}
            period={
              m?.toDate
                ? ACC_METRIC_TO_DATE
                : hubSpend
                  ? hubSpend.basis.source === 'local' || hubSpend.env === 'local'
                    ? ACC_BM_LOCAL_SESSIONS_7D
                    : ACC_O28X_LAST_WEEK
                  : undefined
            }
            deltaRatio={hubSpend?.deltaRatio}
            modelName={modelOf(g.rows)}
          />
        );
      },
    };

    const passRateCol: AllAgentsColumn = {
      key: 'pass-rate',
      label: ACC_HV2_COL_PASS,
      name: ACC_HV2_COL_PASS,
      numeric: true,
      descendingFirst: true,
      value: (g) => passRateOf(g, evals),
      cell: (g) => {
        const rate = passRateOf(g, evals);
        if (rate === null && evalsPending) return <VizSkeletonPill />;
        // The score, when its run ran, and a link to that run; a dash when the agent has no scored run.
        return rate !== null ? (
          <EvalScoreCell id={`${tableId}-pass-${domId(g.agent)}`} app={g.agent} fact={evals[g.agent]} />
        ) : (
          <span>{ADK_DATA_UNMEASURED}</span>
        );
      },
    };

    const revisionCol: AllAgentsColumn = {
      key: 'revision',
      label: ACC_COL_REVISION,
      name: ACC_COL_REVISION,
      shrink: true,
      value: (g) => {
        const rev = catalogLiveOf(g).revision;
        return rev ? `${rev.envShort} ${rev.version}` : null;
      },
      cell: (g) => <LiveInCell group={g} />,
    };

    const modelCol: AllAgentsColumn = {
      key: 'model',
      label: ACC_SCALE_DETAIL_MODEL,
      name: ACC_SCALE_DETAIL_MODEL,
      shrink: true,
      value: (g) => modelOf(g.rows) ?? null,
      filterGroups: [
        {
          id: 'model',
          options: modelFacet.options.map((m) => ({
            value: m,
            label: m,
            count: modelFacet.counts.get(m) ?? 0,
          })),
        },
      ],
      filterSelected: filters.model,
      onFilterToggle: (v) => toggleFacet('model', v),
      onFilterClear: () => updateFilters({ model: [] }),
      cell: (g) => <TruncatedText text={modelOf(g.rows) ?? ADK_DATA_UNMEASURED} focusable={false} />,
    };

    const ownerCol: AllAgentsColumn = {
      key: 'owner',
      label: ACC_O24_LIST_COL_OWNER,
      name: ACC_O24_LIST_COL_OWNER,
      shrink: true,
      value: (g) => ownerSummaryOf(g)?.display,
      filterGroups: [
        {
          id: 'owner',
          options: ownerFacet.options.map((o) => ({
            value: o,
            label: o,
            count: ownerFacet.counts.get(o) ?? 0,
          })),
        },
      ],
      filterSelected: filters.owner,
      onFilterToggle: (v) => toggleFacet('owner', v),
      onFilterClear: () => updateFilters({ owner: [] }),
      cell: (g) => <OwnerCell group={g} />,
    };

    const byKey = new Map<AllAgentsFieldKey, AllAgentsColumn>([
      ['lifecycle', lifecycleCol],
      ['status', statusCol],
      ['runtime', runtimeCol],
      ['latency', latencyCol],
      ['spend', spendCol],
      ['pass-rate', passRateCol],
      ['revision', revisionCol],
      ['model', modelCol],
      ['owner', ownerCol],
    ]);

    const options: AllAgentsColumnOption[] = ALL_AGENTS_COLUMN_KEYS.map((key) => ({
      key,
      label: byKey.get(key)!.name,
    }));

    // Every extension-contributed column (such as Channels) joins the Configure Columns catalog and stays off by
    // default until the person selects it.
    for (const ext of availableExtensionColumns) {
      const key = extensionColumnKey(ext.extension);
      if (byKey.has(key)) continue;
      byKey.set(key, extensionColumnOf(ext));
      options.push({ key, label: ext.title });
    }

    return { agentCol: agent, catalogByKey: byKey, columnCatalogOptions: options };
  }, [
    tableId,
    statusFacet,
    lifecycleFacet,
    runtimeFacet,
    regionFacet,
    ownerFacet,
    modelFacet,
    statusSelected,
    filters.lifecycle,
    filters.runtime,
    filters.region,
    filters.owner,
    filters.model,
    toggleFacet,
    updateFilters,
    evals,
    evalsPending,
    signalsByAgent,
    metricColumns,
    cachedLatency,
    hubReadings,
    medianLatencyText,
    availableExtensionColumns,
  ]);

  const baseColumns = useMemo<AllAgentsColumn[]>(
    () => [
      agentCol,
      ...activeFieldKeys.flatMap((key) => {
        const col = catalogByKey.get(key);
        return col ? [col] : [];
      }),
    ],
    [agentCol, activeFieldKeys, catalogByKey],
  );

  const initialSort = useMemo<Sort | null>(
    () => (initialSortKey === 'spend' && baseColumns.some((c) => c.key === 'spend') ? { key: 'spend', descending: true } : null),
    [initialSortKey, baseColumns],
  );
  const sort = useMemo(
    () => decodeUrlSort(params.get('sort'), baseColumns, initialSort),
    [params, baseColumns, initialSort],
  );

  const pressSort = useCallback(
    (key: string) => {
      const col = baseColumns.find((c) => c.key === key && c.value);
      if (!col) return;
      const next = nextAccSort(sort, key, Boolean(col.descendingFirst), initialSort);
      const encoded = encodeUrlSort(next, baseColumns, initialSort);
      setParams(
        (prev) => {
          const p = new URLSearchParams(prev);
          if (encoded) p.set('sort', encoded);
          else p.delete('sort');
          return p;
        },
        { replace: true },
      );
    },
    [baseColumns, sort, initialSort, setParams],
  );

  const email = useCloudStatus().data?.account ?? undefined;
  const askAgentByName = useMemo(
    () => new Map(askAgentsFromRows(groups.flatMap((g) => g.rows), email).agents.map((a) => [a.name, a])),
    [groups, email],
  );

  const filtered = useMemo(() => {
    const base = filterAgentFacetGroups(groups, filters);
    if (askChips.length === 0) return base;
    const pred = askAgentPredicate(askChips);
    return base.filter((g) => {
      const a = askAgentByName.get(g.agent);
      return a ? pred(a) : false;
    });
  }, [groups, filters, askChips, askAgentByName]);

  // A host's own report wins; inside a section frame with a total (a view's Agents) the frame's title takes the count.
  const sectionRowCount = useSectionRowCount();
  const reportRowCount = onRowCountChange ?? sectionRowCount;
  useEffect(() => {
    reportRowCount?.(filtered.length);
  }, [reportRowCount, filtered.length]);
  useEffect(() => () => reportRowCount?.(null), [reportRowCount]);

  const ordered = useMemo(() => {
    const base = sort
      ? sortAccRows(filtered, baseColumns, sort)
      : recentFirst(filtered, visitAt, (g) => evals[g.agent]?.latest?.at ?? 0);
    return unlistedLast(pinsFirst(base, pinned, (g) => g.agent));
  }, [filtered, sort, baseColumns, visitAt, evals, pinned]);

  // Show more (C3, R7a-c; the product's pattern, `AgentPickPage`, `HomeFactTable`): `initialPageSize` rows at first,
  // each press adds as many, and any filter, search or sort change (the key) goes back to the first count. A pin is
  // not in the key: it moves a row into the first rows and keeps the list as long as it was.
  const resetKey = `${filters.find}\u0000${filters.status.join(',')}\u0000${filters.stage.join(',')}\u0000${filters.lifecycle.join(',')}\u0000${filters.owner.join(',')}\u0000${filters.runtime.join(',')}\u0000${filters.region.join(',')}\u0000${filters.env.join(',')}\u0000${filters.model.join(',')}\u0000${filters.project.join(',')}\u0000${encodeAskChips(askChips)}\u0000${sort?.key ?? 'recent'}\u0000${sort?.descending ? '1' : '0'}`;
  const [more, setMore] = useState<{ key: string; pages: number }>({ key: resetKey, pages: 1 });
  // A change of key starts over at the first count and forgets the old one, so coming back to an earlier key (a search
  // typed and cleared) shows the first rows too, not the count that key had before (React's reset-on-change pattern).
  if (more.key !== resetKey) setMore({ key: resetKey, pages: 1 });
  const shown = (more.key === resetKey ? more.pages : 1) * initialPageSize;
  const drawn = useMemo(() => ordered.slice(0, shown), [ordered, shown]);
  const hasMore = ordered.length > shown;
  const canCollapse = shown > initialPageSize;
  // The press that shows the last rows takes Show more away: focus moves to the first row it added, not to the page.
  const focusRowAt = useRef<number | null>(null);
  const focusMoreAfterCollapse = useRef(false);
  const showMore = () => {
    if (shown + initialPageSize >= ordered.length) focusRowAt.current = shown;
    setMore({ key: resetKey, pages: shown / initialPageSize + 1 });
  };
  const showLess = () => {
    focusMoreAfterCollapse.current = true;
    setMore({ key: resetKey, pages: 1 });
  };

  const [focusedAgent, setFocusedAgent] = useState<string | null>(null);

  // Append the inline Register column only when a registrable unregistered row is visible in the drawn rows so pages
  // of registered agents do not carry an empty trailing column.
  const hasVisibleRegistrableUnlisted = useMemo(
    () => drawn.some((g) => g.status === 'unlisted' && g.rows[0] && hubAddCommandOrNull(g.rows[0]) !== null),
    [drawn],
  );
  const columns = useMemo<AllAgentsColumn[]>(
    () =>
      hasVisibleRegistrableUnlisted
        ? [
            ...baseColumns,
            {
              key: 'register',
              label: '',
              name: ACC_REGISTER_ROW_ACTION,
              numeric: true,
              cell: (g) => {
                const cmd = g.status === 'unlisted' && g.rows[0] ? hubAddCommandOrNull(g.rows[0]) : null;
                return cmd ? <RegisterRowAction tableId={id} agent={g.agent} command={cmd} /> : null;
              },
            },
          ]
        : baseColumns,
    [baseColumns, hasVisibleRegistrableUnlisted, id],
  );

  const columnConfig = useMemo<TableColumnConfig>(
    () => ({
      catalogKeys: columnCatalogOptions.map((o) => o.key),
      fixedKeys: ['agent', 'register'],
      availableKeys: [...catalogByKey.keys()],
    }),
    [columnCatalogOptions, catalogByKey],
  );
  checkConfigurableColumns({
    renderedKeys: columns.map((c) => c.key),
    ...columnConfig,
  });
  const tbodyRef = useRef<HTMLTableSectionElement | null>(null);
  const scrollXRef = useRef<HTMLDivElement | null>(null);
  const drawnKeys = useMemo(() => drawn.map((g) => g.agent), [drawn]);
  const beforePinChange = usePinGlide(tbodyRef, pinned, Boolean(reduce));
  useEffect(() => {
    if (focusMoreAfterCollapse.current) {
      focusMoreAfterCollapse.current = false;
      document.getElementById(`${id}-more`)?.focus({ preventScroll: true });
      return;
    }
    const at = focusRowAt.current;
    if (at === null) return;
    focusRowAt.current = null;
    tbodyRef.current?.querySelectorAll<HTMLElement>(':scope > tr')[at]?.focus({ preventScroll: true });
  }, [drawn, id]);
  const pinContext = useMemo<FleetPinView>(
    () => ({ view: id, beforeChange: beforePinChange }),
    [id, beforePinChange],
  );

  const [tableEl, setTableEl] = useState<HTMLTableElement | null>(null);
  // The rows Show more adds measure again (their names can be longer than the first rows'), so none is cut short. The
  // key is the most rows drawn so far, never the rows drawn now: a search or filter that leaves fewer rows, or none,
  // keeps the widths already measured, so the header's columns never move under a query (K2, as on the base, whose key
  // was the agents' count).
  const [rowsMeasured, setRowsMeasured] = useState(drawn.length);
  if (drawn.length > rowsMeasured) setRowsMeasured(drawn.length);
  const measuredRows = Math.max(rowsMeasured, drawn.length);
  const signature = useMemo(
    () => `${mode}|${groups.length}|${measuredRows}|${hasVisibleRegistrableUnlisted ? 1 : 0}`,
    [mode, groups.length, measuredRows, hasVisibleRegistrableUnlisted],
  );
  const widths = useTableColumns({
    id: tableId,
    specs: columns,
    signature,
    target: tableEl,
    measure: (el) => measureAccTable(el, []),
    fitOptions: AGENTS_TABLE_FIT,
  });
  const { roomRef } = widths;
  const tableRef = useCallback(
    (el: HTMLTableElement | null) => {
      setTableEl(el);
      roomRef(el?.parentElement ?? null);
    },
    [roomRef],
  );
  const shownCols = widths.shown.map((k) => columns.find((c) => c.key === k)!).filter(Boolean);
  const { pick: pickCols, picked: pickedCols } = useColumnPick(
    tableEl,
    widths.shown,
    !widths.measuring && widths.widths !== null,
    Boolean(reduce),
  );

  const inHeaderControlSlot = useHeaderControlSlot();
  const [colsDialogSeq, setColsDialogSeq] = useState(0);
  const [colsOpen, setColsOpen] = useState(false);
  const openColsDialog = () => {
    setColsDialogSeq((n) => n + 1);
    setColsOpen(true);
  };
  const previewCols = useCallback(
    (keys: AllAgentsFieldKey[]) => {
      pickCols(keys);
      setPreviewFieldKeys(keys);
    },
    [pickCols],
  );
  const closeColsDialog = useCallback(() => {
    const keys = document.activeElement instanceof HTMLElement && document.activeElement.matches(':focus-visible');
    // Cancel puts the saved columns back: they glide home, unmarked. After Save the preview is what stays.
    const saved = readStoredAllAgentsColumns(id) ?? defaultFieldKeys;
    if (previewFieldKeys && previewFieldKeys.join('|') !== saved.join('|')) pickCols(saved, false);
    setPreviewFieldKeys(null);
    setColsOpen(false);
    if (keys) requestAnimationFrame(() => document.getElementById(`${id}-edit`)?.focus({ preventScroll: true }));
  }, [id, defaultFieldKeys, previewFieldKeys, pickCols]);
  const saveCols = useCallback(
    (nextKeys: AllAgentsFieldKey[]) => {
      changeFieldKeys(nextKeys);
      const kept = new Set<string>(['agent', ...nextKeys]);
      setParams(
        (prev) => {
          const patch: Partial<AgentFacetFilters> = {};
          let touched = false;
          if (!kept.has('status') && filters.status.length > 0) {
            patch.status = [];
            touched = true;
          }
          if (!kept.has('lifecycle') && filters.lifecycle.length > 0) {
            patch.lifecycle = [];
            touched = true;
          }
          if (!kept.has('runtime') && filters.runtime.length > 0) {
            patch.runtime = [];
            touched = true;
          }
          if (!kept.has('owner') && filters.owner.length > 0) {
            patch.owner = [];
            touched = true;
          }
          const next = touched ? withFacetAgentFilters(prev, patch) : new URLSearchParams(prev);
          const rawSort = next.get('sort');
          if (rawSort) {
            const rawKey = rawSort.endsWith('-reverse') ? rawSort.slice(0, -'-reverse'.length) : rawSort;
            const sortKey = rawKey === 'name' ? 'agent' : rawKey;
            if (!kept.has(sortKey)) {
              next.delete('sort');
              touched = true;
            }
          }
          return touched ? next : prev;
        },
        { replace: true },
      );
    },
    [changeFieldKeys, filters.owner.length, filters.runtime.length, filters.lifecycle.length, filters.status.length, setParams],
  );
  const editButton =
    groups.length > 0 ? (
      <HeaderIconButton
        id={`${id}-edit`}
        icon="edit"
        label={editSection ? accEditSection(editSection.name) : ACC_AGENTS_COLS_EDIT}
        aria-haspopup="dialog"
        onClick={openColsDialog}
      />
    ) : null;
  // In a view the columns dialog is the Agents section's Edit dialog, and it claims the section's Edit while mounted: it
  // mounts only while the table draws its Edit (or the dialog shows), so a table with no rows yet leaves the section
  // frame's Edit in place. Its empty-state lockup (a view whose agent scope matches no
  // agent) hides the section's title line instead.
  const columnsDialog =
    editButton !== null || colsOpen ? (
      <AllAgentsColumnsDialog
        key={colsDialogSeq}
        id={`${id}-dialog`}
        open={colsOpen}
        onClose={closeColsDialog}
        catalog={columnCatalogOptions}
        shown={shownFieldKeys}
        defaults={defaultFieldKeys}
        onSave={saveCols}
        onPreview={previewCols}
      />
    ) : null;

  const [registerOpen, setRegisterOpen] = useState(false);
  const registerTriggerIdRef = useRef<string>(`${id}-register`);
  const dismissedBanners = discoveredBannerDismissedStore.useValue();
  const bannerDismissed = dismissedBanners.includes(id);
  const { discoveredCount, trackedCount, discoveredProjects } = useMemo(() => {
    let discovered = 0;
    const projects = new Set<string>();
    for (const g of groups) {
      if (g.status !== 'unlisted') continue;
      discovered += 1;
      for (const r of g.rows) {
        const proj = catalogProjectOfRow(r);
        if (proj) projects.add(proj);
      }
    }
    return {
      discoveredCount: discovered,
      trackedCount: groups.length - discovered,
      discoveredProjects: [...projects].sort(),
    };
  }, [groups]);
  const showDiscoveredBanner =
    allowRegister && discoveredCount > 0 && (!bannerDismissed || trackedCount === 0);
  const closeRegister = useCallback(() => {
    const keys = document.activeElement instanceof HTMLElement && document.activeElement.matches(':focus-visible');
    setRegisterOpen(false);
    if (keys) {
      const targetId = registerTriggerIdRef.current;
      requestAnimationFrame(() =>
        (document.getElementById(targetId) ?? document.getElementById(`${id}-register`))?.focus({ preventScroll: true }),
      );
    }
  }, [id]);
  const registerButton = allowRegister ? (
    <HeaderIconButton
      id={`${id}-register`}
      icon={ACC_REGISTER_AGENT_ICON}
      label={REGISTER_BUTTON}
      aria-haspopup="dialog"
      onClick={() => {
        registerTriggerIdRef.current = `${id}-register`;
        setRegisterOpen(true);
      }}
    />
  ) : null;
  const registerDialog =
    registerOpen && allowRegister ? (
      <RegisterAgentDialog open projects={discoveredProjects} onClose={closeRegister} />
    ) : null;
  const addIconButton =
    addAction && !addAction.labeled ? (
      <HeaderIconButton id={addAction.id} icon="add_2" label={addAction.label} disabled={addAction.disabled} onClick={addAction.onClick} />
    ) : null;
  const addLabeledButton = addAction?.labeled ? (
    <Button id={addAction.id} type="button" variant="accent" size="ui-small" disabled={addAction.disabled} onClick={addAction.onClick}>
      {addAction.label}
    </Button>
  ) : null;

  const [contactOpen, setContactOpen] = useState(false);
  const contactTargets = useMemo(() => contactOwnersOf(filtered), [filtered]);
  const sectionEnd =
    end ??
    (mode === 'manager' && contactTargets.length > 0 ? (
      <Button id={`${id}-contact`} type="button" variant="on-surface" size="ui-small" onClick={() => setContactOpen(true)}>
        {ACC_FLEET_MAP_CONTACT_OWNERS}
      </Button>
    ) : undefined);

  const openAgent = (agent: string, repo?: string) => {
    recordAccVisit(agent);
    if (repo) onOpen(agent, repo);
    else onOpen(agent);
  };

  const tableSource = useMemo<AsyncSource<readonly AgentGroup[], Error>>(
    () => ({
      data: isPending ? undefined : groups,
      isPending,
      error: null,
      isEmpty: (list) => list.length === 0,
    }),
    [isPending, groups],
  );

  const content = (
    <>
      <AsyncSurface
        id={id}
        source={tableSource}
        loading={{
          id: `${id}-loading`,
          shape: 'table',
          label: ADK_HOME_LOADING,
          nested: true,
          // The table it will be: the person's columns under their labels, a bone in each cell.
          table: { columns: baseColumns },
        }}
        empty={{
          id: `${id}-empty`,
          scene: 'agents',
          scope: 'section',
          title: ACC_HV2_EMPTY_TITLE,
          body: ACC_HV2_EMPTY_BODY,
          command: ACC_HV2_EMPTY_COMMAND,
        }}
      >
        {() => (
          <>
            {showDiscoveredBanner && (
              <div id={`${id}-discovered-banner`} className={cn(ACC_CARD, 'mb-3')}>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className={cn(ACC_CARD_TEXT, 'min-w-0 flex-1')}>
                    {accDiscoveredBannerText(discoveredCount, discoveredProjects)}
                  </p>
                  <div className="flex shrink-0 items-center gap-1">
                    <Button
                      id={`${id}-discovered-add`}
                      type="button"
                      variant="tonal-kit"
                      size="ui-small"
                      onClick={() => {
                        registerTriggerIdRef.current = `${id}-discovered-add`;
                        setRegisterOpen(true);
                      }}
                    >
                      {ACC_DISCOVERED_BANNER_ACTION}
                    </Button>
                    {trackedCount > 0 && (
                      <HeaderIconButton
                        id={`${id}-discovered-dismiss`}
                        icon="close"
                        label={ACC_DISCOVERED_BANNER_DISMISS}
                        onClick={() =>
                          discoveredBannerDismissedStore.set((prev) =>
                            prev.includes(id) ? prev : [...prev, id],
                          )
                        }
                      />
                    )}
                  </div>
                </div>
              </div>
            )}
            <FleetHoverProvider>
            <FleetPinViewContext.Provider value={pinContext}>
              <SectionCard id={`${id}-card`} data-fleet-agents="" innerClassName="flex flex-col">
              <div className="flex min-w-0 flex-col" data-fleet-table={id} data-pin-view={id}>
                <ScrollX frameRef={scrollXRef}>
                  <table
                    ref={tableRef}
                    id={tableId}
                    aria-label={sectionTitle}
                    data-agent-count={filtered.length}
                    {...tableColumnConfigData(columnConfig)}
                    {...tableLayout(widths)}
                  >
                    <ColGroup columns={widths} />
                    <thead>
                      <tr className="whitespace-nowrap">
                        {shownCols.map((c) => {
                          const active = sort?.key === c.key;
                          const desc = active ? sort!.descending : Boolean(c.descendingFirst);
                          const sorter = c.value ? (
                            <SortButton
                              id={`${tableId}-sort-${c.key}`}
                              label={c.label}
                              active={active}
                              descending={desc}
                              onSort={() => pressSort(c.key)}
                              arrowFirst={Boolean(c.numeric)}
                            />
                          ) : (
                            <span data-acc-head="" className="whitespace-nowrap">
                              {c.label}
                            </span>
                          );
                          const head = c.filterGroups ? (
                            <FleetFilterHead
                              id={`${tableId}-filter-${c.key}`}
                              label={c.name}
                              groups={c.filterGroups}
                              selected={c.filterSelected ?? []}
                              onToggle={(val) => c.onFilterToggle?.(val)}
                              onClear={() => c.onFilterClear?.()}
                            >
                              {sorter}
                            </FleetFilterHead>
                          ) : (
                            sorter
                          );
                          const handle = widths.handle(c.key);
                          return (
                            <DataTableHeaderCell
                              key={c.key}
                              data-col={c.key}
                              data-col-picked={pickedCols.has(c.key) ? '' : undefined}
                              numeric={c.numeric}
                              onSortClick={c.value ? () => pressSort(c.key) : undefined}
                              className="whitespace-nowrap"
                              aria-sort={c.value ? (active ? (desc ? 'descending' : 'ascending') : 'none') : undefined}
                            >
                              {c.hint ? (
                                <Tooltip content={c.hint} placement="top">
                                  <span className="inline-flex">{head}</span>
                                </Tooltip>
                              ) : (
                                head
                              )}
                              {handle && <ColumnResizeHandle id={`${tableId}-resize-${c.key}`} handle={handle} column={c.name} />}
                            </DataTableHeaderCell>
                          );
                        })}
                      </tr>
                    </thead>
                    <tbody ref={tbodyRef}>
                      {drawn.map((g, i) => (
                        <DataTableRow
                          key={groupKey(g)}
                          id={`${tableId}-row-${domId(g.agent)}`}
                          data-agent={g.agent}
                          data-agent-row={g.agent}
                          tabIndex={0}
                          divider={i < drawn.length - 1 || Boolean(addRow)}
                          aria-label={accHv2RowLabel(g.displayName ?? g.agent, statusWordOf(g), g.lifecycle?.current ?? null, g.runtime)}
                          onClick={() => openAgent(g.agent, g.repo)}
                          onFocus={(e) => {
                            if (e.target === e.currentTarget) setFocusedAgent(g.agent);
                          }}
                          onBlur={() => setFocusedAgent((cur) => (cur === g.agent ? null : cur))}
                          onKeyDown={(e) => {
                            if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) {
                              e.preventDefault();
                              openAgent(g.agent, g.repo);
                            }
                          }}
                        >
                          {shownCols.map((c) => {
                            const extra = c.cellData?.(g);
                            const cellNode = c.cell(g, focusedAgent === g.agent);
                            return (
                              <DataTableCell
                                key={c.key}
                                data-col={c.key}
                                data-col-picked={pickedCols.has(c.key) ? '' : undefined}
                                {...extra}
                                numeric={c.numeric}
                                className={c.numeric ? 'whitespace-nowrap tabular-nums text-ui-on-surface' : 'whitespace-nowrap text-ui-on-surface'}
                              >
                                {c.shrink ? (
                                  typeof cellNode === 'string' ? (
                                    <TruncatedText text={cellNode} focusable={false} />
                                  ) : (
                                    <div className="flex min-w-0 max-w-full">{cellNode}</div>
                                  )
                                ) : (
                                  cellNode
                                )}
                              </DataTableCell>
                            );
                          })}
                        </DataTableRow>
                      ))}
                    </tbody>
                    {addRow && (
                      <tfoot>
                        <DataTableRow
                          id={`${tableId}-add`}
                          tabIndex={0}
                          divider={false}
                          aria-label={addRow.label}
                          onClick={addRow.onClick}
                          onKeyDown={(e) => {
                            if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) {
                              e.preventDefault();
                              addRow.onClick();
                            }
                          }}
                        >
                          <DataTableCell colSpan={shownCols.length} className="h-9 body-medium text-ui-on-surface">
                            <span className="inline-flex items-center gap-2">
                              <Icon size={16}>add</Icon>
                              {addRow.label}
                            </span>
                          </DataTableCell>
                        </DataTableRow>
                      </tfoot>
                    )}
                  </table>
                </ScrollX>
                <InlineExpandMotion
                  shellRef={scrollXRef}
                  ids={drawnKeys}
                  trigger={shown}
                  resetKey={resetKey}
                  reduce={Boolean(reduce)}
                  anchorOnCollapse
                  queryItems={queryTableBodyRows}
                />
                {filtered.length === 0 && (
                  <div id={`${id}-no-match`} className="flex items-center justify-between gap-3 py-3">
                    <p className="body-medium text-ui-on-surface-variant">{ACC_O28X_EMPTY}</p>
                    <button
                      id={`${id}-clear`}
                      type="button"
                      className={ACC_TEXT_ACTION}
                      onClick={() => {
                        resetFilters();
                        setAskChips([]);
                      }}
                    >
                      {ACC_FLEET_CLEAR_LABEL}
                    </button>
                  </div>
                )}
                <TableFoot
                  id={`${id}-foot`}
                  action={
                    hasMore || canCollapse ? (
                      <ProgressiveShowMoreControls
                        idPrefix={id}
                        controls={tableId}
                        hasMore={hasMore}
                        canCollapse={canCollapse}
                        onShowMore={showMore}
                        onShowLess={showLess}
                        moreLabel={ACC_O24_LIST_SHOW_MORE}
                        lessLabel={ACC_CARD_STACK_SHOW_LESS}
                        className="justify-self-center"
                      />
                    ) : undefined
                  }
                />
              </div>
            </SectionCard>
          </FleetPinViewContext.Provider>
        </FleetHoverProvider>
          </>
        )}
      </AsyncSurface>
      {mode === 'manager' && (
        <ContactDialog
          id={`${id}-contact-dialog`}
          open={contactOpen}
          onClose={() => setContactOpen(false)}
          agent={sectionTitle}
          owners={contactTargets}
        />
      )}
    </>
  );

  const inlineSearch =
    !pageSearch && allowSearch && groups.length > 0 ? (
      <ExpandableSearch
        id={`${id}-search`}
        value={findDraft}
        onChange={onFindChange}
        placeholder={ACC_NAV_SEARCH}
      />
    ) : null;
  const headerIcons =
    inlineSearch || registerButton || editButton || addIconButton ? (
      <span className={titleHidden ? 'flex items-center gap-1' : 'flex items-center gap-1 [&:not(:has(+:not(:empty)))]:-me-2'}>
        {inlineSearch}
        {registerButton}
        {editButton}
        {addIconButton}
      </span>
    ) : null;
  const askClear =
    !pageSearch && groups.length > 0 && askChips.length > 0 && filtered.length > 0 ? (
      <button
        id={`${id}-ask-clear`}
        type="button"
        className={ACC_TEXT_ACTION}
        onClick={() => setAskChips([])}
      >
        {ACC_FLEET_CLEAR_LABEL}
      </button>
    ) : null;
  const headerEnd =
    addLabeledButton || sectionEnd ? (
      <span className="flex items-center gap-3 empty:hidden">
        {addLabeledButton}
        {sectionEnd}
      </span>
    ) : null;
  const inlineEnd =
    askClear || headerIcons || headerEnd ? (
      <div className="flex items-center gap-2">
        {askClear}
        {headerIcons}
        {headerEnd}
      </div>
    ) : undefined;

  if (titleHidden) {
    return (
      <section id={id} aria-labelledby={`${id}-title`} className="flex min-w-0 flex-col scroll-mt-6">
        <HiddenHeading id={`${id}-title`} className="sr-only">
          {sectionTitle}
        </HiddenHeading>
        {pageSearch && groups.length > 0 && (
          <HeaderSearch
            id={`${id}-search`}
            value={findDraft}
            onChange={onFindChange}
            placeholder={ACC_NAV_SEARCH}
          />
        )}
        {pageSearch && (registerButton || editButton || addIconButton) && (
          <HeaderPortal slot="icons">
            {registerButton}
            {editButton}
            {addIconButton}
          </HeaderPortal>
        )}
        {!pageSearch && inHeaderControlSlot && inlineEnd && <HeaderControl>{inlineEnd}</HeaderControl>}
        {content}
        {registerDialog}
        {columnsDialog}
      </section>
    );
  }

  return (
    <Section
      id={id}
      title={sectionTitle}
      end={inlineEnd}
      delay={delay}
    >
      {pageSearch && groups.length > 0 && (
        <HeaderSearch
          id={`${id}-search`}
          value={findDraft}
          onChange={onFindChange}
          placeholder={ACC_NAV_SEARCH}
        />
      )}
      {content}
      {registerDialog}
      {columnsDialog}
    </Section>
  );
};

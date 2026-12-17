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

// One dataset's detail workspace body (`DatasetDetail`):
// compact FactList strip (Format, Version via DatasetVersionText, Latest, Updated, File),
// optional link to runs in Evaluations, and a 25-row paginated/searchable/column-customizable Cases table
// with inline ?case= row expand, keyboard navigation (J/K/Escape), and AddCase / RemoveCase dialogs.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { cn } from '../../../lib/utils.ts';
import { ROUTES } from '../../../routes.ts';
import { Icon } from '../../../styles/Icons.tsx';
import { DataTableCell, DataTableRow } from '../../../ui/data-display/DataTable.tsx';
import { Tooltip } from '../../../ui/tooltip/Tooltip.tsx';
import { Fact, FactList } from '../../../ui/shared/FactList.tsx';
import { HeaderIconButton } from '../../../ui/shared/HeaderIconButton.tsx';
import { ACC_TEXT_INSET } from '../../../ui/shared/calm/calm.ts';
import { SectionCard } from '../../../ui/shared/calm/SectionCard.tsx';
import { readPref, writePref } from '../../../ui/shared/prefStorage.ts';
import { ACC_TEXT_ACTION } from '../../../ui/shared/hoverInk.ts';
import { ColGroup, TableHead, tableLayout, useTable, type TableColumn } from '../../../ui/shared/table/Table.tsx';
import { ACC_SHORTCUTS, ACC_SHORTCUT_SKIP, bindShortcuts } from '../../../sdk/core/platform/shortcuts.ts';
import { queryTableBodyRows } from '../../../sdk/core/motion/inlineExpand.ts';
import { InlineExpandMotion } from '../../../sdk/react/InlineExpandMotion.tsx';
import { ProgressiveShowMoreControls } from '../../../sdk/patterns/card-stack/CardStack.tsx';
import {
  TableStatus,
  checkConfigurableColumns,
  tableColumnConfigData,
  type TableColumnConfig,
} from '../../../sdk/patterns/table/Table.tsx';
import { TruncatedText } from '../../../sdk/patterns/truncated-text/TruncatedText.tsx';
import { relativeTime } from '../../../platform/core/format.ts';
import type { AdkDatasetEntry } from '../../../platform/core/hubMappers.ts';
import { agentId } from '../../../platform/core/runtimeScope.ts';
import { useHubClient } from '../../../platform/query/index.ts';
import { useAppNavigate, type useParams } from '../../../platform/core/state.ts';
import { AsyncSurface, type AsyncSource } from '../../../platform/asyncState/index.ts';
import { ErrorState, ScrollX, type PageLoadingTable } from '../../../platform/shared/PageFrame.tsx';
import { ExpandableSearch } from '../../../platform/shared/HeaderSearch.tsx';
import { PickOrderDialog } from '../../../platform/shared/PickOrderDialog.tsx';
import { TableSection } from '../../../platform/shared/TableSection.tsx';
import { datasetRunKeys } from '../../../platform/evals/datasetIdentity.ts';
import type { EvalRun } from '../../../platform/evals/evalRunModel.ts';
import { evalMetricDisplay, headlineOf, runDisplayName } from '../../../platform/evals/experimentStats.ts';
import { pickableFilter, singlePickFilter } from '../../../platform/evals/runsShared.tsx';
import { evalDatasetDetailQuery } from '../../../platform/evals/evalDatasetList.ts';
import { fill } from '../../../platform/shared/evalFormat.ts';
import { DASH, DatasetVersionText, RunStatus, metricCardValue } from '../experiments/ExperimentBits.tsx';
import type { ExperimentsData } from '../experiments/useExperimentsView.tsx';
import { AddCaseDialog } from '../dialogs/AddCaseDialog.tsx';
import { RemoveCaseDialog } from '../dialogs/RemoveCaseDialog.tsx';
import { CaseDetailRow } from './DatasetCaseView.tsx';
import {
  caseReference,
  caseRubricCount,
  caseTaskSummary,
  datasetDetailOf,
  datasetRunsOf,
  extraMetaKeysOf,
  formatMetaScalar,
  isScalarMeta,
  toolChain,
  type DatasetCase,
  type DatasetDetail as Detail,
} from './datasetDetailModel.ts';
import {
  ACC_AGENTS_COLS_DIALOG_LEAD,
  ACC_AGENTS_COLS_DIALOG_LIST,
  ACC_AGENTS_COLS_DIALOG_MIN,
  ACC_AGENTS_COLS_DIALOG_TITLE,
  ACC_AGENTS_COLS_EDIT,
  ACC_NAV_SEARCH,
  ACC_O24_HOME_F_CLEAR,
  ADK_PAGE_LOADING,
} from '../../../copy.ts';
import {
  ACC_DS_CASES_CMD,
  ACC_DS_CASES_EMPTY_BODY,
  ACC_DS_CASES_EMPTY_TITLE,
  ACC_DS_CASES_NO_MATCH,
  ACC_DS_CASES_SEARCH,
  ACC_DS_CASE_COLLAPSE_ARIA,
  ACC_DS_CASE_EXPAND_ARIA,
  ACC_DS_COL_ID,
  ACC_DS_COL_LATEST,
  ACC_DS_COL_REFERENCE,
  ACC_DS_COL_RUBRICS,
  ACC_DS_COL_SPLIT,
  ACC_DS_COL_TAGS,
  ACC_DS_COL_TASK,
  ACC_DS_COL_TOOLS,
  ACC_DS_COL_TURNS,
  ACC_DS_FACT_FILE,
  ACC_DS_FACT_FORMAT,
  ACC_DS_FACT_LATEST,
  ACC_DS_FACT_UPDATED,
  ACC_DS_FACT_VERSION,
  ACC_DS_LOAD_FAILED,
  ACC_DS_NO_MESSAGE,
  ACC_DS_SECTION_CASES,
  ACC_DS_TURNS,
  ADK_EXP_VERDICT_FAIL,
  ADK_EXP_VERDICT_PASS,
  accDsCasesCount,
  accDsRubricCount,
  accDsViewRunsInEvals,
} from '../../../copy/eval.ts';

export const DATASET_DETAIL_ID = 'adk-datasets-detail';
const ID = DATASET_DETAIL_ID;
const CASES_PAGE = 25;
const DATASET_CASE_COLUMNS_KEY = 'acc.datasetCases.cols';
const META_COL_PREFIX = 'meta:';

const BUILTIN_CASE_COLUMNS = ['tools', 'reference', 'rubrics', 'turns', 'split', 'tags', 'latest'] as const;
type BuiltinCaseColKey = (typeof BUILTIN_CASE_COLUMNS)[number];
type CaseColKey = BuiltinCaseColKey | `${typeof META_COL_PREFIX}${string}`;

const CASE_COL_LABEL: Readonly<Record<BuiltinCaseColKey, string>> = {
  tools: ACC_DS_COL_TOOLS,
  reference: ACC_DS_COL_REFERENCE,
  rubrics: ACC_DS_COL_RUBRICS,
  turns: ACC_DS_COL_TURNS,
  split: ACC_DS_COL_SPLIT,
  tags: ACC_DS_COL_TAGS,
  latest: ACC_DS_COL_LATEST,
};

const LOADING_COLUMNS: PageLoadingTable['columns'] = [
  { key: 'id', label: ACC_DS_COL_ID, width: 32 },
  { key: 'task', label: ACC_DS_COL_TASK, fill: true, width: 64 },
  { key: 'tools', label: ACC_DS_COL_TOOLS, width: 40 },
  { key: 'reference', label: ACC_DS_COL_REFERENCE, width: 52 },
];

const safeCaseId = (caseId: string) => caseId.replace(/[^a-zA-Z0-9_-]/g, '-');

const readSavedCaseColumns = (prefKey: string): CaseColKey[] | null => {
  try {
    const raw = readPref(prefKey) ?? (prefKey !== DATASET_CASE_COLUMNS_KEY ? readPref(DATASET_CASE_COLUMNS_KEY) : null);
    const parsed: unknown = JSON.parse(raw ?? 'null');
    if (!Array.isArray(parsed)) return null;
    const valid = parsed.filter(
      (k): k is CaseColKey =>
        typeof k === 'string' &&
        ((BUILTIN_CASE_COLUMNS as readonly string[]).includes(k) || (k.startsWith(META_COL_PREFIX) && k.length > META_COL_PREFIX.length)),
    );
    return valid.length > 0 ? [...new Set(valid)] : null;
  } catch {
    return null;
  }
};

interface LatestCaseOutcome {
  passed: boolean | null;
  detail: string;
}

function latestCaseOutcomesOf(latestRun: EvalRun | undefined, headline: string): Map<string, LatestCaseOutcome> {
  const out = new Map<string, LatestCaseOutcome>();
  if (!latestRun || !latestRun.trials.length) return out;
  const runName = runDisplayName(latestRun);
  const byCase = new Map<string, { total: number; passed: number; failed: number; scores: number[] }>();
  for (const trial of latestRun.trials) {
    const bucket = byCase.get(trial.case) ?? { total: 0, passed: 0, failed: 0, scores: [] };
    bucket.total += 1;
    const passInfo = headline && trial.passes ? trial.passes[headline] : undefined;
    const anyPass = passInfo ?? (trial.passes ? Object.values(trial.passes)[0] : undefined);
    if (trial.exception || trial.excluded === 'JUDGE_ERROR') {
      bucket.failed += 1;
    } else if (anyPass) {
      if (anyPass.passed) bucket.passed += 1;
      else bucket.failed += 1;
    }
    const val = headline ? trial.rewards?.[headline] : trial.rewards ? Object.values(trial.rewards)[0] : undefined;
    if (typeof val === 'number' && Number.isFinite(val)) bucket.scores.push(val);
    byCase.set(trial.case, bucket);
  }
  const displayInfo = headline ? evalMetricDisplay([latestRun], headline, null) : null;
  for (const [caseId, bucket] of byCase) {
    const passed = bucket.failed > 0 ? false : bucket.passed > 0 ? true : null;
    const meanScore = bucket.scores.length ? bucket.scores.reduce((a, b) => a + b, 0) / bucket.scores.length : null;
    const scoreText =
      meanScore !== null && displayInfo ? metricCardValue(meanScore, displayInfo.unit, displayInfo.scale) : '';
    const detail = scoreText ? `${runName} (${scoreText})` : runName;
    out.set(caseId, { passed, detail });
  }
  return out;
}

const DatasetCasesTab: React.FC<{
  dataset: Detail;
  runs: readonly EvalRun[];
  headline: string;
  openCaseId: string | null;
  onToggleCase: (caseId: string | null) => void;
  canRemove: boolean;
  onRemoveCase: (c: DatasetCase) => void;
}> = ({ dataset, runs, headline, openCaseId, onToggleCase, canRemove, onRemoveCase }) => {
  const [search, setSearch] = useState('');
  const [splitFilter, setSplitFilter] = useState<string>('all');
  const [tagFilter, setTagFilter] = useState<string>('all');
  const [metaFilters, setMetaFilters] = useState<Record<string, string>>({});
  const datasetCaseColsKey = `${DATASET_CASE_COLUMNS_KEY}:${dataset.id}`;
  const [shown, setShown] = useState(CASES_PAGE);
  const [savedColsState, setSavedColsState] = useState<{ key: string; value: CaseColKey[] | null }>(() => ({
    key: datasetCaseColsKey,
    value: readSavedCaseColumns(datasetCaseColsKey),
  }));
  const savedCols =
    savedColsState.key === datasetCaseColsKey ? savedColsState.value : readSavedCaseColumns(datasetCaseColsKey);
  const [colPreview, setColPreview] = useState<CaseColKey[] | null>(null);
  const [colsOpen, setColsOpen] = useState(false);
  const [colsSeq, setColsSeq] = useState(0);
  const scrollXRef = useRef<HTMLDivElement | null>(null);

  const openColsDialog = useCallback(() => {
    setColsSeq((n) => n + 1);
    setColsOpen(true);
  }, []);
  const closeColsDialog = useCallback(() => {
    setColPreview(null);
    setColsOpen(false);
  }, []);

  const cases = dataset.cases;
  const latestRun = useMemo(() => runs.find((r) => r.finished) ?? runs[0], [runs]);
  const latestOutcomes = useMemo(() => latestCaseOutcomesOf(latestRun, headline), [latestRun, headline]);
  const extraMetaKeys = useMemo(() => extraMetaKeysOf(cases), [cases]);

  const hasTools = useMemo(() => cases.some((c) => toolChain(c).length > 0), [cases]);
  const hasRef = useMemo(() => cases.some((c) => caseReference(c).length > 0), [cases]);
  const hasRubrics = useMemo(() => cases.some((c) => caseRubricCount(c) > 0), [cases]);
  const hasMultiTurn = useMemo(() => cases.some((c) => c.turns.length > 1), [cases]);
  const hasSplits = useMemo(() => cases.some((c) => Boolean(c.split)), [cases]);
  const hasTags = useMemo(() => cases.some((c) => c.tags.length > 0), [cases]);
  const hasLatest = latestOutcomes.size > 0;

  const colCatalog = useMemo<{ key: CaseColKey; label: string }[]>(() => {
    const out: { key: CaseColKey; label: string }[] = BUILTIN_CASE_COLUMNS.map((key) => ({ key, label: CASE_COL_LABEL[key] }));
    for (const metaKey of extraMetaKeys) {
      out.push({ key: `${META_COL_PREFIX}${metaKey}`, label: metaKey });
    }
    return out;
  }, [extraMetaKeys]);

  const defaultCols = useMemo<CaseColKey[]>(() => {
    const picked: CaseColKey[] = [];
    if (hasTools) picked.push('tools');
    if (hasRef) picked.push('reference');
    if (hasRubrics) picked.push('rubrics');
    if (hasMultiTurn) picked.push('turns');
    if (hasSplits) picked.push('split');
    if (hasTags) picked.push('tags');
    if (hasLatest) picked.push('latest');
    if (!hasTools && !hasRef && !hasRubrics) {
      for (const mk of extraMetaKeys.slice(0, 2)) picked.push(`${META_COL_PREFIX}${mk}`);
    }
    return picked.length > 0 ? picked : ['tools', 'reference'];
  }, [hasTools, hasRef, hasRubrics, hasMultiTurn, hasSplits, hasTags, hasLatest, extraMetaKeys]);

  const catalogKeys = useMemo(() => new Set(colCatalog.map((c) => c.key)), [colCatalog]);
  const committedCols = useMemo<CaseColKey[]>(() => {
    if (!savedCols) return defaultCols;
    const valid = savedCols.filter((k) => catalogKeys.has(k));
    return valid.length > 0 ? valid : defaultCols;
  }, [savedCols, catalogKeys, defaultCols]);
  const activeCols = useMemo<CaseColKey[]>(() => {
    if (!colPreview) return committedCols;
    const valid = colPreview.filter((k) => catalogKeys.has(k));
    return valid.length > 0 ? valid : defaultCols;
  }, [colPreview, committedCols, catalogKeys, defaultCols]);

  const saveCols = useCallback(
    (cols: CaseColKey[]) => {
      const isDefault = cols.join('|') === defaultCols.join('|');
      const next = isDefault ? null : cols;
      setSavedColsState({ key: datasetCaseColsKey, value: next });
      setColPreview(null);
      writePref(datasetCaseColsKey, isDefault ? null : JSON.stringify(cols));
    },
    [datasetCaseColsKey, defaultCols],
  );

  const splitOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const c of cases) if (c.split) counts.set(c.split, (counts.get(c.split) ?? 0) + 1);
    return [...counts.keys()].sort().map((s) => ({ id: s, label: s, count: counts.get(s)! }));
  }, [cases]);

  const tagOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const c of cases) for (const t of c.tags) counts.set(t, (counts.get(t) ?? 0) + 1);
    return [...counts.keys()].sort().map((t) => ({ id: t, label: t, count: counts.get(t)! }));
  }, [cases]);

  const metaOptionsByKey = useMemo(() => {
    const map = new Map<string, { id: string; label: string; count: number }[]>();
    for (const metaKey of extraMetaKeys) {
      const counts = new Map<string, number>();
      for (const c of cases) {
        const val = c.metadata[metaKey];
        if (isScalarMeta(val)) {
          const text = formatMetaScalar(val);
          counts.set(text, (counts.get(text) ?? 0) + 1);
        }
      }
      if (counts.size >= 2 && counts.size <= 20) {
        map.set(
          metaKey,
          [...counts.keys()].sort().map((v) => ({ id: v, label: v, count: counts.get(v)! })),
        );
      }
    }
    return map;
  }, [cases, extraMetaKeys]);

  const filteredCases = useMemo(() => {
    const q = search.trim().toLowerCase();
    return cases.filter((c) => {
      if (splitFilter !== 'all' && c.split !== splitFilter) return false;
      if (tagFilter !== 'all' && !c.tags.includes(tagFilter)) return false;
      for (const [k, wantedVal] of Object.entries(metaFilters)) {
        if (!wantedVal || wantedVal === 'all') continue;
        const val = c.metadata[k];
        if (!isScalarMeta(val) || formatMetaScalar(val) !== wantedVal) return false;
      }
      if (!q) return true;
      const haystack = [c.id, caseTaskSummary(c), toolChain(c), caseReference(c), c.split, ...c.tags].join(' ').toLowerCase();
      return haystack.includes(q);
    });
  }, [cases, search, splitFilter, tagFilter, metaFilters]);

  const tableId = `${ID}-cases-table`;
  const columnOf = useCallback(
    (key: CaseColKey): TableColumn<DatasetCase> => {
      if (key.startsWith(META_COL_PREFIX)) {
        const metaKey = key.slice(META_COL_PREFIX.length);
        const opts = metaOptionsByKey.get(metaKey);
        const cur = metaFilters[metaKey] ?? 'all';
        return {
          key,
          label: metaKey,
          shrink: true,
          cap: 200,
          value: (c) => {
            const v = c.metadata[metaKey];
            return isScalarMeta(v) ? formatMetaScalar(v) : null;
          },
          ...(opts
            ? {
                filter: pickableFilter(
                  singlePickFilter(
                    `${tableId}-filter-meta-${safeCaseId(metaKey)}`,
                    metaKey,
                    cur,
                    opts,
                    (v) => setMetaFilters((prev) => ({ ...prev, [metaKey]: v })),
                  ),
                ),
              }
            : {}),
        };
      }
      switch (key) {
        case 'tools':
          return { key: 'tools', label: ACC_DS_COL_TOOLS, shrink: true, cap: 240, value: (c) => toolChain(c) || null };
        case 'reference':
          return { key: 'reference', label: ACC_DS_COL_REFERENCE, shrink: true, cap: 240, value: (c) => caseReference(c) || null };
        case 'rubrics':
          return { key: 'rubrics', label: ACC_DS_COL_RUBRICS, numeric: true, value: (c) => caseRubricCount(c) || null, descendingFirst: true };
        case 'turns':
          return { key: 'turns', label: ACC_DS_COL_TURNS, numeric: true, value: (c) => c.turns.length, descendingFirst: true };
        case 'split':
          return {
            key: 'split',
            label: ACC_DS_COL_SPLIT,
            shrink: true,
            cap: 160,
            value: (c) => c.split || null,
            ...(splitOptions.length >= 2
              ? {
                  filter: pickableFilter(
                    singlePickFilter(`${tableId}-filter-split`, ACC_DS_COL_SPLIT, splitFilter, splitOptions, setSplitFilter),
                  ),
                }
              : {}),
          };
        case 'tags':
          return {
            key: 'tags',
            label: ACC_DS_COL_TAGS,
            shrink: true,
            cap: 220,
            value: (c) => (c.tags.length ? c.tags.join(', ') : null),
            ...(tagOptions.length >= 1
              ? {
                  filter: pickableFilter(
                    singlePickFilter(`${tableId}-filter-tags`, ACC_DS_COL_TAGS, tagFilter, tagOptions, setTagFilter),
                  ),
                }
              : {}),
          };
        case 'latest':
          return {
            key: 'latest',
            label: ACC_DS_COL_LATEST,
            shrink: true,
            value: (c) => {
              const res = latestOutcomes.get(c.id);
              return res?.passed === true ? 2 : res?.passed === false ? 1 : 0;
            },
            descendingFirst: true,
          };
        default:
          return { key, label: key, shrink: true, value: () => null };
      }
    },
    [latestOutcomes, metaFilters, metaOptionsByKey, splitFilter, splitOptions, tableId, tagFilter, tagOptions],
  );

  const kitColumns: TableColumn<DatasetCase>[] = [
    { key: 'id', label: ACC_DS_COL_ID, shrink: true, floor: 120, cap: 220, value: (c) => c.id },
    { key: 'task', label: ACC_DS_COL_TASK, fill: true, floor: 200, value: (c) => caseTaskSummary(c) },
    ...activeCols.map(columnOf),
  ];

  const colCatalogKeys = useMemo(() => colCatalog.map((c) => c.key), [colCatalog]);
  const columnConfig: TableColumnConfig = {
    catalogKeys: colCatalogKeys,
    fixedKeys: ['id', 'task'],
    availableKeys: colCatalogKeys,
  };
  checkConfigurableColumns({
    renderedKeys: kitColumns.map((c) => c.key),
    ...columnConfig,
  });

  const { tableRef, ...tableParts } = useTable({
    id: tableId,
    columns: kitColumns,
    rows: filteredCases,
    rowKey: (c) => c.id,
    measureKey: (c) => `${c.id}|${activeCols.join(',')}`,
    initialSort: null,
    resize: false,
  });
  const table = { ...tableParts, tableRef };

  const openIndex = openCaseId ? tableParts.rows.findIndex((c) => c.id === openCaseId) : -1;
  const effectiveShown = openIndex >= shown ? Math.ceil((openIndex + 1) / CASES_PAGE) * CASES_PAGE : shown;
  const visibleCases = tableParts.rows.slice(0, effectiveShown);
  const more = tableParts.rows.length - visibleCases.length;

  useEffect(() => {
    if (!openCaseId) return;
    const rows = tableParts.rows;
    return bindShortcuts(window, [
      {
        keys: ACC_SHORTCUTS.leaveCase,
        skipInside: ACC_SHORTCUT_SKIP.ownKeys,
        skipWhilePresent: ACC_SHORTCUT_SKIP.dialogOrMenu,
        run: () => onToggleCase(null),
      },
      {
        keys: ACC_SHORTCUTS.nextCase,
        skipInside: ACC_SHORTCUT_SKIP.ownKeys,
        skipWhilePresent: ACC_SHORTCUT_SKIP.dialogOrMenu,
        run: () => {
          const idx = rows.findIndex((c) => c.id === openCaseId);
          if (idx >= 0 && idx + 1 < rows.length) onToggleCase(rows[idx + 1]!.id);
        },
      },
      {
        keys: ACC_SHORTCUTS.previousCase,
        skipInside: ACC_SHORTCUT_SKIP.ownKeys,
        skipWhilePresent: ACC_SHORTCUT_SKIP.dialogOrMenu,
        run: () => {
          const idx = rows.findIndex((c) => c.id === openCaseId);
          if (idx - 1 >= 0) onToggleCase(rows[idx - 1]!.id);
        },
      },
    ]);
  }, [openCaseId, onToggleCase, tableParts.rows]);

  const clearFilters = () => {
    setSearch('');
    setSplitFilter('all');
    setTagFilter('all');
    setMetaFilters({});
  };

  const rowIdsForMotion = visibleCases.flatMap((c) => {
    const rowDomId = `${ID}-case-row-${safeCaseId(c.id)}`;
    return c.id === openCaseId ? [rowDomId, `${ID}-case-${safeCaseId(c.id)}-detail`] : [rowDomId];
  });

  const cellContent = (c: DatasetCase, key: CaseColKey): React.ReactNode => {
    if (key.startsWith(META_COL_PREFIX)) {
      const metaKey = key.slice(META_COL_PREFIX.length);
      const val = c.metadata[metaKey];
      if (!isScalarMeta(val)) return DASH;
      return <TruncatedText text={formatMetaScalar(val)} focusable={false} />;
    }
    switch (key) {
      case 'tools': {
        const text = toolChain(c);
        return text ? <TruncatedText text={text} focusable={false} /> : DASH;
      }
      case 'reference': {
        const text = caseReference(c);
        return text ? <TruncatedText text={text} focusable={false} /> : DASH;
      }
      case 'rubrics': {
        const count = caseRubricCount(c);
        return count > 0 ? <span className="tabular-nums">{accDsRubricCount(count)}</span> : DASH;
      }
      case 'turns':
        return <span className="tabular-nums">{c.turns.length > 1 ? fill(ACC_DS_TURNS, { count: c.turns.length }) : String(c.turns.length)}</span>;
      case 'split':
        return c.split || DASH;
      case 'tags':
        return c.tags.length ? <TruncatedText text={c.tags.join(', ')} focusable={false} /> : DASH;
      case 'latest': {
        const res = latestOutcomes.get(c.id);
        if (!res || res.passed === null) return DASH;
        return (
          <Tooltip content={res.detail}>
            <span className="inline-flex">
              <TableStatus word={res.passed ? ADK_EXP_VERDICT_PASS : ADK_EXP_VERDICT_FAIL} tone={res.passed ? 'neutral' : 'error'} />
            </span>
          </Tooltip>
        );
      }
    }
  };

  return (
    <TableSection
      id={`${ID}-cases-section`}
      title={ACC_DS_SECTION_CASES}
      count={filteredCases.length}
      countLabel={accDsCasesCount}
      actions={
        <>
          <ExpandableSearch
            id={`${ID}-cases-search`}
            value={search}
            onChange={setSearch}
            placeholder={ACC_NAV_SEARCH}
            ariaLabel={ACC_DS_CASES_SEARCH}
          />
          <HeaderIconButton
            id={`${ID}-edit-cols`}
            icon="edit"
            label={ACC_AGENTS_COLS_EDIT}
            aria-haspopup="dialog"
            onClick={openColsDialog}
          />
        </>
      }
    >
      <SectionCard id={`${ID}-card`} innerClassName="flex flex-col gap-4">
        <ScrollX frameRef={scrollXRef}>
          <table
            ref={tableRef}
            id={tableId}
            aria-label={ACC_DS_SECTION_CASES}
            {...tableColumnConfigData(columnConfig)}
            {...tableLayout(tableParts.widths)}
          >
            <ColGroup columns={tableParts.widths} />
            <TableHead id={tableId} table={table} />
            <tbody>
              {visibleCases.map((c, i) => {
                const isOpen = openCaseId === c.id;
                const rowDomId = `${ID}-case-row-${safeCaseId(c.id)}`;
                const detailDomId = `${ID}-case-${safeCaseId(c.id)}`;
                const divider = i < visibleCases.length - 1 && !isOpen;
                const toggle = () => onToggleCase(isOpen ? null : c.id);
                const taskSummary = caseTaskSummary(c);
                return (
                  <React.Fragment key={c.id}>
                    <DataTableRow
                      id={rowDomId}
                      data-case-id={c.id}
                      selected={isOpen}
                      divider={divider}
                      tabIndex={0}
                      role="button"
                      aria-expanded={isOpen}
                      aria-label={fill(isOpen ? ACC_DS_CASE_COLLAPSE_ARIA : ACC_DS_CASE_EXPAND_ARIA, { name: c.id })}
                      className="cursor-pointer transition-colors duration-short3 ease-standard hover:bg-ui-state-hover focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ui-on-surface"
                      onClick={toggle}
                      onKeyDown={(e) => {
                        if (e.target !== e.currentTarget) return;
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          toggle();
                        }
                      }}
                    >
                      <DataTableCell className="!h-12 whitespace-nowrap">
                        <span className="inline-flex min-w-0 items-center gap-1.5">
                          <Icon size={18} className="shrink-0" aria-hidden>
                            {isOpen ? 'expand_more' : 'chevron_right'}
                          </Icon>
                          <TruncatedText text={c.id} focusable={false} />
                        </span>
                      </DataTableCell>
                      <DataTableCell className="!h-12">
                        <TruncatedText text={taskSummary || ACC_DS_NO_MESSAGE} focusable={false} />
                      </DataTableCell>
                      {activeCols.map((key) => {
                        const col = kitColumns.find((kc) => kc.key === key);
                        return (
                          <DataTableCell key={key} data-col={key} numeric={col?.numeric} className="!h-12 whitespace-nowrap">
                            {cellContent(c, key)}
                          </DataTableCell>
                        );
                      })}
                    </DataTableRow>
                    <CaseDetailRow
                      id={detailDomId}
                      open={isOpen}
                      colSpan={kitColumns.length}
                      divider={divider}
                      c={c}
                      datasetId={dataset.id}
                      datasetFormat={dataset.format}
                      onRemove={canRemove ? () => onRemoveCase(c) : undefined}
                    />
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </ScrollX>
        <InlineExpandMotion
          shellRef={scrollXRef}
          ids={rowIdsForMotion}
          trigger={effectiveShown}
          resetKey={`${dataset.id}|${search}|${splitFilter}|${tagFilter}|${JSON.stringify(metaFilters)}`}
          queryItems={queryTableBodyRows}
        />
        {filteredCases.length === 0 && (
          <div id={`${ID}-cases-no-match`} className="flex items-center justify-between gap-3 py-2">
            <p className="body-medium text-ui-on-surface-variant">{ACC_DS_CASES_NO_MATCH}</p>
            <button id={`${ID}-cases-clear`} type="button" className={ACC_TEXT_ACTION} onClick={clearFilters}>
              {ACC_O24_HOME_F_CLEAR}
            </button>
          </div>
        )}
        {(more > 0 || effectiveShown > CASES_PAGE) && (
          <div className="flex items-center justify-end">
            <ProgressiveShowMoreControls
              idPrefix={`${ID}-cases`}
              controls={tableId}
              hasMore={more > 0}
              canCollapse={effectiveShown > CASES_PAGE}
              onShowMore={() => setShown((n) => n + CASES_PAGE)}
              onShowLess={() => setShown(CASES_PAGE)}
            />
          </div>
        )}
      </SectionCard>
      <PickOrderDialog<CaseColKey>
        key={colsSeq}
        id={`${ID}-cols-dialog`}
        open={colsOpen}
        onClose={closeColsDialog}
        title={ACC_AGENTS_COLS_DIALOG_TITLE}
        lead={ACC_AGENTS_COLS_DIALOG_LEAD}
        listLabel={ACC_AGENTS_COLS_DIALOG_LIST}
        minError={ACC_AGENTS_COLS_DIALOG_MIN}
        catalog={colCatalog}
        shown={committedCols}
        defaults={defaultCols}
        onSave={saveCols}
        onPreview={setColPreview}
      />
    </TableSection>
  );
};

export const DatasetDetail: React.FC<{
  app: string;
  entry: AdkDatasetEntry;
  allDatasets: readonly AdkDatasetEntry[];
  params: URLSearchParams;
  update: ReturnType<typeof useParams>['update'];
  runs: ExperimentsData;
  canAdd: boolean;
  canRemove: boolean;
  addOpen: boolean;
  onCloseAdd: () => void;
}> = ({ app, entry, allDatasets, params, update, runs, canAdd, canRemove, addOpen, onCloseAdd }) => {
  const hub = useHubClient();
  const navigate = useAppNavigate();
  const [removeTarget, setRemoveTarget] = useState<DatasetCase | null>(null);

  const detail = useQuery({
    ...evalDatasetDetailQuery(hub, agentId(app), entry.id),
    select: datasetDetailOf,
  });

  const dataset = detail.data ?? null;
  const runKeys = useMemo(() => datasetRunKeys(dataset ?? entry, allDatasets), [dataset, entry, allDatasets]);
  const counts = useMemo(() => datasetRunsOf(runs.model, entry.id, runKeys), [runs.model, entry.id, runKeys]);
  const headlineParam = params.get('headline');
  const headline = headlineOf(counts.metrics, headlineParam);
  const latestRun = useMemo(() => counts.runs.find((r) => r.finished) ?? counts.runs[0], [counts.runs]);
  const latestScoreText = useMemo(() => {
    if (!latestRun || !runs.model || !headline) return '';
    const score = runs.model.stats(latestRun, headline).score;
    if (score === null) return '';
    return evalMetricDisplay(counts.runs, headline, score).formatted;
  }, [counts.runs, headline, latestRun, runs.model]);

  const tabParam = params.get('tab');
  const legacyTabRedirect = tabParam === 'runs' || tabParam === 'metrics';
  useEffect(() => {
    if (!legacyTabRedirect) return;
    navigate(
      ROUTES.DEV_TOOLS_ADK_EVAL_RUNS,
      { datasetName: entry.id, ...(headlineParam ? { headline: headlineParam } : {}) },
      { replace: true },
    );
  }, [entry.id, headlineParam, legacyTabRedirect, navigate]);

  const caseParam = params.get('case');
  const openCaseId = dataset && caseParam && dataset.cases.some((c) => c.id === caseParam) ? caseParam : null;

  useEffect(() => {
    if (!legacyTabRedirect && dataset && caseParam && !openCaseId) {
      update({ case: null });
    }
  }, [caseParam, dataset, legacyTabRedirect, openCaseId, update]);

  const pending = detail.isLoading || (!detail.data && !detail.error);
  const detailSource: AsyncSource<Detail, Error> = {
    data: pending ? undefined : detail.data,
    isPending: pending,
    isFetching: detail.isFetching,
    error: pending ? null : ((detail.error as Error | null) ?? null),
    retry: () => void detail.refetch(),
    isEmpty: (d) => d.cases.length === 0,
  };

  const format = dataset?.format || entry.format;
  const version = dataset?.version ?? '';
  const filePath = dataset?.path || entry.path;
  const description = dataset?.description || entry.description;

  return (
    <>
      <div data-dataset-id={entry.id} className={cn('flex flex-col gap-2', ACC_TEXT_INSET)}>
        {description && <p className="body-small text-ui-on-surface-variant">{description}</p>}
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
          <FactList layout="inline">
            {format && <Fact label={ACC_DS_FACT_FORMAT}>{format}</Fact>}
            {version && (
              <Fact label={ACC_DS_FACT_VERSION} data={version}>
                <DatasetVersionText version={version} className="tabular-nums" />
              </Fact>
            )}
            {latestRun && (
              <Fact label={ACC_DS_FACT_LATEST}>
                <Tooltip content={latestScoreText ? `${runDisplayName(latestRun)}: ${latestScoreText}` : runDisplayName(latestRun)}>
                  <span className="inline-flex">
                    <RunStatus exp={latestRun} />
                  </span>
                </Tooltip>
              </Fact>
            )}
            {entry.updatedAt !== null && <Fact label={ACC_DS_FACT_UPDATED}>{relativeTime(entry.updatedAt)}</Fact>}
            {filePath && (
              <Fact label={ACC_DS_FACT_FILE}>
                <Tooltip content={filePath}>
                  <span>{filePath.split('/').pop() || filePath}</span>
                </Tooltip>
              </Fact>
            )}
          </FactList>
          {counts.runs.length > 0 && (
            <button
              id={`${ID}-view-runs`}
              type="button"
              className={ACC_TEXT_ACTION}
              onClick={() => navigate(ROUTES.DEV_TOOLS_ADK_EVAL_RUNS, { datasetName: entry.id })}
            >
              {accDsViewRunsInEvals(counts.runs.length)}
              <Icon size={18} className="shrink-0 text-ui-on-surface-variant" aria-hidden>
                chevron_right
              </Icon>
            </button>
          )}
        </div>
      </div>

      <AsyncSurface
        id={ID}
        source={detailSource}
        resetKey={`${app}:${entry.id}`}
        loading={{ id: `${ID}-loading`, shape: 'table', label: ADK_PAGE_LOADING, table: { columns: LOADING_COLUMNS } }}
        error={(err, retry) => (
          <ErrorState id={`${ID}-error`} message={fill(ACC_DS_LOAD_FAILED, { message: err.message })} onRetry={retry} />
        )}
        empty={{
          id: `${ID}-cases-empty`,
          scene: 'datasets',
          scope: 'page',
          title: ACC_DS_CASES_EMPTY_TITLE,
          body: ACC_DS_CASES_EMPTY_BODY,
          command: ACC_DS_CASES_CMD,
        }}
      >
        {(readyDataset) => (
          <DatasetCasesTab
            dataset={readyDataset}
            runs={counts.runs}
            headline={headline}
            openCaseId={openCaseId}
            onToggleCase={(nextId) => update({ case: nextId })}
            canRemove={canRemove}
            onRemoveCase={setRemoveTarget}
          />
        )}
      </AsyncSurface>

      {canAdd && dataset && (
        <AddCaseDialog app={app} datasetId={dataset.id} datasetName={dataset.name} open={addOpen} onClose={onCloseAdd} />
      )}
      {canRemove && dataset && removeTarget && (
        <RemoveCaseDialog
          app={app}
          datasetId={dataset.id}
          datasetName={dataset.name}
          caseId={removeTarget.id}
          open={true}
          onClose={() => setRemoveTarget(null)}
          onRemoved={() => {
            if (openCaseId === removeTarget.id) update({ case: null });
            setRemoveTarget(null);
          }}
        />
      )}
    </>
  );
};

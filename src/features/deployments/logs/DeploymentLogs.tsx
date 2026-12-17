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
 * A deployment's Logs tab: the entries as the one table
 * (`LogsTable`) on a section card, and nothing between the tabs and the card. Wired strictly to `HubClient.listLogs` /
 * `hubMappers.listLogs`.
 *
 * - Its controls sit in the page header, in the header's order (`AdkHeaderPortal`): search, then Copy Cloud Logging link
 *   as an icon, then the time range.
 * - Search filters the read entries as you type (message, log, request path, trace, labels, payload). A link's `trace`
 *   opens as the search's words, so the entries that mention it show; clearing the search shows every entry.
 * - Every filter sits in the head of the column it filters: Severity (the server reads the least picked severity and
 *   worse; the table keeps the exact picks), Log, Revision (a column only while the entries name more than one, or its
 *   filter applies), and on Message the archetype modules' `operate.logFilters` (e.g. Harness policy and gate audit, a
 *   server query).
 * - The time range reads back from when the tab opened; a link's `from`/`to` adds its own window, picked.
 * - A filter that matches nothing keeps the table's head and says so in the card, with Clear filters.
 * - Empty stream shows `AdkEmptyState` with the `agents-cli deployments logs --agent <app>` command.
 *
 * While the window runs to now, the tab asks for newer entries every few seconds and holds them behind a floating
 * `AccNewRowsPill`; older entries load on demand.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { cn } from '../../../lib/utils.ts';
import { HeaderIconButton } from '../../../ui/shared/HeaderIconButton.tsx';
import { ACC_TEXT_ACTION } from '../../../ui/shared/hoverInk.ts';
import { ACC_NEW_ROWS_ROOM, NewRowsPill } from '../../../ui/shared/NewRows.tsx';
import { SectionCard } from '../../../ui/shared/calm/SectionCard.tsx';
import type { FilterOption, HeaderFilterSpec } from '../../../ui/shared/table/HeaderFilter.tsx';
import { TableFoot } from '../../../ui/shared/table/TableFoot.tsx';
import { listLogs } from '../../../platform/core/hubMappers.ts';
import { useHubClient } from '../../../platform/query/index.ts';
import { clockTime } from '../../../platform/core/format.ts';
import { retry, retryDelay } from '../../../platform/core/state.ts';
import type { Deployment, LogEntry } from '../../../platform/core/adkTypes.ts';
import { archetypesFor } from '../../../archetypes/registry.ts';
import { AsyncSurface, type AsyncSource } from '../../../platform/asyncState/index.ts';
import { HeaderPortal, HeaderSearch } from '../../../platform/shared/HeaderSearch.tsx';
import { ScrollX } from '../../../platform/shared/PageFrame.tsx';
import { RangeMenu, type RangeOption } from '../../../platform/shared/RangeMenu.tsx';
import { DEPLOY_POLL_MS, unlistedResourceOf } from '../deploymentParts.tsx';
import { cloudLoggingUrlOf, filterLogEntries, mentions, revisionsOf, severityThresholdOf } from './deploymentLogsModel.ts';
import { LogsTable, RANGES, RANGE_MS, SEVERITY_RANK, logNameOf, logsSkeletonColumns, severityWord, type LogsRange, type LogsTableFilters } from './logRows.tsx';
import {
  ACC_DEP_LOGS_COPIED,
  ACC_DEP_LOGS_COPY_LINK,
  ACC_DEP_LOGS_NO_MATCH,
  ACC_DEP_LOGS_RETRY,
  ACC_DEP_LOGS_SEARCH,
  ACC_DEP_LOGS_TABLE_ARIA,
  ACC_HV2_CLEAR_FILTERS,
  ADK_DEPLOY_REVISION,
  ADK_LOGS_COL_LOG,
  ADK_LOGS_COL_MESSAGE,
  ADK_LOGS_COL_SEVERITY,
  ADK_LOGS_ENABLED_EMPTY_BODY,
  ADK_LOGS_LOAD_MORE,
  ADK_LOGS_TELEMETRY_OFF_BODY,
  ADK_LOGS_TELEMETRY_OFF_TITLE,
  ADK_LOGS_V2_EMPTY_BODY,
  ADK_LOGS_V2_EMPTY_TITLE,
  ADK_PAGE_LOAD_FAILED,
  ADK_PAGE_LOADING,
  accDepLogsWindow,
  accNewLogEntries,
  adkLogsV2EmptyCommand,
} from '../../../copy.ts';

type Range = LogsRange | 'link';
const NONE: ReadonlySet<string> = new Set();

export interface DeploymentLogsLink {
  trace: string | null;
  revision?: string | null;
  from: number | null;
  to: number | null;
}

/** Values the entries hold, most frequent first (or in `order`), with their counts, plus any pick no entry holds now. */
function optionsOf(
  values: readonly (string | undefined)[],
  picked: ReadonlySet<string>,
  label: (v: string) => string = (v) => v,
  order?: (a: string, b: string) => number,
): FilterOption[] {
  const counts = new Map<string, number>();
  for (const v of values) if (v) counts.set(v, (counts.get(v) ?? 0) + 1);
  for (const v of picked) if (!counts.has(v)) counts.set(v, 0);
  return [...counts.keys()]
    .sort(order ?? ((a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0) || a.localeCompare(b)))
    .map((v) => ({ id: v, label: label(v), count: counts.get(v) ?? 0 }));
}

const filterOf = (id: string, label: string, options: readonly FilterOption[], picked: ReadonlySet<string>, onChange: (next: Set<string>) => void): HeaderFilterSpec => ({
  id,
  label,
  options,
  picked,
  onChange,
});

export const DeploymentLogs: React.FC<{
  app: string;
  deployment: Deployment;
  resource?: string;
  link?: DeploymentLogsLink | null;
}> = ({ app, deployment, resource, link }) => {
  const hub = useHubClient();
  const id = `adk-deployment-${deployment.id}-logs`;
  const linked = !!link?.from;
  const [range, setRange] = useState<Range>(linked ? 'link' : '1h');
  const [severities, setSeverities] = useState<ReadonlySet<string>>(NONE);
  const [logNames, setLogNames] = useState<ReadonlySet<string>>(NONE);
  const [revisionPicks, setRevisionPicks] = useState<ReadonlySet<string>>(() =>
    link?.revision ? new Set([link.revision]) : NONE,
  );
  // A link's trace opens as the search's words: the entries that mention it.
  const [text, setText] = useState(link?.trace ?? '');
  const [moduleQuery, setModuleQuery] = useState('');
  const [copied, setCopied] = useState(false);
  // The window ends at the current anchor (or the deep link's `to`), so pagination stays bounded and changing range or retrying refreshes `anchor`.
  const [anchor, setAnchor] = useState(() => Date.now());
  const start = range === 'link' ? link!.from! : anchor - RANGE_MS[range];
  const to = range === 'link' ? (link?.to ?? null) : null;
  const startIso = new Date(start).toISOString();
  const endIso = new Date(to ?? anchor).toISOString();
  const serverSeverity = severityThresholdOf(severities);
  const serverQuery = moduleQuery || undefined;
  const moduleFilters = useMemo(() => archetypesFor(app).modules.flatMap((m) => m.operate?.logFilters ?? []), [app]);

  const scopedResource = resource ?? unlistedResourceOf(deployment);
  const logs = useInfiniteQuery({
    queryKey: ['adk', 'deployment-logs', app, deployment.id, scopedResource ?? '', range, startIso, endIso, serverSeverity ?? '', serverQuery ?? ''],
    queryFn: ({ pageParam }) =>
      listLogs(hub, app, deployment.id, {
        start: startIso,
        end: endIso,
        severity: serverSeverity,
        query: serverQuery,
        pageToken: pageParam || undefined,
        ...(scopedResource ? { resource: scopedResource } : {}),
      }),
    initialPageParam: '',
    getNextPageParam: (last) => last.nextPageToken ?? undefined,
    retry: retry,
    retryDelay,
    refetchOnWindowFocus: false,
    placeholderData: (previous) => previous,
  });

  // The entries taken in from the new-rows pill lead the pages; `arrived` waits behind it.
  const [fresh, setFresh] = useState<LogEntry[]>([]);
  const [arrived, setArrived] = useState<LogEntry[]>([]);
  const filterKey = `${range}|${startIso}|${endIso}|${serverSeverity}|${serverQuery}`;
  const [lastKey, setLastKey] = useState(filterKey);
  if (lastKey !== filterKey) {
    setLastKey(filterKey);
    setFresh([]);
    setArrived([]);
  }
  const entries = useMemo(() => {
    const seen = new Set<string>();
    return [...fresh, ...(logs.data?.pages.flatMap((p) => p.entries) ?? [])].filter((e) => !seen.has(e.id) && !!seen.add(e.id));
  }, [fresh, logs.data]);
  const shown = useMemo(
    () => filterLogEntries(entries, { severity: 'all', revision: null, text, trace: null, to, severities, logs: logNames, revisions: revisionPicks }),
    [entries, text, to, severities, logNames, revisionPicks],
  );
  const revisions = useMemo(() => revisionsOf(entries), [entries]);
  const telemetry = logs.data?.pages[0]?.telemetry;
  const consoleUrl = cloudLoggingUrlOf(logs.data?.pages[0], deployment.project);
  const filtered = severities.size > 0 || logNames.size > 0 || revisionPicks.size > 0 || !!text || !!moduleQuery;
  const retryLogs = useCallback(() => {
    if (range !== 'link') {
      const now = Date.now();
      if (now !== anchor) {
        setAnchor(now);
        return;
      }
    }
    void logs.refetch();
  }, [range, anchor, logs]);
  const onRangeChange = useCallback((next: Range) => {
    setRange(next);
    if (next !== 'link') setAnchor(Date.now());
  }, []);
  const logsSource = useMemo<AsyncSource<readonly LogEntry[], Error>>(
    () => ({
      data: logs.isLoading || !logs.data || logs.error ? undefined : entries,
      isPending: logs.isLoading || logs.isPending,
      isFetching: logs.isFetching,
      error: (logs.error as Error | null) ?? null,
      retry: retryLogs,
      filtered,
      isEmpty: (rows) => rows.length === 0 && !filtered,
    }),
    [logs.isLoading, logs.isPending, logs.data, logs.error, logs.isFetching, entries, retryLogs, filtered],
  );

  // Live tail while the window runs to now: newer entries wait behind the pill, so the lines never move under the reader.
  const newestAt = arrived[0]?.timestamp ?? entries[0]?.timestamp ?? startIso;
  const tail = range !== 'link' && !!logs.data && !logs.isPlaceholderData;
  useEffect(() => {
    if (!tail) return;
    let current = true;
    const t = setInterval(async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const res = await listLogs(hub, app, deployment.id, {
          after: newestAt,
          severity: serverSeverity,
          query: serverQuery,
          ...(scopedResource ? { resource: scopedResource } : {}),
        });
        if (current && res.entries.length) {
          setArrived((prev) => {
            const known = new Set([...prev.map((e) => e.id), ...entries.map((e) => e.id)]);
            const next = res.entries.filter((e) => !known.has(e.id));
            return next.length ? [...next, ...prev] : prev;
          });
        }
      } catch {
        /* the next tick tries again */
      }
    }, DEPLOY_POLL_MS.logs);
    return () => {
      current = false;
      clearInterval(t);
    };
  }, [hub, tail, app, deployment.id, scopedResource, newestAt, serverSeverity, serverQuery, entries]);

  const ranges: readonly RangeOption<Range>[] = linked
    ? [{ value: 'link', label: accDepLogsWindow(clockTime(new Date(link!.from!).toISOString()), link?.to ? clockTime(new Date(link.to).toISOString()) : '') }, ...RANGES]
    : RANGES;
  const copyLink = () => {
    if (!consoleUrl) return;
    void navigator.clipboard?.writeText(consoleUrl).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };
  const clearFilters = () => {
    setSeverities(NONE);
    setLogNames(NONE);
    setRevisionPicks(NONE);
    setText('');
    setModuleQuery('');
  };

  const revisionColumn = revisions.length > 1 || revisionPicks.size > 0;
  const filters = useMemo<LogsTableFilters>(() => {
    const moduleOptions = moduleFilters.map((f) => ({ id: f.id, label: f.label, count: entries.filter((e) => mentions(e, f.query(app))).length }));
    const modulePicked = new Set(moduleFilters.filter((f) => f.query(app) === moduleQuery).map((f) => f.id));
    return {
      severity: filterOf(
        'severity',
        ADK_LOGS_COL_SEVERITY,
        optionsOf(
          entries.map((e) => e.severity),
          severities,
          severityWord,
          (a, b) => (SEVERITY_RANK[b] ?? 0) - (SEVERITY_RANK[a] ?? 0),
        ),
        severities,
        setSeverities,
      ),
      log: filterOf('log', ADK_LOGS_COL_LOG, optionsOf(entries.map((e) => logNameOf(e.log)), logNames), logNames, setLogNames),
      revision: filterOf('revision', ADK_DEPLOY_REVISION, optionsOf(entries.map((e) => e.revision), revisionPicks), revisionPicks, setRevisionPicks),
      // A module's filter is a server query on what the entries say: one at a time, a new pick replaces the old.
      message: moduleFilters.length
        ? filterOf('message', ADK_LOGS_COL_MESSAGE, moduleOptions, modulePicked, (next) => {
            const added = [...next].find((v) => !modulePicked.has(v)) ?? [...next][0];
            setModuleQuery(moduleFilters.find((f) => f.id === added)?.query(app) ?? '');
          })
        : undefined,
    };
  }, [app, entries, moduleFilters, moduleQuery, severities, logNames, revisionPicks]);

  return (
    <div data-deployment-logs="" className="min-w-0">
      <HeaderSearch id={`${id}-search`} value={text} onChange={setText} placeholder={ACC_DEP_LOGS_SEARCH} />
      {consoleUrl && (
        <HeaderPortal slot="icons">
          <HeaderIconButton id={`${id}-copy-link`} icon={copied ? 'check' : 'link'} label={copied ? ACC_DEP_LOGS_COPIED : ACC_DEP_LOGS_COPY_LINK} onClick={copyLink} />
        </HeaderPortal>
      )}
      <HeaderPortal slot="controls">
        <RangeMenu id={`${id}-range`} value={range} options={ranges} onChange={onRangeChange} />
      </HeaderPortal>
      <AsyncSurface
        id={id}
        source={logsSource}
        resetKey={`${app}:${deployment.id}`}
        loading={{
          id: `${id}-loading`,
          shape: 'table',
          label: ADK_PAGE_LOADING,
          nested: true,
          table: { rows: 3, columns: logsSkeletonColumns(revisionColumn) },
        }}
        error={(err, retryFn) => (
          <p id={`${id}-error`} className="flex flex-wrap items-baseline gap-2 body-medium text-ui-on-surface-variant">
            <span>{ADK_PAGE_LOAD_FAILED.replace('{message}', err.message)}</span>
            <button id={`${id}-retry`} type="button" className={ACC_TEXT_ACTION} onClick={() => retryFn?.()}>
              {ACC_DEP_LOGS_RETRY}
            </button>
          </p>
        )}
        empty={
          telemetry?.state === 'off'
            ? {
                id: `${id}-telemetry-off`,
                scene: 'logs',
                scope: 'section',
                nested: false,
                title: ADK_LOGS_TELEMETRY_OFF_TITLE,
                body: ADK_LOGS_TELEMETRY_OFF_BODY.replace(
                  '{project}',
                  telemetry.project ?? deployment.project ?? '',
                ),
                command: telemetry.enable_command ?? adkLogsV2EmptyCommand(app),
              }
            : {
                id: `${id}-empty`,
                scene: 'logs',
                scope: 'section',
                nested: false,
                title: ADK_LOGS_V2_EMPTY_TITLE,
                body:
                  telemetry?.state === 'enabled'
                    ? ADK_LOGS_ENABLED_EMPTY_BODY
                    : ADK_LOGS_V2_EMPTY_BODY,
                command: adkLogsV2EmptyCommand(app),
              }
        }
      >
        {() => (
          <SectionCard id={`${id}-card`} innerClassName="flex flex-col">
            <ScrollX
              float={{
                node: (
                  <NewRowsPill
                    id={`${id}-new`}
                    count={arrived.length}
                    label={accNewLogEntries(arrived.length)}
                    onShow={() => {
                      setFresh((prev) => [...arrived, ...prev]);
                      setArrived([]);
                    }}
                    focusId={arrived[0] && `${id}-row-${arrived[0].id}`}
                  />
                ),
                room: ACC_NEW_ROWS_ROOM,
              }}
            >
              <LogsTable id={id} label={ACC_DEP_LOGS_TABLE_ARIA} entries={shown} measure={entries} filters={filters} revisionColumn={revisionColumn} showDate={range === '7d' || range === '30d'} />
            </ScrollX>
            {shown.length === 0 && (
              <div id={`${id}-no-match`} className="flex items-center justify-between gap-3 py-3">
                <p className="body-medium text-ui-on-surface-variant">{ACC_DEP_LOGS_NO_MATCH}</p>
                {filtered && (
                  <button id={`${id}-clear`} type="button" className={ACC_TEXT_ACTION} onClick={clearFilters}>
                    {ACC_HV2_CLEAR_FILTERS}
                  </button>
                )}
              </div>
            )}
            {logs.hasNextPage && (
              <TableFoot
                id={`${id}-foot`}
                action={
                  <button
                    id={`${id}-more`}
                    type="button"
                    className={cn(ACC_TEXT_ACTION, 'disabled:text-ui-on-surface-variant')}
                    disabled={logs.isFetchingNextPage}
                    onClick={() => void logs.fetchNextPage()}
                  >
                    {ADK_LOGS_LOAD_MORE}
                  </button>
                }
              />
            )}
          </SectionCard>
        )}
      </AsyncSurface>
    </div>
  );
};

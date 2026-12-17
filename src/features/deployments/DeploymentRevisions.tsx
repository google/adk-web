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
 * Revisions master-detail section (`DeploymentRevisionsSection`, using SDK `Split` at >= 960px and narrow drill-in
 * below 960px) and `DeploymentDeploysSection` rendered inside Overview.
 */
import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '../../styles/Icons.tsx';
import { cn } from '../../lib/utils.ts';
import { Button } from '../../ui/foundation/Button.tsx';
import { DataTableCell, DataTableRow } from '../../ui/data-display/DataTable.tsx';
import { SkeletonCardButton, SkeletonLine, boneWidth } from '../../ui/feedback/Skeleton.tsx';
import { CopyableValue } from '../../ui/shared/CopyableValue.tsx';
import { Fact, FactList } from '../../ui/shared/FactList.tsx';
import { ACC_CARD_BUTTON, ACC_CARD_EDGE, ACC_CARD_INSET_FILL, ACC_CARD_MUTED } from '../../ui/shared/card.ts';
import { SectionCard } from '../../ui/shared/calm/SectionCard.tsx';
import { ACC_CELL_TRUNCATE, ColGroup, TableHead, tableLayout, useTable, type TableColumn } from '../../ui/shared/table/Table.tsx';
import { SectionHeader } from '../../sdk/patterns/section-header/SectionHeader.tsx';
import { Split } from '../../sdk/patterns/split/Split.tsx';
import { TruncatedText } from '../../sdk/patterns/truncated-text/TruncatedText.tsx';
import { Tooltip } from '../../ui/tooltip/Tooltip.tsx';
import { relativeTime } from '../../platform/core/format.ts';
import type { DeployHistoryEntry, Deployment, DeploymentRevision } from '../../platform/core/adkTypes.ts';
import { ScrollX } from '../../platform/shared/PageFrame.tsx';
import { TableSection } from '../../platform/shared/TableSection.tsx';
import { DeploySource, DeployStatus, Mono, deployKey, deployLength, failureReasonOf } from './deploymentParts.tsx';
import {
  ACC_AGENT_STAT_NONE,
  ACC_DEP_COPY_IMAGE,
  ACC_DEP_COPY_SA,
  ACC_DEP_DEPLOYS_TITLE,
  ACC_DEP_IMAGE_COPIED,
  ACC_DEP_REVISIONS_BACK,
  ACC_DEP_REVISIONS_FILTER_PLACEHOLDER,
  ACC_DEP_REVISIONS_LOADING,
  ACC_DEP_REVISIONS_NO_MATCH,
  ACC_DEP_REVISIONS_SPLIT_LABEL,
  ACC_DEP_REVISIONS_VIEW_LOGS,
  ACC_DEP_REVISION_NOT_READY,
  ACC_DEP_REV_COL_DEPLOYED,
  ACC_DEP_REV_COL_REVISION,
  ACC_DEP_REV_COL_TRAFFIC,
  ACC_DEP_REV_CONCURRENCY,
  ACC_DEP_REV_CPU,
  ACC_DEP_REV_DEPLOYED_BY,
  ACC_DEP_REV_ENV_KEYS,
  ACC_DEP_REV_FRAMEWORK,
  ACC_DEP_REV_IDENTITY_AGENT,
  ACC_DEP_REV_IDENTITY_SA,
  ACC_DEP_REV_IDENTITY_TYPE,
  ACC_DEP_REV_IMAGE,
  ACC_DEP_REV_INGRESS,
  ACC_DEP_REV_INGRESS_PSC,
  ACC_DEP_REV_MAX_INSTANCES,
  ACC_DEP_REV_MEMORY,
  ACC_DEP_REV_MIN_INSTANCES,
  ACC_DEP_REV_PENDING,
  ACC_DEP_REV_PORT,
  ACC_DEP_REV_RETIRED,
  ACC_DEP_REV_SECRET_KEYS,
  ACC_DEP_REV_SECTION_COMPUTE,
  ACC_DEP_REV_SECTION_ENV,
  ACC_DEP_REV_SECTION_GENERAL,
  ACC_DEP_REV_SECTION_SECURITY,
  ACC_DEP_REV_SERVICE_ACCOUNT,
  ACC_DEP_REV_SORT_DEPLOYED,
  ACC_DEP_REV_TIMEOUT,
  ACC_DEP_REV_TRAFFIC,
  ACC_DEP_SA_COPIED,
  ACC_DEP_TAB_REVISIONS,
  ADK_DEPLOY_COL_COMMIT,
  ADK_DEPLOY_COL_STARTED,
  ADK_DEPLOY_COL_TOOK,
  ADK_DEPLOY_DIALOG_INGRESS_ALL,
  ADK_DEPLOY_DIALOG_INGRESS_INTERNAL,
  ADK_DEPLOY_DIALOG_INGRESS_INTERNAL_GCLB,
  LABEL_STATUS,
  accDepDeploysCount,
  accDepRevisionsCount,
} from '../../copy.ts';

const SPLIT_BREAKPOINT_PX = 960;
const REV_GRID_COLS = 'grid-cols-[minmax(0,1fr)_88px_100px]';

/** A deploy from here: newest first on Started's first press. */
const DEPLOY_COLUMNS: readonly TableColumn<DeployHistoryEntry>[] = [
  { key: 'status', label: LABEL_STATUS, value: (h) => (h.status === 'failed' ? 1 : 0), descendingFirst: true },
  { key: 'started', label: ADK_DEPLOY_COL_STARTED, value: (h) => Date.parse(h.startedAt), descendingFirst: true },
  { key: 'took', label: ADK_DEPLOY_COL_TOOK, numeric: true, value: (h) => Date.parse(h.finishedAt) - Date.parse(h.startedAt), descendingFirst: true },
  { key: 'commit', label: ADK_DEPLOY_COL_COMMIT, shrink: true, value: (h) => h.source?.commit ?? null },
];
const NEWEST_FIRST = { key: 'started', descending: true } as const;

type RevisionStateKind = 'failed' | 'pending' | 'retired' | 'serving' | 'ready';

const revisionStateKind = (r: DeploymentRevision): RevisionStateKind => {
  if (r.ready === false || r.state === 'failed') return 'failed';
  if (r.state === 'pending') return 'pending';
  if (r.state === 'retired') return 'retired';
  if (r.trafficPercent > 0 || r.state === 'serving') return 'serving';
  return 'ready';
};

const formatIdentityType = (raw: string): string => {
  const norm = raw.trim().toLowerCase();
  if (norm === 'agent_identity') return ACC_DEP_REV_IDENTITY_AGENT;
  if (norm === 'service_account') return ACC_DEP_REV_IDENTITY_SA;
  return raw;
};

const formatIngress = (raw: string): string => {
  const norm = raw.trim().toLowerCase();
  if (norm === 'all' || norm === 'ingress_traffic_all') return ADK_DEPLOY_DIALOG_INGRESS_ALL;
  if (norm === 'internal' || norm === 'ingress_traffic_internal_only') return ADK_DEPLOY_DIALOG_INGRESS_INTERNAL;
  if (norm === 'internal-and-cloud-load-balancing' || norm === 'ingress_traffic_internal_load_balancer') {
    return ADK_DEPLOY_DIALOG_INGRESS_INTERNAL_GCLB;
  }
  if (norm === 'psc') return ACC_DEP_REV_INGRESS_PSC;
  return raw;
};

const DetailSectionHeader: React.FC<{ title: string; action?: React.ReactNode }> = ({ title, action }) =>
  action ? (
    <div className="mb-2 flex items-center justify-between gap-3">
      <h4 className="body-medium-emphasized text-ui-on-surface">{title}</h4>
      {action}
    </div>
  ) : (
    <h4 className="body-medium-emphasized text-ui-on-surface mb-2">{title}</h4>
  );

const KeyChipList: React.FC<{ keys: readonly string[]; dataKind: string }> = ({ keys, dataKind }) => (
  <div data-revision-keys={dataKind} className="flex flex-wrap gap-1.5">
    {keys.map((key) => (
      <span
        key={key}
        className={cn(
          'inline-flex items-center rounded-small px-2 py-0.5 text-ui-on-surface',
          ACC_CARD_INSET_FILL,
          ACC_CARD_EDGE,
        )}
      >
        <Mono>{key}</Mono>
      </span>
    ))}
  </div>
);

const RevisionDetailPane: React.FC<{
  id: string;
  revision: DeploymentRevision;
  showBack?: boolean;
  onBack?: () => void;
  onOpenLogs?: (revisionName: string) => void;
}> = ({ id, revision, showBack, onBack, onOpenLogs }) => {
  const hasCompute =
    revision.cpu != null ||
    revision.memory != null ||
    revision.minInstances != null ||
    revision.maxInstances != null ||
    revision.concurrency != null ||
    revision.timeout != null ||
    revision.port != null;
  const hasSecurity =
    revision.serviceAccount != null || revision.identityType != null || revision.ingress != null;
  const envKeys = revision.envKeys ?? [];
  const secretKeys = revision.secretKeys ?? [];
  const hasEnv = envKeys.length > 0 || secretKeys.length > 0;
  const hasGeneralMeta = Boolean(revision.deployedBy || revision.image || revision.framework);
  const showGeneral = hasGeneralMeta || (!hasCompute && !hasSecurity && !hasEnv);
  const firstSection = showGeneral ? 'general' : hasCompute ? 'compute' : hasSecurity ? 'security' : 'env';
  const viewLogsButton = onOpenLogs ? (
    <Button id={`${id}-rev-view-logs`} {...ACC_CARD_BUTTON} onClick={() => onOpenLogs(revision.name)}>
      {ACC_DEP_REVISIONS_VIEW_LOGS}
    </Button>
  ) : undefined;

  return (
    <div data-revision-detail={revision.name} className="flex min-h-0 min-w-0 flex-1 flex-col">
      {showBack && onBack && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[color:var(--acc-card-edge)] px-5 py-3">
          <div className="flex min-w-0 flex-col gap-1">
            <Button id={`${id}-rev-back`} variant="on-surface" size="ui-small" className="self-start -ms-2" onClick={onBack}>
              <Icon size={16}>arrow_back</Icon>
              {ACC_DEP_REVISIONS_BACK}
            </Button>
            <h3 data-revision-detail-title="" className="title-small truncate text-ui-on-surface">
              <Mono>{revision.name}</Mono>
            </h3>
          </div>
          {viewLogsButton}
        </div>
      )}
      <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-5 py-5">
        {showGeneral && (
          <section>
            <DetailSectionHeader
              title={ACC_DEP_REV_SECTION_GENERAL}
              action={!showBack && firstSection === 'general' ? viewLogsButton : undefined}
            />
            <FactList>
              {revision.deployedBy && (
                <Fact label={ACC_DEP_REV_DEPLOYED_BY} data="deployed-by">
                  {revision.deployedBy}
                </Fact>
              )}
              {revision.image && (
                <Fact label={ACC_DEP_REV_IMAGE}>
                  <CopyableValue
                    value={revision.image}
                    mono
                    copyLabel={ACC_DEP_COPY_IMAGE}
                    copiedLabel={ACC_DEP_IMAGE_COPIED}
                  />
                </Fact>
              )}
              {revision.framework && <Fact label={ACC_DEP_REV_FRAMEWORK}>{revision.framework}</Fact>}
              {!hasGeneralMeta && (
                <Fact label={ACC_DEP_REV_TRAFFIC}>
                  <span className={cn('tabular-nums', revision.trafficPercent > 0 ? 'text-ui-on-surface' : 'text-ui-on-surface-variant')}>
                    {`${revision.trafficPercent}%`}
                  </span>
                </Fact>
              )}
            </FactList>
          </section>
        )}

        {hasCompute && (
          <section>
            <DetailSectionHeader
              title={ACC_DEP_REV_SECTION_COMPUTE}
              action={!showBack && firstSection === 'compute' ? viewLogsButton : undefined}
            />
            <FactList>
              {revision.cpu != null && <Fact label={ACC_DEP_REV_CPU}>{revision.cpu}</Fact>}
              {revision.memory != null && <Fact label={ACC_DEP_REV_MEMORY}>{revision.memory}</Fact>}
              {revision.minInstances != null && (
                <Fact label={ACC_DEP_REV_MIN_INSTANCES}>
                  <span className="tabular-nums">{String(revision.minInstances)}</span>
                </Fact>
              )}
              {revision.maxInstances != null && (
                <Fact label={ACC_DEP_REV_MAX_INSTANCES}>
                  <span className="tabular-nums">{String(revision.maxInstances)}</span>
                </Fact>
              )}
              {revision.concurrency != null && (
                <Fact label={ACC_DEP_REV_CONCURRENCY}>
                  <span className="tabular-nums">{String(revision.concurrency)}</span>
                </Fact>
              )}
              {revision.timeout != null && <Fact label={ACC_DEP_REV_TIMEOUT}>{revision.timeout}</Fact>}
              {revision.port != null && (
                <Fact label={ACC_DEP_REV_PORT}>
                  <span className="tabular-nums">{String(revision.port)}</span>
                </Fact>
              )}
            </FactList>
          </section>
        )}

        {hasSecurity && (
          <section>
            <DetailSectionHeader
              title={ACC_DEP_REV_SECTION_SECURITY}
              action={!showBack && firstSection === 'security' ? viewLogsButton : undefined}
            />
            <FactList>
              {revision.serviceAccount != null && (
                <Fact label={ACC_DEP_REV_SERVICE_ACCOUNT}>
                  <CopyableValue
                    value={revision.serviceAccount}
                    mono
                    copyLabel={ACC_DEP_COPY_SA}
                    copiedLabel={ACC_DEP_SA_COPIED}
                  />
                </Fact>
              )}
              {revision.identityType != null && (
                <Fact label={ACC_DEP_REV_IDENTITY_TYPE}>{formatIdentityType(revision.identityType)}</Fact>
              )}
              {revision.ingress != null && (
                <Fact label={ACC_DEP_REV_INGRESS}>{formatIngress(revision.ingress)}</Fact>
              )}
            </FactList>
          </section>
        )}

        {hasEnv && (
          <section>
            <DetailSectionHeader
              title={ACC_DEP_REV_SECTION_ENV}
              action={!showBack && firstSection === 'env' ? viewLogsButton : undefined}
            />
            <FactList>
              {envKeys.length > 0 && (
                <Fact label={ACC_DEP_REV_ENV_KEYS}>
                  <KeyChipList keys={envKeys} dataKind="env" />
                </Fact>
              )}
              {secretKeys.length > 0 && (
                <Fact label={ACC_DEP_REV_SECRET_KEYS}>
                  <KeyChipList keys={secretKeys} dataKind="secret" />
                </Fact>
              )}
            </FactList>
          </section>
        )}
      </div>
    </div>
  );
};

const SKELETON_ROWS = [0, 1, 2] as const;

const RevisionsLoadingSkeleton: React.FC<{ id: string }> = ({ id }) => (
  <SectionHeader id={`${id}-revisions-section`} title={ACC_DEP_TAB_REVISIONS}>
    <div id={`${id}-revisions-loading`} role="status" aria-label={ACC_DEP_REVISIONS_LOADING} className="min-w-0">
      <Split
        id={`${id}-revisions-split-loading`}
        label={ACC_DEP_REVISIONS_SPLIT_LABEL}
        panes="cards"
        min={280}
        max={460}
        defaultSize={340}
        secondaryMin={420}
        primary={
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            <div className="flex items-center gap-2 border-b border-[color:var(--acc-card-edge)] px-3 py-2.5">
              <Icon size={16} className="shrink-0 text-ui-on-surface-variant" aria-hidden>
                filter_list
              </Icon>
              <span className="body-medium text-ui-on-surface-variant">{ACC_DEP_REVISIONS_FILTER_PLACEHOLDER}</span>
            </div>
            <div
              data-revisions-columns=""
              className={cn(
                'grid items-center gap-2.5 border-b border-[color:var(--acc-card-edge)] bg-ui-surface-dim px-3 py-2',
                REV_GRID_COLS,
              )}
            >
              <span className="body-small text-ui-on-surface-variant">{ACC_DEP_REV_COL_REVISION}</span>
              <span className="text-right body-small text-ui-on-surface-variant">{ACC_DEP_REV_COL_TRAFFIC}</span>
              <span className="text-right body-small whitespace-nowrap text-ui-on-surface-variant">{ACC_DEP_REV_COL_DEPLOYED}</span>
            </div>
            <ul className="divide-y divide-[color:var(--acc-card-edge)]">
              {SKELETON_ROWS.map((rowIndex) => (
                <li key={rowIndex} className={cn('grid items-center gap-2.5 px-3 py-2.5', REV_GRID_COLS)}>
                  <SkeletonLine width={boneWidth(128, rowIndex, 0)} delay={rowIndex * 40} className="body-medium" />
                  <SkeletonLine width={32} delay={rowIndex * 40 + 40} className="justify-end body-small" />
                  <SkeletonLine width={boneWidth(72, rowIndex, 2)} delay={rowIndex * 40 + 80} className="justify-end body-small" />
                </li>
              ))}
            </ul>
          </div>
        }
        secondary={
          <div className="flex min-h-0 min-w-0 flex-1 flex-col px-5 py-5">
            <div className="flex min-h-0 flex-1 flex-col gap-6">
              <section>
                <DetailSectionHeader
                  title={ACC_DEP_REV_SECTION_GENERAL}
                  action={<SkeletonCardButton width={68} delay={120} />}
                />
                <FactList>
                  <Fact label={ACC_DEP_REV_IMAGE}>
                    <SkeletonLine width="75%" className="body-medium" />
                  </Fact>
                  <Fact label={ACC_DEP_REV_FRAMEWORK}>
                    <SkeletonLine width={84} delay={60} className="body-medium" />
                  </Fact>
                </FactList>
              </section>
              <section>
                <DetailSectionHeader title={ACC_DEP_REV_SECTION_COMPUTE} />
                <FactList>
                  <Fact label={ACC_DEP_REV_CPU}>
                    <SkeletonLine width={28} delay={120} className="body-medium" />
                  </Fact>
                  <Fact label={ACC_DEP_REV_MEMORY}>
                    <SkeletonLine width={44} delay={160} className="body-medium" />
                  </Fact>
                </FactList>
              </section>
            </div>
          </div>
        }
      />
    </div>
  </SectionHeader>
);

/**
 * Master-detail Revisions explorer for a deployment using SDK `Split` (`panes="cards"`) at >= 960px and
 * in-place list/detail drill-in below 960px. Rendered directly inside Overview when revisions are present.
 */
export const DeploymentRevisionsSection: React.FC<{
  deployment: Deployment;
  revisions: readonly DeploymentRevision[];
  loading?: boolean;
  onOpenLogs?: (revisionName?: string | null) => void;
}> = ({ deployment, revisions, loading = false, onOpenLogs }) => {
  const id = `adk-deployment-${deployment.id}`;
  const containerRef = useRef<HTMLDivElement>(null);
  const [containerWidth, setContainerWidth] = useState(0);
  const [filter, setFilter] = useState('');
  const [sortDesc, setSortDesc] = useState(true);
  const [pickedName, setPickedName] = useState<string | null>(null);
  const [narrowOpen, setNarrowOpen] = useState(false);

  const query = filter.trim().toLowerCase();
  const filtered = useMemo(() => {
    const matching = query
      ? revisions.filter(
          (r) =>
            r.name.toLowerCase().includes(query) ||
            (r.deployedBy ?? '').toLowerCase().includes(query) ||
            (r.image ?? '').toLowerCase().includes(query),
        )
      : [...revisions];
    return matching
      .map((item, idx) => ({ item, idx, ts: Date.parse(item.createTime ?? '') || 0 }))
      .sort((a, b) => {
        if (a.ts === b.ts) return a.idx - b.idx;
        return sortDesc ? b.ts - a.ts : a.ts - b.ts;
      })
      .map((x) => x.item);
  }, [revisions, query, sortDesc]);

  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => setContainerWidth(el.clientWidth);
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [revisions.length]);

  const narrow = containerWidth > 0 && containerWidth < SPLIT_BREAKPOINT_PX;
  const selected = useMemo(
    () =>
      revisions.find((r) => r.name === pickedName) ??
      filtered[0] ??
      revisions[0] ??
      null,
    [revisions, filtered, pickedName],
  );

  if (revisions.length === 0) {
    return loading ? <RevisionsLoadingSkeleton id={id} /> : null;
  }

  const selectRevision = (name: string) => {
    setPickedName(name);
    if (narrow) setNarrowOpen(true);
  };

  const listPane = (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex items-center gap-2 border-b border-[color:var(--acc-card-edge)] px-3 py-2.5">
        <Icon size={16} className="shrink-0 text-ui-on-surface-variant">
          filter_list
        </Icon>
        <input
          id={`${id}-revisions-filter`}
          type="search"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder={ACC_DEP_REVISIONS_FILTER_PLACEHOLDER}
          aria-label={ACC_DEP_REVISIONS_FILTER_PLACEHOLDER}
          className="w-full min-w-0 bg-transparent body-medium text-ui-on-surface placeholder:text-ui-on-surface-variant focus:outline-none"
        />
      </div>
      <div
        data-revisions-columns=""
        className={cn(
          'grid items-center gap-2.5 border-b border-[color:var(--acc-card-edge)] bg-ui-surface-dim px-3 py-2',
          REV_GRID_COLS,
        )}
      >
        <span className="body-small text-ui-on-surface-variant">{ACC_DEP_REV_COL_REVISION}</span>
        <span className="text-right body-small text-ui-on-surface-variant">{ACC_DEP_REV_COL_TRAFFIC}</span>
        <button
          type="button"
          id={`${id}-revisions-sort-deployed`}
          onClick={() => setSortDesc((d) => !d)}
          aria-label={ACC_DEP_REV_SORT_DEPLOYED}
          className="inline-flex items-center justify-end gap-0.5 whitespace-nowrap body-small text-ui-on-surface-variant transition-colors hover:text-ui-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ui-on-surface focus-visible:rounded-extra-small"
        >
          <span>{ACC_DEP_REV_COL_DEPLOYED}</span>
          <Icon size={16}>{sortDesc ? 'arrow_downward' : 'arrow_upward'}</Icon>
        </button>
      </div>
      {filtered.length === 0 ? (
        <p className={cn(ACC_CARD_MUTED, 'px-4 py-4')}>{ACC_DEP_REVISIONS_NO_MATCH}</p>
      ) : (
        <ul className="divide-y divide-[color:var(--acc-card-edge)] overflow-y-auto">
          {filtered.map((r) => {
            const isSelected = selected?.name === r.name;
            const kind = revisionStateKind(r);
            return (
              <li key={r.name}>
                <button
                  type="button"
                  id={`${id}-revision-${r.name}`}
                  data-revision={r.name}
                  data-revision-state={kind}
                  aria-pressed={isSelected}
                  onClick={() => selectRevision(r.name)}
                  className={cn(
                    'ui-state-layer relative grid w-full items-center gap-2.5 px-3 py-2.5 text-left transition-colors',
                    REV_GRID_COLS,
                    isSelected &&
                      "bg-ui-state-hover before:pointer-events-none before:absolute before:inset-y-0 before:start-0 before:w-0.5 before:bg-[color:var(--sys-color-accent-fixed)] before:content-['']",
                  )}
                >
                  <span className="min-w-0 truncate body-medium text-ui-on-surface">
                    <TruncatedText text={r.name} focusable={false} />
                  </span>
                  <span className="inline-flex items-center justify-end gap-1.5 whitespace-nowrap text-right body-small tabular-nums">
                    {kind === 'failed' ? (
                      <>
                        <span aria-hidden className="size-2 shrink-0 rounded-full bg-ui-error" />
                        <span className="text-ui-error">{ACC_DEP_REVISION_NOT_READY}</span>
                      </>
                    ) : kind === 'pending' ? (
                      <>
                        <span aria-hidden className="size-2 shrink-0 animate-pulse rounded-full bg-ui-warning motion-reduce:animate-none" />
                        <span className="text-ui-on-surface-variant">{ACC_DEP_REV_PENDING}</span>
                      </>
                    ) : kind === 'retired' ? (
                      <span className="text-ui-on-surface-variant">{ACC_DEP_REV_RETIRED}</span>
                    ) : (
                      <span className={r.trafficPercent > 0 ? 'text-ui-on-surface' : 'text-ui-on-surface-variant'}>
                        {`${r.trafficPercent}%`}
                      </span>
                    )}
                  </span>
                  <span className="truncate text-right body-small tabular-nums text-ui-on-surface-variant">
                    {relativeTime(r.createTime) || ACC_AGENT_STAT_NONE}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );

  return (
    <SectionHeader
      id={`${id}-revisions-section`}
      title={ACC_DEP_TAB_REVISIONS}
      count={revisions.length}
      countLabel={accDepRevisionsCount(revisions.length)}
    >
      <div id={`${id}-revisions`} ref={containerRef} data-deployment-revisions="" className="min-w-0">
        {narrow ? (
          <SectionCard id={`${id}-revisions-mobile`} innerClassName="overflow-hidden p-0">
            {narrowOpen && selected ? (
              <RevisionDetailPane
                id={id}
                revision={selected}
                showBack
                onBack={() => setNarrowOpen(false)}
                onOpenLogs={onOpenLogs}
              />
            ) : (
              listPane
            )}
          </SectionCard>
        ) : (
          <Split
            id={`${id}-revisions-split`}
            label={ACC_DEP_REVISIONS_SPLIT_LABEL}
            panes="cards"
            min={280}
            max={460}
            defaultSize={340}
            secondaryMin={420}
            primary={listPane}
            secondary={
              selected ? (
                <RevisionDetailPane
                  id={id}
                  revision={selected}
                  onOpenLogs={onOpenLogs}
                />
              ) : null
            }
          />
        )}
      </div>
    </SectionHeader>
  );
};

/** The deploys from here, newest first: shown only when there are two or more (Overview's Last deploy names one). */
export const DeploymentDeploysSection: React.FC<{ deployment: Deployment; deploys: readonly DeployHistoryEntry[] }> = ({ deployment, deploys }) => {
  const id = `adk-deployment-${deployment.id}`;
  const reasonKey = failureReasonOf(deployment, deploys) && deploys[0] ? deployKey(deploys[0]) : null;
  const { tableRef, ...parts } = useTable({ id: 'adk-deployment-deploys', columns: DEPLOY_COLUMNS, rows: deploys, rowKey: deployKey, initialSort: NEWEST_FIRST });
  const table = { ...parts, tableRef };
  if (deploys.length < 2) return null;
  return (
    <TableSection id={`${id}-deploys-section`} title={ACC_DEP_DEPLOYS_TITLE} count={deploys.length} countLabel={accDepDeploysCount}>
      <SectionCard id={`${id}-deploys-card`}>
        <ScrollX>
          <table ref={tableRef} id={`${id}-deploys`} aria-label={ACC_DEP_DEPLOYS_TITLE} {...tableLayout(parts.widths)}>
            <ColGroup columns={parts.widths} />
            <TableHead id={`${id}-deploys`} table={table} />
            <tbody>
              {parts.rows.map((h, i) => {
                // A failed deploy's reason rides on its status (Overview's Last deploy says the newest one's).
                const message = h.status === 'failed' && h.message && deployKey(h) !== reasonKey ? h.message : undefined;
                return (
                  <DataTableRow key={deployKey(h)} hoverLayer={false} divider={i < parts.rows.length - 1}>
                    {parts.columns.map((c) => (
                      <DataTableCell key={c.key} data-col={c.key} numeric={c.numeric} className="whitespace-nowrap">
                        {c.key === 'status' ? (
                          <Tooltip content={message} disabled={!message} placement="top">
                            <span data-deploy-reason-tip={message ? '' : undefined}>
                              <DeployStatus status={h.status} />
                              {message && <span className="sr-only">{`: ${message}`}</span>}
                            </span>
                          </Tooltip>
                        ) : c.key === 'started' ? (
                          relativeTime(h.startedAt)
                        ) : c.key === 'took' ? (
                          <span className="tabular-nums">{deployLength(h)}</span>
                        ) : h.source ? (
                          <span data-deploy-source="" className={ACC_CELL_TRUNCATE}>
                            <DeploySource source={h.source} plain />
                          </span>
                        ) : (
                          ACC_AGENT_STAT_NONE
                        )}
                      </DataTableCell>
                    ))}
                  </DataTableRow>
                );
              })}
            </tbody>
          </table>
        </ScrollX>
      </SectionCard>
    </TableSection>
  );
};

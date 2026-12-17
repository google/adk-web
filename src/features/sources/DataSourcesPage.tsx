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
 * Data sources page (`source-status/v1`): every metric source and signal producer as an object card:
 * its name, its readiness as the corner dot, its requirements as a checklist whose hover cards hold who acts, the cost
 * and the links, and the setup dialog as its one CTA. The cards are one connected group
 * whose last card fills a short last row. The title names the project in its own style and no lead
 * line sits under it.
 */
import React, { useCallback, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ObjectCard, ObjectCardGallery, ObjectCardGallerySkeleton } from '../../sdk/patterns/object-card/ObjectCard.tsx';
import { AsyncSurface } from '../../platform/asyncState/index.ts';
import { useCloudStatus } from '../../platform/core/state.ts';
import { Freshness, PageFrame, PillSelect, Section } from '../../platform/shared/PageFrame.tsx';
import { useCapabilities } from '../../platform/shared/capabilitiesStore.ts';
import { CloudConnectionCard } from './CloudConnectionCard.tsx';
import { SourceSetupDialog } from './SourceSetupDialog.tsx';
import { getSourcesTransport, type SourceStatusEntry, type SourceStatusValue, type SourcesTransport } from './sourcesApi.ts';
import { requirementItem, sourceCtaLabel, sourceStatus, sourceSummary } from './sourceCard.ts';
import {
  ACC_SOURCES_CHECK_AGAIN,
  ACC_SOURCES_EMPTY,
  ACC_SOURCES_FILTER_ALL,
  ACC_SOURCES_FILTER_NEEDS_SETUP,
  ACC_SOURCES_FILTER_NO_ACCESS,
  ACC_SOURCES_FILTER_OFF,
  ACC_SOURCES_FILTER_READY,
  ACC_SOURCES_FILTER_UNAVAILABLE,
  ACC_SOURCES_LOADING,
  ACC_SOURCES_NOTES_SECTION,
  ACC_SOURCES_PAGE_LEAD,
  ACC_SOURCES_PAGE_TITLE,
} from '../../copy/sources.ts';

type StatusFilter = 'all' | SourceStatusValue;

/**
 * The narrowest a source card gets before the group drops a column: two across the page's 1152px column, one in a
 * narrow canvas, so a requirement's name keeps one line in most cards.
 */
const SOURCE_CARD_MIN = 440;

/** The sources as one connected group: 4px seams, small corners inside, the last card filling a short last row. */
const SourceGallery: React.FC<{
  entries: readonly SourceStatusEntry[];
  readOnly: boolean;
  onSetUp: (id: string) => void;
}> = ({ entries, readOnly, onSetUp }) => (
  <ObjectCardGallery id="acc-sources-list" count={entries.length} minWidth={SOURCE_CARD_MIN}>
    {({ index, className, style }) => {
      const entry = entries[index];
      return (
        <ObjectCard
          key={entry.id}
          id={`acc-source-card-${entry.id}`}
          title={entry.label}
          summary={sourceSummary(entry)}
          status={sourceStatus(entry)}
          items={entry.requirements.map(requirementItem)}
          cta={{ id: `acc-source-setup-${entry.id}`, label: sourceCtaLabel(entry, readOnly), onClick: () => onSetUp(entry.id) }}
          className={className}
          style={style}
          dataAttributes={{ 'data-source-status': entry.status }}
        />
      );
    }}
  </ObjectCardGallery>
);

export interface DataSourcesPageProps {
  project?: string;
  transport?: SourcesTransport;
}

export const DataSourcesPage: React.FC<DataSourcesPageProps> = ({ project, transport }) => {
  const { canWrite } = useCapabilities();
  const readOnly = !canWrite;
  const activeTransport = transport ?? getSourcesTransport();
  const cloudStatus = useCloudStatus();
  const refreshNextRef = useRef(false);
  const [filter, setFilter] = useState<StatusFilter>('all');
  const [activeSourceId, setActiveSourceId] = useState<string | null>(null);

  const effectiveProject = project ?? (cloudStatus.data?.connected ? (cloudStatus.data.project ?? undefined) : undefined);
  const shouldLoadSources = Boolean(project) || Boolean(cloudStatus.data?.connected);

  const query = useQuery({
    queryKey: ['acc', 'sources', effectiveProject ?? ''],
    enabled: shouldLoadSources,
    queryFn: ({ signal }) => {
      const refresh = refreshNextRef.current;
      refreshNextRef.current = false;
      return activeTransport.getSources({ project: effectiveProject, refresh, signal });
    },
  });

  const refreshSources = useCallback(async () => {
    if (!shouldLoadSources) {
      await cloudStatus.refetch();
      return;
    }
    refreshNextRef.current = true;
    await query.refetch();
  }, [shouldLoadSources, cloudStatus, query]);

  const doc = shouldLoadSources ? query.data : undefined;
  const activeSource: SourceStatusEntry | null = useMemo(
    () => doc?.sources.find((s) => s.id === activeSourceId) ?? null,
    [doc, activeSourceId],
  );

  const filterOptions: { value: StatusFilter; label: string }[] = [
    { value: 'all', label: ACC_SOURCES_FILTER_ALL },
    { value: 'ready', label: ACC_SOURCES_FILTER_READY },
    { value: 'needs_setup', label: ACC_SOURCES_FILTER_NEEDS_SETUP },
    { value: 'no_access', label: ACC_SOURCES_FILTER_NO_ACCESS },
    { value: 'unavailable', label: ACC_SOURCES_FILTER_UNAVAILABLE },
    { value: 'off', label: ACC_SOURCES_FILTER_OFF },
  ];

  return (
    <PageFrame
      id="acc-sources"
      title={ACC_SOURCES_PAGE_TITLE}
      scopeLabel={doc?.project ?? effectiveProject ?? undefined}
      actions={
        <Freshness
          id="acc-sources"
          updatedAt={shouldLoadSources ? query.dataUpdatedAt : cloudStatus.dataUpdatedAt}
          refreshing={shouldLoadSources ? query.isFetching : cloudStatus.isFetching}
          disableWhileRefreshing
          onRefresh={() => void refreshSources()}
        />
      }
      controls={
        shouldLoadSources ? (
          <PillSelect<StatusFilter>
            id="acc-sources-filter"
            label={ACC_SOURCES_FILTER_ALL}
            value={filter}
            options={filterOptions}
            onChange={setFilter}
          />
        ) : undefined
      }
    >
      <div className="flex flex-col gap-4">
        <CloudConnectionCard />
        {shouldLoadSources && (
          <AsyncSurface
            id="acc-sources-surface"
            resetKey={effectiveProject ?? ''}
            source={{
              data: doc,
              isPending: query.isPending,
              error: query.error,
              retry: () => void refreshSources(),
            }}
            isEmpty={(d) => d.sources.length === 0}
            loading={{ label: ACC_SOURCES_LOADING, shape: 'cards', skeleton: <ObjectCardGallerySkeleton id="acc-sources-skeleton" count={6} items={3} minWidth={SOURCE_CARD_MIN} /> }}
            empty={{
              scene: 'extensions',
              scope: 'page',
              title: ACC_SOURCES_EMPTY,
              body: ACC_SOURCES_PAGE_LEAD,
              action: { label: ACC_SOURCES_CHECK_AGAIN, onClick: () => void refreshSources() },
            }}
          >
            {(readyDoc) => {
              const filtered = filter === 'all' ? readyDoc.sources : readyDoc.sources.filter((s) => s.status === filter);
              return (
                <>
                  {filtered.length === 0 ? (
                    <p id="acc-sources-empty" className="body-medium text-ui-on-surface-variant">
                      {ACC_SOURCES_EMPTY}
                    </p>
                  ) : (
                    <SourceGallery entries={filtered} readOnly={readOnly} onSetUp={setActiveSourceId} />
                  )}

                  {readyDoc.notes.length > 0 && (
                    <Section id="acc-sources-notes" title={ACC_SOURCES_NOTES_SECTION}>
                      <ul className="flex flex-col gap-1 body-small text-ui-on-surface-variant">
                        {readyDoc.notes.map((note, idx) => (
                          <li key={`${idx}-${note}`}>{note}</li>
                        ))}
                      </ul>
                    </Section>
                  )}
                </>
              );
            }}
          </AsyncSurface>
        )}
      </div>

      {activeSource && (
        <SourceSetupDialog
          open={true}
          onClose={() => setActiveSourceId(null)}
          entry={activeSource}
          project={doc?.project ?? effectiveProject}
          transport={activeTransport}
          onCheckAgain={refreshSources}
        />
      )}
    </PageFrame>
  );
};

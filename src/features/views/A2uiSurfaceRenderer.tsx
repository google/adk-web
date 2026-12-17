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
 * The A2UI side of a view (`features/views/ViewCanvas.tsx`): the surface store and data binding a view's board and
 * block sections read (`ViewSurfaceProvider`, ported from the retired custom-view page), and the body of an A2UI block
 * section (`A2uiOperationalBlockBody`). A section's title line is its `HomeGroup`'s; nothing here draws a header.
 */
import React, { createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { cn } from '../../lib/utils.ts';
import { SectionCard } from '../../ui/shared/calm/SectionCard.tsx';
import { ACC_CARD, ACC_CARD_TITLE } from '../../ui/shared/card.ts';
import { useAppNavigate } from '../../platform/core/state.ts';
import {
  createA2uiSurfaceStore,
  getAtPointer,
  viewSpecToA2uiSurface,
  type A2uiOperationalBlockData,
  type A2uiSurfaceStore,
  type DataSourceDescriptor,
  type DataSourceId,
  type DataSourceReading,
} from '../../platform/a2ui/index.ts';
import {
  findDataSourceMeasure,
  resolveHubQueryTarget,
  useSurfaceDataBinding,
} from '../../platform/datasources/index.ts';
import {
  OPERATIONAL_SECTION_CATALOG,
  agentDrillTarget,
  type A2uiBlockSectionSpec,
  type OperationalSectionType,
  type ViewSectionSpec,
  type ViewSpec,
} from '../../platform/views/index.ts';
import {
  ACC_VIEW_BLOCK_CLIENTS_LABEL,
  ACC_VIEW_BLOCK_EMPTY,
  ACC_VIEW_BLOCK_HUB_LABEL,
  ACC_VIEW_SECTION_EXTENSION,
  ACC_VIEW_WIDGET_LOADING,
} from '../../copy.ts';
import {
  ConnectionsBody,
  KeyValueBody,
  MeterBody,
  NoticeBody,
  TimelineBody,
  formatMeterValue,
  resolveMeterProgress,
} from './widgets/A2uiCardWidgets.tsx';

const NO_DESCRIPTORS: readonly DataSourceDescriptor[] = [];

const OP_SECTION_TITLES = new Map<OperationalSectionType, string>(
  OPERATIONAL_SECTION_CATALOG.map((entry) => [entry.type, entry.label]),
);

/** A section's name: its own title, else its type's (a block: its measure's label). */
export function labelForSection(
  section: ViewSectionSpec,
  descriptors: readonly DataSourceDescriptor[] = NO_DESCRIPTORS,
): string {
  if (section.type === 'board') return section.title;
  if (section.type === 'a2ui_block') {
    if (section.title) return section.title;
    const match = section.source
      ? findDataSourceMeasure(descriptors, section.source, section.measure ?? '')
      : undefined;
    return match?.measure.label ?? section.component;
  }
  if (section.type === 'extension_module') {
    return section.title ?? `${ACC_VIEW_SECTION_EXTENSION}: ${section.extensionId}`;
  }
  return section.title ?? OP_SECTION_TITLES.get(section.type) ?? section.type;
}

/** Whether a section reads the view's A2UI surface (a board's cards, a block's reading). */
export const readsViewSurface = (section: ViewSectionSpec): boolean =>
  section.type === 'board' || section.type === 'a2ui_block';

interface ViewSurfaceValue {
  store: A2uiSurfaceStore;
  descriptors: readonly DataSourceDescriptor[];
  loadingSources: ReadonlySet<DataSourceId>;
  view: ViewSpec;
}

const ViewSurfaceContext = createContext<ViewSurfaceValue | null>(null);

/** The view's surface, or null outside a `ViewSurfaceProvider` (the section then shows its empty card). */
export const useViewSurface = (): ViewSurfaceValue | null => useContext(ViewSurfaceContext);

/**
 * Compiles a view's board and block sections into one A2UI surface and binds its data sources, once per view
 * (ported from the custom-view page). `enabled` off (the view has no such section): it binds nothing and provides no
 * surface, but stays in place, so the view's first board or block turns it on as a value and mounts nothing under it
 * again.
 */
export const ViewSurfaceProvider: React.FC<{ view: ViewSpec; enabled?: boolean; children: React.ReactNode }> = ({
  view,
  enabled = true,
  children,
}) => {
  const compiled = useMemo(() => viewSpecToA2uiSurface(view), [view]);
  const [store] = useState<A2uiSurfaceStore>(() => createA2uiSurfaceStore(compiled));

  useEffect(() => {
    const cs = compiled.createSurface;
    if (store.getSnapshot().surfaceId !== cs.surfaceId) {
      store.dispatch(compiled);
      return;
    }
    store.dispatch({ updateComponents: { surfaceId: cs.surfaceId, components: cs.components ?? [] } });
    store.dispatch({ updateDataModel: { surfaceId: cs.surfaceId, path: '/scope', value: view.scope } });
  }, [store, compiled, view.scope]);

  const surfaceState = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const queries = useMemo(() => {
    void surfaceState.components;
    return store.extractSurfaceQueries();
  }, [store, surfaceState.components]);

  const binding = useSurfaceDataBinding({
    surfaceId: surfaceState.surfaceId || `view:${view.id}`,
    surface: store,
    queries,
    scope: view.scope,
    enabled,
    catalogActive: false,
  });

  const value = useMemo(
    () => ({ store, descriptors: binding.descriptors, loadingSources: binding.loadingSources, view }),
    [store, binding.descriptors, binding.loadingSources, view],
  );
  return <ViewSurfaceContext.Provider value={enabled ? value : null}>{children}</ViewSurfaceContext.Provider>;
};

function isDataSourceReading(val: unknown): val is DataSourceReading {
  return typeof val === 'object' && val !== null && 'displayValue' in val && 'source' in val;
}

/** An A2UI block section's body: its card, from the view's surface reading or the spec's own data. */
export const A2uiOperationalBlockBody: React.FC<{ viewId: string; section: A2uiBlockSectionSpec }> = ({ viewId, section }) => {
  const navigate = useAppNavigate();
  const surface = useViewSurface();
  const store = surface?.store;
  const descriptors = surface?.descriptors ?? NO_DESCRIPTORS;
  const loadingSources = surface?.loadingSources;
  const pointer = `/data/${section.id}`;
  const liveData = useSyncExternalStore(
    (listener) => (store ? store.subscribePath(pointer, listener) : () => {}),
    () => (store ? getAtPointer(store.getSnapshot().dataModel, pointer) : undefined),
  );
  const measureMatch = section.source
    ? findDataSourceMeasure(descriptors, section.source, section.measure ?? '')
    : undefined;
  const measureLabel = measureMatch?.measure.label ?? section.measure ?? section.component;
  const heading = section.title ?? measureMatch?.measure.label ?? section.component;

  const isSourceLoading = Boolean(
    section.component !== 'Notice' &&
      section.source &&
      loadingSources &&
      (loadingSources.has(section.source) ||
        loadingSources.has(resolveHubQueryTarget(section.source, section.measure ?? '').source)),
  );

  const liveReading = section.component !== 'Notice' && isDataSourceReading(liveData) ? liveData : undefined;
  const staticBlockData =
    !liveReading && liveData && typeof liveData === 'object' && 'kind' in liveData
      ? (liveData as A2uiOperationalBlockData)
      : !liveReading && section.data && 'kind' in section.data
        ? (section.data as unknown as A2uiOperationalBlockData)
        : undefined;

  const hasAgentDrill =
    section.groupBy === 'agent' || Boolean(liveReading?.breakdown?.some((b) => b.agent));
  const onSelectAgent = hasAgentDrill
    ? (agent: string) => {
        const target = agentDrillTarget(section.measure, agent);
        navigate(target.route, target.params);
      }
    : undefined;

  const emptyText =
    liveReading?.loading || isSourceLoading
      ? ACC_VIEW_WIDGET_LOADING
      : liveReading?.unreadReason || ACC_VIEW_BLOCK_EMPTY;

  let cardBody: React.ReactNode;
  if (liveReading) {
    if (section.component === 'Meter') {
      const { pct, targetLabel } = resolveMeterProgress(liveReading.value, liveReading.unit, section.max);
      const detail = liveReading.loading
        ? ACC_VIEW_WIDGET_LOADING
        : liveReading.unreadReason
          ? liveReading.unreadReason
          : liveReading.basisLabel
            ? `${liveReading.basisLabel}, ${targetLabel}`
            : targetLabel;
      cardBody = (
        <div
          id={`${viewId}-${section.id}-card`}
          aria-busy={liveReading.loading || undefined}
          className={cn(ACC_CARD, 'gap-3')}
        >
          <span className={ACC_CARD_TITLE}>{measureLabel}</span>
          <MeterBody
            displayValue={liveReading.displayValue}
            pct={liveReading.hasValue === false ? 0 : pct}
            detail={detail}
            loading={Boolean(liveReading.loading && !liveReading.hasValue)}
          />
        </div>
      );
    } else if (section.component === 'KeyValue') {
      const rows =
        liveReading.breakdown !== undefined
          ? liveReading.breakdown.map((b) => ({
              label: b.label,
              value: b.displayValue,
              target: b.agent ?? b.label,
            }))
          : liveReading.loading && !liveReading.hasValue
            ? []
            : [{ label: measureLabel, value: liveReading.displayValue }];
      cardBody = (
        <SectionCard id={`${viewId}-${section.id}-card`}>
          <KeyValueBody
            rows={rows}
            emptyText={emptyText}
            onSelectItem={liveReading.breakdown !== undefined ? onSelectAgent : undefined}
          />
        </SectionCard>
      );
    } else if (section.component === 'Timeline') {
      const items =
        liveReading.breakdown !== undefined
          ? liveReading.breakdown.map((b) => ({
              title: b.label,
              time: b.displayValue,
              ...(liveReading.basisLabel ? { detail: liveReading.basisLabel } : {}),
              target: b.agent ?? b.label,
            }))
          : liveReading.loading && !liveReading.hasValue
            ? []
            : [
                {
                  title: measureLabel,
                  time: liveReading.displayValue,
                  ...(liveReading.basisLabel ? { detail: liveReading.basisLabel } : {}),
                },
              ];
      cardBody = (
        <SectionCard id={`${viewId}-${section.id}-card`}>
          <TimelineBody
            items={items}
            emptyText={emptyText}
            onSelectItem={liveReading.breakdown !== undefined ? onSelectAgent : undefined}
          />
        </SectionCard>
      );
    } else if (section.component === 'Connections') {
      const targets =
        liveReading.breakdown !== undefined
          ? liveReading.breakdown.map((b) => `${b.label} (${b.displayValue})`)
          : liveReading.loading && !liveReading.hasValue
            ? []
            : [`${measureLabel} (${liveReading.displayValue})`];
      cardBody = (
        <SectionCard id={`${viewId}-${section.id}-card`}>
          <ConnectionsBody
            sources={[ACC_VIEW_BLOCK_CLIENTS_LABEL]}
            via={ACC_VIEW_BLOCK_HUB_LABEL}
            targets={targets}
            emptyText={emptyText}
          />
        </SectionCard>
      );
    } else {
      cardBody = (
        <SectionCard id={`${viewId}-${section.id}-card`}>
          <NoticeBody tone="neutral" text={`${measureLabel}: ${liveReading.displayValue}`} />
        </SectionCard>
      );
    }
  } else if (staticBlockData) {
    if (staticBlockData.kind === 'meter') {
      const { pct, targetLabel } = resolveMeterProgress(
        staticBlockData.value,
        staticBlockData.unit,
        staticBlockData.max,
      );
      cardBody = (
        <div id={`${viewId}-${section.id}-card`} className={cn(ACC_CARD, 'gap-3')}>
          <span className={ACC_CARD_TITLE}>{staticBlockData.label}</span>
          <MeterBody
            displayValue={formatMeterValue(staticBlockData.value, staticBlockData.unit)}
            pct={pct}
            detail={staticBlockData.detail ?? targetLabel}
          />
        </div>
      );
    } else if (staticBlockData.kind === 'kv') {
      cardBody = (
        <SectionCard id={`${viewId}-${section.id}-card`}>
          <KeyValueBody
            rows={staticBlockData.items.map((item) => ({ label: item.label, value: String(item.value) }))}
          />
        </SectionCard>
      );
    } else if (staticBlockData.kind === 'timeline') {
      cardBody = (
        <SectionCard id={`${viewId}-${section.id}-card`}>
          <TimelineBody
            items={staticBlockData.items.map((item) => ({
              title: item.title,
              time: item.time,
              ...(item.detail ? { detail: item.detail } : {}),
            }))}
          />
        </SectionCard>
      );
    } else if (staticBlockData.kind === 'connections') {
      cardBody = (
        <SectionCard id={`${viewId}-${section.id}-card`}>
          <ConnectionsBody
            sources={staticBlockData.sources.map((s) => s.label)}
            via={staticBlockData.via?.label}
            targets={staticBlockData.targets.map((t) => t.label)}
          />
        </SectionCard>
      );
    } else if (staticBlockData.kind === 'notice') {
      cardBody = (
        <SectionCard id={`${viewId}-${section.id}-card`}>
          <NoticeBody tone={staticBlockData.tone} text={staticBlockData.text} />
        </SectionCard>
      );
    } else {
      cardBody = (
        <SectionCard id={`${viewId}-${section.id}-card`}>
          <span className="body-medium text-ui-on-surface-variant">{heading}</span>
        </SectionCard>
      );
    }
  } else {
    cardBody = (
      <SectionCard id={`${viewId}-${section.id}-card`}>
        <p className="body-medium text-ui-on-surface-variant">
          {isSourceLoading ? ACC_VIEW_WIDGET_LOADING : heading}
        </p>
      </SectionCard>
    );
  }

  return <>{cardBody}</>;
};

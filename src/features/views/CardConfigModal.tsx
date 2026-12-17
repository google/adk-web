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
 * WYSIWYG Card Configuration Modal opened from a section's Ghost Card (`mode="add"`) or from Edit on any card in a
 * section (`mode="edit"`). Built on ACC's `FormDialog` (`width={800}`, `keepTop`) with a two-pane responsive layout:
 *
 * - Left pane: custom Module title field at the top, Data source selector (with `sourcesSetupNotice` when a backing
 *   source needs setup), side-by-side Data point and Break down by selectors, and flat tactile Format radiogroup
 *   constrained to `customModuleKinds`. Width and height are resized directly on the page via `CardResizeHandle`.
 * - Right pane: live WYSIWYG preview rendering the real `StatusCard` (plus `CustomModuleFace` for Donut) backed by
 *   `useCustomModuleReadings`, dashed with `"Preview"` in Add mode (`PREVIEW_EDGES`) and solid in Edit mode.
 */
import React, { useCallback, useMemo, useState } from 'react';
import { cn } from '../../lib/utils.ts';
import { Icon } from '../../styles/Icons.tsx';
import { Button } from '../../ui/foundation/Button.tsx';
import { ACC_CARD_EDGE } from '../../ui/shared/card.ts';
import { ACC_FOCUS_RING } from '../../ui/shared/hoverInk.ts';
import { ADD_SLOT_PREVIEW_WORD, PREVIEW_EDGES } from '../../ui/shared/addSlot.ts';
import { FormDialog, FormSelectField, FormTextField, type FieldOption } from '../../platform/shared/fields.tsx';
import { StatusCard } from '../../platform/shared/calm/StatusCard.tsx';
import { useBuilderSources } from '../../platform/metrics/fleetKpis.ts';
import { useHubMetrics } from '../../platform/metrics/useHubMetrics.ts';
import type { A2uiMessage, DataSourceDescriptor, DataSourceId, DataSourceReading, ExtractedSurfaceQuery } from '../../platform/a2ui/index.ts';
import {
  buildDataSourceDescriptors,
  formatDimensionLabel,
  isQueryBackedDataSource,
  normalizeCoreSourceId,
  resolveHubQueryTarget,
  useSurfaceDataBinding,
} from '../../platform/datasources/index.ts';
import { handleEnterKey } from '../../sdk/core/text/index.ts';
import { useRovingFocus } from '../../sdk/react/useRovingFocus.ts';
import {
  CUSTOM_MODULE_GROUP_LABELS,
  CUSTOM_MODULE_KIND_LABELS,
  CUSTOM_MODULE_MEASURES,
  CUSTOM_MODULE_PREVIEW_ID,
  DEFAULT_VIEW_SCOPE,
  availableCustomSources,
  cardSourceOf,
  customModuleBreakdowns,
  customModuleCard,
  customModuleDefaultTitle,
  customModuleKinds,
  customModuleMeasure,
  customModuleMeasureOf,
  customModulePreviewCard,
  customModuleReadFields,
  customModuleStatus,
  defaultCardWidthFor,
  extensionMeasuresOf,
  fitCustomModuleDraft,
  sourcesSetupNotice,
  uniqueCustomModuleTitle,
  useCustomModuleReadings,
  type CustomModuleGroupBy,
  type CustomModuleKind,
  type CustomModuleMeasure,
  type CustomModuleSectionSources,
  type CustomSectionSource,
  type ViewCardKind,
  type ViewCardSpec,
  type ViewCardWidth,
  type ViewMetricId,
  type ViewMetricReading,
  type ViewScope,
} from '../../platform/views/index.ts';
import {
  ACC_ADD_SECTION_PREVIEW_LABEL,
  ACC_CARD_MODAL_ADD_SUBMIT,
  ACC_CARD_MODAL_ADD_TITLE,
  ACC_CARD_MODAL_EDIT_TITLE,
  ACC_CARD_MODAL_FORMAT_LABEL,
  ACC_CARD_MODAL_PREVIEW_LABEL,
  ACC_CARD_MODAL_SAVE_SUBMIT,
  ACC_CARD_MODAL_SOURCE_LABEL,
  ACC_CUSTOM_MODULE_BREAKDOWN,
  ACC_CUSTOM_MODULE_DATA_POINT,
  ACC_CUSTOM_MODULE_TITLE_FIELD,
  BUTTON_CANCEL,
  accCustomModuleDefaultTitle,
  accCustomSectionSourcesSetupNote,
} from '../../copy.ts';
import { useViewSurface } from './A2uiSurfaceRenderer.tsx';
import { CustomModuleFace } from './CustomModuleFace.tsx';

export interface CardConfigModalProps {
  readonly id: string;
  readonly open: boolean;
  readonly mode: 'add' | 'edit';
  readonly onClose: () => void;
  readonly initialCard?: ViewCardSpec | null;
  readonly defaultMeasure?: string;
  readonly defaultWidth?: ViewCardWidth;
  readonly allowedWidths?: readonly ViewCardWidth[];
  readonly takenTitles?: readonly string[];
  readonly sources?: CustomModuleSectionSources;
  readonly viewScope?: ViewScope;
  readonly reported?: boolean;
  readonly descriptors?: readonly DataSourceDescriptor[];
  readonly onSave: (card: ViewCardSpec) => void;
}

const DEFAULT_ALLOWED_WIDTHS: readonly ViewCardWidth[] = [
  'quarter',
  'third',
  'half',
  'two-thirds',
  'three-quarters',
  'full',
];

const NO_CARDS: readonly ViewCardSpec[] = [];
const NO_QUERIES: readonly ExtractedSurfaceQuery[] = [];
const NO_TITLES: readonly string[] = [];

const LEGACY_SOURCE_SET: ReadonlySet<string> = new Set([
  'fleet_metrics',
  'agents',
  'signals',
  'extension_metrics',
]);
const LEGACY_COVERED_DESCRIPTOR_IDS: ReadonlySet<string> = new Set([
  'fleet_metrics',
  'core.agents',
  'core.signals',
  'extension_metrics',
  'extension_panels',
]);
const VIEW_METRIC_ID_SET: ReadonlySet<string> = new Set([
  'spend',
  'tokens',
  'requests',
  'error_rate',
  'failed_requests',
  'latency_p95',
  'active_agents',
  'pass_rate',
  'eval_coverage',
]);

const FORMAT_ICONS: Readonly<Record<CustomModuleKind, string>> = {
  kpi: 'numbers',
  time_series: 'trending_up',
  bar_breakdown: 'bar_chart',
  donut_share: 'data_usage',
  table: 'table_chart',
};

const CHIP_BASE = `ui-state-layer inline-flex h-9 shrink-0 cursor-pointer items-center justify-center rounded-medium body-small text-ui-on-surface transition-colors duration-short3 ease-standard ${ACC_FOCUS_RING}`;
const CHIP_REST = `bg-ui-surface-bright ${ACC_CARD_EDGE}`;
const CHIP_SELECTED = 'bg-ui-accent-container ring-1 ring-inset ring-[color:var(--sys-color-accent-fixed)]';

interface CardFormState {
  readonly source: string;
  readonly draft: {
    readonly measure: string;
    readonly groupBy: string;
    readonly kind: CustomModuleKind;
  };
  readonly width: ViewCardWidth;
  readonly widthLocked: boolean;
  readonly rowSpan: 1 | 2;
  readonly title: string;
}

const isCardGroupBy = (by: string): boolean => by !== 'none' && by !== 'tool' && by !== 'error_type';

const isCustomModuleKind = (kind: ViewCardKind): kind is CustomModuleKind => kind in FORMAT_ICONS;

const toLegacyMetricId = (id: string): ViewMetricId =>
  (VIEW_METRIC_ID_SET.has(id) ? id : 'spend') as ViewMetricId;

const pickerMeasuresOf = (descriptor: DataSourceDescriptor) =>
  descriptor.measures.filter((m) => !m.hiddenInPicker);

function kindsForDescriptorMeasure(
  descriptor: DataSourceDescriptor,
  measureId: string,
  groupBy: string,
): readonly CustomModuleKind[] {
  const measure = descriptor.measures.find((m) => m.id === measureId);
  const raw = (measure?.supportedKinds ?? ['kpi']).filter(isCustomModuleKind);
  const allowed = raw.filter((k) =>
    groupBy === 'none' ? k === 'kpi' || k === 'time_series' : k !== 'kpi' && k !== 'time_series',
  );
  if (allowed.length > 0) return allowed;
  return groupBy === 'none' ? ['kpi'] : ['bar_breakdown', 'table'];
}

function fitDescriptorDraft(
  descriptor: DataSourceDescriptor,
  draft: { readonly measure: string; readonly groupBy: string; readonly kind: ViewCardKind },
): { readonly measure: string; readonly groupBy: string; readonly kind: CustomModuleKind } {
  const visible = pickerMeasuresOf(descriptor);
  const measureMeta =
    descriptor.measures.find((m) => m.id === draft.measure) ?? visible[0] ?? descriptor.measures[0];
  const measure = measureMeta?.id ?? draft.measure;
  const breakdowns = measureMeta?.supportedGroupBy ?? ['none'];
  const groupBy = breakdowns.includes(draft.groupBy) ? draft.groupBy : 'none';
  const kinds = kindsForDescriptorMeasure(descriptor, measure, groupBy);
  const kind = isCustomModuleKind(draft.kind) && kinds.includes(draft.kind) ? draft.kind : (kinds[0] ?? 'kpi');
  return { measure, groupBy, kind };
}

function toViewMetricReading(reading: DataSourceReading, metricId: ViewMetricId): ViewMetricReading {
  return {
    id: metricId,
    provenance: reading.provenance,
    value: reading.value,
    displayValue: reading.displayValue,
    ...(reading.unit ? { unit: reading.unit } : {}),
    ...(reading.deltaText ? { deltaText: reading.deltaText } : {}),
    ...(reading.deltaShort ? { deltaShort: reading.deltaShort } : {}),
    ...(reading.deltaDirection ? { deltaDirection: reading.deltaDirection } : {}),
    ...(reading.upIsGood !== undefined ? { upIsGood: reading.upIsGood } : {}),
    ...(reading.series ? { series: reading.series } : {}),
    ...(reading.breakdown ? { breakdown: reading.breakdown } : {}),
    ...(reading.totalItems !== undefined ? { totalItems: reading.totalItems } : {}),
    basisLabel: reading.basisLabel,
  };
}

function slugForCardId(title: string): string {
  return (
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 24)
      .replace(/-+$/g, '') || 'module'
  );
}

let nextAdrStamp = 0;

function resolveAllowedWidth(
  preferred: ViewCardWidth | undefined,
  allowed: readonly ViewCardWidth[],
  kind: ViewCardKind,
  groupBy: string,
): ViewCardWidth {
  if (preferred && allowed.includes(preferred)) return preferred;
  const fallback = defaultCardWidthFor(kind, groupBy);
  if (allowed.includes(fallback)) return fallback;
  return allowed[0] ?? 'third';
}

function findInitialAdrDescriptor(
  card: Pick<ViewCardSpec, 'source' | 'measure' | 'metric'>,
  extraDescriptors: readonly DataSourceDescriptor[],
): DataSourceDescriptor | undefined {
  if (!card.source && card.metric !== 'pass_rate' && card.metric !== 'eval_coverage') return undefined;
  const rawSource = card.source ?? 'fleet_metrics';
  if (LEGACY_SOURCE_SET.has(rawSource) && card.metric !== 'pass_rate' && card.metric !== 'eval_coverage') {
    return undefined;
  }
  const target = resolveHubQueryTarget(rawSource, card.measure ?? card.metric);
  return extraDescriptors.find(
    (d) => d.id === rawSource || normalizeCoreSourceId(d.id) === target.source,
  );
}

function buildInitialState(input: {
  readonly mode: 'add' | 'edit';
  readonly initialCard?: ViewCardSpec | null;
  readonly defaultMeasure?: string;
  readonly defaultWidth?: ViewCardWidth;
  readonly widths: readonly ViewCardWidth[];
  readonly extras: readonly CustomModuleMeasure[];
  readonly extraDescriptors: readonly DataSourceDescriptor[];
}): CardFormState {
  const { mode, initialCard, defaultMeasure, defaultWidth, widths, extras, extraDescriptors } = input;
  if (mode === 'edit' && initialCard) {
    const adrDesc = findInitialAdrDescriptor(initialCard, extraDescriptors);
    if (adrDesc) {
      const target = resolveHubQueryTarget(
        initialCard.source ?? adrDesc.id,
        initialCard.measure ?? initialCard.metric,
      );
      const draft = fitDescriptorDraft(adrDesc, {
        measure: target.measure,
        groupBy: initialCard.groupBy ?? 'none',
        kind: initialCard.kind,
      });
      const mLabel = adrDesc.measures.find((m) => m.id === draft.measure)?.label ?? draft.measure;
      const autoTitle = accCustomModuleDefaultTitle(
        mLabel,
        draft.groupBy !== 'none' ? formatDimensionLabel(draft.groupBy) : null,
      );
      const customTitle = initialCard.title && initialCard.title !== autoTitle ? initialCard.title : '';
      return {
        source: adrDesc.id,
        draft,
        width: initialCard.width ?? resolveAllowedWidth(undefined, widths, draft.kind, draft.groupBy),
        widthLocked: true,
        rowSpan: initialCard.rowSpan === 2 ? 2 : 1,
        title: customTitle,
      };
    }

    const measure = customModuleMeasureOf(initialCard);
    const groupBy = (initialCard.groupBy ?? 'none') as CustomModuleGroupBy;
    const fitted = fitCustomModuleDraft({ measure, groupBy, kind: initialCard.kind }, extras);
    const draft = {
      measure: fitted.measure,
      groupBy: fitted.groupBy,
      kind: isCustomModuleKind(fitted.kind) ? fitted.kind : 'kpi',
    };
    const source = cardSourceOf(initialCard, extras);
    const autoTitle = customModuleDefaultTitle(draft.measure, draft.groupBy, extras);
    const customTitle = initialCard.title && initialCard.title !== autoTitle ? initialCard.title : '';
    return {
      source,
      draft,
      width: initialCard.width ?? resolveAllowedWidth(undefined, widths, draft.kind, draft.groupBy),
      widthLocked: true,
      rowSpan: initialCard.rowSpan === 2 ? 2 : 1,
      title: customTitle,
    };
  }

  const measureId =
    defaultMeasure && customModuleMeasure(defaultMeasure, extras)
      ? defaultMeasure
      : CUSTOM_MODULE_MEASURES[0]!.id;
  const fitted = fitCustomModuleDraft({ measure: measureId, groupBy: 'none', kind: 'kpi' }, extras);
  const draft = {
    measure: fitted.measure,
    groupBy: fitted.groupBy,
    kind: isCustomModuleKind(fitted.kind) ? fitted.kind : 'kpi',
  };
  const source = customModuleMeasure(draft.measure, extras)?.source ?? 'fleet_metrics';
  return {
    source,
    draft,
    width: resolveAllowedWidth(defaultWidth, widths, draft.kind, draft.groupBy),
    widthLocked: defaultWidth !== undefined,
    rowSpan: 1,
    title: '',
  };
}

export const CardConfigModal: React.FC<CardConfigModalProps> = ({
  id,
  open,
  mode,
  onClose,
  initialCard,
  defaultMeasure,
  defaultWidth,
  allowedWidths,
  takenTitles = NO_TITLES,
  sources,
  viewScope,
  reported = false,
  descriptors: descriptorsProp,
  onSave,
}) => {
  const isEdit = mode === 'edit';
  const widths = useMemo<readonly ViewCardWidth[]>(
    () => (allowedWidths && allowedWidths.length > 0 ? allowedWidths : DEFAULT_ALLOWED_WIDTHS),
    [allowedWidths],
  );

  const surface = useViewSurface();
  const extensionDoc = useHubMetrics(undefined, open);
  const extras = useMemo(() => extensionMeasuresOf(extensionDoc), [extensionDoc]);
  const sourcesQuery = useBuilderSources(undefined, { enabled: open });
  const fallbackDescriptors = useMemo(
    () => buildDataSourceDescriptors(sourcesQuery.data),
    [sourcesQuery.data],
  );
  const baseDescriptors = descriptorsProp ?? surface?.descriptors ?? fallbackDescriptors;
  const includeCatalogCore = Boolean(
    reported ||
      surface ||
      descriptorsProp ||
      (initialCard &&
        (initialCard.source === 'core.evals' ||
          initialCard.source === 'evals' ||
          initialCard.metric === 'pass_rate' ||
          initialCard.metric === 'eval_coverage')),
  );

  const extraDescriptors = useMemo(
    () =>
      baseDescriptors.filter((d) => {
        const norm = normalizeCoreSourceId(d.id);
        if (LEGACY_COVERED_DESCRIPTOR_IDS.has(norm)) return false;
        if (norm === 'core.evals' && !includeCatalogCore) return false;
        return d.measures.some((m) => !m.hiddenInPicker) || d.readiness !== 'ready' || Boolean(d.dynamicCatalog);
      }),
    [baseDescriptors, includeCatalogCore],
  );

  const [form, setForm] = useState<CardFormState>(() =>
    buildInitialState({ mode, initialCard, defaultMeasure, defaultWidth, widths, extras, extraDescriptors }),
  );
  const [sync, setSync] = useState<{
    open: boolean;
    mode: 'add' | 'edit';
    card: ViewCardSpec | null | undefined;
    defaultMeasure: string | undefined;
    defaultWidth: ViewCardWidth | undefined;
  }>({ open, mode, card: initialCard, defaultMeasure, defaultWidth });

  // Re-seed form state on closed -> open or when switching target card/mode while open; keep state steady while closing.
  if (
    open !== sync.open ||
    (open &&
      (mode !== sync.mode ||
        initialCard !== sync.card ||
        defaultMeasure !== sync.defaultMeasure ||
        defaultWidth !== sync.defaultWidth))
  ) {
    const opening = !sync.open && open;
    const switched =
      open &&
      (mode !== sync.mode ||
        initialCard !== sync.card ||
        defaultMeasure !== sync.defaultMeasure ||
        defaultWidth !== sync.defaultWidth);
    setSync({ open, mode, card: initialCard, defaultMeasure, defaultWidth });
    if (opening || switched) {
      setForm(buildInitialState({ mode, initialCard, defaultMeasure, defaultWidth, widths, extras, extraDescriptors }));
    }
  }

  const allMeasures = useMemo<readonly CustomModuleMeasure[]>(
    () => [...CUSTOM_MODULE_MEASURES, ...extras],
    [extras],
  );

  const legacyIncludedSources = useMemo<readonly CustomSectionSource[]>(
    () => (LEGACY_SOURCE_SET.has(form.source) ? [form.source as CustomSectionSource] : []),
    [form.source],
  );

  const availableSources = useMemo(
    () => availableCustomSources(extras, legacyIncludedSources),
    [extras, legacyIncludedSources],
  );

  const previewScope = viewScope ?? DEFAULT_VIEW_SCOPE;
  const activeAdrDescriptor = useMemo(
    () =>
      LEGACY_SOURCE_SET.has(form.source)
        ? undefined
        : extraDescriptors.find((d) => d.id === form.source),
    [extraDescriptors, form.source],
  );
  const isAdrSource = Boolean(activeAdrDescriptor);

  const adrPreviewTarget = useMemo(
    () =>
      activeAdrDescriptor
        ? resolveHubQueryTarget(activeAdrDescriptor.id as DataSourceId, form.draft.measure)
        : null,
    [activeAdrDescriptor, form.draft.measure],
  );
  const cardLimit = initialCard?.limit ?? 5;
  const cardSort = initialCard?.sort;
  const adrQueries = useMemo<readonly ExtractedSurfaceQuery[]>(() => {
    if (!open || !adrPreviewTarget) return NO_QUERIES;
    return [
      {
        componentId: CUSTOM_MODULE_PREVIEW_ID,
        binding: {
          '@call': 'acc.query',
          args: {
            source: adrPreviewTarget.source,
            measure: adrPreviewTarget.measure,
            ...(form.draft.groupBy !== 'none' ? { groupBy: form.draft.groupBy } : {}),
            limit: cardLimit,
            ...(cardSort ? { sort: cardSort } : {}),
            scope: { '@path': '/scope' },
          },
        },
      },
    ];
  }, [open, adrPreviewTarget, form.draft.groupBy, cardLimit, cardSort]);

  const [adrPreviewReading, setAdrPreviewReading] = useState<DataSourceReading | null>(null);
  const handleAdrDispatch = useCallback((msg: A2uiMessage) => {
    if ('updateDataModel' in msg && msg.updateDataModel.path === `/data/${CUSTOM_MODULE_PREVIEW_ID}`) {
      setAdrPreviewReading((msg.updateDataModel.value as DataSourceReading | undefined) ?? null);
    }
  }, []);

  const adrBinding = useSurfaceDataBinding({
    surfaceId: `${id}-preview`,
    dispatch: handleAdrDispatch,
    queries: adrQueries,
    scope: previewScope,
    enabled: Boolean(open && adrPreviewTarget && isQueryBackedDataSource(adrPreviewTarget.source)),
    catalogActive: Boolean(open && activeAdrDescriptor?.dynamicCatalog),
  });

  const mergedExtraDescriptors = useMemo(() => {
    const sourceSet = adrBinding.descriptors;
    if (!open || !isAdrSource || sourceSet.length === 0) return extraDescriptors;
    return sourceSet.filter((d) => {
      const norm = normalizeCoreSourceId(d.id);
      if (LEGACY_COVERED_DESCRIPTOR_IDS.has(norm)) return false;
      if (norm === 'core.evals' && !includeCatalogCore) return false;
      return d.measures.some((m) => !m.hiddenInPicker) || d.readiness !== 'ready' || Boolean(d.dynamicCatalog);
    });
  }, [adrBinding.descriptors, extraDescriptors, includeCatalogCore, isAdrSource, open]);

  const effectiveAdrDescriptor = useMemo(
    () =>
      LEGACY_SOURCE_SET.has(form.source)
        ? undefined
        : mergedExtraDescriptors.find((d) => d.id === form.source) ?? activeAdrDescriptor,
    [activeAdrDescriptor, form.source, mergedExtraDescriptors],
  );

  const sourceOptions = useMemo<FieldOption[]>(
    () => [
      ...availableSources.map((s) => ({ value: s.id, label: s.label })),
      ...mergedExtraDescriptors.map((d) => ({ value: d.id, label: d.label })),
    ],
    [availableSources, mergedExtraDescriptors],
  );

  const setupNotice = useMemo(() => {
    if (effectiveAdrDescriptor) {
      return effectiveAdrDescriptor.readiness && effectiveAdrDescriptor.readiness !== 'ready'
        ? accCustomSectionSourcesSetupNote([effectiveAdrDescriptor.setupSourceLabel ?? effectiveAdrDescriptor.label])
        : null;
    }
    return LEGACY_SOURCE_SET.has(form.source)
      ? sourcesSetupNotice([form.source as CustomSectionSource], sourcesQuery.data)
      : null;
  }, [effectiveAdrDescriptor, form.source, sourcesQuery.data]);

  const sourceMeasures = useMemo<readonly CustomModuleMeasure[]>(() => {
    if (effectiveAdrDescriptor) return [];
    const list = allMeasures.filter((m) => m.source === form.source);
    if (list.some((m) => m.id === form.draft.measure)) return list;
    const current = customModuleMeasure(form.draft.measure, extras);
    return current && current.source === form.source ? [...list, current] : list;
  }, [allMeasures, effectiveAdrDescriptor, extras, form.draft.measure, form.source]);

  const measureOptions = useMemo<FieldOption[]>(() => {
    if (effectiveAdrDescriptor) {
      const visible = pickerMeasuresOf(effectiveAdrDescriptor);
      return visible.map((m) => ({ value: m.id, label: m.label }));
    }
    const distinctGroups = new Set(sourceMeasures.map((m) => m.group));
    const useGroups = distinctGroups.size > 1;
    return sourceMeasures.map((m) => (useGroups ? { value: m.id, label: m.label, group: m.group } : { value: m.id, label: m.label }));
  }, [effectiveAdrDescriptor, sourceMeasures]);

  const breakdownOptions = useMemo<FieldOption[]>(() => {
    if (effectiveAdrDescriptor) {
      const measure = effectiveAdrDescriptor.measures.find((m) => m.id === form.draft.measure);
      const dims = measure?.supportedGroupBy ?? ['none'];
      return dims.map((dim) => ({ value: dim, label: formatDimensionLabel(dim) }));
    }
    return customModuleBreakdowns(form.draft.measure, extras).map((g) => ({
      value: g,
      label: CUSTOM_MODULE_GROUP_LABELS[g],
    }));
  }, [effectiveAdrDescriptor, extras, form.draft.measure]);

  const validKinds = useMemo<readonly CustomModuleKind[]>(() => {
    if (effectiveAdrDescriptor) {
      return kindsForDescriptorMeasure(effectiveAdrDescriptor, form.draft.measure, form.draft.groupBy);
    }
    return customModuleKinds(form.draft.measure, form.draft.groupBy, extras).filter(isCustomModuleKind);
  }, [effectiveAdrDescriptor, extras, form.draft.groupBy, form.draft.measure]);

  const handleSourceChange = useCallback(
    (next: string) => {
      setForm((prev) => {
        if (prev.source === next) return prev;
        const adr = mergedExtraDescriptors.find((d) => d.id === next);
        if (adr) {
          const first = pickerMeasuresOf(adr)[0] ?? adr.measures[0];
          const nextDraft = first
            ? fitDescriptorDraft(adr, { measure: first.id, groupBy: first.defaultGroupBy ?? 'none', kind: first.defaultKind ?? 'kpi' })
            : { measure: prev.draft.measure, groupBy: 'none', kind: 'kpi' as CustomModuleKind };
          const nextWidth = prev.widthLocked
            ? prev.width
            : resolveAllowedWidth(undefined, widths, nextDraft.kind, nextDraft.groupBy);
          return {
            ...prev,
            source: next,
            draft: nextDraft,
            width: nextWidth,
          };
        }

        const nextSource = next as CustomSectionSource;
        const first = allMeasures.find((m) => m.source === nextSource);
        if (!first) return { ...prev, source: nextSource };
        const fitted = fitCustomModuleDraft({ measure: first.id, groupBy: 'none', kind: 'kpi' }, extras);
        const nextDraft = {
          measure: fitted.measure,
          groupBy: fitted.groupBy,
          kind: isCustomModuleKind(fitted.kind) ? fitted.kind : 'kpi',
        };
        const nextWidth = prev.widthLocked
          ? prev.width
          : resolveAllowedWidth(undefined, widths, nextDraft.kind, nextDraft.groupBy);
        return {
          ...prev,
          source: nextSource,
          draft: nextDraft,
          width: nextWidth,
        };
      });
    },
    [allMeasures, extras, mergedExtraDescriptors, widths],
  );

  const handleMeasureChange = useCallback(
    (measure: string) => {
      setForm((prev) => {
        const adr = mergedExtraDescriptors.find((d) => d.id === prev.source);
        const nextDraft = adr
          ? fitDescriptorDraft(adr, { ...prev.draft, measure })
          : (() => {
              const f = fitCustomModuleDraft(
                { measure, groupBy: prev.draft.groupBy as CustomModuleGroupBy, kind: prev.draft.kind },
                extras,
              );
              return { measure: f.measure, groupBy: f.groupBy, kind: isCustomModuleKind(f.kind) ? f.kind : 'kpi' };
            })();
        const nextWidth = prev.widthLocked
          ? prev.width
          : resolveAllowedWidth(undefined, widths, nextDraft.kind, nextDraft.groupBy);
        return { ...prev, draft: nextDraft, width: nextWidth };
      });
    },
    [extras, mergedExtraDescriptors, widths],
  );

  const handleBreakdownChange = useCallback(
    (groupBy: string) => {
      setForm((prev) => {
        const adr = mergedExtraDescriptors.find((d) => d.id === prev.source);
        const nextDraft = adr
          ? fitDescriptorDraft(adr, { ...prev.draft, groupBy })
          : (() => {
              const f = fitCustomModuleDraft(
                { measure: prev.draft.measure, groupBy: groupBy as CustomModuleGroupBy, kind: prev.draft.kind },
                extras,
              );
              return { measure: f.measure, groupBy: f.groupBy, kind: isCustomModuleKind(f.kind) ? f.kind : 'kpi' };
            })();
        const nextWidth = prev.widthLocked
          ? prev.width
          : resolveAllowedWidth(undefined, widths, nextDraft.kind, nextDraft.groupBy);
        return { ...prev, draft: nextDraft, width: nextWidth };
      });
    },
    [extras, mergedExtraDescriptors, widths],
  );

  const handleKindChange = useCallback(
    (kind: CustomModuleKind) => {
      setForm((prev) => {
        const adr = mergedExtraDescriptors.find((d) => d.id === prev.source);
        const nextDraft = adr
          ? fitDescriptorDraft(adr, { ...prev.draft, kind })
          : (() => {
              const f = fitCustomModuleDraft(
                { measure: prev.draft.measure, groupBy: prev.draft.groupBy as CustomModuleGroupBy, kind },
                extras,
              );
              return { measure: f.measure, groupBy: f.groupBy, kind: isCustomModuleKind(f.kind) ? f.kind : 'kpi' };
            })();
        const nextWidth = prev.widthLocked
          ? prev.width
          : resolveAllowedWidth(undefined, widths, nextDraft.kind, nextDraft.groupBy);
        return { ...prev, draft: nextDraft, width: nextWidth };
      });
    },
    [extras, mergedExtraDescriptors, widths],
  );

  const formatRoving = useRovingFocus({
    orientation: 'both',
    loop: true,
    remember: false,
    onMove: (move) => {
      const target = validKinds.find((k) => k === move.key);
      if (target) handleKindChange(target);
    },
  });

  const activeAdrMeasure = effectiveAdrDescriptor?.measures.find((m) => m.id === form.draft.measure);
  const autoTitle = effectiveAdrDescriptor
    ? accCustomModuleDefaultTitle(
        activeAdrMeasure?.label ?? form.draft.measure,
        form.draft.groupBy !== 'none' ? formatDimensionLabel(form.draft.groupBy) : null,
      )
    : customModuleDefaultTitle(form.draft.measure, form.draft.groupBy, extras);
  const baseTitle = form.title.trim() || autoTitle;
  const previewTitle = isEdit ? baseTitle : uniqueCustomModuleTitle(baseTitle, takenTitles);

  const previewCard = useMemo<ViewCardSpec>(() => {
    if (effectiveAdrDescriptor && adrPreviewTarget) {
      const groupBy = isCardGroupBy(form.draft.groupBy) ? form.draft.groupBy : undefined;
      return {
        id: CUSTOM_MODULE_PREVIEW_ID,
        kind: form.draft.kind,
        source: adrPreviewTarget.source,
        measure: adrPreviewTarget.measure,
        metric: toLegacyMetricId(adrPreviewTarget.measure),
        title: previewTitle,
        width: form.width,
        rowSpan: form.rowSpan,
        ...(groupBy ? { groupBy, limit: cardLimit } : {}),
        ...(cardSort ? { sort: cardSort } : {}),
      };
    }
    const built = customModulePreviewCard(
      {
        measure: form.draft.measure,
        groupBy: form.draft.groupBy as CustomModuleGroupBy,
        kind: form.draft.kind,
      },
      previewTitle,
      extras,
    );
    return {
      ...built,
      width: form.width,
      rowSpan: form.rowSpan,
    };
  }, [
    adrPreviewTarget,
    cardLimit,
    cardSort,
    effectiveAdrDescriptor,
    extras,
    form.draft.groupBy,
    form.draft.kind,
    form.draft.measure,
    form.rowSpan,
    form.width,
    previewTitle,
  ]);

  const previewTargets = useMemo<readonly ViewCardSpec[]>(
    () => (open && !effectiveAdrDescriptor ? [previewCard] : NO_CARDS),
    [effectiveAdrDescriptor, open, previewCard],
  );
  const readings = useCustomModuleReadings(previewTargets, sources, viewScope);
  const reading = useMemo<ViewMetricReading | null>(() => {
    if (effectiveAdrDescriptor) {
      return adrPreviewReading ? toViewMetricReading(adrPreviewReading, toLegacyMetricId(form.draft.measure)) : null;
    }
    return readings.get(previewCard.id) ?? null;
  }, [adrPreviewReading, effectiveAdrDescriptor, form.draft.measure, previewCard.id, readings]);

  const previewStatus = useMemo(() => {
    const donutFace =
      previewCard.kind === 'donut_share' && reading ? (
        <CustomModuleFace card={previewCard} title={previewTitle} reading={reading} />
      ) : undefined;
    return customModuleStatus(previewCard, previewTitle, reading, donutFace);
  }, [previewCard, previewTitle, reading]);

  const handleSubmit = useCallback(() => {
    if (effectiveAdrDescriptor && adrPreviewTarget) {
      const fit = fitDescriptorDraft(effectiveAdrDescriptor, form.draft);
      const mLabel = effectiveAdrDescriptor.measures.find((m) => m.id === fit.measure)?.label ?? fit.measure;
      const defaultName = accCustomModuleDefaultTitle(
        mLabel,
        fit.groupBy !== 'none' ? formatDimensionLabel(fit.groupBy) : null,
      );
      const chosenTitle = form.title.trim() || defaultName;
      const groupBy = isCardGroupBy(fit.groupBy) ? fit.groupBy : undefined;
      const stamp = Math.max(Date.now(), nextAdrStamp + 1);
      nextAdrStamp = stamp;
      const finalTitle = isEdit ? chosenTitle : uniqueCustomModuleTitle(chosenTitle, takenTitles);
      const target = resolveHubQueryTarget(effectiveAdrDescriptor.id as DataSourceId, fit.measure);
      const saved: ViewCardSpec = {
        id: isEdit && initialCard ? initialCard.id : `cm-${slugForCardId(finalTitle)}-${stamp.toString(36)}`,
        kind: fit.kind,
        source: target.source,
        measure: target.measure,
        metric: toLegacyMetricId(target.measure),
        title: finalTitle,
        width: form.width,
        rowSpan: form.rowSpan,
        ...(groupBy ? { groupBy, limit: initialCard?.limit ?? 5 } : {}),
        ...(initialCard?.sort ? { sort: initialCard.sort } : {}),
      };
      onSave(saved);
      onClose();
      return;
    }

    const fit = fitCustomModuleDraft(
      {
        measure: form.draft.measure,
        groupBy: form.draft.groupBy as CustomModuleGroupBy,
        kind: form.draft.kind,
      },
      extras,
    );
    const defaultName = customModuleDefaultTitle(fit.measure, fit.groupBy, extras);
    const chosenTitle = form.title.trim() || defaultName;

    if (isEdit && initialCard) {
      const groupBy = isCardGroupBy(fit.groupBy) ? (fit.groupBy as Exclude<CustomModuleGroupBy, 'none' | 'tool' | 'error_type'>) : undefined;
      const updated: ViewCardSpec = {
        id: initialCard.id,
        kind: fit.kind,
        title: chosenTitle,
        width: form.width,
        rowSpan: form.rowSpan,
        ...(groupBy ? { groupBy, limit: initialCard.limit ?? 5 } : {}),
        ...(initialCard.sort ? { sort: initialCard.sort } : {}),
        ...customModuleReadFields(fit.measure),
      };
      onSave(updated);
      onClose();
      return;
    }

    const finalTitle = uniqueCustomModuleTitle(chosenTitle, takenTitles);
    const built = customModuleCard(fit, finalTitle, extras);
    const added: ViewCardSpec = {
      ...built,
      width: form.width,
      rowSpan: form.rowSpan,
    };
    onSave(added);
    onClose();
  }, [
    adrPreviewTarget,
    effectiveAdrDescriptor,
    extras,
    form.draft,
    form.rowSpan,
    form.title,
    form.width,
    initialCard,
    isEdit,
    onClose,
    onSave,
    takenTitles,
  ]);

  const sourceNoticeId = `${id}-source-notice`;

  return (
    <FormDialog
      id={id}
      open={open}
      onClose={onClose}
      width={800}
      keepTop
      title={isEdit ? ACC_CARD_MODAL_EDIT_TITLE : ACC_CARD_MODAL_ADD_TITLE}
      onSubmit={handleSubmit}
      actions={
        <>
          <Button id={`${id}-cancel`} type="button" variant="on-surface" size="ui-small" onClick={onClose}>
            {BUTTON_CANCEL}
          </Button>
          <Button id={`${id}-submit`} type="submit" variant="tonal-dialog" size="ui-small">
            {isEdit ? ACC_CARD_MODAL_SAVE_SUBMIT : ACC_CARD_MODAL_ADD_SUBMIT}
          </Button>
        </>
      }
    >
      <div id={`${id}-body`} className="flex flex-col items-stretch gap-6 md:flex-row">
        {/* Left pane: configuration controls */}
        <div className="flex min-w-0 flex-col gap-3.5 md:w-[370px] md:shrink-0">
          {/* Title */}
          <FormTextField
            id={`${id}-title`}
            label={ACC_CUSTOM_MODULE_TITLE_FIELD}
            placeholder={autoTitle}
            value={form.title}
            onKeyDown={(e) => handleEnterKey(e, { submit: handleSubmit })}
            onChange={(e) => setForm((prev) => ({ ...prev, title: e.target.value }))}
          />

          {/* Data source */}
          <FormSelectField
            id={`${id}-source`}
            label={ACC_CARD_MODAL_SOURCE_LABEL}
            value={form.source}
            options={sourceOptions}
            aria-describedby={setupNotice ? sourceNoticeId : undefined}
            onChange={handleSourceChange}
          >
            {setupNotice && (
              <p id={sourceNoticeId} className="pt-1 body-small text-ui-on-surface-variant">
                {setupNotice}
              </p>
            )}
          </FormSelectField>

          {/* Data point + Break down by */}
          <div className="flex flex-col gap-2 sm:flex-row">
            <FormSelectField
              id={`${id}-measure`}
              label={ACC_CUSTOM_MODULE_DATA_POINT}
              value={form.draft.measure}
              options={measureOptions}
              className="sm:flex-1 sm:basis-0"
              onChange={handleMeasureChange}
            />
            <FormSelectField
              id={`${id}-breakdown`}
              label={ACC_CUSTOM_MODULE_BREAKDOWN}
              value={form.draft.groupBy}
              options={breakdownOptions}
              className="sm:flex-1 sm:basis-0"
              onChange={handleBreakdownChange}
            />
          </div>

          {/* Format selector */}
          <div className="flex flex-col gap-1.5">
            <span className="body-small text-ui-on-surface-variant">{ACC_CARD_MODAL_FORMAT_LABEL}</span>
            <div
              id={`${id}-format`}
              role="radiogroup"
              aria-label={ACC_CARD_MODAL_FORMAT_LABEL}
              className="flex flex-wrap gap-2"
            >
              {validKinds.map((kind) => {
                const selected = form.draft.kind === kind;
                return (
                  <button
                    key={kind}
                    {...formatRoving.itemProps(kind, { preferred: selected })}
                    id={`${id}-format-${kind}`}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    data-card-format={kind}
                    onClick={() => handleKindChange(kind)}
                    className={cn(CHIP_BASE, 'gap-1.5 px-3', selected ? CHIP_SELECTED : CHIP_REST)}
                  >
                    <Icon aria-hidden size={16} className={selected ? 'text-ui-on-surface' : 'text-ui-on-surface-variant'}>
                      {FORMAT_ICONS[kind]}
                    </Icon>
                    <span>{CUSTOM_MODULE_KIND_LABELS[kind]}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right pane: Live WYSIWYG Preview */}
        <section
          id={`${id}-preview`}
          aria-label={ACC_CARD_MODAL_PREVIEW_LABEL}
          data-card-config-preview-pane=""
          className="flex min-w-0 flex-col gap-3 rounded-large bg-ui-surface p-4 md:flex-1"
        >
          <span className="body-small text-ui-on-surface-variant">{ACC_CARD_MODAL_PREVIEW_LABEL}</span>
          <div className="flex flex-1 items-start">
            <div
              data-card-config-preview={previewCard.kind}
              data-card-config-preview-mode={mode}
              className={cn('w-full', !isEdit && PREVIEW_EDGES)}
            >
              <div inert className="flex w-full">
                <StatusCard
                  status={previewStatus}
                  frame="cell"
                  editing
                  className="w-full"
                  editActions={
                    !isEdit ? (
                      <span aria-hidden data-preview-word="" className={ADD_SLOT_PREVIEW_WORD}>
                        {ACC_ADD_SECTION_PREVIEW_LABEL}
                      </span>
                    ) : undefined
                  }
                />
              </div>
            </div>
          </div>
        </section>
      </div>
    </FormDialog>
  );
};
